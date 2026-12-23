# blender -b -P preview_glb.py -- in.glb action out.png : renderiza um quadro do GLB com a ação pedida
import bpy, sys, math
args = sys.argv[sys.argv.index('--') + 1:]
glb, action, out = args[:3]
frac = float(args[3]) if len(args) > 3 else 0.0
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=glb)
arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
arm.animation_data_create()
for t in arm.animation_data.nla_tracks: t.mute = True
arm.animation_data.action = bpy.data.actions[action]
sc = bpy.context.scene
fr = bpy.data.actions[action].frame_range
sc.frame_set(int(fr[0] + 10 + (fr[1] - fr[0] - 10) * frac))
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam)
cam.location = (0.6, -3.6, 1.15); cam.rotation_euler = (math.radians(86), 0, math.radians(9)); sc.camera = cam
sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); sc.collection.objects.link(sun)
sun.rotation_euler = (0.7, 0.2, 0.3)
sc.render.engine = 'BLENDER_EEVEE' if 'BLENDER_EEVEE' in [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties['engine'].enum_items] else 'BLENDER_EEVEE_NEXT'
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
w.node_tree.nodes['Background'].inputs[0].default_value = (0.9, 0.75, 0.6, 1); w.node_tree.nodes['Background'].inputs[1].default_value = 0.8
sun.data.energy = 3
sc.render.resolution_x, sc.render.resolution_y = 400, 500
sc.render.filepath = out
bpy.ops.render.render(write_still=True)
