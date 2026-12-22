extends RefCounted
## One quad running vfx_sprite.gdshaderinc. Mesh and the two materials are shared by every effect
## on screen; everything that differs per effect is a per-instance shader parameter.

static var _quad: QuadMesh = null
static var _front: ShaderMaterial = null
static var _ground: ShaderMaterial = null


static func _mat(ground: bool) -> ShaderMaterial:
	if _front == null:
		_quad = QuadMesh.new()
		_quad.size = Vector2.ONE
		# Billboarding happens in the vertex shader, so the CPU-side bounds must not cull it early.
		_quad.custom_aabb = AABB(Vector3(-1.0, -1.0, -1.0), Vector3(2.0, 2.0, 2.0))
		_front = ShaderMaterial.new()
		_front.shader = load("res://shaders/vfx_front.gdshader")
		_front.render_priority = 6
		_ground = ShaderMaterial.new()
		_ground.shader = load("res://shaders/vfx_ground.gdshader")
		_ground.render_priority = -2
	return _ground if ground else _front


static func make() -> MeshInstance3D:
	_mat(false)
	var mi := MeshInstance3D.new()
	mi.mesh = _quad
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	return mi


## layer: "front" (billboard over units), "back" (billboard sorted under units), "flat" (lies on the floor)
static func configure(mi: MeshInstance3D, shape: int, edge: Color, core: Color, layer: String = "front") -> void:
	mi.material_override = _mat(layer != "front")
	mi.rotation = Vector3(-PI * 0.5, 0.0, 0.0) if layer == "flat" else Vector3.ZERO
	mi.set_instance_shader_parameter("billboard", 0.0 if layer == "flat" else 1.0)
	mi.set_instance_shader_parameter("shape", float(shape))
	mi.set_instance_shader_parameter("c_edge", edge)
	mi.set_instance_shader_parameter("c_core", core)
	mi.set_instance_shader_parameter("seed", randf())
	mi.set_instance_shader_parameter("rot", 0.0)
	mi.set_instance_shader_parameter("prog", 0.0)
	mi.set_instance_shader_parameter("alpha", 1.0)
	mi.set_instance_shader_parameter("hdr", 1.7)
