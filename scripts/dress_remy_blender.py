"""
Dress Mixamo "Remy" as SEND IT's snowboarder (headless Blender / bpy).

Input : Remy.fbx straight from Mixamo (T-pose, with skin)
Output: public/assets/rider/remy_rider.glb

Every clothing layer is cut from Remy's own skinned meshes and pushed out
along the normals, so it keeps his skin weights and bends with him:
  - baggy jacket = his T-shirt + long sleeves made from his arms
  - baggy snow pants = his pants + lower legs, down to the boots
  - boots = his shoes, bulked up; gloves = his hands
  - knit beanie and goggles made from his head (hair removed)
Usage: python3 dress_remy_blender.py Remy.fbx out.glb
"""
import sys, bpy, bmesh
from mathutils import Vector

src, out = sys.argv[-2], sys.argv[-1]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=src)
arm = [o for o in bpy.data.objects if o.type == 'ARMATURE'][0]
M = {o.name: o for o in bpy.data.objects if o.type == 'MESH'}
def bone(n): return arm.matrix_world @ arm.pose.bones['mixamorig:' + n].head
H = bone('Head'); HAND_X = abs(bone('LeftHand').x); FOOT_Z = bone('LeftFoot').z
U = (bone('Head').z - FOOT_Z) / 1.6  # scene units per metre (approx; head-to-ankle ~1.6 m)
print('units per metre', U)

def mat(name, color, rough=0.8, metal=0.0, normal_img=None):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    if normal_img:
        t = m.node_tree.nodes.new('ShaderNodeTexImage'); t.image = bpy.data.images[normal_img]
        t.image.colorspace_settings.name = 'Non-Color'
        n = m.node_tree.nodes.new('ShaderNodeNormalMap')
        m.node_tree.links.new(t.outputs['Color'], n.inputs['Color'])
        m.node_tree.links.new(n.outputs['Normal'], b.inputs['Normal'])
    return m

JACKET = mat('Jacket', (0.55, 0.035, 0.04), 0.85, normal_img='Remy_Top_Normal')
SLEEVE = mat('Sleeve', (0.55, 0.035, 0.04), 0.85)
PANTS = mat('Pants', (0.018, 0.019, 0.022), 0.9, normal_img='Remy_Bottom_Normal')
PANTLEG = mat('PantLeg', (0.018, 0.019, 0.022), 0.9)
BOOT = mat('Boot', (0.03, 0.03, 0.035), 0.6, normal_img='Remy_Shoes_Normal')
GLOVE = mat('Glove', (0.02, 0.02, 0.022), 0.7)
BEANIE = mat('Beanie', (0.03, 0.05, 0.13), 0.95)
LENS = mat('GoggleLens', (0.9, 0.35, 0.05), 0.08, 0.9)
STRAP = mat('GoggleStrap', (0.02, 0.02, 0.02), 0.6)

def piece(srcname, name, keep, push, material, per_vertex_push=None):
    """Copy faces of `srcname` whose centre passes keep(p), push out along normals, give it `material`."""
    o = M[srcname]
    c = o.copy(); c.data = o.data.copy(); c.name = name
    bpy.context.collection.objects.link(c)
    mw = c.matrix_world; s = mw.to_scale()[0]
    bm = bmesh.new(); bm.from_mesh(c.data)
    dead = [f for f in bm.faces if not keep(mw @ f.calc_center_median())]
    bmesh.ops.delete(bm, geom=dead, context='FACES')
    bm.normal_update()
    for v in bm.verts:
        d = per_vertex_push(mw @ v.co) if per_vertex_push else push
        v.co += v.normal * (d * U / s)
    bm.to_mesh(c.data); bm.free()
    c.data.materials.clear(); c.data.materials.append(material)
    return c

# Torso hoodie: the T-shirt, loose (about 4.5 cm off the body, a bit more lower down).
piece('Tops', 'Jacket', lambda p: True, 0, JACKET, lambda p: 0.04 + 0.025 * max(0, (bone('Spine2').z - p.z) / (bone('Spine2').z - bone('Hips').z)))
# Long sleeves to the wrist, from his arms.
piece('Body', 'Sleeves', lambda p: p.z > bone('Neck').z - 0.45 * U and 0.17 * U < abs(p.x) < HAND_X - 0.02 * U, 0.035, SLEEVE)
# Gloves.
piece('Body', 'Gloves', lambda p: abs(p.x) >= HAND_X - 0.03 * U, 0.012, GLOVE)
# Baggy pants: his pants plus his lower legs, wide and straight down to the boots.
piece('Bottoms', 'Pants', lambda p: True, 0.045, PANTS)
piece('Body', 'PantLegs', lambda p: FOOT_Z + 0.04 * U < p.z < bone('LeftLeg').z + 0.12 * U, 0.075, PANTLEG)
# Snowboard boots: his shoes, bulked up.
piece('Shoes', 'Boots', lambda p: True, 0.018, BOOT)
# Beanie over the skull, sitting lower at the back.
head_front = min((M['Eyes'].matrix_world @ v.co).y for v in M['Eyes'].data.vertices)  # Remy faces -Y
brow = H.z + 0.11 * U
def on_skull(p):
    back = max(0.0, (p.y - H.y)) / (0.1 * U)  # 0 at the face, ~1 at the back of the head
    return p.z > brow - 0.04 * U * min(1, back) and p.z > H.z - 0.02 * U
piece('Body', 'Beanie', on_skull, 0.014, BEANIE)
# Goggles on the brow: lens at the front, strap around the back.
band = lambda p: brow - 0.06 * U < p.z < brow + 0.005 * U
piece('Body', 'GoggleLens', lambda p: band(p) and p.y < H.y - 0.03 * U, 0.022, LENS)
piece('Body', 'GoggleStrap', lambda p: band(p) and p.y >= H.y - 0.03 * U, 0.02, STRAP)

# Out with his street clothes and hair.
for n in ('Tops', 'Bottoms', 'Shoes', 'Hair'):
    bpy.data.objects.remove(M[n])
# Smaller textures for phones.
for im in bpy.data.images:
    if im.size[0] > 1024: im.scale(1024, 1024)
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_animations=False,
                          export_image_format='JPEG', export_jpeg_quality=82)
print('wrote', out)
