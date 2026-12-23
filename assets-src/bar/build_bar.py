# Constrói o bar inteiro no Blender, pré-calcula a iluminação (lightmaps no Cycles) e exporta para o jogo.
# Uso (da raiz do projeto):
#   /Applications/Blender.app/Contents/MacOS/Blender -b -P assets-src/bar/build_bar.py -- [rapido] [salvar]
#     rapido: poucas amostras (para iterar);  salvar: grava também assets-src/bar/bar.blend para inspeção
# Entradas: assets-src/bar/layout.json (npx tsx assets-src/bar/export_layout.ts), texturas CC0 já baixadas.
# Saídas (client/public/models/bar/): bar.glb, lm_<grupo>.png (lightmaps), env.hdr (retrato 360°), bar.json.
# Convenção: coordenadas do jogo (three.js, Y para cima) → Blender (x, -z, y).
import bpy, bmesh, json, math, os, sys, random
from mathutils import Vector
import numpy as np

ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
FAST = 'rapido' in ARGS
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
LAYOUT = json.load(open(os.path.join(ROOT, 'assets-src', 'bar', 'layout.json')))
TEX = os.path.join(ROOT, 'client', 'public', 'textures')
PH = os.path.join(ROOT, 'assets-src', 'props', 'polyhaven')
ACG = os.path.join(ROOT, 'assets-src', 'props', 'ambientcg')
BRP = os.path.join(ROOT, 'assets-src', 'props', 'out')
NEW = os.path.join(ROOT, 'assets-src', 'props-new', 'out')  # móveis texturizados (Tripo -> texture_prop.py)
OUT = os.path.join(ROOT, 'client', 'public', 'models', 'bar')
GEN = os.path.join(ROOT, 'assets-src', 'bar', 'gen')
os.makedirs(OUT, exist_ok=True)
os.makedirs(GEN, exist_ok=True)
random.seed(7)

R = LAYOUT['ROOM']
H = R['h']


def V(x, y, z):
    return Vector((x, -z, y))


# ====================================================================== cena
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = 'CYCLES'
try:
    prefs = bpy.context.preferences.addons['cycles'].preferences
    prefs.compute_device_type = 'METAL'
    prefs.get_devices()
    for d in prefs.devices:
        d.use = True
    sc.cycles.device = 'GPU'
except Exception as e:  # noqa
    print('GPU indisponível, usando CPU', e)
sc.cycles.samples = 32 if FAST else 160
sc.view_settings.view_transform = 'Standard'

COLS = {}


def col(name):
    if name not in COLS:
        c = bpy.data.collections.new(name)
        sc.collection.children.link(c)
        COLS[name] = c
    return COLS[name]


def put(obj, group):
    for c in list(obj.users_collection):
        c.objects.unlink(obj)
    col(group).objects.link(obj)
    return obj


# ====================================================================== texturas geradas (numpy)
def save_png(name, arr, noncolor=False):
    h, w = arr.shape[:2]
    if arr.shape[2] == 3:
        arr = np.concatenate([arr, np.ones((h, w, 1), np.float32)], axis=2)
    img = bpy.data.images.new(name, w, h, alpha=True)
    if noncolor:
        img.colorspace_settings.name = 'Non-Color'
    img.pixels.foreach_set(np.ascontiguousarray(arr[::-1]).astype(np.float32).ravel())
    path = os.path.join(GEN, name + '.png')
    img.filepath_raw = path
    img.file_format = 'PNG'
    img.save()
    return path


def height_to_normal(hm, strength):
    gy, gx = np.gradient(hm)
    n = np.dstack([-gx * strength, gy * strength, np.ones_like(hm)])
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    return (n * 0.5 + 0.5).astype(np.float32)


def tile_noise(size, cells, seed):
    """Ruído de valor periódico (emenda sem costura), interpolação suave; 0..1."""
    rng = np.random.default_rng(seed)
    g = rng.random((cells, cells)).astype(np.float32)
    t = np.arange(size, dtype=np.float32) / size * cells
    i0 = np.floor(t).astype(int) % cells
    i1 = (i0 + 1) % cells
    f = t - np.floor(t)
    f = f * f * (3 - 2 * f)
    rows = g[i0] * (1 - f)[:, None] + g[i1] * f[:, None]
    return rows[:, i0] * (1 - f)[None, :] + rows[:, i1] * f[None, :]


def fbm(size, base, octaves, seed):
    acc, amp, tot = np.zeros((size, size), np.float32), 1.0, 0.0
    for o in range(octaves):
        acc += tile_noise(size, base * 2 ** o, seed + o) * amp
        tot += amp
        amp *= 0.5
    return acc / tot


def gen_octagon_floor(size=2048, tiles=8):
    """Ladrilho cerâmico antigo octogonal com tozetinho vermelho: 1 textura = 2 m (8 peças de 25 cm).
    Envelhecido: tom por peça, bordas boleadas e lascadas, rejunte sujo, manchas e trilha de desgaste."""
    y, x = np.mgrid[0:size, 0:size].astype(np.float32) / size * tiles
    u, v = (x % 1) - 0.5, (y % 1) - 0.5
    g, c = 0.014, 0.29  # rejunte (fração da peça) e corte do canto do octógono
    d_sq = 0.5 - g - np.maximum(np.abs(u), np.abs(v))           # distância à borda reta (>0 dentro)
    d_oc = (1 - c - g * 1.41 - (np.abs(u) + np.abs(v))) * 0.707   # distância ao corte do canto
    d_tile = np.minimum(d_sq, d_oc)
    cu, cv = ((x + 0.5) % 1) - 0.5, ((y + 0.5) % 1) - 0.5
    d_dot = (c - g * 1.41 - (np.abs(cu) + np.abs(cv))) * 0.707
    tile, dot = d_tile > 0, d_dot > 0
    rng = np.random.default_rng(3)
    ti = (np.floor(x).astype(int) % tiles, np.floor(y).astype(int) % tiles)
    shade = rng.normal(0, 0.035, (tiles, tiles)).astype(np.float32)[ti[1], ti[0]]
    warm = rng.normal(0, 0.02, (tiles, tiles)).astype(np.float32)[ti[1], ti[0]]
    # manchas e sujeira (baixa frequência) e poros (alta)
    stain = fbm(size, 4, 5, 11)
    grime = np.clip((stain - 0.5) * 2.2, 0, 1)
    pores = fbm(size, 64, 3, 21)
    # lascas: pontos aleatórios perto das bordas
    chips_n = fbm(size, 48, 2, 31)
    chips = tile & (d_tile < 0.035) & (chips_n > 0.68)
    cream = np.array([0.80, 0.73, 0.60], np.float32)
    cream = cream * (1 + shade)[..., None] + np.array([1, 0.2, -0.6], np.float32) * warm[..., None] * 0.5
    red = np.array([0.42, 0.13, 0.08], np.float32) * (1 + shade * 0.6)[..., None]
    grout = np.array([0.36, 0.32, 0.27], np.float32) * (0.75 + 0.4 * pores)[..., None]
    color = np.where(tile[..., None], cream, grout)
    color = np.where(dot[..., None], red, color)
    color = np.where(chips[..., None], color * 0.8 + np.array([0.08, 0.07, 0.06], np.float32), color)
    # sujeira acumula no rejunte e nas bordas; manchas espalhadas
    edge = np.clip(1 - np.maximum(d_tile, d_dot) / 0.05, 0, 1)
    color *= (1 - 0.22 * grime[..., None]) * (1 - 0.12 * edge[..., None])
    color = np.clip(color * (0.96 + 0.08 * pores[..., None]), 0, 1)
    # relevo: borda boleada (arredonda em ~6 mm), rejunte rebaixado, lascas afundadas
    bevel = np.clip(np.maximum(d_tile, d_dot) / 0.025, 0, 1)
    hm = np.where(tile | dot, np.sqrt(bevel), 0.0).astype(np.float32)
    hm -= chips * 0.35
    hm += (pores - 0.5) * 0.02
    # brilho: cerâmica encerada, mais fosca onde suja e no rejunte, polida na trilha de passagem
    wear = tile_noise(size, 2, 41)
    rough = np.where(tile | dot, 0.22 + 0.25 * grime + 0.12 * (1 - wear) + 0.08 * pores, 0.9)
    rough = np.where(chips, 0.75, rough).astype(np.float32)
    return (save_png('piso_octogonal_diff', color.astype(np.float32)),
            save_png('piso_octogonal_nor', height_to_normal(hm, 6.0), True),
            save_png('piso_octogonal_rough', np.dstack([rough] * 3), True))


def gen_calcada(size=1024):
    """Pedra portuguesa em ondas (preto e branco): 1 textura = 2 m."""
    y, x = np.mgrid[0:size, 0:size].astype(np.float32) / size
    wave = np.sin((y * 2 + np.sin(x * 2 * np.pi) * 0.18) * 2 * np.pi * 2)
    black = wave > 0.35
    rng = np.random.default_rng(9)
    # pedrinhas: grade irregular
    cells = 90
    gx, gy = (x * cells + rng.normal(0, 0.0, x.shape)), (y * cells)
    edge = (np.minimum(gx % 1, 1 - gx % 1) < 0.08) | (np.minimum(gy % 1, 1 - gy % 1) < 0.08)
    base = np.where(black[..., None], np.array([0.14, 0.14, 0.15], np.float32), np.array([0.83, 0.81, 0.76], np.float32))
    stone_tint = rng.normal(0, 0.04, (cells, cells, 1)).astype(np.float32)
    base = base + stone_tint[(gy.astype(int) % cells), (gx.astype(int) % cells)]
    base = np.where(edge[..., None], base * 0.55, base)
    hm = np.where(edge, 0.0, 1.0).astype(np.float32)
    return (save_png('calcada_diff', np.clip(base, 0, 1)),
            save_png('calcada_nor', height_to_normal(hm, 1.5), True))


# ====================================================================== materiais
MATS = {}


def img(path, noncolor=False):
    im = bpy.data.images.load(path, check_existing=True)
    if noncolor:
        im.colorspace_settings.name = 'Non-Color'
    return im


def gltf_output_group():
    """Nó 'glTF Material Output' reconhecido pelo exportador (entrada Occlusion)."""
    g = bpy.data.node_groups.get('glTF Material Output')
    if g:
        return g
    g = bpy.data.node_groups.new('glTF Material Output', 'ShaderNodeTree')
    try:
        g.interface.new_socket('Occlusion', in_out='INPUT', socket_type='NodeSocketFloat')
        g.interface.new_socket('Thickness', in_out='INPUT', socket_type='NodeSocketFloat')
    except AttributeError:  # Blender < 4
        g.inputs.new('NodeSocketFloat', 'Occlusion')
        g.inputs.new('NodeSocketFloat', 'Thickness')
    g.nodes.new('NodeGroupInput')
    return g


def material(name, diff=None, nor=None, rough_map=None, tile=1.0, tint=(1, 1, 1), rough=0.6, metal=0.0, emit=None, alpha=1.0,
             ao=None, metal_map=None, nor_strength=1.0, ao_strength=0.7):
    """tile = metros cobertos por uma repetição da textura (as UVs das malhas estão em metros)."""
    if name in MATS:
        return MATS[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes['Principled BSDF']
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    b.inputs['Base Color'].default_value = (*tint, 1)
    uv = None
    if diff or nor or rough_map or metal_map or ao:
        tc = nt.nodes.new('ShaderNodeTexCoord')
        uv = nt.nodes.new('ShaderNodeMapping')
        s = 1.0 / tile
        uv.inputs['Scale'].default_value = (s, s, 1)
        nt.links.new(tc.outputs['UV'], uv.inputs['Vector'])
    if diff:
        t = nt.nodes.new('ShaderNodeTexImage')
        t.image = img(diff)
        nt.links.new(uv.outputs['Vector'], t.inputs['Vector'])
        col_out = t.outputs['Color']
        if tint != (1, 1, 1):
            mix = nt.nodes.new('ShaderNodeMix')
            mix.data_type = 'RGBA'
            mix.blend_type = 'MULTIPLY'
            mix.inputs['Factor'].default_value = 1
            nt.links.new(col_out, mix.inputs['A'])
            mix.inputs['B'].default_value = (*tint, 1)
            nt.links.new(mix.outputs['Result'], b.inputs['Base Color'])
        else:
            nt.links.new(col_out, b.inputs['Base Color'])
    if ao:
        # oclusão fina da própria textura (frestas, poros): vai para o glTF como occlusionTexture
        # (no jogo escurece só a luz indireta: lightmap e reflexos). A oclusão de cena vem do bake.
        ta = nt.nodes.new('ShaderNodeTexImage')
        ta.image = img(ao, True)
        nt.links.new(uv.outputs['Vector'], ta.inputs['Vector'])
        go = nt.nodes.new('ShaderNodeGroup')
        go.node_tree = gltf_output_group()
        nt.links.new(ta.outputs['Color'], go.inputs['Occlusion'])
    if nor:
        t = nt.nodes.new('ShaderNodeTexImage')
        t.image = img(nor, True)
        nm = nt.nodes.new('ShaderNodeNormalMap')
        nm.inputs['Strength'].default_value = nor_strength
        nt.links.new(uv.outputs['Vector'], t.inputs['Vector'])
        nt.links.new(t.outputs['Color'], nm.inputs['Color'])
        nt.links.new(nm.outputs['Normal'], b.inputs['Normal'])
    if rough_map:
        t = nt.nodes.new('ShaderNodeTexImage')
        t.image = img(rough_map, True)
        nt.links.new(uv.outputs['Vector'], t.inputs['Vector'])
        nt.links.new(t.outputs['Color'], b.inputs['Roughness'])
    if metal_map:
        t = nt.nodes.new('ShaderNodeTexImage')
        t.image = img(metal_map, True)
        nt.links.new(uv.outputs['Vector'], t.inputs['Vector'])
        nt.links.new(t.outputs['Color'], b.inputs['Metallic'])
    if emit:
        b.inputs['Emission Color'].default_value = (*emit[0], 1)
        b.inputs['Emission Strength'].default_value = emit[1]
    if alpha < 1:
        b.inputs['Alpha'].default_value = alpha
        m.surface_render_method = 'BLENDED'
    MATS[name] = m
    return m


def tex(id_, kind):
    p = os.path.join(TEX, f'{id_}_{kind}.jpg')
    return p if os.path.exists(p) else None


def acg(id_, kind):
    p = os.path.join(ACG, id_, f'{id_}_1K-JPG_{kind}.jpg')
    return p if os.path.exists(p) else None


fl = gen_octagon_floor()
REBOCO = (tex('white_plaster_rough_02', 'diff'), tex('white_plaster_rough_02', 'nor'), tex('white_plaster_rough_02', 'rough'))
REBOCO_AO = tex('white_plaster_rough_02', 'ao')
ca = gen_calcada()
M = {
    'piso': material('piso_octogonal', fl[0], fl[1], fl[2], tile=2.0),
    'calcada': material('calcada', ca[0], ca[1], None, tile=2.0, rough=0.8),
    'asfalto': material('asfalto', tex('asphalt_02', 'diff'), tex('asphalt_02', 'nor'), tex('asphalt_02', 'rough'), tile=3.0),
    'azulejo': material('azulejo_bege', acg('Tiles049', 'Color'), acg('Tiles049', 'NormalGL'), acg('Tiles049', 'Roughness'), tile=0.9, tint=(1.0, 0.93, 0.78)),
    # pintura envelhecida das paredes internas (Poly Haven 2K, com roughness e AO)
    'reboco': material('reboco_creme', tex('painted_plaster_wall', 'diff'), tex('painted_plaster_wall', 'nor'), tex('painted_plaster_wall', 'rough'),
                       tile=2.5, tint=(1.0, 0.93, 0.8), ao=tex('painted_plaster_wall', 'ao')),
    # reboco com imperfeições da fachada (Poly Haven 2K, branco tingido pela cor da pintura)
    'fachada': material('fachada_amarela', *REBOCO, tile=2.5, tint=(1.0, 0.74, 0.28), ao=REBOCO_AO),
    'barra': material('fachada_barra', *REBOCO, tile=2.5, tint=(0.72, 0.2, 0.13), ao=REBOCO_AO),
    'vizinho': material('vizinho', *REBOCO, tile=2.5, tint=(0.6, 0.8, 0.7), ao=REBOCO_AO),
    'forro': material('forro', tex('painted_plaster_wall', 'diff'), tex('painted_plaster_wall', 'nor'), tex('painted_plaster_wall', 'rough'),
                      tile=2.0, tint=(1.0, 0.97, 0.9), nor_strength=0.5),
    # madeira gasta (friso, prateleiras); a escura fica nas vigas
    'madeira': material('madeira', tex('wood_table_worn', 'diff'), tex('wood_table_worn', 'nor'), tex('wood_table_worn', 'rough'), tile=1.0,
                        tint=(1.0, 0.9, 0.8), ao=tex('wood_table_worn', 'ao')),
    'madeira_escura': material('madeira_escura', tex('dark_wood', 'diff'), tex('dark_wood', 'nor'), tex('dark_wood', 'rough'), tile=1.2),
    'granitina': material('granitina', tex('Tiles110', 'diff'), tex('Tiles110', 'nor'), tex('Tiles110', 'rough'), tile=1.0),
    'metal': material('metal', tex('PaintedMetal012', 'diff'), tex('PaintedMetal012', 'nor'), tex('PaintedMetal012', 'rough'), tile=1.0, tint=(0.75, 0.77, 0.8), metal=0.7),
    'aco_porta': material('aco_porta', tex('painted_metal_shutter', 'diff'), tex('painted_metal_shutter', 'nor'), tex('painted_metal_shutter', 'rough'),
                          tile=1.0, tint=(0.8, 0.82, 0.85), metal=0.3),
    # metal pintado (tinta é dielétrica; o mapa de metal só acende onde a tinta lascou)
    'vermelho': material('geladeira', tex('PaintedMetal004', 'diff'), tex('PaintedMetal004', 'nor'), tex('PaintedMetal004', 'rough'), tile=1.0,
                         metal_map=tex('PaintedMetal004', 'metal')),
    'lona': material('lona_listrada', tex('Fabric006', 'diff'), tex('Fabric006', 'nor'), tex('Fabric006', 'rough'), tile=1.4),
    # feltro (ambientCG Fabric034, cinza tingido de verde): fibra visível, sem brilho
    'feltro': material('feltro', tex('Fabric034', 'diff'), tex('Fabric034', 'nor'), tex('Fabric034', 'rough'), tile=0.5, tint=(0.09, 0.5, 0.22), nor_strength=0.6),
    'tabela': material('tabela', tex('Fabric034', 'diff'), tex('Fabric034', 'nor'), tex('Fabric034', 'rough'), tile=0.5, tint=(0.07, 0.42, 0.18), nor_strength=0.6),
    'preto': material('preto', None, None, None, tint=(0.02, 0.02, 0.02), rough=0.6),
    'plastico_preto': material('plastico_preto', None, None, None, tint=(0.04, 0.04, 0.045), rough=0.3, metal=0.2),
    'branco': material('branco_marcacao', None, None, None, tint=(0.95, 0.92, 0.85), rough=0.4),
    'janela': material('janela_escura', None, None, None, tint=(0.08, 0.1, 0.13), rough=0.15, metal=0.3),
    'letreiro_fundo': material('letreiro_fundo', None, None, None, tint=(0.95, 0.75, 0.2), rough=0.6),
    'letreiro_letra': material('letreiro_letra', None, None, None, tint=(0.72, 0.16, 0.1), rough=0.45),
    'planta': material('planta', None, None, None, tint=(0.18, 0.4, 0.12), rough=0.6),
    'vidro_verde': material('vidro_garrafa', None, None, None, tint=(0.1, 0.3, 0.12), rough=0.04),
    'vidro_ambar': material('vidro_ambar', None, None, None, tint=(0.35, 0.16, 0.04), rough=0.04),
    'vidro_claro': material('vidro_claro', None, None, None, tint=(0.75, 0.7, 0.55), rough=0.04),
    # emissores: iluminam o bake, mas não recebem lightmap
    'luz_quente': material('emit_lampada', None, None, None, tint=(1, 0.85, 0.6), emit=((1.0, 0.78, 0.5), 25)),
    'luz_fria': material('emit_fluorescente', None, None, None, tint=(0.9, 0.95, 1), emit=((0.85, 0.92, 1.0), 18)),
    'geladeira_luz': material('emit_geladeira', None, None, None, tint=(0.85, 0.92, 1), emit=((0.8, 0.9, 1.0), 4)),
    'janela_acesa': material('emit_janela', None, None, None, tint=(1, 0.8, 0.5), emit=((1.0, 0.72, 0.4), 3)),
}


# ====================================================================== geometria
def finish(obj, mat, group, bevel=0.0, segs=2):
    if bevel:
        bm = obj.modifiers.new('bv', 'BEVEL')
        bm.width = bevel
        bm.segments = segs
        bm.limit_method = 'ANGLE'
        with bpy.context.temp_override(object=obj, active_object=obj):
            bpy.ops.object.modifier_apply(modifier='bv')
    world_uv(obj)
    obj.data.materials.clear()
    obj.data.materials.append(mat)
    for p in obj.data.polygons:
        p.use_smooth = bevel > 0
    return put(obj, group)


def world_uv(obj):
    """UV em metros por projeção na face dominante: texturas repetem com o tamanho real em qualquer objeto."""
    me = obj.data
    bm = bmesh.new()
    bm.from_mesh(me)
    uvl = bm.loops.layers.uv.verify()
    mw = obj.matrix_world
    for f in bm.faces:
        n = (mw.to_3x3() @ f.normal)
        ax = max(range(3), key=lambda i: abs(n[i]))
        for l in f.loops:
            p = mw @ l.vert.co
            if ax == 2:
                l[uvl].uv = (p.x, p.y)
            elif ax == 0:
                l[uvl].uv = (p.y * (1 if n.x > 0 else -1), p.z)
            else:
                l[uvl].uv = (p.x * (-1 if n.y > 0 else 1), p.z)
    bm.to_mesh(me)
    bm.free()


def plane(name, x0, x1, y, z0, z1, mat, group):
    """Piso de uma face só (topo): no lightmap não desperdiça espaço com laterais e fundo invisíveis."""
    me = bpy.data.meshes.new(name)
    obj = bpy.data.objects.new(name, me)
    sc.collection.objects.link(obj)
    bm = bmesh.new()
    vs = [bm.verts.new(V(x, y, z)) for (x, z) in [(x0, z0), (x1, z0), (x1, z1), (x0, z1)]]
    f = bm.faces.new(vs)
    if f.normal.z < 0:
        f.normal_flip()
    bm.to_mesh(me)
    bm.free()
    return finish(obj, mat, group, 0)


def box(name, x0, x1, y0, y1, z0, z1, mat, group, bevel=0.0, segs=2):
    """Caixa em coordenadas do jogo (x, y para cima, z)."""
    me = bpy.data.meshes.new(name)
    obj = bpy.data.objects.new(name, me)
    sc.collection.objects.link(obj)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    bm.to_mesh(me)
    bm.free()
    obj.location = V((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)
    obj.scale = (abs(x1 - x0), abs(z1 - z0), abs(y1 - y0))
    with bpy.context.temp_override(object=obj, selected_editable_objects=[obj]):
        bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return finish(obj, mat, group, bevel, segs)


def cyl(name, x, y0, y1, z, r, mat, group, verts=16, r2=None, axis='Y'):
    me = bpy.data.meshes.new(name)
    obj = bpy.data.objects.new(name, me)
    sc.collection.objects.link(obj)
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=verts, radius1=r, radius2=r2 if r2 is not None else r, depth=abs(y1 - y0))
    bm.to_mesh(me)
    bm.free()
    obj.location = V(x, (y0 + y1) / 2, z)
    if axis == 'X':
        obj.rotation_euler = (0, math.pi / 2, 0)
    elif axis == 'Z':
        obj.rotation_euler = (math.pi / 2, 0, 0)
    with bpy.context.temp_override(object=obj, selected_editable_objects=[obj]):
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    return finish(obj, mat, group, 0)


_imported = {}


def place(path, x, y, z, ry=0.0, s=1.0, tint=None, group='moveis', decimate=None):
    """Importa um glTF/GLB uma vez e posiciona cópias (malhas separadas para poder juntar no bake)."""
    if path not in _imported:
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=path)
        new = [o for o in bpy.data.objects if o not in before]
        meshes = [o for o in new if o.type == 'MESH']
        for o in meshes:
            o.matrix_world = o.matrix_world.copy()
        with bpy.context.temp_override(selected_editable_objects=meshes):
            for o in meshes:
                o.select_set(True)
            bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
        for o in new:
            if o.type != 'MESH':
                bpy.data.objects.remove(o, do_unlink=True)
        if decimate:
            for o in meshes:
                d = o.modifiers.new('dec', 'DECIMATE')
                d.ratio = decimate
                with bpy.context.temp_override(object=o, active_object=o):
                    bpy.ops.object.modifier_apply(modifier='dec')
        for o in meshes:
            for c in list(o.users_collection):
                c.objects.unlink(o)
        _imported[path] = meshes  # protótipos fora da cena
    out = []
    for proto in _imported[path]:
        o = proto.copy()
        o.data = proto.data.copy()
        sc.collection.objects.link(o)
        o.matrix_world = (Matrix_T(x, y, z, ry, s)) @ proto.matrix_world
        with bpy.context.temp_override(object=o, selected_editable_objects=[o]):
            bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        if tint:
            mats = []
            for m in o.data.materials:
                key = f'{m.name}_{tint}'
                if key not in MATS:
                    t = m.copy()
                    t.name = key
                    b = t.node_tree.nodes.get('Principled BSDF')
                    if b:
                        src = b.inputs['Base Color'].links[0].from_socket if b.inputs['Base Color'].links else None
                        mix = t.node_tree.nodes.new('ShaderNodeMix')
                        mix.data_type = 'RGBA'
                        mix.blend_type = 'MULTIPLY'
                        mix.inputs['Factor'].default_value = 1
                        if src:
                            t.node_tree.links.new(src, mix.inputs['A'])
                        mix.inputs['B'].default_value = (*hex2rgb(tint), 1)
                        t.node_tree.links.new(mix.outputs['Result'], b.inputs['Base Color'])
                    MATS[key] = t
                mats.append(MATS[key])
            for i, mm in enumerate(mats):
                o.data.materials[i] = mm
        out.append(put(o, group))
    return out


def Matrix_T(x, y, z, ry, s):
    from mathutils import Matrix
    S = Matrix.Diagonal((*s, 1.0)) if isinstance(s, (tuple, list)) else Matrix.Scale(s, 4)
    return Matrix.Translation(V(x, y, z)) @ Matrix.Rotation(ry, 4, 'Z') @ S


def hex2rgb(h):
    h = h.lstrip('#')
    lin = lambda c: (c / 255) ** 2.2
    return tuple(lin(int(h[i:i + 2], 16)) for i in (0, 2, 4))


# ---------------------------------------------------------------------- pisos externos e rua
O = LAYOUT['OUTSIDE']
FD, SD = LAYOUT['FRONT_DOOR'], LAYOUT['SIDE_DOOR']
box('piso', R['minX'], R['maxX'], -0.1, 0, R['minZ'], R['maxZ'], M['piso'], 'piso')
plane('calcada_frente', R['minX'], O['maxX'], 0.02, R['maxZ'], O['maxZ'], M['calcada'], 'rua')
plane('calcada_lado', R['maxX'], O['maxX'], 0.02, R['minZ'] - 0.2, R['maxZ'], M['calcada'], 'rua')
box('meiofio_frente', R['minX'] - 2, O['maxX'] + 0.2, -0.12, 0.05, O['maxZ'], O['maxZ'] + 0.2, M['granitina'], 'rua', 0.03)
box('meiofio_lado', O['maxX'], O['maxX'] + 0.2, -0.12, 0.05, R['minZ'] - 3, O['maxZ'] + 0.2, M['granitina'], 'rua', 0.03)
plane('rua_frente', -15, 25, -0.08, O['maxZ'] + 0.2, 19, M['asfalto'], 'rua')
plane('rua_lado', O['maxX'] + 0.2, 19, -0.08, -9, O['maxZ'] + 0.2, M['asfalto'], 'rua')
for i in range(7):  # faixa de pedestres
    plane(f'faixa{i}', O['maxX'] + 1.2 + i * 0.7, O['maxX'] + 1.6 + i * 0.7, -0.075, O['maxZ'] + 0.3, O['maxZ'] + 2.6, M['branco'], 'rua')

# ---------------------------------------------------------------------- paredes
T = 0.2
CL = 0.015  # espessura do revestimento interno
TILE_H = 1.35


def wall(name, x0, x1, z0, z1, inner, ext_mat=None, y0=0.0, y1=H):
    """Núcleo da parede (material externo) + revestimento interno (azulejo, friso e reboco) na face `inner`."""
    ext = ext_mat or M['fachada']
    box(name, x0, x1, max(y0, 0.5) if ext is M['fachada'] else y0, y1, z0, z1, ext, 'fachada')
    if ext is M['fachada']:
        box(name + '_barra', x0, x1, y0, 0.5, z0, z1, M['barra'], 'fachada')
    if inner is None:
        return
    ax, sgn = inner  # eixo ('x'|'z') e sentido da face interna
    def clad(nm, ya, yb, mat, depth=CL, bev=0.0):
        if ax == 'x':
            xf = x1 if sgn > 0 else x0
            box(nm, min(xf, xf + sgn * depth), max(xf, xf + sgn * depth), ya, yb, z0, z1, mat, 'interno', bev)
        else:
            zf = z1 if sgn > 0 else z0
            box(nm, x0, x1, ya, yb, min(zf, zf + sgn * depth), max(zf, zf + sgn * depth), mat, 'interno', bev)
    clad(name + '_azulejo', y0, TILE_H, M['azulejo'])
    clad(name + '_friso', TILE_H, TILE_H + 0.05, M['madeira'], 0.03, 0.008)
    clad(name + '_reboco', TILE_H + 0.05, y1, M['reboco'])


wall('parede_fundo', R['minX'] - T, R['maxX'] + T, R['minZ'] - T, R['minZ'], ('z', 1))
wall('parede_esq', R['minX'] - T, R['minX'], R['minZ'], R['maxZ'], ('x', 1))
wall('muro_vizinho', R['minX'] - T, R['minX'], R['maxZ'] + T, O['maxZ'], None, M['vizinho'])
wall('frente_esq', R['minX'] - T, FD['minX'], R['maxZ'], R['maxZ'] + T, ('z', -1))
wall('frente_dir', FD['maxX'], R['maxX'] + T, R['maxZ'], R['maxZ'] + T, ('z', -1))
wall('lado_fundo', R['maxX'], R['maxX'] + T, R['minZ'], SD['minZ'], ('x', -1))
wall('lado_frente', R['maxX'], R['maxX'] + T, SD['maxZ'], R['maxZ'], ('x', -1))
wall('muro_fundo_viz', R['maxX'] + T, O['maxX'], R['minZ'] - T, R['minZ'], None, M['vizinho'])
# vergas sobre as portas + platibanda
box('verga_frente', FD['minX'], FD['maxX'], 2.6, H, R['maxZ'], R['maxZ'] + T, M['fachada'], 'fachada')
box('verga_lado', R['maxX'], R['maxX'] + T, 2.6, H, SD['minZ'], SD['maxZ'], M['fachada'], 'fachada')
box('verga_frente_int', FD['minX'], FD['maxX'], 2.6, H, R['maxZ'] - CL, R['maxZ'], M['reboco'], 'interno')
box('verga_lado_int', R['maxX'] - CL, R['maxX'], 2.6, H, SD['minZ'], SD['maxZ'], M['reboco'], 'interno')
box('platibanda_frente', R['minX'] - T, R['maxX'] + T, H, H + 0.9, R['maxZ'], R['maxZ'] + T, M['fachada'], 'fachada', 0.01)
box('platibanda_lado', R['maxX'], R['maxX'] + T, H, H + 0.9, R['minZ'] - T, R['maxZ'] + T, M['fachada'], 'fachada', 0.01)
box('cimalha_frente', R['minX'] - T, R['maxX'] + T + 0.06, H + 0.88, H + 0.98, R['maxZ'] - 0.04, R['maxZ'] + T + 0.06, M['branco'], 'fachada', 0.02)
box('cimalha_lado', R['maxX'] - 0.04, R['maxX'] + T + 0.06, H + 0.88, H + 0.98, R['minZ'] - T, R['maxZ'] + T + 0.06, M['branco'], 'fachada', 0.02)
# batentes metálicos e caixas das portas de enrolar
for (nm, a, b, fixed, axis) in [('frente', FD['minX'], FD['maxX'], R['maxZ'], 'z'), ('lado', SD['minZ'], SD['maxZ'], R['maxX'], 'x')]:
    for edge in (a, b):
        if axis == 'z':
            box(f'batente_{nm}_{edge:.1f}', edge - 0.05, edge + 0.05, 0, 2.6, fixed - 0.03, fixed + T + 0.03, M['metal'], 'fachada', 0.01)
        else:
            box(f'batente_{nm}_{edge:.1f}', fixed - 0.03, fixed + T + 0.03, 0, 2.6, edge - 0.05, edge + 0.05, M['metal'], 'fachada', 0.01)
    if axis == 'z':
        box(f'caixa_porta_{nm}', a, b, 2.48, 2.78, fixed + T, fixed + T + 0.34, M['aco_porta'], 'fachada', 0.03)
    else:
        box(f'caixa_porta_{nm}', fixed + T, fixed + T + 0.34, 2.48, 2.78, a, b, M['aco_porta'], 'fachada', 0.03)

# ---------------------------------------------------------------------- forro e vigas
box('forro', R['minX'], R['maxX'], H, H + 0.12, R['minZ'], R['maxZ'], M['forro'], 'interno')
z = R['minZ'] + 1.2
while z < R['maxZ'] - 0.5:
    box(f'viga_{z:.1f}', R['minX'], R['maxX'], H - 0.18, H, z - 0.07, z + 0.07, M['madeira_escura'], 'interno', 0.012)
    z += 1.75

# ---------------------------------------------------------------------- letreiro em relevo
def letreiro(x, y, z, ry, w):
    box('letreiro_placa_' + str(int(ry * 10)), *(([x - w / 2, x + w / 2, y - 0.5, y + 0.5, z, z + 0.06]) if ry == 0 else ([x, x + 0.06, y - 0.5, y + 0.5, z - w / 2, z + w / 2])), M['letreiro_fundo'], 'fachada', 0.02)
    bpy.ops.object.text_add()
    t = bpy.context.active_object
    t.data.body = 'BAR DA ESQUINA'
    for f in ['/System/Library/Fonts/Supplemental/Impact.ttf', '/System/Library/Fonts/Supplemental/Arial Black.ttf']:
        if os.path.exists(f):
            t.data.font = bpy.data.fonts.load(f)
            break
    t.data.align_x = 'CENTER'
    t.data.align_y = 'CENTER'
    t.data.size = 0.62
    t.data.extrude = 0.025
    t.rotation_euler = (math.pi / 2, 0, -ry)
    off = 0.085
    t.location = V(x, y + 0.03, z + off) if ry == 0 else V(x + off, y + 0.03, z)
    bpy.ops.object.convert(target='MESH')
    o = bpy.context.active_object
    o.name = 'letreiro_letras_' + str(int(ry * 10))
    with bpy.context.temp_override(object=o, selected_editable_objects=[o]):
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    finish(o, M['letreiro_letra'], 'fachada')


letreiro(2.0, H + 0.42, R['maxZ'] + T, 0, 4.6)
letreiro(R['maxX'] + T, H + 0.42, 0.4, math.pi / 2, 4.6)

# ---------------------------------------------------------------------- toldo de lona listrada
aw_x0, aw_x1 = FD['minX'] - 0.3, FD['maxX'] + 0.3
me = bpy.data.meshes.new('toldo')
ob = bpy.data.objects.new('toldo', me)
sc.collection.objects.link(ob)
bm = bmesh.new()
verts = [bm.verts.new(V(x, y, z)) for (x, y, z) in [(aw_x0, 2.95, R['maxZ'] + T), (aw_x1, 2.95, R['maxZ'] + T), (aw_x1, 2.55, R['maxZ'] + 1.35), (aw_x0, 2.55, R['maxZ'] + 1.35)]]
bm.faces.new(verts)
bm.to_mesh(me)
bm.free()
sol = ob.modifiers.new('esp', 'SOLIDIFY')
sol.thickness = 0.02
with bpy.context.temp_override(object=ob, active_object=ob):
    bpy.ops.object.modifier_apply(modifier='esp')
finish(ob, M['lona'], 'fachada')
n_sc = 14
for i in range(n_sc):  # babado recortado
    xa = aw_x0 + (aw_x1 - aw_x0) * i / n_sc
    xb = aw_x0 + (aw_x1 - aw_x0) * (i + 1) / n_sc
    me = bpy.data.meshes.new(f'babado{i}')
    ob = bpy.data.objects.new(f'babado{i}', me)
    sc.collection.objects.link(ob)
    bm = bmesh.new()
    zz = R['maxZ'] + 1.35
    vs = [bm.verts.new(V(xa, 2.55, zz)), bm.verts.new(V(xb, 2.55, zz)), bm.verts.new(V((xa + xb) / 2, 2.33, zz + 0.02))]
    bm.faces.new(vs)
    bm.to_mesh(me)
    bm.free()
    finish(ob, M['lona'], 'fachada')

# ---------------------------------------------------------------------- balcão
C, CR = LAYOUT['COUNTER'], LAYOUT['COUNTER_RETURN']
# balcão em U do modelo novo ocupando o L da planta: frente em z=maxZ, braços até a parede do fundo,
# tampo de granito a 1,07 m (modelo normalizado: largura 1, profundidade 0,926, tampo a 0,406, frente = -y)
_bx0, _bx1, _bz0, _bz1 = C['minX'], CR['maxX'], CR['minZ'], C['maxZ']
place(os.path.join(NEW, 'balcao.glb'), (_bx0 + _bx1) / 2, 0, (_bz0 + _bz1) / 2, 0, ((_bx1 - _bx0) / 1.0, (_bz1 - _bz0) / 0.926, 1.07 / 0.406))
# prateleiras do fundo com garrafas
for yy in (1.3, 1.75, 2.2):
    box(f'prateleira_{yy}', -8.85, -4.15, yy - 0.03, yy, R['minZ'], R['minZ'] + 0.28, M['madeira'], 'moveis', 0.006)
    x = -8.7
    while x < -4.3:
        mat = random.choice([M['vidro_verde'], M['vidro_ambar'], M['vidro_claro'], M['vidro_ambar']])
        h = random.uniform(0.22, 0.32)
        cyl(f'garrafa_{yy}_{x:.2f}', x, yy, yy + h * 0.62, R['minZ'] + 0.14, 0.034, mat, 'moveis', 10)
        cyl(f'gargalo_{yy}_{x:.2f}', x, yy + h * 0.62, yy + h, R['minZ'] + 0.14, 0.013, mat, 'moveis', 8, r2=0.012)
        x += random.uniform(0.11, 0.16)
# geladeira de bebidas
F = LAYOUT['FRIDGE']
box('geladeira', F['minX'], F['maxX'], 0, 1.95, F['minZ'], F['maxZ'] - 0.05, M['vermelho'], 'moveis', 0.03)
for xd in (F['minX'] + 0.07, (F['minX'] + F['maxX']) / 2 + 0.02):
    box(f'geladeira_porta_{xd:.1f}', xd, xd + 0.98, 0.15, 1.6, F['maxZ'] - 0.06, F['maxZ'] - 0.04, M['geladeira_luz'], 'emissores')
    box(f'geladeira_puxador_{xd:.1f}', xd + 0.9, xd + 0.93, 0.7, 1.1, F['maxZ'] - 0.04, F['maxZ'] + 0.01, M['metal'], 'moveis')
box('geladeira_placa', F['minX'] + 0.05, F['maxX'] - 0.05, 1.66, 1.9, F['maxZ'] - 0.05, F['maxZ'] - 0.035, M['luz_quente'], 'emissores')

# ---------------------------------------------------------------------- mesas de jogo, cadeiras e luminárias
chair = os.path.join(NEW, 'cadeira.glb')  # assento a 0,63 do modelo -> 0,47 m
mesa_nova = os.path.join(NEW, 'mesa.glb')  # tampo a 1,0 do modelo (0,928 x 0,884)
sinuca_nova = os.path.join(NEW, 'sinuca.glb')  # caçapas em x ±0,455 / y ±0,265, feltro a 0,341
CHAIR_S = (0.85, 0.85, 0.75)
lamp = os.path.join(PH, 'hanging_industrial_lamp', 'hanging_industrial_lamp.gltf')
for t in LAYOUT['TABLES']:
    x, z = t['x'], t['z']
    if t['kind'] == 'domino':  # tampo a 0,771 m (Domino3D.tsx), ~1,1 m de lado
        place(mesa_nova, x, 0, z, 0, (1.1 / 0.928, 1.1 / 0.884, 0.771))
    if t['kind'] == 'truco':  # tampo a 0,732 m (Truco3D.tsx)
        place(mesa_nova, x, 0, z, 0, (0.9 / 0.928, 0.9 / 0.884, 0.732))
    if t['kind'] != 'sinuca':
        for sp in t['seatsPos']:
            bx, bz = sp['x'] - math.sin(sp['rot']) * 0.1, sp['z'] - math.cos(sp['rot']) * 0.1
            place(chair, bx, 0, bz, sp['rot'], CHAIR_S)
        place(lamp, x, H, z, 0, 1.0, decimate=0.5)
        bpy.ops.object.light_add(type='POINT', location=V(x, H - 1.25, z))
        L_ = bpy.context.active_object
        L_.data.energy = 420
        L_.data.color = (1.0, 0.74, 0.46)
        L_.data.shadow_soft_size = 0.06
        put(L_, 'luzes')
    else:
        # mesa de sinuca do modelo novo: caçapas do modelo sobre as da física, feltro na altura em que as bolas rolam
        P = LAYOUT['POOL']
        FT = 0.795
        place(sinuca_nova, x, 0, z, math.pi / 2, ((P['L'] / 2) / 0.455, (P['W'] / 2) / 0.265, FT / 0.341))
        # luminária comprida verde sobre a mesa
        box(f'sinuca_cupula_{t["id"]}', x - 0.22, x + 0.22, 2.05, 2.2, z - 0.85, z + 0.85, M['feltro'], 'moveis', 0.05, 3)
        box(f'sinuca_tubo_{t["id"]}', x - 0.06, x + 0.06, 2.03, 2.05, z - 0.75, z + 0.75, M['luz_quente'], 'emissores')
        for dz in (-0.6, 0.6):
            cyl(f'sinuca_cabo_{t["id"]}_{dz}', x, 2.2, H, z + dz, 0.005, M['preto'], 'moveis', 6)
        bpy.ops.object.light_add(type='AREA', location=V(x, 2.0, z))
        A = bpy.context.active_object
        A.data.shape = 'RECTANGLE'
        A.data.size, A.data.size_y = 0.3, 1.5
        A.data.energy = 240
        A.data.color = (1.0, 0.92, 0.78)
        put(A, 'luzes')

# mesa da calçada
OT = LAYOUT['OUT_TABLE']
place(mesa_nova, OT['x'], 0, OT['z'], 0.3, (0.9 / 0.928, 0.9 / 0.884, 0.74), group='fachada')
for i in range(3):
    a = i / 3 * math.pi * 2 + 0.4
    place(chair, OT['x'] + math.sin(a) * 0.68, 0, OT['z'] + math.cos(a) * 0.68, a + math.pi, CHAIR_S, group='fachada')

# banquetas do balcão
for st in LAYOUT['STOOLS']:
    cyl(f'banqueta_assento_{st["x"]}', st['x'], 0.7, 0.76, st['z'], 0.18, M['vermelho'], 'moveis', 20)
    cyl(f'banqueta_haste_{st["x"]}', st['x'], 0.02, 0.7, st['z'], 0.028, M['metal'], 'moveis', 10)
    cyl(f'banqueta_base_{st["x"]}', st['x'], 0, 0.03, st['z'], 0.2, M['metal'], 'moveis', 20, r2=0.17)

# engradados empilhados
crate = os.path.join(PH, 'plastic_crate_02', 'plastic_crate_02.gltf')
for c_ in range(4):
    for r_ in range(5 - c_ % 2):
        place(crate, 6.95 + c_ * 0.52, r_ * 0.25, -6.6, (r_ % 3) * 0.05 - 0.05, 1.0, '#d4a020' if c_ % 2 else '#b8322a', decimate=0.35)

# objetos do bar e da fachada
place(os.path.join(PH, 'CashRegister_01', 'CashRegister_01.gltf'), -4.1, 1.07, -4.75, math.pi, 0.62)
place(os.path.join(BRP, 'estufa_salgados.glb'), -6.2, 1.07, -4.65)
place(os.path.join(PH, 'mounted_fluorescent_lights', 'mounted_fluorescent_lights.gltf'), -6.0, H - 0.18, -4.7)
bpy.ops.object.light_add(type='AREA', location=V(-6.0, H - 0.3, -4.7))
A = bpy.context.active_object
A.data.size, A.data.size_y = 1.0, 0.3
A.data.shape = 'RECTANGLE'
A.data.energy = 220
A.data.color = (0.9, 0.95, 1.0)
put(A, 'luzes')
place(os.path.join(BRP, 'orelhao.glb'), 11.7, 0, 9.4, -2.3, group='fachada')
place(os.path.join(PH, 'standing_chalkboard_01', 'standing_chalkboard_01.gltf'), 5.9, 0, 8.3, 0.5, group='fachada')
place(os.path.join(PH, 'utility_box_01', 'utility_box_01.gltf'), 7.6, 0, R['maxZ'] + 0.44, 0, group='fachada')
place(os.path.join(PH, 'rollershutter_door', 'rollershutter_door.gltf'), -6.2, 0, R['maxZ'] + T, 0, group='fachada')
for (px, pz) in [(-0.7, 6.6), (8.55, 6.6)]:
    place(os.path.join(PH, 'planter_pot_clay', 'planter_pot_clay.gltf'), px, 0, pz, 0, 1.7)
    for k in range(9):  # espada-de-são-jorge
        a = k * 2.4
        me = bpy.data.meshes.new('folha')
        ob = bpy.data.objects.new(f'folha_{px}_{k}', me)
        sc.collection.objects.link(ob)
        bm = bmesh.new()
        bmesh.ops.create_uvsphere(bm, u_segments=8, v_segments=8, radius=1)
        bm.to_mesh(me)
        bm.free()
        ob.scale = (0.035, 0.008, 0.4 + (k % 3) * 0.12)
        ob.rotation_euler = (math.cos(a) * 0.18, math.sin(a) * 0.18, a)
        ob.location = V(px + math.cos(a) * 0.06, 0.62, pz + math.sin(a) * 0.06)
        with bpy.context.temp_override(object=ob, selected_editable_objects=[ob]):
            bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
        finish(ob, M['planta'], 'moveis')
# poste da esquina
cyl('poste', 11.8, 0, 5.2, 11.2, 0.07, M['metal'], 'fachada', 12, r2=0.05)
box('poste_braco', 10.6, 11.8, 5.05, 5.12, 11.17, 11.23, M['metal'], 'fachada')
box('poste_luminaria', 10.45, 10.8, 4.95, 5.05, 11.05, 11.35, M['luz_quente'], 'emissores')
bpy.ops.object.light_add(type='SPOT', location=V(10.6, 4.9, 11.2))
S_ = bpy.context.active_object
S_.data.energy = 900
S_.data.spot_size = 1.9
S_.data.color = (1.0, 0.75, 0.45)
put(S_, 'luzes')

# vizinhança: sobrados coloridos com janelas (algumas acesas)
CORES = ['#e07a5f', '#81b29a', '#f2cc8f', '#6d9dc5', '#c98bb9', '#e9c46a', '#f4a261']
for i in range(13):
    if i < 7:
        x0, x1, z0, z1, face = -10 + i * 4.4, -10 + i * 4.4 + 4.2, 18.5, 21.5, 'z'
    else:
        k = i - 7
        x0, x1, z0, z1, face = 18.5, 21.5, -6 + k * 4.4, -6 + k * 4.4 + 4.2, 'x'
    h = 3 + (i % 3) * 1.4
    m = material(f'casa_{i}', *REBOCO, tile=2.5, tint=hex2rgb(CORES[i % 7]), ao=REBOCO_AO)
    box(f'casa_{i}', x0, x1, 0, h, z0, z1, m, 'rua', 0.02)
    box(f'casa_{i}_beiral', x0 - 0.1, x1 + 0.1, h, h + 0.15, z0 - 0.1, z1 + 0.1, M['branco'], 'rua', 0.02)
    floors = max(1, round(h / 1.6))
    for f_ in range(floors):
        yb = 0.9 + f_ * 1.6
        for w_ in range(2):
            lit = (i + f_ + w_) % 3 == 0
            mat = M['janela_acesa'] if lit else M['janela']
            grp = 'emissores' if lit else 'rua'
            if face == 'z':
                xa = x0 + 0.6 + w_ * 2.0
                box(f'casa_{i}_jan_{f_}_{w_}', xa, xa + 1.0, yb, yb + 0.9, z0 - 0.04, z0, mat, grp)
            else:
                za = z0 + 0.6 + w_ * 2.0
                box(f'casa_{i}_jan_{f_}_{w_}', x0 - 0.04, x0, yb, yb + 0.9, za, za + 1.0, mat, grp)

# ====================================================================== luz: céu e sol de fim de tarde
# Sol de fim de tarde vindo da rua (frente e um pouco da direita). Alto o bastante (28°) para passar por cima dos
# sobrados do outro lado da rua, iluminar a fachada e entrar pela porta desenhando um facho no piso.
# O jogo recria este sol em tempo real (com sombras): por isso ele sai do lightmap (ver o bake) e vai para o bar.json.
SUN_ELEV = 28.0
_h = Vector((0.42, 1.0))  # direção horizontal no jogo (x, z) apontando PARA o sol
_h.normalize()
SUN_GAME = (_h.x * math.cos(math.radians(SUN_ELEV)), math.sin(math.radians(SUN_ELEV)), _h.y * math.cos(math.radians(SUN_ELEV)))
SUN_DIR = V(*SUN_GAME).normalized()
SUN_ENERGY = 5.0
SUN_COLOR = (1.0, 0.74, 0.5)
world = bpy.data.worlds.new('ceu')
world.use_nodes = True
sc.world = world
nt = world.node_tree
bg = nt.nodes['Background']
WORLD_BG = bg
try:
    sky = nt.nodes.new('ShaderNodeTexSky')
    for st in ('NISHITA', 'MULTIPLE_SCATTERING', 'SINGLE_SCATTERING'):
        try:
            sky.sky_type = st
            break
        except Exception:
            pass
    sky.sun_elevation = math.radians(SUN_ELEV)
    sky.sun_rotation = math.atan2(SUN_DIR.x, SUN_DIR.y)
    sky.sun_disc = False  # o sol direto vem só da lâmpada Sun (que sai do lightmap); o disco do céu viraria um 2º sol gravado
    nt.links.new(sky.outputs['Color'], bg.inputs['Color'])
    bg.inputs['Strength'].default_value = 0.45
except Exception as e:  # noqa
    print('sem céu físico', e)
    bg.inputs['Color'].default_value = (0.9, 0.6, 0.4, 1)
    bg.inputs['Strength'].default_value = 0.45
bpy.ops.object.light_add(type='SUN')
sun = bpy.context.active_object
sun.data.energy = SUN_ENERGY
sun.data.angle = math.radians(2.5)
sun.data.color = SUN_COLOR
sun.rotation_euler = (-SUN_DIR).to_track_quat('-Z', 'Y').to_euler()
put(sun, 'luzes')
# luz de preenchimento interna (o "rebatido" que o céu sozinho não dá dentro do bar)
for (x, z) in [(-5, -2), (0, 0), (4, 3), (-5, 4)]:
    bpy.ops.object.light_add(type='AREA', location=V(x, H - 0.05, z))
    A = bpy.context.active_object
    A.data.size = 4.0
    A.data.energy = 6  # só o rebatido; as luminárias é que desenham o ambiente (cantos ficam na penumbra)
    A.data.color = (1.0, 0.86, 0.7)
    put(A, 'luzes')

# ====================================================================== prévia (sem bake): confere o encaixe dos móveis
if 'previa' in ARGS:
    sc.render.engine = 'BLENDER_WORKBENCH'
    sc.display.shading.light = 'STUDIO'; sc.display.shading.color_type = 'TEXTURE'
    sc.render.resolution_x, sc.render.resolution_y = 1400, 900
    bpy.ops.object.camera_add(); cam = bpy.context.active_object; sc.camera = cam
    for nome, pos, alvo in [('previa_geral', (4, 2.6, 6.5), (-2, 0.6, -2)), ('previa_balcao', (-4.5, 1.9, -1.0), (-6.5, 0.8, -5.5)),
                            ('previa_sinuca', (7.8, 2.2, 4.5), (5.2, 0.6, 0.0)), ('previa_mesas', (-3.5, 2.0, 5.5), (-5.5, 0.6, 1.0))]:
        cam.location = V(*pos)
        d = V(*alvo) - V(*pos)
        cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
        sc.render.filepath = os.path.join(GEN, nome + '.png')
        bpy.ops.render.render(write_still=True)
    print('PREVIA OK', GEN)
    sys.exit(0)

# ====================================================================== bake das lightmaps
LM_SIZE = {'piso': 1024, 'interno': 2048, 'moveis': 2048, 'fachada': 2048, 'rua': 1024}
K = 4.0  # escala: lightmap = irradiância / K, codificada em sRGB (o jogo multiplica por K)
sc.cycles.samples = 24 if FAST else 96  # o filtro abaixo limpa o resto do ruído
sc.render.bake.margin = 8
manifest = {'K': K, 'groups': {}, 'sun': {'dir': list(SUN_GAME), 'color': list(SUN_COLOR), 'intensity': SUN_ENERGY}}


def join_group(name):
    objs = [o for o in col(name).objects if o.type == 'MESH']
    if not objs:
        return None
    with bpy.context.temp_override(active_object=objs[0], selected_editable_objects=objs, object=objs[0]):
        bpy.ops.object.join()
    o = objs[0]
    o.name = 'bake_' + name
    o['lm'] = name
    return o


def denoise_lightmap(rgb, mask, radius=4, sigma_s=2.5, sigma_r=0.18, iters=2):
    """Filtro bilateral em log-luminância: média dos vizinhos parecidos em brilho, só dentro da área assada.
    Tira o chuvisco das poucas amostras e preserva a borda das sombras e a separação entre ilhas de UV."""
    m = mask.astype(np.float32)
    out = rgb.astype(np.float32)
    for _ in range(iters):
        lum = np.log(np.maximum(out @ np.array([0.2126, 0.7152, 0.0722], np.float32), 1e-4))
        acc = np.zeros_like(out)
        wsum = np.zeros(out.shape[:2], np.float32)
        for dy in range(-radius, radius + 1):
            for dx in range(-radius, radius + 1):
                ws = math.exp(-(dx * dx + dy * dy) / (2 * sigma_s * sigma_s))
                sh_l = np.roll(lum, (dy, dx), axis=(0, 1))
                sh_m = np.roll(m, (dy, dx), axis=(0, 1))
                w = ws * sh_m * np.exp(-((sh_l - lum) ** 2) / (2 * sigma_r * sigma_r))
                acc += np.roll(out, (dy, dx), axis=(0, 1)) * w[..., None]
                wsum += w
        out = np.where(wsum[..., None] > 1e-6, acc / np.maximum(wsum, 1e-6)[..., None], out)
    return out


def to_srgb(lin):
    return np.where(lin <= 0.0031308, lin * 12.92, 1.055 * np.power(np.clip(lin, 0.0031308, None), 1 / 2.4) - 0.055)


# Vidro das luminárias (e do caixa/fluorescente): o Cycles trata vidro com transmissão como opaco para a luz direta,
# então a lâmpada dentro da cúpula só iluminava por cáustica (chuvisco enorme no bake). O vidro não faz sombra e sai
# dos grupos com lightmap (vai para 'emissores', que não é assado).
def _is_glass(m):
    return m is not None and ('glass' in m.name.lower() or m.name == 'vidro')


for _g in ('moveis', 'fachada', 'interno'):
    # malhas com vidro e outro material juntos: separa por material antes
    for ob in list(col(_g).objects):
        if ob.type == 'MESH' and len(ob.data.materials) > 1 and any(_is_glass(m) for m in ob.data.materials):
            for o2 in bpy.context.view_layer.objects:
                o2.select_set(False)
            bpy.context.view_layer.objects.active = ob
            ob.select_set(True)
            bpy.ops.object.mode_set(mode='EDIT')
            bpy.ops.mesh.select_all(action='SELECT')
            bpy.ops.mesh.separate(type='MATERIAL')
            bpy.ops.object.mode_set(mode='OBJECT')
    for ob in list(col(_g).objects):
        if ob.type != 'MESH':
            continue
        names = [m.name.lower() for m in ob.data.materials if m]
        if ob.data.materials and all(_is_glass(m) for m in ob.data.materials):
            ob.visible_shadow = False
            put(ob, 'emissores')
            print('vidro sem sombra:', ob.name, names)

BAKE_SAMPLES = sc.cycles.samples
_stash = {}


def sun_only(on):
    """Liga/desliga o modo 'só o sol': apaga as outras luzes, o céu e as superfícies emissivas."""
    for ob in sc.objects:
        if ob.type == 'LIGHT' and ob is not sun:
            ob.hide_render = on
    WORLD_BG.inputs['Strength'].default_value = 0.0 if on else 0.45
    for m in bpy.data.materials:
        if not m.node_tree:
            continue
        for n in m.node_tree.nodes:
            key = None
            if n.type == 'BSDF_PRINCIPLED':
                key = 'Emission Strength'
            elif n.type == 'EMISSION':
                key = 'Strength'
            if key:
                if on:
                    _stash[(m.name, n.name)] = n.inputs[key].default_value
                    n.inputs[key].default_value = 0.0
                elif (m.name, n.name) in _stash:
                    n.inputs[key].default_value = _stash[(m.name, n.name)]


for g, size in LM_SIZE.items():
    o = join_group(g)
    if not o:
        continue
    me = o.data
    if 'lightmap' not in me.uv_layers:
        me.uv_layers.new(name='lightmap')
    me.uv_layers.active = me.uv_layers['lightmap']
    for ob in bpy.context.view_layer.objects:
        ob.select_set(False)
    bpy.context.view_layer.objects.active = o
    o.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.004, area_weight=1.0, scale_to_bounds=True)
    bpy.ops.object.mode_set(mode='OBJECT')
    image = bpy.data.images.new('lm_' + g, size, size, float_buffer=True)
    for m in me.materials:
        nt = m.node_tree
        n = nt.nodes.get('__bake__') or nt.nodes.new('ShaderNodeTexImage')
        n.name = '__bake__'
        n.image = image
        nt.nodes.active = n
    print('BAKE', g, len(me.polygons), 'faces')
    sc.cycles.samples = BAKE_SAMPLES
    bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT', 'INDIRECT'}, margin=8, use_clear=True)
    px = np.empty(size * size * 4, np.float32)
    image.pixels.foreach_get(px)
    full = px.reshape(size, size, 4)[..., :3].copy()
    full_alpha = px.reshape(size, size, 4)[..., 3].copy()
    # luz direta do sol sozinha (o jogo a recria em tempo real com sombras): sai do lightmap.
    # O rebatido do sol (indireto) continua gravado.
    sun_only(True)
    sc.cycles.samples = 16 if FAST else 48
    bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT'}, margin=8, use_clear=True)
    sun_only(False)
    image.pixels.foreach_get(px)
    rgb = np.clip(full - px.reshape(size, size, 4)[..., :3], 0, None)
    # remove o ruído do Cycles sem borrar as bordas das sombras (bake não passa pelo denoiser)
    rgb = denoise_lightmap(rgb, full_alpha > 0)
    enc = np.clip(to_srgb(np.clip(rgb / K, 0, 1)), 0, 1)
    outimg = bpy.data.images.new('lmout_' + g, size, size, alpha=False)
    outimg.colorspace_settings.name = 'Non-Color'
    outimg.pixels.foreach_set(np.dstack([enc, np.ones((size, size, 1), np.float32)]).astype(np.float32).ravel())
    path = os.path.join(OUT, f'lm_{g}.png')
    outimg.filepath_raw = path
    outimg.file_format = 'PNG'
    outimg.save()
    manifest['groups'][g] = f'lm_{g}.png'
    # o nó de bake não vai para o GLB
    for m in me.materials:
        nn = m.node_tree.nodes.get('__bake__')
        if nn:
            m.node_tree.nodes.remove(nn)
    me.uv_layers.active = me.uv_layers[0]
    print('LM ok', g)

# emissores: juntos num objeto só, sem lightmap
join_group('emissores')

# ====================================================================== retrato 360° do interior (ilumina personagens e reflexos)
bpy.ops.object.camera_add(location=V(0, 1.5, 1.0))
cam = bpy.context.active_object
cam.rotation_euler = (math.pi / 2, 0, 0)
cam.data.type = 'PANO'
try:
    cam.data.panorama_type = 'EQUIRECTANGULAR'
except Exception:
    cam.data.cycles.panorama_type = 'EQUIRECTANGULAR'
sc.camera = cam
sc.render.resolution_x, sc.render.resolution_y = 1024, 512
sc.cycles.samples = 32 if FAST else 96
sc.cycles.use_denoising = True
sc.render.image_settings.file_format = 'HDR'
sc.render.filepath = os.path.join(OUT, 'env.hdr')
bpy.ops.render.render(write_still=True)
manifest['env'] = 'env.hdr'

# ====================================================================== exporta
for o in list(sc.objects):
    if o.type in ('LIGHT', 'CAMERA'):
        o.select_set(False)
bpy.ops.object.select_all(action='DESELECT')
for o in sc.objects:
    if o.type == 'MESH':
        o.select_set(True)
bpy.ops.export_scene.gltf(
    filepath=os.path.join(OUT, 'bar.glb'), export_format='GLB', use_selection=True, export_apply=True,
    export_extras=True, export_image_format='WEBP', export_texcoords=True, export_normals=True, export_yup=True,
)
manifest['glb'] = 'bar.glb'
json.dump(manifest, open(os.path.join(OUT, 'bar.json'), 'w'), indent=2)
if 'salvar' in ARGS:
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT, 'assets-src', 'bar', 'bar.blend'))
print('BAR OK', OUT)
