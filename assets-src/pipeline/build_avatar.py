# Uso: blender -b -P build_avatar.py -- <avatar.fbx> <m|f> <anim_dir> <out.glb>
# Importa um avatar Rocketbox, anexa os clipes de animação do mesmo gênero como Actions e exporta GLB.
import bpy, sys, os, glob

argv = sys.argv[sys.argv.index('--') + 1:]
avatar, gender, anim_dir, out = argv
CLIPS = {
    'idle': 'idle_neutral_01', 'look': 'idle_look_around_01', 'walk': 'walk_neutral_01', 'walk_cool': 'walk_cool_01',
    'walk_drunk': 'walk_drunk', 'run': 'run_neutral', 'sit': 'sit_table_idle_neutral_01', 'sit_think': 'sit_table_gestic_thoughtful',
    'sit_shrug': 'sit_table_gestic_shrug_01', 'cheer': 'cheer_01', 'cheer2': 'cheer_03', 'wave': 'wave_01',
    'talk': 'gestic_talk_excited_01', 'talk_calm': 'gestic_talk_relaxed_01', 'sad': 'gestic_listen_sad_01', 'angry': 'idle_angry_01',
    'drink': 'drink_drinking', 'drink_idle': 'drink_idle', 'laugh': 'gestic_laugh_loud', 'clap': 'claphands_01', 'drunk': 'idle_drunk_01',
}

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=avatar, automatic_bone_orientation=False)
arm = next(o for o in bpy.context.scene.objects if o.type == 'ARMATURE')
arm.animation_data_create()
for a in list(bpy.data.actions):
    bpy.data.actions.remove(a)

# Retarget em ESPAÇO DE MUNDO: cada FBX de animação do Rocketbox tem a própria pose de repouso, então
# copiar as Actions (rotações locais) trava os braços em T. Aqui o esqueleto do avatar copia a rotação
# mundial de cada osso do clipe (e a posição da pelve) e o resultado é "assado" em keyframes.
for name, clip in CLIPS.items():
    hits = glob.glob(os.path.join(anim_dir, '**', f'{gender}_{clip}.max.fbx'), recursive=True) \
        or glob.glob(os.path.join(anim_dir, '**', f'{"f" if gender == "m" else "m"}_{clip}.max.fbx'), recursive=True)
    if not hits:
        print('SEM CLIPE', name); continue
    path = sorted(hits, key=lambda h: '_xy' not in h)[0]  # prefere a versão sem deslocamento da raiz
    before = set(bpy.data.objects)
    bpy.ops.import_scene.fbx(filepath=path, automatic_bone_orientation=False)
    new = [o for o in bpy.data.objects if o not in before]
    src = next((o for o in new if o.type == 'ARMATURE' and o.animation_data and o.animation_data.action), None)
    if not src:
        print('SEM ESQUELETO', name)
    else:
        for pb in arm.pose.bones:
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
        for o in bpy.context.selected_objects:
            o.select_set(False)
        bpy.context.view_layer.objects.active = arm
        arm.select_set(True)
        bpy.ops.object.mode_set(mode='POSE')
        bpy.ops.pose.select_all(action='SELECT')
        arm.animation_data.action = None
        bpy.ops.nla.bake(frame_start=f0, frame_end=f1, step=2, only_selected=False, visual_keying=True,
                         clear_constraints=True, use_current_action=False, bake_types={'POSE'})
        bpy.ops.object.mode_set(mode='OBJECT')
        act = arm.animation_data.action
        act.name = name
        act.use_fake_user = True
        track = arm.animation_data.nla_tracks.new()
        track.name = name
        track.strips.new(name, f0, act)
        track.mute = True
        arm.animation_data.action = None
    for o in new:
        bpy.data.objects.remove(o, do_unlink=True)
for a in list(bpy.data.actions):
    if a.users == 0 and not a.use_fake_user:
        bpy.data.actions.remove(a)

# materiais: o FBX não traz caminhos úteis; remonta corpo/cabeça a partir de ../Textures
tex_dir = os.path.join(os.path.dirname(os.path.dirname(avatar)), 'Textures')
def tex(part, kind):
    hit = glob.glob(os.path.join(tex_dir, f'*_{part}_{kind}.*'))
    return bpy.data.images.load(hit[0]) if hit else None
opacity = glob.glob(os.path.join(tex_dir, '*opacity_color.*'))
for mat in bpy.data.materials:
    n_ = mat.name.lower()
    # Rocketbox: *_head (rosto, opaco), *_body e *_opacity (cabelo/cílios: usa a textura da cabeça + máscara)
    part = 'opacity' if 'opacity' in n_ else 'head' if 'head' in n_ else 'body' if 'body' in n_ else None
    if not part:
        print('MAT ignorado', mat.name); continue
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out_n = nt.nodes.new('ShaderNodeOutputMaterial')
    bsdf = nt.nodes.new('ShaderNodeBsdfPrincipled')
    bsdf.inputs['Roughness'].default_value = 0.6 if part == 'head' else 0.75
    nt.links.new(bsdf.outputs[0], out_n.inputs[0])
    col = tex('head' if part == 'opacity' else part, 'color')
    if col:
        n = nt.nodes.new('ShaderNodeTexImage'); n.image = col
        nt.links.new(n.outputs['Color'], bsdf.inputs['Base Color'])
    nor = tex('head' if part == 'opacity' else part, 'normal')
    if nor:
        nor.colorspace_settings.name = 'Non-Color'
        n = nt.nodes.new('ShaderNodeTexImage'); n.image = nor
        nm = nt.nodes.new('ShaderNodeNormalMap')
        nt.links.new(n.outputs['Color'], nm.inputs['Color'])
        nt.links.new(nm.outputs['Normal'], bsdf.inputs['Normal'])
    if part == 'opacity' and opacity and col:
        # cílios/sobrancelhas/cabelo: a máscara de opacidade vai para o ALFA da própria textura de cor,
        # assim o exportador gera o material com transparência (o jogo usa alphaTest 0.5)
        import numpy as np
        o = bpy.data.images.load(opacity[0])
        w, h = col.size
        if tuple(o.size) != (w, h):
            o.scale(w, h)
        px = np.empty(w * h * 4, dtype=np.float32); col.pixels.foreach_get(px)
        al = np.empty(w * h * 4, dtype=np.float32); o.pixels.foreach_get(al)
        px[3::4] = al[0::4]
        rgba = bpy.data.images.new(col.name + '_hair', w, h, alpha=True)
        rgba.pixels.foreach_set(px)
        rgba.pack()
        n = next(x for x in nt.nodes if x.type == 'TEX_IMAGE' and x.image == col)
        n.image = rgba
        nt.links.new(n.outputs['Alpha'], bsdf.inputs['Alpha'])
    print('MAT', mat.name, part, bool(col), bool(nor))

def fcurves_of(act):
    if hasattr(act, 'fcurves'):
        return act.fcurves
    out = []
    for layer in act.layers:
        for strip in layer.strips:
            for bag in strip.channelbags:
                out.append(bag.fcurves)
    return out

# animação: só rotação (e posição do quadril); escala e posição dos outros ossos não variam nesses clipes
for act in bpy.data.actions:
    groups = fcurves_of(act)
    for fcs in (groups if isinstance(groups, list) else [groups]):
        for fc in list(fcs):
            dp = fc.data_path
            keep_loc = 'Pelvis' in dp or '"Bip01"' in dp
            if dp.endswith('scale') or (dp.endswith('location') and not keep_loc):
                fcs.remove(fc)

# texturas: reduz para 1024 px (o GLB final ainda vai para KTX2/WebP no gltf-transform)
for img in bpy.data.images:
    MAX = 1024 if 'head' in img.name.lower() else 768  # rosto com mais detalhe que o corpo
    if img.size[0] > MAX:
        img.scale(MAX, int(img.size[1] * MAX / img.size[0]))
    img.file_format = 'PNG'

bpy.ops.export_scene.gltf(
    filepath=out, export_format='GLB', export_animations=True, export_animation_mode='NLA_TRACKS',
    export_image_format='WEBP', export_image_quality=80, export_yup=True, export_apply=False,
    export_optimize_animation_size=True, export_optimize_animation_keep_anim_armature=True,
    export_force_sampling=False, export_frame_step=2,  # 15 fps de chave; o three interpola
)
print('OK', out, len(arm.animation_data.nla_tracks), 'clipes')
