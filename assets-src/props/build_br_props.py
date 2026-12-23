# Modela por script os objetos tipicamente brasileiros que não existem prontos com licença livre:
# mesa de plástico de bar, orelhão e estufa de salgados. Texturas: Poly Haven / ambientCG (CC0).
# Uso (da raiz do projeto):
#   /Applications/Blender.app/Contents/MacOS/Blender -b -P assets-src/props/build_br_props.py -- [preview]
# Saída: assets-src/props/out/*.glb (+ prévias PNG se "preview").
# Convenção: Blender Z para cima; a FRENTE do objeto aponta para -Y (vira +Z no three.js).
import bpy, bmesh, math, os, sys
from mathutils import Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
TEX = os.path.join(ROOT, 'client', 'public', 'textures')
OUT = os.path.join(ROOT, 'assets-src', 'props', 'out')
os.makedirs(OUT, exist_ok=True)
PREVIEW = 'preview' in sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else False


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


# ------------------------------------------------------------ materiais
def img(name):
    path = os.path.join(TEX, name + '.jpg')
    return bpy.data.images.load(path, check_existing=True)


def pbr(name, tex_id=None, color=(1, 1, 1, 1), rough=0.6, metal=0.0, alpha=1.0, emission=None, scale=1.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = color
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Metallic'].default_value = metal
    if tex_id:
        uv = nt.nodes.new('ShaderNodeTexCoord')
        mp = nt.nodes.new('ShaderNodeMapping')
        mp.inputs['Scale'].default_value = (scale, scale, scale)
        nt.links.new(uv.outputs['UV'], mp.inputs['Vector'])
        col = nt.nodes.new('ShaderNodeTexImage'); col.image = img(tex_id + '_diff')
        nt.links.new(mp.outputs['Vector'], col.inputs['Vector'])
        if color[:3] != (1, 1, 1):
            mix = nt.nodes.new('ShaderNodeMix'); mix.data_type = 'RGBA'; mix.blend_type = 'MULTIPLY'
            mix.inputs['Factor'].default_value = 1.0
            nt.links.new(col.outputs['Color'], mix.inputs['A'])
            mix.inputs['B'].default_value = color
            nt.links.new(mix.outputs['Result'], bsdf.inputs['Base Color'])
        else:
            nt.links.new(col.outputs['Color'], bsdf.inputs['Base Color'])
        rgh = nt.nodes.new('ShaderNodeTexImage'); rgh.image = img(tex_id + '_rough'); rgh.image.colorspace_settings.name = 'Non-Color'
        nt.links.new(mp.outputs['Vector'], rgh.inputs['Vector'])
        nt.links.new(rgh.outputs['Color'], bsdf.inputs['Roughness'])
        nor = nt.nodes.new('ShaderNodeTexImage'); nor.image = img(tex_id + '_nor'); nor.image.colorspace_settings.name = 'Non-Color'
        nm = nt.nodes.new('ShaderNodeNormalMap'); nm.inputs['Strength'].default_value = 0.6
        nt.links.new(mp.outputs['Vector'], nor.inputs['Vector'])
        nt.links.new(nor.outputs['Color'], nm.inputs['Color'])
        nt.links.new(nm.outputs['Normal'], bsdf.inputs['Normal'])
    if alpha < 1:
        bsdf.inputs['Alpha'].default_value = alpha
        m.surface_render_method = 'BLENDED'
    if emission:
        bsdf.inputs['Emission Color'].default_value = emission[0]
        bsdf.inputs['Emission Strength'].default_value = emission[1]
    return m


# ------------------------------------------------------------ utilidades de malha
def finish(obj, mat, bevel=0.0, segs=3, uv=True, smooth=True):
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    if bevel:
        b = obj.modifiers.new('bevel', 'BEVEL'); b.width = bevel; b.segments = segs; b.limit_method = 'ANGLE'
        bpy.ops.object.modifier_apply(modifier='bevel')
    if smooth:
        bpy.ops.object.shade_auto_smooth(angle=math.radians(40))
    if uv:
        bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
        bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.02)
        bpy.ops.object.mode_set(mode='OBJECT')
    obj.data.materials.append(mat)
    obj.select_set(False)
    return obj


def box(name, size, loc, mat, bevel=0.0, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=rot)
    o = bpy.context.active_object; o.name = name; o.scale = size
    bpy.ops.object.transform_apply(scale=True)
    return finish(o, mat, bevel)


def cyl(name, r1, r2, depth, loc, mat, verts=16, rot=(0, 0, 0), bevel=0.0):
    bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r1, radius2=r2, depth=depth, location=loc, rotation=rot)
    o = bpy.context.active_object; o.name = name
    return finish(o, mat, bevel)


def export(name):
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.join() if len(bpy.context.selected_objects) > 1 and False else None
    path = os.path.join(OUT, name + '.glb')
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=False, export_apply=True,
                              export_image_format='JPEG', export_yup=True)
    print('EXPORTOU', path)
    if PREVIEW:
        preview(name)


def preview(name):
    sc = bpy.context.scene
    objs = [o for o in sc.objects if o.type == 'MESH']
    lo = Vector((min(v[i] for o in objs for v in [o.matrix_world @ Vector(c) for c in o.bound_box]) for i in range(3)))
    hi = Vector((max(v[i] for o in objs for v in [o.matrix_world @ Vector(c) for c in o.bound_box]) for i in range(3)))
    c = (lo + hi) / 2; size = (hi - lo).length
    bpy.ops.object.camera_add(location=c + Vector((size * 0.9, -size * 1.3, size * 0.6)))
    cam = bpy.context.active_object
    cam.rotation_euler = (c - cam.location).to_track_quat('-Z', 'Y').to_euler()
    sc.camera = cam
    bpy.ops.object.light_add(type='AREA', location=c + Vector((size, -size, size * 1.5)))
    bpy.context.active_object.data.energy = 300 * size * size; bpy.context.active_object.data.size = size
    bpy.context.active_object.rotation_euler = (c - bpy.context.active_object.location).to_track_quat('-Z', 'Y').to_euler()
    world = bpy.data.worlds.new('w'); world.use_nodes = True
    world.node_tree.nodes['Background'].inputs['Color'].default_value = (0.55, 0.5, 0.45, 1)
    world.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.6
    sc.world = world
    sc.render.engine = 'BLENDER_EEVEE'
    sc.render.resolution_x = sc.render.resolution_y = 512
    sc.render.filepath = os.path.join(OUT, name + '_preview.png')
    bpy.ops.render.render(write_still=True)


# ------------------------------------------------------------ mesa de plástico de bar (70 x 70 cm)
def mesa():
    reset()
    plast = pbr('plastico', 'Plastic010', rough=0.55)  # branca: a cor vem do tint por instância
    S, H = 0.70, 0.73
    # tampo com borda levemente elevada (dá a cara de mesa de plástico injetado)
    box('tampo', (S, S, 0.025), (0, 0, H - 0.0125), plast, bevel=0.012)
    for i in range(4):
        a = i * math.pi / 2
        box(f'borda{i}', (S, 0.025, 0.035), (math.sin(a) * (S / 2 - 0.012), -math.cos(a) * (S / 2 - 0.012), H - 0.01), plast, bevel=0.008, rot=(0, 0, a))
    # saia por baixo do tampo
    for i in range(4):
        a = i * math.pi / 2
        box(f'saia{i}', (S - 0.1, 0.018, 0.07), (math.sin(a) * (S / 2 - 0.06), -math.cos(a) * (S / 2 - 0.06), H - 0.06), plast, bevel=0.006, rot=(0, 0, a))
    # pés afunilados e abertos para fora (empilháveis)
    for sx in (-1, 1):
        for sy in (-1, 1):
            x, y = sx * (S / 2 - 0.075), sy * (S / 2 - 0.075)
            cyl('pe', 0.026, 0.034, H - 0.02, (x * 1.06, y * 1.06, (H - 0.02) / 2), plast, verts=12,
                rot=(sy * math.radians(4), -sx * math.radians(4), 0), bevel=0.004)
            cyl('ponteira', 0.03, 0.028, 0.02, (x * 1.12, y * 1.12, 0.01), plast, verts=12)
    export('mesa_plastico_bar')


# ------------------------------------------------------------ orelhão
def orelhao():
    reset()
    laranja = pbr('casca', None, color=(0.93, 0.33, 0.04, 1), rough=0.32)  # fibra de vidro laranja, cor chapada
    metal = pbr('poste', 'PaintedMetal012', color=(0.55, 0.57, 0.6, 1), rough=0.6, metal=0.6)
    escuro = pbr('aparelho', 'PaintedMetal012', color=(0.12, 0.13, 0.15, 1), rough=0.5, metal=0.3)
    # casca em forma de ovo, aberta na frente (-Y) e embaixo
    bpy.ops.mesh.primitive_uv_sphere_add(segments=40, ring_count=24, radius=1, location=(0, 0, 0))
    shell = bpy.context.active_object; shell.name = 'casca'
    bm = bmesh.new(); bm.from_mesh(shell.data)
    kill = [f for f in bm.faces if (f.calc_center_median().z < -0.62) or (f.calc_center_median().y < -0.3 and f.calc_center_median().z < 0.35)]
    bmesh.ops.delete(bm, geom=kill, context='FACES')
    bm.to_mesh(shell.data); bm.free()
    shell.scale = (0.5, 0.48, 0.58)
    shell.location = (0, 0.04, 1.6)
    bpy.ops.object.transform_apply(scale=True, location=True)
    s = shell.modifiers.new('esp', 'SOLIDIFY'); s.thickness = 0.018; s.offset = -1
    bpy.context.view_layer.objects.active = shell; bpy.ops.object.modifier_apply(modifier='esp')
    finish(shell, laranja)
    # aro de acabamento na borda
    cyl('poste', 0.045, 0.045, 2.2, (0, 0.5, 1.1), metal, verts=16)
    box('braco', (0.08, 0.5, 0.06), (0, 0.27, 2.17), metal, bevel=0.01)
    box('base', (0.22, 0.22, 0.04), (0, 0.5, 0.02), metal, bevel=0.01)
    # aparelho telefônico
    box('telefone', (0.2, 0.1, 0.32), (0, 0.33, 1.45), escuro, bevel=0.015)
    box('teclado', (0.12, 0.02, 0.12), (0, 0.275, 1.4), metal, bevel=0.004)
    box('fone', (0.05, 0.05, 0.22), (0.12, 0.28, 1.51), escuro, bevel=0.02)
    export('orelhao')


# ------------------------------------------------------------ estufa de salgados
def estufa():
    reset()
    inox = pbr('inox', None, color=(0.8, 0.82, 0.84, 1), rough=0.28, metal=0.9)
    vidro = pbr('vidro', None, color=(0.9, 0.96, 1, 1), rough=0.02, alpha=0.07)
    luz = pbr('luz', None, color=(1, 0.8, 0.5, 1), emission=((1, 0.75, 0.45, 1), 4.0))
    massa = pbr('frito', None, color=(0.78, 0.43, 0.14, 1), rough=0.55)
    pastel = pbr('pastel', None, color=(0.9, 0.68, 0.32, 1), rough=0.45)
    W, D, H = 0.9, 0.5, 0.42
    box('base', (W, D, 0.06), (0, 0, 0.03), inox, bevel=0.01)
    box('teto', (W, D, 0.03), (0, 0, H), inox, bevel=0.008)
    box('bandeja', (W - 0.06, D - 0.06, 0.012), (0, 0, 0.07), inox)
    box('bandeja2', (W - 0.06, D - 0.06, 0.012), (0, 0.04, 0.23), inox)
    for sx in (-1, 1):
        for sy in (-1, 1):
            cyl('coluna', 0.012, 0.012, H - 0.06, (sx * (W / 2 - 0.012), sy * (D / 2 - 0.012), H / 2 + 0.01), inox, verts=8)
    box('vidro_frente', (W - 0.03, 0.006, H - 0.08), (0, -D / 2 + 0.01, H / 2 + 0.02), vidro, rot=(math.radians(-8), 0, 0))
    box('vidro_tras', (W - 0.03, 0.006, H - 0.08), (0, D / 2 - 0.01, H / 2 + 0.02), vidro)
    box('vidro_e', (0.006, D - 0.03, H - 0.08), (-W / 2 + 0.01, 0, H / 2 + 0.02), vidro)
    box('vidro_d', (0.006, D - 0.03, H - 0.08), (W / 2 - 0.01, 0, H / 2 + 0.02), vidro)
    box('lampada', (W - 0.1, 0.03, 0.012), (0, 0, H - 0.02), luz)
    # coxinhas: gota (esfera puxada para cima)
    for i in range(6):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=10, radius=0.034, location=(-0.32 + i * 0.12, -0.08 + (i % 2) * 0.1, 0.11))
        c = bpy.context.active_object
        for v in c.data.vertices:
            if v.co.z > 0:
                k = v.co.z / 0.034
                v.co.x *= 1 - 0.75 * k; v.co.y *= 1 - 0.75 * k; v.co.z *= 1.6
        finish(c, massa)
    # pastéis: meia-lua achatada na bandeja de cima
    for i in range(4):
        bpy.ops.mesh.primitive_cylinder_add(vertices=20, radius=0.07, depth=0.02, location=(-0.27 + i * 0.18, 0.06, 0.245))
        p = bpy.context.active_object
        bm = bmesh.new(); bm.from_mesh(p.data)
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.y < -0.005], context='VERTS')
        bm.to_mesh(p.data); bm.free()
        p.scale = (1, 1, 0.8)
        finish(p, pastel, bevel=0.006)
    export('estufa_salgados')


mesa()
orelhao()
estufa()
