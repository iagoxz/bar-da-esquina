# Baixa os materiais PBR CC0 usados pelo bar (Poly Haven e ambientCG) para client/public/textures.
# Uso (da raiz):  python3 -I assets-src/bar/fetch_textures.py
# Convenção de nomes: <id>_diff.jpg (sRGB), <id>_nor.jpg, <id>_rough.jpg, <id>_ao.jpg (dados lineares).
import io, json, os, sys, urllib.request, zipfile

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'client', 'public', 'textures')
ACG_DIR = os.path.join(ROOT, 'assets-src', 'props', 'ambientcg')
UA = {'User-Agent': 'bar-da-esquina-asset-fetch/1.0'}

# Poly Haven: id -> resolução (2k só para superfícies grandes)
POLYHAVEN = {
    'white_plaster_rough_02': '2k',  # reboco da fachada e vizinhos (tingido)
    'painted_plaster_wall': '2k',    # pintura envelhecida das paredes internas
    'wood_table_worn': '1k',         # madeira gasta do balcão e prateleiras
}
PH_MAPS = {'diff': 'Diffuse', 'nor': 'nor_gl', 'rough': 'Rough', 'ao': 'AO'}

# ambientCG: id -> mapas (1K)
AMBIENTCG = ['Fabric034', 'Fabric080', 'Metal050B', 'Tiles049', 'PaintedMetal004']
ACG_MAPS = {'diff': 'Color', 'nor': 'NormalGL', 'rough': 'Roughness', 'ao': 'AmbientOcclusion', 'metal': 'Metalness'}


def get(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=120) as r:
        return r.read()


def polyhaven(id_, res):
    files = json.loads(get(f'https://api.polyhaven.com/files/{id_}'))
    for short, key in PH_MAPS.items():
        dst = os.path.join(OUT, f'{id_}_{short}.jpg')
        if key not in files:
            continue
        if os.path.exists(dst) and res == '1k':
            continue
        url = files[key][res]['jpg']['url']
        open(dst, 'wb').write(get(url))
        print('PH', id_, short, res)


def ambientcg(id_):
    d = os.path.join(ACG_DIR, id_)
    os.makedirs(d, exist_ok=True)
    if not any(f.endswith('_Color.jpg') for f in os.listdir(d)):
        z = zipfile.ZipFile(io.BytesIO(get(f'https://ambientcg.com/get?file={id_}_1K-JPG.zip')))
        for n in z.namelist():
            if n.endswith('.jpg') and '/' not in n:
                open(os.path.join(d, n), 'wb').write(z.read(n))
    for short, key in ACG_MAPS.items():
        src = os.path.join(d, f'{id_}_1K-JPG_{key}.jpg')
        if os.path.exists(src):
            open(os.path.join(OUT, f'{id_}_{short}.jpg'), 'wb').write(open(src, 'rb').read())
    print('ACG', id_, sorted(f for f in os.listdir(d) if f.endswith('.jpg')))


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    for i, r in POLYHAVEN.items():
        polyhaven(i, r)
    for i in AMBIENTCG:
        ambientcg(i)
    print('OK')
