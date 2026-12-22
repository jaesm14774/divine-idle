class_name ArtifactDescent3D
extends Node3D
## Native 3D Divine Artifact Descent (神器降臨).
## Loads the real Blender-generated .glb models (res://assets/models/artifact_<faction>.glb)
## natively via Godot's GLTFDocument with PBR metallic lighting & impact shockwave.

var _active_node: Node3D = null
var _shockwave: MeshInstance3D = null
var _shock_mat: ShaderMaterial = null
var _timer: float = 0.0
var _duration: float = 2.4
var _playing: bool = false
var speed: float = 1.0 ## game speed, set by the arena every frame so the artifact lands with its hits


static func _gd() -> Node:
	return (Engine.get_main_loop() as SceneTree).root.get_node("GameData")


func _ready() -> void:
	_shockwave = MeshInstance3D.new()
	var plane := PlaneMesh.new()
	plane.size = Vector2(9.0, 9.0)
	_shockwave.mesh = plane
	_shock_mat = ShaderMaterial.new()
	_shock_mat.shader = load("res://shaders/shockwave.gdshader")
	_shockwave.material_override = _shock_mat
	_shockwave.position = Vector3(0.0, 0.06, 0.0)
	_shockwave.visible = false
	add_child(_shockwave)


func trigger_descent(faction: String) -> void:
	if _active_node != null and is_instance_valid(_active_node):
		_active_node.queue_free()
		_active_node = null

	var glb_path: String = "res://assets/models/artifact_%s.glb" % faction
	var model_root: Node3D = _load_glb_or_fallback(glb_path, faction)
	_active_node = model_root
	_active_node.position = Vector3(0.0, 9.5, 0.0)
	_active_node.scale = Vector3(1.75, 1.75, 1.75)
	add_child(_active_node)

	_shock_mat.set_shader_parameter("ring_color", _gd().faction_color(faction))
	_shockwave.visible = false
	_timer = 0.0
	_playing = true


## Removes the artifact at once (the battle it belongs to is gone).
func clear() -> void:
	_playing = false
	_shockwave.visible = false
	if _active_node != null and is_instance_valid(_active_node):
		_active_node.queue_free()
	_active_node = null


func _process(delta: float) -> void:
	if not _playing:
		return
	delta *= speed
	_timer += delta
	if _timer >= _duration:
		clear()
		return

	if _active_node != null:
		_active_node.rotate_y(delta * 2.2)
		if _timer < 0.45:
			# Slam down from sky
			var t: float = _timer / 0.45
			_active_node.position.y = lerpf(9.5, 1.4, t * t)
		elif _timer < 1.65:
			# Hover & pulse after impact
			_active_node.position.y = 1.4 + sin((_timer - 0.45) * 6.0) * 0.16
			if not _shockwave.visible:
				_shockwave.visible = true
			_shock_mat.set_shader_parameter("progress", clampf((_timer - 0.45) / 0.9, 0.0, 1.0))
		else:
			# Ascend & vanish
			var t_out: float = (_timer - 1.65) / (_duration - 1.65)
			_active_node.position.y = lerpf(1.4, 8.5, t_out)
			var sc: float = maxf(0.05, lerpf(1.75, 0.1, t_out))
			_active_node.scale = Vector3(sc, sc, sc)
			_shockwave.visible = false


func _load_glb_or_fallback(res_path: String, faction: String) -> Node3D:
	# Native Godot 4 GLTF runtime loader — works even before Editor import cache runs
	if FileAccess.file_exists(res_path):
		var doc := GLTFDocument.new()
		var gltf_state := GLTFState.new()
		var abs_path: String = ProjectSettings.globalize_path(res_path)
		if doc.append_from_file(abs_path, gltf_state) == OK:
			var generated: Node = doc.generate_scene(gltf_state)
			if generated is Node3D:
				return generated

	# Procedural glowing relic prism fallback
	var holder := Node3D.new()
	var mi := MeshInstance3D.new()
	var prism := PrismMesh.new()
	prism.size = Vector3(1.1, 2.2, 1.1)
	mi.mesh = prism
	var mat := StandardMaterial3D.new()
	var fc: Color = _gd().faction_color(faction)
	mat.albedo_color = fc
	mat.metallic = 0.85
	mat.roughness = 0.18
	mat.emission_enabled = true
	mat.emission = fc
	mat.emission_energy_multiplier = 2.4
	mi.material_override = mat
	holder.add_child(mi)
	return holder
