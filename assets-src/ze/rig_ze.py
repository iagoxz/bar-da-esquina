# Seu Zé: põe o esqueleto Rocketbox (Bip01) dos personagens do jogo na malha texturizada e reaproveita os 26 clipes.
# 1) encaixa as juntas no corpo (medidas da malha); 2) pesos automáticos; 3) gira cada osso para a orientação de
# repouso original e aplica como repouso (a malha acompanha) -> as rotações das animações valem sem distorcer.
# Uso: blender -b -P rig_ze.py -- <ze_textured.glb> <ze_antigo.glb (fonte do esqueleto e clipes)> <saida.glb>
import bpy, sys, numpy as np
from mathutils import Vector, Matrix

MESH, SRC, OUT = sys.argv[sys.argv.index('--') + 1:][:3]
S = 1.85  # malha vem com 1 m de altura; personagens do jogo têm ~1,85 m

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
for o in [o for o in bpy.data.objects if o.type == 'MESH']: bpy.data.objects.remove(o)
actions = list(bpy.data.actions)
bpy.ops.import_scene.gltf(filepath=MESH)
body = next(o for o in bpy.data.objects if o.type == 'MESH')
body.parent = None
body.matrix_world = Matrix.Scale(S, 4) @ body.matrix_world
bpy.context.view_layer.objects.active = body; body.select_set(True)
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
for o in [o for o in bpy.data.objects if o.type == 'EMPTY']: bpy.data.objects.remove(o)

def P(x, y, z): return Vector((x * S, y * S, z * S))
L = {  # cabeça de cada osso (lado esquerdo = +x); medidas da malha de 1 m
    'Bip01 Pelvis': P(0, 0.0, 0.42), 'Bip01 Spine': P(0, 0.0, 0.46), 'Bip01 Spine1': P(0, 0.005, 0.54),
    'Bip01 Spine2': P(0, 0.02, 0.62), 'Bip01 Neck': P(0, 0.035, 0.75), 'Bip01 Head': P(0, 0.025, 0.80),
    'Bip01 HeadNub': P(0, 0.02, 1.0),
    'Bip01 L Clavicle': P(0.03, 0.04, 0.73), 'Bip01 L UpperArm': P(0.185, 0.05, 0.69),
    'Bip01 L Forearm': P(0.225, 0.03, 0.575), 'Bip01 L Hand': P(0.29, -0.055, 0.485),
    'Bip01 L Thigh': P(0.09, 0.02, 0.39), 'Bip01 L Calf': P(0.098, 0.065, 0.155),
    'Bip01 L Foot': P(0.11, 0.06, 0.06), 'Bip01 L Toe0': P(0.125, -0.03, 0.015), 'Bip01 L Toe0Nub': P(0.13, -0.075, 0.015),
}
for k in list(L):
    if ' L ' in k:
        v = L[k]; L[k.replace(' L ', ' R ')] = Vector((-v.x, v.y, v.z))
CHILD = {  # para onde aponta cada osso da cadeia principal
    'Bip01 Pelvis': 'Bip01 Spine', 'Bip01 Spine': 'Bip01 Spine1', 'Bip01 Spine1': 'Bip01 Spine2', 'Bip01 Spine2': 'Bip01 Neck',
    'Bip01 Neck': 'Bip01 Head', 'Bip01 Head': 'Bip01 HeadNub',
}
for s in 'LR':
    CHILD.update({f'Bip01 {s} Clavicle': f'Bip01 {s} UpperArm', f'Bip01 {s} UpperArm': f'Bip01 {s} Forearm',
                  f'Bip01 {s} Forearm': f'Bip01 {s} Hand', f'Bip01 {s} Thigh': f'Bip01 {s} Calf',
                  f'Bip01 {s} Calf': f'Bip01 {s} Foot', f'Bip01 {s} Foot': f'Bip01 {s} Toe0', f'Bip01 {s} Toe0': f'Bip01 {s} Toe0Nub'})
FACE_K, HAND_K = 1.8, 1.9  # cabeça e mãos caricatas: escala dos ossos pequenos em volta delas

Mw = arm.matrix_world; Mi = Mw.inverted()
DEFORM = [n for n in L if not n.endswith('Nub')]
O = {b.name: (Mw @ b.head_local, b) for b in arm.data.bones}  # repouso original (mundo)
def anat_child(n):  # para onde o osso "aponta" anatomicamente
    if n in CHILD: return CHILD[n]
    if n.endswith('Hand'): return n.replace('Hand', 'Finger2')
    return None
def o_dir(n):
    c = anat_child(n); return (O[c][0] - O[n][0]).normalized()
HAND_TIP = {s: P(0.33 * (1 if s == 'L' else -1), -0.10, 0.40) for s in 'LR'}
def f_tail(n):
    c = anat_child(n)
    if n.endswith('Hand'): return HAND_TIP[n.split()[1]]
    return L[c]

# ---------------- 1) esqueleto auxiliar ao longo dos membros (pesos + pose de repouso do Rocketbox)
wa = bpy.data.objects.new('W', bpy.data.armatures.new('W')); bpy.context.scene.collection.objects.link(wa)
for o in bpy.context.selected_objects: o.select_set(False)
bpy.context.view_layer.objects.active = wa; wa.select_set(True)
bpy.ops.object.mode_set(mode='EDIT')
for n in DEFORM:
    e = wa.data.edit_bones.new(n); e.head = L[n]; e.tail = f_tail(n)
for n in DEFORM:
    p = O[n][1].parent
    while p and p.name not in DEFORM: p = p.parent
    if p: wa.data.edit_bones[n].parent = wa.data.edit_bones[p.name]
bpy.ops.object.mode_set(mode='OBJECT')

# pesos por calor numa cópia fechada (voxel) e transferidos para a malha do jogo
proxy = body.copy(); proxy.data = body.data.copy(); proxy.name = 'proxy'
bpy.context.scene.collection.objects.link(proxy)
rm = proxy.modifiers.new('rm', 'REMESH'); rm.mode = 'VOXEL'; rm.voxel_size = 0.012
for o in bpy.context.selected_objects: o.select_set(False)
bpy.context.view_layer.objects.active = proxy; proxy.select_set(True)
bpy.ops.object.modifier_apply(modifier='rm')
wa.select_set(True); bpy.context.view_layer.objects.active = wa
bpy.ops.object.parent_set(type='ARMATURE_AUTO')
print('PROXY sem peso', sum(1 for v in proxy.data.vertices if not any(g.weight > 1e-4 for g in v.groups)), 'de', len(proxy.data.vertices))
for vg in proxy.vertex_groups: body.vertex_groups.new(name=vg.name)
dt = body.modifiers.new('dt', 'DATA_TRANSFER'); dt.object = proxy
dt.use_vert_data = True; dt.data_types_verts = {'VGROUP_WEIGHTS'}; dt.vert_mapping = 'POLYINTERP_NEAREST'
dt.layers_vgroup_select_src = 'ALL'; dt.layers_vgroup_select_dst = 'NAME'
for o in bpy.context.selected_objects: o.select_set(False)
bpy.context.view_layer.objects.active = body; body.select_set(True)
bpy.ops.object.modifier_apply(modifier='dt')
bpy.data.objects.remove(proxy)

# pose o auxiliar com as direções do Rocketbox e "assa" essa pose na malha
for o in bpy.context.selected_objects: o.select_set(False)
bpy.context.view_layer.objects.active = wa; wa.select_set(True)
bpy.ops.object.mode_set(mode='POSE')
def pdepth(pb):
    d = 0
    while pb.parent: pb = pb.parent; d += 1
    return d
for pb in sorted(wa.pose.bones, key=pdepth):
    bpy.context.view_layer.update()
    head = pb.head.copy()
    cur = pb.matrix.to_3x3().normalized()
    rot = (pb.tail - pb.head).normalized().rotation_difference(o_dir(pb.name)).to_matrix()
    pb.matrix = Matrix.Translation(head) @ (rot @ cur).to_4x4()
bpy.context.view_layer.update()
new_head = {pb.name: wa.matrix_world @ pb.head for pb in wa.pose.bones}
bpy.ops.object.mode_set(mode='OBJECT')
am = body.modifiers.new('W', 'ARMATURE'); am.object = wa
for o in bpy.context.selected_objects: o.select_set(False)
bpy.context.view_layer.objects.active = body; body.select_set(True)
bpy.ops.object.modifier_apply(modifier='W')
bpy.data.objects.remove(wa)

# ---------------- 2) esqueleto final: juntas novas, orientação e roll originais (as animações valem como estão)
FACE_K, HAND_K = 1.8, 1.9
for o in bpy.context.selected_objects: o.select_set(False)
bpy.context.view_layer.objects.active = arm; arm.select_set(True)
bpy.ops.object.mode_set(mode='EDIT')
eb = arm.data.edit_bones
orig = {b.name: (b.head.copy(), b.tail.copy(), b.roll) for b in eb}
for b in eb: b.use_connect = False
def depth(b):
    d = 0
    while b.parent: b = b.parent; d += 1
    return d
H = {}
for b in sorted(eb, key=depth):
    h0 = orig[b.name][0]
    if b.name in new_head: H[b.name] = Mi @ new_head[b.name]
    elif b.name in L: H[b.name] = Mi @ L[b.name]  # pontas (Nub) da cadeia
    else:
        k = HAND_K if 'Finger' in b.name else FACE_K
        H[b.name] = H[b.parent.name] + (h0 - orig[b.parent.name][0]) * k
for b in eb:
    h0, t0, r0 = orig[b.name]
    b.head = H[b.name]; b.tail = H[b.name] + (t0 - h0); b.roll = r0
bpy.ops.object.mode_set(mode='OBJECT')
for b in arm.data.bones: b.use_deform = b.name in DEFORM
body.parent = arm; body.matrix_parent_inverse = arm.matrix_world.inverted()
m2 = body.modifiers.new('Armature', 'ARMATURE'); m2.object = arm
if arm.animation_data: arm.animation_data.action = None

# translação da pelve (sobe/desce ao andar e sentar) na proporção das pernas mais curtas
k = L['Bip01 Pelvis'].z / O['Bip01 Pelvis'][0].z
for a in actions:
    for fc in a.fcurves if hasattr(a, 'fcurves') else []:
        if fc.data_path == 'pose.bones["Bip01 Pelvis"].location':
            for kp in fc.keyframe_points:
                kp.co.y *= k; kp.handle_left.y *= k; kp.handle_right.y *= k
print('PELVE k', round(k, 3))

# clipes como faixas NLA (formato que o pipeline atual exporta)
ad = arm.animation_data or arm.animation_data_create()
ad.action = None
for t in list(ad.nla_tracks): ad.nla_tracks.remove(t)
for a in actions:
    tr = ad.nla_tracks.new(); tr.name = a.name
    st = tr.strips.new(a.name, int(a.frame_range[0]), a); st.name = a.name
    tr.mute = False
for o in bpy.context.selected_objects: o.select_set(False)
arm.select_set(True); body.select_set(True)
bpy.ops.export_scene.gltf(
    filepath=OUT, export_format='GLB', use_selection=True, export_animations=True, export_animation_mode='NLA_TRACKS',
    export_yup=True, export_apply=False, export_optimize_animation_size=True, export_def_bones=False,
    export_image_format='JPEG', export_jpeg_quality=90,
)
print('OK', OUT)
