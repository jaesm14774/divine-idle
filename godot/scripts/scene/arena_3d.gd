class_name Arena3D
extends Node3D
## Forward+ 3D battle arena. It is a *director*: the simulation resolves a cast and all its hits in one
## 0.1 s step, and this node turns that batch into a readable sequence on its own clock:
##   wind-up at the caster -> something travels -> each hit lands on its target -> death -> next wave.
## The simulation is paused (GameSession.hold) only while a wave change or a result is being shown.

signal unit_selected(uid: int, side: String)
signal floating_text_requested(screen_pos: Vector2, text: String, color: Color, scale_mult: float)
signal skill_called(info: Dictionary) ## {name, unit, unit_id, side, is_ult, skill_id, color, divine}
signal wave_started(wave: int, total: int, battle: BattleEngine)
signal stage_started(battle: BattleEngine)
signal battle_resolved(battle: BattleEngine)

const Styles := preload("res://scripts/scene/vfx_styles.gd")
const S := Styles.Shape

const BASE_CAM_TARGET := Vector3(0.0, 2.05, 0.0)
const BASE_CAM_POS := Vector3(0.0, 6.65, 11.3)
## Width (world units) of the battlefield that must stay visible.
const FIT_WIDTH: float = 16.4 # room for five gods per side with their bars apart
const HUD_TOP_PX: float = 46.0
const BACKDROP_DEPTH: float = 34.0
const BACKDROP_DIM := Color(0.70, 0.71, 0.78, 1.0)

const OWN_EVENTS: Array = ["hit", "crit", "heal", "shield", "stun", "interrupt", "domain"]

@onready var camera: Camera3D = $Camera3D
@onready var world_env: WorldEnvironment = $WorldEnvironment
@onready var sun_light: DirectionalLight3D = $SunLight
@onready var rim_light: DirectionalLight3D = $RimLight
@onready var floor_mesh: MeshInstance3D = $Floor
@onready var backdrop_mesh: MeshInstance3D = $Backdrop
@onready var units_root: Node3D = $UnitsRoot
@onready var vfx_manager: VfxManager3D = $VfxManager3D
@onready var artifact_descent: ArtifactDescent3D = $ArtifactDescent3D

var unit_nodes: Dictionary = {} # uid -> Unit3D
var _bg_cache: Dictionary = {}
var _current_bg_id: String = ""
var _shake_power: float = 0.0
var _zoom_timer: float = 0.0
var _zoom_focus: Vector3 = BASE_CAM_TARGET
var _slowmo_timer: float = 0.0
var _floor_mat: ShaderMaterial = null
var _backdrop_mat: StandardMaterial3D = null
var _right_inset_px: float = 0.0
var _bottom_inset_px: float = 170.0
var _backdrop_key: String = ""
var _cam_pos: Vector3 = BASE_CAM_POS
var _cam_target: Vector3 = BASE_CAM_TARGET
var _dim: float = 0.0
var _dim_target_until: float = 0.0

## Presentation clock (battle seconds, runs at game speed) and its pending beats.
var _clock: float = 0.0
var _queue: Array = [] # [{at, seq, fn}]
var _battle_gen: int = 0 ## Bumped by every new battle; queued beats of an older one are dropped.
var _seq: int = 0
var _shown_battle: BattleEngine = null
var _awaiting_wave: bool = false
var _pending_battle: BattleEngine = null ## where the running result -> next battle transition leads
var _hold_until: float = 0.0


## The battle currently on screen. It lags behind GameSession.battle while a result is being shown.
func shown_battle() -> BattleEngine:
	return _shown_battle


## Screen pixels covered by the HUD dock (right) and the hero strip (bottom).
func set_right_inset(px: float) -> void:
	_right_inset_px = maxf(0.0, px)


func set_bottom_inset(px: float) -> void:
	_bottom_inset_px = maxf(0.0, px)


## Base framing (pull back + shift) that keeps the fight inside the un-covered part of the viewport.
func _framing() -> Array:
	var vp: Vector2 = get_viewport().get_visible_rect().size
	if vp.x < 1.0 or vp.y < 1.0:
		return [BASE_CAM_POS, BASE_CAM_TARGET]
	var usable: float = clampf(1.0 - _right_inset_px / vp.x, 0.35, 1.0)
	var offset: Vector3 = BASE_CAM_POS - BASE_CAM_TARGET
	var base_dist: float = offset.length()
	var half_tan: float = tan(deg_to_rad(camera.fov) * 0.5)
	var aspect: float = vp.x / vp.y
	var need_w: float = FIT_WIDTH / (usable * 2.0 * half_tan * aspect)
	var usable_h: float = clampf(1.0 - (_bottom_inset_px + HUD_TOP_PX) / vp.y, 0.35, 1.0)
	var need_h: float = 7.4 / (usable_h * 2.0 * half_tan)
	var k: float = maxf(need_w, need_h) / base_dist
	var visible_h: float = 2.0 * (base_dist * k) * half_tan
	var shift: float = visible_h * aspect * (1.0 - usable) * 0.5
	# Centre vertically between the top bar and the hero strip
	var lift: float = visible_h * (_bottom_inset_px - HUD_TOP_PX) / vp.y * 0.5
	var target: Vector3 = BASE_CAM_TARGET + Vector3(shift, -lift, 0.0)
	return [target + offset * k, target]


func _al(node_name: String) -> Node:
	return get_tree().root.get_node(node_name)


func _ready() -> void:
	_setup_environment()
	_setup_stage_geometry()
	camera.position = BASE_CAM_POS
	camera.look_at(BASE_CAM_TARGET, Vector3.UP)
	_cam_pos = BASE_CAM_POS
	_cam_target = BASE_CAM_TARGET


func _setup_environment() -> void:
	var env := Environment.new()
	env.background_mode = Environment.BG_COLOR
	env.background_color = Color(0.035, 0.048, 0.075, 1.0)
	env.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	env.ambient_light_color = Color(0.42, 0.46, 0.56, 1.0)
	env.ambient_light_energy = 0.85
	env.tonemap_mode = Environment.TONE_MAPPER_ACES
	env.tonemap_exposure = 1.05
	env.glow_enabled = true
	env.glow_intensity = 0.80
	env.glow_strength = 1.0
	env.glow_bloom = 0.04
	env.glow_hdr_threshold = 1.15
	world_env.environment = env


func _setup_stage_geometry() -> void:
	_floor_mat = ShaderMaterial.new()
	_floor_mat.shader = load("res://shaders/arena_floor.gdshader")
	_floor_mat.render_priority = -6
	floor_mesh.material_override = _floor_mat

	_backdrop_mat = StandardMaterial3D.new()
	_backdrop_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	_backdrop_mat.albedo_color = BACKDROP_DIM
	backdrop_mesh.material_override = _backdrop_mat
	backdrop_mesh.mesh = QuadMesh.new()


## The painting covers exactly the un-covered battlefield, so its own floor is the floor we fight on.
func _layout_backdrop(pos: Vector3, target: Vector3) -> void:
	var vp: Vector2 = get_viewport().get_visible_rect().size
	var key: String = "%s|%s|%s|%s" % [vp, _right_inset_px, _bottom_inset_px, _current_bg_id]
	if key == _backdrop_key or vp.y < 1.0:
		return
	_backdrop_key = key
	var xf := Transform3D(Basis.IDENTITY, pos).looking_at(target, Vector3.UP)
	var px_to_world: float = 2.0 * BACKDROP_DEPTH * tan(deg_to_rad(camera.fov) * 0.5) / vp.y
	var area := Vector2(vp.x - _right_inset_px, vp.y - _bottom_inset_px - HUD_TOP_PX)
	var tex: Texture2D = _backdrop_mat.albedo_texture
	var aspect: float = 16.0 / 9.0 if tex == null else float(tex.get_width()) / float(tex.get_height())
	var img_w: float = maxf(area.x, area.y * aspect) * 1.10
	(backdrop_mesh.mesh as QuadMesh).size = Vector2(img_w, img_w / aspect) * px_to_world
	var center := Vector2(area.x * 0.5 - vp.x * 0.5, vp.y * 0.5 - (HUD_TOP_PX + area.y * 0.5))
	backdrop_mesh.transform = Transform3D(xf.basis, xf * Vector3(center.x * px_to_world, center.y * px_to_world, -BACKDROP_DEPTH))


# ---------------------------------------------------------------- timeline

func _speed() -> float:
	return clampf(float(_al("GameSession").game_speed), 1.0, 6.0)


func _at(delay: float, fn: Callable) -> float:
	_seq += 1
	var at: float = _clock + maxf(0.0, delay)
	_queue.append({"at": at, "seq": _seq, "fn": fn})
	return at


func _queue_end() -> float:
	var e: float = _clock
	for q in _queue:
		e = maxf(e, float(q["at"]))
	return e


func _run_queue(delta: float) -> void:
	_clock += delta * _speed()
	var due: Array = []
	var later: Array = []
	for q in _queue:
		if float(q["at"]) <= _clock:
			due.append(q)
		else:
			later.append(q)
	if due.is_empty():
		return
	_queue = later
	due.sort_custom(func(a, b): return a["seq"] < b["seq"] if is_equal_approx(a["at"], b["at"]) else a["at"] < b["at"])
	var gen: int = _battle_gen
	for q in due:
		# A callback may start the next battle (result card ends, team changed): what is left of the
		# old battle's beats must not play over the new one (stray damage numbers, banners).
		if _battle_gen != gen:
			break
		(q["fn"] as Callable).call()


## A battle object replaced the previous one. If the old one just ended, let its last hits and the
## result card play first; otherwise (formation change, new challenge...) cut straight to the new one.
func sync_battle(battle: BattleEngine) -> void:
	if battle == null:
		return
	if _shown_battle != null and _shown_battle.done and _shown_battle != battle:
		# Clicking "next step" or changing the team during the result card replaces the battle again:
		# keep the one transition that is already running and only change where it leads.
		var running: bool = _pending_battle != null
		_pending_battle = battle
		if running:
			return
		var old: BattleEngine = _shown_battle
		var settle: float = _queue_end() - _clock + 0.45
		var show_s: float = (1.35 if old.won else 2.3) * minf(1.6, _speed())
		_at(settle, func(): battle_resolved.emit(old))
		_at(settle + show_s, func(): _begin_battle(_pending_battle))
		_hold(settle + show_s + 0.1)
		return
	_begin_battle(battle)


## Keeps the simulation waiting for `seconds` of the presentation clock. Re-asserted every frame, so changing
## the game speed in the middle cannot let the fight run ahead of what is on screen.
func _hold(seconds: float) -> void:
	_hold_until = maxf(_hold_until, _clock + seconds)
	_al("GameSession").hold(seconds / _speed())


func _begin_battle(battle: BattleEngine) -> void:
	_battle_gen += 1
	_queue.clear()
	_pending_battle = null
	_hold_until = _clock
	_awaiting_wave = false
	_shown_battle = battle
	vfx_manager.clear_all()
	artifact_descent.clear()
	_dim_target_until = _clock
	_zoom_timer = 0.0
	_apply_chapter_bg(_backdrop_id(battle))
	for child in units_root.get_children():
		units_root.remove_child(child)
		child.queue_free()
	unit_nodes.clear()
	var spots: Dictionary = _formation_spots(battle.allies)
	for u in battle.allies:
		_spawn_unit_node(u, 0.0, spots[int(u["uid"])])
	_spawn_enemies(battle)
	stage_started.emit(battle)
	_hold(1.05)


func _backdrop_id(battle: BattleEngine) -> String:
	var ch: Dictionary = _al("GameSession").active_challenge
	match str(ch.get("mode", "")):
		"tower": return "tower"
		"arena": return "arena"
		"dungeon":
			var did: String = str(ch.get("dungeon_id", ""))
			if ResourceLoader.exists("res://assets/bg/%s.png" % did):
				return did
	return str(_al("GameData").chapter_of(battle.stage).get("id", "c1"))


func _apply_chapter_bg(bg_id: String) -> void:
	if bg_id == _current_bg_id:
		return
	_current_bg_id = bg_id
	var tex: Texture2D = _load_bg_texture(bg_id)
	if tex != null and _backdrop_mat != null:
		_backdrop_mat.albedo_texture = tex
		_backdrop_key = ""


func _load_bg_texture(bg_id: String) -> Texture2D:
	if _bg_cache.has(bg_id):
		return _bg_cache[bg_id]
	var res_path: String = "res://assets/bg/%s.png" % bg_id
	var tex: Texture2D = null
	if ResourceLoader.exists(res_path):
		tex = load(res_path)
	if tex == null and FileAccess.file_exists(res_path):
		var img := Image.new()
		if img.load(ProjectSettings.globalize_path(res_path)) == OK:
			tex = ImageTexture.create_from_image(img)
	_bg_cache[bg_id] = tex
	return tex


func _spawn_enemies(battle: BattleEngine) -> void:
	var fresh: Array = battle.enemies.filter(func(e): return bool(e["alive"]) and not unit_nodes.has(int(e["uid"])))
	var spots: Dictionary = _formation_spots(fresh)
	for i in range(fresh.size()):
		_spawn_unit_node(fresh[i], 0.12 * float(i), spots[int(fresh[i]["uid"])])


func _spawn_unit_node(u: Dictionary, delay: float, spot: Vector3) -> void:
	var node := Unit3D.new()
	var pos: Vector3 = _free_spot(spot, str(u["side"]))
	node.setup(u, pos)
	node.unit_clicked.connect(func(clicked_uid: int, clicked_side: String): unit_selected.emit(clicked_uid, clicked_side))
	units_root.add_child(node)
	unit_nodes[int(u["uid"])] = node
	node.enter(delay)
	if node.side == "enemy":
		vfx_manager.arrive(pos, {"edge": Color(0.62, 0.05, 0.12), "core": Color(1.0, 0.42, 0.36)}, delay)


## Front rank stands nearest the middle, then each unit steps back and alternates near / far.
## The camera is low, so units must differ in x: two sharing a column would read as one.
func _formation_spots(units: Array) -> Dictionary:
	var spots: Dictionary = {}
	var line: Array = []
	for u in units:
		if str(u["side"]) == "enemy" and str(u.get("arch", "")) == "boss":
			spots[int(u["uid"])] = Vector3(3.7, 0.0, -0.3)
		else:
			line.append(u)
	line.sort_custom(func(a, b):
		var da: float = float(a.get("depth", 0)) * 10.0 + float(a.get("lane", 1.0))
		var db: float = float(b.get("depth", 0)) * 10.0 + float(b.get("lane", 1.0))
		return int(a["uid"]) < int(b["uid"]) if is_equal_approx(da, db) else da < db)
	var n: int = line.size()
	# Five gods used to fit in a third of the screen with their bars stacked (playtest). Use the open middle
	# and a deeper split between the near and far rows.
	var step: float = 1.7 if n <= 1 else minf(1.7, 5.0 / float(n - 1))
	for i in range(n):
		var dir: float = -1.0 if str(line[i]["side"]) == "ally" else 1.0
		var x: float = (2.0 if n <= 3 else 1.3) + step * float(i)
		if not spots.is_empty() and dir > 0.0 and units.size() > n:
			x = 1.3 if i % 2 == 0 else 6.2 # minions flank the boss
		var z: float = 1.55 if i % 2 == 0 else -2.05
		# Perspective pulls the far row towards the middle, right behind the near row: undo that
		spots[int(line[i]["uid"])] = Vector3(x * (1.0 - z / 14.0) * dir, 0.0, z)
	return spots


func _free_spot(pos: Vector3, side: String) -> Vector3:
	var dir: float = -1.0 if side == "ally" else 1.0
	for _try in range(6):
		var clash: bool = false
		for n in unit_nodes.values():
			if is_instance_valid(n) and n.side == side and n.alive:
				var need: float = 2.3 if n.is_boss else 1.25
				var d: Vector3 = n.home_pos - pos
				if Vector2(d.x, d.z * 0.8).length() < need:
					clash = true
					break
		if not clash:
			return pos
		pos += Vector3(0.85 * dir, 0.0, 0.55 if pos.z <= 0.4 else -0.75)
		pos.x = clampf(pos.x, -6.6, 6.6)
		pos.z = clampf(pos.z, -2.2, 2.4)
	return pos


# ---------------------------------------------------------------- per-frame state

func update_unit_states(battle: BattleEngine) -> void:
	if battle == null or battle != _shown_battle:
		return
	# Newly split / summoned enemies (a new wave is spawned by its own beat instead)
	if not _awaiting_wave:
		_spawn_enemies(battle)
	var danger: float = -1.0
	for e in battle.enemies:
		if bool(e["alive"]) and float(e.get("charge_left", 0.0)) > 0.0 and Styles.form_of((e["charge_skill"] as Dictionary).get("effects", [])) == "rain":
			danger = maxf(danger, _charge_ratio(e))
	for u in battle.allies:
		_sync_unit(u, battle, danger)
	if not _awaiting_wave:
		for e in battle.enemies:
			_sync_unit(e, battle, -1.0)
	_update_domain_atmosphere(battle.active_domain)


func _charge_ratio(u: Dictionary) -> float:
	return clampf(1.0 - float(u["charge_left"]) / maxf(0.1, float(u["charge_max"])), 0.0, 1.0)


func _sync_unit(u: Dictionary, battle: BattleEngine, danger: float) -> void:
	var n: Unit3D = unit_nodes.get(int(u["uid"]), null)
	if n == null or not is_instance_valid(n):
		return
	var is_enemy: bool = n.side == "enemy"
	var charging: bool = float(u.get("charge_left", 0.0)) > 0.0
	n.sync_state({
		"hp": float(u["hp"]) / maxf(1.0, float(u["max_hp"])),
		"shield": _shield_ratio(u),
		"alive": bool(u["alive"]),
		"stun": float(u["stun"]) > 0.0,
		"burn": not (u["dots"] as Array).is_empty(),
		"exposed": is_enemy and battle._is_exposed(u),
		"targeted": is_enemy and int(u["uid"]) == battle.manual_target_uid,
		"ready": not is_enemy and float(u["skill_cd"]) <= 0.0 and float(u["stun"]) <= 0.0 and float(u["silence"]) <= 0.0,
		"charge": _charge_ratio(u) if charging else -1.0,
		"danger": danger,
		"tag": _status_tag(u),
	})


func _shield_ratio(u: Dictionary) -> float:
	var total: float = 0.0
	for sh in u["shields"]:
		total += float(sh["amt"])
	return total / maxf(1.0, float(u["max_hp"]))


func _status_tag(u: Dictionary) -> String:
	if float(u.get("charge_left", 0.0)) > 0.0:
		var left_a: float = float(u["charge_left"])
		# Never "0.0": under a tenth of a second the move is landing now
		return "⚠ %s %s" % [str((u["charge_skill"] as Dictionary).get("name", "蓄力")), ("%.1f" % left_a) if left_a >= 0.1 else "！"]
	if float(u["stun"]) > 0.0:
		return "眩暈"
	if float(u["silence"]) > 0.0:
		return "沉默"
	if float(u["taunt"]) > 0.0:
		return "嘲諷"
	return ""


# ---------------------------------------------------------------- events -> beats

func _node_of(uid: int) -> Unit3D:
	var n: Unit3D = unit_nodes.get(uid, null)
	return n if n != null and is_instance_valid(n) else null


func handle_battle_events(events: Array, battle: BattleEngine) -> void:
	if battle != _shown_battle:
		return
	var used: Dictionary = {}
	for i in range(events.size()):
		if used.has(i):
			continue
		var ev: Dictionary = events[i]
		match str(ev.get("type", "")):
			"wave":
				_on_wave(ev, battle)
			"cast":
				_play_cast(ev, _collect_own(events, i, int(ev.get("actor", -1)), used), battle)
			"ult":
				_play_divine(ev, _collect_own(events, i, -2, used), battle)
			"pet":
				_play_pet(ev, _collect_own(events, i, -1, used))
			"hit", "crit":
				_play_basic(ev)
			"dot":
				_queue_hit(ev, 0.0, Styles.style_of("fire"), true, false)
			"heal":
				_queue_heal(ev, 0.0)
			"shield":
				_queue_shield(ev, 0.0)
			"stun":
				_queue_stun(ev, 0.0)
			"interrupt":
				_queue_interrupt(ev, 0.0)
			"dodge":
				_queue_dodge(ev, 0.14)
			"charge":
				_on_charge(ev)
			"phase":
				_on_phase(ev)
			"death":
				_queue_death(ev)


## Everything a cast caused follows it in the same batch with the same actor.
## actor -2 (divine skill, whose event names no caster): adopt the actor of the first follow-up.
func _collect_own(events: Array, from: int, actor: int, used: Dictionary) -> Array:
	var own: Array = []
	for j in range(from + 1, events.size()):
		var e: Dictionary = events[j]
		var t: String = str(e.get("type", ""))
		if t in ["cast", "wave", "ult", "pet"] or float(e.get("t", 0.0)) != float(events[from].get("t", 0.0)):
			break
		if t == "dodge" and actor != -1:
			own.append(e)
			used[j] = true
		elif (t in OWN_EVENTS or (t == "dot" and actor != -1)) and not used.has(j):
			if actor == -2:
				actor = int(e.get("actor", -1))
			if int(e.get("actor", -1)) == actor:
				own.append(e)
				used[j] = true
	return own


func _on_wave(ev: Dictionary, battle: BattleEngine) -> void:
	var w: int = int(ev.get("wave", 1))
	if w <= 1:
		return
	_awaiting_wave = true
	var settle: float = _queue_end() - _clock + 0.42
	_at(settle, func():
		_awaiting_wave = false
		for uid in unit_nodes.keys():
			var n: Unit3D = unit_nodes[uid]
			if is_instance_valid(n) and n.side == "enemy":
				n.queue_free()
				unit_nodes.erase(uid)
		_spawn_enemies(battle)
		wave_started.emit(w, int(ev.get("total", 3)), battle)
	)
	_hold(settle + 0.75)


func _on_charge(ev: Dictionary) -> void:
	var n: Unit3D = _node_of(int(ev.get("actor", -1)))
	if n == null:
		return
	vfx_manager.fx(S.RING, n.chest(), Vector2(5.0, 5.0), {"edge": Color(1.0, 0.12, 0.05), "core": Color(1.0, 0.7, 0.4)}, 0.5, {"p0": 1.0, "p1": 0.2, "size_to": Vector2(2.0, 2.0)})
	_al("AudioManager").play_sfx("warn")


func _on_phase(ev: Dictionary) -> void:
	var n: Unit3D = _node_of(int(ev.get("actor", -1)))
	if n == null:
		return
	vfx_manager.shockwave(n.home_pos, {"edge": Color(0.9, 0.06, 0.08), "core": Color(1.0, 0.6, 0.4)}, 13.0)
	vfx_manager.strike(n.home_pos, Styles.style_of("blood"), 0.05, 1.8)
	_shake_power = maxf(_shake_power, 0.8)
	_dim_for(0.9)
	_float(n.head() + Vector3(0.0, 0.7, 0.0), "⚠ " + str(ev.get("label", "魔王階段")), Color(1.0, 0.42, 0.36), 2.0)
	_al("AudioManager").play_sfx("boom")


# ---- basic attacks ----

func _play_basic(ev: Dictionary) -> void:
	var a: Unit3D = _node_of(int(ev.get("actor", -1)))
	var t: Unit3D = _node_of(int(ev.get("target", -1)))
	if t == null:
		return
	if a == null: # reflected damage
		_queue_hit(ev, 0.16, Styles.style_of("light"), true, true)
		return
	var st: Dictionary = a.style
	if bool(st["melee"]):
		var dir: float = 1.0 if t.home_pos.x > a.home_pos.x else -1.0
		var reach: float = 1.9 if (a.is_boss or t.is_boss) else 1.25
		a.dash_to(t.home_pos - Vector3(reach * dir, 0.0, -0.05), 0.13, 0.05, 0.24)
		_at(0.10, func(): vfx_manager.rush_slash(t.home_pos + Vector3(-0.35 * dir, 0.0, 0.1), st, 0.0, randi() % 5, 0.72))
		_queue_hit(ev, 0.14, st, true, true)
	else:
		a.trigger_cast_light()
		vfx_manager.projectile(a.chest() + Vector3(0.5 if a.side == "ally" else -0.5, 0.1, 0.1), t.chest(), st, 0.04, 0.22, 0.72, 0.35)
		_queue_hit(ev, 0.26, st, true, true)


# ---- skills ----

func _effects_of(ev: Dictionary, battle: BattleEngine) -> Array:
	var sk: Dictionary = _al("GameData").skill_by_id.get(str(ev.get("skill_id", "")), {})
	if not sk.is_empty():
		return sk.get("effects", [])
	for e in battle.enemies:
		if int(e["uid"]) == int(ev.get("actor", -1)):
			return (e.get("enemy_skill", {}) as Dictionary).get("effects", [])
	return []


func _play_cast(ev: Dictionary, own: Array, battle: BattleEngine) -> void:
	var a: Unit3D = _node_of(int(ev.get("actor", -1)))
	if a == null:
		for e in own:
			_queue_generic(e, 0.0, Styles.style_of("holy"))
		return
	var st: Dictionary = a.style
	var is_ult: bool = bool(ev.get("is_ult", false))
	var effects: Array = _effects_of(ev, battle)
	# An ultimate names itself first; its hits land once the cut-in has slid away
	var windup: float = 0.78 if is_ult else 0.24
	a.trigger_cast(is_ult)
	vfx_manager.cast_circle(a.home_pos, st, is_ult)
	_al("AudioManager").play_sfx("ult" if is_ult else "cast")
	skill_called.emit({
		"name": str(ev.get("skill_name", "")), "unit": a.display_name, "unit_id": a.unit_id, "side": a.side,
		"is_ult": is_ult, "skill_id": str(ev.get("skill_id", "")), "color": st["edge"], "core": st["core"],
		"tags": Styles.tags_of(effects), "pos": project_world_to_screen(a.head() + Vector3(0.0, 0.55, 0.0)),
	})
	if is_ult:
		_dim_for(1.5)
		_trigger_camera_zoom(a.home_pos + Vector3(0.0, 1.2, 0.0), 0.42 / _speed())
		_hold(0.72)

	var last: float = _stage_offense(a, st, own, effects, windup, is_ult, battle)
	_stage_support(a, st, own, effects, windup + 0.05, battle)
	for e in own:
		var et: String = str(e.get("type", ""))
		if et == "stun":
			_queue_stun(e, last + 0.02)
		elif et == "interrupt":
			_queue_interrupt(e, last + 0.02)
		elif et == "dodge":
			_queue_dodge(e, last)


## Plays the attacking half of a skill and returns when its last hit lands.
func _stage_offense(a: Unit3D, st: Dictionary, own: Array, effects: Array, windup: float, is_ult: bool, battle: BattleEngine) -> float:
	var by_target: Dictionary = {} # uid -> Array of hit events
	var order: Array = []
	for e in own:
		if str(e["type"]) in ["hit", "crit", "dot"]:
			var tid: int = int(e["target"])
			if tid == a.uid:
				_queue_hit(e, windup, st, true, false)
				continue
			if not by_target.has(tid):
				by_target[tid] = []
				order.append(tid)
			by_target[tid].append(e)
	var form: String = Styles.form_of(effects)
	if form == "support":
		return windup
	var foe_dir: float = 1.0 if a.side == "ally" else -1.0
	var nodes: Array = []
	for tid in order:
		var n: Unit3D = _node_of(tid)
		if n != null:
			nodes.append(n)
	if nodes.is_empty():
		# Pure control / burn skills deal no direct damage: aim at whoever the effect touches.
		for u in (battle.enemies if a.side == "ally" else battle.allies):
			var n: Unit3D = _node_of(int(u["uid"]))
			if n != null and bool(u["alive"]):
				nodes.append(n)
				if form == "volley":
					break
	if nodes.is_empty():
		return windup
	var center := Vector3.ZERO
	for n in nodes:
		center += n.home_pos
	center /= float(nodes.size())
	var big: float = 1.35 if is_ult else 1.0
	var last: float = windup
	var step: float = 0.10

	match form:
		"volley":
			var n: Unit3D = nodes[0]
			var hits: Array = by_target.get(n.uid, [])
			var count: int = maxi(1, hits.size())
			if bool(st["melee"]):
				a.dash_to(n.home_pos - Vector3(1.35 * foe_dir * (1.4 if n.is_boss else 1.0), 0.0, -0.05), 0.13, step * float(count) + 0.10, 0.26, 0.35 if is_ult else 0.0, windup - 0.13)
				for k in range(maxi(count, 2 if is_ult else 1)):
					vfx_manager.rush_slash(n.home_pos, st, windup + step * float(k), k, 1.25 * big)
			else:
				var shots: int = maxi(count, 3 if is_ult else 1)
				for k in range(shots):
					var side_off := Vector3(0.3 * foe_dir, 0.5 * sin(float(k) * 2.1), 0.1)
					vfx_manager.projectile(a.chest() + side_off, n.chest(), st, windup + step * float(k), 0.24, 1.35 * big, [0.9, -0.5, 1.5, 0.2, 1.1][k % 5])
				windup += 0.24
			for k in range(hits.size()):
				last = windup + step * float(k)
				_queue_hit(hits[k], last, st, false, true, k + 1, hits.size())
			for extra in nodes.slice(1): # splash targets
				for e in by_target.get(extra.uid, []):
					last += 0.05
					_queue_hit(e, last, st, false, true)
		"line":
			var far: Vector3 = nodes[0].chest()
			for n in nodes:
				if absf(n.home_pos.x) > absf(far.x):
					far = n.chest()
			var from: Vector3 = a.chest() + Vector3(0.5 * foe_dir, 0.1, 0.0)
			vfx_manager.beam(from, from + (far - from) * 1.35, st, windup, 1.7 * big)
			_at(windup, func(): _shake_power = maxf(_shake_power, 0.4))
			for n in nodes:
				var hits: Array = by_target.get(n.uid, [])
				for k in range(hits.size()):
					var at: float = windup + 0.06 + step * float(k)
					last = maxf(last, at)
					_queue_hit(hits[k], at, st, false, true, k + 1, hits.size())
		"row":
			a.dash_to(center - Vector3(1.5 * foe_dir, 0.0, -0.05), 0.20, 0.22, 0.28, 1.5, windup - 0.05)
			windup += 0.16
			vfx_manager.slam(center, st, windup, big)
			if str(st["rain"]) == "bolt":
				for n in nodes:
					vfx_manager.strike(n.home_pos, st, windup + 0.04, big)
			_at(windup, func(): _shake_power = maxf(_shake_power, 0.65))
			for n in nodes:
				var hits: Array = by_target.get(n.uid, [])
				for k in range(hits.size()):
					var at: float = windup + step * float(k)
					last = maxf(last, at)
					_queue_hit(hits[k], at, st, false, true, k + 1, hits.size())
		"rain":
			last = _stage_rain(nodes, by_target, center, st, windup + 0.10, is_ult, foe_dir)
	return last


## Whole-side attacks: a warning circle on the ground, then strikes on every target plus stray ones around.
func _stage_rain(nodes: Array, by_target: Dictionary, center: Vector3, st: Dictionary, start: float, is_ult: bool, foe_dir: float) -> float:
	var big: float = 1.3 if is_ult else 1.0
	var last: float = start
	vfx_manager.fx(S.CIRCLE, Vector3(center.x, 0.05, center.z), Vector2(7.5, 7.5) * big, st, start + 0.75, {"layer": "flat", "hdr": 2.2})
	if str(st["rain"]) == "wave":
		var from := Vector3(-7.5 * foe_dir + center.x * 0.4, 0.0, 0.0)
		vfx_manager.wave_sweep(from, Vector3(center.x + 3.0 * foe_dir, 0.0, 0.0), st, maxf(0.0, start - 0.32), 0.55)
	var strays: int = 9 if is_ult else 5
	for k in range(strays):
		var p := Vector3(center.x + randf_range(-2.6, 2.6), 0.0, randf_range(-1.9, 2.2))
		vfx_manager.strike(p, st, start + randf_range(0.0, 0.42 if is_ult else 0.26), 0.62)
	var i: int = 0
	for n in nodes:
		var hits: Array = by_target.get(n.uid, [])
		var count: int = maxi(1, hits.size())
		for k in range(count):
			var at: float = start + 0.06 * float(i) + 0.13 * float(k)
			last = maxf(last, at)
			vfx_manager.strike(n.home_pos, st, at, big)
			if k < hits.size():
				_queue_hit(hits[k], at, st, false, true, k + 1, hits.size())
		i += 1
	_at(start, func():
		_shake_power = maxf(_shake_power, 0.85 if is_ult else 0.5)
		_al("AudioManager").play_sfx(str(st["sfx"]))
	)
	return last


func _stage_support(a: Unit3D, st: Dictionary, own: Array, effects: Array, at: float, battle: BattleEngine) -> void:
	for e in _merge_heals(own):
		match str(e["type"]):
			"heal":
				if int(e.get("target", -1)) == a.uid and Styles.form_of(effects) != "support" and not _has_effect(effects, "heal"):
					_queue_heal(e, at + 0.25) # lifesteal arrives after the hit
				else:
					_queue_heal(e, at)
			"shield":
				_queue_shield(e, at)
			"domain":
				var dc: Color = _domain_color(str(e.get("domain", "pureland")))
				_at(at, func():
					vfx_manager.shockwave(Vector3.ZERO, {"edge": dc, "core": Color(1, 1, 1)}, 18.0)
					_shake_power = maxf(_shake_power, 0.7)
					_dim_for(0.8)
					_al("AudioManager").play_sfx("domain")
				)
	var friends: Array = battle.allies if a.side == "ally" else battle.enemies
	var foes: Array = battle.enemies if a.side == "ally" else battle.allies
	for ef in effects:
		var ty: String = str(ef.get("type", ""))
		var tgt: String = str(ef.get("target", ""))
		match ty:
			"buff", "cdcut", "cleanse", "revive":
				for n in _living_nodes(friends if not tgt.begins_with("enemy") else foes, a if tgt == "self" else null, tgt == "ally_lowhp"):
					if ty == "cleanse":
						vfx_manager.cleanse(n.home_pos, at)
					else:
						vfx_manager.buff(n.home_pos, {"edge": Color(1.0, 0.60, 0.10), "core": Color(1.0, 0.96, 0.62)}, at + 0.08)
			"debuff":
				for n in _living_nodes(foes, null, tgt in ["enemy_one", "enemy_back"]):
					vfx_manager.buff(n.home_pos, {"edge": Color(0.50, 0.12, 0.85), "core": Color(0.92, 0.70, 1.0)}, at + 0.30, true)
			"taunt":
				vfx_manager.fx(S.RING, a.chest(), Vector2(0.8, 0.8), {"edge": Color(1.0, 0.16, 0.10), "core": Color(1.0, 0.8, 0.5)}, 0.6, {"delay": at, "size_to": Vector2(6.5, 6.5), "hdr": 2.2})


## Lifesteal reports one heal per hit; show a single total per unit instead of a tower of "+157".
func _merge_heals(own: Array) -> Array:
	var out: Array = []
	var sum: Dictionary = {}
	for e in own:
		if str(e["type"]) == "heal" and not bool(e.get("revive", false)):
			var tid: int = int(e.get("target", -1))
			if sum.has(tid):
				sum[tid]["amount"] = int(sum[tid].get("amount", 0)) + int(e.get("amount", 0))
				continue
			e = e.duplicate()
			sum[tid] = e
		out.append(e)
	return out


func _has_effect(effects: Array, ty: String) -> bool:
	return effects.any(func(ef): return str(ef.get("type", "")) == ty)


func _living_nodes(list: Array, only: Unit3D, weakest: bool) -> Array:
	if only != null:
		return [only]
	var out: Array = []
	var low: float = 2.0
	for u in list:
		var n: Unit3D = _node_of(int(u["uid"]))
		if n == null or not bool(u["alive"]):
			continue
		if weakest:
			var r: float = float(u["hp"]) / maxf(1.0, float(u["max_hp"]))
			if r < low:
				low = r
				out = [n]
		else:
			out.append(n)
	return out


## Team divine skill: artifact falls, the sky darkens, and the whole side is hit (or healed) at once.
func _play_divine(ev: Dictionary, own: Array, battle: BattleEngine) -> void:
	var fac: String = str(ev.get("faction", "tian"))
	var st: Dictionary = Styles.style_of(str(Styles.FACTION_ELEMENT.get(fac, "holy")))
	artifact_descent.trigger_descent(fac)
	_dim_for(1.9)
	_trigger_camera_zoom(Vector3(0.0, 1.8, 0.0), 0.9 / _speed())
	_hold(0.95)
	_al("AudioManager").play_sfx("ult")
	skill_called.emit({
		"name": str(ev.get("name", "神通")), "unit": "全隊神通", "unit_id": "", "side": "ally", "is_ult": true, "divine": true,
		"skill_id": "", "color": st["edge"], "core": st["core"], "tags": {"perfect": "完美 ×1.5", "good": "良好 ×1.2", "miss": "失準 ×0.85"}.get(str(ev.get("quality", "")), "自動 ×1.0"),
		"pos": Vector2.ZERO,
	})
	var land: float = 0.75
	_at(land, func():
		vfx_manager.shockwave(Vector3.ZERO, st, 17.0)
		_shake_power = maxf(_shake_power, 1.0)
	)
	var by_target: Dictionary = {}
	var foes: Array = []
	for e in own:
		match str(e["type"]):
			"hit", "crit", "dot":
				var n: Unit3D = _node_of(int(e["target"]))
				if n == null:
					continue
				if not by_target.has(n.uid):
					by_target[n.uid] = []
					foes.append(n)
				by_target[n.uid].append(e)
	var last: float = land
	if not foes.is_empty():
		var center := Vector3.ZERO
		for n in foes:
			center += n.home_pos
		last = _stage_rain(foes, by_target, center / float(foes.size()), st, land + 0.05, true, 1.0)
	for e in own:
		_queue_generic(e, last if str(e["type"]) in ["stun", "interrupt"] else land + 0.1, st, true)
	for ef in battle.ult_def.get("effects", []):
		if str(ef.get("type", "")) in ["buff", "cdcut", "cleanse"]:
			for n in _living_nodes(battle.allies, null, false):
				vfx_manager.buff(n.home_pos, st, land + 0.15)


func _play_pet(ev: Dictionary, own: Array) -> void:
	var st: Dictionary = Styles.style_of("wood")
	var from := Vector3(-3.2, 3.4, 0.0)
	_float(from, "✦ " + str(ev.get("name", "神獸技")), Color(0.65, 0.96, 0.78), 1.25)
	vfx_manager.fx(S.LOTUS, from, Vector2(1.6, 1.6), st, 0.7, {"spin": 2.0})
	for e in own:
		var n: Unit3D = _node_of(int(e.get("target", -1)))
		if n == null:
			continue
		if str(e["type"]) in ["hit", "crit"]:
			vfx_manager.projectile(from, n.chest(), st, 0.1, 0.25, 1.1, 0.6)
			_queue_hit(e, 0.35, st, false, true)
		else:
			_queue_generic(e, 0.1, st)


func _queue_generic(e: Dictionary, at: float, st: Dictionary, skip_hits: bool = false) -> void:
	match str(e["type"]):
		"hit", "crit", "dot":
			if not skip_hits:
				_queue_hit(e, at, st, false, true)
		"heal": _queue_heal(e, at)
		"shield": _queue_shield(e, at)
		"stun": _queue_stun(e, at)
		"interrupt": _queue_interrupt(e, at)
		"dodge": _queue_dodge(e, at)


# ---- single beats ----

func _reserve(n: Unit3D, at: float) -> void:
	n.pending_hits += 1
	n.busy_until = maxf(n.busy_until, _clock + at)


## One damage number landing. idx/total describe its place in a multi-hit skill (the last one shows the sum).
func _queue_hit(ev: Dictionary, delay: float, st: Dictionary, light: bool, show_vfx: bool, idx: int = 1, total: int = 1) -> void:
	var n: Unit3D = _node_of(int(ev.get("target", -1)))
	if n == null:
		return
	_reserve(n, delay)
	_at(delay, func():
		if not is_instance_valid(n):
			return
		n.pending_hits -= 1
		var etype: String = str(ev.get("type", "hit"))
		var power: int = {"heavy": 2, "medium": 1}.get(str(ev.get("tier", "small")), 0)
		var crit: bool = etype == "crit"
		var is_dot: bool = etype == "dot"
		n.trigger_hit(0 if is_dot else power, 1.0 if n.side == "enemy" else -1.0)
		if show_vfx:
			vfx_manager.impact(n.home_pos, st, power, crit, 0.0, light)
			vfx_manager.sparks(n.chest(), st, "burst", power >= 2 or crit)
		var shake: float = [0.0, 0.16, 0.42][power] * (0.6 if light else 1.0) + (0.12 if crit else 0.0)
		_shake_power = maxf(_shake_power, shake)
		_al("AudioManager").play_sfx("crit" if crit else ("hit" if light else str(st.get("sfx", "hit"))))
		var hurt: bool = n.side == "ally"
		var col: Color = Color(1.0, 0.36, 0.30) if hurt else (Color(1.0, 0.86, 0.24) if crit else (Color(1.0, 0.62, 0.26) if is_dot else Color(1.0, 1.0, 1.0)))
		var big: float = (1.0 if light else 1.35) + (0.45 if crit else 0.0) + 0.2 * float(power)
		if hurt:
			big *= 0.8
		var txt: String = _num(int(ev.get("amount", 0))) + ("！" if crit else "")
		if is_dot:
			txt = "灼 " + txt
			big = 0.95
		_float(n.chest() + Vector3(0.0, 0.55, 0.0), txt, col, big)
		if total > 2 and idx == total and n.side == "enemy" and _speed() < 2.5:
			_float(n.head() + Vector3(0.0, 0.1, 0.0), "%d 連擊" % total, st["core"], 1.25)
	)


func _queue_heal(ev: Dictionary, delay: float) -> void:
	var n: Unit3D = _node_of(int(ev.get("target", -1)))
	if n == null:
		return
	var is_revive: bool = bool(ev.get("revive", false))
	if is_revive:
		delay = maxf(delay, n.busy_until - _clock + 0.05)
	_at(delay, func():
		if not is_instance_valid(n):
			return
		var amt: int = int(ev.get("amount", 0))
		if is_revive:
			n.rise()
			vfx_manager.revive(n.home_pos)
			_float(n.head(), "復活！", Color(1.0, 0.88, 0.42), 1.9)
			_al("AudioManager").play_sfx("bell")
			return
		if amt <= 0:
			return
		vfx_manager.heal(n.home_pos)
		_float(n.chest() + Vector3(0.0, 0.7, 0.0), "+" + _num(amt), Color(0.42, 1.0, 0.56), 1.15)
		_al("AudioManager").play_sfx("heal")
	)


func _queue_shield(ev: Dictionary, delay: float) -> void:
	var n: Unit3D = _node_of(int(ev.get("target", -1)))
	var amt: int = int(ev.get("amount", 0))
	if n == null or amt <= 0:
		return
	_reserve(n, delay)
	_at(delay, func():
		if not is_instance_valid(n):
			return
		n.pending_hits -= 1
		vfx_manager.shield(n.home_pos)
		_float(n.chest() + Vector3(0.0, 0.2, 0.0), "護盾 " + _num(amt), Color(0.56, 0.90, 1.0), 1.05)
		_al("AudioManager").play_sfx("shield")
	)


func _queue_stun(ev: Dictionary, delay: float) -> void:
	var n: Unit3D = _node_of(int(ev.get("target", -1)))
	if n == null:
		return
	_reserve(n, delay)
	_at(delay, func():
		if is_instance_valid(n):
			n.pending_hits -= 1
		if is_instance_valid(n) and n.alive:
			vfx_manager.fx(S.RING, n.head(), Vector2(0.5, 0.3), {"edge": Color(1.0, 0.70, 0.08), "core": Color(1.0, 0.97, 0.7)}, 0.35, {"size_to": Vector2(2.6, 1.2)})
	)


func _queue_interrupt(ev: Dictionary, delay: float) -> void:
	var n: Unit3D = _node_of(int(ev.get("target", -1)))
	if n == null:
		return
	_at(delay, func():
		if not is_instance_valid(n):
			return
		vfx_manager.interrupt(n.home_pos)
		_shake_power = maxf(_shake_power, 0.7)
		_float(n.head() + Vector3(0.0, 0.5, 0.0), "⚡ 打斷成功！", Color(0.52, 0.95, 1.0), 2.1)
		_al("AudioManager").play_sfx("thunder")
	)


func _queue_dodge(ev: Dictionary, delay: float) -> void:
	var n: Unit3D = _node_of(int(ev.get("target", -1)))
	if n == null:
		return
	_at(delay, func():
		if is_instance_valid(n):
			n.dash_to(n.home_pos + Vector3(0.7, 0.0, 0.0), 0.08, 0.05, 0.16)
			_float(n.chest(), "閃避", Color(0.76, 0.86, 1.0), 1.1)
	)


func _queue_death(ev: Dictionary) -> void:
	var n: Unit3D = _node_of(int(ev.get("target", -1)))
	if n == null:
		return
	_at(n.busy_until - _clock + 0.03, func():
		if not is_instance_valid(n):
			return
		n.die()
		var big: bool = bool(ev.get("is_boss", false))
		vfx_manager.death(n.home_pos, {"edge": Color(0.95, 0.30, 0.10), "core": Color(1.0, 0.90, 0.55)} if n.side == "enemy" else {"edge": Color(0.30, 0.36, 0.62), "core": Color(0.8, 0.85, 1.0)}, big)
		_al("AudioManager").play_sfx("boom" if big else "death")
		if n.side == "ally":
			_float(n.head(), "%s 倒下" % n.display_name, Color(1.0, 0.42, 0.36), 1.4)
		if big and _speed() <= 1.01:
			_slowmo_timer = 0.55
			_shake_power = maxf(_shake_power, 1.0)
	)


static func _num(n: int) -> String:
	if n >= 100000000:
		return "%.1f億" % (float(n) / 1.0e8)
	if n >= 100000:
		return "%.1f萬" % (float(n) / 1.0e4)
	return str(n)


func _float(world_pos: Vector3, text: String, col: Color, scale_mult: float) -> void:
	floating_text_requested.emit(project_world_to_screen(world_pos), text, col, scale_mult)


# ---------------------------------------------------------------- camera & atmosphere

func project_world_to_screen(world_pos: Vector3) -> Vector2:
	if camera == null:
		return Vector2(640, 320)
	return camera.unproject_position(world_pos)


func _trigger_camera_zoom(focus: Vector3, dur: float) -> void:
	_zoom_focus = focus
	_zoom_timer = maxf(_zoom_timer, dur)


func _dim_for(seconds: float) -> void:
	_dim_target_until = maxf(_dim_target_until, _clock + seconds)


func _domain_color(domain_id: String) -> Color:
	match domain_id:
		"pureland": return Color(1.0, 0.84, 0.30)
		"olympus": return Color(0.38, 0.78, 1.0)
		"asgard": return Color(0.45, 0.94, 0.98)
		"zhuxian": return Color(0.95, 0.22, 0.28)
		"eastsea": return Color(0.18, 0.85, 0.78)
		"takamagahara": return Color(1.0, 0.58, 0.16)
		"underworld": return Color(0.62, 0.24, 0.96)
		"chaos": return Color(0.92, 0.24, 0.14)
		_: return Color(0.85, 0.72, 0.30)


func _update_domain_atmosphere(domain: Dictionary) -> void:
	if world_env.environment == null or _floor_mat == null:
		return
	if domain.is_empty():
		_floor_mat.set_shader_parameter("domain_tint", Color(0, 0, 0, 0))
		vfx_manager.set_domain({})
	else:
		var dc: Color = _domain_color(str(domain.get("id", "pureland")))
		_floor_mat.set_shader_parameter("domain_tint", Color(dc.r, dc.g, dc.b, 0.5))
		vfx_manager.set_domain({"edge": dc, "core": dc.lerp(Color(1, 1, 1), 0.6)})


func _process(delta: float) -> void:
	# Native Engine.time_scale slow-motion finisher
	if _slowmo_timer > 0.0:
		_slowmo_timer = maxf(0.0, _slowmo_timer - (delta / maxf(0.1, Engine.time_scale)))
		Engine.time_scale = 0.32 if _slowmo_timer > 0.0 else 1.0
	elif Engine.time_scale != 1.0:
		Engine.time_scale = 1.0

	vfx_manager.speed = _speed()
	artifact_descent.speed = _speed()
	Unit3D.time_mult = _speed()
	_run_queue(delta)
	if _clock < _hold_until:
		_al("GameSession").hold((_hold_until - _clock) / _speed())

	_shake_power = maxf(0.0, _shake_power - delta * 2.6)
	_zoom_timer = maxf(0.0, _zoom_timer - delta)
	_dim = move_toward(_dim, 1.0 if _clock < _dim_target_until else 0.0, delta * 5.0)
	_backdrop_mat.albedo_color = BACKDROP_DIM.lerp(Color(0.20, 0.20, 0.32, 1.0), _dim)

	var fr: Array = _framing()
	var desired_pos: Vector3 = fr[0]
	var desired_target: Vector3 = fr[1]
	_layout_backdrop(desired_pos, desired_target)
	if _zoom_timer > 0.0:
		var pull: Vector3 = _zoom_focus - desired_target
		pull.y *= 0.5
		desired_target += pull * 0.12
		desired_pos = desired_pos.lerp(desired_target, 0.05) + pull * 0.09

	var shake_vec := Vector3.ZERO
	if _shake_power > 0.01:
		shake_vec = Vector3(
			randf_range(-0.20, 0.20) * _shake_power,
			randf_range(-0.16, 0.16) * _shake_power,
			0.0,
		)
	var ease_k: float = minf(1.0, delta * 7.0)
	_cam_pos = _cam_pos.lerp(desired_pos, ease_k)
	_cam_target = _cam_target.lerp(desired_target, ease_k)
	camera.position = _cam_pos + shake_vec
	camera.look_at(_cam_target + shake_vec * 0.5, Vector3.UP)
