class_name Unit3D
extends Node3D
## 2.5D Live Hero/Enemy Sprite Node in Godot 4 3D space.
## Loads real PNG portraits directly from res://assets/heroes/ or res://assets/enemies/,
## drives foot-anchored breathing shader, hit flash, lunge, shadow disc, and clickable Area3D.

signal unit_clicked(uid: int, side: String)

var uid: int = 0
var unit_id: String = ""
var side: String = "ally"
var display_name: String = ""
var faction: String = "tian"
var home_pos: Vector3 = Vector3.ZERO
var alive: bool = true

var _mesh: MeshInstance3D
var _mat: ShaderMaterial
var _shadow: MeshInstance3D
var _ring: MeshInstance3D
var _lunge_offset: Vector3 = Vector3.ZERO
var _hit_flash: float = 0.0
var _cast_glow: float = 0.0
var _shake: float = 0.0
var _is_targeted: bool = false
var _bar_w: float = 1.0
var _hp_fg: MeshInstance3D
var _shield_fg: MeshInstance3D
var _tag: Label3D
var _hp_ratio: float = 1.0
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

	var is_boss: bool = str(unit_data.get("arch", "")) == "boss"
	var sprite_h: float = 2.65 if is_boss else (1.95 if side == "ally" else 1.80)
	var tex: Texture2D = _load_unit_texture(unit_id, side)
	var aspect: float = 0.72
	if tex != null and tex.get_height() > 0:
		aspect = clampf(float(tex.get_width()) / float(tex.get_height()), 0.48, 1.25)
	var sprite_w: float = sprite_h * aspect

	# Ground shadow disc
	_shadow = MeshInstance3D.new()
	var sh_mesh := CylinderMesh.new()
	sh_mesh.top_radius = sprite_w * 0.42
	sh_mesh.bottom_radius = sprite_w * 0.42
	sh_mesh.height = 0.02
	_shadow.mesh = sh_mesh
	var sh_mat := StandardMaterial3D.new()
	sh_mat.albedo_color = Color(0.0, 0.0, 0.0, 0.46)
	sh_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	sh_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	_shadow.material_override = sh_mat
	_shadow.position = Vector3(0.0, 0.015, 0.0)
	add_child(_shadow)

	# Faction aura / target ring at feet
	_ring = MeshInstance3D.new()
	var ring_mesh := TorusMesh.new()
	ring_mesh.inner_radius = sprite_w * 0.36
	ring_mesh.outer_radius = sprite_w * 0.44
	_ring.mesh = ring_mesh
	var rmat := StandardMaterial3D.new()
	var fc: Color = _gd().faction_color(faction)
	rmat.albedo_color = fc
	rmat.emission_enabled = true
	rmat.emission = fc
	rmat.emission_energy_multiplier = 1.4
	rmat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	rmat.albedo_color.a = 0.45
	_ring.material_override = rmat
	_ring.position = Vector3(0.0, 0.03, 0.0)
	add_child(_ring)

	# 2.5D live billboard quad
	_mesh = MeshInstance3D.new()
	var quad := QuadMesh.new()
	quad.size = Vector2(sprite_w, sprite_h)
	_mesh.mesh = quad
	_mesh.position = Vector3(0.0, sprite_h * 0.5 + 0.04, 0.0)

	var shader: Shader = load("res://shaders/live_unit.gdshader")
	_mat = ShaderMaterial.new()
	_mat.shader = shader
	if tex != null:
		_mat.set_shader_parameter("sprite_tex", tex)
	_mat.set_shader_parameter("phase_offset", float(uid) * 1.13)
	_mat.set_shader_parameter("flip_x", 0.0 if side == "ally" else 0.0)
	_mat.set_shader_parameter("rim_color", _gd().faction_color(faction))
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
	_build_hp_bar(sprite_w, sprite_h, is_boss)


## Floating HP bar (+ shield overlay) and a status tag (stun / silence / taunt / boss charge) above the head.
func _build_hp_bar(sprite_w: float, sprite_h: float, is_boss: bool) -> void:
	_bar_w = maxf(0.95, sprite_w * 0.82) * (1.5 if is_boss else 1.0)
	var y: float = sprite_h + 0.30
	var bg := _bar_quad(Color(0.03, 0.04, 0.07, 0.88), _bar_w + 0.06, 0.15, 10)
	bg.position = Vector3(0.0, y, 0.0)
	add_child(bg)
	var fill_col: Color = Color(0.36, 0.92, 0.50) if side == "ally" else Color(0.95, 0.34, 0.30)
	_hp_fg = _bar_quad(fill_col, _bar_w, 0.10, 11)
	_hp_fg.position = Vector3(0.0, y, 0.01)
	add_child(_hp_fg)
	_shield_fg = _bar_quad(Color(0.55, 0.88, 1.0, 0.95), _bar_w, 0.045, 12)
	_shield_fg.position = Vector3(0.0, y + 0.075, 0.012)
	_shield_fg.visible = false
	add_child(_shield_fg)

	_tag = Label3D.new()
	_tag.billboard = BaseMaterial3D.BILLBOARD_ENABLED
	_tag.no_depth_test = true
	_tag.fixed_size = false
	_tag.pixel_size = 0.0055
	_tag.font_size = 40
	_tag.outline_size = 12
	_tag.modulate = Color(1.0, 0.92, 0.55)
	_tag.position = Vector3(0.0, y + 0.42, 0.0)
	_tag.text = ""
	add_child(_tag)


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
	return mi


## ratio / shield_ratio are fractions of max HP; tag is a short status string ("" hides it).
func set_vitals(ratio: float, shield_ratio: float, tag: String) -> void:
	if _hp_fg == null:
		return
	var r: float = clampf(ratio, 0.0, 1.0)
	_hp_ratio = r
	_hp_fg.scale.x = maxf(0.001, r)
	_hp_fg.position.x = -_bar_w * (1.0 - r) * 0.5
	var mat: StandardMaterial3D = _hp_fg.material_override
	if side == "ally":
		mat.albedo_color = Color(0.36, 0.92, 0.50).lerp(Color(0.95, 0.72, 0.22), clampf((0.5 - r) * 2.0, 0.0, 1.0)) if r > 0.25 else Color(0.95, 0.30, 0.28)
	var sr: float = clampf(shield_ratio, 0.0, 1.0)
	_shield_fg.visible = sr > 0.001
	if _shield_fg.visible:
		_shield_fg.scale.x = sr
		_shield_fg.position.x = -_bar_w * (1.0 - sr) * 0.5
	_tag.text = tag

func _on_area_input(_cam: Node, event: InputEvent, _pos: Vector3, _norm: Vector3, _shape: int) -> void:
	if event is InputEventMouseButton and event.pressed and event.button_index == MOUSE_BUTTON_LEFT:
		unit_clicked.emit(uid, side)


func _process(delta: float) -> void:
	if _mat == null:
		return
	_hit_flash = maxf(0.0, _hit_flash - delta * 4.5)
	_cast_glow = maxf(0.0, _cast_glow - delta * 1.8)
	_shake = maxf(0.0, _shake - delta * 5.0)
	_lunge_offset = _lunge_offset.lerp(Vector3.ZERO, minf(1.0, delta * 9.0))

	_mat.set_shader_parameter("hit_flash", _hit_flash)
	_mat.set_shader_parameter("cast_glow", _cast_glow)

	var jitter := Vector3.ZERO
	if _shake > 0.01:
		jitter = Vector3(randf_range(-0.14, 0.14) * _shake, 0.0, randf_range(-0.08, 0.08) * _shake)
	position = home_pos + _lunge_offset + jitter

	if _ring != null:
		_ring.rotate_y(delta * (2.6 if _is_targeted else 0.8))


func trigger_attack(dir_x: float) -> void:
	_lunge_offset = Vector3(dir_x * 0.68, 0.14, 0.0)


func trigger_cast(is_ult: bool = false) -> void:
	_cast_glow = 1.0 if is_ult else 0.72
	_lunge_offset = Vector3(0.0, 0.28 if is_ult else 0.16, 0.0)


func trigger_hit(tier: String = "small") -> void:
	_hit_flash = 1.0
	_shake = 1.0 if tier == "heavy" else (0.55 if tier == "medium" else 0.25)


func set_status(is_alive: bool, is_stunned: bool, targeted: bool) -> void:
	alive = is_alive
	visible = is_alive
	_is_targeted = targeted
	if _mat != null:
		_mat.set_shader_parameter("stunned", 1.0 if is_stunned else 0.0)
	if _ring != null and _ring.material_override is StandardMaterial3D:
		var rm: StandardMaterial3D = _ring.material_override
		rm.emission_energy_multiplier = 3.2 if targeted else 1.2


static func _load_unit_texture(id: String, p_side: String) -> Texture2D:
	var key: String = "%s:%s" % [p_side, id]
	if _tex_cache.has(key):
		return _tex_cache[key]
	var folder: String = "heroes" if p_side == "ally" else "enemies"
	var res_path: String = "res://assets/%s/%s.png" % [folder, id]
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
