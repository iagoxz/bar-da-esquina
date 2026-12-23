# Seu Zé: malha Tripo (400k) -> malha de jogo (~30k) com UV e texturas assadas (cor + oclusão + normais).
# Uso: blender -b -P bake_ze.py -- <entrada.glb> <saida_dir>
import bpy, sys, os, numpy as np
sys.path.insert(0, os.path.dirname(__file__))
import paint_ze

src, out = sys.argv[sys.argv.index('--') + 1:][:2]
os.makedirs(out, exist_ok=True)
RES = 2048
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
hi = next(o for o in bpy.data.objects if o.type == 'MESH')
hi.name = 'ze_hi'
paint_ze.paint(hi)

# ---------------- malha de jogo
lo = hi.copy(); lo.data = hi.data.copy(); lo.name = 'ze'
bpy.context.scene.collection.objects.link(lo)
dec = lo.modifiers.new('dec', 'DECIMATE'); dec.ratio = 0.075
bpy.context.view_layer.objects.active = lo
bpy.ops.object.modifier_apply(modifier='dec')
print('TRIS', sum(len(p.vertices) - 2 for p in lo.data.polygons))
for a in list(lo.data.color_attributes): lo.data.color_attributes.remove(a)
bpy.ops.object.select_all(action='DESELECT'); lo.select_set(True)
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=0.003)
bpy.ops.object.mode_set(mode='OBJECT')
bpy.ops.object.shade_smooth()

def img(name, color_space='sRGB'):
    im = bpy.data.images.new(name, RES, RES, alpha=False, float_buffer=False)
    im.colorspace_settings.name = color_space
    return im
base, ao, nrm = img('ze_base'), img('ze_ao', 'Non-Color'), img('ze_normal', 'Non-Color')

# material da malha alta: emissão da cor por vértice (para assar a cor pura)
mh = bpy.data.materials.new('hi'); mh.use_nodes = True; nt = mh.node_tree; nt.nodes.clear()
ca = nt.nodes.new('ShaderNodeVertexColor'); ca.layer_name = 'Col'
em = nt.nodes.new('ShaderNodeEmission'); o = nt.nodes.new('ShaderNodeOutputMaterial')
nt.links.new(ca.outputs[0], em.inputs[0]); nt.links.new(em.outputs[0], o.inputs[0])
hi.data.materials.clear(); hi.data.materials.append(mh)

# material da malha de jogo: textura alvo selecionada
ml = bpy.data.materials.new('ze'); ml.use_nodes = True; lt = ml.node_tree
bsdf = lt.nodes['Principled BSDF']
tb = lt.nodes.new('ShaderNodeTexImage'); tb.image = base
tn = lt.nodes.new('ShaderNodeTexImage'); tn.image = nrm
nm = lt.nodes.new('ShaderNodeNormalMap')
lt.links.new(tb.outputs[0], bsdf.inputs['Base Color'])
lt.links.new(tn.outputs[0], nm.inputs['Color']); lt.links.new(nm.outputs[0], bsdf.inputs['Normal'])
bsdf.inputs['Roughness'].default_value = 0.85
lo.data.materials.clear(); lo.data.materials.append(ml)

sc = bpy.context.scene
sc.render.engine = 'CYCLES'
prefs = bpy.context.preferences.addons['cycles'].preferences
try:
    prefs.compute_device_type = 'METAL'; prefs.get_devices()
    for d in prefs.devices: d.use = True
    sc.cycles.device = 'GPU'
except Exception as e: print('cpu', e)
bk = sc.render.bake
bk.use_selected_to_active = True; bk.cage_extrusion = 0.006; bk.max_ray_distance = 0.012; bk.margin = 8

def bake(kind, image, samples):
    lt.nodes.active = tb if image is not nrm else tn
    tb.image = image if image is not nrm else base
    sc.cycles.samples = samples
    bpy.ops.object.select_all(action='DESELECT'); hi.select_set(True); lo.select_set(True)
    bpy.context.view_layer.objects.active = lo
    bpy.ops.object.bake(type=kind)
    print('BAKED', kind)

bake('EMIT', base, 1)
bake('AO', ao, 48)
bake('NORMAL', nrm, 1)
tb.image = base

# cor final = cor × oclusão suave (dá volume ao cartoon sem luz assada demais)
b = np.array(base.pixels[:]).reshape(-1, 4); a = np.array(ao.pixels[:]).reshape(-1, 4)[:, :1]
b[:, :3] *= 0.6 + 0.4 * a
base.pixels[:] = b.ravel()
for im in (base, nrm):
    im.filepath_raw = os.path.join(out, im.name + '.png'); im.file_format = 'PNG'; im.save()

bpy.data.objects.remove(hi)
bpy.ops.object.select_all(action='DESELECT'); lo.select_set(True)
bpy.ops.export_scene.gltf(filepath=os.path.join(out, 'ze_textured.glb'), use_selection=True,
                          export_image_format='JPEG', export_jpeg_quality=88)
print('EXPORTED')
