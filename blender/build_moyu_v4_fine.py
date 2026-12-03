import bpy
import bmesh
import math
import os
import json
import struct
from mathutils import Vector, Matrix, Euler

PROJECT_DIR = os.path.dirname(os.path.abspath(__file__))
EXPORT_DIR = os.path.abspath(os.path.join(PROJECT_DIR, "..", "public", "models"))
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
    return (
        srgb_lin(int(h[0:2], 16) / 255.0),
        srgb_lin(int(h[2:4], 16) / 255.0),
        srgb_lin(int(h[4:6], 16) / 255.0),
    )


def lerp3(a, b, t):
    t = max(0.0, min(1.0, t))
    return (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t)


def smoothstep(e0, e1, x):
    t = max(0.0, min(1.0, (x - e0) / (e1 - e0 + 1e-8)))
    return t * t * (3.0 - 2.0 * t)


def set_smooth(mesh):
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
    mesh.update()


def setup_cycles(samples=32, res=768):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = samples
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 6
    try:
        prefs = bpy.context.preferences.addons["cycles"].preferences
        for backend in ("OPTIX", "CUDA", "HIP", "ONEAPI"):
            try:
                prefs.compute_device_type = backend
                prefs.get_devices()
                if any(d.type == backend for d in prefs.devices):
                    for d in prefs.devices:
                        d.use = d.type == backend
                    scene.cycles.device = "GPU"
                    break
            except Exception:
                continue
    except Exception:
        pass
    scene.render.resolution_x = res
    scene.render.resolution_y = res
    scene.render.image_settings.file_format = "PNG"


def catmull_rom_2d(pts, samples_per_seg=3):
    out = []
    for i in range(len(pts) - 1):
        p0, p1, p2, p3 = pts[max(0, i - 1)], pts[i], pts[i + 1], pts[min(len(pts) - 1, i + 2)]
        for k in range(samples_per_seg):
            t = k / samples_per_seg
            t2, t3 = t * t, t * t * t
            r = 0.5 * (
                2 * p1[0]
                + (-p0[0] + p2[0]) * t
                + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2
                + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3
            )
            z = 0.5 * (
                2 * p1[1]
                + (-p0[1] + p2[1]) * t
                + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2
                + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3
            )
            out.append((max(0.0, r), z))
    out.append(pts[-1])
    return out


def catmull_rom_spine_3d(pts_radii, samples_per_seg=6):
    out = []
    for i in range(len(pts_radii) - 1):
        a0, a1, a2, a3 = (
            pts_radii[max(0, i - 1)],
            pts_radii[i],
            pts_radii[i + 1],
            pts_radii[min(len(pts_radii) - 1, i + 2)],
        )
        for k in range(samples_per_seg):
            t = k / samples_per_seg
            t2, t3 = t * t, t * t * t
            cr = lambda v0, v1, v2, v3: 0.5 * (
                2 * v1
                + (-v0 + v2) * t
                + (2 * v0 - 5 * v1 + 4 * v2 - v3) * t2
                + (-v0 + 3 * v1 - 3 * v2 + v3) * t3
            )
            p = (
                cr(a0[0][0], a1[0][0], a2[0][0], a3[0][0]),
                cr(a0[0][1], a1[0][1], a2[0][1], a3[0][1]),
                cr(a0[0][2], a1[0][2], a2[0][2], a3[0][2]),
            )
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


def add_tuft_to_bm(bm, mat_world, length, rad_x, rad_y, curve_up=0.22):
    """Creates a cute plump tapered stylized fur tuft (Party Animals cheek & crown tufts)."""
    ret = bmesh.ops.create_uvsphere(bm, u_segments=16, v_segments=12, radius=1.0)
    for v in ret["verts"]:
        t = (v.co.z + 1.0) * 0.5
        taper = max(0.06, (1.0 - t ** 1.32) * (0.86 + 0.34 * math.sin(t * math.pi)))
        x = v.co.x * rad_x * taper
        y = v.co.y * rad_y * taper + (t * t) * length * curve_up
        z = t * length
        v.co = mat_world @ Vector((x, y, z))


def add_tube_to_bm(bm, pts_radii, segs=24, smooth_samples=6):
    if smooth_samples > 1 and len(pts_radii) >= 3:
        pts_radii = catmull_rom_spine_3d(pts_radii, smooth_samples)
    n = len(pts_radii)
    rings = []
    prev_n = None
    for i, (pt, rad) in enumerate(pts_radii):
        pt = Vector(pt)
        t = (
            (Vector(pts_radii[1][0]) - pt).normalized()
            if i == 0
            else (pt - Vector(pts_radii[i - 1][0])).normalized()
            if i == n - 1
            else (Vector(pts_radii[i + 1][0]) - Vector(pts_radii[i - 1][0])).normalized()
        )
        if prev_n is None:
            ref = Vector((0, 0, 1)) if abs(t.z) < 0.9 else Vector((1, 0, 0))
            norm = t.cross(ref).normalized()
        else:
            norm = prev_n - t * prev_n.dot(t)
            norm = norm.normalized() if norm.length > 1e-5 else t.cross(Vector((0, 0, 1))).normalized()
        bn = t.cross(norm).normalized()
        prev_n = norm
        rings.append(
            [
                bm.verts.new(pt + (norm * math.cos(k / segs * math.tau) + bn * math.sin(k / segs * math.tau)) * rad)
                for k in range(segs)
            ]
        )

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
            rings.append(
                [bm.verts.new((r * math.cos(s / segs * math.tau), r * math.sin(s / segs * math.tau), z)) for s in range(segs)]
            )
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


def create_painterly_oak_texture():
    """Rich Tiny-Glade warm honey-caramel impasto wood grain texture."""
    w, h = 512, 512
    img = bpy.data.images.new("OakWoodGrain", width=w, height=h, alpha=False)
    pixels = [0.0] * (w * h * 4)
    for y in range(h):
        v = y / h
        for x in range(w):
            u = x / w
            warp = math.sin(u * 5.2 + v * 1.4) * 0.19 + math.sin(u * 13.0 - v * 3.1) * 0.055
            rings = math.sin((v + warp) * 32.0) * 0.5 + 0.5
            dab = math.sin(u * 26.0 + math.sin(v * 18.0) * 2.2) * 0.5 + 0.5
            fibers = math.sin(v * 120.0 + u * 8.0) * 0.5 + 0.5
            g = 0.55 * rings + 0.27 * dab + 0.18 * fibers
            idx = (y * w + x) * 4
            pixels[idx] = 0.72 + g * 0.22
            pixels[idx + 1] = 0.44 + g * 0.22
            pixels[idx + 2] = 0.18 + g * 0.14
            pixels[idx + 3] = 1.0
    img.pixels.foreach_set(pixels)
    tex_path = os.path.join(PROJECT_DIR, "textures", "oak_grain.png")
    img.filepath_raw = tex_path
    img.file_format = "PNG"
    img.save()
    img.pack()
    return img


def dist_and_t_to_segment(p, a, b):
    ab = b - a
    ab_len2 = ab.length_squared
    if ab_len2 < 1e-8:
        return (p - a).length, 0.0
    t = max(0.0, min(1.0, (p - a).dot(ab) / ab_len2))
    proj = a + ab * t
    return (p - proj).length, t


def dist_point_to_segment(p, a, b):
    d, _ = dist_and_t_to_segment(p, a, b)
    return d


def build_rigged_v4_fine_cat(root):
    """
    V4 Fine Expressive Fluffy Kitten:
    - Concept-faithful curled-UP fluffy question-mark tail with big creamy puff tip (3 fluid bones!).
    - Taller perky rounded kitten ears with soft pink hollows & independent L/R ear bones!
    - Plump 3-toe mangosteen paws + crisp raised glossy pink jelly paw pads (1 heart + 3 toe beans)
      bound to dedicated Bone_Paw_R_Wrist for upward cat-hook ('勾手') scooping!
    - Articulated left resting paw (Bone_Paw_L) on the glass rim.
    - 11-Bone Armature with 100% strict Head vs Body topological separation!
    """
    cat_root = bpy.data.objects.new("Moyu_Cat_Root", None)
    bpy.context.collection.objects.link(cat_root)
    cat_root.location = (0.31, 0.06, 0.985)
    cat_root.rotation_euler = (0.0, 0.0, -0.32)
    cat_root.parent = root

    h_pos = Vector((-0.156, -0.104, 0.236))
    h_rot = Euler((-0.24, -0.04, 0.22), "XYZ")
    h_mat = Matrix.Translation(h_pos) @ h_rot.to_matrix().to_4x4()
    head_to_cat = lambda pt: h_mat @ Vector(pt)

    def remesh_and_smooth_bmesh(bm_in, name_prefix, voxel_sz=0.0112, smooth_iters=8):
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
        sm = tmp_obj.modifiers.new("Silky_Plush_Smooth", "SMOOTH")
        sm.factor = 0.50
        sm.iterations = smooth_iters
        deps = bpy.context.evaluated_depsgraph_get()
        ev = tmp_obj.evaluated_get(deps)
        out_mesh = bpy.data.meshes.new_from_object(ev)
        bpy.data.objects.remove(tmp_obj, do_unlink=True)
        bpy.data.meshes.remove(raw_mesh)
        return out_mesh

    # 1A. Fluffy Plush Head Mesh + Taller Perky Ears + Fuller Cheek Tufts + Crown Ahoge
    bm_head = bmesh.new()

    def mochi_head_deform(co):
        cheek = 1.0 + 0.14 * math.exp(-((co.z + 0.30) / 0.48) ** 2)
        x = co.x * cheek
        y = co.y * (1.0 + 0.06 * math.exp(-((co.z + 0.22) / 0.45) ** 2))
        z = co.z * (0.90 if co.z < -0.55 else 1.0)
        return Vector((x, y, z))

    add_sphere_to_bm(bm_head, h_pos, (0.236, 0.212, 0.208), h_rot, segs=36, rings=24, deform_fn=mochi_head_deform)
    add_sphere_to_bm(bm_head, head_to_cat((-0.110, -0.068, -0.056)), (0.140, 0.128, 0.118), h_rot)
    add_sphere_to_bm(bm_head, head_to_cat((0.110, -0.068, -0.056)), (0.140, 0.128, 0.118), h_rot)
    add_sphere_to_bm(bm_head, head_to_cat((0.0, -0.162, -0.058)), (0.076, 0.065, 0.052), h_rot)

    # Taller, perkier concept-faithful rounded kitten ears (clearly readable & articulated!)
    ear_bones_hl = {}
    for sgn, ename in ((-1.0, "L"), (1.0, "R")):
        def ear_shape(co):
            t = (co.z + 1.0) * 0.5
            taper = 1.0 - 0.58 * (t ** 1.28)
            return Vector((co.x * taper, co.y * (1.0 - 0.42 * t), t * 2.05 - 0.60))

        ear_base_hl = Vector((sgn * 0.136, -0.008, 0.130))
        ear_rot = Euler((-0.08, sgn * 0.46, -sgn * 0.15), "XYZ").to_matrix().to_4x4()
        ear_mat = h_mat @ Matrix.Translation(ear_base_hl) @ ear_rot
        ret = bmesh.ops.create_uvsphere(bm_head, u_segments=26, v_segments=18, radius=1.0)
        for v in ret["verts"]:
            c = ear_shape(v.co)
            v.co = ear_mat @ Vector((c.x * 0.104, c.y * 0.065, c.z * 0.106))

        ear_tip_hl = ear_base_hl + (ear_rot.to_3x3() @ Vector((0.0, 0.0, 0.155)))
        ear_bones_hl[ename] = (ear_base_hl, ear_tip_hl)

        # Plumper Double Cheek Fur Tufts (crisp Party Animals / concept-art fluffy clouds!)
        tuft1_mat = (
            h_mat
            @ Matrix.Translation((sgn * 0.208, -0.056, -0.028))
            @ Euler((0.06, sgn * 1.24, -sgn * 0.18), "XYZ").to_matrix().to_4x4()
        )
        add_tuft_to_bm(bm_head, tuft1_mat, length=0.088, rad_x=0.034, rad_y=0.030, curve_up=-0.14)

        tuft2_mat = (
            h_mat
            @ Matrix.Translation((sgn * 0.194, -0.062, -0.086))
            @ Euler((0.10, sgn * 1.46, -sgn * 0.22), "XYZ").to_matrix().to_4x4()
        )
        add_tuft_to_bm(bm_head, tuft2_mat, length=0.074, rad_x=0.029, rad_y=0.027, curve_up=-0.08)

    # Playful Double Crown / Forehead Ahoge Fur Tufts
    ahoge1_mat = (
        h_mat
        @ Matrix.Translation((-0.024, -0.044, 0.192))
        @ Euler((-0.24, -0.34, 0.14), "XYZ").to_matrix().to_4x4()
    )
    add_tuft_to_bm(bm_head, ahoge1_mat, length=0.090, rad_x=0.027, rad_y=0.024, curve_up=0.28)

    ahoge2_mat = (
        h_mat
        @ Matrix.Translation((0.018, -0.038, 0.194))
        @ Euler((-0.18, 0.24, -0.10), "XYZ").to_matrix().to_4x4()
    )
    add_tuft_to_bm(bm_head, ahoge2_mat, length=0.070, rad_x=0.023, rad_y=0.021, curve_up=0.22)

    head_mesh = remesh_and_smooth_bmesh(bm_head, "Moyu_Cat_Head", voxel_sz=0.0108, smooth_iters=7)

    # Direct Sculpt Indentation for Deeper Cute Inner Ear Hollows & Subtle Eye Sockets
    h_inv = h_mat.inverted()
    for v in head_mesh.vertices:
        hl = h_inv @ v.co
        pushed = False
        for sgn in (-1.0, 1.0):
            d_ear = ((hl.x - sgn * 0.156) / 0.048) ** 2 + ((hl.y + 0.044) / 0.050) ** 2 + ((hl.z - 0.182) / 0.072) ** 2
            if d_ear < 2.6 and hl.y < 0.01:
                hl.y += math.exp(-d_ear * 1.35) * 0.027
                pushed = True
        for sgn in (-1.0, 1.0):
            d_eye = ((hl.x - sgn * 0.090) / 0.038) ** 2 + ((hl.y + 0.199) / 0.045) ** 2 + ((hl.z + 0.025) / 0.040) ** 2
            if d_eye < 2.2 and hl.y < -0.10:
                hl.y += math.exp(-d_eye * 1.6) * 0.015
                pushed = True
        if pushed:
            v.co = h_mat @ hl

    # 1B. Body Mesh: Plump Cozy Loaf Torso (with clean neck recess so cheeks NEVER clip shoulders!) + 4 Paws
    bm_body = bmesh.new()
    add_tube_to_bm(
        bm_body,
        [
            (h_pos + Vector((0.038, 0.044, -0.072)), 0.096),
            ((-0.056, -0.018, 0.122), 0.146),
            ((0.048, 0.005, 0.164), 0.186),
            ((0.164, 0.025, 0.126), 0.186),
            ((0.240, 0.040, 0.020), 0.166),
            ((0.260, 0.045, -0.088), 0.130),
        ],
        segs=28,
        smooth_samples=6,
    )

    # Right Fishing Paw (Upper Arm -> Articulated Wrist -> Plump 3-Toed Mangosteen Paw!)
    paw_shoulder = Vector((-0.178, -0.055, 0.078))
    paw_wrist = Vector((-0.232, -0.098, -0.122))
    paw_palm = Vector((-0.244, -0.116, -0.182))
    paw_tip = Vector((-0.246, -0.126, -0.214))

    add_tube_to_bm(
        bm_body,
        [
            ((-0.145, -0.040, 0.112), 0.088),
            ((-0.198, -0.062, 0.044), 0.072),
            ((-0.224, -0.088, -0.048), 0.061),
            (paw_wrist, 0.055),
            (paw_palm, 0.060),
        ],
        segs=22,
        smooth_samples=5,
    )
    # 3 Plump Rounded Kitten Toes on Right Fishing Paw!
    add_sphere_to_bm(bm_body, paw_palm + Vector((0.031, -0.028, -0.022)), (0.026, 0.028, 0.027), (0.18, 0.0, 0.16), segs=18, rings=12)
    add_sphere_to_bm(bm_body, paw_palm + Vector((0.000, -0.036, -0.028)), (0.028, 0.031, 0.029), (0.22, 0.0, 0.0), segs=18, rings=12)
    add_sphere_to_bm(bm_body, paw_palm + Vector((-0.031, -0.028, -0.022)), (0.026, 0.028, 0.027), (0.18, 0.0, -0.16), segs=18, rings=12)

    # Left Resting Paw on Glass Bowl Rim (with 3 plump resting toes just like concept art!)
    paw_l_shoulder = Vector((0.030, -0.060, 0.095))
    paw_l_tip = Vector((-0.075, -0.210, 0.006))
    add_tube_to_bm(
        bm_body,
        [
            (paw_l_shoulder, 0.088),
            ((-0.005, -0.132, 0.054), 0.068),
            ((-0.045, -0.188, 0.018), 0.059),
            (paw_l_tip, 0.056),
        ],
        segs=22,
        smooth_samples=5,
    )
    add_sphere_to_bm(bm_body, paw_l_tip + Vector((0.028, -0.024, -0.005)), (0.024, 0.028, 0.024), (0.0, 0.0, 0.18), segs=16, rings=12)
    add_sphere_to_bm(bm_body, paw_l_tip + Vector((0.000, -0.032, -0.006)), (0.026, 0.030, 0.025), (0.0, 0.0, 0.0), segs=16, rings=12)
    add_sphere_to_bm(bm_body, paw_l_tip + Vector((-0.028, -0.024, -0.005)), (0.024, 0.028, 0.024), (0.0, 0.0, -0.18), segs=16, rings=12)

    # Cozy Hind Haunch + 2 Cute Tucked Creamy Hind Paws perched right on the glass bowl rim!
    add_sphere_to_bm(bm_body, (0.22, 0.02, -0.046), (0.126, 0.130, 0.134), (0.12, -0.22, 0.0))

    # Front-visible Hind Paw perched cleanly on the front-right rolled lip of the glass bowl!
    hind_r_pos = Vector((0.195, -0.138, -0.036))
    add_sphere_to_bm(bm_body, hind_r_pos, (0.062, 0.070, 0.042), (0.12, 0.0, 0.30), segs=20, rings=14)
    # 3 plump little cream toes resting forward over the glass rim
    add_sphere_to_bm(bm_body, hind_r_pos + Vector((-0.030, -0.046, -0.008)), (0.022, 0.026, 0.020), (0.0, 0.0, 0.36), segs=14, rings=10)
    add_sphere_to_bm(bm_body, hind_r_pos + Vector((-0.004, -0.056, -0.010)), (0.024, 0.028, 0.021), (0.0, 0.0, 0.24), segs=14, rings=10)
    add_sphere_to_bm(bm_body, hind_r_pos + Vector((0.023, -0.048, -0.008)), (0.022, 0.026, 0.020), (0.0, 0.0, 0.10), segs=14, rings=10)

    # Second Hind Paw tucked cozily right beside the outer-right haunch curve!
    hind_l_pos = Vector((0.268, -0.042, -0.095))
    add_sphere_to_bm(bm_body, hind_l_pos, (0.058, 0.064, 0.042), (0.12, -0.14, -0.14), segs=18, rings=12)
    add_sphere_to_bm(bm_body, hind_l_pos + Vector((-0.022, -0.042, -0.008)), (0.020, 0.024, 0.019), (0.0, 0.0, 0.08), segs=12, rings=8)
    add_sphere_to_bm(bm_body, hind_l_pos + Vector((0.005, -0.048, -0.009)), (0.021, 0.025, 0.019), (0.0, 0.0, -0.08), segs=12, rings=8)
    add_sphere_to_bm(bm_body, hind_l_pos + Vector((0.028, -0.038, -0.007)), (0.019, 0.023, 0.018), (0.0, 0.0, -0.24), segs=12, rings=8)

    body_mesh = remesh_and_smooth_bmesh(bm_body, "Moyu_Cat_Body", voxel_sz=0.0114, smooth_iters=8)

    # 1C. Separate Topological Shell for Draped Hanging Fluffy Tail (0% webbing or breathing sticking with body/haunch!)
    bm_tail = bmesh.new()
    tail_base = Vector((0.268, 0.064, 0.016))
    tail_j1 = Vector((0.402, 0.056, -0.082))
    tail_j2 = Vector((0.440, 0.030, -0.222))
    tail_tip = Vector((0.394, 0.000, -0.342))
    add_tube_to_bm(
        bm_tail,
        [
            ((0.222, 0.056, 0.036), 0.066),
            (tail_base, 0.068),
            ((0.348, 0.062, -0.022), 0.070),
            (tail_j1, 0.074),
            ((0.436, 0.045, -0.152), 0.079),
            (tail_j2, 0.084),
            ((0.426, 0.015, -0.292), 0.086),
            (tail_tip, 0.082),
        ],
        segs=24,
        smooth_samples=6,
    )
    tail_mesh = remesh_and_smooth_bmesh(bm_tail, "Moyu_Cat_Tail", voxel_sz=0.0112, smooth_iters=8)

    # 2. Combine disjoint Head, Body & Tail shells into ONE GPU SkinnedMesh (100% strict topological separation!)
    n_head_verts = len(head_mesh.vertices)
    n_body_verts = len(body_mesh.vertices)
    body_end = n_head_verts + n_body_verts
    all_verts = (
        [v.co.copy() for v in head_mesh.vertices]
        + [v.co.copy() for v in body_mesh.vertices]
        + [v.co.copy() for v in tail_mesh.vertices]
    )
    all_faces = (
        [list(p.vertices) for p in head_mesh.polygons]
        + [[vi + n_head_verts for vi in p.vertices] for p in body_mesh.polygons]
        + [[vi + body_end for vi in p.vertices] for p in tail_mesh.polygons]
    )
    final_mesh = bpy.data.meshes.new("Moyu_Cat_Sculpted_Mesh")
    final_mesh.from_pydata(all_verts, [], all_faces)
    final_mesh.update()
    bpy.data.meshes.remove(head_mesh)
    bpy.data.meshes.remove(body_mesh)
    bpy.data.meshes.remove(tail_mesh)

    cat_obj = bpy.data.objects.new("Moyu_Cat_OnePiece", final_mesh)
    bpy.context.collection.objects.link(cat_obj)
    cat_obj.parent = cat_root

    set_smooth(cat_obj.data)
    print(
        f"V4 Fine Fluffy Cat: {len(cat_obj.data.vertices)} verts "
        f"(head={n_head_verts}, body={n_body_verts}, tail={len(cat_obj.data.vertices)-body_end}), {len(cat_obj.data.polygons)} faces"
    )

    # 3. Smart UV Unwrap + Bake Cycles Ambient Occlusion Map (1024px -> public/models/cat_ao.png)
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

    bpy.context.scene.cycles.samples = 24
    bpy.context.scene.render.bake.margin = 16
    bpy.ops.object.bake(type="EMIT")

    ao_pub_path = os.path.join(EXPORT_DIR, "cat_ao.png")
    ao_img.filepath_raw = ao_pub_path
    ao_img.file_format = "PNG"
    ao_img.save()
    ao_img.pack()
    print("Baked V4 Cycles AO map:", ao_pub_path)

    cat_obj.data.materials.clear()
    bpy.data.materials.remove(ao_bake_mat)

    # 4. Rich Painterly Tabby Vertex Colors (strictly on SRC_CREAM / SRC_APRICOT / SRC_BLUSH axes for 6-skin support!)
    c_cream = hex_lin("#FFF5E6")
    c_apricot = hex_lin("#F29A4E")
    c_blush = hex_lin("#F7948B")

    col_attr = cat_obj.data.color_attributes.new(name="Color", type="FLOAT_COLOR", domain="POINT")
    for idx, v in enumerate(cat_obj.data.vertices):
        co = v.co
        hl = h_inv @ co
        brush_n = (
            math.sin(co.x * 26.0 + co.z * 19.0) * 0.042
            + math.cos(co.y * 31.0 - co.x * 17.0) * 0.032
        )
        col = c_cream

        if idx < n_head_verts:
            crown_w = smoothstep(-0.02 + brush_n, 0.11 + brush_n, hl.z + abs(hl.x) * 0.18 - hl.y * 0.15)
            # Outer ears apricot while leaving a soft creamy inner-ear rim like concept art!
            ear_l = math.exp(-(((hl.x + 0.155) / 0.135) ** 2 + ((hl.z - 0.175) / 0.155) ** 2 + ((hl.y + 0.005) / 0.17) ** 2))
            ear_r = math.exp(-(((hl.x - 0.155) / 0.135) ** 2 + ((hl.z - 0.175) / 0.155) ** 2 + ((hl.y + 0.005) / 0.17) ** 2))
            # Soft creamy front inner-ear edge trim
            ear_rim_cream = 0.0
            for sgn in (-1.0, 1.0):
                d_rim = ((hl.x - sgn * 0.156) / 0.068) ** 2 + ((hl.y + 0.035) / 0.038) ** 2 + ((hl.z - 0.182) / 0.095) ** 2
                ear_rim_cream = max(ear_rim_cream, math.exp(-d_rim * 1.15) * smoothstep(-0.005, -0.038, hl.y))

            # Cute 3 tabby forehead stripes above eyes
            forehead_mask = smoothstep(0.025, 0.135, hl.z) * smoothstep(0.05, -0.14, hl.y) * smoothstep(0.11, 0.03, abs(hl.x))
            stripe_val = 0.5 + 0.5 * math.cos(hl.x * 86.0)
            tabby_forehead = forehead_mask * smoothstep(0.45, 0.88, stripe_val) * 0.52

            cheek_tuft_tint = smoothstep(0.18, 0.24, abs(hl.x)) * smoothstep(-0.06, 0.015, hl.z) * 0.58

            patch_w = min(1.0, max(crown_w * 0.62, max(ear_l, ear_r) * 1.05 * (1.0 - ear_rim_cream * 0.65), cheek_tuft_tint) + tabby_forehead)
            muzzle_keep = math.exp(-(((hl.x) / 0.118) ** 2 + ((hl.y + 0.175) / 0.098) ** 2 + ((hl.z + 0.075) / 0.078) ** 2))
            patch_w = max(0.0, patch_w * (1.0 - muzzle_keep * 0.92))
            col = lerp3(col, c_apricot, smoothstep(0.10, 0.85, patch_w) * 0.94)

            # Soft rosy inner ear hollows & cheek blush (SRC_BLUSH axis!)
            for sgn in (-1.0, 1.0):
                ear_d = ((hl.x - sgn * 0.158) / 0.048) ** 2 + ((hl.y + 0.042) / 0.036) ** 2 + ((hl.z - 0.182) / 0.068) ** 2
                col = lerp3(col, c_blush, math.exp(-ear_d * 1.35) * 0.82)
            if hl.y < -0.06:
                bl = max(
                    math.exp(-(((hl.x + 0.132) / 0.068) ** 2 + ((hl.z + 0.062) / 0.048) ** 2 + ((hl.y + 0.19) / 0.088) ** 2)),
                    math.exp(-(((hl.x - 0.132) / 0.068) ** 2 + ((hl.z + 0.062) / 0.048) ** 2 + ((hl.y + 0.19) / 0.088) ** 2)),
                )
                col = lerp3(col, c_blush, min(1.0, bl) * 0.62)
        elif idx < body_end:
            # Cozy ginger-cream dorsal saddle + 3 tabby back stripes (keeping ALL 4 cute paws clean creamy white!)
            back_mask = smoothstep(-0.02 + brush_n, 0.14 + brush_n, co.z) * smoothstep(-0.18, 0.24, co.x)
            back_stripes = (0.5 + 0.5 * math.sin((co.x + brush_n * 0.5) * 34.0)) * smoothstep(0.05, 0.15, co.z) * smoothstep(-0.08, 0.22, co.x)
            body_patch = min(1.0, back_mask * 0.52 + back_stripes * 0.45)

            # Gentle apricot stripes on upper fishing arm, keeping all 4 paw mittens/toes creamy soft!
            paw_r_mask = smoothstep(-0.14, -0.22, co.x) * smoothstep(-0.13, 0.04, co.z)
            paw_r_ring = paw_r_mask * (0.5 + 0.5 * math.sin(co.z * 38.0)) * 0.54

            # Keep both cute hind paws creamy white so their 3-toe silhouette pops cleanly against the ginger haunch!
            hind_keep = max(
                math.exp(-(((co.x - hind_r_pos.x) / 0.095) ** 2 + ((co.y - hind_r_pos.y + 0.02) / 0.105) ** 2 + ((co.z - hind_r_pos.z) / 0.068) ** 2)),
                math.exp(-(((co.x - hind_l_pos.x) / 0.088) ** 2 + ((co.y - hind_l_pos.y + 0.02) / 0.095) ** 2 + ((co.z - hind_l_pos.z) / 0.062) ** 2)),
            )
            final_body_w = max(0.0, min(1.0, max(body_patch, paw_r_ring)) * (1.0 - hind_keep * 0.96))
            col = lerp3(col, c_apricot, final_body_w * 0.92)
        else:
            # Decoupled Draped Hanging Fluffy Tail: warm tangerine tabby rings + BIG creamy white puff tip!
            d_t1, tt1 = dist_and_t_to_segment(co, tail_base, tail_j1)
            d_t2, tt2 = dist_and_t_to_segment(co, tail_j1, tail_j2)
            d_t3, tt3 = dist_and_t_to_segment(co, tail_j2, tail_tip)
            if d_t3 <= d_t2 and d_t3 <= d_t1:
                u_tail = (2.0 + tt3) / 3.0
            elif d_t2 <= d_t1:
                u_tail = (1.0 + tt2) / 3.0
            else:
                u_tail = tt1 / 3.0
            tail_ring = 0.5 + 0.5 * math.sin(u_tail * 20.0 + brush_n * 3.0)
            tip_white = smoothstep(0.68, 0.86, u_tail)
            tail_patch = (0.36 + tail_ring * 0.64) * (1.0 - tip_white * 0.96)
            col = lerp3(col, c_apricot, tail_patch * 0.92)

        col_attr.data[idx].color = (col[0], col[1], col[2], 1.0)
    cat_obj.data.update()

    mat_cat = bpy.data.materials.new("Mat_Cat_Clay")
    bsdf_c = get_bsdf(mat_cat)
    vc = mat_cat.node_tree.nodes.new("ShaderNodeVertexColor")
    vc.layer_name = "Color"
    mat_cat.node_tree.links.new(vc.outputs["Color"], bsdf_c.inputs["Base Color"])
    bsdf_c.inputs["Roughness"].default_value = 0.78
    cat_obj.data.materials.append(mat_cat)

    # 5. Upgraded 11-Bone Expressive Armature (`Moyu_Cat_Rig`)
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
    b_head.head = h_pos + Vector((0.028, 0.032, -0.074))
    b_head.tail = h_pos + Vector((0.0, 0.0, 0.14))
    b_head.parent = b_spine

    # Independent L/R Kitten Ear Bones!
    for ename in ("L", "R"):
        eb_base_hl, eb_tip_hl = ear_bones_hl[ename]
        b_ear = eb.new(f"Bone_Ear_{ename}")
        b_ear.head = head_to_cat(eb_base_hl)
        b_ear.tail = head_to_cat(eb_tip_hl)
        b_ear.parent = b_head

    # Articulated Right Fishing Arm + Hook-Scoop Wrist!
    b_paw_r = eb.new("Bone_Paw_R")
    b_paw_r.head = paw_shoulder
    b_paw_r.tail = paw_wrist
    b_paw_r.parent = b_spine

    b_paw_r_wrist = eb.new("Bone_Paw_R_Wrist")
    b_paw_r_wrist.head = paw_wrist
    b_paw_r_wrist.tail = paw_tip
    b_paw_r_wrist.parent = b_paw_r

    # Subtle Articulated Left Resting Paw on Bowl Rim!
    b_paw_l = eb.new("Bone_Paw_L")
    b_paw_l.head = paw_l_shoulder
    b_paw_l.tail = paw_l_tip
    b_paw_l.parent = b_spine

    # 3-Segment Fluid S-Wave Curled-Up Tail!
    b_tail_1 = eb.new("Bone_Tail_1")
    b_tail_1.head = tail_base
    b_tail_1.tail = tail_j1
    b_tail_1.parent = b_root

    b_tail_2 = eb.new("Bone_Tail_2")
    b_tail_2.head = tail_j1
    b_tail_2.tail = tail_j2
    b_tail_2.parent = b_tail_1

    b_tail_3 = eb.new("Bone_Tail_3")
    b_tail_3.head = tail_j2
    b_tail_3.tail = tail_tip
    b_tail_3.parent = b_tail_2

    bpy.ops.object.mode_set(mode="OBJECT")

    # 6. Analytic Vertex Weights (100% strict Head vs Body separation + clean Ear/Wrist/3-Tail articulation!)
    cat_obj.parent = arm_obj
    arm_mod = cat_obj.modifiers.new("Armature", "ARMATURE")
    arm_mod.object = arm_obj

    vg_names = [
        "Bone_Root",
        "Bone_Spine",
        "Bone_Head",
        "Bone_Ear_L",
        "Bone_Ear_R",
        "Bone_Paw_R",
        "Bone_Paw_R_Wrist",
        "Bone_Paw_L",
        "Bone_Tail_1",
        "Bone_Tail_2",
        "Bone_Tail_3",
    ]
    vgs = {nm: cat_obj.vertex_groups.new(name=nm) for nm in vg_names}

    ear_l_a, ear_l_b = ear_bones_hl["L"]
    ear_r_a, ear_r_b = ear_bones_hl["R"]

    for idx, v in enumerate(cat_obj.data.vertices):
        if idx < n_head_verts:
            hl = h_inv @ v.co
            d_el, t_el = dist_and_t_to_segment(hl, ear_l_a, ear_l_b)
            d_er, t_er = dist_and_t_to_segment(hl, ear_r_a, ear_r_b)
            # Smoothly hinge ears above base while keeping skull/forehead/ahoge/eyes 100% rigid Bone_Head!
            w_el = smoothstep(0.08, 0.36, t_el) * smoothstep(0.118, 0.068, d_el) * smoothstep(-0.04, -0.10, hl.x)
            w_er = smoothstep(0.08, 0.36, t_er) * smoothstep(0.118, 0.068, d_er) * smoothstep(0.04, 0.10, hl.x)
            w_head = max(0.0, 1.0 - w_el - w_er)
            tot = w_head + w_el + w_er + 1e-8
            if w_head / tot > 0.002:
                vgs["Bone_Head"].add([v.index], w_head / tot, "REPLACE")
            if w_el / tot > 0.002:
                vgs["Bone_Ear_L"].add([v.index], w_el / tot, "REPLACE")
            if w_er / tot > 0.002:
                vgs["Bone_Ear_R"].add([v.index], w_er / tot, "REPLACE")
            continue

        p = v.co

        if idx >= body_end:
            # 100% Decoupled Draped Tail shell -> ZERO torso/haunch pulling or sticking!
            d_t1, tt1 = dist_and_t_to_segment(p, tail_base, tail_j1)
            d_t2, _ = dist_and_t_to_segment(p, tail_j1, tail_j2)
            d_t3, _ = dist_and_t_to_segment(p, tail_j2, tail_tip)
            # Soft socket anchor into Bone_Root right inside the rump (x < 0.285), 100% tail bones beyond!
            root_anchor = smoothstep(0.315, 0.245, p.x) * smoothstep(-0.04, 0.03, p.z) * 0.65
            s1 = math.exp(-((d_t1 / 0.095) ** 2))
            s2 = math.exp(-((d_t2 / 0.105) ** 2))
            s3 = math.exp(-((d_t3 / 0.115) ** 2))
            s_sum = s1 + s2 + s3 + 1e-8
            tail_w = 1.0 - root_anchor
            weights = {
                "Bone_Root": root_anchor,
                "Bone_Tail_1": tail_w * (s1 / s_sum),
                "Bone_Tail_2": tail_w * (s2 / s_sum),
                "Bone_Tail_3": tail_w * (s3 / s_sum),
            }
            total = sum(weights.values()) + 1e-8
            for nm, val in weights.items():
                nw = val / total
                if nw > 0.002:
                    vgs[nm].add([v.index], nw, "REPLACE")
            continue

        # Body shell ONLY (0% Tail bone leakage -> 0% rump/back sticking when tail wags or cat breathes!)
        # Right fishing paw (upper arm + articulated wrist/paw-pad hand!)
        d_paw_u = dist_point_to_segment(p, paw_shoulder + Vector((-0.02, -0.01, -0.02)), paw_wrist)
        d_paw_w = dist_point_to_segment(p, paw_wrist, paw_tip)
        paw_r_total = smoothstep(0.118, 0.070, min(d_paw_u, d_paw_w)) * smoothstep(0.11, 0.02, p.z) * smoothstep(-0.08, -0.16, p.x)
        wrist_ratio = smoothstep(-0.102, -0.146, p.z)
        w_paw_w = paw_r_total * wrist_ratio
        w_paw_r = paw_r_total * (1.0 - wrist_ratio)

        # Left resting paw on glass bowl rim
        d_paw_l = dist_point_to_segment(p, paw_l_shoulder + Vector((-0.01, -0.03, -0.01)), paw_l_tip)
        w_paw_l = smoothstep(0.105, 0.064, d_paw_l) * smoothstep(-0.095, -0.155, p.y) * smoothstep(-0.14, -0.06, p.x)

        rem_w = max(0.0, 1.0 - min(1.0, w_paw_r + w_paw_w + w_paw_l))
        spine_ratio = smoothstep(0.16, -0.08, p.x) * smoothstep(-0.05, 0.12, p.z)
        w_spine = rem_w * spine_ratio
        w_root = rem_w * (1.0 - spine_ratio)

        weights = {
            "Bone_Root": w_root,
            "Bone_Spine": w_spine,
            "Bone_Paw_R": w_paw_r,
            "Bone_Paw_R_Wrist": w_paw_w,
            "Bone_Paw_L": w_paw_l,
        }
        total = sum(weights.values()) + 1e-8
        for nm, val in weights.items():
            nw = val / total
            if nw > 0.002:
                vgs[nm].add([v.index], nw, "REPLACE")

    # 7. Crisp Glossy Strawberry-Pink Paw Pads Rigidly Bone-Parented to `Bone_Paw_R_Wrist` (and subtle pads on `Bone_Paw_L`)!
    mat_paw_pad = bpy.data.materials.new("Mat_Cat_PawPad")
    bp = get_bsdf(mat_paw_pad)
    bp.inputs["Base Color"].default_value = (*hex_lin("#FF94A4"), 1.0)
    bp.inputs["Roughness"].default_value = 0.24

    paw_r_anchor = bpy.data.objects.new("Cat_PawPads_R_Anchor", None)
    bpy.context.collection.objects.link(paw_r_anchor)
    paw_r_anchor.parent = arm_obj
    paw_r_anchor.parent_type = "BONE"
    paw_r_anchor.parent_bone = "Bone_Paw_R_Wrist"
    bpy.context.view_layer.update()
    # Anchor sits right at paw_palm in cat_root world space so local coords are intuitive!
    paw_r_anchor.matrix_world = cat_root.matrix_world @ Matrix.Translation(paw_palm)

    # Plump heart-cushion central palm pad + 3 adorable oval pink toe beans facing front-down (-Y / -Z)
    # Slightly plumper & prouder so they shine like squishy strawberry jelly beans on all 6 skins!
    bm_pads = bmesh.new()
    # Central chubby heart/trilobe pad
    add_sphere_to_bm(bm_pads, (0.000, -0.056, -0.001), (0.028, 0.017, 0.024), (-0.26, 0.0, 0.0), segs=18, rings=12)
    add_sphere_to_bm(bm_pads, (-0.016, -0.052, -0.010), (0.018, 0.014, 0.017), (-0.26, 0.0, 0.0), segs=14, rings=10)
    add_sphere_to_bm(bm_pads, (0.016, -0.052, -0.010), (0.018, 0.014, 0.017), (-0.26, 0.0, 0.0), segs=14, rings=10)
    # 3 plump toe beans nested cleanly on the 3 sculpted toes!
    add_sphere_to_bm(bm_pads, (0.032, -0.054, -0.028), (0.0155, 0.0130, 0.0175), (-0.40, 0.0, 0.24), segs=14, rings=10)
    add_sphere_to_bm(bm_pads, (0.000, -0.064, -0.037), (0.0170, 0.0140, 0.0190), (-0.44, 0.0, 0.0), segs=14, rings=10)
    add_sphere_to_bm(bm_pads, (-0.032, -0.054, -0.028), (0.0155, 0.0130, 0.0175), (-0.40, 0.0, -0.24), segs=14, rings=10)
    bmesh.ops.recalc_face_normals(bm_pads, faces=bm_pads.faces)
    pad_mesh = bpy.data.meshes.new("Cat_PawPads_R_Mesh")
    bm_pads.to_mesh(pad_mesh)
    bm_pads.free()
    set_smooth(pad_mesh)
    pad_obj = bpy.data.objects.new("Cat_PawPads_R", pad_mesh)
    bpy.context.collection.objects.link(pad_obj)
    pad_obj.data.materials.append(mat_paw_pad)
    pad_obj.parent = paw_r_anchor

    # Subtle cute underside toe beans peeking under Left Resting Paw
    paw_l_anchor = bpy.data.objects.new("Cat_PawPads_L_Anchor", None)
    bpy.context.collection.objects.link(paw_l_anchor)
    paw_l_anchor.parent = arm_obj
    paw_l_anchor.parent_type = "BONE"
    paw_l_anchor.parent_bone = "Bone_Paw_L"
    bpy.context.view_layer.update()
    paw_l_anchor.matrix_world = cat_root.matrix_world @ Matrix.Translation(paw_l_tip)

    bm_pads_l = bmesh.new()
    add_sphere_to_bm(bm_pads_l, (0.027, -0.026, -0.024), (0.012, 0.014, 0.009), (0.0, 0.0, 0.16), segs=12, rings=8)
    add_sphere_to_bm(bm_pads_l, (0.000, -0.034, -0.026), (0.013, 0.015, 0.009), (0.0, 0.0, 0.0), segs=12, rings=8)
    add_sphere_to_bm(bm_pads_l, (-0.027, -0.026, -0.024), (0.012, 0.014, 0.009), (0.0, 0.0, -0.16), segs=12, rings=8)
    bmesh.ops.recalc_face_normals(bm_pads_l, faces=bm_pads_l.faces)
    pad_l_mesh = bpy.data.meshes.new("Cat_PawPads_L_Mesh")
    bm_pads_l.to_mesh(pad_l_mesh)
    bm_pads_l.free()
    set_smooth(pad_l_mesh)
    pad_l_obj = bpy.data.objects.new("Cat_PawPads_L", pad_l_mesh)
    bpy.context.collection.objects.link(pad_l_obj)
    pad_l_obj.data.materials.append(mat_paw_pad)
    pad_l_obj.parent = paw_l_anchor

    # 8. Facial Features Rigidly Bone-Parented to `Bone_Head` (larger glossy eyes & sweeter :3 smile!)
    face_anchor = bpy.data.objects.new("Cat_Face_Anchor", None)
    bpy.context.collection.objects.link(face_anchor)
    face_anchor.parent = arm_obj
    face_anchor.parent_type = "BONE"
    face_anchor.parent_bone = "Bone_Head"
    bpy.context.view_layer.update()
    face_anchor.matrix_world = cat_root.matrix_world @ h_mat

    mat_eye = bpy.data.materials.new("Mat_Cat_Eye")
    be = get_bsdf(mat_eye)
    be.inputs["Base Color"].default_value = (*hex_lin("#2A1A14"), 1.0)
    be.inputs["Roughness"].default_value = 0.04

    mat_catchlight = bpy.data.materials.new("Mat_Eye_Catchlight")
    bc = get_bsdf(mat_catchlight)
    bc.inputs["Base Color"].default_value = (1.0, 1.0, 1.0, 1.0)
    if "Emission Color" in bc.inputs:
        bc.inputs["Emission Color"].default_value = (1.0, 1.0, 1.0, 1.0)
        bc.inputs["Emission Strength"].default_value = 1.0

    mat_lash = bpy.data.materials.new("Mat_Sleep_Lash")
    bl = get_bsdf(mat_lash)
    bl.inputs["Base Color"].default_value = (*hex_lin("#594034"), 1.0)
    bl.inputs["Roughness"].default_value = 0.50

    mat_nose = bpy.data.materials.new("Mat_Cat_Nose")
    bn = get_bsdf(mat_nose)
    bn.inputs["Base Color"].default_value = (*hex_lin("#FF8B82"), 1.0)
    bn.inputs["Roughness"].default_value = 0.36

    mat_mouth = bpy.data.materials.new("Mat_Cat_Mouth")
    bmth = get_bsdf(mat_mouth)
    bmth.inputs["Base Color"].default_value = (*hex_lin("#744E3D"), 1.0)
    bmth.inputs["Roughness"].default_value = 0.50

    eyes_awake = bpy.data.objects.new("Eyes_Awake", None)
    bpy.context.collection.objects.link(eyes_awake)
    eyes_awake.parent = face_anchor
    for sgn, nm in ((-1.0, "L"), (1.0, "R")):
        eo = create_uv_sphere(f"Cat_Eye_Awake_{nm}", 1.0, 24, 16, lambda co: Vector((co.x * 0.0355, co.y * 0.024, co.z * 0.0375)))
        eo.location = (sgn * 0.090, -0.198, -0.023)
        eo.rotation_euler = (0.08, 0.0, -sgn * 0.31)
        eo.data.materials.append(mat_eye)
        eo.parent = eyes_awake

        # Bright primary upper-left sparkle + soft lower catchlight!
        glint = create_uv_sphere(f"Cat_Eye_Glint_{nm}", 0.0076, 10, 8)
        glint.location = (sgn * 0.090 - 0.010, -0.218, -0.010)
        glint.data.materials.append(mat_catchlight)
        glint.parent = eyes_awake

        glint2 = create_uv_sphere(f"Cat_Eye_Glint2_{nm}", 0.0035, 8, 6)
        glint2.location = (sgn * 0.090 + 0.009, -0.217, -0.033)
        glint2.data.materials.append(mat_catchlight)
        glint2.parent = eyes_awake

    eyes_sleep = bpy.data.objects.new("Eyes_Sleep", None)
    bpy.context.collection.objects.link(eyes_sleep)
    eyes_sleep.parent = face_anchor
    for sgn, nm in ((-1.0, "L"), (1.0, "R")):
        cx = sgn * 0.090
        lash = create_tube(
            f"Cat_Eye_Sleep_{nm}",
            [
                ((cx - 0.032, -0.201, -0.019), 0.0066),
                ((cx - 0.013, -0.211, -0.033), 0.0076),
                ((cx + 0.002, -0.213, -0.036), 0.0078),
                ((cx + 0.017, -0.210, -0.032), 0.0074),
                ((cx + 0.032, -0.199, -0.018), 0.0065),
            ],
            segs=10,
            smooth_samples=3,
        )
        lash.data.materials.append(mat_lash)
        lash.parent = eyes_sleep

    nose = create_uv_sphere("Cat_Nose", 1.0, 18, 12, lambda co: Vector((co.x * 0.022 * (1.0 + 0.25 * co.z), co.y * 0.015, co.z * 0.015)))
    nose.location = (0.0, -0.228, -0.048)
    nose.data.materials.append(mat_nose)
    nose.parent = face_anchor

    # Crisp proud ":3" cat smile sitting cleanly in front of the plush cream muzzle (never buried!)
    for sgn, nm in ((-1.0, "L"), (1.0, "R")):
        mth = create_tube(
            f"Cat_Mouth_{nm}",
            [
                ((0.0, -0.230, -0.058), 0.0048),
                ((sgn * 0.013, -0.229, -0.072), 0.0052),
                ((sgn * 0.028, -0.220, -0.063), 0.0046),
            ],
            segs=10,
            smooth_samples=3,
        )
        mth.data.materials.append(mat_mouth)
        mth.parent = face_anchor

    return cat_root, arm_obj, paw_tip


def build_vessel_decor_fish(root, paw_world_xy):
    # 1. Warm Honey-Caramel Painterly Oak Coaster
    coaster_ctrl = [
        (0.0, 0.0), (0.56, 0.0), (0.615, 0.009), (0.642, 0.032), (0.650, 0.072),
        (0.642, 0.114), (0.618, 0.138), (0.575, 0.146), (0.495, 0.145),
        (0.460, 0.130), (0.425, 0.112), (0.0, 0.110),
    ]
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
    tn.image = create_painterly_oak_texture()
    mat_oak.node_tree.links.new(tn.outputs["Color"], bo.inputs["Base Color"])
    bo.inputs["Roughness"].default_value = 0.58
    coaster.data.materials.append(mat_oak)

    # 2. Crystal Stylized Glass Bowl with Flared Rolled Lip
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
    bowl.data.materials.append(mat_glass)

    # 3. Luminous Turquoise-Aqua Water
    w_side = catmull_rom_2d([(0.0, 0.150), (0.310, 0.152), (0.405, 0.167), (0.494, 0.218), (0.568, 0.314), (0.608, 0.442), (0.606, 0.566), (0.566, 0.684), (0.506, 0.782)], 2)
    water = create_lathe("Water_Volume", w_side + [(0.486, 0.772), (0.32, 0.770), (0.14, 0.770), (0.0, 0.770)], segs=64)
    water.parent = root
    mat_water = bpy.data.materials.new("Mat_Aqua_Water")
    bw = get_bsdf(mat_water)
    bw.inputs["Base Color"].default_value = (*hex_lin("#3CE8F0"), 1.0)
    bw.inputs["Roughness"].default_value = 0.02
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

    # 5. Pebbles + Lush Multi-Layered Tiny-Glade Heart Leaves + Bubbles
    decor = bpy.data.objects.new("Tank_Decor", None)
    bpy.context.collection.objects.link(decor)
    decor.parent = root

    mat_peb = bpy.data.materials.new("Mat_Pebble_Cream")
    get_bsdf(mat_peb).inputs["Base Color"].default_value = (*hex_lin("#FFF2D8"), 1.0)
    get_bsdf(mat_peb).inputs["Roughness"].default_value = 0.65

    mat_peb_f = bpy.data.materials.new("Mat_Pebble_Frosted")
    get_bsdf(mat_peb_f).inputs["Base Color"].default_value = (*hex_lin("#7BE2EC"), 1.0)
    get_bsdf(mat_peb_f).inputs["Roughness"].default_value = 0.25

    for pname, loc, scl, rot, pmat in [
        ("Pebble_Center", (0.0, 0.04, 0.214), (0.185, 0.140, 0.074), (0.04, -0.05, 0.15), mat_peb),
        ("Pebble_FrontL", (-0.178, -0.07, 0.204), (0.135, 0.105, 0.064), (0.08, 0.12, -0.35), mat_peb),
        ("Pebble_FrontR", (0.172, -0.08, 0.200), (0.130, 0.102, 0.062), (0.05, -0.14, 0.42), mat_peb),
        ("Pebble_TinyMid", (-0.01, -0.178, 0.188), (0.072, 0.064, 0.048), (0.0, 0.0, 0.2), mat_peb),
        ("Pebble_BackL", (-0.19, 0.12, 0.208), (0.115, 0.092, 0.058), (-0.08, 0.10, 0.5), mat_peb_f),
        ("Pebble_BackR", (0.18, 0.11, 0.206), (0.110, 0.088, 0.055), (-0.06, -0.12, -0.4), mat_peb_f),
    ]:
        p = create_uv_sphere(pname, 1.0, 22, 14, lambda co, s=scl: Vector((co.x * s[0], co.y * s[1], co.z * s[2] * (0.72 if co.z < 0 else 1.0))))
        p.location = loc
        p.rotation_euler = rot
        p.data.materials.append(pmat)
        p.parent = decor

    mat_leaf = bpy.data.materials.new("Mat_Clay_Leaf")
    blf = get_bsdf(mat_leaf)
    vc_l = mat_leaf.node_tree.nodes.new("ShaderNodeVertexColor")
    vc_l.layer_name = "Color"
    mat_leaf.node_tree.links.new(vc_l.outputs["Color"], blf.inputs["Base Color"])
    blf.inputs["Roughness"].default_value = 0.50

    leaf_emerald = hex_lin("#2EA85C")
    leaf_lime = hex_lin("#90EB62")

    plant_specs = [
        ("Plant_L_Tall", (-0.285, 0.03, 0.195), 0.34, -0.22, 1.12, 0.22),
        ("Plant_L_Mid", (-0.345, -0.06, 0.210), 0.55, -0.35, 0.84, 0.14),
        ("Plant_L_Low", (-0.195, -0.13, 0.190), 0.20, -0.12, 0.72, 0.11),
        ("Plant_R_Tall", (0.285, 0.04, 0.192), -0.36, 0.24, 1.06, 0.21),
        ("Plant_R_Mid", (0.340, -0.05, 0.208), -0.58, 0.34, 0.80, 0.13),
        ("Plant_R_Low", (0.205, -0.11, 0.190), -0.22, 0.16, 0.68, 0.10),
    ]
    for pname, loc, tz, lx, scf, stem_h in plant_specs:
        pe = bpy.data.objects.new(pname, None)
        bpy.context.collection.objects.link(pe)
        pe.location, pe.rotation_euler, pe.scale = loc, (0, lx, tz), (scf, scf, scf)
        pe.parent = decor

        st = create_tube(
            pname + "_Stem",
            [
                ((0, 0, 0), 0.013),
                ((0.010, -0.006, stem_h * 0.4), 0.011),
                ((0.015, -0.008, stem_h * 0.75), 0.010),
                ((0.012, -0.005, stem_h), 0.009),
            ],
            segs=10,
            smooth_samples=3,
        )
        sta = st.data.color_attributes.new(name="Color", type="FLOAT_COLOR", domain="POINT")
        for i, v in enumerate(st.data.vertices):
            c = lerp3(leaf_emerald, leaf_lime, smoothstep(0.0, stem_h, v.co.z) * 0.45)
            sta.data[i].color = (*c, 1.0)
        st.data.update()
        st.data.materials.append(mat_leaf)
        st.parent = pe

        def leaf_df(co):
            u, v = co.x, co.z
            x = u * 0.114 * (0.76 + 0.32 * v)
            z = (v + 0.85) * 0.124
            if v > 0.52:
                z -= math.exp(-((u * 3.8) ** 2)) * 0.025 * ((v - 0.52) / 0.48)
            return Vector((x, co.y * 0.028 - (u * u) * 0.018, z))

        lf = create_uv_sphere(pname + "_Leaf", 1.0, 20, 14, leaf_df)
        lf.location, lf.rotation_euler = (0.012, -0.006, stem_h - 0.028), (-0.18, 0, 0)
        lfa = lf.data.color_attributes.new(name="Color", type="FLOAT_COLOR", domain="POINT")
        for i, v in enumerate(lf.data.vertices):
            grad = smoothstep(0.0, 0.22, v.co.z) * 0.72 + smoothstep(0.0, 0.10, abs(v.co.x)) * 0.28
            c = lerp3(leaf_emerald, leaf_lime, grad)
            lfa.data[i].color = (*c, 1.0)
        lf.data.update()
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

    # 6. Vivid Glowing Coral-Tangerine Koi Fish
    orbit = bpy.data.objects.new("Glow_Fish_Orbit", None)
    bpy.context.collection.objects.link(orbit)
    orbit.location = (0.0, 0.0, 0.455)
    orbit.parent = root

    fish_root = bpy.data.objects.new("Glow_Fish_Root", None)
    bpy.context.collection.objects.link(fish_root)
    fish_root.location = (0.02, -0.06, 0.0)
    fish_root.rotation_euler = (0.03, -0.04, 0.25)
    fish_root.parent = orbit

    fm = bpy.data.meshes.new("Glow_Fish_Body_Raw")
    fbody = bpy.data.objects.new("Glow_Fish_Body", fm)
    bpy.context.collection.objects.link(fbody)
    fbm = bmesh.new()
    add_sphere_to_bm(fbm, (0, 0, 0), (0.138, 0.074, 0.090))
    add_sphere_to_bm(fbm, (0.015, 0, 0.080), (0.050, 0.015, 0.036))
    add_sphere_to_bm(fbm, (-0.005, -0.064, -0.028), (0.035, 0.013, 0.025), (-0.45, 0.25, -0.55))
    add_sphere_to_bm(fbm, (-0.005, 0.064, -0.028), (0.035, 0.013, 0.025), (0.45, 0.25, 0.55))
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

    coral_top = hex_lin("#FF4C2E")
    apricot_belly = hex_lin("#FFC466")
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
    bf.inputs["Roughness"].default_value = 0.40
    if "Emission Color" in bf.inputs:
        bf.inputs["Emission Color"].default_value = (*hex_lin("#FF7D36"), 1.0)
        bf.inputs["Emission Strength"].default_value = 0.55
    fbody.data.materials.append(mat_fish)
    fbody.parent = fish_root

    tail_pivot = bpy.data.objects.new("Glow_Fish_Tail_Pivot", None)
    bpy.context.collection.objects.link(tail_pivot)
    tail_pivot.location = (0.115, 0.0, 0.0)
    tail_pivot.parent = fish_root

    tm = bpy.data.meshes.new("Fish_Tail_Raw")
    ftail = bpy.data.objects.new("Glow_Fish_Tail", tm)
    bpy.context.collection.objects.link(ftail)
    tbm = bmesh.new()
    add_sphere_to_bm(tbm, (0.044, 0, 0.028), (0.058, 0.017, 0.038), (0, -0.35, 0))
    add_sphere_to_bm(tbm, (0.044, 0, -0.028), (0.058, 0.017, 0.038), (0, 0.35, 0))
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
    tc_col = lerp3(coral_top, apricot_belly, 0.35)
    for i in range(len(ftail.data.vertices)):
        ta.data[i].color = (*tc_col, 1.0)
    ftail.data.update()
    ftail.data.materials.append(mat_fish)
    ftail.parent = tail_pivot

    mat_feye = bpy.data.materials.new("Mat_Bead_Eye")
    get_bsdf(mat_feye).inputs["Base Color"].default_value = (*hex_lin("#201310"), 1.0)
    get_bsdf(mat_feye).inputs["Roughness"].default_value = 0.05
    for sgn, nm in ((-1.0, "L"), (1.0, "R")):
        fe = create_uv_sphere(f"Fish_Eye_{nm}", 0.015, 16, 10)
        fe.location = (-0.084, sgn * 0.047, -0.004)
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
    print(f"V4 Fine GLB exported: {glb_path} ({size_kb:.1f} KB), skins={skins}, bones={len(bones)} {bones}")


def main():
    clear_scene()
    setup_cycles(samples=24, res=768)
    root = bpy.data.objects.new("Moyu_Diorama_Root", None)
    bpy.context.collection.objects.link(root)

    cat_root, arm_obj, paw_tip_local = build_rigged_v4_fine_cat(root)
    bpy.context.view_layer.update()
    paw_tip_world = cat_root.matrix_world @ paw_tip_local
    print(f"V4 Dipping paw tip world pos: ({paw_tip_world.x:.3f}, {paw_tip_world.y:.3f}, {paw_tip_world.z:.3f})")

    build_vessel_decor_fish(root, (paw_tip_world.x, paw_tip_world.y))

    glb_path = os.path.join(EXPORT_DIR, "moyu_cat_bowl.glb")
    export_glb(root, glb_path)

    blend_path = os.path.join(PROJECT_DIR, "moyu_cat_v4_fine.blend")
    bpy.ops.wm.save_as_mainfile(filepath=blend_path)
    print("Saved rigged V4 .blend:", blend_path)


if __name__ == "__main__":
    main()
