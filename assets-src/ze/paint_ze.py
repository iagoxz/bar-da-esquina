# Pinta o Seu Zé (modelo Tripo, sem textura) por regiões medidas nas vistas ortográficas.
# Coordenadas do modelo importado: altura z 0..1, frente = -y, esquerda do personagem = +x.
# Gera o atributo de cor "Col" na malha original. Usado por bake_ze.py.
import bpy, numpy as np

def hexc(h):
    h = h.lstrip('#'); c = [int(h[i:i+2], 16) / 255 for i in (0, 2, 4)]
    return [((v + 0.055) / 1.055) ** 2.4 if v > 0.04045 else v / 12.92 for v in c] + [1.0]  # sRGB -> linear

C = {k: np.array(hexc(v)) for k, v in dict(
    skin='#d9956a', skin_red='#d27a5e', lip='#b9594a', hair='#2b201a', brow='#2b201a', mustache='#2f231c',
    eye_white='#f4efe6', pupil='#1c1410',
    shirt='#f1ede2', apron='#9b3326', badge='#e8b23a', towel='#f4f1ea', towel_stripe='#c0392b',
    shorts='#556b8e', sole='#2f5d8a', strap='#f2f2f2', watch='#2a2a2a', watch_face='#e9d9a6',
).items()}

def paint(ob):
    me = ob.data
    n = len(me.vertices)
    co = np.empty(n * 3); me.vertices.foreach_get('co', co); co = co.reshape(n, 3)
    x, y, z = co[:, 0], co[:, 1], co[:, 2]
    ax = np.abs(x)
    col = np.tile(C['shirt'], (n, 1))
    def put(mask, name): col[mask] = C[name]

    # ---------------- pernas, chinelo, bermuda
    put(z < 0.215, 'skin')
    put((z >= 0.215) & (z < 0.42), 'shorts')
    put(z < 0.022, 'sole')
    # tira do chinelo: arco fino sobre o peito do pé (frente do pé, logo acima da sola)
    put((z >= 0.022) & (z < 0.04) & (y < -0.04) & (y > -0.09), 'strap')

    # ---------------- tronco (camisa já é o padrão)
    torso = (z >= 0.42) & (z < 0.84)
    front = y < 0.0
    # avental: pala + saia, largura cresce para baixo
    xr = np.interp(z, [0.285, 0.45, 0.56, 0.70], [0.168, 0.157, 0.145, 0.095])
    apron = front & (z >= 0.285) & (z < 0.70) & (ax < xr)
    # alças da frente: dos cantos da pala até o pescoço
    t = np.clip((z - 0.70) / 0.10, 0, 1)
    sx = 0.092 - 0.017 * t
    apron |= front & (z >= 0.69) & (z < 0.745) & (np.abs(ax - sx) < 0.011)
    # alças nas costas, peça cruzada no meio e as abas da amarração
    back = y > 0.0
    apron |= back & (z >= 0.50) & (z < 0.80) & (ax > 0.044) & (ax < 0.068)
    apron |= back & (z >= 0.62) & (z < 0.69) & (ax < 0.018)
    apron |= back & (z >= 0.43) & (z < 0.48) & ((ax < 0.016) | ((ax > 0.105) & (ax < 0.13)))
    put(apron & (z >= 0.285), 'apron')
    # emblema na pala
    put(front & (z > 0.655) & (z < 0.695) & (x > -0.022) & (x < 0.016), 'badge')

    # pano de prato no ombro esquerdo (+x), na frente e passando pelo ombro
    towel = (x > 0.05) & (x < 0.15) & (((z > 0.60) & (z < 0.82) & (y < -0.02)) | ((z > 0.76) & (z < 0.85) & (x > 0.06)))
    put(towel, 'towel')
    put(towel & (np.mod(z, 0.045) < 0.009), 'towel_stripe')

    # ---------------- braços: manga até o cotovelo, pele, relógio no pulso esquerdo
    arm = (ax > 0.172) & (z > 0.39) & (z < 0.74) & ~towel
    sleeve = z > 0.60 + (ax - 0.18) * 1.1
    put(arm & ~sleeve, 'skin')
    put(arm & sleeve, 'shirt')
    watch = (x > 0.27) & (x < 0.335) & (z > 0.515) & (z < 0.565)
    put(watch, 'watch')
    put(watch & (y < -0.005) & (z > 0.527) & (z < 0.553), 'watch_face')

    # ---------------- pescoço, gola e cabeça
    neck_r = np.hypot(x, y - 0.01)
    head = z >= 0.80
    put(head, 'skin')
    collar = (z >= 0.76) & (neck_r > 0.072) & ((z < 0.80) | ((z < 0.835) & (y > 0.02))) & ~towel
    put(collar, 'shirt')
    put(front & (ax < 0.012 + 0.03 * (z - 0.735) / 0.065) & (z > 0.735) & (z < 0.80), 'skin')  # decote em V da polo
    # cabelo: topo, nuca e têmporas (orelhas ficam de fora)
    ears = (ax > 0.077) & (z > 0.83) & (z < 0.915) & (y < 0.05)
    hairline = 0.962 - 2.2 * np.clip(ax - 0.055, 0, None)
    hair = (z > hairline) | ((z > 0.85) & (y > 0.03))
    put(head & hair & ~ears, 'hair')
    face = head & (y < -0.03)
    # sobrancelhas
    put(face & (z > 0.934) & (z < 0.949) & (ax > 0.012) & (ax < 0.062), 'brow')
    # olhos pintados sobre as pálpebras: branco com pupila
    for sx_ in (-0.034, 0.033):
        e = ((x - sx_) / 0.019) ** 2 + ((z - 0.913) / 0.0105) ** 2
        put(face & (e < 1.0), 'eye_white')
        put(face & (e >= 1.0) & (e < 1.5) & (z > 0.915), 'brow')  # cílios na pálpebra de cima
        p = ((x - sx_ * 0.92) / 0.0072) ** 2 + ((z - 0.911) / 0.0085) ** 2
        put(face & (p < 1.0), 'pupil')
    # bigode: lados e base do nariz; nariz é a bola mais à frente
    nose = np.sqrt(x ** 2 + (y + 0.095) ** 2 + (z - 0.885) ** 2) < 0.031
    # bigode = o que se projeta à frente da face (referência: profundidade medida logo abaixo e acima dele)
    xs = np.linspace(-0.08, 0.08, 17)
    L = np.interp(x, xs, [-.013, -.041, -.049, -.055, -.062, -.068, -.078, -.081, -.081, -.081, -.076, -.068, -.063, -.054, -.048, -.038, -.03])
    U = np.interp(x, xs, [-.02, -.02, -.026, -.032, -.039, -.044, -.046, -.048, -.05, -.048, -.046, -.044, -.040, -.032, -.024, -.02, -.02])
    ref = L + (U - L) * np.clip((z - 0.852) / 0.053, 0, 1)
    put(face & (z > 0.853) & (z < 0.902) & (ax < 0.068) & (y < ref - 0.011) & ~nose, 'mustache')
    put(face & nose, 'skin_red')
    put(face & (z > 0.842) & (z < 0.854) & (ax < 0.03), 'lip')

    attr = me.color_attributes.get('Col') or me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
    attr.data.foreach_set('color', col.astype(np.float32).ravel())
    me.color_attributes.active_color = attr
    return attr
