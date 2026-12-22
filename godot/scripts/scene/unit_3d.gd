class_name Unit3D
extends Node3D
## 2.5D hero / enemy sprite in Godot 4 3D space: breathing shader with outline, dash / recoil / death /
## entrance motion, HP bar with damage trail, and persistent status visuals (shield, burn, stun, charge...).
## HP shown on the bar follows the *presented* hits, not the simulation: Arena3D raises `pending_hits`
## when it schedules an impact and the bar waits for it to land.

signal unit_clicked(uid: int, side: String)

const Quad := preload("res://scripts/scene/vfx_quad.gd")
const Styles := preload("res://scripts/scene/vfx_styles.gd")
const S := Styles.Shape

const OUTLINE_ALLY := Color(0.05, 0.06, 0.12, 0.95)
const OUTLINE_ENEMY := Color(0.72, 0.09, 0.10, 0.95)
const OUTLINE_TARGET := Color(1.0, 0.74, 0.16, 1.0)
const OUTLINE_READY := Color(1.0, 0.84, 0.34, 1.0)

static var time_mult: float = 1.0

var uid: int = 0
var unit_id: String = ""
var side: String = "ally"
var display_name: String = ""
var faction: String = "tian"
var home_pos: Vector3 = Vector3.ZERO
var alive: bool = true
var is_boss: bool = false
var style: Dictionary = {}
var sprite_h: float = 2.4

## Presentation bookkeeping owned by Arena3D
var pending_hits: int = 0
var busy_until: float = 0.0

var _mesh: MeshInstance3D
var _mat: ShaderMaterial
var _shadow: MeshInstance3D
var _ring: MeshInstance3D
var _dash: Dictionary = {} # {off, arc, out, hold, back, t}
var _recoil: Vector3 = Vector3.ZERO
var _hop: float = 0.0
var _hit_flash: float = 0.0
var _cast_glow: float = 0.0
var _shake: float = 0.0
var _enter_t: float = 1.0
var _last_sync: Dictionary = {}
var _die_t: float = -1.0
var _bars: Array[MeshInstance3D] = []
var _bar_w: float = 1.0
var _hp_fg: MeshInstance3D
var _hp_trail: MeshInstance3D
var _shield_fg: MeshInstance3D
var _tag: Label3D
var _name_lbl: Label3D
var _hp_target: float = 1.0
var _hp_shown: float = 1.0
var _hp_ghost: float = 1.0
var _fx: Dictionary = {} # status name -> MeshInstance3D
static var _tex_cache: Dictionary = {}


static func _gd() -> Node:
	return (Engine.get_main_loop() as SceneTree).root.get_node("GameData")


func setup(unit_data: Dictionary, p_home: Vector3) -> void:
	uid = int(unit_data["uid"])
	unit_id = str(unit_data["id"])
	side = str(unit_data["side"])
	display_name = str(unit_data["name"])
	faction = str(unit_data["faction"])
	home_pos = p_home
	position = p_home
	alive = true
	style = Styles.unit_style(unit_id, faction)

	var arch: String = str(unit_data.get("arch", ""))
	is_boss = arch == "boss"
	if side == "ally":
		sprite_h = 2.55
	elif is_boss:
		sprite_h = 4.1
	elif bool(unit_data.get("summoned", false)):
		sprite_h = 1.9
	else:
		sprite_h = 2.85 if arch == "brute" else 2.45
	var tex: Texture2D = _load_unit_texture(unit_id, side)
	var aspect: float = 0.72
	if tex != null and tex.get_height() > 0:
		aspect = clampf(float(tex.get_width()) / float(tex.get_height()), 0.48, 1.25)
	var sprite_w: float = sprite_h * aspect

	# Ground shadow disc
	_shadow = MeshInstance3D.new()
	var sh_mesh := CylinderMesh.new()
	sh_mesh.top_radius = sprite_w * 0.40
	sh_mesh.bottom_radius = sprite_w * 0.40
	sh_mesh.height = 0.02
	_shadow.mesh = sh_mesh
	var sh_mat := StandardMaterial3D.new()
	sh_mat.albedo_color = Color(0.0, 0.0, 0.02, 0.42)
	sh_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	sh_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	sh_mat.render_priority = -3
	_shadow.material_override = sh_mat
	_shadow.position = Vector3(0.0, 0.015, 0.0)
	add_child(_shadow)

	# Faction ring at the feet (red for enemies, so sides are readable at a glance)
	_ring = MeshInstance3D.new()
	var ring_mesh := TorusMesh.new()
	ring_mesh.inner_radius = sprite_w * 0.38
	ring_mesh.outer_radius = sprite_w * 0.43
	_ring.mesh = ring_mesh
	var rmat := StandardMaterial3D.new()
	var fc: Color = _gd().faction_color(faction) if side == "ally" else Color(0.92, 0.20, 0.18)
	rmat.albedo_color = Color(fc.r, fc.g, fc.b, 0.55)
	rmat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	rmat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	rmat.render_priority = -2
	_ring.material_override = rmat
	_ring.position = Vector3(0.0, 0.03, 0.0)
	add_child(_ring)

	# 2.5D live sprite quad
	_mesh = MeshInstance3D.new()
	var quad := QuadMesh.new()
	quad.size = Vector2(sprite_w, sprite_h)
	_mesh.mesh = quad
	_mesh.position = Vector3(0.0, sprite_h * 0.5 + 0.04, 0.0)
	_mat = ShaderMaterial.new()
	_mat.shader = load("res://shaders/live_unit.gdshader")
	if tex != null:
		_mat.set_shader_parameter("sprite_tex", tex)
	_mat.set_shader_parameter("phase_offset", float(uid) * 1.13)
	_mat.set_shader_parameter("rim_color", style["core"])
	_mat.set_shader_parameter("outline_color", OUTLINE_ALLY if side == "ally" else OUTLINE_ENEMY)
	_mesh.material_override = _mat
	add_child(_mesh)

	# Clickable hitbox (Area3D) for manual targeting / manual cast
	var area := Area3D.new()
	var col := CollisionShape3D.new()
	var box := BoxShape3D.new()
	box.size = Vector3(sprite_w * 0.85, sprite_h, 0.6)
	col.shape = box
	col.position = Vector3(0.0, sprite_h * 0.5, 0.0)
	area.add_child(col)
	area.input_event.connect(_on_area_input)
	add_child(area)
	_build_hp_bar(sprite_w)


## Floating HP bar (+ shield overlay, damage trail), name and a status tag above the head.
func _build_hp_bar(sprite_w: float) -> void:
	_bar_w = 2.6 if is_boss else clampf(sprite_w * 0.80, 1.15, 1.7)
	var h: float = 0.20 if is_boss else 0.15
	var y: float = sprite_h + 0.22
	var bg := _bar_quad(Color(0.03, 0.04, 0.07, 0.92), _bar_w + 0.08, h + 0.07, 10)
	bg.position = Vector3(0.0, y, 0.0)
	_hp_trail = _bar_quad(Color(1.0, 0.95, 0.80, 0.95), _bar_w, h, 11)
	_hp_trail.position = Vector3(0.0, y, 0.005)
	_hp_fg = _bar_quad(Color(0.30, 0.88, 0.44) if side == "ally" else Color(0.94, 0.25, 0.22), _bar_w, h, 12)
	_hp_fg.position = Vector3(0.0, y, 0.01)
	_shield_fg = _bar_quad(Color(0.50, 0.86, 1.0, 0.95), _bar_w, h * 0.42, 13)
	_shield_fg.position = Vector3(0.0, y + h * 0.40, 0.012)
	_shield_fg.visible = false

	_name_lbl = _label(26 if not is_boss else 38, Color(1.0, 0.86, 0.80) if side == "enemy" else Color(0.92, 0.96, 1.0))
	_name_lbl.position = Vector3(0.0, y + h * 0.5 + 0.19, 0.0)
	_name_lbl.text = display_name if side == "enemy" else ""
	_tag = _label(40, Color(1.0, 0.92, 0.55))
	_tag.position = Vector3(0.0, y + (0.72 if is_boss else 0.60), 0.0)


func _label(font_size: int, col: Color) -> Label3D:
	var l := Label3D.new()
	l.billboard = BaseMaterial3D.BILLBOARD_ENABLED
	l.no_depth_test = true
	l.render_priority = 15
	l.outline_render_priority = 14
	l.pixel_size = 0.0080
	l.font_size = font_size
	l.outline_size = 12
	l.modulate = col
	add_child(l)
	return l


func _bar_quad(col: Color, w: float, h: float, prio: int) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	var q := QuadMesh.new()
	q.size = Vector2(w, h)
	mi.mesh = q
	var m := StandardMaterial3D.new()
	m.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	m.albedo_color = col
	m.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	m.no_depth_test = true
	m.render_priority = prio
	m.cull_mode = BaseMaterial3D.CULL_DISABLED
	mi.material_override = m
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(mi)
	_bars.append(mi)
	return mi


# ---------------------------------------------------------------- state from the simulation

## Called every frame with the simulated values. `st` keys: hp, shield (0..1 of max), alive, stun, burn,
## exposed, targeted, ready, charge (0..1 or -1), danger (0..1 or -1), tag.
func sync_state(st: Dictionary) -> void:
	if pending_hits <= 0:
		_hp_target = clampf(float(st["hp"]), 0.0, 1.0)
	alive = bool(st["alive"])
	# Safety net: the death event normally plays the death; never leave a corpse standing if it was missed.
	if not alive and _die_t < 0.0 and pending_hits <= 0:
		die()
	elif alive and _die_t >= 0.0:
		rise()
	if _die_t >= 0.0:
		_clear_status()
		return
	# The simulation is ahead of what is on screen: status visuals wait for the hit that causes them.
	if pending_hits > 0 and not _last_sync.is_empty():
		for k in ["stun", "burn", "exposed", "shield"]:
			st[k] = _last_sync[k]
		if float(st["charge"]) < 0.0:
			st["tag"] = _last_sync["tag"]
	_last_sync = st
	_mat.set_shader_parameter("stunned", 1.0 if bool(st["stun"]) else 0.0)
	var targeted: bool = bool(st["targeted"])
	var base: Color = OUTLINE_ALLY if side == "ally" else OUTLINE_ENEMY
	if targeted:
		base = OUTLINE_TARGET
	elif bool(st["ready"]):
		base = OUTLINE_READY
	_mat.set_shader_parameter("outline_color", base)
	_mat.set_shader_parameter("outline_hdr", 1.8 if (targeted or bool(st["ready"])) else 1.0)

	var sr: float = clampf(float(st["shield"]), 0.0, 1.0)
	_shield_fg.visible = sr > 0.001
	if _shield_fg.visible:
		_shield_fg.scale.x = sr
		_shield_fg.position.x = -_bar_w * (1.0 - sr) * 0.5
	_tag.text = str(st["tag"])

	var mid := Vector3(0.0, sprite_h * 0.5, 0.0)
	_status("shield", sr > 0.001, S.BUBBLE, mid, Vector2(sprite_h * 0.80, sprite_h * 1.02), Color(0.16, 0.56, 1.0), Color(0.86, 0.97, 1.0), "front", 1.0, 0.26)
	_status("burn", bool(st["burn"]), S.FLAME, Vector3(0.0, sprite_h * 0.34, 0.0), Vector2(sprite_h * 0.62, sprite_h * 0.80), Color(1.0, 0.30, 0.05), Color(1.0, 0.86, 0.35), "front", 0.0, 0.62)
	_status("exposed", bool(st["exposed"]) and not targeted, S.RETICLE, mid, Vector2(1.5, 1.5), Color(1.0, 0.62, 0.10), Color(1.0, 0.95, 0.6), "front", 0.0, 0.75)
	_status("lock", targeted, S.RETICLE, mid, Vector2(sprite_h * 0.9, sprite_h * 0.9), Color(1.0, 0.24, 0.12), Color(1.0, 0.8, 0.6), "front", 0.0, 1.0)
	for i in range(3):
		_status("star%d" % i, bool(st["stun"]), S.STAR, Vector3(0.0, sprite_h * 0.96, 0.0), Vector2(0.42, 0.42), Color(1.0, 0.70, 0.08), Color(1.0, 0.97, 0.7), "front", 0.0, 1.0)
	_status("charge", float(st["charge"]) >= 0.0, S.DISC, Vector3(0.0, 0.05, 0.0), Vector2(sprite_h * 1.35, sprite_h * 1.35), Color(1.0, 0.12, 0.05), Color(1.0, 0.66, 0.30), "flat", float(st["charge"]), 1.0)
	_status("danger", float(st["danger"]) >= 0.0, S.DISC, Vector3(0.0, 0.05, 0.0), Vector2(2.3, 2.3), Color(1.0, 0.12, 0.05), Color(1.0, 0.66, 0.30), "flat", float(st["danger"]), 0.9)


func _status(key: String, on: bool, shape: int, pos: Vector3, size: Vector2, edge: Color, core: Color, layer: String, prog: float, alpha: float) -> void:
	var mi: MeshInstance3D = _fx.get(key, null)
	if not on:
		if mi != null:
			mi.visible = false
		return
	if mi == null:
		mi = Quad.make()
		add_child(mi)
		Quad.configure(mi, shape, edge, core, layer)
		mi.position = pos
		mi.scale = Vector3(size.x, size.y, 1.0)
		mi.set_instance_shader_parameter("alpha", alpha)
		_fx[key] = mi
	mi.visible = true
	mi.set_instance_shader_parameter("prog", prog)


func _clear_status() -> void:
	for k in _fx.keys():
		(_fx[k] as MeshInstance3D).visible = false
	_tag.text = ""


func _on_area_input(_cam: Node, event: InputEvent, _pos: Vector3, _norm: Vector3, _shape: int) -> void:
	if event is InputEventMouseButton and event.pressed and event.button_index == MOUSE_BUTTON_LEFT:
		unit_clicked.emit(uid, side)


# ---------------------------------------------------------------- motion

func _process(delta: float) -> void:
	if _mat == null:
		return
	var dt: float = delta * time_mult
	_hit_flash = maxf(0.0, _hit_flash - dt * 8.0)
	_cast_glow = maxf(0.0, _cast_glow - dt * 1.5)
	_shake = maxf(0.0, _shake - dt * 4.5)
	_hop = maxf(0.0, _hop - dt * 2.6)
	_recoil = _recoil.lerp(Vector3.ZERO, minf(1.0, dt * 9.0))
	_mat.set_shader_parameter("hit_flash", _hit_flash)
	_mat.set_shader_parameter("cast_glow", _cast_glow)

	var off: Vector3 = _recoil + _dash_offset(dt)
	if _hop > 0.0:
		off.y += sin(_hop * PI) * 0.45
	if _shake > 0.01:
		off += Vector3(randf_range(-0.13, 0.13) * _shake, 0.0, 0.0)

	var fade: float = 1.0
	if _enter_t < 1.0:
		_enter_t = minf(1.0, _enter_t + dt * 2.4)
		var k: float = 1.0 - pow(1.0 - maxf(0.0, _enter_t), 3.0)
		fade = k
		off.x += (1.0 - k) * (2.6 if side == "enemy" else -2.6)
	if _die_t >= 0.0:
		_die_t = minf(1.0, _die_t + dt * 2.4)
		if side == "ally":
			_mat.set_shader_parameter("fallen", _die_t)
		else:
			fade = 1.0 - _die_t
			off += Vector3(_die_t * 0.9, _die_t * 0.35, 0.0)
			if _die_t >= 1.0:
				visible = false
	_mat.set_shader_parameter("fade", fade)
	position = home_pos + off

	_hp_shown = move_toward(_hp_shown, _hp_target, dt * 4.0)
	_hp_ghost = maxf(_hp_shown, move_toward(_hp_ghost, _hp_shown, dt * 0.55))
	_set_bar(_hp_fg, _hp_shown)
	_set_bar(_hp_trail, _hp_ghost)
	if side == "ally":
		var mat: StandardMaterial3D = _hp_fg.material_override
		mat.albedo_color = Color(0.30, 0.88, 0.44).lerp(Color(0.96, 0.30, 0.24), clampf((0.6 - _hp_shown) * 2.2, 0.0, 1.0))

	var now: float = float(Time.get_ticks_msec()) * 0.001
	for i in range(3):
		var star: MeshInstance3D = _fx.get("star%d" % i, null)
		if star != null and star.visible:
			var a: float = now * 4.2 + TAU * float(i) / 3.0
			star.position = Vector3(cos(a) * 0.62, sprite_h * 0.96 + sin(a) * 0.15, 0.1)


func _set_bar(bar: MeshInstance3D, r: float) -> void:
	bar.scale.x = maxf(0.001, r)
	bar.position.x = -_bar_w * (1.0 - r) * 0.5


func _dash_offset(dt: float) -> Vector3:
	if _dash.is_empty():
		return Vector3.ZERO
	_dash["t"] = float(_dash["t"]) + dt
	var t: float = float(_dash["t"])
	var o: float = float(_dash["out"])
	var h: float = float(_dash["hold"])
	var b: float = float(_dash["back"])
	var k: float
	if t < 0.0:
		return Vector3(-0.28 if side == "ally" else 0.28, 0.0, 0.0) * clampf(1.0 + t * 8.0, 0.0, 1.0)
	if t < o:
		k = 1.0 - pow(1.0 - t / o, 2.0)
	elif t < o + h:
		k = 1.0
	elif t < o + h + b:
		k = 1.0 - (t - o - h) / b
		k = k * k * (3.0 - 2.0 * k)
	else:
		_dash = {}
		return Vector3.ZERO
	var off: Vector3 = (_dash["off"] as Vector3) * k
	off.y += sin(clampf(t / o, 0.0, 1.0) * PI) * float(_dash["arc"])
	return off


## Run up to a world position, stay for `hold`, then return home. `delay` shows a short crouch-back first.
func dash_to(world_pos: Vector3, out: float, hold: float, back: float, arc: float = 0.0, delay: float = 0.0) -> void:
	_dash = {"off": world_pos - home_pos, "out": out, "hold": hold, "back": back, "arc": arc, "t": -delay}


func trigger_cast(is_ult: bool = false) -> void:
	_cast_glow = 1.0
	_hop = 1.0 if is_ult else 0.85


## Ranged basic attack: a small glow and lean, no hop.
func trigger_cast_light() -> void:
	_cast_glow = maxf(_cast_glow, 0.45)
	_recoil = Vector3(0.22 if side == "ally" else -0.22, 0.0, 0.0)


func trigger_hit(power: int, dir_x: float) -> void:
	_hit_flash = 1.0
	_shake = [0.35, 0.7, 1.2][clampi(power, 0, 2)]
	_recoil = Vector3(dir_x * [0.14, 0.26, 0.48][clampi(power, 0, 2)] * (0.4 if is_boss else 1.0), 0.0, 0.0)


func enter(delay: float = 0.0) -> void:
	_enter_t = -delay * 2.4
	_mat.set_shader_parameter("fade", 0.0)


func die() -> void:
	if _die_t >= 0.0:
		return
	_die_t = 0.0
	_hp_target = 0.0
	_dash = {}
	_ring.visible = false
	_name_lbl.visible = false
	for b in _bars:
		b.visible = false
	_clear_status()


func rise() -> void:
	_die_t = -1.0
	visible = true
	_ring.visible = true
	_name_lbl.visible = true
	for b in _bars:
		b.visible = true
	_mat.set_shader_parameter("fallen", 0.0)
	_mat.set_shader_parameter("fade", 1.0)
	_cast_glow = 1.0


func chest() -> Vector3:
	return home_pos + Vector3(0.0, sprite_h * 0.46, 0.0)


func head() -> Vector3:
	return home_pos + Vector3(0.0, sprite_h + 0.1, 0.0)


static func _load_unit_texture(id: String, p_side: String) -> Texture2D:
	var key: String = "%s:%s" % [p_side, id]
	if _tex_cache.has(key):
		return _tex_cache[key]
	var folder: String = "heroes" if p_side == "ally" else "enemies"
	var art_id: String = id
	if p_side != "ally":
		art_id = str(_gd().enemy_by_id.get(id, {}).get("artOf", id)) # 妖王 reuse their monster's art, larger
	var res_path: String = "res://assets/%s/%s.png" % [folder, art_id]
	var tex: Texture2D = null
	if ResourceLoader.exists(res_path):
		tex = load(res_path)
	if tex == null and FileAccess.file_exists(res_path):
		var img := Image.new()
		var abs_path: String = ProjectSettings.globalize_path(res_path)
		if img.load(abs_path) == OK:
			tex = ImageTexture.create_from_image(img)
	if tex == null:
		# Procedural fallback portrait badge (headless / missing asset safe)
		var fallback := Image.create(64, 96, false, Image.FORMAT_RGBA8)
		fallback.fill(Color(0.85, 0.72, 0.35, 0.95) if p_side == "ally" else Color(0.8, 0.25, 0.3, 0.95))
		tex = ImageTexture.create_from_image(fallback)
	_tex_cache[key] = tex
	return tex
