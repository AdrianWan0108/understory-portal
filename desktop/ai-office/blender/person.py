"""Builds the AI Office person: a realistic rigged body with skeletal animations.

Run with the Blender Python module (pip install bpy) or Blender itself:

    python3 desktop/ai-office/blender/person.py desktop/ai-office/renderer/models/person.glb

The body is the MakeHuman base mesh with MakeHuman's joints and skin weights
(all released as CC0 by the MakeHuman team, makehumancommunity.org). The
script fetches those files once into blender/makehuman/. The 139 MakeHuman
bones are folded into a 17-bone skeleton, the A-pose is turned into arms by
the sides, and shirt, trousers, shoes, hair and eyebrows are made from the
body itself. Materials are named Skin, Shirt, Pants, Shoes, Hair and Eyes so
the office can colour each person. Every clip loops and is named after the
pose the office asks for (Idle, Walk, SitType, SitIdle, Draw, Board, Direct,
Phone, Calc, Wave, Fetch, Lounge, Coffee, Upset).

The model faces -Y in Blender, which is +Z in glTF and three.js.
"""
import math
import sys

import bpy
from mathutils import Vector

OUT = sys.argv[-1] if sys.argv[-1].endswith(".glb") else "person.glb"
FPS = 24

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = FPS


def material(name, color, roughness=0.7):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*color, 1)
    bsdf.inputs["Roughness"].default_value = roughness
    return mat


MATS = {
    "Skin": material("Skin", (0.85, 0.62, 0.48), 0.55),
    "Shirt": material("Shirt", (0.3, 0.4, 0.6), 0.85),
    "Pants": material("Pants", (0.16, 0.17, 0.2), 0.8),
    "Shoes": material("Shoes", (0.08, 0.08, 0.09), 0.45),
    "Hair": material("Hair", (0.15, 0.1, 0.08), 0.6),
    "Eyes": material("Eyes", (0.03, 0.03, 0.04), 0.3),
}

# ---------- MakeHuman base mesh (CC0) ----------
# The body is the MakeHuman base mesh, its joints and its skin weights, all
# released by the MakeHuman team under CC0. They are fetched once into
# blender/makehuman/ (not committed).
import json
import os
import urllib.request

import bmesh
from mathutils import Matrix

MH_URL = "https://raw.githubusercontent.com/makehumancommunity/makehuman/master/makehuman/data/"
MH_FILES = {"base.obj": "3dobjs/base.obj", "default.mhskel": "rigs/default.mhskel",
            "default_weights.mhw": "rigs/default_weights.mhw", "eyes.obj": "eyes/high-poly/high-poly.obj",
            "eyes_low.obj": "eyes/low-poly/low-poly.obj"}
CACHE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "makehuman")
os.makedirs(CACHE, exist_ok=True)
for local, remote in MH_FILES.items():
    path = os.path.join(CACHE, local)
    if not os.path.exists(path):
        print("fetching", remote)
        urllib.request.urlretrieve(MH_URL + remote, path)


def read_obj(path, keep_group=None):
    verts, faces, group = [], [], None
    for line in open(os.path.join(CACHE, path)):
        if line.startswith("v "):
            verts.append(tuple(float(x) for x in line.split()[1:4]))
        elif line.startswith("g "):
            group = line.split()[1]
        elif line.startswith("f ") and (keep_group is None or group == keep_group):
            faces.append([int(tok.split("/")[0]) - 1 for tok in line.split()[1:]])
    return verts, faces


MH_VERTS, MH_FACES = read_obj("base.obj", "body")
SKEL = json.load(open(os.path.join(CACHE, "default.mhskel")))
MH_WEIGHTS = json.load(open(os.path.join(CACHE, "default_weights.mhw")))["weights"]
FOOT_Y = min(MH_VERTS[i][1] for f in MH_FACES for i in f)
SCALE = 0.103  # decimetres to metres, about 1.75 m tall


def to_blender(p):
    """MakeHuman is Y up and faces +Z; Blender here is Z up and faces -Y."""
    return Vector((p[0] * SCALE, -p[2] * SCALE, (p[1] - FOOT_Y) * SCALE))


def joint(name):
    idx = SKEL["joints"][name]
    return sum((to_blender(MH_VERTS[i]) for i in idx), Vector()) / len(idx)


def mh_head(bone):
    return joint(SKEL["bones"][bone]["head"])


def mh_tail(bone):
    return joint(SKEL["bones"][bone]["tail"])


# ---------- skeleton ----------
# The same 17 bones the clips are written for, placed on MakeHuman's joints.
BONES = [
    # Hips stand straight up, so dropping them into a chair moves them down, not forward.
    ("hips", mh_head("spine05"), mh_head("spine05") + Vector((0, 0, 0.08)), None),
    ("spine", mh_head("spine05") + Vector((0, 0, 0.08)), mh_head("spine02"), "hips"),
    ("chest", mh_head("spine02"), mh_head("neck01"), "spine"),
    ("neck", mh_head("neck01"), mh_head("head"), "chest"),
    ("head", mh_head("head"), mh_tail("head"), "neck"),
]
for side in "LR":
    BONES += [
        (f"upper_arm.{side}", mh_head(f"upperarm01.{side}"), mh_head(f"lowerarm01.{side}"), "chest"),
        (f"forearm.{side}", mh_head(f"lowerarm01.{side}"), mh_head(f"wrist.{side}"), f"upper_arm.{side}"),
        (f"hand.{side}", mh_head(f"wrist.{side}"), mh_tail(f"finger3-3.{side}"), f"forearm.{side}"),
        (f"thigh.{side}", mh_head(f"upperleg01.{side}"), mh_head(f"lowerleg01.{side}"), "hips"),
        (f"shin.{side}", mh_head(f"lowerleg01.{side}"), mh_head(f"foot.{side}"), f"thigh.{side}"),
        (f"foot.{side}", mh_head(f"foot.{side}"), mh_tail(f"toe3-1.{side}"), f"shin.{side}"),
    ]


def our_bone(mh):
    """Which of our bones a MakeHuman bone's weights go to."""
    side = mh[-1] if mh[-2:] in (".L", ".R") else None
    base = mh[:-2] if side else mh
    if base in ("root", "spine05", "pelvis"):
        return "hips"
    if base in ("spine04", "spine03"):
        return "spine"
    if base in ("spine02", "spine01", "clavicle", "breast"):
        return "chest"
    if base.startswith("neck"):
        return "neck"
    if side:
        for prefixes, ours in ((("shoulder", "upperarm"), "upper_arm"), (("lowerarm",), "forearm"),
                               (("wrist", "metacarpal", "finger"), "hand"), (("upperleg",), "thigh"),
                               (("lowerleg",), "shin"), (("foot", "toe"), "foot")):
            if base.startswith(prefixes):
                return f"{ours}.{side}"
    return "head"


arm_data = bpy.data.armatures.new("Rig")
rig = bpy.data.objects.new("Person", arm_data)
scene.collection.objects.link(rig)
bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode="EDIT")
for name, head, tail, parent in BONES:
    bone = arm_data.edit_bones.new(name)
    bone.head, bone.tail = head, tail
    bone.roll = 0
    if parent:
        bone.parent = arm_data.edit_bones[parent]
bpy.ops.object.mode_set(mode="OBJECT")

# ---------- body mesh ----------
used = sorted({i for f in MH_FACES for i in f})
remap = {old: new for new, old in enumerate(used)}
mesh = bpy.data.meshes.new("Body")
mesh.from_pydata([to_blender(MH_VERTS[i]) for i in used], [], [[remap[i] for i in f] for f in MH_FACES])
body = bpy.data.objects.new("Body", mesh)
scene.collection.objects.link(body)
groups = {name: body.vertex_groups.new(name=name) for name, *_ in BONES}
weights = {}
for mh_bone, pairs in MH_WEIGHTS.items():
    ours = our_bone(mh_bone)
    for vi, w in pairs:
        if vi in remap:
            key = (remap[vi], ours)
            weights[key] = weights.get(key, 0) + w
totals = {}
for (vi, bone), w in weights.items():
    totals[vi] = totals.get(vi, 0) + w
dominant = {}
for (vi, bone), w in weights.items():
    groups[bone].add([vi], w / totals[vi], "REPLACE")
    if w > dominant.get(vi, (0, None))[0]:
        dominant[vi] = (w, bone)
dominant = {vi: bone for vi, (w, bone) in dominant.items()}
for poly in mesh.polygons:
    poly.use_smooth = True

# Eyeballs, white with a dark iris and pupil.
MATS["EyeWhite"] = material("EyeWhite", (0.92, 0.9, 0.87), 0.25)
ev, ef = read_obj("eyes.obj")
# The high-poly eyes are modelled with another origin; line them up with the
# low-poly ones, which sit in the sockets.
low, _ = read_obj("eyes_low.obj")
mid = lambda pts: [(min(p[k] for p in pts) + max(p[k] for p in pts)) / 2 for k in range(3)]
shift = [a - b for a, b in zip(mid(low), mid(ev))]
ev = [tuple(c + d for c, d in zip(p, shift)) for p in ev]
emesh = bpy.data.meshes.new("Eyes")
emesh.from_pydata([to_blender(p) for p in ev], [], ef)
eyes = bpy.data.objects.new("Eyes", emesh)
scene.collection.objects.link(eyes)
emesh.materials.append(MATS["EyeWhite"])
emesh.materials.append(MATS["Eyes"])
eye_centres = []
for side_sign in (1, -1):
    centre_list = [Vector(v.co) for v in emesh.vertices if v.co.x * side_sign > 0]
    centre = sum(centre_list, Vector()) / len(centre_list)
    eye_centres.append(centre)
    for poly in emesh.polygons:
        if poly.center.x * side_sign > 0:
            front = -(poly.center - centre).normalized().y
            poly.material_index = 1 if front > 0.86 else 0
            poly.use_smooth = True
eyes.vertex_groups.new(name="head").add([v.index for v in emesh.vertices], 1.0, "REPLACE")

for obj in (body, eyes):
    obj.parent = rig
    mod = obj.modifiers.new("rig", "ARMATURE")
    mod.object = rig

# ---------- arms down, feet under the hips ----------
# MakeHuman stands in an A-pose with the feet apart; the clips expect arms
# hanging by the sides. Pose the limbs, bake that into the mesh, and make it
# the rest pose.
for pb in rig.pose.bones:
    pb.rotation_mode = "QUATERNION"


def aim(bone_name, direction):
    """Swing a posed bone about its head so it points along `direction`."""
    bpy.context.view_layer.update()
    pb = rig.pose.bones[bone_name]
    turn = (pb.tail - pb.head).normalized().rotation_difference(Vector(direction).normalized())
    pivot = pb.head.copy()
    pb.matrix = Matrix.Translation(pivot) @ turn.to_matrix().to_4x4() @ Matrix.Translation(-pivot) @ pb.matrix


for side, sx in (("L", 1), ("R", -1)):
    aim(f"upper_arm.{side}", (0.13 * sx, 0.03, -1))
    aim(f"forearm.{side}", (0.04 * sx, -0.12, -1))
    aim(f"hand.{side}", (0.0, -0.05, -1))
    aim(f"thigh.{side}", (-0.015 * sx, -0.02, -1))
    aim(f"shin.{side}", (0.0, 0.04, -1))
bpy.context.view_layer.update()
for obj in (body, eyes):
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier="rig")
bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode="POSE")
bpy.ops.pose.select_all(action="SELECT")
bpy.ops.pose.armature_apply(selected=False)
bpy.ops.object.mode_set(mode="EDIT")
for bone in arm_data.edit_bones:
    bone.roll = 0
bpy.ops.object.mode_set(mode="OBJECT")
for obj in (body, eyes):
    mod = obj.modifiers.new("rig", "ARMATURE")
    mod.object = rig

# ---------- clothes ----------
# Shirt, trousers and shoes are regions of the body, cut along clean lines,
# smoothed so they read as cloth rather than skin, and pushed out a little.
bone_z = {name: rig.data.bones[name].head_local.z for name, *_ in BONES}
WAIST_Z = bone_z["spine"] + 0.025
NECK_Z = bone_z["neck"]
ANKLE_Z = bone_z["foot.L"] + 0.02
ORDER = ["Skin", "Shirt", "Pants", "Shoes", "Hair"]
for kind in ORDER:
    mesh.materials.append(MATS[kind])
group_names = [vg.name for vg in body.vertex_groups]
TORSO = ("hips", "spine", "chest", "neck")

bm = bmesh.new()
bm.from_mesh(mesh)
deform = bm.verts.layers.deform.active

# A softer chest, so the shirt suits anyone.
breast = {}
for side in "LR":
    for vi, w in MH_WEIGHTS[f"breast.{side}"]:
        if vi in remap:
            breast[remap[vi]] = breast.get(remap[vi], 0) + w
bm.verts.ensure_lookup_table()
for vi, w in breast.items():
    bm.verts[vi].co.y += min(1.0, w) * 0.04


def bone_of(v):
    weights = v[deform]
    if not weights:
        return "head"
    gi = max(weights.keys(), key=lambda k: weights[k])
    return group_names[gi]


def face_bone(f):
    names = [bone_of(v) for v in f.verts]
    return max(set(names), key=names.count)


def cut(faces, co, no):
    faces = list(faces)
    edges = {e for f in faces for e in f.edges}
    verts = {v for f in faces for v in f.verts}
    bmesh.ops.bisect_plane(bm, geom=faces + list(edges) + list(verts), plane_co=co, plane_no=no)


# Waist and ankles: level cuts through the body, not the arms.
cut([f for f in bm.faces if face_bone(f) in TORSO], (0, 0, WAIST_Z), (0, 0, 1))
cut([f for f in bm.faces if face_bone(f).startswith(("shin", "foot"))], (0, 0, ANKLE_Z), (0, 0, 1))
# Neckline: a gentle scoop, lower at the front.
NECK_CO = Vector((0, rig.data.bones["neck"].head_local.y, NECK_Z - 0.012))
NECK_NO = Vector((0, -0.35, 1)).normalized()
NECK_R = 0.095


def in_collar(c):
    return Vector((c.x, c.y - NECK_CO.y)).length < NECK_R


cut([f for f in bm.faces if face_bone(f) in ("chest", "neck") and in_collar(f.calc_center_median())], NECK_CO, NECK_NO)
# Sleeves: across each upper arm, a little above the elbow.
for side in "LR":
    bone = rig.data.bones[f"upper_arm.{side}"]
    axis = (bone.tail_local - bone.head_local)
    sleeve_co = bone.head_local + axis * 0.55
    cut([f for f in bm.faces if face_bone(f) in (f"upper_arm.{side}", f"forearm.{side}") and abs(f.calc_center_median().x) > 0.13], sleeve_co, -axis.normalized())
SLEEVES = {side: (rig.data.bones[f"upper_arm.{side}"].head_local + (rig.data.bones[f"upper_arm.{side}"].tail_local - rig.data.bones[f"upper_arm.{side}"].head_local) * 0.55,
                  (rig.data.bones[f"upper_arm.{side}"].tail_local - rig.data.bones[f"upper_arm.{side}"].head_local).normalized()) for side in "LR"}


def region(f):
    c = f.calc_center_median()
    bone = face_bone(f)
    if bone.startswith(("hand", "forearm", "head")):
        return "Skin"
    if bone.startswith("upper_arm"):
        co, axis = SLEEVES[bone[-1]]
        return "Shirt" if (c - co).dot(axis) < 0 else "Skin"
    if c.z < ANKLE_Z:
        return "Shoes"
    if c.z < WAIST_Z:
        return "Pants"
    if not in_collar(c) or (c - NECK_CO).dot(NECK_NO) < 0:
        return "Shirt"
    return "Skin"


for f in bm.faces:
    f.material_index = ORDER.index(region(f))

for kind, push, rounds in (("Shirt", 0.007, 24), ("Pants", 0.011, 12)):
    idx = ORDER.index(kind)
    cloth = {v for f in bm.faces if f.material_index == idx for v in f.verts}
    inner = [v for v in cloth if all(f.material_index == idx for f in v.link_faces)]
    for _ in range(rounds):
        bmesh.ops.smooth_vert(bm, verts=inner, factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    bm.normal_update()
    for v in cloth:
        v.co += v.normal * (push if v in inner else push * 0.7)
# Shoes: the bare feet give way to a smooth hull around each foot.
shoe_shapes = []
for side, sx in (("L", 1), ("R", -1)):
    pts = [v.co.copy() for f in bm.faces if f.material_index == ORDER.index("Shoes") and f.calc_center_median().x * sx > 0 for v in f.verts]
    shoe_shapes.append((side, pts))
bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.material_index == ORDER.index("Shoes")], context="FACES")
bm.to_mesh(mesh)
bm.free()
shoes = []
for side, pts in shoe_shapes:
    sbm = bmesh.new()
    for p in pts:
        sbm.verts.new(p)
    hull = bmesh.ops.convex_hull(sbm, input=sbm.verts)
    bmesh.ops.delete(sbm, geom=list({v for v in hull["geom_interior"] + hull["geom_unused"] if isinstance(v, bmesh.types.BMVert)}), context="VERTS")
    bmesh.ops.remove_doubles(sbm, verts=sbm.verts, dist=0.004)
    smesh = bpy.data.meshes.new(f"Shoe{side}")
    sbm.to_mesh(smesh)
    sbm.free()
    sobj = bpy.data.objects.new(f"Shoe{side}", smesh)
    scene.collection.objects.link(sobj)
    smesh.materials.append(MATS["Shoes"])
    rem = sobj.modifiers.new("remesh", "REMESH")
    rem.mode = "SMOOTH"
    rem.octree_depth = 6
    rem.use_smooth_shade = True
    disp = sobj.modifiers.new("grow", "DISPLACE")
    disp.strength = 0.008
    disp.mid_level = 0
    smo = sobj.modifiers.new("smooth", "SMOOTH")
    smo.iterations = 6
    apply_mods = bpy.context.evaluated_depsgraph_get()
    m2 = bpy.data.meshes.new_from_object(sobj.evaluated_get(apply_mods))
    sobj.modifiers.clear()
    sobj.data = m2
    for v in m2.vertices:
        v.co.z = max(v.co.z, 0.0)
    for poly in m2.polygons:
        poly.use_smooth = True
    sobj.vertex_groups.new(name=f"foot.{side}").add([v.index for v in m2.vertices], 1.0, "REPLACE")
    sobj.parent = rig
    shoes.append(sobj)
for poly in mesh.polygons:
    poly.use_smooth = True

# ---------- hair ----------
# Hair is a shell over the scalp, cut at a clean hairline, fuller on top and
# thin at the edge.
HEAD_C = (rig.data.bones["head"].head_local + rig.data.bones["head"].tail_local) / 2
EYE_Z = (eye_centres[0].z + eye_centres[1].z) / 2
EYE_Y = (eye_centres[0].y + eye_centres[1].y) / 2


def hair_shell(name, back_z, front_z=0.05, volume=0.014):
    bm = bmesh.new()
    bm.from_mesh(mesh)
    deform = bm.verts.layers.deform.active
    head_gi = group_names.index("head")
    neck_gi = group_names.index("neck")
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if not all(head_gi in v[deform] or neck_gi in v[deform] for v in f.verts)], context="FACES")
    # Hairline: a plane from the forehead down to the back of the head.
    front = Vector((0, EYE_Y, EYE_Z + front_z))
    back = Vector((0, HEAD_C.y + 0.1, EYE_Z - back_z))
    along = (back - front).normalized()
    normal = along.cross(Vector((1, 0, 0)))
    if normal.z < 0:
        normal = -normal
    cut_geom = list(bm.faces) + list(bm.edges) + list(bm.verts)
    bmesh.ops.bisect_plane(bm, geom=cut_geom, plane_co=front, plane_no=normal)
    drop = []
    for f in bm.faces:
        c = f.calc_center_median()
        side = abs(c.x - HEAD_C.x)
        ear = side > 0.06 and c.z < EYE_Z + 0.02 and c.y < HEAD_C.y + 0.04
        if (c - front).dot(normal) < 0 or ear:
            drop.append(f)
    bmesh.ops.delete(bm, geom=drop, context="FACES")
    # Keep the largest piece only.
    bm.verts.ensure_lookup_table()
    edge_verts = {v for e in bm.edges if e.is_boundary for v in e.verts}
    bm.normal_update()
    edge_list = [v.co.copy() for v in edge_verts]
    for v in bm.verts:
        d = min((v.co - e).length for e in edge_list) if edge_list else 1
        taper = min(1.0, d / 0.04)
        top = max(0.0, (v.co.z - EYE_Z) / 0.1)
        v.co += v.normal * (0.0015 + volume * taper * (0.5 + 0.5 * top))
    for f in bm.faces:
        f.material_index = 0
    hmesh = bpy.data.meshes.new(name)
    bm.to_mesh(hmesh)
    bm.free()
    hmesh.materials.clear()
    hmesh.materials.append(MATS["Hair"])
    obj = bpy.data.objects.new(name, hmesh)
    scene.collection.objects.link(obj)
    obj.vertex_groups.clear()
    obj.vertex_groups.new(name="head").add([v.index for v in hmesh.vertices], 1.0, "REPLACE")
    smooth = obj.modifiers.new("smooth", "SMOOTH")
    smooth.iterations = 4
    sol = obj.modifiers.new("thick", "SOLIDIFY")
    sol.thickness = 0.0025
    sol.offset = -1
    return obj


# Eyebrows: two soft strips on the brow ridge.
def brow(sign):
    ec = eye_centres[0] if eye_centres[0].x * sign > 0 else eye_centres[1]
    ridge = min((v.co for v in mesh.vertices if abs(v.co.x - ec.x) < 0.006 and abs(v.co.z - ec.z - 0.02) < 0.004), key=lambda co: co.y)
    obj = ellipsoid(f"Brow{sign}", 0.02, ridge + Vector((0.002 * sign, 0.002, 0)), (1.15, 0.2, 0.22), segments=16, rings=8)
    obj.rotation_euler = (0, 0, 0)
    for v in obj.data.vertices:
        # Arch: the outer end lower than the middle.
        dx = (v.co.x - ridge.x) * sign
        v.co.z -= 0.15 * max(0.0, dx) ** 1 * 0.6
    return obj


def ellipsoid(name, radius, location, scale, segments=24, rings=16):
    m = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segments, v_segments=rings, radius=radius)
    for v in bm.verts:
        v.co = Vector((v.co.x * scale[0], v.co.y * scale[1], v.co.z * scale[2])) + location
    bm.to_mesh(m)
    bm.free()
    for poly in m.polygons:
        poly.use_smooth = True
    m.materials.append(MATS["Hair"])
    obj = bpy.data.objects.new(name, m)
    scene.collection.objects.link(obj)
    obj.vertex_groups.new(name="head").add([v.index for v in m.vertices], 1.0, "REPLACE")
    return obj


def apply_modifiers(obj):
    depsgraph = bpy.context.evaluated_depsgraph_get()
    m = bpy.data.meshes.new_from_object(obj.evaluated_get(depsgraph), preserve_all_data_layers=True, depsgraph=depsgraph)
    obj.modifiers.clear()
    obj.data = m
    for poly in m.polygons:
        poly.use_smooth = True


def join(target, others):
    bpy.ops.object.select_all(action="DESELECT")
    for obj in others:
        obj.select_set(True)
    target.select_set(True)
    bpy.context.view_layer.objects.active = target
    bpy.ops.object.join()


hair_short = hair_shell("Hair_short", 0.035)
hair_long = hair_shell("Hair_long", 0.07, volume=0.016)
hair_bun = hair_shell("Hair_bun", 0.05, volume=0.01)
for obj in (hair_short, hair_long, hair_bun):
    apply_modifiers(obj)
long_back = ellipsoid("Hair_long_back", 0.1, HEAD_C + Vector((0, 0.05, -0.1)), (1.05, 0.5, 1.55))
bun = ellipsoid("Hair_bun_knot", 0.048, HEAD_C + Vector((0, 0.1, 0.06)), (1, 1, 1))
join(hair_long, [long_back])
join(hair_bun, [bun])

brows = [brow(1), brow(-1)]
join(eyes, brows)
join(body, shoes)
parts = [body, eyes, hair_short, hair_long, hair_bun]
for obj in parts[2:]:
    obj.parent = rig
    mod = obj.modifiers.new("rig", "ARMATURE")
    mod.object = rig
for pb in rig.pose.bones:
    pb.rotation_quaternion = (1, 0, 0, 0)
print("head centre", tuple(round(c, 3) for c in HEAD_C), "hand", tuple(round(c, 3) for c in rig.data.bones["hand.L"].head_local),
      "hips", round(bone_z["hips"], 3), "thigh", round(bone_z["thigh.L"], 3))

# ---------- poses ----------
for pb in rig.pose.bones:
    pb.rotation_mode = "XYZ"


def world_of(bone, point="tail"):
    bpy.context.view_layer.update()
    pb = rig.pose.bones[bone]
    return rig.matrix_world @ (pb.tail if point == "tail" else pb.head)


def reset():
    for pb in rig.pose.bones:
        pb.rotation_euler = (0, 0, 0)
        pb.location = (0, 0, 0)


# Which way does +X rotation swing a downward bone? Forward is -Y.
reset()
rig.pose.bones["upper_arm.L"].rotation_euler.x = 0.5
ARM_FWD = 1 if world_of("upper_arm.L").y < 0 else -1
reset()
rig.pose.bones["thigh.L"].rotation_euler.x = 0.5
LEG_FWD = 1 if world_of("thigh.L").y < 0 else -1
reset()
rig.pose.bones["spine"].rotation_euler.x = 0.3
SPINE_FWD = 1 if world_of("spine").y < 0 else -1
reset()
rig.pose.bones["upper_arm.L"].rotation_euler.z = 0.5
ARM_OUT_L = 1 if world_of("upper_arm.L").x > 0.2 else -1  # raises the left arm sideways
reset()
rig.pose.bones["upper_arm.R"].rotation_euler.z = 0.5
ARM_OUT_R = 1 if world_of("upper_arm.R").x < -0.2 else -1
reset()
print("signs", ARM_FWD, LEG_FWD, SPINE_FWD, ARM_OUT_L, ARM_OUT_R)


def P(**angles):
    """A pose in plain terms. Angles are radians:
    arm_l/arm_r: upper arm forward; elbow_l/elbow_r: forearm bend forward;
    out_l/out_r: arm out to the side; wrist_l/r; thigh_l/r forward; knee_l/r
    bend back; foot_l/r; spine and chest lean forward; neck and head nod
    (forward +) and turn (head_turn, + to the left); hips_z drop; hips_turn."""
    return angles


def apply_pose(p):
    reset()
    b = rig.pose.bones
    for side in "lr":
        S = side.upper()
        out_sign = ARM_OUT_L if S == "L" else ARM_OUT_R
        b[f"upper_arm.{S}"].rotation_euler = (ARM_FWD * p.get(f"arm_{side}", 0), 0, out_sign * p.get(f"out_{side}", 0.06))
        b[f"forearm.{S}"].rotation_euler = (ARM_FWD * p.get(f"elbow_{side}", 0.12), p.get(f"twist_{side}", 0), 0)
        b[f"hand.{S}"].rotation_euler = (ARM_FWD * p.get(f"wrist_{side}", 0), 0, 0)
        b[f"thigh.{S}"].rotation_euler = (LEG_FWD * p.get(f"thigh_{side}", 0), 0, 0)
        b[f"shin.{S}"].rotation_euler = (-LEG_FWD * p.get(f"knee_{side}", 0), 0, 0)
        b[f"foot.{S}"].rotation_euler = (LEG_FWD * p.get(f"foot_{side}", 0), 0, 0)
    # Upright bones: X nods forward, Y (along the bone) turns, Z tilts.
    b["spine"].rotation_euler = (SPINE_FWD * p.get("spine", 0), p.get("spine_turn", 0), 0)
    b["chest"].rotation_euler = (SPINE_FWD * p.get("chest", 0), p.get("chest_turn", 0), 0)
    b["neck"].rotation_euler = (SPINE_FWD * p.get("neck", 0), 0, 0)
    b["head"].rotation_euler = (SPINE_FWD * p.get("head", 0), p.get("head_turn", 0), p.get("head_tilt", 0))
    b["hips"].location = (0, p.get("hips_z", 0), 0)  # bone-local Y points up the body
    b["hips"].rotation_euler = (0, p.get("hips_turn", 0), 0)


def clip(name, frames, keys, loop=True):
    """keys: list of (frame, pose). The first pose is repeated at the end so
    the clip loops."""
    action = bpy.data.actions.new(name)
    action.use_fake_user = True
    rig.animation_data_create()
    rig.animation_data.action = action
    if loop and keys[-1][0] != frames:
        keys = keys + [(frames, keys[0][1])]
    for frame, pose in keys:
        apply_pose(pose)
        for pb in rig.pose.bones:
            pb.keyframe_insert("rotation_euler", frame=frame)
            if pb.name == "hips":
                pb.keyframe_insert("location", frame=frame)
    return action


SIT = dict(hips_z=-0.36, thigh_l=1.5, thigh_r=1.5, knee_l=1.45, knee_r=1.45, foot_l=-0.05, foot_r=-0.05)
STOOL = dict(hips_z=-0.25, thigh_l=1.25, thigh_r=1.25, knee_l=1.55, knee_r=1.55, foot_l=0.2, foot_r=0.2)


def merge(*dicts, **extra):
    out = {}
    for d in dicts:
        out.update(d)
    out.update(extra)
    return out


# Idle: breathing, a weight shift and a glance around.
clip("Idle", 96, [
    (1, P(spine=0.02, arm_l=0.04, arm_r=0.04, elbow_l=0.15, elbow_r=0.15, head_turn=0.0)),
    (24, P(spine=0.035, chest=0.015, arm_l=0.06, arm_r=0.03, elbow_l=0.18, elbow_r=0.14, head_turn=0.25, hips_turn=0.03)),
    (48, P(spine=0.02, arm_l=0.04, arm_r=0.05, elbow_l=0.15, elbow_r=0.17, head_turn=0.05, head=0.06)),
    (72, P(spine=0.035, chest=0.015, arm_l=0.03, arm_r=0.06, elbow_l=0.14, elbow_r=0.18, head_turn=-0.25, hips_turn=-0.03)),
])

# Walk: a 24-frame stride with arm swing, bounce and a little hip turn.
walk = []
for i, f in enumerate(range(1, 25, 3)):
    ph = i / 8 * 2 * math.pi
    s = math.sin(ph)
    walk.append((f, P(
        thigh_l=0.45 * s, thigh_r=-0.45 * s,
        knee_l=0.15 + 0.55 * max(0.0, -math.sin(ph - 0.6)), knee_r=0.15 + 0.55 * max(0.0, math.sin(ph - 0.6)),
        foot_l=-0.15 * s, foot_r=0.15 * s,
        arm_l=-0.38 * s, arm_r=0.38 * s, elbow_l=0.3 + 0.15 * max(0, -s), elbow_r=0.3 + 0.15 * max(0, s),
        spine=0.06, hips_z=-0.02 + 0.02 * abs(math.cos(ph)), hips_turn=0.08 * s, chest_turn=-0.1 * s, head=0.03,
    )))
clip("Walk", 25, walk)

# Sitting at a desk, typing.
type_keys = []
for i, f in enumerate(range(1, 25, 4)):
    j = 0.05 * math.sin(i * 2.1)
    type_keys.append((f, P(**SIT, spine=0.1, chest=0.04, arm_l=0.5 + j, arm_r=0.5 - j, elbow_l=1.4 - j, elbow_r=1.4 + j,
                          out_l=0.12, out_r=0.12, twist_l=-0.3, twist_r=0.3, wrist_l=-0.25, wrist_r=-0.25, head=0.12 + 0.02 * math.sin(i))))
clip("SitType", 25, type_keys)
clip("SitIdle", 96, [
    (1, P(**SIT, spine=-0.02, arm_l=0.35, arm_r=0.35, elbow_l=0.9, elbow_r=0.9, out_l=0.1, out_r=0.1, head=0.05)),
    (48, P(**SIT, spine=0.0, chest=-0.02, arm_l=0.38, arm_r=0.33, elbow_l=0.95, elbow_r=0.88, out_l=0.1, out_r=0.1, head=0.0, head_turn=0.25)),
])
clip("Calc", 24, [
    (1, P(**SIT, spine=0.15, chest=0.08, arm_l=0.5, arm_r=0.55, elbow_l=1.0, elbow_r=1.1, out_l=0.15, out_r=0.08, head=0.35, wrist_r=-0.3)),
    (6, P(**SIT, spine=0.15, chest=0.08, arm_l=0.5, arm_r=0.52, elbow_l=1.0, elbow_r=1.2, out_l=0.15, out_r=0.08, head=0.35, wrist_r=-0.05)),
    (12, P(**SIT, spine=0.15, chest=0.08, arm_l=0.5, arm_r=0.55, elbow_l=1.0, elbow_r=1.1, out_l=0.15, out_r=0.1, head=0.35, wrist_r=-0.3)),
    (18, P(**SIT, spine=0.15, chest=0.08, arm_l=0.5, arm_r=0.52, elbow_l=1.0, elbow_r=1.22, out_l=0.15, out_r=0.1, head=0.35, wrist_r=-0.05)),
])
# Drawing on a tilted drafting board from a stool.
draw = []
for i, f in enumerate(range(1, 49, 6)):
    a = i / 8 * 2 * math.pi
    draw.append((f, P(**STOOL, spine=0.2, chest=0.1, arm_r=0.85 + 0.1 * math.sin(a), elbow_r=0.75 + 0.15 * math.cos(a), out_r=0.15 + 0.08 * math.cos(a),
                      arm_l=0.55, elbow_l=0.9, out_l=0.15, head=0.35, head_turn=-0.05 * math.sin(a))))
clip("Draw", 49, draw)
# Writing a mind map on the whiteboard.
board = []
for i, f in enumerate(range(1, 49, 6)):
    a = i / 8 * 2 * math.pi
    board.append((f, P(arm_r=1.9 + 0.2 * math.sin(a), elbow_r=0.35 + 0.1 * math.cos(a * 2), out_r=0.25 + 0.2 * math.sin(a * 0.5),
                       arm_l=0.15, elbow_l=0.5, head=-0.1, head_turn=0.1 * math.sin(a * 0.5), spine=-0.03)))
clip("Board", 49, board)
# Directing across the planning table.
clip("Direct", 96, [
    (1, P(arm_r=1.2, elbow_r=0.25, out_r=0.2, arm_l=0.7, elbow_l=1.3, out_l=0.1, spine=0.08, head=0.15, head_turn=0.1)),
    (24, P(arm_r=1.35, elbow_r=0.15, out_r=-0.1, arm_l=0.7, elbow_l=1.3, out_l=0.1, spine=0.1, head=0.2, head_turn=-0.15, chest_turn=-0.1)),
    (48, P(arm_r=0.9, elbow_r=0.8, out_r=0.3, arm_l=0.7, elbow_l=1.3, out_l=0.1, spine=0.06, head=0.1, head_turn=0.2)),
    (72, P(arm_r=1.3, elbow_r=0.2, out_r=0.05, arm_l=0.7, elbow_l=1.3, out_l=0.1, spine=0.1, head=0.2, chest_turn=0.1)),
])
# On the phone: phone at the left ear, the right hand talking.
clip("Phone", 72, [
    (1, P(arm_l=1.25, elbow_l=2.45, out_l=0.55, twist_l=0.0, arm_r=0.5, elbow_r=0.9, out_r=0.1, head_tilt=0.15, head_turn=0.1, hips_turn=0.05)),
    (18, P(arm_l=1.25, elbow_l=2.45, out_l=0.55, twist_l=0.0, arm_r=0.75, elbow_r=0.6, out_r=0.25, head_tilt=0.2, head_turn=-0.15, hips_turn=-0.05)),
    (36, P(arm_l=1.25, elbow_l=2.45, out_l=0.55, twist_l=0.0, arm_r=0.35, elbow_r=1.1, out_r=0.05, head_tilt=0.12, head=0.1, hips_turn=0.0)),
    (54, P(arm_l=1.25, elbow_l=2.45, out_l=0.55, twist_l=0.0, arm_r=0.7, elbow_r=0.7, out_r=0.3, head_tilt=0.18, head_turn=0.2, hips_turn=0.06)),
])
# Waiting for an approval: hand up, waving.
clip("Wave", 24, [
    (1, P(arm_r=0.3, out_r=2.5, elbow_r=0.5, twist_r=0.0, arm_l=0.05, elbow_l=0.2, head=-0.12)),
    (7, P(arm_r=0.3, out_r=2.7, elbow_r=0.2, arm_l=0.05, elbow_l=0.2, head=-0.12, head_tilt=0.08)),
    (13, P(arm_r=0.3, out_r=2.5, elbow_r=0.5, arm_l=0.05, elbow_l=0.2, head=-0.12)),
    (19, P(arm_r=0.3, out_r=2.7, elbow_r=0.2, arm_l=0.05, elbow_l=0.2, head=-0.12, head_tilt=-0.08)),
])
# At the library: reaches up for a binder, then reads it.
clip("Fetch", 96, [
    (1, P(arm_r=2.4, elbow_r=0.2, out_r=0.1, arm_l=0.2, elbow_l=0.4, head=-0.3, spine=-0.05)),
    (30, P(arm_r=2.5, elbow_r=0.15, out_r=0.05, arm_l=0.25, elbow_l=0.5, head=-0.32, spine=-0.06)),
    (46, P(arm_r=0.8, elbow_r=1.4, out_r=0.1, arm_l=0.8, elbow_l=1.4, out_l=0.1, head=0.45, spine=0.05)),
    (80, P(arm_r=0.85, elbow_r=1.35, out_r=0.1, arm_l=0.8, elbow_l=1.45, out_l=0.1, head=0.5, head_turn=0.1, spine=0.06)),
])
# Relaxing on the sofa, coffee in hand.
clip("Lounge", 96, [
    (1, P(**SIT, spine=-0.25, chest=-0.05, arm_r=0.6, elbow_r=1.6, out_r=0.15, arm_l=0.2, elbow_l=0.6, out_l=0.35, head=0.1, head_turn=0.2)),
    (40, P(**SIT, spine=-0.25, chest=-0.05, arm_r=0.9, elbow_r=2.1, out_r=0.2, arm_l=0.2, elbow_l=0.6, out_l=0.35, head=-0.1, head_turn=0.0)),
    (56, P(**SIT, spine=-0.25, chest=-0.05, arm_r=0.6, elbow_r=1.6, out_r=0.15, arm_l=0.2, elbow_l=0.6, out_l=0.35, head=0.1, head_turn=-0.2)),
])
clip("Coffee", 96, [
    (1, P(arm_r=0.5, elbow_r=1.5, out_r=0.1, arm_l=0.05, elbow_l=0.2, head=0.05, head_turn=0.2, hips_turn=0.04)),
    (36, P(arm_r=0.8, elbow_r=2.15, out_r=0.15, arm_l=0.05, elbow_l=0.2, head=-0.15, hips_turn=0.0)),
    (52, P(arm_r=0.5, elbow_r=1.5, out_r=0.1, arm_l=0.05, elbow_l=0.2, head=0.05, head_turn=-0.25, hips_turn=-0.04)),
])
# Something failed: hand on the back of the head, shaking it.
clip("Upset", 48, [
    (1, P(arm_r=1.2, out_r=1.3, elbow_r=2.2, arm_l=0.2, elbow_l=0.4, head=0.2, head_turn=0.25, spine=0.08)),
    (12, P(arm_r=1.2, out_r=1.3, elbow_r=2.2, arm_l=0.2, elbow_l=0.4, head=0.25, head_turn=-0.25, spine=0.1)),
    (24, P(arm_r=1.2, out_r=1.3, elbow_r=2.2, arm_l=0.2, elbow_l=0.4, head=0.2, head_turn=0.25, spine=0.08)),
    (36, P(arm_r=1.2, out_r=1.3, elbow_r=2.2, arm_l=0.2, elbow_l=0.4, head=0.25, head_turn=-0.25, spine=0.1)),
])

# Report where the hands land when typing, for checking against desk height.
for name in ("SitType",):
    rig.animation_data.action = bpy.data.actions[name]
    scene.frame_set(1)
    print(name, "hand.L", tuple(round(c, 3) for c in world_of("hand.L")), "hips", tuple(round(c, 3) for c in world_of("hips", "head")))

rig.animation_data.action = bpy.data.actions["Idle"]
scene.frame_set(1)
reset()

bpy.ops.object.select_all(action="SELECT")
bpy.ops.export_scene.gltf(
    filepath=OUT, export_format="GLB", use_selection=True, export_animations=True,
    export_animation_mode="ACTIONS", export_apply=False, export_yup=True, export_skins=True,
    export_morph=False, export_force_sampling=True, export_frame_step=1, export_optimize_animation_size=True,
)
print("wrote", OUT)
# The exported body is about 43k triangles; twenty-odd skinned people at that
# size make the office lag. The shipped models/person.glb is simplified after
# export (body about 6.5k triangles, names, materials and clips kept):
#   npx gltfpack@0.22 -i person.glb -o person.glb -si 0.15 -kn -km -noq
