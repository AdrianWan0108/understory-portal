"""Builds the AI Office person: one smooth, rigged body with skeletal animations.

Run with the Blender Python module (pip install bpy) or Blender itself:

    python3 desktop/ai-office/blender/person.py desktop/ai-office/renderer/models/person.glb

The body is a skin-modifier mesh smoothed with subdivision, weighted to a
small skeleton. Head, hair styles, eyes, nose and ears are separate meshes
tied to the head bone. Materials are named Skin, Shirt, Pants, Shoes, Hair and
Eyes so the office can colour each person. Every clip loops and is named after
the pose the office asks for (Idle, Walk, SitType, SitIdle, Draw, Board,
Direct, Phone, Calc, Wave, Fetch, Lounge, Coffee, Upset).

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

# ---------- skeleton ----------
BONES = [
    # name, head, tail, parent
    ("hips", (0, 0, 0.93), (0, 0, 1.05), None),
    ("spine", (0, 0, 1.05), (0, 0, 1.24), "hips"),
    ("chest", (0, 0, 1.24), (0, 0, 1.45), "spine"),
    ("neck", (0, 0, 1.45), (0, 0, 1.56), "chest"),
    ("head", (0, 0, 1.56), (0, 0, 1.8), "neck"),
]
for side, sx in (("L", 1), ("R", -1)):
    BONES += [
        (f"upper_arm.{side}", (0.19 * sx, 0, 1.41), (0.21 * sx, 0, 1.14), "chest"),
        (f"forearm.{side}", (0.21 * sx, 0, 1.14), (0.22 * sx, 0, 0.9), f"upper_arm.{side}"),
        (f"hand.{side}", (0.22 * sx, 0, 0.9), (0.22 * sx, -0.01, 0.78), f"forearm.{side}"),
        (f"thigh.{side}", (0.095 * sx, 0, 0.93), (0.095 * sx, 0, 0.5), "hips"),
        (f"shin.{side}", (0.095 * sx, 0, 0.5), (0.095 * sx, 0, 0.09), f"thigh.{side}"),
        (f"foot.{side}", (0.095 * sx, 0, 0.09), (0.095 * sx, -0.15, 0.03), f"shin.{side}"),
    ]

arm_data = bpy.data.armatures.new("Rig")
rig = bpy.data.objects.new("Person", arm_data)
scene.collection.objects.link(rig)
bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode="EDIT")
for name, head, tail, parent in BONES:
    bone = arm_data.edit_bones.new(name)
    bone.head, bone.tail = Vector(head), Vector(tail)
    bone.roll = 0
    if parent:
        bone.parent = arm_data.edit_bones[parent]
        bone.use_connect = (Vector(head) - arm_data.edit_bones[parent].tail).length < 1e-4
bpy.ops.object.mode_set(mode="OBJECT")

# ---------- body ----------
# A stick figure; the skin modifier gives it volume, subdivision smooths it.
V = {
    "crotch": ((0, 0.0, 0.83), (0.11, 0.085)), "pelvis": ((0, 0.0, 0.95), (0.145, 0.105)), "waist": ((0, 0.0, 1.08), (0.125, 0.09)),
    "chest": ((0, -0.005, 1.27), (0.165, 0.105)), "upper": ((0, 0.0, 1.39), (0.165, 0.095)),
    "neck": ((0, 0.0, 1.5), (0.052, 0.052)), "neck_top": ((0, 0.0, 1.6), (0.05, 0.05)),
}
for side, sx in (("L", 1), ("R", -1)):
    V.update({
        f"shoulder{side}": ((0.19 * sx, 0, 1.4), (0.062, 0.062)), f"elbow{side}": ((0.21 * sx, 0, 1.14), (0.046, 0.046)),
        f"wrist{side}": ((0.22 * sx, 0, 0.91), (0.036, 0.03)), f"hand{side}": ((0.22 * sx, -0.008, 0.8), (0.04, 0.022)),
        f"hip{side}": ((0.088 * sx, 0, 0.97), (0.09, 0.087)), f"knee{side}": ((0.095 * sx, 0, 0.5), (0.058, 0.06)),
        f"ankle{side}": ((0.095 * sx, 0, 0.1), (0.042, 0.042)), f"toe{side}": ((0.095 * sx, -0.13, 0.035), (0.045, 0.03)),
    })
EDGES = [("pelvis", "crotch"), ("pelvis", "waist"), ("waist", "chest"), ("chest", "upper"), ("upper", "neck"), ("neck", "neck_top")]
for side in "LR":
    EDGES += [("upper", f"shoulder{side}"), (f"shoulder{side}", f"elbow{side}"), (f"elbow{side}", f"wrist{side}"), (f"wrist{side}", f"hand{side}"),
              ("pelvis", f"hip{side}"), (f"hip{side}", f"knee{side}"), (f"knee{side}", f"ankle{side}"), (f"ankle{side}", f"toe{side}")]
bone_segments = {name: (Vector(h), Vector(t)) for name, h, t, _ in BONES}


def seg_distance(p, a, b):
    ab = b - a
    t = max(0.0, min(1.0, (p - a).dot(ab) / ab.length_squared))
    return (a + ab * t - p).length, t


def skin_piece(name, point_names, edges, family, clothing):
    """One part of the body (torso, an arm, a leg) as a smooth skin mesh,
    weighted only to the bones of that part, so an arm hanging by the hip
    never drags the hip with it. Parts overlap where they meet."""
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([V[n][0] for n in point_names], [(point_names.index(a), point_names.index(b)) for a, b in edges], [])
    obj = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(obj)
    mod = obj.modifiers.new("skin", "SKIN")
    mod.use_smooth_shade = True
    for i, n in enumerate(point_names):
        mesh.skin_vertices[0].data[i].radius = V[n][1]
    mesh.skin_vertices[0].data[0].use_root = True
    obj.modifiers.new("sub", "SUBSURF").levels = 2
    depsgraph = bpy.context.evaluated_depsgraph_get()
    smooth = bpy.data.meshes.new_from_object(obj.evaluated_get(depsgraph))
    obj.modifiers.clear()
    obj.data = smooth
    groups = {bone: obj.vertex_groups.new(name=bone) for bone in family}
    dominant = {}
    for v in smooth.vertices:
        scored = sorted((seg_distance(v.co, *bone_segments[bone])[0], bone) for bone in family)[:2]
        weights = [(1 / max(d, 0.004) ** 5, bone) for d, bone in scored]
        total = sum(w for w, _ in weights)
        for w, bone in weights:
            groups[bone].add([v.index], w / total, "REPLACE")
        dominant[v.index] = scored[0][1]
    for kind in ("Skin", "Shirt", "Pants", "Shoes"):
        smooth.materials.append(MATS[kind])
    order = {kind: i for i, kind in enumerate(("Skin", "Shirt", "Pants", "Shoes"))}
    for poly in smooth.polygons:
        bones = [dominant[i] for i in poly.vertices]
        poly.material_index = order[clothing(poly.center, max(set(bones), key=bones.count))]
        poly.use_smooth = True
    return obj


def torso_clothes(c, bone):
    if c.z > 1.47:
        return "Skin"
    return "Pants" if c.z < 0.99 else "Shirt"


def arm_clothes(c, bone):
    return "Skin" if bone.startswith("hand") or (bone.startswith("forearm") and c.z < 0.95) else "Shirt"


def leg_clothes(c, bone):
    return "Shoes" if bone.startswith("foot") or c.z < 0.075 else "Pants"


pieces = [skin_piece("Torso", ["pelvis", "crotch", "waist", "chest", "upper", "neck", "neck_top", "shoulderL", "shoulderR"],
                     [("pelvis", "crotch"), ("pelvis", "waist"), ("waist", "chest"), ("chest", "upper"), ("upper", "neck"), ("neck", "neck_top"), ("upper", "shoulderL"), ("upper", "shoulderR")],
                     ["hips", "spine", "chest", "neck", "upper_arm.L", "upper_arm.R", "thigh.L", "thigh.R"], torso_clothes)]
for side in "LR":
    pieces.append(skin_piece(f"Arm{side}", [f"shoulder{side}", f"elbow{side}", f"wrist{side}", f"hand{side}"],
                             [(f"shoulder{side}", f"elbow{side}"), (f"elbow{side}", f"wrist{side}"), (f"wrist{side}", f"hand{side}")],
                             [f"upper_arm.{side}", f"forearm.{side}", f"hand.{side}", "chest"], arm_clothes))
    pieces.append(skin_piece(f"Leg{side}", [f"hip{side}", f"knee{side}", f"ankle{side}", f"toe{side}"],
                             [(f"hip{side}", f"knee{side}"), (f"knee{side}", f"ankle{side}"), (f"ankle{side}", f"toe{side}")],
                             [f"thigh.{side}", f"shin.{side}", f"foot.{side}", "hips"], leg_clothes))
bpy.ops.object.select_all(action="DESELECT")
for obj in pieces:
    obj.select_set(True)
bpy.context.view_layer.objects.active = pieces[0]
bpy.ops.object.join()
body = pieces[0]
body.name = "Body"


def rigid(obj, bone):
    obj.vertex_groups.new(name=bone).add([v.index for v in obj.data.vertices], 1.0, "REPLACE")


def sphere(name, radius, location, scale=(1, 1, 1), mat="Skin", segments=32, rings=20):
    mesh = bpy.data.meshes.new(name)
    import bmesh
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segments, v_segments=rings, radius=radius)
    for v in bm.verts:
        v.co = Vector((v.co.x * scale[0], v.co.y * scale[1], v.co.z * scale[2])) + Vector(location)
    bm.to_mesh(mesh)
    bm.free()
    for poly in mesh.polygons:
        poly.use_smooth = True
    mesh.materials.append(MATS[mat])
    obj = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(obj)
    return obj


HEAD_C = Vector((0, -0.005, 1.69))
parts = [body]
head = sphere("Head", 0.112, HEAD_C, (0.9, 0.98, 1.08))
jaw = sphere("Jaw", 0.08, HEAD_C + Vector((0, -0.03, -0.055)), (0.95, 0.9, 0.8))
nose = sphere("Nose", 0.017, HEAD_C + Vector((0, -0.107, -0.012)), (1, 1.1, 1.2), segments=12, rings=8)
eyes = [sphere(f"Eye{s}", 0.013, HEAD_C + Vector((0.037 * s, -0.098, 0.012)), mat="Eyes", segments=12, rings=8) for s in (1, -1)]
brows = [sphere(f"Brow{s}", 0.02, HEAD_C + Vector((0.038 * s, -0.1, 0.04)), (1.2, 0.35, 0.3), mat="Hair", segments=12, rings=8) for s in (1, -1)]
ears = [sphere(f"Ear{s}", 0.024, HEAD_C + Vector((0.1 * s, 0.005, 0)), (0.45, 0.8, 1.1), segments=12, rings=8) for s in (1, -1)]
for obj in [head, jaw, nose, *eyes, *brows, *ears]:
    rigid(obj, "head")
    parts.append(obj)


def hair_cap(name, back_drop=0.0):
    import bmesh
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=36, v_segments=24, radius=0.121)
    keep = []
    for v in bm.verts:
        p = Vector((v.co.x * 0.94, v.co.y * 1.02, v.co.z * 1.08))
        # Hairline: high at the forehead, lower at the sides and the back.
        front = max(0.0, -p.y / 0.121)
        limit = 0.03 * front - 0.02 - back_drop * max(0.0, p.y / 0.121)
        v.co = p + HEAD_C + Vector((0, 0.004, 0.006))
        keep.append(v.co.z - HEAD_C.z > limit)
    bmesh.ops.delete(bm, geom=[v for v, k in zip(bm.verts, keep) if not k], context="VERTS")
    bm.to_mesh(mesh)
    bm.free()
    for poly in mesh.polygons:
        poly.use_smooth = True
    mesh.materials.append(MATS["Hair"])
    obj = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(obj)
    sol = obj.modifiers.new("thick", "SOLIDIFY")
    sol.thickness = 0.012
    sol.offset = 1
    return obj


hair_short = hair_cap("Hair_short", 0.06)
hair_long = hair_cap("Hair_long", 0.09)
long_back = sphere("Hair_long_back", 0.1, HEAD_C + Vector((0, 0.045, -0.1)), (1.08, 0.55, 1.5), mat="Hair")
hair_bun = hair_cap("Hair_bun", 0.07)
bun = sphere("Hair_bun_knot", 0.05, HEAD_C + Vector((0, 0.09, 0.07)), mat="Hair", segments=20, rings=14)


def join(target, others):
    for obj in others:
        obj.select_set(True)
    target.select_set(True)
    bpy.context.view_layer.objects.active = target
    bpy.ops.object.join()


def apply_modifiers(obj):
    depsgraph = bpy.context.evaluated_depsgraph_get()
    mesh = bpy.data.meshes.new_from_object(obj.evaluated_get(depsgraph))
    obj.modifiers.clear()
    obj.data = mesh


for obj in (hair_short, hair_long, hair_bun):
    apply_modifiers(obj)
bpy.ops.object.select_all(action="DESELECT")
join(hair_long, [long_back])
bpy.ops.object.select_all(action="DESELECT")
join(hair_bun, [bun])
for obj in (hair_short, hair_long, hair_bun):
    rigid(obj, "head")
    parts.append(obj)

# The face pieces become one mesh; each hair style stays its own mesh.
bpy.ops.object.select_all(action="DESELECT")
join(head, [jaw, nose, *eyes, *brows, *ears])
parts = [body, head, hair_short, hair_long, hair_bun]
for obj in parts:
    obj.parent = rig
    mod = obj.modifiers.new("rig", "ARMATURE")
    mod.object = rig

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
