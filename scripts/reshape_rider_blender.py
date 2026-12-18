# SEND IT rider reshape (Blender, run with bpy): hood down, baggier hoodie and
# pants, wider shoulders, smaller head and boots. Input: recoloured Onirix GLB.
import bpy, bmesh, sys, math
from mathutils import Vector, Matrix
src, dst = sys.argv[-2], sys.argv[-1]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
body = max((o for o in bpy.data.objects if o.type == 'MESH'), key=lambda o: len(o.vertex_groups))
for o in bpy.data.objects:
    if o.type == 'MESH' and o is not body: bpy.data.objects.remove(o)
me = body.data
MW = body.matrix_world; MWi = MW.inverted()
gname = {g.index: g.name for g in body.vertex_groups}
def grp(prefix): return next(g for g in body.vertex_groups if g.name.startswith(prefix))
def bone(prefix): return next(b for b in arm.data.bones if b.name.startswith(prefix))
def bw(prefix, end='head'):
    b = bone(prefix); return arm.matrix_world @ (b.head_local if end == 'head' else b.tail_local)
# texel colour per vertex
tex = next(i for i in bpy.data.images if i.size[0] >= 1024)
W, H = tex.size; px = tex.pixels[:]
uvl = me.uv_layers.active.data
vcol = {}
for poly in me.polygons:
    for li in poly.loop_indices:
        u, v = uvl[li].uv
        i = (min(H - 1, int(v * H)) * W + min(W - 1, int(u * W))) * 4
        vcol.setdefault(me.loops[li].vertex_index, px[i:i + 3])
def kind(c):
    if c[0] > 0.3 and c[1] < 0.15: return 'red'
    if c[2] > 0.4 and c[2] > c[0]: return 'blue'
    if c[2] > c[0] and max(c) < 0.35: return 'navy'
    if max(c) < 0.2: return 'dark'
    return 'other'
def dom(v):
    gs = sorted(((g.weight, gname[g.group]) for g in v.groups), reverse=True)
    return gs[0][1] if gs else ''
world = [MW @ v.co for v in me.vertices]
K = [kind(vcol.get(v.index, (0, 0, 0))) for v in me.vertices]
D = [dom(v) for v in me.vertices]
height = max(p.z for p in world) - min(p.z for p in world)
print('height', height)
# ---- head measurements
headIdx = [i for i, d in enumerate(D) if d.startswith('spine.006')]
beanie = [world[i] for i in headIdx if K[i] == 'navy']
lens = [world[i] for i in headIdx if K[i] == 'blue']
bc = sum(beanie, Vector()) / len(beanie)
bR = max((p - bc).xy.length for p in beanie)
gogBottom = min(p.z for p in lens); gogFront = min(p.y for p in lens)  # front is -Y
hc = Vector((0, sum(p.y for p in beanie) / len(beanie), (gogBottom + max(p.z for p in beanie)) / 2 - 0.15 * bR))
print('beanie r', bR, 'head centre', hc, 'goggle bottom', gogBottom)
# ---- A. hood down: fold the hood onto the upper back
neckZ = bw('spine.004').z
chest = grp('spine.003')
hood = []
for i in headIdx:
    p = world[i]
    if K[i] != 'red': continue
    mask = p.y < hc.y - 0.25 * bR and p.z < gogBottom + 0.1 * bR  # face mask stays
    if not mask: hood.append(i)
backC = Vector((0, hc.y + 0.95 * bR, neckZ - 0.05 * bR))
for i in hood:
    p = world[i]; d = p - hc
    q = backC + Vector((d.x * 0.85, max(d.y, -0.2 * bR) * 0.45 + 0.1 * bR, d.z * 0.4))
    me.vertices[i].co = MWi @ q
    for g in list(me.vertices[i].groups): body.vertex_groups[g.group].remove([i])
    chest.add([i], 1.0, 'REPLACE')
print('hood verts folded', len(hood))
# ---- C/D. baggier hoodie, sleeves and pants
def seg_push(i, a, b, amount):
    p = MW @ me.vertices[i].co
    ab = b - a; t = max(0.0, min(1.0, (p - a).dot(ab) / ab.length_squared))
    c = a + ab * t; d = p - c
    me.vertices[i].co = MWi @ (c + d * amount(t))
torsoGroups = ('spine_24', 'spine.001', 'spine.002', 'spine.003', 'pelvis')
zTop = bw('spine.003', 'tail').z; zBot = min(world[i].z for i in range(len(world)) if D[i].startswith(torsoGroups) and K[i] == 'red')
hoodSet = set(hood)
for i in range(len(world)):
    if i in hoodSet: continue
    d, k = D[i], K[i]
    if k == 'red' and d.startswith(torsoGroups):
        p = MW @ me.vertices[i].co
        t = (zTop - p.z) / max(1e-6, zTop - zBot)  # 0 at chest, 1 at hem
        f = 1.12 + 0.16 * max(0, min(1, t))
        axis = Vector((0, hc.y * 0.3 + bw('spine.002').y * 0.7, p.z))
        r = p - axis; r.z = 0
        me.vertices[i].co = MWi @ (axis + r * f + Vector((0, 0, 0)))
    elif k == 'red' and d.startswith(('upper_arm', 'forearm')):
        side = d.split('_')[-2][-1] if False else ('L' if '.L' in d else 'R')
        a = bw('upper_arm.' + side); b = bw('forearm.' + side, 'tail')
        seg_push(i, a, b, lambda t: 1.14)
    elif d.startswith(('thigh', 'shin')) and k in ('dark', 'other', 'navy'):
        side = 'L' if '.L' in d else 'R'
        a = bw('thigh.' + side); b = bw('shin.' + side, 'tail')
        seg_push(i, a, b, lambda t: 1.22 + 0.22 * t)
# ---- B. balaclava head under the beanie (hood is down now)
bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=16, radius=bR * 0.84, location=hc + Vector((0, -0.04 * bR, -0.08 * bR)))
head = bpy.context.active_object
head.scale = (0.92, 0.98, 1.06)
bpy.ops.object.transform_apply(scale=True)
mat = bpy.data.materials.new('Balaclava'); mat.use_nodes = True
bsdf = mat.node_tree.nodes.get('Principled BSDF'); bsdf.inputs['Base Color'].default_value = (0.07, 0.072, 0.08, 1); bsdf.inputs['Roughness'].default_value = 0.9
head.data.materials.append(mat)
hg = head.vertex_groups.new(name=grp('spine.006').name); hg.add(list(range(len(head.data.vertices))), 1.0, 'REPLACE')
bpy.ops.object.select_all(action='DESELECT'); head.select_set(True); body.select_set(True)
bpy.context.view_layer.objects.active = body
bpy.ops.object.join()
# ---- pose changes baked in: smaller head, smaller boots, wider shoulders
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='POSE')
def pb(prefix): return next(b for b in arm.pose.bones if b.name.startswith(prefix))
pb('spine.006').scale = (0.88, 0.88, 0.86)
for s in ('L', 'R'): pb('foot.' + s).scale = (0.8, 0.8, 0.8)
bpy.context.view_layer.update()
out = height * 0.022  # move each arm out ~4 cm (shoulders match the stance)
for s, sg in (('L', 1), ('R', -1)):
    for name in ('upper_arm.' + s, 'hand.' + s):
        b = pb(name)
        dl = arm.matrix_world.inverted().to_3x3() @ Vector((sg * out, 0, 0))
        b.matrix = Matrix.Translation(dl) @ b.matrix
        bpy.context.view_layer.update()
bpy.ops.object.mode_set(mode='OBJECT')
mod = next(md for md in body.modifiers if md.type == 'ARMATURE')
bpy.context.view_layer.objects.active = body
name = mod.name
bpy.ops.object.modifier_copy(modifier=name)
bpy.ops.object.modifier_apply(modifier=name)
body.modifiers[-1].name = name
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='POSE')
bpy.ops.pose.select_all(action='SELECT')
bpy.ops.pose.armature_apply(selected=False)
bpy.ops.object.mode_set(mode='OBJECT')
bpy.ops.export_scene.gltf(filepath=dst, export_format='GLB', export_animations=False, export_yup=True)
print('exported', dst)
