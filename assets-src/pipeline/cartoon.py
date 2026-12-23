# Gera um personagem cartunesco "esculpido" em volta do esqueleto Rocketbox (Bip01) e transfere as animações.
# Uso: blender -b -P cartoon.py -- <id> <anim_root> <out.glb> [--quick]
#   --quick: só idle + walk (para prévias rápidas)
import bpy, sys, os, glob, math
from mathutils import Vector, Matrix, Quaternion

argv = sys.argv[sys.argv.index('--') + 1:]
CID, ANIM_ROOT, OUT = argv[:3]
QUICK = '--quick' in argv

# ------------------------------------------------------------------ personagens
# Cores em sRGB hex. Medidas em metros (raios). Tudo caricato de propósito.
CHARS = {
    'ze': dict(  # dono do bar: barrigudo, careca, bigodão, regata e avental, pano de prato no ombro
        shirt_pat=('rib', '#d9d4c6'), pants_pat=('denim', None), apron_pat=('canvas', None),
        gender='m', skin='#d9956a', shirt='#f3f0e6', pants='#3a4a6e', shoes='#4a3020', hair='#2a1d16',
        head=0.18, belly=0.39, chest=0.24, hips=0.23, arm=0.07, leg=0.1, hand=0.072, nose=0.052, nose_color='#d77c62',
        hair_style='bald', mustache=True, sleeveless=True, apron='#8a2d22', towel=('#f2f2f2', '#c0392b'), brows=0.022,
    ),
    'cida': dict(  # aposentada do dominó: baixinha, coque grisalho, óculos, vestido florido
        shirt_pat=('floral', '#fff3e6'),
        gender='f', skin='#b67a52', shirt='#d65a7a', pants='#d65a7a', shoes='#efe4d2', hair='#d4cfc8',
        head=0.185, belly=0.27, chest=0.17, hips=0.26, arm=0.05, leg=0.07, hand=0.06, nose=0.044, nose_color='#b06a48',
        hair_style='bun', glasses=True, dress=True, brows=0.014, scale=0.84,
    ),
    'biscoito': dict(  # malandro da sinuca: magro, comprido, boné pra trás, regata listrada, bermuda, chinelo
        shirt_pat=('stripes_h', '#1f3b73'), pants_pat=('canvas', None),
        gender='m', skin='#7d4c2e', shirt='#e67e22', pants='#5e7034', shoes='#2a2a2a', hair='#141414',
        head=0.155, belly=0.11, chest=0.14, hips=0.13, arm=0.044, leg=0.058, hand=0.062, nose=0.046, nose_color='#6e3f25', arm_min=0.052, leg_min=0.062,
        hair_style='cap', cap='#c0392b', shorts=True, chain=True, brows=0.016, scale=1.08,
    ),
    'tonho': dict(
        shirt_pat=('plaid', '#1b4a3d'), pants_pat=('canvas', None), apron_pat=('canvas', None),
        gender='m', skin='#e8b48c', shirt='#2f6f5e', pants='#2c2c34', shoes='#1d1d1d', hair='#7a7a7a',
        head=0.17, belly=0.24, chest=0.19, hips=0.18, arm=0.058, leg=0.08, hand=0.068, nose=0.048, nose_color='#d89574',
        hair_style='short', mustache=True, apron='#f6f1e4', brows=0.02,
    ),
    'juvenal': dict(
        shirt_pat=('stripes_v', '#e67e22'), pants_pat=('canvas', None),
        gender='m', skin='#d9a17a', shirt='#1f3b73', pants='#1f1f1f', shoes='#f2f2f2', hair='#3a2a1a',
        head=0.17, belly=0.27, chest=0.19, hips=0.18, arm=0.058, leg=0.078, hand=0.068, nose=0.05, nose_color='#d47c5c',
        hair_style='short', shorts=True, brows=0.02,
    ),
    'marlene': dict(
        shirt_pat=('dots', '#2e8b57'),
        gender='f', skin='#8d5a3b', shirt='#f2c230', pants='#2e8b57', shoes='#c0392b', hair='#1a1010',
        head=0.17, belly=0.17, chest=0.16, hips=0.2, arm=0.05, leg=0.07, hand=0.06, nose=0.042, nose_color='#7a4a30',
        hair_style='curly', dress=True, brows=0.014,
    ),
    'kelvinho': dict(
        shirt_pat=('fabric', None), pants_pat=('denim', None),
        gender='m', skin='#f0c7a0', shirt='#7d5ba6', pants='#4a6fa5', shoes='#eeeeee', hair='#5a3b1e',
        head=0.165, belly=0.14, chest=0.15, hips=0.15, arm=0.046, leg=0.066, hand=0.06, nose=0.04, nose_color='#e3a888',
        hair_style='curly', glasses=True, brows=0.014, scale=1.02,
    ),
}
C = CHARS[CID]
# exagero cartunesco global: cabeça, mãos e membros maiores que o real
C['head'] *= 1.35; C['hand'] *= 1.45; C['arm'] = max(C['arm'] * 1.2, C.get('arm_min', 0.066)); C['leg'] = max(C['leg'], C.get('leg_min', 0.078)); C['nose'] *= 1.25

CLIPS = {
    'idle': 'idle_neutral_01', 'walk': 'walk_neutral_01', 'look': 'idle_look_around_01', 'walk_cool': 'walk_cool_01',
    'walk_drunk': 'walk_drunk', 'run': 'run_neutral', 'sit': 'sit_table_idle_neutral_01', 'sit_think': 'sit_table_gestic_thoughtful',
    'sit_shrug': 'sit_table_gestic_shrug_01', 'cheer': 'cheer_01', 'cheer2': 'cheer_03', 'wave': 'wave_01',
    'talk': 'gestic_talk_excited_01', 'talk_calm': 'gestic_talk_relaxed_01', 'sad': 'gestic_listen_sad_01', 'angry': 'idle_angry_01',
    'drink': 'drink_drinking', 'drink_idle': 'drink_idle', 'laugh': 'gestic_laugh_loud', 'clap': 'claphands_01', 'drunk': 'idle_drunk_01',
}
if QUICK:
    CLIPS = {k: CLIPS[k] for k in ('idle', 'walk', 'cheer')}


def clip_path(clip, gender):
    for g in (gender, 'f' if gender == 'm' else 'm'):
        hits = glob.glob(os.path.join(ANIM_ROOT, '**', f'{g}_{clip}.max.fbx'), recursive=True)
        if hits:
            return sorted(hits, key=lambda h: '_xy' not in h)[0]
    return None


def hexcol(h):
    h = h.lstrip('#')
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c] + [1]


def material(name, color, rough=0.75, metal=0.0):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = hexcol(color)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    return m


def import_armature(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.fbx(filepath=path, automatic_bone_orientation=False)
    new = [o for o in bpy.data.objects if o not in before]
    arm = next(o for o in new if o.type == 'ARMATURE' and o.animation_data and o.animation_data.action and any(b.name == 'Bip01 Pelvis' for b in o.data.bones))
    return arm, new


# ------------------------------------------------------------------ esqueleto base
bpy.ops.wm.read_factory_settings(use_empty=True)
rig, junk = import_armature(clip_path('idle_neutral_01', C['gender']))
for o in junk:
    if o is not rig:
        bpy.data.objects.remove(o, do_unlink=True)
rig.name = 'Rig'
rig.animation_data.action = None
bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode='POSE')
# pose de construção: braços abertos ~45° para a malha do braço não se fundir ao tronco
W = rig.matrix_world
for side, sign in (('L', -1), ('R', 1)):  # sinal: L fica em +X, girar em -Y abre o braço
    pb = rig.pose.bones[f'Bip01 {side} UpperArm']
    bpy.context.view_layer.update()
    mw = W @ pb.matrix
    p = mw.to_translation()
    rot = Matrix.Translation(p) @ Matrix.Rotation(sign * math.radians(42), 4, 'Y') @ Matrix.Translation(-p)
    pb.matrix = W.inverted() @ rot @ mw
bpy.context.view_layer.update()
bpy.ops.pose.armature_apply(selected=False)
bpy.ops.object.mode_set(mode='OBJECT')
bpy.context.view_layer.update()


def J(name):
    """posição de mundo da junta (cabeça do osso)"""
    return rig.matrix_world @ rig.data.bones[f'Bip01 {name}'].head_local


FWD = Vector((0, -1, 0))  # Rocketbox olha para -Y no Blender
UP = Vector((0, 0, 1))
S = C.get('scale', 1.0)

# ------------------------------------------------------------------ metaballs
def mball(name, threshold=0.32, res=0.012):
    mb = bpy.data.metaballs.new(name)
    mb.resolution = res
    mb.render_resolution = res
    mb.threshold = threshold
    ob = bpy.data.objects.new(name, mb)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def ball(ob, co, r, stiff=2.0):
    e = ob.data.elements.new(type='BALL')
    e.co = co
    e.radius = r
    e.stiffness = stiff
    return e


def ellip(ob, co, sx, sy, sz, stiff=2.0, rot=None):
    e = ob.data.elements.new(type='ELLIPSOID')
    e.co = co
    e.radius = 1.0
    e.size_x, e.size_y, e.size_z = sx, sy, sz
    e.stiffness = stiff
    if rot is not None:
        e.rotation = rot
    return e


def capsule(ob, a, b, r, stiff=2.0):
    """cápsula de a até b com raio r (metaball CAPSULE alinhada ao segmento)"""
    d = b - a
    e = ob.data.elements.new(type='CAPSULE')
    e.co = (a + b) / 2
    e.radius = r
    e.size_x = d.length / 2
    e.rotation = Vector((1, 0, 0)).rotation_difference(d.normalized())
    e.stiffness = stiff
    return e


def limb(ob, a, b, r0, r1, n=3, stiff=2.0):
    """membro afunilado e liso: cápsulas encadeadas com raio decrescente"""
    for i in range(n):
        t0, t1 = i / n, (i + 1) / n
        capsule(ob, a.lerp(b, t0), a.lerp(b, t1), r0 + (r1 - r0) * (t0 + t1) / 2, stiff)


pelvis, spine, spine1, spine2 = J('Pelvis'), J('Spine'), J('Spine1'), J('Spine2')
neck, head = J('Neck'), J('Head')
H = head + UP * (0.0 + C['head'] * 0.6) + FWD * 0.015  # centro da cabeça cartunesca (maior, apoiada no pescoço)
sh = {s: J(f'{s} UpperArm') for s in 'LR'}
el = {s: J(f'{s} Forearm') for s in 'LR'}
wr = {s: J(f'{s} Hand') for s in 'LR'}
hip = {s: J(f'{s} Thigh') for s in 'LR'}
kn = {s: J(f'{s} Calf') for s in 'LR'}
an = {s: J(f'{s} Foot') for s in 'LR'}
to = {s: J(f'{s} Toe0') for s in 'LR'}

parts = {}

# pele: cabeça, pescoço, braços (se regata), mãos, pernas (se bermuda/vestido)
skin = mball('Skin')
ellip(skin, H, C['head'] * 1.02, C['head'] * 0.95, C['head'] * 1.0, 2.2)
ellip(skin, H + Vector((0, -0.035, -C['head'] * 0.5)), C['head'] * 0.92, C['head'] * 0.8, C['head'] * 0.55, 2.0)  # mandíbula/bochechas
capsule(skin, neck - UP * 0.02, head + UP * 0.04, 0.078)
for s in 'LR':
    side = 1 if s == 'L' else -1
    # mão: palma + dedão, grandona
    hand_dir = (wr[s] - el[s]).normalized()
    pc = wr[s] + hand_dir * C['hand'] * 0.9
    hq = UP.rotation_difference(hand_dir)
    ellip(skin, pc, C['hand'] * 0.62, C['hand'] * 0.75, C['hand'] * 0.72, 2.2, rot=hq)  # palma
    # 4 dedos gordinhos de desenho animado, abertos em leque na direção frente-trás
    for i, off in enumerate((-0.5, -0.17, 0.17, 0.5)):
        base = pc + hand_dir * (C['hand'] * 0.55) + FWD * (off * C['hand'] * 0.95)
        tip = base + hand_dir * (C['hand'] * (0.62 if abs(off) < 0.3 else 0.5)) + FWD * (off * C['hand'] * 0.25)
        capsule(skin, base, tip, C['hand'] * 0.17, 2.5)
    # polegar para a frente
    tb = pc + FWD * (C['hand'] * 0.55)
    capsule(skin, tb, tb + FWD * (C['hand'] * 0.45) + hand_dir * (C['hand'] * 0.3), C['hand'] * 0.18, 2.5)
    limb(skin, el[s], wr[s], C['arm'] * 1.15, C['arm'] * 0.95, 3)
    if C.get('sleeveless'):
        limb(skin, sh[s] + (el[s] - sh[s]) * 0.1, el[s], C['arm'] * 1.4, C['arm'] * 1.15, 4)
    if C.get('shorts') or C.get('dress'):
        limb(skin, kn[s], an[s] - UP * 0.01, C['leg'] * 1.1, C['leg'] * 0.85)
    # orelhas
    ellip(skin, H + Vector((side * C['head'] * 0.82, 0.01, -0.01)), 0.028, 0.04, 0.05, 2.0)
parts['skin'] = (skin, material('skin', C['skin'], 0.55))

# nariz caricato separado (cor própria, levemente avermelhado)
nose = mball('Nose')
ellip(nose, H + FWD * (C['head'] * 0.98) + Vector((0, 0, -0.01)), C['nose'] * 0.8, C['nose'], C['nose'] * 0.75, 3.0)
parts['nose'] = (nose, material('nose', C['nose_color'], 0.5))

# camisa / vestido
shirt = mball('Shirt')
capsule(shirt, pelvis + UP * 0.05, spine2 + UP * 0.06, max(C['chest'], C['belly']) * 0.8, 1.6)  # base contínua do tronco
capsule(shirt, sh['L'] + (spine2 - sh['L']) * 0.2, sh['R'] + (spine2 - sh['R']) * 0.2, C['chest'] * 0.42)  # linha dos ombros
ellip(shirt, spine2 + FWD * 0.01 + UP * 0.03, C['chest'] * 1.15, C['chest'] * 0.85, C['chest'] * 0.9, 2.0)
ellip(shirt, spine1 + FWD * C['belly'] * 0.35, C['belly'] * 1.0, C['belly'] * 0.95, C['belly'] * 1.1, 1.4)
ellip(shirt, spine + FWD * C['belly'] * 0.25, C['belly'] * 0.95, C['belly'] * 0.9, C['belly'] * 0.95, 1.4)
for s in 'LR':
    ball(shirt, sh[s] + (spine2 - sh[s]) * 0.15, C['arm'] * 1.55, 2.0)  # ombro
    if not C.get('sleeveless'):
        limb(shirt, sh[s], sh[s].lerp(el[s], 0.55 if C.get('dress') else 0.7), C['arm'] * 1.6, C['arm'] * 1.45, 3)
if C.get('dress'):
    # saia em sino até o joelho
    zt, zb = pelvis.z + 0.02, kn['L'].z + 0.02
    for i in range(12):
        t = i / 11
        ellip(shirt, Vector((pelvis.x, pelvis.y + 0.01, zt - t * (zt - zb))), C['hips'] * (1.0 + t * 0.5), C['hips'] * (0.9 + t * 0.4), 0.06, 1.2)
parts['shirt'] = (shirt, material('shirt', C['shirt'], 0.85))

# calça / bermuda
if not C.get('dress'):
    pants = mball('Pants')
    ellip(pants, pelvis + UP * 0.02, C['hips'] * 1.1, C['hips'] * 0.85, C['hips'] * 0.75, 2.0)
    for s in 'LR':
        end = kn[s] + UP * 0.04 if C.get('shorts') else an[s] - UP * 0.005
        limb(pants, hip[s], kn[s], C['leg'] * 1.25, C['leg'] * 1.0, 4)
        if not C.get('shorts'):
            limb(pants, kn[s], end, C['leg'] * 1.0, C['leg'] * 0.95, 4)
        else:
            ball(pants, kn[s] + UP * 0.06, C['leg'] * 1.15, 2.0)
    parts['pants'] = (pants, material('pants', C['pants'], 0.9))

# sapatos (chinelo para bermuda), exagerados
shoes = mball('Shoes')
for s in 'LR':
    tip = to[s] + FWD * 0.06
    base = Vector((an[s].x, an[s].y + 0.02, 0.055))
    ball(shoes, Vector((an[s].x, an[s].y, max(0.07, an[s].z - 0.01))), C['leg'] * 0.85, 2.0)  # cano do sapato envolve o tornozelo
    ellip(shoes, base.lerp(Vector((tip.x, tip.y, 0.05)), 0.45), 0.07, 0.15, 0.055 if not C.get('shorts') else 0.03, 2.0,
          rot=Vector((0, -1, 0)).rotation_difference((Vector((tip.x, tip.y, 0)) - Vector((base.x, base.y, 0))).normalized()))
parts['shoes'] = (shoes, material('shoes', C['shoes'], 0.6))

# cabelo
hs = C['hair_style']
hair = mball('Hair')
R = C['head']
if hs == 'bald':
    for a in range(-5, 6):  # coroa de cabelo atrás e dos lados
        ang = math.radians(90 + a * 17)
        ball(hair, H + Vector((math.cos(ang) * R * 0.92, math.sin(ang) * R * 0.92, -0.01)), 0.045, 2.5)
elif hs == 'short':
    ellip(hair, H + UP * 0.045 + Vector((0, 0.03, 0)), R * 1.05, R * 1.03, R * 0.96, 2.0)
    # mechas penteadas para trás: dão volume e leitura de "cabelo" em vez de "capacete"
    for i in range(-3, 4):
        x = i * R * 0.24
        ellip(hair, H + Vector((x, 0.0, R * 0.78 - abs(i) * R * 0.06)), R * 0.17, R * 0.75, R * 0.2, 2.2,
              rot=Quaternion((1, 0, 0), -0.15))
    ellip(hair, H + FWD * (R * 0.72) + UP * (R * 0.62), R * 0.7, R * 0.22, R * 0.22, 2.2)  # topete
elif hs == 'bun':
    ellip(hair, H + UP * 0.04 + Vector((0, 0.03, 0)), R * 1.08, R * 1.06, R * 1.0, 2.0)
    # coque volumoso com voltas + mechas puxadas de trás
    for k in range(6):
        a = k * math.pi / 3
        ball(hair, H + UP * (R * 1.08) + Vector((math.cos(a) * R * 0.22, 0.08 + math.sin(a) * R * 0.22, 0)), R * 0.3, 2.2)
    ball(hair, H + UP * (R * 1.2) + Vector((0, 0.08, 0)), R * 0.32, 2.2)
    for i in range(-3, 4):
        ellip(hair, H + Vector((i * R * 0.26, R * 0.2, R * 0.6)), R * 0.15, R * 0.6, R * 0.18, 2.2)
elif hs == 'curly':
    for i in range(22):
        ang = i * 2.39996
        zz = 0.2 + (i % 5) * 0.17
        v = Vector((math.cos(ang) * math.sqrt(1 - zz * zz), math.sin(ang) * math.sqrt(1 - zz * zz) * 0.9 + 0.15, zz))
        ball(hair, H + v * R * 1.0, R * 0.38, 2.5)
elif hs == 'cap':
    pass
if len(hair.data.elements):
    parts['hair'] = (hair, material('hair', C['hair'], 0.9))
else:
    bpy.data.objects.remove(hair, do_unlink=True)

# avental (Zé/Tonho): camada na frente da barriga
if C.get('apron'):
    ap = mball('Apron')
    ellip(ap, spine1 + FWD * (C['belly'] * 0.72) + UP * -0.04, C['belly'] * 0.75, C['belly'] * 0.4, C['belly'] * 0.95, 2.0)
    ellip(ap, spine + FWD * (C['belly'] * 0.62) + UP * -0.14, C['belly'] * 0.72, C['belly'] * 0.38, C['belly'] * 0.85, 2.0)
    parts['apron'] = (ap, material('apron', C['apron'], 0.9))

# ------------------------------------------------------------------ malhas
meshes = []
for key, (ob, mat) in parts.items():
    bpy.context.view_layer.objects.active = ob
    for o in bpy.context.selected_objects:
        o.select_set(False)
    ob.select_set(True)
    bpy.ops.object.convert(target='MESH')
    me = bpy.context.view_layer.objects.active
    me.name = key
    me.data.materials.clear()
    me.data.materials.append(mat)
    # acabamento "esculpido": remesh por voxel + suavização, depois reduz para o orçamento do jogo
    rm = me.modifiers.new('remesh', 'REMESH'); rm.mode = 'VOXEL'; rm.voxel_size = 0.008; rm.use_smooth_shade = True
    sm = me.modifiers.new('smooth', 'CORRECTIVE_SMOOTH'); sm.iterations = 6; sm.smooth_type = 'LENGTH_WEIGHTED'; sm.use_only_smooth = True
    dc = me.modifiers.new('dec', 'DECIMATE'); dc.ratio = {'skin': 0.11, 'shirt': 0.08}.get(key, 0.07)
    for m in list(me.modifiers):
        bpy.ops.object.modifier_apply(modifier=m.name)
    bpy.ops.object.shade_smooth()
    meshes.append(me)


# acessórios rígidos (presos à cabeça) feitos de primitivas
def prim(kind, loc, scale, mat, rot=(0, 0, 0), **kw):
    if kind == 'sphere':
        bpy.ops.mesh.primitive_uv_sphere_add(segments=20, ring_count=12, location=loc, rotation=rot)
    elif kind == 'torus':
        bpy.ops.mesh.primitive_torus_add(location=loc, rotation=rot, major_radius=kw.get('R', 1), minor_radius=kw.get('r', 0.1), major_segments=24, minor_segments=8)
    elif kind == 'cyl':
        bpy.ops.mesh.primitive_cylinder_add(vertices=20, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.scale = scale
    bpy.ops.object.transform_apply(scale=True, rotation=True)
    bpy.ops.object.shade_smooth()
    o.data.materials.append(mat)
    o['rigid'] = 'Bip01 Head'
    meshes.append(o)
    return o


white = material('eye_white', '#fbfaf5', 0.25)
iris = material('eye_iris', '#2b1a10', 0.15)
hairm = material('hair', C['hair'], 0.9)
FEAT = {}  # osso do rosto -> centro da peça (pivô das expressões)
skinm = material('skin', C['skin'], 0.55)
for s in (1, -1):
    side = 'L' if s == 1 else 'R'
    eye = H + FWD * (R * 0.86) + Vector((s * R * 0.34, 0, R * 0.18))
    prim('sphere', eye, (R * 0.24, R * 0.16, R * 0.27), white)
    o = prim('sphere', eye + FWD * (R * 0.13) + Vector((0, 0, -R * 0.02)), (R * 0.11, R * 0.06, R * 0.13), iris)
    o['rigid'] = f'Bip01 {side}Eye'
    # pálpebra: meia cúpula da cor da pele, aberta acima do olho; desce no "blink"
    lid = prim('sphere', eye + FWD * 0.004 + UP * (R * 0.2), (R * 0.26, R * 0.18, R * 0.12), skinm)
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='DESELECT'); bpy.ops.object.mode_set(mode='OBJECT')
    for v in lid.data.vertices:
        v.select = (lid.matrix_world @ v.co).z < eye.z + R * 0.2
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.delete(type='VERT'); bpy.ops.object.mode_set(mode='OBJECT')
    lid['rigid'] = f'Bip01 {side}EyeBlinkTop'
    FEAT[f'Bip01 {side}EyeBlinkTop'] = eye
    # sobrancelha grossa
    bc = eye + UP * (R * 0.3) + FWD * 0.012
    o = prim('sphere', bc, (R * 0.27, C['brows'] * 0.8, C['brows']), hairm, rot=(0, s * -0.15, 0))
    o['rigid'] = f'Bip01 {side}InnerEyebrow'
    FEAT[f'Bip01 {side}InnerEyebrow'] = bc
if C.get('mustache'):
    for s in (1, -1):
        prim('sphere', H + FWD * (R * 0.98) + Vector((s * R * 0.26, 0, -R * 0.36)), (R * 0.36, R * 0.14, R * 0.15), hairm, rot=(0, s * 0.35, 0))
        prim('sphere', H + FWD * (R * 0.9) + Vector((s * R * 0.5, 0, -R * 0.48)), (R * 0.18, R * 0.1, R * 0.12), hairm, rot=(0, s * 0.9, 0))  # pontas
mouth = material('mouth', '#5a1f1a', 0.5)
mo = prim('torus', H + FWD * (R * 0.9) + Vector((0, 0, -R * 0.42)), (1, 0.5, 0.8), mouth, rot=(math.pi / 2, 0, 0), R=R * 0.3, r=R * 0.055)
cz = H.z - R * 0.42
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='DESELECT'); bpy.ops.object.mode_set(mode='OBJECT')
for v in mo.data.vertices:
    v.select = v.co.z > cz + R * 0.02  # remove a metade de cima: sobra o sorriso
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.delete(type='VERT'); bpy.ops.object.mode_set(mode='OBJECT')
mo['rigid'] = 'MOUTH'  # pesos por vértice: cantos e mandíbula
MOUTH_C = H + FWD * (R * 0.9) + Vector((0, 0, -R * 0.42))
if C.get('glasses'):
    fr = material('glasses', '#1d1d1d', 0.3, 0.5)
    for s in (1, -1):
        prim('torus', H + FWD * (R * 1.0) + Vector((s * R * 0.34, 0, R * 0.18)), (1, 1, 1), fr, rot=(math.pi / 2, 0, 0), R=R * 0.3, r=R * 0.035)
if C.get('cap'):
    cm = material('cap', C['cap'], 0.7)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=12, location=H + UP * (R * 0.18))
    cap = bpy.context.active_object
    cap.scale = (R * 1.06, R * 1.06, R * 0.78)
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='DESELECT'); bpy.ops.object.mode_set(mode='OBJECT')
    for v in cap.data.vertices:  # meia esfera
        v.select = v.co.z < 0
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.delete(type='VERT'); bpy.ops.object.mode_set(mode='OBJECT')
    bpy.ops.object.transform_apply(scale=True); bpy.ops.object.shade_smooth(); cap.data.materials.append(cm); cap['rigid'] = 'Bip01 Head'; meshes.append(cap)
    prim('cyl', H + UP * (R * 0.22) - FWD * (R * 0.95), (R * 0.6, R * 0.55, 0.012), cm, rot=(math.radians(-12), 0, 0))  # aba virada pra trás
if C.get('chain'):
    prim('torus', neck + UP * 0.01 + FWD * 0.03, (1, 1, 1), material('gold', '#e2b33c', 0.25, 1.0), rot=(math.radians(70), 0, 0), R=0.085, r=0.007)
if C.get('towel'):
    tw = material('towel', C['towel'][0], 0.9)
    o = prim('sphere', sh['L'] + UP * 0.06 + Vector((-0.02, 0.02, 0)), (0.07, 0.12, 0.03), tw, rot=(0.3, 0, 0.5))
    o['rigid'] = 'Bip01 L Clavicle'

# ------------------------------------------------------------------ cor por vértice com sombreado de cavidade
# Cada vértice recebe a cor do material x "dirt" (escurece dobras e junções): visual de peça esculpida e pintada.
def bake_vertex_color(o, dirt):
    base = o.data.materials[0].node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value
    attr = o.data.color_attributes.new('Col', 'BYTE_COLOR', 'CORNER')
    o.data.color_attributes.active_color = attr
    if dirt:
        for x in bpy.context.selected_objects:
            x.select_set(False)
        o.select_set(True)
        bpy.context.view_layer.objects.active = o
        for d in attr.data:
            d.color = (1, 1, 1, 1)
        bpy.ops.object.mode_set(mode='VERTEX_PAINT')
        bpy.ops.paint.vertex_color_dirt(blur_strength=1.0, blur_iterations=2, clean_angle=180, dirt_angle=0, dirt_only=False, normalize=True)
        bpy.ops.object.mode_set(mode='OBJECT')
    for d in attr.data:
        k = d.color[0] if dirt else 1.0
        k = 0.55 + 0.45 * k  # sombreado suave, não sujeira
        d.color = (base[0] * k, base[1] * k, base[2] * k, 1)

PARTS = set(parts.keys())

# ------------------------------------------------------------------ estampas de tecido (geradas por código)
import numpy as np

def rgb(h):
    return np.array(hexcol(h)[:3]) if h else None

def make_pattern(kind, c1, c2, n=512):
    """imagem RGBA linear (o Blender converte), lado a lado sem emenda"""
    y, x = np.mgrid[0:n, 0:n] / n
    rng = np.random.default_rng(abs(hash(kind)) % 2**32)
    col = np.broadcast_to(c1, (n, n, 3)).copy()
    weave = 1 + 0.05 * np.sin(x * n * np.pi) * np.sin(y * n * np.pi) + rng.normal(0, 0.025, (n, n))  # trama do tecido
    if kind == 'stripes_h':
        col[(np.floor(y * 6) % 2) == 1] = c2
    elif kind == 'stripes_v':
        col[(np.floor(x * 8) % 2) == 1] = c2
    elif kind == 'rib':
        weave *= 1 + 0.06 * np.sign(np.sin(x * 40 * np.pi))
    elif kind == 'plaid':
        a = (np.floor(x * 6) % 2 == 0).astype(float); b = (np.floor(y * 6) % 2 == 0).astype(float)
        m = (a * 0.5 + b * 0.5)[..., None]
        col = col * (1 - m) + np.broadcast_to(c2, (n, n, 3)) * m
        thin = ((np.abs((x * 12) % 1 - 0.5) < 0.04) | (np.abs((y * 12) % 1 - 0.5) < 0.04))
        col[thin] = col[thin] * 0.6 + 0.4
    elif kind == 'dots':
        d = np.hypot((x * 6) % 1 - 0.5, (y * 6) % 1 - 0.5)
        col[d < 0.18] = c2
    elif kind == 'floral':
        for _ in range(26):
            cx, cy, r = rng.random(), rng.random(), 0.028 + rng.random() * 0.018
            for k in range(5):
                a = k * 2 * np.pi / 5 + cx * 6
                px, py = cx + np.cos(a) * r, cy + np.sin(a) * r
                dx = (x - px + 0.5) % 1 - 0.5; dy = (y - py + 0.5) % 1 - 0.5
                col[np.hypot(dx, dy) < r * 0.75] = c2
            dx = (x - cx + 0.5) % 1 - 0.5; dy = (y - cy + 0.5) % 1 - 0.5
            col[np.hypot(dx, dy) < r * 0.45] = rgb('#f2c230')
        leaf = rng.random((n, n)) < 0  # reservado
    elif kind == 'denim':
        weave *= 1 + 0.12 * np.sin((x + y) * n * np.pi / 3)
        col = col * (0.9 + 0.2 * rng.random((n, n, 1)))
    elif kind == 'canvas':
        weave *= 1 + 0.08 * (np.sin(x * n * np.pi / 2) + np.sin(y * n * np.pi / 2)) / 2
    col = np.clip(col * weave[..., None], 0, 1)
    # as cores foram calculadas em linear; a imagem é sRGB
    col = np.where(col <= 0.0031308, col * 12.92, 1.055 * np.power(col, 1 / 2.4) - 0.055)
    img = bpy.data.images.new(f'pat_{kind}', n, n)
    px = np.concatenate([col, np.ones((n, n, 1))], axis=2).astype(np.float32)
    img.pixels.foreach_set(px.ravel())
    img.pack()
    return img

def cyl_uv(o, tiles_u=4, per_m=4.0):
    """UV cilíndrica em volta do eixo vertical do corpo; costura atrás e sem esticar"""
    me = o.data
    uv = me.uv_layers.new(name='UVMap')
    cx, cy = pelvis.x, pelvis.y
    mw = o.matrix_world
    for poly in me.polygons:
        us = []
        for li in poly.loop_indices:
            p = mw @ me.vertices[me.loops[li].vertex_index].co
            u = (math.atan2(p.x - cx, -(p.y - cy)) / (2 * math.pi) + 0.5)  # 0/1 nas costas
            us.append((li, u, p.z * per_m))
        lo = min(u for _, u, _ in us); hi = max(u for _, u, _ in us)
        for li, u, v in us:
            if hi - lo > 0.5 and u < 0.5:
                u += 1.0
            uv.data[li].uv = (u * tiles_u, v)

PATTERN = {'shirt': C.get('shirt_pat'), 'pants': C.get('pants_pat'), 'apron': C.get('apron_pat')}

for o in meshes:
    bake_vertex_color(o, o.name in PARTS)

def vc_material(name, rough, metal=0.0, image=None):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes['Principled BSDF']
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    if image:
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = image
        nt.links.new(t.outputs['Color'], b.inputs['Base Color'])
    else:
        ca = nt.nodes.new('ShaderNodeVertexColor'); ca.layer_name = 'Col'
        nt.links.new(ca.outputs['Color'], b.inputs['Base Color'])
    return m

FINISH = {'skin': 0.5, 'nose': 0.45, 'eye_white': 0.2, 'eye_iris': 0.1, 'mouth': 0.5, 'gold': 0.25, 'glasses': 0.3}
vc_mats = {}
for o in meshes:
    old = o.data.materials[0].name
    pat = PATTERN.get(o.name)
    if pat:
        base = o.data.materials[0].node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value
        c1 = np.array(base[:3])
        img = make_pattern(pat[0], c1, rgb(pat[1]) if pat[1] else c1)
        cyl_uv(o)
        # a cor agora vem da estampa: o vértice guarda só o sombreado (cinza)
        for d in o.data.color_attributes['Col'].data:
            k = max(d.color[0] / max(c1[0], 1e-3), d.color[1] / max(c1[1], 1e-3), d.color[2] / max(c1[2], 1e-3))
            k = min(1.0, k)
            d.color = (k, k, k, 1)
        o.data.materials[0] = vc_material(f'pat_{o.name}', 0.9, 0.0, img)
        continue
    r = FINISH.get(old, 0.85)
    metal = 1.0 if old == 'gold' else 0.0
    key = (r, metal)
    if key not in vc_mats:
        vc_mats[key] = vc_material(f'vc_{r}_{metal}', r, metal)
    o.data.materials[0] = vc_mats[key]

# todas as partes precisam de UV para juntar numa malha só
for o in meshes:
    if not o.data.uv_layers:
        o.data.uv_layers.new(name='UVMap')

# ------------------------------------------------------------------ junta, pesa e prende ao esqueleto
for o in bpy.context.selected_objects:
    o.select_set(False)
rigid = {o.name: o.get('rigid') for o in meshes}
for o in meshes:
    o.select_set(True)
bpy.context.view_layer.objects.active = meshes[0]

# pesos: cada vértice pertence aos ossos mais próximos (por distância ao segmento), com transição suave
SEG = []
def seg(bone, a, b):
    SEG.append((f'Bip01 {bone}', a, b))
seg('Pelvis', pelvis, spine); seg('Spine', spine, spine1); seg('Spine1', spine1, spine2); seg('Spine2', spine2, neck)
seg('Neck', neck, head); seg('Head', head, H + UP * 0.2)
for s in 'LR':
    seg(f'{s} Clavicle', J(f'{s} Clavicle'), sh[s]); seg(f'{s} UpperArm', sh[s], el[s]); seg(f'{s} Forearm', el[s], wr[s])
    seg(f'{s} Hand', wr[s], wr[s] + (wr[s] - el[s]).normalized() * 0.15)
    seg(f'{s} Thigh', hip[s], kn[s]); seg(f'{s} Calf', kn[s], an[s]); seg(f'{s} Foot', an[s], to[s]); seg(f'{s} Toe0', to[s], to[s] + FWD * 0.08)

def dist_seg(p, a, b):
    ab = b - a
    t = max(0.0, min(1.0, (p - a).dot(ab) / max(ab.length_squared, 1e-9)))
    return (p - (a + ab * t)).length

TORSO = {'Bip01 Pelvis', 'Bip01 Spine', 'Bip01 Spine1', 'Bip01 Spine2'}
ARMS = {n for n, _, _ in SEG if any(k in n for k in ('Clavicle', 'UpperArm', 'Forearm', 'Hand'))}
LEGS = {n for n, _, _ in SEG if any(k in n for k in ('Thigh', 'Calf', 'Foot', 'Toe'))}
ALLOWED = {
    'apron': TORSO,
    'pants': TORSO | LEGS,
    'shoes': LEGS,
    'shirt': None if not C.get('dress') else TORSO | ARMS | {'Bip01 Neck'} | {n for n in LEGS if 'Thigh' in n},
}
for o in meshes:
    groups = {name: o.vertex_groups.new(name=name) for name, _, _ in SEG}
    allowed = ALLOWED.get(o.name)
    mw = o.matrix_world
    fixed = rigid.get(o.name)
    for v in o.data.vertices:
        if fixed == 'MOUTH':
            p = mw @ v.co
            t = (p.x - MOUTH_C.x) / (R * 0.3)  # -1 (direita) .. 1 (esquerda)
            for bone, w in (('Bip01 LMouthCorner', max(0.0, t)), ('Bip01 RMouthCorner', max(0.0, -t)), ('Bip01 MJaw', 1 - abs(t))):
                if w > 0.01:
                    (o.vertex_groups.get(bone) or o.vertex_groups.new(name=bone)).add([v.index], min(1.0, w), 'REPLACE')
            continue
        if fixed:
            groups.setdefault(fixed, o.vertex_groups.get(fixed) or o.vertex_groups.new(name=fixed)).add([v.index], 1.0, 'REPLACE')
            continue
        p = mw @ v.co
        ds = sorted(((dist_seg(p, a, b), n) for n, a, b in SEG if not allowed or n in allowed))[:3]
        # cabeça é rígida: tudo acima do pescoço vai 100% para Head
        if p.z > head.z + 0.02 and abs(p.x - head.x) < 0.3:
            ds = [(0.0, 'Bip01 Head')]
        ws = [(1.0 / (d * d + 1e-4) ** 2, n) for d, n in ds]
        tot = sum(w for w, _ in ws)
        for w, n in ws:
            if w / tot > 0.02:
                groups[n].add([v.index], w / tot, 'REPLACE')

bpy.ops.object.join()
body = bpy.context.view_layer.objects.active
body.name = 'Body'
body.parent = rig
body.matrix_parent_inverse = rig.matrix_world.inverted()
mod = body.modifiers.new('arm', 'ARMATURE')
mod.object = rig
if S != 1.0:
    rig.scale = rig.scale * S

# ------------------------------------------------------------------ transfere animações (espaço de mundo + bake)
FACE_KEYS = ('Eye', 'Eyebrow', 'Mouth', 'Jaw', 'Lip', 'Tongue', 'Masseter', 'Caninus', 'Cheek', 'Nose', 'Upperlip')
BODY_BONES = {b.name for b in rig.data.bones if not any(k in b.name for k in FACE_KEYS)}
rig.animation_data_create()
for name, clip in CLIPS.items():
    path = clip_path(clip, C['gender'])
    if not path:
        print('SEM CLIPE', name)
        continue
    src, junk = import_armature(path)
    src.scale = src.scale * S
    for pb in rig.pose.bones:
        if pb.name not in src.pose.bones:
            continue
        c = pb.constraints.new('COPY_ROTATION')
        c.target = src; c.subtarget = pb.name
        c.target_space = c.owner_space = 'WORLD'
        if pb.name == 'Bip01 Pelvis':
            c2 = pb.constraints.new('COPY_LOCATION')
            c2.target = src; c2.subtarget = pb.name
            c2.target_space = c2.owner_space = 'WORLD'
    f0, f1 = [int(x) for x in src.animation_data.action.frame_range]
    bpy.context.view_layer.objects.active = rig
    for o in bpy.context.selected_objects:
        o.select_set(False)
    rig.select_set(True)
    bpy.ops.object.mode_set(mode='POSE')
    bpy.ops.pose.select_all(action='DESELECT')
    for pb in rig.pose.bones:  # o rosto fica livre para os clipes de expressão
        sel = pb.name in BODY_BONES
        if hasattr(pb, 'select'): pb.select = sel
        else: pb.bone.select = sel
    rig.animation_data.action = None
    bpy.ops.nla.bake(frame_start=f0, frame_end=f1, step=2, only_selected=True, visual_keying=True,
                     clear_constraints=True, use_current_action=False, bake_types={'POSE'})
    bpy.ops.object.mode_set(mode='OBJECT')
    act = rig.animation_data.action
    act.name = name
    act.use_fake_user = True
    tr = rig.animation_data.nla_tracks.new(); tr.name = name
    tr.strips.new(name, f0, act); tr.mute = True
    rig.animation_data.action = None
    for o in junk:
        bpy.data.objects.remove(o, do_unlink=True)
    print('CLIPE', name, f1 - f0)

# ------------------------------------------------------------------ expressões faciais (clipes só dos ossos do rosto)
Wm = rig.matrix_world
def scaled(v):
    return Vector((v.x * S, v.y * S, v.z * S))

def face_pose(moves):
    # moves: osso -> (deslocamento no mundo, rotação em torno de +Y em graus, pivô no mundo)
    for name, (off, deg, piv) in moves.items():
        pb = rig.pose.bones.get(name)
        if not pb:
            continue
        rest_w = Wm @ pb.bone.matrix_local
        piv = scaled(piv) if piv is not None else rest_w.to_translation()
        D = Matrix.Translation(scaled(off)) @ Matrix.Translation(piv) @ Matrix.Rotation(math.radians(deg), 4, 'Y') @ Matrix.Translation(-piv)
        pb.matrix = Wm.inverted() @ D @ rest_w
        bpy.context.view_layer.update()

def key_face(names, frame):
    for name in names:
        pb = rig.pose.bones.get(name)
        if pb:
            pb.keyframe_insert('location', frame=frame)
            pb.keyframe_insert('rotation_quaternion' if pb.rotation_mode == 'QUATERNION' else 'rotation_euler', frame=frame)

def reset_face(names):
    for name in names:
        pb = rig.pose.bones.get(name)
        if pb:
            pb.location = (0, 0, 0); pb.rotation_quaternion = (1, 0, 0, 0); pb.rotation_euler = (0, 0, 0)
    bpy.context.view_layer.update()

Z = Vector((0, 0, 0))
U = lambda k: Vector((0, 0, R * k))
SIDEWAYS = lambda k: Vector((R * k, 0, 0))
BL, BR = 'Bip01 LInnerEyebrow', 'Bip01 RInnerEyebrow'
ML, MR, JAW = 'Bip01 LMouthCorner', 'Bip01 RMouthCorner', 'Bip01 MJaw'
LL, LR = 'Bip01 LEyeBlinkTop', 'Bip01 REyeBlinkTop'
FACES = {
    'face_happy': {BL: (U(0.05), 0, FEAT[BL]), BR: (U(0.05), 0, FEAT[BR]), ML: (U(0.07) + SIDEWAYS(0.03), 0, None), MR: (U(0.07) - SIDEWAYS(0.03), 0, None)},
    'face_sad': {BL: (U(0.03), 18, FEAT[BL]), BR: (U(0.03), -18, FEAT[BR]), ML: (U(-0.08), 0, None), MR: (U(-0.08), 0, None), LL: (U(-0.06), 0, None), LR: (U(-0.06), 0, None)},
    'face_angry': {BL: (U(-0.05), -22, FEAT[BL]), BR: (U(-0.05), 22, FEAT[BR]), ML: (U(-0.04), 0, None), MR: (U(-0.04), 0, None), LL: (U(-0.05), 0, None), LR: (U(-0.05), 0, None)},
    'face_surprise': {BL: (U(0.1), 0, FEAT[BL]), BR: (U(0.1), 0, FEAT[BR]), JAW: (U(-0.07), 0, None)},
}
FACE_BONES = [BL, BR, ML, MR, JAW, LL, LR]
bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode='POSE')
for name, moves in FACES.items():
    act = bpy.data.actions.new(name); act.use_fake_user = True
    rig.animation_data.action = act
    reset_face(FACE_BONES); face_pose(moves); key_face(FACE_BONES, 1); key_face(FACE_BONES, 20)
    tr = rig.animation_data.nla_tracks.new(); tr.name = name; tr.strips.new(name, 1, act); tr.mute = True
    rig.animation_data.action = None
    reset_face(FACE_BONES)
# piscar: fecha e abre em ~0,25 s
act = bpy.data.actions.new('blink'); act.use_fake_user = True
rig.animation_data.action = act
for f, k in ((1, 0.0), (4, -0.22), (8, 0.0)):
    reset_face(FACE_BONES)
    face_pose({LL: (U(k), 0, None), LR: (U(k), 0, None)}) if k else None
    key_face([LL, LR], f)
tr = rig.animation_data.nla_tracks.new(); tr.name = 'blink'; tr.strips.new('blink', 1, act); tr.mute = True
rig.animation_data.action = None
reset_face(FACE_BONES)
bpy.ops.object.mode_set(mode='OBJECT')

for a in list(bpy.data.actions):
    if a.users == 0 and not a.use_fake_user:
        bpy.data.actions.remove(a)

# ------------------------------------------------------------------ exporta
for o in bpy.context.selected_objects:
    o.select_set(False)
rig.select_set(True); body.select_set(True)
bpy.ops.export_scene.gltf(
    filepath=OUT, export_format='GLB', use_selection=True, export_animations=True, export_animation_mode='NLA_TRACKS',
    export_yup=True, export_apply=False, export_optimize_animation_size=True, export_def_bones=True,
    export_vertex_color='ACTIVE', export_image_format='WEBP',
)
tris = sum(len(p.vertices) - 2 for p in body.data.polygons)
print('OK', OUT, 'tris', tris, 'clipes', len(rig.animation_data.nla_tracks))
