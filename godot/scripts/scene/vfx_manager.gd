class_name VfxManager3D
extends Node3D
## Combat effects built from pooled procedural quads (vfx_quad.gd) and pooled GPU sparks.
## Arena3D decides *when* and *where*; this file only knows how each building block looks.

const Styles := preload("res://scripts/scene/vfx_styles.gd")
const Quad := preload("res://scripts/scene/vfx_quad.gd")
const S := Styles.Shape

const MAX_ACTIVE: int = 420
const BODY := Vector3(0.0, 1.15, 0.0) ## chest height, where hits land
const GOLD_EDGE := Color(1.0, 0.58, 0.06)
const GOLD_CORE := Color(1.0, 0.95, 0.60)

## Presentation speed (follows the game speed so 3x fights do not drown in leftover effects).
var speed: float = 1.0

var _live: Array = []
var _free: Array[MeshInstance3D] = []
var _spark_mats: Dictionary = {}
var _spark_pool: Dictionary = {}
var _spark_mesh: QuadMesh = null
var _domain_ring: MeshInstance3D = null


func active_count() -> int:
	return _live.size()


func clear_all() -> void:
	for f in _live:
		_release(f["node"])
	_live.clear()


# ---------------------------------------------------------------- core

## Options: layer, delay, to, arc, size_to, rot, spin, alpha, hdr, p0, p1, fade ("out" | "inout" | "none"), ease
func fx(shape: int, pos: Vector3, size: Vector2, st: Dictionary, life: float, o: Dictionary = {}) -> void:
	if _live.size() >= MAX_ACTIVE:
		return
	var mi: MeshInstance3D = _free.pop_back() if not _free.is_empty() else null
	if mi == null:
		mi = Quad.make()
		add_child(mi)
	Quad.configure(mi, shape, st["edge"], st["core"], str(o.get("layer", "front")))
	mi.position = pos
	mi.scale = Vector3(size.x, size.y, 1.0)
	mi.visible = false
	mi.set_instance_shader_parameter("rot", float(o.get("rot", 0.0)))
	mi.set_instance_shader_parameter("hdr", float(o.get("hdr", 1.7)))
	_live.append({
		"node": mi, "t": -float(o.get("delay", 0.0)), "life": maxf(0.02, life),
		"from": pos, "to": o.get("to", pos), "arc": float(o.get("arc", 0.0)),
		"s0": size, "s1": o.get("size_to", size),
		"rot": float(o.get("rot", 0.0)), "spin": float(o.get("spin", 0.0)),
		"alpha": float(o.get("alpha", 1.0)), "p0": float(o.get("p0", 0.0)), "p1": float(o.get("p1", 1.0)),
		"fade": str(o.get("fade", "none")), "ease": float(o.get("ease", 1.0)),
	})


func _release(mi: MeshInstance3D) -> void:
	if is_instance_valid(mi):
		mi.visible = false
		_free.append(mi)


func _process(delta: float) -> void:
	var dt: float = delta * speed
	var kept: Array = []
	for f in _live:
		f["t"] = float(f["t"]) + dt
		var t: float = float(f["t"])
		var mi: MeshInstance3D = f["node"]
		if t < 0.0:
			kept.append(f)
			continue
		var k: float = t / float(f["life"])
		if k >= 1.0:
			_release(mi)
			continue
		mi.visible = true
		var e: float = pow(k, float(f["ease"]))
		var pos: Vector3 = (f["from"] as Vector3).lerp(f["to"], e)
		pos.y += sin(e * PI) * float(f["arc"])
		mi.position = pos
		var sz: Vector2 = (f["s0"] as Vector2).lerp(f["s1"], 1.0 - pow(1.0 - k, 2.0))
		mi.scale = Vector3(maxf(0.01, sz.x), maxf(0.01, sz.y), 1.0)
		mi.set_instance_shader_parameter("prog", lerpf(float(f["p0"]), float(f["p1"]), k))
		if float(f["spin"]) != 0.0:
			mi.set_instance_shader_parameter("rot", float(f["rot"]) + float(f["spin"]) * t)
		var a: float = float(f["alpha"])
		match str(f["fade"]):
			"out": a *= 1.0 - k * k
			"inout": a *= sin(k * PI)
		mi.set_instance_shader_parameter("alpha", a)
		kept.append(f)
	_live = kept


## Angle on screen of the direction a -> b, for shapes that point along +x.
func screen_angle(a: Vector3, b: Vector3) -> float:
	var cam: Camera3D = get_viewport().get_camera_3d()
	if cam == null:
		return 0.0
	var inv: Transform3D = cam.global_transform.affine_inverse()
	var d: Vector3 = inv * b - inv * a
	return atan2(d.y, d.x)


# ---------------------------------------------------------------- sparks

## kind: burst (all directions), up (rising motes), gather (pulled inwards), fall (drifting down)
func sparks(pos: Vector3, st: Dictionary, kind: String = "burst", big: bool = false) -> void:
	if DisplayServer.get_name() == "headless":
		return
	var key: String = "%s|%s|%s" % [(st["edge"] as Color).to_html(false), kind, big]
	var pool: Array = _spark_pool.get_or_add(key, [])
	var p: GPUParticles3D = null
	for cand in pool:
		if not (cand as GPUParticles3D).emitting:
			p = cand
			break
	if p == null:
		if pool.size() >= 6:
			p = pool.pop_front()
		else:
			p = _make_sparks(st, kind, big)
			add_child(p)
		pool.append(p)
	p.position = pos
	p.speed_scale = maxf(1.0, speed)
	p.restart()
	p.emitting = true


func _make_sparks(st: Dictionary, kind: String, big: bool) -> GPUParticles3D:
	if _spark_mesh == null:
		_spark_mesh = QuadMesh.new()
		_spark_mesh.size = Vector2(0.30, 0.30)
		var sm := ShaderMaterial.new()
		sm.shader = load("res://shaders/vfx_spark.gdshader")
		sm.render_priority = 7
		_spark_mesh.material = sm
	var p := GPUParticles3D.new()
	p.one_shot = true
	p.emitting = false
	p.local_coords = false
	p.draw_pass_1 = _spark_mesh
	p.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	p.visibility_aabb = AABB(Vector3(-6.0, -4.0, -6.0), Vector3(12.0, 12.0, 12.0))
	p.explosiveness = 0.94 if kind == "burst" else 0.35
	p.amount = (46 if big else 20) if kind == "burst" else (26 if big else 14)
	p.lifetime = (0.75 if big else 0.5) if kind == "burst" else 0.9
	var key: String = "%s|%s|%s" % [(st["edge"] as Color).to_html(false), kind, big]
	var m: ParticleProcessMaterial = _spark_mats.get(key, null)
	if m == null:
		m = ParticleProcessMaterial.new()
		m.color = (st["edge"] as Color).lerp(st["core"], 0.35)
		m.scale_min = 0.35
		m.scale_max = 1.5 if big else 1.0
		m.direction = Vector3.UP
		match kind:
			"burst":
				m.spread = 180.0
				m.initial_velocity_min = 2.5
				m.initial_velocity_max = 9.0 if big else 6.0
				m.damping_min = 4.0
				m.damping_max = 9.0
				m.gravity = Vector3(0.0, -5.0, 0.0)
			"up":
				m.emission_shape = ParticleProcessMaterial.EMISSION_SHAPE_SPHERE
				m.emission_sphere_radius = 0.75
				m.spread = 12.0
				m.initial_velocity_min = 1.4
				m.initial_velocity_max = 3.4
				m.gravity = Vector3(0.0, 0.6, 0.0)
			"gather":
				m.emission_shape = ParticleProcessMaterial.EMISSION_SHAPE_SPHERE_SURFACE
				m.emission_sphere_radius = 1.9
				m.spread = 180.0
				m.initial_velocity_max = 0.2
				m.radial_accel_min = -9.0
				m.radial_accel_max = -6.0
				m.gravity = Vector3.ZERO
			"fall":
				m.emission_shape = ParticleProcessMaterial.EMISSION_SHAPE_BOX
				m.emission_box_extents = Vector3(1.0, 0.2, 0.6)
				m.spread = 25.0
				m.direction = Vector3.DOWN
				m.initial_velocity_min = 0.8
				m.initial_velocity_max = 2.0
				m.gravity = Vector3(0.0, -2.5, 0.0)
		_spark_mats[key] = m
	p.process_material = m
	return p


# ---------------------------------------------------------------- building blocks

func cast_circle(pos: Vector3, st: Dictionary, is_ult: bool) -> void:
	var r: float = 5.0 if is_ult else 3.1
	fx(S.CIRCLE, pos + Vector3(0.0, 0.05, 0.0), Vector2(r, r), st, 1.25 if is_ult else 0.85, {"layer": "flat", "hdr": 2.0})
	fx(S.PILLAR, pos + Vector3(0.0, 2.6 if is_ult else 1.9, 0.0), Vector2(2.6, 5.2) if is_ult else Vector2(1.7, 3.8), st, 0.7 if is_ult else 0.5, {"layer": "back", "alpha": 0.6})
	fx(S.RING, pos + BODY, Vector2(0.6, 0.6), st, 0.35, {"size_to": Vector2(3.6, 3.6) if is_ult else Vector2(2.4, 2.4), "alpha": 0.8})
	sparks(pos + BODY, st, "gather", is_ult)


func projectile(from: Vector3, to: Vector3, st: Dictionary, delay: float, dur: float, size: float = 1.0, arc: float = 0.5) -> void:
	var shape: int = int(st["proj"])
	if shape == S.BOLT:
		bolt_between(from, to, st, delay + dur * 0.6, size)
		return
	var ang: float = screen_angle(from, to)
	var dims := Vector2(1.0, 1.0)
	match shape:
		S.SWORD, S.SPEAR: dims = Vector2(2.1, 0.62)
		S.SLASH: dims = Vector2(1.5, 1.7)
		S.TALISMAN: dims = Vector2(0.75, 1.0)
		S.FLAME: dims = Vector2(1.0, 1.7)
		_: dims = Vector2(1.05, 1.05)
	var o: Dictionary = {"to": to, "arc": arc, "delay": delay, "rot": ang, "p0": 0.35, "p1": 0.4, "ease": 1.25}
	if shape == S.FLAME:
		o["rot"] = ang + PI * 0.5 # flame tail points backwards
	elif shape == S.TALISMAN:
		o["spin"] = 16.0
	fx(shape, from, dims * size, st, dur, o)
	if shape in [S.SWORD, S.SPEAR, S.SLASH]:
		arc *= 0.98
	# comet tail: the same path, slightly later and fainter
	for i in range(1, 6):
		var s: float = size * (0.85 - 0.12 * float(i))
		fx(S.ORB, from, Vector2(s, s), st, dur, {"to": to, "arc": arc, "delay": delay + 0.022 * float(i), "alpha": 0.62 - 0.1 * float(i), "ease": 1.25})


func bolt_between(from: Vector3, to: Vector3, st: Dictionary, delay: float, size: float = 1.0) -> void:
	var mid: Vector3 = (from + to) * 0.5
	var ang: float = screen_angle(from, to) + PI * 0.5
	var cam: Camera3D = get_viewport().get_camera_3d()
	var length: float = from.distance_to(to)
	if cam != null:
		var inv: Transform3D = cam.global_transform.affine_inverse()
		var d: Vector3 = inv * to - inv * from
		length = Vector2(d.x, d.y).length()
	for i in range(2):
		fx(S.BOLT, mid, Vector2(1.5 * size, length), st, 0.24, {"rot": ang, "delay": delay + 0.06 * float(i), "hdr": 2.6})


## A hit landing on a body. `power` 0 small, 1 medium, 2 heavy.
func impact(pos: Vector3, st: Dictionary, power: int, crit: bool, delay: float = 0.0, basic: bool = false) -> void:
	var c: Vector3 = pos + BODY + Vector3(randf_range(-0.22, 0.22), randf_range(-0.25, 0.30), 0.0)
	var k: float = [0.85, 1.15, 1.6][clampi(power, 0, 2)] * (0.8 if basic else 1.0)
	fx(S.BURST, c, Vector2(1.9, 1.9) * k, st, 0.26, {"delay": delay, "size_to": Vector2(2.7, 2.7) * k, "hdr": 2.2})
	match int(st["hit"]):
		S.SLASH:
			fx(S.SLASH, c, Vector2(2.3, 2.9) * k, st, 0.26, {"delay": delay, "rot": randf_range(-1.1, 1.1), "hdr": 2.1})
		S.CLAW:
			fx(S.CLAW, c, Vector2(2.4, 2.4) * k, st, 0.34, {"delay": delay, "rot": randf_range(-0.5, 0.5), "hdr": 2.0})
		S.FLAME:
			fx(S.FLAME, pos + Vector3(0.0, 1.2 * k, 0.0), Vector2(1.7, 2.6) * k, st, 0.42, {"delay": delay, "fade": "out"})
		S.LOTUS:
			fx(S.LOTUS, c, Vector2(1.9, 1.9) * k, st, 0.5, {"delay": delay, "spin": 1.6})
		S.VORTEX:
			fx(S.VORTEX, c, Vector2(2.3, 2.3) * k, st, 0.46, {"delay": delay, "spin": -4.0})
		S.CRACK:
			fx(S.CRACK, pos + Vector3(0.0, 0.05, 0.0), Vector2(3.0, 3.0) * k, st, 0.6, {"delay": delay, "layer": "flat"})
		S.CIRCLE:
			fx(S.CIRCLE, c, Vector2(2.0, 2.0) * k, st, 0.5, {"delay": delay})
		_:
			fx(S.RING, c, Vector2(0.5, 0.5), st, 0.32, {"delay": delay, "size_to": Vector2(2.4, 2.4) * k})
	if power >= 2:
		fx(S.RING, pos + Vector3(0.0, 0.06, 0.0), Vector2(1.0, 1.0), st, 0.45, {"delay": delay, "layer": "flat", "size_to": Vector2(5.0, 5.0)})
	if crit:
		var g: Dictionary = {"edge": GOLD_EDGE, "core": GOLD_CORE}
		fx(S.BURST, c, Vector2(2.6, 2.6) * k, g, 0.32, {"delay": delay, "size_to": Vector2(4.2, 4.2) * k, "rot": 0.4, "hdr": 2.6})


func rush_slash(pos: Vector3, st: Dictionary, delay: float, i: int, k: float = 1.0) -> void:
	var shape: int = S.CLAW if int(st["hit"]) == S.CLAW else S.SLASH
	var r: float = [-0.7, 0.8, 0.0, 2.6, -2.4][i % 5]
	fx(shape, pos + BODY, Vector2(3.0, 3.7) * k, st, 0.28, {"delay": delay, "rot": r, "hdr": 2.3})


## Something lands on this spot from above / below, depending on the element.
func strike(pos: Vector3, st: Dictionary, delay: float, k: float = 1.0) -> void:
	var foot: Vector3 = pos + Vector3(0.0, 0.05, 0.0)
	match str(st["rain"]):
		"bolt":
			for i in range(2):
				fx(S.BOLT, pos + Vector3(0.0, 4.2, 0.0), Vector2(2.6 * k, 8.4), st, 0.30, {"delay": delay + 0.07 * float(i), "hdr": 2.8})
			fx(S.RING, foot, Vector2(0.8, 0.8), st, 0.4, {"delay": delay, "layer": "flat", "size_to": Vector2(4.0, 4.0) * k})
		"fall":
			var from: Vector3 = pos + Vector3(-2.4, 7.5, 0.0)
			projectile(from, pos + Vector3(0.0, 0.6, 0.0), st, maxf(0.0, delay - 0.24), 0.24, 1.5 * k, 0.0)
			fx(S.CRACK if int(st["proj"]) == S.ORB else S.RING, foot, Vector2(2.6, 2.6) * k, st, 0.5, {"delay": delay, "layer": "flat"})
		"pillar":
			fx(S.PILLAR, pos + Vector3(0.0, 4.0, 0.0), Vector2(2.6 * k, 8.0), st, 0.62, {"delay": maxf(0.0, delay - 0.08), "hdr": 2.0})
			fx(S.LOTUS, foot, Vector2(3.4, 3.4) * k, st, 0.8, {"delay": delay, "layer": "flat", "spin": 1.0})
		"wave":
			fx(S.WAVE, pos + Vector3(0.0, 1.2, 0.0), Vector2(3.4, 2.8) * k, st, 0.55, {"delay": delay})
			fx(S.RING, foot, Vector2(0.8, 0.8), st, 0.5, {"delay": delay, "layer": "flat", "size_to": Vector2(4.2, 4.2) * k})
		"erupt":
			fx(S.CRACK, foot, Vector2(3.4, 3.4) * k, st, 0.7, {"delay": maxf(0.0, delay - 0.12), "layer": "flat"})
			for i in range(3):
				var off := Vector3(randf_range(-0.6, 0.6), 1.5 * k, 0.0)
				fx(S.FLAME, pos + off, Vector2(1.5, 3.3) * k, st, 0.5, {"delay": delay + 0.05 * float(i), "fade": "out", "size_to": Vector2(1.9, 4.0) * k})
		_:
			fx(S.VORTEX, pos + BODY, Vector2(3.2, 3.2) * k, st, 0.62, {"delay": maxf(0.0, delay - 0.1), "spin": -5.0})
			fx(S.SLASH, pos + BODY, Vector2(2.8, 3.4) * k, st, 0.28, {"delay": delay, "rot": randf_range(-1.5, 1.5)})


func wave_sweep(from: Vector3, to: Vector3, st: Dictionary, delay: float, dur: float) -> void:
	for i in range(3):
		var z := Vector3(0.0, 1.5 - 0.15 * float(i), -1.6 + 1.6 * float(i))
		fx(S.WAVE, from + z, Vector2(5.4, 3.6), st, dur + 0.25, {"to": to + z, "delay": delay + 0.05 * float(i), "alpha": 0.95})


func beam(from: Vector3, to: Vector3, st: Dictionary, delay: float, width: float = 1.5) -> void:
	var cam: Camera3D = get_viewport().get_camera_3d()
	var length: float = from.distance_to(to)
	if cam != null:
		var inv: Transform3D = cam.global_transform.affine_inverse()
		var d: Vector3 = inv * to - inv * from
		length = Vector2(d.x, d.y).length()
	fx(S.BEAM, (from + to) * 0.5, Vector2(length, width), st, 0.5, {"rot": screen_angle(from, to), "delay": delay, "hdr": 2.6})
	fx(S.BEAM, (from + to) * 0.5, Vector2(length, width * 0.45), st, 0.6, {"rot": screen_angle(from, to), "delay": delay + 0.03, "hdr": 3.0})
	fx(S.RING, from, Vector2(0.4, 0.4), st, 0.35, {"delay": delay, "size_to": Vector2(2.8, 2.8)})


func slam(center: Vector3, st: Dictionary, delay: float, k: float = 1.0) -> void:
	var foot: Vector3 = center + Vector3(0.0, 0.05, 0.0)
	fx(S.CRACK, foot, Vector2(7.0, 7.0) * k, st, 0.9, {"delay": delay, "layer": "flat", "hdr": 2.2})
	fx(S.RING, foot, Vector2(1.0, 1.0), st, 0.5, {"delay": delay, "layer": "flat", "size_to": Vector2(9.0, 9.0) * k})
	for i in range(5):
		var off := Vector3(randf_range(-0.7, 0.7), 1.1, -2.0 + float(i))
		fx(S.FLAME, center + off, Vector2(1.3, 2.4) * k, st, 0.42, {"delay": delay + 0.03 * float(i), "fade": "out", "layer": "back"})


func heal(pos: Vector3, delay: float = 0.0) -> void:
	var st: Dictionary = {"edge": Color(0.08, 0.74, 0.30), "core": Color(0.82, 1.0, 0.74)}
	fx(S.CIRCLE, pos + Vector3(0.0, 0.05, 0.0), Vector2(2.5, 2.5), st, 0.9, {"delay": delay, "layer": "flat"})
	fx(S.PILLAR, pos + Vector3(0.0, 1.9, 0.0), Vector2(1.8, 3.8), st, 0.7, {"delay": delay, "alpha": 0.7, "layer": "back"})
	for i in range(5):
		var p: Vector3 = pos + Vector3(randf_range(-0.75, 0.75), randf_range(0.2, 0.9), 0.0)
		fx(S.PLUS, p, Vector2(0.42, 0.42), st, 0.8, {"delay": delay + 0.07 * float(i), "to": p + Vector3(0.0, 1.7, 0.0), "fade": "inout"})


func shield(pos: Vector3, delay: float = 0.0) -> void:
	var st: Dictionary = {"edge": Color(0.16, 0.56, 1.0), "core": Color(0.86, 0.97, 1.0)}
	fx(S.RING, pos + BODY, Vector2(3.4, 3.4), st, 0.36, {"delay": delay, "p0": 1.0, "p1": 0.35, "size_to": Vector2(2.6, 2.6)})
	fx(S.BUBBLE, pos + BODY, Vector2(2.6, 2.9), st, 0.4, {"delay": delay, "size_to": Vector2(2.1, 2.7), "fade": "out", "hdr": 1.5, "alpha": 0.7})


func buff(pos: Vector3, st: Dictionary, delay: float = 0.0, down: bool = false) -> void:
	fx(S.CHEVRON, pos + Vector3(0.0, 1.3, 0.0), Vector2(1.9, 2.8), st, 0.85, {"delay": delay, "rot": PI if down else 0.0})


func cleanse(pos: Vector3, delay: float = 0.0) -> void:
	var st: Dictionary = {"edge": Color(0.50, 0.86, 1.0), "core": Color(1.0, 1.0, 1.0)}
	fx(S.RING, pos + BODY, Vector2(0.5, 0.5), st, 0.45, {"delay": delay, "size_to": Vector2(3.0, 3.0)})


func death(pos: Vector3, st: Dictionary, big: bool) -> void:
	var k: float = 2.0 if big else 1.0
	fx(S.BURST, pos + BODY, Vector2(2.6, 2.6) * k, st, 0.4, {"size_to": Vector2(4.6, 4.6) * k, "hdr": 2.4})
	fx(S.RING, pos + Vector3(0.0, 0.06, 0.0), Vector2(1.0, 1.0), st, 0.5, {"layer": "flat", "size_to": Vector2(5.0, 5.0) * k})
	fx(S.VORTEX, pos + BODY, Vector2(2.2, 2.2) * k, st, 0.55, {"layer": "back", "spin": 6.0, "size_to": Vector2(0.6, 0.6)})
	sparks(pos + BODY, st, "burst", true)
	sparks(pos + BODY, st, "up", big)


func arrive(pos: Vector3, st: Dictionary, delay: float) -> void:
	fx(S.VORTEX, pos + Vector3(0.0, 0.05, 0.0), Vector2(2.8, 2.8), st, 0.7, {"delay": delay, "layer": "flat", "spin": 4.0})
	fx(S.PILLAR, pos + Vector3(0.0, 1.6, 0.0), Vector2(1.6, 3.2), st, 0.4, {"delay": delay + 0.1, "layer": "back", "alpha": 0.75})


func interrupt(pos: Vector3) -> void:
	var st: Dictionary = {"edge": Color(0.08, 0.62, 1.0), "core": Color(1.0, 1.0, 1.0)}
	fx(S.BURST, pos + BODY, Vector2(3.0, 3.0), st, 0.45, {"size_to": Vector2(6.0, 6.0), "hdr": 2.8})
	fx(S.RING, pos + BODY, Vector2(0.8, 0.8), st, 0.5, {"size_to": Vector2(6.0, 6.0)})
	sparks(pos + BODY, st, "burst", true)


func revive(pos: Vector3) -> void:
	var st: Dictionary = {"edge": GOLD_EDGE, "core": GOLD_CORE}
	fx(S.PILLAR, pos + Vector3(0.0, 3.4, 0.0), Vector2(2.6, 6.8), st, 0.9, {"hdr": 2.0})
	fx(S.LOTUS, pos + Vector3(0.0, 0.06, 0.0), Vector2(4.0, 4.0), st, 1.1, {"layer": "flat", "spin": 1.0})
	sparks(pos + BODY, st, "up", true)


func shockwave(pos: Vector3, st: Dictionary, size: float) -> void:
	fx(S.RING, Vector3(pos.x, 0.07, pos.z), Vector2(1.0, 1.0), st, 0.6, {"layer": "flat", "size_to": Vector2(size, size), "hdr": 2.2})


## Giant slow magic circle on the floor while a Divine Domain is active; pass an empty style to remove it.
func set_domain(st: Dictionary) -> void:
	if st.is_empty():
		if _domain_ring != null:
			_domain_ring.visible = false
		return
	if _domain_ring == null:
		_domain_ring = Quad.make()
		add_child(_domain_ring)
	if not _domain_ring.visible or _domain_ring.get_meta("c", Color.BLACK) != st["edge"]:
		Quad.configure(_domain_ring, S.CIRCLE, st["edge"], st["core"], "flat")
		_domain_ring.set_instance_shader_parameter("prog", 0.45)
		_domain_ring.set_instance_shader_parameter("alpha", 0.45)
		_domain_ring.position = Vector3(0.0, 0.04, 0.0)
		_domain_ring.scale = Vector3(15.0, 9.0, 1.0)
		_domain_ring.set_meta("c", st["edge"])
		_domain_ring.visible = true
