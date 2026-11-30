"""
Builds the hero car for the Night Circuit portfolio and exports it as glTF.

An original, stylised modern open-wheeler — not a model of any real car or
team. Everything is generated from numbers in this file, so the car can be
regenerated or tweaked without touching Blender's UI.

Run headless:
    blender -b -P tools/blender/build_car.py -- <out.glb> [preview_dir]

Axes (Blender): +X forward, +Z up, -Y is the car's right-hand side.
Origin: centre of the car at wheel-axle height (ground is at z = -WHEEL_R).

Objects exported:
    Body      everything that doesn't spin
    Wheel_F   one front wheel at the origin (axle along Y)
    Wheel_R   one rear wheel at the origin
Materials are named so the site can swap in its own shaders:
    Paint, Accent, Carbon, Dark, Rubber, Rim, NeonCyan, NeonMagenta,
    Helmet, Visor, RainLight
"""

import math
import os
import sys

import bmesh
import bpy
from mathutils import Vector

WHEEL_R = 0.36
WHEELBASE_F = 1.62
WHEELBASE_R = -1.48
TRACK_F = 0.82
TRACK_R = 0.84

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
OUT = os.path.abspath(argv[0] if argv else "car.glb")
PREVIEW = os.path.abspath(argv[1]) if len(argv) > 1 else None


# --------------------------------------------------------------------- scene

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


MATS = {}


def material(name, color, metallic=0.0, roughness=0.5, emission=None, strength=0.0, clearcoat=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*color, 1)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    if clearcoat and "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = clearcoat
    if emission:
        bsdf.inputs["Emission Color"].default_value = (*emission, 1)
        bsdf.inputs["Emission Strength"].default_value = strength
    m.diffuse_color = (*(emission or color), 1)  # workbench preview colour
    MATS[name] = m
    return m


def make_materials():
    material("Paint", (0.012, 0.010, 0.025), metallic=0.6, roughness=0.25, clearcoat=1.0)
    material("Accent", (0.85, 0.87, 0.92), metallic=0.1, roughness=0.3, clearcoat=1.0)
    material("Carbon", (0.015, 0.015, 0.018), metallic=0.3, roughness=0.45)
    material("Dark", (0.004, 0.004, 0.005), roughness=0.8)
    material("Rubber", (0.02, 0.02, 0.022), roughness=0.9)
    material("Rim", (0.08, 0.085, 0.1), metallic=0.95, roughness=0.25)
    material("NeonCyan", (0, 0.9, 1.0), emission=(0, 0.9, 1.0), strength=6)
    material("NeonMagenta", (1.0, 0.17, 0.84), emission=(1.0, 0.17, 0.84), strength=6)
    material("Helmet", (0.93, 0.94, 0.96), roughness=0.2, clearcoat=1.0)
    material("Visor", (0.0, 0.9, 1.0), emission=(0, 0.9, 1.0), strength=3)
    material("RainLight", (1.0, 0.05, 0.1), emission=(1.0, 0.05, 0.1), strength=8)


def new_object(name, bm, mats):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for m in mats:
        me.materials.append(MATS[m])
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def smooth(ob, levels=2):
    for p in ob.data.polygons:
        p.use_smooth = True
    mod = ob.modifiers.new("subsurf", "SUBSURF")
    mod.levels = levels
    mod.render_levels = levels
    return ob


# --------------------------------------------------------------------- lofting

def loft(name, sections, mats, K=24, y0=0.0, face_mat=None, cap=True):
    """
    Skin a list of cross-sections into a closed mesh.
    Each section: (x, half_width, z_bottom, z_top, squareness) — a superellipse
    whose exponent `squareness` runs from 2 (ellipse) to ~5 (rounded box).
    face_mat(centre) -> material index, for painting the livery by region.
    """
    bm = bmesh.new()
    rings = []
    for x, hw, zb, zt, n in sections:
        zc = (zb + zt) / 2
        hh = (zt - zb) / 2
        ring = []
        for k in range(K):
            a = 2 * math.pi * k / K
            c, s = math.cos(a), math.sin(a)
            yy = hw * math.copysign(abs(c) ** (2 / n), c)
            zz = hh * math.copysign(abs(s) ** (2 / n), s)
            ring.append(bm.verts.new((x, y0 + yy, zc + zz)))
        rings.append(ring)
    for i in range(len(rings) - 1):
        for k in range(K):
            a, b = rings[i][k], rings[i][(k + 1) % K]
            c, d = rings[i + 1][(k + 1) % K], rings[i + 1][k]
            bm.faces.new((a, b, c, d))
    caps = []
    if cap:
        caps.append(bm.faces.new(rings[0][::-1]))
        caps.append(bm.faces.new(rings[-1]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if face_mat:
        for f in bm.faces:
            f.material_index = face_mat(f.calc_center_median(), f in caps)
    return new_object(name, bm, mats)


def box(name, size, loc, mats, rot=(0, 0, 0), bevel=0.0):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
    ob = new_object(name, bm, mats)
    ob.location = loc
    ob.rotation_euler = rot
    if bevel:
        mod = ob.modifiers.new("bevel", "BEVEL")
        mod.width = bevel
        mod.segments = 3
    return ob


def wing(name, span, chord, thick, loc, angle, mats):
    """A thin, cambered element spanning Y."""
    sections = []
    bm = bmesh.new()
    # Airfoil profile in XZ, extruded along Y.
    prof = []
    N = 10
    for i in range(N + 1):
        t = i / N
        x = -chord * t
        camber = math.sin(math.pi * t) * chord * 0.08
        half = thick * (1 - t) ** 0.8 * math.sin(math.pi * max(t, 0.06)) ** 0.3 + 0.002
        prof.append((x, camber + half))
    for i in range(N, -1, -1):
        t = i / N
        x = -chord * t
        camber = math.sin(math.pi * t) * chord * 0.08
        half = thick * (1 - t) ** 0.8 * math.sin(math.pi * max(t, 0.06)) ** 0.3 + 0.002
        prof.append((x, camber - half))
    left = [bm.verts.new((x, span, z)) for x, z in prof]
    right = [bm.verts.new((x, -span, z)) for x, z in prof]
    P = len(prof)
    for i in range(P):
        j = (i + 1) % P
        bm.faces.new((left[i], left[j], right[j], right[i]))
    bm.faces.new(left)
    bm.faces.new(right[::-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    del sections
    ob = new_object(name, bm, mats)
    ob.location = loc
    ob.rotation_euler = (0, angle, 0)
    return ob


# --------------------------------------------------------------------- car

def build_body():
    parts = []

    # Monocoque, nose to gearbox. Livery: white nose tip and a centre stripe.
    mono = [
        (2.80, 0.05, -0.20, -0.12, 2.4),
        (2.55, 0.10, -0.22, -0.06, 2.6),
        (2.20, 0.14, -0.23, 0.02, 2.8),
        (1.80, 0.19, -0.24, 0.12, 3.0),
        (1.35, 0.25, -0.25, 0.22, 3.2),
        (0.85, 0.31, -0.27, 0.31, 3.4),
        (0.30, 0.36, -0.28, 0.36, 3.4),
        (-0.20, 0.38, -0.28, 0.42, 3.4),
        (-0.70, 0.36, -0.28, 0.46, 3.2),
        (-1.20, 0.28, -0.27, 0.40, 3.0),
        (-1.70, 0.19, -0.25, 0.30, 2.8),
        (-2.15, 0.12, -0.22, 0.18, 2.6),
        (-2.50, 0.07, -0.18, 0.08, 2.4),
    ]

    def mono_mat(c, is_cap):
        if c.x > 2.15:
            return 1  # Accent nose tip
        if abs(c.y) < 0.07 and c.z > 0.1 and -2.0 < c.x < 1.9:
            return 1  # centre stripe
        return 0

    parts.append(smooth(loft("Mono", mono, ["Paint", "Accent"], K=28, face_mat=mono_mat)))

    # Cockpit opening: a dark recess on top.
    cockpit = [
        (0.62, 0.05, 0.26, 0.33, 2.2),
        (0.45, 0.20, 0.25, 0.37, 2.6),
        (0.05, 0.25, 0.25, 0.40, 2.8),
        (-0.30, 0.22, 0.25, 0.43, 2.6),
        (-0.42, 0.05, 0.25, 0.43, 2.2),
    ]
    parts.append(smooth(loft("Cockpit", cockpit, ["Dark"], K=20)))

    # Airbox / roll hoop above the driver's head.
    airbox = [
        (-0.20, 0.04, 0.38, 0.60, 2.2),
        (-0.30, 0.11, 0.36, 0.70, 2.5),
        (-0.55, 0.12, 0.36, 0.69, 2.6),
        (-1.00, 0.08, 0.34, 0.54, 2.4),
        (-1.55, 0.03, 0.30, 0.38, 2.2),
    ]

    def airbox_mat(c, is_cap):
        return 1 if is_cap and c.x > -0.25 else 0  # dark intake mouth

    parts.append(smooth(loft("Airbox", airbox, ["Paint", "Dark"], K=20, face_mat=airbox_mat)))

    # Sidepods, with dark intake mouths and an undercut.
    pod = [
        (0.66, 0.10, -0.17, 0.06, 3.2),
        (0.50, 0.18, -0.21, 0.12, 3.4),
        (0.15, 0.20, -0.24, 0.12, 3.2),
        (-0.40, 0.17, -0.26, 0.06, 2.9),
        (-1.00, 0.12, -0.27, -0.04, 2.6),
        (-1.60, 0.06, -0.27, -0.13, 2.3),
    ]
    for side, accent in ((1, "NeonCyan"), (-1, "NeonMagenta")):
        def pod_mat(c, is_cap, side=side):
            if is_cap and c.x > 0.5:
                return 1
            return 0
        parts.append(smooth(loft(f"Pod{side}", pod, ["Paint", "Dark"], K=24, y0=side * 0.47, face_mat=pod_mat)))
        # Neon line along the sidepod shoulder.
        parts.append(box(f"PodLine{side}", (1.3, 0.012, 0.012), (-0.25, side * 0.668, 0.02), [accent]))

    # Floor with a glowing edge.
    floor = box("Floor", (3.2, 1.50, 0.025), (-0.55, 0, -0.30), ["Carbon"], bevel=0.01)
    parts.append(floor)
    for side, accent in ((1, "NeonCyan"), (-1, "NeonMagenta")):
        parts.append(box(f"FloorEdge{side}", (2.6, 0.012, 0.03), (-0.65, side * 0.752, -0.29), [accent]))

    # Shark fin.
    fin = bmesh.new()
    pts = [(-0.75, 0.60), (-2.20, 0.46), (-2.20, 0.18), (-1.10, 0.40)]
    a = [fin.verts.new((x, 0.012, z)) for x, z in pts]
    b = [fin.verts.new((x, -0.012, z)) for x, z in pts]
    fin.faces.new(a)
    fin.faces.new(b[::-1])
    for i in range(4):
        j = (i + 1) % 4
        fin.faces.new((a[i], b[i], b[j], a[j]))
    bmesh.ops.recalc_face_normals(fin, faces=fin.faces)
    parts.append(new_object("Fin", fin, ["Paint"]))
    top = Vector((-0.75, 0, 0.60)), Vector((-2.20, 0, 0.46))
    d = top[1] - top[0]
    line = box("FinLine", (d.length, 0.03, 0.012), (top[0] + top[1]) / 2, ["NeonMagenta"])
    line.rotation_euler = (0, -math.atan2(d.z, d.x), 0)
    parts.append(line)

    # Front wing: three elements, endplates, neon trailing edge.
    for i, (dx, dz, ang, chord) in enumerate([(0.0, 0.0, 0.06, 0.34), (-0.20, 0.05, -0.18, 0.22), (-0.34, 0.11, -0.36, 0.16)]):
        parts.append(wing(f"FW{i}", 0.94, chord, 0.022, (3.02 + dx, 0, -0.29 + dz), ang, ["Carbon"]))
    parts.append(box("FWEdge", (0.012, 1.86, 0.012), (2.53, 0, -0.14), ["NeonCyan"]))
    for side in (1, -1):
        parts.append(box(f"FWPlate{side}", (0.52, 0.018, 0.22), (2.80, side * 0.95, -0.21), ["Accent"], bevel=0.006))
    # Nose pylons.
    for side in (1, -1):
        parts.append(box(f"NosePylon{side}", (0.10, 0.015, 0.12), (2.62, side * 0.07, -0.20), ["Carbon"]))

    # Rear wing: main plane + flap, endplates, beam wing, pylon.
    parts.append(wing("RWMain", 0.52, 0.34, 0.03, (-2.30, 0, 0.50), 0.10, ["Carbon"]))
    parts.append(wing("RWFlap", 0.52, 0.20, 0.02, (-2.42, 0, 0.62), -0.45, ["Carbon"]))
    parts.append(box("RWEdge", (0.012, 1.02, 0.012), (-2.60, 0, 0.71), ["NeonMagenta"]))
    for side in (1, -1):
        parts.append(box(f"RWPlate{side}", (0.58, 0.02, 0.62), (-2.42, side * 0.535, 0.40), ["Paint"], bevel=0.01))
        parts.append(box(f"RWPlateLine{side}", (0.5, 0.022, 0.012), (-2.42, side * 0.535, 0.66), ["NeonCyan" if side > 0 else "NeonMagenta"]))
    parts.append(wing("BeamWing", 0.42, 0.20, 0.02, (-2.25, 0, 0.12), 0.15, ["Carbon"]))
    parts.append(box("RWPylon", (0.20, 0.03, 0.42), (-2.35, 0, 0.28), ["Carbon"]))
    # Rain light under the crash structure.
    parts.append(box("RainLight", (0.03, 0.18, 0.07), (-2.53, 0, -0.04), ["RainLight"]))

    # Suspension wishbones (thin carbon struts) to each wheel.
    for (wx, wy) in ((WHEELBASE_F, TRACK_F), (WHEELBASE_R, TRACK_R)):
        for side in (1, -1):
            for dz, dx in ((0.08, 0.12), (-0.10, -0.10)):
                start = Vector((wx + dx * 2, side * 0.18, dz * 0.8))
                end = Vector((wx, side * (wy - 0.15), dz))
                mid = (start + end) / 2
                d = end - start
                s = box(f"Arm{wx}{side}{dz}", (d.length, 0.025, 0.012), mid, ["Carbon"])
                s.rotation_euler = (0, 0, math.atan2(d.y, d.x))

    # Halo: a wishbone-shaped tube over the cockpit, plus its centre pillar.
    curve = bpy.data.curves.new("Halo", "CURVE")
    curve.dimensions = "3D"
    curve.bevel_depth = 0.026
    curve.bevel_resolution = 4
    spline = curve.splines.new("POLY")
    pts = [(-0.30, 0.27, 0.46), (-0.05, 0.31, 0.60), (0.25, 0.25, 0.63), (0.47, 0.0, 0.62),
           (0.25, -0.25, 0.63), (-0.05, -0.31, 0.60), (-0.30, -0.27, 0.46)]
    spline.points.add(len(pts) - 1)
    for pt, co in zip(spline.points, pts):
        pt.co = (*co, 1)
    spline.type = "NURBS"
    spline.order_u = 3
    spline.use_endpoint_u = True
    spline.resolution_u = 12
    halo = bpy.data.objects.new("Halo", curve)
    bpy.context.scene.collection.objects.link(halo)
    curve.materials.append(MATS["Carbon"])
    bpy.context.view_layer.objects.active = halo
    halo.select_set(True)
    bpy.ops.object.convert(target="MESH")
    halo = bpy.context.view_layer.objects.active
    parts.append(halo)
    pillar_a = Vector((0.46, 0, 0.61))
    pillar_b = Vector((0.66, 0, 0.32))
    d = pillar_b - pillar_a
    p = box("HaloPillar", (d.length, 0.045, 0.045), (pillar_a + pillar_b) / 2, ["Carbon"], bevel=0.01)
    p.rotation_euler = (0, -math.atan2(d.z, d.x), 0)
    parts.append(p)

    # Driver's helmet and visor.
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=24, v_segments=16, radius=0.15)
    helmet = new_object("Helmet", bm, ["Helmet"])
    helmet.location = (-0.05, 0, 0.47)
    for poly in helmet.data.polygons:
        poly.use_smooth = True
    parts.append(helmet)
    parts.append(box("Visor", (0.03, 0.19, 0.045), (0.085, 0, 0.49), ["Visor"], bevel=0.01))

    # Mirrors on stalks.
    for side in (1, -1):
        parts.append(box(f"Mirror{side}", (0.07, 0.14, 0.05), (0.62, side * 0.48, 0.42), ["Paint"], bevel=0.01))
        parts.append(box(f"MirrorStalk{side}", (0.03, 0.12, 0.015), (0.62, side * 0.38, 0.38), ["Carbon"]))

    return parts


def build_wheel(name, width):
    """Tyre with rounded shoulders, aero wheel cover with a neon ring. Axle = Y."""
    parts = []
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=56, radius1=WHEEL_R, radius2=WHEEL_R, depth=width)
    tyre = new_object(name + "_Tyre", bm, ["Rubber"])
    tyre.rotation_euler = (math.pi / 2, 0, 0)
    bev = tyre.modifiers.new("bevel", "BEVEL")
    bev.width = 0.06
    bev.segments = 5
    bev.limit_method = "ANGLE"
    for p in tyre.data.polygons:
        p.use_smooth = True
    parts.append(tyre)
    for side in (1, -1):
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, segments=48, radius1=0.25, radius2=0.22, depth=0.02)
        cover = new_object(f"{name}_Cover{side}", bm, ["Rim"])
        cover.rotation_euler = (side * math.pi / 2, 0, 0)
        cover.location = (0, side * (width / 2 + 0.002), 0)
        parts.append(cover)
        bm = bmesh.new()
        bmesh.ops.create_circle(bm, cap_ends=False, radius=0.235, segments=48)
        ring = new_object(f"{name}_Ring{side}", bm, ["NeonCyan"])
        ring.rotation_euler = (math.pi / 2, 0, 0)
        ring.location = (0, side * (width / 2 + 0.014), 0)
        sk = ring.modifiers.new("skin", "SKIN")
        for v in ring.data.skin_vertices[0].data:
            v.radius = (0.012, 0.012)
        parts.append(ring)
        # Spoke marks so rotation reads.
        for i in range(3):
            a = i * 2 * math.pi / 3
            m = box(f"{name}_Mark{side}{i}", (0.16, 0.006, 0.025), (math.cos(a) * 0.12, side * (width / 2 + 0.015), math.sin(a) * 0.12), ["Accent"])
            m.rotation_euler = (0, -a, 0)
            parts.append(m)
    return parts


def join(name, objects):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objects:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    # Apply modifiers first so the export is exactly what we preview.
    for o in objects:
        bpy.context.view_layer.objects.active = o
        for m in list(o.modifiers):
            bpy.ops.object.modifier_apply(modifier=m.name)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    ob.name = name
    ob.data.name = name
    return ob


def export(objs):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=OUT,
        export_format="GLB",
        use_selection=True,
        export_apply=True,
        export_yup=True,
        export_materials="EXPORT",
        export_normals=True,
    )


def preview(body, wf, wr):
    os.makedirs(PREVIEW, exist_ok=True)
    scene = bpy.context.scene
    dupes = []
    for (x, y, w) in ((WHEELBASE_F, TRACK_F, wf), (WHEELBASE_F, -TRACK_F, wf), (WHEELBASE_R, TRACK_R, wr), (WHEELBASE_R, -TRACK_R, wr)):
        d = w.copy()
        d.location = (x, y, 0)
        scene.collection.objects.link(d)
        dupes.append(d)
    # Ground.
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=8)
    g = new_object("Ground", bm, ["Carbon"])
    g.location = (0, 0, -WHEEL_R)
    scene.render.engine = "BLENDER_WORKBENCH"
    shading = scene.display.shading
    shading.light = "STUDIO"
    shading.color_type = "MATERIAL"
    shading.show_shadows = True
    shading.show_cavity = True
    scene.display.shading.cavity_type = "BOTH"
    world = bpy.data.worlds.new("W")
    scene.world = world
    world.color = (0.05, 0.05, 0.07)
    scene.render.resolution_x = 1200
    scene.render.resolution_y = 640
    cam_data = bpy.data.cameras.new("Cam")
    cam_data.lens = 50
    cam = bpy.data.objects.new("Cam", cam_data)
    scene.collection.objects.link(cam)
    scene.camera = cam
    target = bpy.data.objects.new("Target", None)
    scene.collection.objects.link(target)
    target.location = (0, 0, 0.05)
    c = cam.constraints.new("TRACK_TO")
    c.target = target
    c.track_axis = "TRACK_NEGATIVE_Z"
    c.up_axis = "UP_Y"
    for name, loc in (("front34", (5.2, -4.2, 1.6)), ("rear34", (-5.0, -4.0, 1.9)), ("side", (0.2, -7.5, 0.6)), ("top", (0.01, -0.01, 9.0))):
        cam.location = loc
        scene.render.filepath = os.path.join(PREVIEW, f"car_{name}.png")
        bpy.ops.render.render(write_still=True)


def main():
    reset()
    make_materials()
    body = join("Body", build_body())
    wf = join("Wheel_F", build_wheel("WF", 0.34))
    wr = join("Wheel_R", build_wheel("WR", 0.42))
    export([body, wf, wr])
    print(f"exported {OUT}")
    if PREVIEW:
        preview(body, wf, wr)
        print(f"previews in {PREVIEW}")


main()
