class_name Arena3D
extends Node3D
## Forward+ 3D Battle Arena powered by Godot 4 native Vulkan rendering:
## - WorldEnvironment with ACES Filmic tonemapping + real HDR Glow/Bloom
## - Chapter backdrop + glowing tactical 3-lane floor + 8 Divine Domain atmospheric shifts
## - 2.5D Live Unit3D rigs (heroes & enemies), .glb 3D Artifact Descent, GPUParticles3D VFX
## - Native Camera3D ultimate push-in, additive camera shake, and Engine.time_scale slow-mo finisher

signal unit_selected(uid: int, side: String)
signal floating_text_requested(screen_pos: Vector2, text: String, color: Color, scale_mult: float)

const BASE_CAM_POS := Vector3(0.0, 4.35, 11.4)
const BASE_CAM_TARGET := Vector3(0.0, 1.35, 0.0)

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


func _al(node_name: String) -> Node:
	return get_tree().root.get_node(node_name)


func _ready() -> void:
	_setup_environment()
	_setup_stage_geometry()
	camera.position = BASE_CAM_POS
	camera.look_at(BASE_CAM_TARGET, Vector3.UP)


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
	env.glow_intensity = 0.72
	env.glow_strength = 0.92
	env.glow_bloom = 0.16
	env.glow_hdr_threshold = 1.0
	world_env.environment = env


func _setup_stage_geometry() -> void:
	_floor_mat = ShaderMaterial.new()
	_floor_mat.shader = load("res://shaders/arena_floor.gdshader")
	floor_mesh.material_override = _floor_mat

	_backdrop_mat = StandardMaterial3D.new()
	_backdrop_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	_backdrop_mat.albedo_color = Color(0.76, 0.78, 0.85, 1.0)
	backdrop_mesh.material_override = _backdrop_mat


func sync_battle(battle: BattleEngine) -> void:
	if battle == null:
		return
	var ch: Dictionary = _al("GameData").chapter_of(battle.stage)
	_apply_chapter_bg(str(ch.get("id", "c1")))
	_rebuild_units(battle)


func _apply_chapter_bg(bg_id: String) -> void:
	if bg_id == _current_bg_id:
		return
	_current_bg_id = bg_id
	var tex: Texture2D = _load_bg_texture(bg_id)
	if tex != null and _backdrop_mat != null:
		_backdrop_mat.albedo_texture = tex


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


func _rebuild_units(battle: BattleEngine) -> void:
	for child in units_root.get_children():
		child.queue_free()
	unit_nodes.clear()

	for u in battle.allies:
		_spawn_unit_node(u)
	for e in battle.enemies:
		_spawn_unit_node(e)


func _spawn_unit_node(u: Dictionary) -> void:
	var node := Unit3D.new()
	var pos: Vector3 = _slot_position(u)
	node.setup(u, pos)
	node.unit_clicked.connect(func(clicked_uid: int, clicked_side: String): unit_selected.emit(clicked_uid, clicked_side))
	units_root.add_child(node)
	unit_nodes[int(u["uid"])] = node


func _slot_position(u: Dictionary) -> Vector3:
	var is_ally: bool = str(u["side"]) == "ally"
	var depth: int = int(u.get("depth", 0))
	var lane: float = float(u.get("lane", 1.0))
	var x_base: float = (-2.35 - float(depth) * 1.45) if is_ally else (2.45 + float(depth) * 1.35)
	var z_pos: float = (lane - 1.0) * 1.65
	if not is_ally and str(u.get("arch", "")) == "boss":
		x_base = 3.5
		z_pos = 0.0
	return Vector3(x_base, 0.0, z_pos)


func update_unit_states(battle: BattleEngine) -> void:
	if battle == null:
		return
	# Ensure newly split/summoned enemies have 3D nodes
	for e in battle.enemies:
		var uid: int = int(e["uid"])
		if not unit_nodes.has(uid):
			_spawn_unit_node(e)

	for u in battle.allies:
		var n: Unit3D = unit_nodes.get(int(u["uid"]), null)
		if n != null and is_instance_valid(n):
			n.set_status(bool(u["alive"]), float(u["stun"]) > 0.0, false)
	for e in battle.enemies:
		var n: Unit3D = unit_nodes.get(int(e["uid"]), null)
		if n != null and is_instance_valid(n):
			n.set_status(bool(e["alive"]), float(e["stun"]) > 0.0, int(e["uid"]) == battle.manual_target_uid)

	_update_domain_atmosphere(battle.active_domain)


func handle_battle_events(events: Array, battle: BattleEngine) -> void:
	for ev in events:
		var etype: String = str(ev.get("type", ""))
		match etype:
			"wave":
				_rebuild_units(battle)
			"cast":
				var actor_n: Unit3D = unit_nodes.get(int(ev.get("actor", -1)), null)
				var is_ult: bool = bool(ev.get("is_ult", false))
				var col: Color = _al("GameData").faction_color(str(ev.get("faction", "tian")))
				if actor_n != null and is_instance_valid(actor_n):
					actor_n.trigger_cast(is_ult)
					vfx_manager.spawn_cast_pillar(actor_n.home_pos, col, is_ult)
					if is_ult:
						_trigger_camera_zoom(actor_n.home_pos + Vector3(0.0, 1.0, 0.0), 0.75)
						_shake_power = maxf(_shake_power, 0.45)
						_al("AudioManager").play_sfx("ult")
					else:
						_al("AudioManager").play_sfx("cast")
			"ult":
				var fac: String = str(ev.get("faction", "tian"))
				artifact_descent.trigger_descent(fac)
				vfx_manager.spawn_shockwave(Vector3.ZERO, _al("GameData").faction_color(fac), 9.0)
				_trigger_camera_zoom(Vector3(0.0, 1.5, 0.0), 1.1)
				_shake_power = maxf(_shake_power, 0.85)
				_al("AudioManager").play_sfx("ult")
			"domain":
				vfx_manager.spawn_shockwave(Vector3.ZERO, _domain_color(str(ev.get("domain", "pureland"))), 11.0)
				_shake_power = maxf(_shake_power, 0.65)
				_al("AudioManager").play_sfx("domain")
			"hit", "crit", "dot":
				var actor_n: Unit3D = unit_nodes.get(int(ev.get("actor", -1)), null)
				var target_n: Unit3D = unit_nodes.get(int(ev.get("target", -1)), null)
				var tier: String = str(ev.get("tier", "small"))
				var is_crit: bool = etype == "crit"
				if actor_n != null and is_instance_valid(actor_n) and etype != "dot":
					actor_n.trigger_attack(1.0 if actor_n.side == "ally" else -1.0)
				if target_n != null and is_instance_valid(target_n):
					target_n.trigger_hit(tier)
					var burst_col: Color = Color(1.0, 0.85, 0.25) if is_crit else (Color(0.95, 0.45, 0.15) if etype == "dot" else Color(1.0, 0.95, 0.85))
					vfx_manager.spawn_hit_burst(target_n.home_pos, burst_col, tier)
					if tier == "heavy":
						_shake_power = maxf(_shake_power, 0.52)
					elif tier == "medium":
						_shake_power = maxf(_shake_power, 0.24)
					if is_crit:
						_al("AudioManager").play_sfx("crit")
					else:
						_al("AudioManager").play_sfx("hit")
					var sp: Vector2 = project_world_to_screen(target_n.home_pos + Vector3(0.0, 1.85, 0.0))
					var prefix: String = "暴 " if is_crit else ("灼 " if etype == "dot" else "")
					floating_text_requested.emit(sp, prefix + str(int(ev.get("amount", 0))), burst_col, 1.35 if is_crit else (1.15 if tier == "heavy" else 0.95))
			"heal":
				var target_n: Unit3D = unit_nodes.get(int(ev.get("target", -1)), null)
				if target_n != null and is_instance_valid(target_n):
					vfx_manager.spawn_hit_burst(target_n.home_pos, Color(0.25, 0.95, 0.55), "small")
					var sp: Vector2 = project_world_to_screen(target_n.home_pos + Vector3(0.0, 2.0, 0.0))
					floating_text_requested.emit(sp, "+" + str(int(ev.get("amount", 0))), Color(0.32, 0.96, 0.58), 1.0)
					_al("AudioManager").play_sfx("heal")
			"death":
				var target_n: Unit3D = unit_nodes.get(int(ev.get("target", -1)), null)
				if target_n != null and is_instance_valid(target_n):
					vfx_manager.spawn_shockwave(target_n.home_pos, Color(1.0, 0.42, 0.22), 3.2)
					if bool(ev.get("is_boss", false)) and _al("GameSession").game_speed <= 1.01:
						_slowmo_timer = 0.55
						_shake_power = maxf(_shake_power, 0.9)


func project_world_to_screen(world_pos: Vector3) -> Vector2:
	if camera == null:
		return Vector2(640, 320)
	return camera.unproject_position(world_pos)


func _trigger_camera_zoom(focus: Vector3, dur: float) -> void:
	_zoom_focus = focus
	_zoom_timer = maxf(_zoom_timer, dur)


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
		rim_light.light_color = Color(0.96, 0.82, 0.52)
		rim_light.light_energy = 1.1
	else:
		var dc: Color = _domain_color(str(domain.get("id", "pureland")))
		_floor_mat.set_shader_parameter("domain_tint", Color(dc.r, dc.g, dc.b, 0.85))
		rim_light.light_color = dc
		rim_light.light_energy = 2.6


func _process(delta: float) -> void:
	# Native Engine.time_scale slow-motion finisher
	if _slowmo_timer > 0.0:
		_slowmo_timer = maxf(0.0, _slowmo_timer - (delta / maxf(0.1, Engine.time_scale)))
		Engine.time_scale = 0.32 if _slowmo_timer > 0.0 else 1.0
	elif Engine.time_scale != 1.0:
		Engine.time_scale = 1.0

	_shake_power = maxf(0.0, _shake_power - delta * 2.4)
	_zoom_timer = maxf(0.0, _zoom_timer - delta)

	var desired_pos: Vector3 = BASE_CAM_POS
	var desired_target: Vector3 = BASE_CAM_TARGET
	if _zoom_timer > 0.0:
		desired_pos = BASE_CAM_POS.lerp(_zoom_focus + Vector3(0.0, 2.5, 6.8), 0.42)
		desired_target = BASE_CAM_TARGET.lerp(_zoom_focus, 0.55)

	var shake_vec := Vector3.ZERO
	if _shake_power > 0.01:
		shake_vec = Vector3(
			randf_range(-0.22, 0.22) * _shake_power,
			randf_range(-0.16, 0.16) * _shake_power,
			0.0,
		)
	camera.position = camera.position.lerp(desired_pos, minf(1.0, delta * 6.0)) + shake_vec
	camera.look_at(desired_target, Vector3.UP)
