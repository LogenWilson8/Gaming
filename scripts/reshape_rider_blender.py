import bpy, sys
src, dst = sys.argv[-2], sys.argv[-1]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
meshes = [o for o in bpy.data.objects if o.type == 'MESH']
print('armature', arm.name, 'meshes', [m.name for m in meshes])
print([b.name for b in arm.pose.bones])
def pb(prefix):
    return next(b for b in arm.pose.bones if b.name.replace('.', '').startswith(prefix))
# Real proportions: a rounder, smaller head (with hood and beanie) and boots that fit the board.
pb('spine005').scale = (0.84, 0.72, 0.84)
pb('spine004').scale = (0.95, 0.9, 0.95)
for side in ('L', 'R'):
    pb('foot' + side).scale = (0.8, 0.8, 0.8)
bpy.context.view_layer.update()
# Bake the reshaped pose into the mesh, then make it the new rest pose.
bpy.context.view_layer.objects.active = arm
for m in meshes:
    mod = next((md for md in m.modifiers if md.type == 'ARMATURE'), None)
    if not mod: continue
    bpy.context.view_layer.objects.active = m
    name = mod.name
    bpy.ops.object.modifier_copy(modifier=name)
    bpy.ops.object.modifier_apply(modifier=name)
    m.modifiers[-1].name = name
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='POSE')
bpy.ops.pose.select_all(action='SELECT')
bpy.ops.pose.armature_apply(selected=False)
bpy.ops.object.mode_set(mode='OBJECT')
bpy.ops.export_scene.gltf(filepath=dst, export_format='GLB', export_animations=False, export_yup=True)
print('exported', dst)
