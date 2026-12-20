class_name VfxManager3D
extends Node3D
## Native Godot 4 3D VFX Manager using GPUParticles3D, glowing 3D energy beams, and shockwaves.

var _transient_nodes: Array = [] # [{node, life, max_life, kind}]


func spawn_hit_burst(pos: Vector3, color: Color, tier: String = "small") -> void:
	if DisplayServer.get_name() == "headless":
		return
	var p := GPUParticles3D.new()
	p.position = pos + Vector3(0.0, 0.9, 0.0)
	p.amount = 28 if tier == "heavy" else (16 if tier == "medium" else 8)
	p.lifetime = 0.48 if tier == "heavy" else 0.32
	p.one_shot = true
	p.explosiveness = 0.92

	var pmat := ParticleProcessMaterial.new()
	pmat.direction = Vector3(0.0, 1.0, 0.0)
	pmat.spread = 180.0
	pmat.initial_velocity_min = 2.0
	pmat.initial_velocity_max = 6.5 if tier == "heavy" else 4.0
	pmat.gravity = Vector3(0.0, -7.5, 0.0)
	pmat.scale_min = 0.08
	pmat.scale_max = 0.24 if tier == "heavy" else 0.14
	pmat.color = color
	p.process_material = pmat

	var mesh := SphereMesh.new()
	mesh.radius = 0.14
	mesh.height = 0.28
	var smat := StandardMaterial3D.new()
	smat.albedo_color = color
	smat.emission_enabled = true
	smat.emission = color
	smat.emission_energy_multiplier = 3.2
	smat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	mesh.material = smat
	p.draw_pass_1 = mesh

	add_child(p)
	p.emitting = true
	_transient_nodes.append({"node": p, "life": 0.0, "max_life": p.lifetime + 0.2, "kind": "particle"})


func spawn_cast_pillar(pos: Vector3, color: Color, is_ult: bool = false) -> void:
	var mi := MeshInstance3D.new()
	var cyl := CylinderMesh.new()
	cyl.top_radius = 0.75 if is_ult else 0.42
	cyl.bottom_radius = 1.05 if is_ult else 0.58
	cyl.height = 6.5 if is_ult else 3.8
	mi.mesh = cyl
	mi.position = pos + Vector3(0.0, cyl.height * 0.5, 0.0)

	var mat := StandardMaterial3D.new()
	mat.albedo_color = Color(color.r, color.g, color.b, 0.42)
	mat.emission_enabled = true
	mat.emission = color
	mat.emission_energy_multiplier = 3.5 if is_ult else 2.0
	mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	mat.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
	mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	mat.cull_mode = BaseMaterial3D.CULL_DISABLED
	mi.material_override = mat
	add_child(mi)
	_transient_nodes.append({"node": mi, "life": 0.0, "max_life": 0.65 if is_ult else 0.42, "kind": "pillar"})

	if is_ult:
		spawn_shockwave(pos, color, 5.5)


func spawn_shockwave(pos: Vector3, color: Color, size: float = 4.0) -> void:
	var mi := MeshInstance3D.new()
	var plane := PlaneMesh.new()
	plane.size = Vector2(size, size)
	mi.mesh = plane
	mi.position = Vector3(pos.x, 0.08, pos.z)
	var smat := ShaderMaterial.new()
	smat.shader = load("res://shaders/shockwave.gdshader")
	smat.set_shader_parameter("ring_color", color)
	smat.set_shader_parameter("progress", 0.0)
	mi.material_override = smat
	add_child(mi)
	_transient_nodes.append({"node": mi, "life": 0.0, "max_life": 0.58, "kind": "shockwave"})


func _process(delta: float) -> void:
	var kept: Array = []
	for item in _transient_nodes:
		var node: Node = item["node"]
		if not is_instance_valid(node):
			continue
		item["life"] = float(item["life"]) + delta
		var ratio: float = clampf(float(item["life"]) / float(item["max_life"]), 0.0, 1.0)
		if ratio >= 1.0:
			node.queue_free()
			continue
		var kind: String = str(item["kind"])
		if kind == "pillar" and node is MeshInstance3D:
			var sc: float = lerpf(1.0, 1.45, ratio)
			node.scale = Vector3(sc, 1.0, sc)
			var m: StandardMaterial3D = node.material_override
			if m != null:
				m.albedo_color.a = (1.0 - ratio) * 0.45
		elif kind == "shockwave" and node is MeshInstance3D:
			var sm: ShaderMaterial = node.material_override
			if sm != null:
				sm.set_shader_parameter("progress", ratio)
		kept.append(item)
	_transient_nodes = kept
