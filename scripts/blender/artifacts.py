"""Procedural 3D divine artifacts for 《諸天小神放置錄》 (one per faction, used by the 神通 cinematic).

Run headless (Blender 4.x):
    blender -b --factory-startup -P scripts/blender/artifacts.py -- --out public/assets/models [--preview DIR]

Every model is built from code (no imported meshes), centred on the origin, about 2 units across, with its
front facing -Y in Blender (which becomes +Z, toward the camera, in glTF / three.js). Each is exported as one
binary glTF (.glb). With --preview, a Cycles render of each model is saved too (for review only, not shipped).
"""
import math
import os
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
OUT = argv[argv.index("--out") + 1] if "--out" in argv else "public/assets/models"
PREVIEW = argv[argv.index("--preview") + 1] if "--preview" in argv else None
ONLY = argv[argv.index("--only") + 1].split(",") if "--only" in argv else None
os.makedirs(OUT, exist_ok=True)


# ----------------------------------------------------------------------------- scene helpers
def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def mat(name, color, metal=1.0, rough=0.3, emit=None, emit_strength=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*color, 1.0)
    b.inputs["Metallic"].default_value = metal
    b.inputs["Roughness"].default_value = rough
    if emit:
        b.inputs["Emission Color"].default_value = (*emit, 1.0)
        b.inputs["Emission Strength"].default_value = emit_strength
    return m


def obj_from_bm(name, bm, material, parent, smooth=True):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    if smooth:
        for p in me.polygons:
            p.use_smooth = True
        if hasattr(me, "use_auto_smooth"):
            me.use_auto_smooth = True
            me.auto_smooth_angle = math.radians(40)
    me.materials.append(material)
    o = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(o)
    o.parent = parent
    return o


def add_prim(kind, name, material, parent, loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1), **kw):
    ops = {
        "torus": bpy.ops.mesh.primitive_torus_add,
        "cyl": bpy.ops.mesh.primitive_cylinder_add,
        "cone": bpy.ops.mesh.primitive_cone_add,
        "sphere": bpy.ops.mesh.primitive_uv_sphere_add,
        "ico": bpy.ops.mesh.primitive_ico_sphere_add,
        "cube": bpy.ops.mesh.primitive_cube_add,
    }
    ops[kind](location=loc, rotation=rot, **kw)
    o = bpy.context.active_object
    o.name = name
    o.scale = scale
    o.data.materials.append(material)
    if kind not in ("cube",):
        bpy.ops.object.shade_smooth()
    o.parent = parent
    return o


def bevel(o, width=0.02, segments=2):
    m = o.modifiers.new("bevel", "BEVEL")
    m.width = width
    m.segments = segments
    m.limit_method = "ANGLE"


def root(name):
    e = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(e)
    return e


def extrude_polygon(name, pts2d, depth, material, parent, plane="XZ", y=0.0):
    """pts2d: closed outline (x, z) in the XZ plane (front faces -Y); extruded `depth` along Y, centred on y."""
    bm = bmesh.new()
    verts = [bm.verts.new((x, y - depth / 2, z)) for x, z in pts2d]
    face = bm.faces.new(verts)
    bmesh.ops.recalc_face_normals(bm, faces=[face])
    r = bmesh.ops.extrude_face_region(bm, geom=[face])
    moved = [g for g in r["geom"] if isinstance(g, bmesh.types.BMVert)]
    bmesh.ops.translate(bm, verts=moved, vec=(0, depth, 0))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    o = obj_from_bm(name, bm, material, parent, smooth=False)
    return o


def lathe(name, profile, material, parent, steps=48):
    """profile: list of (radius, z) from top to bottom; spun around Z."""
    bm = bmesh.new()
    vs = [bm.verts.new((r, 0, z)) for r, z in profile]
    edges = [bm.edges.new((vs[i], vs[i + 1])) for i in range(len(vs) - 1)]
    bmesh.ops.spin(bm, geom=vs + edges, cent=(0, 0, 0), axis=(0, 0, 1), angle=math.tau, steps=steps, use_duplicate=False)
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return obj_from_bm(name, bm, material, parent)


def arc(cx, cz, r, a0, a1, n):
    return [(cx + r * math.cos(a0 + (a1 - a0) * i / n), cz + r * math.sin(a0 + (a1 - a0) * i / n)) for i in range(n + 1)]


GOLD = (1.0, 0.71, 0.29)
PALE_GOLD = (1.0, 0.86, 0.55)


# ----------------------------------------------------------------------------- 天界：天罰神劍
def build_sword():
    R = root("art_tian")
    steel = mat("blade", (0.86, 0.92, 1.0), 1.0, 0.12, emit=(0.55, 0.8, 1.0), emit_strength=0.35)
    gold = mat("gold", GOLD, 1.0, 0.24)
    gem = mat("gem", (0.2, 0.55, 1.0), 0.0, 0.05, emit=(0.35, 0.75, 1.0), emit_strength=6.0)
    # blade: diamond cross-section, tapering to a point (tip down)
    bm = bmesh.new()
    rings = []
    L, W, T = 2.2, 0.17, 0.05
    for i, (z, w) in enumerate([(0.0, W), (-0.25, W * 1.04), (-1.4, W * 0.9), (-1.95, W * 0.55), (-L, 0.0)]):
        t = T if w > 0 else 0.0
        ring = [bm.verts.new((w, 0, z)), bm.verts.new((0, -t, z)), bm.verts.new((-w, 0, z)), bm.verts.new((0, t, z))]
        rings.append(ring)
    for a, b in zip(rings, rings[1:]):
        for k in range(4):
            bm.faces.new((a[k], a[(k + 1) % 4], b[(k + 1) % 4], b[k]))
    bm.faces.new(rings[0][::-1])
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    blade = obj_from_bm("blade", bm, steel, R, smooth=False)
    blade.location.z = 0.55
    # fuller (glowing groove) down the blade face
    groove = add_prim("cube", "fuller", gem, R, loc=(0, -0.045, -0.35), scale=(0.025, 0.012, 0.62))
    groove2 = add_prim("cube", "fuller_b", gem, R, loc=(0, 0.045, -0.35), scale=(0.025, 0.012, 0.62))
    # winged guard
    for s in (-1, 1):
        outline = [(s * 0.1, 0.72), (s * 0.5, 0.86), (s * 0.98, 1.18), (s * 0.82, 0.93), (s * 1.08, 0.86),
                   (s * 0.8, 0.72), (s * 1.0, 0.6), (s * 0.7, 0.58), (s * 0.84, 0.45), (s * 0.45, 0.5), (s * 0.1, 0.5)]
        if s < 0:
            outline = outline[::-1]
        w = extrude_polygon(f"wing_{s}", outline, 0.12, gold, R)
        bevel(w, 0.015, 2)
    add_prim("cube", "guard_bar", gold, R, loc=(0, 0, 0.6), scale=(0.16, 0.07, 0.11))
    add_prim("ico", "guard_gem", gem, R, loc=(0, -0.07, 0.6), scale=(0.09, 0.05, 0.11), subdivisions=2)
    add_prim("cyl", "grip", mat("grip", (0.35, 0.07, 0.05), 0.0, 0.6), R, loc=(0, 0, 0.98), scale=(0.055, 0.055, 0.3), vertices=16)
    for z in (0.76, 0.9, 1.04, 1.18):
        add_prim("torus", f"wrap{z}", gold, R, loc=(0, 0, z), major_radius=0.062, minor_radius=0.014, major_segments=20, minor_segments=8)
    add_prim("ico", "pommel", gold, R, loc=(0, 0, 1.36), scale=(0.11, 0.11, 0.13), subdivisions=2)
    add_prim("ico", "pommel_gem", gem, R, loc=(0, -0.09, 1.36), scale=(0.05, 0.03, 0.05), subdivisions=2)
    return R


# ----------------------------------------------------------------------------- 梵境：金剛法輪
def build_wheel():
    R = root("art_fan")
    gold = mat("gold", GOLD, 1.0, 0.22)
    pale = mat("pale_gold", PALE_GOLD, 1.0, 0.3, emit=(1.0, 0.75, 0.35), emit_strength=0.4)
    ruby = mat("ruby", (1.0, 0.1, 0.12), 0.0, 0.05, emit=(1.0, 0.25, 0.2), emit_strength=4.0)
    rx = (math.pi / 2, 0, 0)  # rings in the XZ plane, facing -Y
    add_prim("torus", "rim", gold, R, rot=rx, major_radius=0.86, minor_radius=0.07, major_segments=96, minor_segments=16)
    add_prim("torus", "rim_in", pale, R, rot=rx, major_radius=0.74, minor_radius=0.03, major_segments=96, minor_segments=10)
    add_prim("torus", "hub_ring", gold, R, rot=rx, major_radius=0.24, minor_radius=0.045, major_segments=48, minor_segments=12)
    add_prim("cyl", "hub", pale, R, rot=rx, scale=(0.2, 0.2, 0.06), vertices=48)
    add_prim("ico", "hub_gem", ruby, R, loc=(0, -0.07, 0), scale=(0.09, 0.05, 0.09), subdivisions=2)
    for i in range(8):
        a = i / 8 * math.tau
        c, s = math.cos(a), math.sin(a)
        # tapered spoke from hub to rim
        sp = add_prim("cone", f"spoke{i}", gold, R, loc=(c * 0.5, 0, s * 0.5), rot=(0, math.pi / 2 - a, 0),
                      radius1=0.05, radius2=0.025, depth=0.52, vertices=12)
        # flame knob outside the rim
        add_prim("cone", f"knob{i}", pale, R, loc=(c * 1.0, 0, s * 1.0), rot=(0, math.pi / 2 - a, 0),
                 radius1=0.07, radius2=0.0, depth=0.2, vertices=16)
        add_prim("ico", f"bead{i}", ruby, R, loc=(c * 0.86, -0.07, s * 0.86), scale=(0.035, 0.03, 0.035), subdivisions=1)
    # lotus petals around the hub
    for i in range(8):
        a = (i + 0.5) / 8 * math.tau
        p = add_prim("sphere", f"petal{i}", pale, R, loc=(math.cos(a) * 0.36, -0.02, math.sin(a) * 0.36),
                     rot=(0, math.pi / 2 - a, 0), scale=(0.05, 0.03, 0.13), segments=16, ring_count=8)
    return R


# ----------------------------------------------------------------------------- 玄門：八卦太極盤
def build_taiji():
    R = root("art_xuan")
    gold = mat("gold", GOLD, 1.0, 0.25)
    jade = mat("jade", (0.04, 0.2, 0.18), 0.35, 0.22)
    yang = mat("yang", (0.95, 0.97, 1.0), 0.0, 0.2, emit=(0.6, 0.9, 1.0), emit_strength=1.6)
    yin = mat("yin", (0.03, 0.04, 0.08), 0.6, 0.18, emit=(0.05, 0.2, 0.5), emit_strength=0.6)
    cyan = mat("cyan", (0.3, 0.9, 1.0), 0.0, 0.1, emit=(0.3, 0.9, 1.0), emit_strength=3.0)
    rx = (math.pi / 2, 0, 0)
    add_prim("cyl", "disc", jade, R, rot=rx, scale=(0.9, 0.9, 0.06), vertices=96)
    add_prim("torus", "rim", gold, R, rot=rx, major_radius=0.92, minor_radius=0.06, major_segments=96, minor_segments=14)
    add_prim("torus", "ring_mid", gold, R, rot=rx, major_radius=0.46, minor_radius=0.025, major_segments=72, minor_segments=8)
    # taiji: yang half = big right semicircle + small top bulge - small bottom notch
    r = 0.42
    yang_pts = arc(0, 0, r, -math.pi / 2, math.pi / 2, 32)                # right big half, bottom -> top
    yang_pts += arc(0, r / 2, r / 2, math.pi / 2, 3 * math.pi / 2, 16)[1:]  # left bulge at the top, top -> centre
    yang_pts += arc(0, -r / 2, r / 2, math.pi / 2, -math.pi / 2, 16)[1:-1]  # right notch at the bottom, centre -> bottom
    extrude_polygon("yang", yang_pts, 0.05, yang, R, y=-0.07)
    yin_pts = [(-x, -z) for x, z in yang_pts]
    extrude_polygon("yin", yin_pts, 0.05, yin, R, y=-0.07)
    add_prim("cyl", "dot_yin", yin, R, loc=(0, -0.1, r / 2), rot=rx, scale=(0.06, 0.06, 0.02), vertices=24)
    add_prim("cyl", "dot_yang", yang, R, loc=(0, -0.1, -r / 2), rot=rx, scale=(0.06, 0.06, 0.02), vertices=24)
    # eight trigrams (solid bar or broken pair), bit pattern per direction
    for i in range(8):
        a = math.pi / 2 - i / 8 * math.tau
        for b in range(3):
            rr = 0.58 + b * 0.09
            solid = (i >> b) & 1
            for part in ([(0.0, 0.11)] if solid else [(-0.065, 0.045), (0.065, 0.045)]):
                off, half = part
                cx, cz = math.cos(a) * rr - math.sin(a) * off, math.sin(a) * rr + math.cos(a) * off
                add_prim("cube", f"tri{i}{b}{off}", cyan if b == 2 else gold, R, loc=(cx, -0.08, cz),
                         rot=(0, -a + math.pi / 2, 0), scale=(0.022, 0.02, half))
    return R


# ----------------------------------------------------------------------------- 幽冥：引魂古鐘
def build_bell():
    R = root("art_you")
    bronze = mat("bronze", (0.42, 0.32, 0.2), 1.0, 0.42)
    verd = mat("verdigris", (0.2, 0.42, 0.36), 0.4, 0.5)
    soul = mat("soul", (0.6, 0.35, 1.0), 0.0, 0.2, emit=(0.62, 0.3, 1.0), emit_strength=4.5)
    prof = [(0.001, 1.02), (0.18, 1.0), (0.32, 0.93), (0.4, 0.78), (0.44, 0.45), (0.5, 0.1), (0.62, -0.18),
            (0.74, -0.38), (0.78, -0.44), (0.74, -0.46), (0.66, -0.42), (0.55, -0.2), (0.44, 0.1), (0.36, 0.45),
            (0.3, 0.8), (0.16, 0.9), (0.001, 0.92)]
    lathe("bell", prof, bronze, R, steps=64)
    for z, rr, m in ((0.62, 0.43, verd), (0.2, 0.5, verd), (-0.35, 0.73, bronze)):
        add_prim("torus", f"band{z}", m, R, loc=(0, 0, z), major_radius=rr, minor_radius=0.035, major_segments=64, minor_segments=10)
    add_prim("torus", "mouth_glow", soul, R, loc=(0, 0, -0.43), major_radius=0.71, minor_radius=0.02, major_segments=64, minor_segments=8)
    add_prim("torus", "loop", bronze, R, loc=(0, 0, 1.15), rot=(math.pi / 2, 0, 0), major_radius=0.16, minor_radius=0.045, major_segments=32, minor_segments=10)
    # glowing rune studs in two rows
    for row, (z, rr) in enumerate(((0.42, 0.455), (-0.05, 0.56))):
        for i in range(12):
            a = (i + row * 0.5) / 12 * math.tau
            add_prim("ico", f"stud{row}{i}", soul if i % 3 == 0 else verd, R,
                     loc=(math.cos(a) * rr, math.sin(a) * rr, z), scale=(0.035, 0.035, 0.035), subdivisions=1)
    add_prim("ico", "clapper", soul, R, loc=(0, 0, -0.62), scale=(0.11, 0.11, 0.11), subdivisions=3)
    return R


# ----------------------------------------------------------------------------- 妖魔：妖月彎刃
def build_crescent():
    R = root("art_yao")
    dark = mat("dark_iron", (0.13, 0.06, 0.07), 1.0, 0.3)
    blood = mat("blood_edge", (1.0, 0.18, 0.1), 0.0, 0.2, emit=(1.0, 0.18, 0.08), emit_strength=4.0)
    eye = mat("demon_eye", (1.0, 0.75, 0.1), 0.0, 0.05, emit=(1.0, 0.55, 0.05), emit_strength=6.0)
    # crescent = unit circle minus an offset circle; the two meet at (ix, +-iz)
    ox, orad = 0.38, 0.8
    ix = (1 - orad * orad + ox * ox) / (2 * ox)
    iz = math.sqrt(max(0.0, 1 - ix * ix))
    a_out = math.atan2(iz, ix)
    a_in = math.atan2(iz, ix - ox)
    outer = arc(0, 0, 1.0, a_out, math.tau - a_out, 56)              # round the back (left side)
    inner = arc(ox, 0, orad, -a_in, -math.tau + a_in, 48)            # back along the cutting edge
    blade = extrude_polygon("crescent", outer + inner[1:-1], 0.1, dark, R)
    bevel(blade, 0.03, 2)
    # glowing cutting edge: a thin strip just inside the inner arc
    edge_in = arc(ox, 0, orad * 0.97, -a_in - 0.05, -math.tau + a_in + 0.05, 48)
    edge_out = arc(ox, 0, orad * 1.03, -math.tau + a_in + 0.12, -a_in - 0.12, 48)
    extrude_polygon("crescent_edge", edge_out + edge_in, 0.12, blood, R)
    # thorns along the back
    for i in range(9):
        a = math.radians(110 + i * 17.5)
        c, s = math.cos(a), math.sin(a)
        add_prim("cone", f"thorn{i}", dark, R, loc=(c * 1.07, 0, s * 1.07), rot=(0, math.pi / 2 - a, 0),
                 radius1=0.05, radius2=0.0, depth=0.18 + 0.08 * (i % 2), vertices=10)
    add_prim("ico", "eye", eye, R, loc=(-0.72, -0.07, 0), scale=(0.1, 0.05, 0.16), subdivisions=3)
    add_prim("torus", "eye_ring", blood, R, loc=(-0.72, -0.05, 0), rot=(math.pi / 2, 0, 0), scale=(1, 1.5, 1),
             major_radius=0.13, minor_radius=0.018, major_segments=32, minor_segments=8)
    return R


BUILDERS = {"tian": build_sword, "fan": build_wheel, "xuan": build_taiji, "you": build_bell, "yao": build_crescent}


def normalize(R, size=2.0):
    bpy.context.view_layer.update()
    lo, hi = Vector((1e9,) * 3), Vector((-1e9,) * 3)
    for o in R.children_recursive:
        if o.type != "MESH":
            continue
        for c in o.bound_box:
            w = o.matrix_world @ Vector(c)
            lo = Vector(map(min, lo, w)); hi = Vector(map(max, hi, w))
    span = max(hi - lo)
    centre = (lo + hi) / 2
    R.location = -centre * (size / span)
    R.scale = (size / span,) * 3
    bpy.context.view_layer.update()


def export(R, name):
    bpy.ops.object.select_all(action="DESELECT")
    for o in R.children_recursive:
        o.select_set(True)
    R.select_set(True)
    bpy.context.view_layer.objects.active = R
    path = os.path.abspath(os.path.join(OUT, f"{name}.glb"))
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True, export_apply=True,
                              export_yup=True, export_extras=False, export_cameras=False, export_lights=False)
    return path


def preview(name):
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = 64
    sc.cycles.use_denoising = False  # distro builds may lack OpenImageDenoise
    sc.render.resolution_x = sc.render.resolution_y = 560
    sc.render.film_transparent = False
    w = bpy.data.worlds.new("w"); sc.world = w; w.use_nodes = True
    w.node_tree.nodes["Background"].inputs["Color"].default_value = (0.02, 0.025, 0.05, 1)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    bpy.context.collection.objects.link(cam)
    cam.location = (1.2, -5.2, 1.0)
    cam.rotation_euler = (Vector((0, 0, 0)) - cam.location).to_track_quat("-Z", "Y").to_euler()
    cam.data.lens = 50
    sc.camera = cam
    for loc, e, col in (((3, -3, 4), 900, (1, 0.92, 0.8)), ((-4, -2, 1), 350, (0.6, 0.75, 1)), ((0, 4, 3), 600, (1, 0.8, 0.6))):
        L = bpy.data.objects.new("L", bpy.data.lights.new("L", "AREA"))
        L.data.energy = e; L.data.size = 3; L.data.color = col
        L.location = loc
        L.rotation_euler = (Vector((0, 0, 0)) - L.location).to_track_quat("-Z", "Y").to_euler()
        bpy.context.collection.objects.link(L)
    sc.render.filepath = os.path.abspath(os.path.join(PREVIEW, f"{name}.png"))
    bpy.ops.render.render(write_still=True)


for key, fn in BUILDERS.items():
    if ONLY and key not in ONLY:
        continue
    reset()
    R = fn()
    normalize(R)
    p = export(R, f"artifact_{key}")
    print("exported", p, os.path.getsize(p))
    if PREVIEW:
        os.makedirs(PREVIEW, exist_ok=True)
        preview(f"artifact_{key}")
