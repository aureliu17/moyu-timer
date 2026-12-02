import bpy
import bmesh
import math
import os
import json
import struct
from mathutils import Vector, Matrix, Euler

PROJECT_DIR = r"d:\ai应用\摸鱼计时器\blender"
EXPORT_DIR = r"d:\ai应用\摸鱼计时器\public\models"
ARTIFACT_DIR = r"C:\Users\Aurelius\.gemini\antigravity\brain\4fd80026-0da5-462c-bc37-2a2e454f6fed"
os.makedirs(PROJECT_DIR, exist_ok=True)
os.makedirs(os.path.join(PROJECT_DIR, "textures"), exist_ok=True)
os.makedirs(EXPORT_DIR, exist_ok=True)


def clear_scene():
    for obj in list(bpy.data.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    for col in (
        bpy.data.meshes,
        bpy.data.materials,
        bpy.data.lights,
        bpy.data.cameras,
        bpy.data.images,
        bpy.data.armatures,
        bpy.data.actions,
    ):
        for item in list(col):
            if item.users == 0:
                col.remove(item)


def get_bsdf(mat):
    if mat.node_tree is None:
        mat.use_nodes = True
    return next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")


def srgb_lin(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_lin(h):
    h = h.lstrip("#")
    return (srgb_lin(int(h[0:2], 16) / 255.0), srgb_lin(int(h[2:4], 16) / 255.0), srgb_lin(int(h[4:6], 16) / 255.0))


def lerp3(a, b, t):
    t = max(0.0, min(1.0, t))
    return (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t)


def smoothstep(e0, e1, x):
    t = max(0.0, min(1.0, (x - e0) / (e1 - e0 + 1e-8)))
    return t * t * (3.0 - 2.0 * t)


def set_smooth(mesh):
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
    mesh.update()


def setup_cycles(samples=64, res=768):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = samples
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 8
    scene.cycles.transmission_bounces = 8
    scene.cycles.transparent_max_bounces = 8
    try:
        prefs = bpy.context.preferences.addons["cycles"].preferences
        for backend in ("OPTIX", "CUDA", "HIP", "ONEAPI"):
            try:
                prefs.compute_device_type = backend
                prefs.get_devices()
                if any(d.type == backend for d in prefs.devices):
                    for d in prefs.devices:
                        d.use = (d.type == backend)
                    scene.cycles.device = "GPU"
                    break
            except Exception:
                continue
    except Exception:
        pass
    scene.render.resolution_x = res
    scene.render.resolution_y = res
    scene.render.image_settings.file_format = "PNG"
    try:
        scene.view_settings.view_transform = "AgX"
        scene.view_settings.look = "AgX - Medium High Contrast"
    except Exception:
        pass
    scene.view_settings.exposure = 0.22


def catmull_rom_2d(pts, samples_per_seg=3):
    out = []
    for i in range(len(pts) - 1):
        p0, p1, p2, p3 = pts[max(0, i - 1)], pts[i], pts[i + 1], pts[min(len(pts) - 1, i + 2)]
        for k in range(samples_per_seg):
            t = k / samples_per_seg
            t2, t3 = t * t, t * t * t
            r = 0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3)
            z = 0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3)
            out.append((max(0.0, r), z))
    out.append(pts[-1])
    return out


def catmull_rom_spine_3d(pts_radii, samples_per_seg=6):
    out = []
    for i in range(len(pts_radii) - 1):
        a0, a1, a2, a3 = pts_radii[max(0, i - 1)], pts_radii[i], pts_radii[i + 1], pts_radii[min(len(pts_radii) - 1, i + 2)]
        for k in range(samples_per_seg):
            t = k / samples_per_seg
            t2, t3 = t * t, t * t * t
            cr = lambda v0, v1, v2, v3: 0.5 * (2 * v1 + (-v0 + v2) * t + (2 * v0 - 5 * v1 + 4 * v2 - v3) * t2 + (-v0 + 3 * v1 - 3 * v2 + v3) * t3)
            p = (cr(a0[0][0], a1[0][0], a2[0][0], a3[0][0]), cr(a0[0][1], a1[0][1], a2[0][1], a3[0][1]), cr(a0[0][2], a1[0][2], a2[0][2], a3[0][2]))
            out.append((p, max(0.002, cr(a0[1], a1[1], a2[1], a3[1]))))
    out.append(pts_radii[-1])
    return out


def add_sphere_to_bm(bm, center, scale_xyz, rot_euler=(0, 0, 0), segs=28, rings=18, deform_fn=None):
    ret = bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=rings, radius=1.0)
    rot_m = Euler(rot_euler, "XYZ").to_matrix().to_4x4()
    trans_m = Matrix.Translation(Vector(center))
    for v in ret["verts"]:
        co = v.co.copy()
        if deform_fn is not None:
            co = deform_fn(co)
        co = Vector((co.x * scale_xyz[0], co.y * scale_xyz[1], co.z * scale_xyz[2]))
        v.co = trans_m @ (rot_m @ co)


def add_tube_to_bm(bm, pts_radii, segs=24, smooth_samples=6):
    if smooth_samples > 1 and len(pts_radii) >= 3:
        pts_radii = catmull_rom_spine_3d(pts_radii, smooth_samples)
    n = len(pts_radii)
    rings = []
    prev_n = None
    for i, (pt, rad) in enumerate(pts_radii):
        pt = Vector(pt)
        t = (Vector(pts_radii[1][0]) - pt).normalized() if i == 0 else (pt - Vector(pts_radii[i - 1][0])).normalized() if i == n - 1 else (Vector(pts_radii[i + 1][0]) - Vector(pts_radii[i - 1][0])).normalized()
        if prev_n is None:
            ref = Vector((0, 0, 1)) if abs(t.z) < 0.9 else Vector((1, 0, 0))
            norm = t.cross(ref).normalized()
        else:
            norm = prev_n - t * prev_n.dot(t)
            norm = norm.normalized() if norm.length > 1e-5 else t.cross(Vector((0, 0, 1))).normalized()
        bn = t.cross(norm).normalized()
        prev_n = norm
        rings.append([bm.verts.new(pt + (norm * math.cos(k / segs * math.tau) + bn * math.sin(k / segs * math.tau)) * rad) for k in range(segs)])

    cap_steps = (0.30, 0.62, 0.88)
    p0, r0 = Vector(pts_radii[0][0]), pts_radii[0][1]
    t0 = (Vector(pts_radii[1][0]) - p0).normalized()
    c0 = []
    for st in cap_steps:
        ang = st * math.pi * 0.5
        c0.append([bm.verts.new(p0 + (v.co - p0) * math.cos(ang) - t0 * (r0 * math.sin(ang))) for v in rings[0]])
    tip0 = bm.verts.new(p0 - t0 * r0)

    pe, re = Vector(pts_radii[-1][0]), pts_radii[-1][1]
    te = (pe - Vector(pts_radii[-2][0])).normalized()
    ce = []
    for st in cap_steps:
        ang = st * math.pi * 0.5
        ce.append([bm.verts.new(pe + (v.co - pe) * math.cos(ang) + te * (re * math.sin(ang))) for v in rings[-1]])
    tipe = bm.verts.new(pe + te * re)

    all_rings = [[tip0]] + list(reversed(c0)) + rings + ce + [[tipe]]
    for i in range(len(all_rings) - 1):
        r_a, r_b = all_rings[i], all_rings[i + 1]
        if len(r_a) == 1:
            for s in range(segs):
                bm.faces.new((r_a[0], r_b[(s + 1) % segs], r_b[s]))
        elif len(r_b) == 1:
            for s in range(segs):
                bm.faces.new((r_a[s], r_a[(s + 1) % segs], r_b[0]))
        else:
            for s in range(segs):
                sn = (s + 1) % segs
                bm.faces.new((r_a[s], r_a[sn], r_b[sn], r_b[s]))


def create_uv_sphere(name, radius=1.0, segs=28, rings=18, deform_fn=None):
    mesh = bpy.data.meshes.new(name)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=rings, radius=radius)
    if deform_fn is not None:
        for v in bm.verts:
            v.co = deform_fn(v.co)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    set_smooth(mesh)
    return obj


def create_tube(name, pts_radii, segs=18, smooth_samples=4):
    mesh = bpy.data.meshes.new(name)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    bm = bmesh.new()
    add_tube_to_bm(bm, pts_radii, segs=segs, smooth_samples=smooth_samples)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    set_smooth(mesh)
    return obj


def create_lathe(name, profile_rz, segs=72):
    mesh = bpy.data.meshes.new(name)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    bm = bmesh.new()
    rings = []
    for r, z in profile_rz:
        if r <= 1e-6:
            rings.append([bm.verts.new((0, 0, z))])
        else:
            rings.append([bm.verts.new((r * math.cos(s / segs * math.tau), r * math.sin(s / segs * math.tau), z)) for s in range(segs)])
    for i in range(len(rings) - 1):
        r0, r1 = rings[i], rings[i + 1]
        if len(r0) == 1 and len(r1) == 1:
            continue
        elif len(r0) == 1:
            for s in range(segs):
                bm.faces.new((r0[0], r1[(s + 1) % segs], r1[s]))
        elif len(r1) == 1:
            for s in range(segs):
                bm.faces.new((r0[s], r0[(s + 1) % segs], r1[0]))
        else:
            for s in range(segs):
                sn = (s + 1) % segs
                bm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    set_smooth(mesh)
    return obj


def create_torus(name, major_r, minor_r, maj_seg=44, min_seg=10, z_scale=0.35):
    mesh = bpy.data.meshes.new(name)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    bm = bmesh.new()
    rings = []
    for i in range(maj_seg):
        th = i / maj_seg * math.tau
        ring = []
        for j in range(min_seg):
            ph = j / min_seg * math.tau
            rr = major_r + minor_r * math.cos(ph)
            ring.append(bm.verts.new((rr * math.cos(th), rr * math.sin(th), minor_r * math.sin(ph) * z_scale)))
        rings.append(ring)
    for i in range(maj_seg):
        inext = (i + 1) % maj_seg
        for j in range(min_seg):
            jn = (j + 1) % min_seg
            bm.faces.new((rings[i][j], rings[inext][j], rings[inext][jn], rings[i][jn]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    set_smooth(mesh)
    return obj


def create_oak_texture():
    w, h = 512, 512
    img = bpy.data.images.new("OakWoodGrain", width=w, height=h, alpha=False)
    pixels = [0.0] * (w * h * 4)
    for y in range(h):
        v = y / h
        for x in range(w):
            u = x / w
            warp = math.sin(u * 4.5) * 0.16 + math.sin(u * 11.0 + v * 2.5) * 0.045
            rings = math.sin((v + warp) * 38.0) * 0.5 + 0.5
            fibers = math.sin(v * 180.0 + u * 5.0) * 0.5 + 0.5
            g = 0.68 * rings + 0.32 * fibers
            idx = (y * w + x) * 4
            pixels[idx] = 0.77 + g * 0.10
            pixels[idx + 1] = 0.60 + g * 0.10
            pixels[idx + 2] = 0.40 + g * 0.08
            pixels[idx + 3] = 1.0
    img.pixels.foreach_set(pixels)
    tex_path = os.path.join(PROJECT_DIR, "textures", "oak_grain.png")
    img.filepath_raw = tex_path
    img.file_format = "PNG"
    img.save()
    img.pack()
    return img


def dist_point_to_segment(p, a, b):
    ab = b - a
    ab_len2 = ab.length_squared
    if ab_len2 < 1e-8:
        return (p - a).length
    t = max(0.0, min(1.0, (p - a).dot(ab) / ab_len2))
    proj = a + ab * t
    return (p - proj).length


def build_rigged_v2_cat(root):
    """
    Build the V2 Seamless One-Piece Voxel-Remeshed Soft-Clay Kitten,
    bake a crisp Cycles Ambient Occlusion texture for blind-box crevice warmth,
    and rig it with a clean 6-bone Armature + smooth analytic skinning weights!
    """
    cat_root = bpy.data.objects.new("Moyu_Cat_Root", None)
    bpy.context.collection.objects.link(cat_root)
    cat_root.location = (0.31, 0.06, 0.985)
    cat_root.rotation_euler = (0.0, 0.0, -0.32)
    cat_root.parent = root

    # 1. Separate Seamless Organic Blockout Meshes (Head vs Body -> crisp vinyl-toy neck crease & 100% independent head rig!)
    h_pos = Vector((-0.145, -0.090, 0.225))
    h_rot = Euler((-0.24, -0.04, 0.22), "XYZ")
    h_mat = Matrix.Translation(h_pos) @ h_rot.to_matrix().to_4x4()
    head_to_cat = lambda pt: h_mat @ Vector(pt)

    def remesh_and_smooth_bmesh(bm_in, name_prefix, voxel_sz=0.0135, smooth_iters=14):
        bmesh.ops.recalc_face_normals(bm_in, faces=bm_in.faces)
        raw_mesh = bpy.data.meshes.new(f"{name_prefix}_Raw")
        bm_in.to_mesh(raw_mesh)
        bm_in.free()
        tmp_obj = bpy.data.objects.new(f"{name_prefix}_Tmp", raw_mesh)
        bpy.context.collection.objects.link(tmp_obj)
        rem = tmp_obj.modifiers.new("Fuse_VoxelRemesh", "REMESH")
        rem.mode = "VOXEL"
        rem.voxel_size = voxel_sz
        rem.use_smooth_shade = True
        sm = tmp_obj.modifiers.new("Silky_Clay_Smooth", "SMOOTH")
        sm.factor = 0.58
        sm.iterations = smooth_iters
        deps = bpy.context.evaluated_depsgraph_get()
        ev = tmp_obj.evaluated_get(deps)
        out_mesh = bpy.data.meshes.new_from_object(ev)
        bpy.data.objects.remove(tmp_obj, do_unlink=True)
        bpy.data.meshes.remove(raw_mesh)
        return out_mesh

    # 1A. Head Mesh: Plump Squishy Mochi Head + Cheeks + Subtle Muzzle + Rounded Ears
    bm_head = bmesh.new()

    def mochi_head_deform(co):
        cheek = 1.0 + 0.11 * math.exp(-((co.z + 0.30) / 0.48) ** 2)
        x = co.x * cheek
        y = co.y * (1.0 + 0.05 * math.exp(-((co.z + 0.22) / 0.45) ** 2))
        z = co.z * (0.90 if co.z < -0.55 else 1.0)
        return Vector((x, y, z))

    add_sphere_to_bm(bm_head, h_pos, (0.232, 0.208, 0.206), h_rot, segs=36, rings=24, deform_fn=mochi_head_deform)
    add_sphere_to_bm(bm_head, head_to_cat((-0.105, -0.065, -0.055)), (0.135, 0.125, 0.115), h_rot)
    add_sphere_to_bm(bm_head, head_to_cat((0.105, -0.065, -0.055)), (0.135, 0.125, 0.115), h_rot)
    add_sphere_to_bm(bm_head, head_to_cat((0.0, -0.158, -0.058)), (0.072, 0.062, 0.048), h_rot)

    for sgn in (-1.0, 1.0):
        def ear_shape(co):
            t = (co.z + 1.0) * 0.5
            taper = 1.0 - 0.56 * (t ** 1.35)
            return Vector((co.x * taper, co.y * (1.0 - 0.40 * t), t * 1.9 - 0.65))

        ear_mat = h_mat @ Matrix.Translation((sgn * 0.132, -0.008, 0.128)) @ Euler((-0.10, sgn * 0.44, -sgn * 0.14), "XYZ").to_matrix().to_4x4()
        ret = bmesh.ops.create_uvsphere(bm_head, u_segments=24, v_segments=16, radius=1.0)
        for v in ret["verts"]:
            c = ear_shape(v.co)
            v.co = ear_mat @ Vector((c.x * 0.096, c.y * 0.062, c.z * 0.082))

    head_mesh = remesh_and_smooth_bmesh(bm_head, "Moyu_Cat_Head", voxel_sz=0.0130, smooth_iters=14)

    # Direct Sculpt Indentation for Inner Ear Hollows & Subtle Eye Sockets (Head only!)
    h_inv = h_mat.inverted()
    for v in head_mesh.vertices:
        hl = h_inv @ v.co
        pushed = False
        for sgn in (-1.0, 1.0):
            d_ear = ((hl.x - sgn * 0.136) / 0.044) ** 2 + ((hl.y + 0.042) / 0.048) ** 2 + ((hl.z - 0.155) / 0.056) ** 2
            if d_ear < 2.5 and hl.y < 0.0:
                hl.y += math.exp(-d_ear * 1.4) * 0.022
                pushed = True
        for sgn in (-1.0, 1.0):
            d_eye = ((hl.x - sgn * 0.088) / 0.036) ** 2 + ((hl.y + 0.195) / 0.045) ** 2 + ((hl.z + 0.026) / 0.038) ** 2
            if d_eye < 2.2 and hl.y < -0.10:
                hl.y += math.exp(-d_eye * 1.6) * 0.014
                pushed = True
        if pushed:
            v.co = h_mat @ hl

    # 1B. Body Mesh: Tucked Rounded Neck Socket + Arched Loaf Torso + Both Paws + Haunch + Plush Tail
    bm_body = bmesh.new()
    add_tube_to_bm(
        bm_body,
        [
            (h_pos + Vector((0.022, 0.024, -0.075)), 0.118),
            ((-0.075, -0.04, 0.132), 0.156),
            ((0.04, 0.00, 0.165), 0.184),
            ((0.16, 0.025, 0.125), 0.184),
            ((0.24, 0.04, 0.015), 0.165),
            ((0.26, 0.045, -0.095), 0.128),
        ],
        segs=28,
        smooth_samples=6,
    )

    paw_shoulder = Vector((-0.18, -0.055, 0.075))
    paw_tip = Vector((-0.248, -0.112, -0.205))
    add_tube_to_bm(
        bm_body,
        [
            ((-0.145, -0.04, 0.110), 0.084),
            ((-0.20, -0.06, 0.045), 0.068),
            ((-0.228, -0.088, -0.050), 0.058),
            ((-0.245, -0.108, -0.150), 0.055),
            (paw_tip, 0.054),
        ],
        segs=22,
        smooth_samples=5,
    )

    add_tube_to_bm(
        bm_body,
        [
            ((0.03, -0.06, 0.095), 0.088),
            ((-0.005, -0.135, 0.055), 0.064),
            ((-0.045, -0.195, 0.015), 0.056),
            ((-0.078, -0.212, 0.002), 0.054),
        ],
        segs=22,
        smooth_samples=5,
    )

    add_sphere_to_bm(bm_body, (0.22, 0.02, -0.055), (0.125, 0.132, 0.142), (0.12, -0.22, 0.0))

    tail_base = Vector((0.285, 0.050, 0.025))
    tail_mid = Vector((0.425, 0.040, -0.110))
    tail_tip = Vector((0.405, 0.004, -0.305))
    add_tube_to_bm(
        bm_body,
        [
            ((0.25, 0.045, 0.04), 0.068),
            ((0.355, 0.055, -0.015), 0.058),
            (tail_mid, 0.060),
            ((0.435, 0.020, -0.220), 0.063),
            (tail_tip, 0.058),
        ],
        segs=22,
        smooth_samples=6,
    )

    body_mesh = remesh_and_smooth_bmesh(bm_body, "Moyu_Cat_Body", voxel_sz=0.0135, smooth_iters=14)

    # 2. Combine disjoint Head & Body shells into ONE GPU SkinnedMesh while preserving 100% strict topological separation!
    n_head_verts = len(head_mesh.vertices)
    all_verts = [v.co.copy() for v in head_mesh.vertices] + [v.co.copy() for v in body_mesh.vertices]
    all_faces = [list(p.vertices) for p in head_mesh.polygons] + [
        [vi + n_head_verts for vi in p.vertices] for p in body_mesh.polygons
    ]
    final_mesh = bpy.data.meshes.new("Moyu_Cat_Sculpted_Mesh")
    final_mesh.from_pydata(all_verts, [], all_faces)
    final_mesh.update()
    bpy.data.meshes.remove(head_mesh)
    bpy.data.meshes.remove(body_mesh)

    cat_obj = bpy.data.objects.new("Moyu_Cat_OnePiece", final_mesh)
    bpy.context.collection.objects.link(cat_obj)
    cat_obj.parent = cat_root

    set_smooth(cat_obj.data)
    print(f"V2.2 Decoupled Sculpt Cat: {len(cat_obj.data.vertices)} verts (head={n_head_verts}, body={len(cat_obj.data.vertices)-n_head_verts}), {len(cat_obj.data.polygons)} faces")

    # 4. Smart UV Unwrap + Bake Cycles Ambient Occlusion Map (1024px -> public/models/cat_ao.png!)
    bpy.ops.object.select_all(action="DESELECT")
    cat_obj.select_set(True)
    bpy.context.view_layer.objects.active = cat_obj
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.02)
    bpy.ops.object.mode_set(mode="OBJECT")

    ao_img = bpy.data.images.new("Cat_Baked_AO", width=1024, height=1024, alpha=False)
    ao_bake_mat = bpy.data.materials.new("Temp_AO_Bake")
    nt_b = ao_bake_mat.node_tree
    nt_b.nodes.clear()
    ao_node = nt_b.nodes.new("ShaderNodeAmbientOcclusion")
    ao_node.samples = 24
    ao_node.inputs["Distance"].default_value = 0.24
    em_b = nt_b.nodes.new("ShaderNodeEmission")
    nt_b.links.new(ao_node.outputs["AO"], em_b.inputs["Color"])
    out_b = nt_b.nodes.new("ShaderNodeOutputMaterial")
    nt_b.links.new(em_b.outputs["Emission"], out_b.inputs["Surface"])
    img_node = nt_b.nodes.new("ShaderNodeTexImage")
    img_node.image = ao_img
    nt_b.nodes.active = img_node
    cat_obj.data.materials.append(ao_bake_mat)

    bpy.context.scene.cycles.samples = 32
    bpy.context.scene.render.bake.margin = 16
    bpy.ops.object.bake(type="EMIT")

    ao_pub_path = os.path.join(EXPORT_DIR, "cat_ao.png")
    ao_img.filepath_raw = ao_pub_path
    ao_img.file_format = "PNG"
    ao_img.save()
    ao_img.pack()
    print("Baked Cycles AO map:", ao_pub_path)

    # Remove temp bake material and paint silky airbrushed apricot-cream vertex colors!
    cat_obj.data.materials.clear()
    bpy.data.materials.remove(ao_bake_mat)

    c_cream = hex_lin("#FFF5E6")
    c_warm = hex_lin("#F2DFC6")
    c_apricot = hex_lin("#F29A4E")
    c_apricot_deep = hex_lin("#DE7E35")
    c_blush = hex_lin("#F7948B")
    c_inner_ear = hex_lin("#F2A097")

    col_attr = cat_obj.data.color_attributes.new(name="Color", type="FLOAT_COLOR", domain="POINT")
    for idx, v in enumerate(cat_obj.data.vertices):
        co = v.co
        hl = h_inv @ co
        col = c_cream
        if idx < n_head_verts:
            d_l = ((hl.x + 0.145) / 0.130) ** 2 + ((hl.z - 0.145) / 0.130) ** 2 + ((hl.y + 0.01) / 0.16) ** 2
            d_r = ((hl.x - 0.130) / 0.155) ** 2 + ((hl.z - 0.135) / 0.140) ** 2 + ((hl.y + 0.03) / 0.17) ** 2
            ap_w = min(1.0, max(math.exp(-d_l * 1.25), math.exp(-d_r * 1.10)) * 1.15)
            col = lerp3(col, c_apricot, smoothstep(0.14, 0.72, ap_w) * 0.92)
            if hl.z > 0.18 and abs(hl.x) > 0.08:
                col = lerp3(col, c_apricot_deep, smoothstep(0.18, 0.25, hl.z) * 0.35)
            for sgn in (-1.0, 1.0):
                ear_d = ((hl.x - sgn * 0.140) / 0.046) ** 2 + ((hl.y + 0.045) / 0.036) ** 2 + ((hl.z - 0.152) / 0.058) ** 2
                col = lerp3(col, c_inner_ear, math.exp(-ear_d * 1.4) * 0.88)
            if hl.y < -0.06:
                bl = max(
                    math.exp(-(((hl.x + 0.132) / 0.066) ** 2 + ((hl.z + 0.062) / 0.046) ** 2 + ((hl.y + 0.19) / 0.085) ** 2)),
                    math.exp(-(((hl.x - 0.132) / 0.066) ** 2 + ((hl.z + 0.062) / 0.046) ** 2 + ((hl.y + 0.19) / 0.085) ** 2)),
                )
                col = lerp3(col, c_blush, min(1.0, bl) * 0.62)
        else:
            if co.x > 0.28 and co.z < -0.04:
                col = lerp3(col, c_apricot, smoothstep(-0.08, -0.25, co.z) * 0.94)
            col = lerp3(col, c_warm, smoothstep(0.02, -0.18, co.z) * 0.16)
        col_attr.data[idx].color = (col[0], col[1], col[2], 1.0)
    cat_obj.data.update()

    # Clean glTF-friendly Matte Soft-Clay Material (Vertex Color -> Base Color; aoMap applied in Three.js!)
    mat_cat = bpy.data.materials.new("Mat_Cat_Clay")
    bsdf_c = get_bsdf(mat_cat)
    vc = mat_cat.node_tree.nodes.new("ShaderNodeVertexColor")
    vc.layer_name = "Color"
    mat_cat.node_tree.links.new(vc.outputs["Color"], bsdf_c.inputs["Base Color"])
    bsdf_c.inputs["Roughness"].default_value = 0.74
    if "Sheen Weight" in bsdf_c.inputs:
        bsdf_c.inputs["Sheen Weight"].default_value = 0.35
    cat_obj.data.materials.append(mat_cat)

    # 5. Build Clean 6-Bone Armature Rig (`Moyu_Cat_Rig`) in cat_root local space!
    arm_data = bpy.data.armatures.new("Moyu_Cat_Rig_Data")
    arm_obj = bpy.data.objects.new("Moyu_Cat_Rig", arm_data)
    bpy.context.collection.objects.link(arm_obj)
    arm_obj.parent = cat_root

    bpy.ops.object.select_all(action="DESELECT")
    arm_obj.select_set(True)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")

    eb = arm_data.edit_bones
    b_root = eb.new("Bone_Root")
    b_root.head = (0.18, 0.03, 0.02)
    b_root.tail = (0.04, 0.00, 0.12)

    b_spine = eb.new("Bone_Spine")
    b_spine.head = (0.04, 0.00, 0.12)
    b_spine.tail = (-0.09, -0.055, 0.15)
    b_spine.parent = b_root

    b_head = eb.new("Bone_Head")
    b_head.head = h_pos + Vector((0.016, 0.018, -0.092))
    b_head.tail = h_pos + Vector((0.0, 0.0, 0.14))
    b_head.parent = b_spine

    b_paw_r = eb.new("Bone_Paw_R")
    b_paw_r.head = paw_shoulder
    b_paw_r.tail = paw_tip
    b_paw_r.parent = b_spine

    b_tail_1 = eb.new("Bone_Tail_1")
    b_tail_1.head = tail_base
    b_tail_1.tail = tail_mid
    b_tail_1.parent = b_root

    b_tail_2 = eb.new("Bone_Tail_2")
    b_tail_2.head = tail_mid
    b_tail_2.tail = tail_tip
    b_tail_2.parent = b_tail_1

    bpy.ops.object.mode_set(mode="OBJECT")

    # 6. Assign Smooth Normalized Analytic Vertex Weights (ZERO heat-map artifacts, silky skin deformation!)
    cat_obj.parent = arm_obj
    arm_mod = cat_obj.modifiers.new("Armature", "ARMATURE")
    arm_mod.object = arm_obj

    vg_names = ["Bone_Root", "Bone_Spine", "Bone_Head", "Bone_Paw_R", "Bone_Tail_1", "Bone_Tail_2"]
    vgs = {nm: cat_obj.vertex_groups.new(name=nm) for nm in vg_names}

    for idx, v in enumerate(cat_obj.data.vertices):
        # Strictly decoupled Head vs Body weights!
        # Head shell moves 100% with Bone_Head; Body shell has 0% Bone_Head so body NEVER twists when head shakes!
        if idx < n_head_verts:
            vgs["Bone_Head"].add([v.index], 1.0, "REPLACE")
            continue

        p = v.co

        # Region 2: Dipping Right Fishing Paw (smooth bend at shoulder z < 0.08, x < -0.12)
        d_paw = dist_point_to_segment(p, paw_shoulder + Vector((-0.02, -0.01, -0.02)), paw_tip)
        w_paw = smoothstep(0.115, 0.068, d_paw) * smoothstep(0.11, 0.02, p.z) * smoothstep(-0.08, -0.16, p.x)

        # Region 3: Tail (upper & lower segments for fluid S-curve swish!)
        d_t1 = dist_point_to_segment(p, tail_base, tail_mid)
        d_t2 = dist_point_to_segment(p, tail_mid, tail_tip)
        tail_mask = smoothstep(0.26, 0.34, p.x) * smoothstep(0.10, -0.01, p.z)
        w_t2 = smoothstep(0.13, 0.07, d_t2) * smoothstep(-0.08, -0.19, p.z) * tail_mask
        w_t1 = smoothstep(0.13, 0.07, d_t1) * tail_mask * (1.0 - w_t2 * 0.75)

        # Region 4: Spine (chest/upper back) vs Root (anchored rump/support paw)
        rem_w = max(0.0, 1.0 - min(1.0, w_paw + w_t1 + w_t2))
        spine_ratio = smoothstep(0.18, -0.08, p.x) * smoothstep(-0.06, 0.12, p.z)
        w_spine = rem_w * spine_ratio
        w_root = rem_w * (1.0 - spine_ratio)

        weights = {
            "Bone_Root": w_root,
            "Bone_Spine": w_spine,
            "Bone_Paw_R": w_paw,
            "Bone_Tail_1": w_t1,
            "Bone_Tail_2": w_t2,
        }
        total = sum(weights.values()) + 1e-8
        for nm, val in weights.items():
            nw = val / total
            if nw > 0.002:
                vgs[nm].add([v.index], nw, "REPLACE")

    # 7. Facial Features Rigidly Bone-Parented to `Bone_Head` (0.000mm drift during head tracking & nap!)
    face_anchor = bpy.data.objects.new("Cat_Face_Anchor", None)
    bpy.context.collection.objects.link(face_anchor)
    face_anchor.parent = arm_obj
    face_anchor.parent_type = "BONE"
    face_anchor.parent_bone = "Bone_Head"
    # Position face_anchor cleanly at h_mat in world/cat space using inverse bone tail offset
    bpy.context.view_layer.update()
    bone_world = arm_obj.matrix_world @ Matrix.Translation(arm_data.bones["Bone_Head"].tail_local)
    # Place face_anchor in exact head local frame!
    face_anchor.matrix_world = cat_root.matrix_world @ h_mat

    mat_eye = bpy.data.materials.new("Mat_Cat_Eye")
    be = get_bsdf(mat_eye)
    be.inputs["Base Color"].default_value = (*hex_lin("#2A1A14"), 1.0)
    be.inputs["Roughness"].default_value = 0.05
    if "Coat Weight" in be.inputs:
        be.inputs["Coat Weight"].default_value = 1.0

    mat_catchlight = bpy.data.materials.new("Mat_Eye_Catchlight")
    bc = get_bsdf(mat_catchlight)
    bc.inputs["Base Color"].default_value = (1.0, 1.0, 1.0, 1.0)
    if "Emission Color" in bc.inputs:
        bc.inputs["Emission Color"].default_value = (1.0, 1.0, 1.0, 1.0)
        bc.inputs["Emission Strength"].default_value = 0.9

    mat_lash = bpy.data.materials.new("Mat_Sleep_Lash")
    bl = get_bsdf(mat_lash)
    bl.inputs["Base Color"].default_value = (*hex_lin("#594034"), 1.0)
    bl.inputs["Roughness"].default_value = 0.52

    mat_nose = bpy.data.materials.new("Mat_Cat_Nose")
    bn = get_bsdf(mat_nose)
    bn.inputs["Base Color"].default_value = (*hex_lin("#F29188"), 1.0)
    bn.inputs["Roughness"].default_value = 0.44

    mat_mouth = bpy.data.materials.new("Mat_Cat_Mouth")
    bmth = get_bsdf(mat_mouth)
    bmth.inputs["Base Color"].default_value = (*hex_lin("#745243"), 1.0)
    bmth.inputs["Roughness"].default_value = 0.56

    # Awake Eyes nestled inside the sculpted dimples
    eyes_awake = bpy.data.objects.new("Eyes_Awake", None)
    bpy.context.collection.objects.link(eyes_awake)
    eyes_awake.parent = face_anchor
    for sgn, nm in ((-1.0, "L"), (1.0, "R")):
        eo = create_uv_sphere(f"Cat_Eye_Awake_{nm}", 1.0, 22, 14, lambda co: Vector((co.x * 0.029, co.y * 0.021, co.z * 0.031)))
        eo.location = (sgn * 0.088, -0.193, -0.026)
        eo.rotation_euler = (0.08, 0.0, -sgn * 0.34)
        eo.data.materials.append(mat_eye)
        eo.parent = eyes_awake

        glint = create_uv_sphere(f"Cat_Eye_Glint_{nm}", 0.0056, 10, 8)
        glint.location = (sgn * 0.088 - 0.008, -0.210, -0.015)
        glint.data.materials.append(mat_catchlight)
        glint.parent = eyes_awake

    # Peaceful Curved Sleepy Closed Eyes
    eyes_sleep = bpy.data.objects.new("Eyes_Sleep", None)
    bpy.context.collection.objects.link(eyes_sleep)
    eyes_sleep.parent = face_anchor
    for sgn, nm in ((-1.0, "L"), (1.0, "R")):
        cx = sgn * 0.088
        lash = create_tube(
            f"Cat_Eye_Sleep_{nm}",
            [
                ((cx - 0.028, -0.197, -0.021), 0.0062),
                ((cx - 0.012, -0.205, -0.033), 0.0070),
                ((cx + 0.002, -0.207, -0.036), 0.0072),
                ((cx + 0.016, -0.204, -0.032), 0.0068),
                ((cx + 0.029, -0.195, -0.020), 0.0060),
            ],
            segs=10,
            smooth_samples=3,
        )
        lash.data.materials.append(mat_lash)
        lash.parent = eyes_sleep

    # Tiny Cute Button Nose
    nose = create_uv_sphere("Cat_Nose", 1.0, 18, 12, lambda co: Vector((co.x * 0.019 * (1.0 + 0.25 * co.z), co.y * 0.013, co.z * 0.013)))
    nose.location = (0.0, -0.213, -0.048)
    nose.data.materials.append(mat_nose)
    nose.parent = face_anchor

    # Sweet Minimal ":3" Smile
    for sgn, nm in ((-1.0, "L"), (1.0, "R")):
        mth = create_tube(
            f"Cat_Mouth_{nm}",
            [
                ((0.0, -0.214, -0.058), 0.0036),
                ((sgn * 0.010, -0.213, -0.068), 0.0038),
                ((sgn * 0.021, -0.209, -0.063), 0.0034),
            ],
            segs=10,
            smooth_samples=3,
        )
        mth.data.materials.append(mat_mouth)
        mth.parent = face_anchor

    return cat_root, arm_obj, paw_tip


def build_vessel_decor_fish(root, paw_world_xy):
    # 1. Warm Pale-Oak Coaster
    coaster_ctrl = [(0.0, 0.0), (0.56, 0.0), (0.615, 0.009), (0.642, 0.032), (0.650, 0.072), (0.642, 0.114), (0.618, 0.138), (0.575, 0.146), (0.495, 0.145), (0.460, 0.130), (0.425, 0.112), (0.0, 0.110)]
    coaster = create_lathe("Oak_Coaster", catmull_rom_2d(coaster_ctrl, 3), segs=64)
    coaster.parent = root
    bm = bmesh.new()
    bm.from_mesh(coaster.data)
    uv = bm.loops.layers.uv.verify()
    for f in bm.faces:
        for lp in f.loops:
            co = lp.vert.co
            lp[uv].uv = (co.x * 0.72 + 0.5, co.y * 0.72 + co.z * 0.95 + 0.5)
    bm.to_mesh(coaster.data)
    bm.free()
    mat_oak = bpy.data.materials.new("Mat_Oak_Coaster")
    bo = get_bsdf(mat_oak)
    tn = mat_oak.node_tree.nodes.new("ShaderNodeTexImage")
    tn.image = create_oak_texture()
    mat_oak.node_tree.links.new(tn.outputs["Color"], bo.inputs["Base Color"])
    bo.inputs["Roughness"].default_value = 0.55
    coaster.data.materials.append(mat_oak)

    # 2. Frosted Glass Bowl
    outer = catmull_rom_2d([(0.0, 0.112), (0.35, 0.113), (0.445, 0.136), (0.540, 0.200), (0.618, 0.305), (0.660, 0.440), (0.656, 0.575), (0.610, 0.700), (0.542, 0.805), (0.492, 0.875)], 3)
    rim = catmull_rom_2d([(0.492, 0.875), (0.506, 0.905), (0.530, 0.928), (0.525, 0.952), (0.496, 0.962), (0.466, 0.946), (0.456, 0.910), (0.462, 0.865)], 3)
    inner = catmull_rom_2d([(0.462, 0.865), (0.510, 0.792), (0.576, 0.686), (0.618, 0.568), (0.620, 0.442), (0.580, 0.312), (0.504, 0.214), (0.412, 0.160), (0.315, 0.145), (0.0, 0.143)], 3)
    bowl = create_lathe("Frosted_Bowl", outer[:-1] + rim[:-1] + inner, segs=72)
    bowl.parent = root
    mat_glass = bpy.data.materials.new("Mat_Frosted_Glass")
    bg = get_bsdf(mat_glass)
    bg.inputs["Base Color"].default_value = (0.96, 0.992, 1.0, 1.0)
    bg.inputs["Roughness"].default_value = 0.045
    bg.inputs["IOR"].default_value = 1.44
    if "Transmission Weight" in bg.inputs:
        bg.inputs["Transmission Weight"].default_value = 0.97
    bowl.data.materials.append(mat_glass)

    # 3. Pastel Aqua Water
    w_side = catmull_rom_2d([(0.0, 0.150), (0.310, 0.152), (0.405, 0.167), (0.494, 0.218), (0.568, 0.314), (0.608, 0.442), (0.606, 0.566), (0.566, 0.684), (0.506, 0.782)], 2)
    water = create_lathe("Water_Volume", w_side + [(0.486, 0.772), (0.32, 0.770), (0.14, 0.770), (0.0, 0.770)], segs=64)
    water.parent = root
    mat_water = bpy.data.materials.new("Mat_Aqua_Water")
    bw = get_bsdf(mat_water)
    bw.inputs["Base Color"].default_value = (*hex_lin("#A4EEF5"), 1.0)
    bw.inputs["Roughness"].default_value = 0.02
    bw.inputs["IOR"].default_value = 1.10
    if "Transmission Weight" in bw.inputs:
        bw.inputs["Transmission Weight"].default_value = 0.95
    water.data.materials.append(mat_water)

    # 4. Water Ripples right beneath dipping paw
    mat_rip = bpy.data.materials.new("Mat_Water_Ripple")
    br = get_bsdf(mat_rip)
    br.inputs["Base Color"].default_value = (0.96, 0.998, 1.0, 1.0)
    br.inputs["Alpha"].default_value = 0.65
    for idx, (rmaj, rmin) in enumerate([(0.068, 0.006), (0.128, 0.0046), (0.192, 0.0034)], start=1):
        rip = create_torus(f"Water_Ripple_{idx}", rmaj, rmin)
        rip.location = (paw_world_xy[0], paw_world_xy[1], 0.774)
        rip.data.materials.append(mat_rip)
        rip.parent = root

    # 5. Pebbles, Sage Heart Leaves, Bubbles
    decor = bpy.data.objects.new("Tank_Decor", None)
    bpy.context.collection.objects.link(decor)
    decor.parent = root

    mat_peb = bpy.data.materials.new("Mat_Pebble_Cream")
    get_bsdf(mat_peb).inputs["Base Color"].default_value = (*hex_lin("#FAF2E4"), 1.0)
    get_bsdf(mat_peb).inputs["Roughness"].default_value = 0.65

    mat_peb_f = bpy.data.materials.new("Mat_Pebble_Frosted")
    get_bsdf(mat_peb_f).inputs["Base Color"].default_value = (*hex_lin("#A7DCE6"), 1.0)
    get_bsdf(mat_peb_f).inputs["Roughness"].default_value = 0.25

    for pname, loc, scl, rot, pmat in [
        ("Pebble_Center", (0.0, 0.04, 0.218), (0.195, 0.145, 0.078), (0.04, -0.05, 0.15), mat_peb),
        ("Pebble_FrontL", (-0.175, -0.07, 0.205), (0.135, 0.105, 0.064), (0.08, 0.12, -0.35), mat_peb),
        ("Pebble_FrontR", (0.170, -0.08, 0.202), (0.130, 0.102, 0.062), (0.05, -0.14, 0.42), mat_peb),
        ("Pebble_TinyMid", (-0.01, -0.175, 0.188), (0.068, 0.062, 0.048), (0.0, 0.0, 0.2), mat_peb),
        ("Pebble_BackL", (-0.19, 0.12, 0.208), (0.115, 0.092, 0.058), (-0.08, 0.10, 0.5), mat_peb_f),
        ("Pebble_BackR", (0.18, 0.11, 0.206), (0.110, 0.088, 0.055), (-0.06, -0.12, -0.4), mat_peb_f),
    ]:
        p = create_uv_sphere(pname, 1.0, 24, 16, lambda co, s=scl: Vector((co.x * s[0], co.y * s[1], co.z * s[2] * (0.72 if co.z < 0 else 1.0))))
        p.location = loc
        p.rotation_euler = rot
        p.data.materials.append(pmat)
        p.parent = decor

    mat_leaf = bpy.data.materials.new("Mat_Clay_Leaf")
    get_bsdf(mat_leaf).inputs["Base Color"].default_value = (*hex_lin("#7BB872"), 1.0)
    get_bsdf(mat_leaf).inputs["Roughness"].default_value = 0.52

    for pname, loc, tz, lx, scf in [("Plant_Left", (-0.255, 0.02, 0.195), 0.32, -0.22, 1.08), ("Plant_Right", (0.255, 0.03, 0.190), -0.38, 0.25, 0.96)]:
        pe = bpy.data.objects.new(pname, None)
        bpy.context.collection.objects.link(pe)
        pe.location, pe.rotation_euler, pe.scale = loc, (0, lx, tz), (scf, scf, scf)
        pe.parent = decor
        st = create_tube(pname + "_Stem", [((0, 0, 0), 0.015), ((0.012, -0.008, 0.06), 0.013), ((0.018, -0.010, 0.12), 0.012), ((0.014, -0.005, 0.165), 0.011)], segs=12, smooth_samples=3)
        st.data.materials.append(mat_leaf)
        st.parent = pe

        def leaf_df(co):
            u, v = co.x, co.z
            x = u * 0.118 * (0.78 + 0.30 * v)
            z = (v + 0.85) * 0.128
            if v > 0.55:
                z -= math.exp(-((u * 3.8) ** 2)) * 0.022 * ((v - 0.55) / 0.45)
            return Vector((x, co.y * 0.032 - (u * u) * 0.018, z))

        lf = create_uv_sphere(pname + "_Leaf", 1.0, 24, 16, leaf_df)
        lf.location, lf.rotation_euler = (0.014, -0.006, 0.132), (-0.16, 0, 0)
        lf.data.materials.append(mat_leaf)
        lf.parent = pe

    mat_bub = bpy.data.materials.new("Mat_Bubble")
    get_bsdf(mat_bub).inputs["Base Color"].default_value = (0.96, 0.995, 1.0, 1.0)
    get_bsdf(mat_bub).inputs["Roughness"].default_value = 0.02
    for bname, bloc, brad in [
        ("Bubble_1", (-0.15, -0.14, 0.52), 0.019),
        ("Bubble_2", (-0.18, -0.11, 0.61), 0.024),
        ("Bubble_3", (-0.13, -0.12, 0.69), 0.014),
        ("Bubble_4", (0.14, -0.10, 0.54), 0.016),
        ("Bubble_5", (0.19, -0.08, 0.64), 0.020),
        ("Bubble_6", (0.12, -0.09, 0.71), 0.012),
    ]:
        b = create_uv_sphere(bname, brad, 16, 10)
        b.location = bloc
        b.data.materials.append(mat_bub)
        b.parent = decor

    # 6. Seamless Voxel-Remeshed Chubby Glowing Koi Fish (with separate wagging tail & glossy eyes!)
    orbit = bpy.data.objects.new("Glow_Fish_Orbit", None)
    bpy.context.collection.objects.link(orbit)
    orbit.location = (0.0, 0.0, 0.455)
    orbit.parent = root

    fish_root = bpy.data.objects.new("Glow_Fish_Root", None)
    bpy.context.collection.objects.link(fish_root)
    fish_root.location = (0.02, -0.06, 0.0)
    fish_root.rotation_euler = (0.03, -0.04, 0.25)
    fish_root.parent = orbit

    # Seamless Voxel-Remeshed Fish Body + Dorsal + Side Fins fused cleanly!
    fm = bpy.data.meshes.new("Glow_Fish_Body_Raw")
    fbody = bpy.data.objects.new("Glow_Fish_Body", fm)
    bpy.context.collection.objects.link(fbody)
    fbm = bmesh.new()
    add_sphere_to_bm(fbm, (0, 0, 0), (0.135, 0.072, 0.088))
    add_sphere_to_bm(fbm, (0.015, 0, 0.078), (0.048, 0.015, 0.034))
    add_sphere_to_bm(fbm, (-0.005, -0.062, -0.028), (0.034, 0.013, 0.024), (-0.45, 0.25, -0.55))
    add_sphere_to_bm(fbm, (-0.005, 0.062, -0.028), (0.034, 0.013, 0.024), (0.45, 0.25, 0.55))
    fbm.to_mesh(fm)
    fbm.free()
    frem = fbody.modifiers.new("FRem", "REMESH")
    frem.mode = "VOXEL"
    frem.voxel_size = 0.0075
    frem.use_smooth_shade = True
    fsm = fbody.modifiers.new("FSm", "SMOOTH")
    fsm.factor = 0.55
    fsm.iterations = 10
    dg = bpy.context.evaluated_depsgraph_get()
    fm_eval = bpy.data.meshes.new_from_object(fbody.evaluated_get(dg))
    fm_eval.name = "Glow_Fish_Body_Mesh"
    fbody.modifiers.clear()
    old_fm = fbody.data
    fbody.data = fm_eval
    bpy.data.meshes.remove(old_fm)
    set_smooth(fbody.data)

    coral_top = hex_lin("#F24C2E")
    apricot_belly = hex_lin("#FFA552")
    fa = fbody.data.color_attributes.new(name="Color", type="FLOAT_COLOR", domain="POINT")
    for i, v in enumerate(fbody.data.vertices):
        c = lerp3(coral_top, apricot_belly, smoothstep(0.05, -0.06, v.co.z))
        fa.data[i].color = (*c, 1.0)
    fbody.data.update()

    mat_fish = bpy.data.materials.new("Mat_Glow_Fish")
    bf = get_bsdf(mat_fish)
    vc_f = mat_fish.node_tree.nodes.new("ShaderNodeVertexColor")
    vc_f.layer_name = "Color"
    mat_fish.node_tree.links.new(vc_f.outputs["Color"], bf.inputs["Base Color"])
    bf.inputs["Roughness"].default_value = 0.45
    if "Emission Color" in bf.inputs:
        bf.inputs["Emission Color"].default_value = (*hex_lin("#FF7D36"), 1.0)
        bf.inputs["Emission Strength"].default_value = 0.55
    fbody.data.materials.append(mat_fish)
    fbody.parent = fish_root

    # Wagging Tail Pivot + Seamless Remeshed Double-Lobe Tail
    tail_pivot = bpy.data.objects.new("Glow_Fish_Tail_Pivot", None)
    bpy.context.collection.objects.link(tail_pivot)
    tail_pivot.location = (0.115, 0.0, 0.0)
    tail_pivot.parent = fish_root

    tm = bpy.data.meshes.new("Fish_Tail_Raw")
    ftail = bpy.data.objects.new("Glow_Fish_Tail", tm)
    bpy.context.collection.objects.link(ftail)
    tbm = bmesh.new()
    add_sphere_to_bm(tbm, (0.042, 0, 0.026), (0.056, 0.017, 0.036), (0, -0.35, 0))
    add_sphere_to_bm(tbm, (0.042, 0, -0.026), (0.056, 0.017, 0.036), (0, 0.35, 0))
    tbm.to_mesh(tm)
    tbm.free()
    trem = ftail.modifiers.new("TRem", "REMESH")
    trem.mode = "VOXEL"
    trem.voxel_size = 0.0065
    trem.use_smooth_shade = True
    tsm = ftail.modifiers.new("TSm", "SMOOTH")
    tsm.factor = 0.55
    tsm.iterations = 8
    dg2 = bpy.context.evaluated_depsgraph_get()
    tm_eval = bpy.data.meshes.new_from_object(ftail.evaluated_get(dg2))
    tm_eval.name = "Glow_Fish_Tail_Mesh"
    ftail.modifiers.clear()
    old_tm = ftail.data
    ftail.data = tm_eval
    bpy.data.meshes.remove(old_tm)
    set_smooth(ftail.data)
    ta = ftail.data.color_attributes.new(name="Color", type="FLOAT_COLOR", domain="POINT")
    tc_col = lerp3(coral_top, apricot_belly, 0.32)
    for i in range(len(ftail.data.vertices)):
        ta.data[i].color = (*tc_col, 1.0)
    ftail.data.update()
    ftail.data.materials.append(mat_fish)
    ftail.parent = tail_pivot

    mat_feye = bpy.data.materials.new("Mat_Bead_Eye")
    get_bsdf(mat_feye).inputs["Base Color"].default_value = (*hex_lin("#201310"), 1.0)
    get_bsdf(mat_feye).inputs["Roughness"].default_value = 0.06
    for sgn, nm in ((-1.0, "L"), (1.0, "R")):
        fe = create_uv_sphere(f"Fish_Eye_{nm}", 0.0145, 16, 10)
        fe.location = (-0.082, sgn * 0.046, -0.004)
        fe.data.materials.append(mat_feye)
        fe.parent = fish_root


def export_glb(root, glb_path):
    for o in bpy.data.objects:
        o.select_set(False)

    def sel_tree(o):
        o.select_set(True)
        for ch in o.children:
            sel_tree(ch)

    sel_tree(root)
    bpy.context.view_layer.objects.active = root

    bpy.ops.export_scene.gltf(
        filepath=glb_path,
        export_format="GLB",
        use_selection=True,
        export_apply=False,
        export_skins=True,
        export_animations=False,
        export_materials="EXPORT",
        export_yup=True,
        export_texcoords=True,
        export_normals=True,
        export_attributes=True,
    )

    size_kb = os.path.getsize(glb_path) / 1024.0
    with open(glb_path, "rb") as f:
        f.read(12)
        chunk_len, _ = struct.unpack("<I4s", f.read(8))
        gltf = json.loads(f.read(chunk_len).decode("utf-8"))
    bones = [n["name"] for n in gltf.get("nodes", []) if n.get("name", "").startswith("Bone_")]
    skins = len(gltf.get("skins", []))
    print(f"V2 Rigged GLB exported: {glb_path} ({size_kb:.1f} KB), skins={skins}, bones={bones}")


def main():
    clear_scene()
    setup_cycles(samples=32, res=768)
    root = bpy.data.objects.new("Moyu_Diorama_Root", None)
    bpy.context.collection.objects.link(root)

    cat_root, arm_obj, paw_tip_local = build_rigged_v2_cat(root)
    bpy.context.view_layer.update()
    paw_tip_world = cat_root.matrix_world @ paw_tip_local
    print(f"V2 Dipping paw tip world pos: ({paw_tip_world.x:.3f}, {paw_tip_world.y:.3f}, {paw_tip_world.z:.3f})")

    build_vessel_decor_fish(root, (paw_tip_world.x, paw_tip_world.y))

    glb_path = os.path.join(EXPORT_DIR, "moyu_cat_bowl.glb")
    export_glb(root, glb_path)

    blend_path = os.path.join(PROJECT_DIR, "moyu_cat_v2_rigged.blend")
    bpy.ops.wm.save_as_mainfile(filepath=blend_path)
    print("Saved rigged V2 .blend:", blend_path)


if __name__ == "__main__":
    main()
