# Texturiza os móveis do Tripo (malha única, sem UV): materiais por região na malha alta (regras medidas nas
# vistas ortográficas), malha de jogo decimada + UV, e bake em textura: cor (com oclusão suave), normal e ORM.
# Uso: blender -b -P texture_prop.py -- <nome> <entrada.glb> <saida_dir>
#   nome: balcao | mesa | cadeira | sinuca   (coordenadas: z para cima, frente = -y, tamanho normalizado ~1)
import bpy, bmesh, sys, os, math, numpy as np

NAME, SRC, OUT = sys.argv[sys.argv.index('--') + 1:][:3]
os.makedirs(OUT, exist_ok=True)
FABRIC = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'props', 'ambientcg', 'Fabric006')

def lin(h):
    h = h.lstrip('#'); c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return [((v + 0.055) / 1.055) ** 2.4 if v > 0.04045 else v / 12.92 for v in c] + [1.0]

# ------------------------------------------------------------------ materiais (nós procedurais)
def new_mat(name, rough=0.5, metal=0.0):
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; p = nt.nodes['Principled BSDF']
    p.inputs['Roughness'].default_value = rough; p.inputs['Metallic'].default_value = metal
    return m, nt, p

def coords(nt, angle_y=0.0, angle_z=0.0, scale=(1, 1, 1)):
    tc = nt.nodes.new('ShaderNodeTexCoord')
    r = nt.nodes.new('ShaderNodeMapping'); r.inputs['Rotation'].default_value = (0, angle_y, angle_z)
    s = nt.nodes.new('ShaderNodeMapping'); s.inputs['Scale'].default_value = scale
    nt.links.new(tc.outputs['Object'], r.inputs['Vector']); nt.links.new(r.outputs['Vector'], s.inputs['Vector'])
    return s.outputs['Vector']

def ramp(nt, fac, stops, interp='LINEAR'):
    cr = nt.nodes.new('ShaderNodeValToRGB'); cr.color_ramp.interpolation = interp
    els = cr.color_ramp.elements
    while len(els) < len(stops): els.new(0.5)
    for e, (pos, col) in zip(els, stops): e.position = pos; e.color = lin(col)
    nt.links.new(fac, cr.inputs['Fac'])
    return cr.outputs['Color']

def bump(nt, p, height, strength=0.2, dist=0.002):
    b = nt.nodes.new('ShaderNodeBump'); b.inputs['Strength'].default_value = strength; b.inputs['Distance'].default_value = dist
    nt.links.new(height, b.inputs['Height']); nt.links.new(b.outputs['Normal'], p.inputs['Normal'])

def wood(name, tones, angle_y=0.0, angle_z=0.0, rough=0.42, density=1.0):
    """Veio ao longo do eixo X depois da rotação (angle_y gira no plano xz, angle_z no plano xy)."""
    m, nt, p = new_mat(name, rough)
    v = coords(nt, angle_y, angle_z, (0.7 * density, 4.5 * density, 4.5 * density))
    n = nt.nodes.new('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = 2.4
    n.inputs['Detail'].default_value = 10; n.inputs['Roughness'].default_value = 0.55; n.inputs['Distortion'].default_value = 0.8
    nt.links.new(v, n.inputs['Vector'])
    w = nt.nodes.new('ShaderNodeTexWave'); w.wave_type = 'BANDS'; w.bands_direction = 'Y'
    w.inputs['Scale'].default_value = 1.1; w.inputs['Distortion'].default_value = 6; w.inputs['Detail'].default_value = 6
    nt.links.new(v, w.inputs['Vector'])
    mix = nt.nodes.new('ShaderNodeMix'); mix.data_type = 'FLOAT'; mix.inputs['Factor'].default_value = 0.2
    nt.links.new(n.outputs['Fac'], mix.inputs['A']); nt.links.new(w.outputs['Fac'], mix.inputs['B'])
    col = ramp(nt, mix.outputs['Result'], [(0.2, tones[0]), (0.5, tones[1]), (0.8, tones[2])])
    # poros finos escurecendo um pouco
    pv = coords(nt, angle_y, angle_z, (6, 160, 160))
    pn = nt.nodes.new('ShaderNodeTexNoise'); pn.inputs['Scale'].default_value = 2.0; pn.inputs['Detail'].default_value = 4
    nt.links.new(pv, pn.inputs['Vector'])
    pr = ramp(nt, pn.outputs['Fac'], [(0.35, '#d0d0d0'), (0.6, '#ffffff')])
    mul = nt.nodes.new('ShaderNodeMix'); mul.data_type = 'RGBA'; mul.blend_type = 'MULTIPLY'; mul.inputs['Factor'].default_value = 1
    nt.links.new(col, mul.inputs['A']); nt.links.new(pr, mul.inputs['B'])
    nt.links.new(mul.outputs['Result'], p.inputs['Base Color'])
    bump(nt, p, pn.outputs['Fac'], 0.04, 0.0005)  # só a textura dos poros: o relevo grande vem da escultura
    return m

def granite(name):
    m, nt, p = new_mat(name, 0.22)
    v = coords(nt, scale=(1, 1, 1))
    n = nt.nodes.new('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = 260; n.inputs['Detail'].default_value = 3
    nt.links.new(v, n.inputs['Vector'])
    c = ramp(nt, n.outputs['Fac'], [(0.0, '#151517'), (0.56, '#1d1d20'), (0.62, '#5c5a58'), (0.7, '#9a948c')], 'CONSTANT')
    vo = nt.nodes.new('ShaderNodeTexVoronoi'); vo.inputs['Scale'].default_value = 90
    nt.links.new(v, vo.inputs['Vector'])
    big = ramp(nt, vo.outputs['Distance'], [(0.0, '#3a3633'), (0.12, '#ffffff')], 'CONSTANT')
    mul = nt.nodes.new('ShaderNodeMix'); mul.data_type = 'RGBA'; mul.blend_type = 'MULTIPLY'; mul.inputs['Factor'].default_value = 1
    nt.links.new(c, mul.inputs['A']); nt.links.new(big, mul.inputs['B'])
    nt.links.new(mul.outputs['Result'], p.inputs['Base Color'])
    return m

def metal(name, color, rough, brushed=False):
    m, nt, p = new_mat(name, rough, 1.0)
    if brushed:
        v = coords(nt, scale=(2, 300, 300))
        n = nt.nodes.new('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = 3; n.inputs['Detail'].default_value = 6
        nt.links.new(v, n.inputs['Vector'])
        c = lin(color); c2 = '#%02x%02x%02x' % tuple(int(min(255, (x ** (1 / 2.2)) * 255 * 0.82)) for x in c[:3])
        nt.links.new(ramp(nt, n.outputs['Fac'], [(0.3, c2), (0.7, color)]), p.inputs['Base Color'])
        bump(nt, p, n.outputs['Fac'], 0.05, 0.0005)
    else:
        p.inputs['Base Color'].default_value = lin(color)
    return m

def plain(name, color, rough, metal_v=0.0):
    m, nt, p = new_mat(name, rough, metal_v); p.inputs['Base Color'].default_value = lin(color); return m

def felt(name, dark, light):
    m, nt, p = new_mat(name, 0.95)
    v = coords(nt, scale=(90, 90, 90))
    def img(f, cs):
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(os.path.join(FABRIC, f))
        t.image.colorspace_settings.name = cs; t.projection = 'BOX'; t.projection_blend = 0.3
        nt.links.new(v, t.inputs['Vector']); return t
    # cor: ruído fino e de baixo contraste (feltro escovado); a trama da foto em 90x vira moiré no bake
    tc = nt.nodes.new('ShaderNodeTexCoord')
    nz = nt.nodes.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 60; nz.inputs['Detail'].default_value = 12
    nz.inputs['Roughness'].default_value = 0.65
    nt.links.new(tc.outputs['Object'], nz.inputs['Vector'])
    nt.links.new(ramp(nt, nz.outputs['Fac'], [(0.3, dark), (0.7, light)]), p.inputs['Base Color'])
    nmap = img('Fabric006_1K-JPG_NormalGL.jpg', 'Non-Color')
    nm = nt.nodes.new('ShaderNodeNormalMap'); nm.inputs['Strength'].default_value = 0.06
    nt.links.new(nmap.outputs['Color'], nm.inputs['Color']); nt.links.new(nm.outputs['Normal'], p.inputs['Normal'])
    return m

# ------------------------------------------------------------------ regras por modelo
def faces(me):
    n = len(me.polygons)
    c = np.empty(n * 3); me.polygons.foreach_get('center', c)
    nm = np.empty(n * 3); me.polygons.foreach_get('normal', nm)
    return c.reshape(n, 3), nm.reshape(n, 3)

def part_of_faces(me):
    """rótulo de peça solta (0 = maior) por face"""
    bm = bmesh.new(); bm.from_mesh(me); bm.verts.ensure_lookup_table()
    lab = np.full(len(bm.verts), -1); parts = []
    for v in bm.verts:
        if lab[v.index] >= 0: continue
        k = len(parts); st = [v]; lab[v.index] = k; cnt = 0
        while st:
            a = st.pop(); cnt += 1
            for e in a.link_edges:
                b = e.other_vert(a)
                if lab[b.index] < 0: lab[b.index] = k; st.append(b)
        parts.append(cnt)
    order = np.argsort(parts)[::-1]; remap = np.empty(len(parts), int); remap[order] = np.arange(len(parts))
    fv = np.array([p.vertices[0] for p in me.polygons])
    return remap[lab[fv]]

def leg_angle(c, axis, c0, z0, slope):
    """pés em X: veio ao longo da perna, que sobe para um lado abaixo do cruzamento e para o outro acima"""
    s = np.sign((c[:, axis] - c0) * (c[:, 2] - z0)); s[s == 0] = 1
    return s * slope

def rules_mesa(me):
    c, nm = faces(me); x, y, z = c.T
    mats = [wood('tampo', ['#7a4a22', '#a86d36', '#c98f4e']), wood('perna_a', ['#74461f', '#a2682f', '#c08446'], angle_y=0),
            wood('perna_b', ['#74461f', '#a2682f', '#c08446']), wood('travessa', ['#74461f', '#a2682f', '#c08446']),
            metal('ferragem', '#3b3b3d', 0.45)]
    idx = np.zeros(len(z), int)
    legs = z < 0.905
    # pernas em X no plano yz (cruzamento y≈0.033, z≈0.555, ~55°): material do veio por diagonal
    ang = leg_angle(c, 1, 0.033, 0.555, 1)
    idx[legs & (ang > 0)] = 1; idx[legs & (ang < 0)] = 2
    idx[((z > 0.15) & (z < 0.24) | (z > 0.835) & (z < 0.89)) & (np.abs(x) < 0.25)] = 3
    idx[(np.abs(x) > 0.312) & (z > 0.82) & (z < 0.905) & (np.abs(x) < 0.42)] = 4  # dobradiças/travas sob o tampo
    idx[np.sqrt((y - 0.033) ** 2 + (z - 0.555) ** 2) < 0.013] = 4  # parafuso do X
    return mats, idx, {'perna_a': (math.radians(-55), 0, math.pi / 2), 'perna_b': (math.radians(55), 0, math.pi / 2), 'travessa': None}

def rules_cadeira(me):
    c, nm = faces(me); x, y, z = c.T
    mats = [wood('assento', ['#5e3417', '#8a5229', '#a86a38']), wood('perna_a', ['#5a3216', '#844e27', '#a26535']),
            wood('perna_b', ['#5a3216', '#844e27', '#a26535']), wood('montante', ['#5a3216', '#844e27', '#a26535']),
            metal('ferragem', '#3b3b3d', 0.45)]
    idx = np.ones(len(z), int)
    ang = leg_angle(c, 0, 0.02, 0.346, 1)
    idx[ang < 0] = 2
    idx[(z > 0.58) & (z < 0.67) & (np.abs(x) < 0.26)] = 0   # assento (veio em x)
    idx[z > 0.78] = 0                                       # encosto (veio em x)
    idx[(z > 0.17) & (z < 0.24) & (np.abs(x) < 0.18)] = 0   # apoio dos pés
    idx[(z >= 0.62) & (z <= 0.82) & (np.abs(x) > 0.13) & (np.abs(x) < 0.24)] = 3  # montantes do encosto (veio em z)
    return mats, idx, {'perna_a': (0, math.radians(50), 0), 'perna_b': (0, math.radians(-50), 0), 'montante': (0, math.pi / 2, 0)}

def rules_balcao(me):
    c, nm = faces(me); x, y, z = c.T
    mats = [wood('madeira', ['#3e2112', '#5e3419', '#7a4625'], angle_y=math.pi / 2), granite('granito'),
            metal('inox', '#b9bcbf', 0.32, brushed=True), metal('latao', '#b5893a', 0.3),
            metal('cromado', '#dcdcdc', 0.12), metal('aluminio', '#c4c7ca', 0.3, brushed=True)]
    idx = np.zeros(len(z), int)
    part = part_of_faces(me)
    idx[z >= 0.392] = 1
    well = ((z > 0.345) & (z < 0.392)) & (((x > -0.31) & (x < -0.16)) | ((x > 0.165) & (x < 0.32))) & (y > -0.31) & (y < 0.39)
    idx[well] = 2
    idx[(x > 0.18) & (x < 0.28) & (y > -0.15) & (y < 0.19) & (z > 0.40)] = 2   # cuba/escorredor no tampo
    idx[(x > -0.37) & (x < -0.21) & (y > -0.04) & (y < 0.22) & (z > 0.40)] = 5  # estufa
    idx[(x > 0.24) & (x < 0.43) & (y > -0.05) & (y < 0.13) & (z > 0.40)] = 4    # chopeira
    idx[(part > 0) | (z < 0.062)] = 3                                           # frontão e pés de latão
    return mats, idx, {'madeira': None}

def rules_sinuca(me):
    c, nm = faces(me); x, y, z = c.T
    mats = [wood('madeira', ['#2e180c', '#4a2814', '#673a1f']), felt('feltro', '#1a6635', '#217340'),
            plain('cacapa', '#141110', 0.6), plain('couro', '#2a1c14', 0.5), plain('madreperola', '#efe8da', 0.3),
            wood('tabela', ['#3a1f0f', '#5a3118', '#794525'])]
    idx = np.zeros(len(z), int)
    idx[z >= 0.358] = 5
    inside = (np.abs(x) < 0.455) & (np.abs(y) < 0.262) & (z >= 0.334) & (z < 0.358)
    idx[inside] = 1
    pockets = [(sx * 0.455, sy * 0.265) for sx in (-1, 1) for sy in (-1, 1)] + [(0, 0.272), (0, -0.272)]
    near = np.zeros(len(z), bool)
    for px, py in pockets:
        d = np.hypot(x - px, y - py)
        near |= d < 0.042
    idx[near & (z < 0.362)] = 2
    baskets = (z < 0.334) & (z > 0.18) & (np.abs(y) > 0.2) & ((np.abs(x) > 0.41) | (np.abs(x) < 0.045))
    idx[baskets] = 3
    dots = [(sx, sy * 0.279) for sx in (-0.264, -0.1265, 0.1265, 0.264) for sy in (-1, 1)] + \
           [(sx * 0.469, sy) for sx in (-1, 1) for sy in (-0.16, 0.0, 0.16)]
    for px, py in dots:
        idx[(np.hypot(x - px, y - py) < 0.0065) & (z >= 0.358)] = 4
    return mats, idx, {}

CFG = {
    'mesa': dict(rules=rules_mesa, ratio=0.028, res=2048),
    'cadeira': dict(rules=rules_cadeira, ratio=0.037, res=2048),
    'balcao': dict(rules=rules_balcao, ratio=0.08, res=4096),
    'sinuca': dict(rules=rules_sinuca, ratio=0.072, res=4096),
}[NAME]

# ------------------------------------------------------------------ cena
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
hi = next(o for o in bpy.data.objects if o.type == 'MESH'); hi.name = NAME + '_hi'
bpy.context.view_layer.objects.active = hi
bpy.ops.object.select_all(action='DESELECT'); hi.select_set(True)
bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM'); bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
mats, idx, rot = CFG['rules'](hi.data)
# rotações de veio específicas (definidas depois de criar o material: mapeamento do 1º nó Mapping)
for m in mats:
    r = rot.get(m.name)
    if r:
        for nd in m.node_tree.nodes:
            if nd.type == 'MAPPING' and tuple(nd.inputs['Scale'].default_value) == (1, 1, 1):
                nd.inputs['Rotation'].default_value = r
hi.data.materials.clear()
for m in mats: hi.data.materials.append(m)
hi.data.polygons.foreach_set('material_index', idx.astype(np.int32))
print('REGIOES', {m.name: int((idx == i).sum()) for i, m in enumerate(mats)})

lo = hi.copy(); lo.data = hi.data.copy(); lo.name = NAME
bpy.context.scene.collection.objects.link(lo)
d = lo.modifiers.new('dec', 'DECIMATE'); d.ratio = CFG['ratio']
bpy.context.view_layer.objects.active = lo; bpy.ops.object.modifier_apply(modifier='dec')
print('TRIS', sum(len(p.vertices) - 2 for p in lo.data.polygons))
bpy.ops.object.select_all(action='DESELECT'); lo.select_set(True)
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=0.002)
bpy.ops.object.mode_set(mode='OBJECT')
bpy.ops.object.shade_auto_smooth(angle=math.radians(40))

RES = CFG['res']
def image(n, cs):
    im = bpy.data.images.new(f'{NAME}_{n}', RES, RES, alpha=False); im.colorspace_settings.name = cs; return im
base, nrm, rgh, mtl, ao = image('base', 'sRGB'), image('normal', 'Non-Color'), image('rough', 'Non-Color'), image('metal', 'Non-Color'), image('ao', 'Non-Color')

final = bpy.data.materials.new(NAME); final.use_nodes = True; ft = final.node_tree; fp = ft.nodes['Principled BSDF']
target = ft.nodes.new('ShaderNodeTexImage')
lo.data.materials.clear(); lo.data.materials.append(final)
for p in lo.data.polygons: p.material_index = 0

sc = bpy.context.scene; sc.render.engine = 'CYCLES'
prefs = bpy.context.preferences.addons['cycles'].preferences
try:
    prefs.compute_device_type = 'METAL'; prefs.get_devices()
    for dv in prefs.devices: dv.use = True
    sc.cycles.device = 'GPU'
except Exception as e: print('cpu', e)
bk = sc.render.bake
bk.use_selected_to_active = True; bk.cage_extrusion = 0.004; bk.max_ray_distance = 0.01; bk.margin = 12

def run(kind, im, samples=1):
    target.image = im; ft.nodes.active = target
    sc.cycles.samples = samples
    bpy.ops.object.select_all(action='DESELECT'); hi.select_set(True); lo.select_set(True)
    bpy.context.view_layer.objects.active = lo
    bpy.ops.object.bake(type=kind); print('BAKED', kind, im.name)

def emit_from(sock_name):
    """liga a saída de cada material da malha alta a uma emissão do canal pedido (cor/rugosidade/metal puros)"""
    saved = []
    for m in mats:
        nt = m.node_tree; p = nt.nodes['Principled BSDF']; out = nt.nodes['Material Output']
        em = nt.nodes.new('ShaderNodeEmission'); src = p.inputs[sock_name]
        if src.is_linked: nt.links.new(src.links[0].from_socket, em.inputs['Color'])
        else:
            v = src.default_value; em.inputs['Color'].default_value = tuple(v) if hasattr(v, '__len__') else (v, v, v, 1)
        saved.append((nt, out, em)); nt.links.new(em.outputs['Emission'], out.inputs['Surface'])
    return saved
def restore(saved):
    for nt, out, em in saved:
        nt.links.new(nt.nodes['Principled BSDF'].outputs['BSDF'], out.inputs['Surface']); nt.nodes.remove(em)

for sock, im in (('Base Color', base), ('Roughness', rgh), ('Metallic', mtl)):
    s = emit_from(sock); run('EMIT', im); restore(s)
run('NORMAL', nrm)
run('AO', ao, 64)

def px(im):
    a = np.empty(RES * RES * 4, np.float32); im.pixels.foreach_get(a); return a.reshape(-1, 4)
b, a_o, r_, m_ = px(base), px(ao), px(rgh), px(mtl)
b[:, :3] *= (0.62 + 0.38 * a_o[:, :1])
base.pixels.foreach_set(b.ravel())
orm = image('orm', 'Non-Color'); o = np.ones_like(b); o[:, 0] = a_o[:, 0]; o[:, 1] = r_[:, 0]; o[:, 2] = m_[:, 0]
orm.pixels.foreach_set(o.ravel())
for im in (base, nrm, orm):
    im.filepath_raw = os.path.join(OUT, im.name + '.png'); im.file_format = 'PNG'; im.save()

# material final para o glTF: cor, normal e ORM (G=rugosidade, B=metal)
tb = target; tb.image = base; ft.links.new(tb.outputs['Color'], fp.inputs['Base Color'])
tn = ft.nodes.new('ShaderNodeTexImage'); tn.image = nrm
nm = ft.nodes.new('ShaderNodeNormalMap'); ft.links.new(tn.outputs['Color'], nm.inputs['Color']); ft.links.new(nm.outputs['Normal'], fp.inputs['Normal'])
to = ft.nodes.new('ShaderNodeTexImage'); to.image = orm
sp = ft.nodes.new('ShaderNodeSeparateColor'); ft.links.new(to.outputs['Color'], sp.inputs['Color'])
ft.links.new(sp.outputs['Green'], fp.inputs['Roughness']); ft.links.new(sp.outputs['Blue'], fp.inputs['Metallic'])

bpy.data.objects.remove(hi)
bpy.ops.object.select_all(action='DESELECT'); lo.select_set(True)
bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, NAME + '.glb'), use_selection=True,
                          export_image_format='JPEG', export_jpeg_quality=90)
print('EXPORTED', NAME)
