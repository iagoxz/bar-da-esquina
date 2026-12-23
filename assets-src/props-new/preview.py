# blender -b -P preview.py -- <glb> <saida_prefixo> : renders EEVEE de frente e 3/4
import bpy, sys, math
glb, out = sys.argv[sys.argv.index('--') + 1:][:2]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=glb)
ob = next(o for o in bpy.data.objects if o.type == 'MESH'); d = ob.dimensions
sc = bpy.context.scene
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam; cam.data.lens = 60
sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); sc.collection.objects.link(sun)
sun.rotation_euler = (0.85, 0.2, 0.6); sun.data.energy = 3.2; sun.data.angle = 0.2
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
w.node_tree.nodes['Background'].inputs[0].default_value = (0.95, 0.82, 0.68, 1); w.node_tree.nodes['Background'].inputs[1].default_value = 0.8
eng = [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties['engine'].enum_items]
sc.render.engine = 'BLENDER_EEVEE' if 'BLENDER_EEVEE' in eng else 'BLENDER_EEVEE_NEXT'
sc.view_settings.view_transform = 'Standard'
sc.render.resolution_x, sc.render.resolution_y = 1200, 1000
r = max(d) * 3.1
for name, ang, el in [('front', 0, 12), ('34', 38, 30)]:
    a = math.radians(ang); e = math.radians(el)
    cam.location = (r * math.sin(a) * math.cos(e), -r * math.cos(a) * math.cos(e), d.z / 2 + r * math.sin(e))
    cam.rotation_euler = (math.radians(90) - e, 0, a)
    sc.render.filepath = f'{out}_{name}.png'; bpy.ops.render.render(write_still=True)
print('ok')
