# Direção de arte — Bar da Esquina

**Estilo:** Stylized 3D Cartoon / Semi-Realistic 3D — personagens cartunescos e expressivos num bar com materiais quase reais.
Referência de nível e de clima: o jogo *Capote* (Steam). É referência de qualidade e estilo; personagens, logo, interface e nomes são nossos.

## Pilares
1. **Stylized 3D:** personagens e cenários tridimensionais, com proporções artísticas, não realistas.
2. **Personagens exagerados:** cabeças, narizes, orelhas e expressões exageradas; silhueta reconhecível de longe.
3. **Materiais semi-realistas:** plástico, madeira, vidro, metal, tecido e cerâmica que lembram os objetos reais (texturas PBR CC0 do Poly Haven/ambientCG).
4. **Luz quente e cinematográfica:** fim de tarde, sombras suaves, cores saturadas, contraste firme.
5. **Aparência artesanal:** personagens com cara de esculpidos; cenário cheio de detalhes que contam a história do lugar.
6. **Cartoon realism:** personagens cartunizados num ambiente relativamente realista.

## Termos para gerar assets (prompts de IA 3D, briefing de artista)
`stylized 3D characters, exaggerated facial proportions, expressive cartoon characters, semi-realistic materials, handcrafted environment, warm cinematic lighting, rich environmental details, realistic shadows, vibrant color palette, organic shapes, high-quality indie game art direction.`

## Como isso aparece no código
- Cenário: modelos CC0 (Poly Haven) e objetos brasileiros modelados por script no Blender (`assets-src/props/`); bar montado e assado por `assets-src/bar/build_bar.py`.
- Personagens: avatares provisórios Rocketbox (`assets-src/pipeline/`) até os cartunescos ficarem prontos.

## Pipeline de renderização (iluminação híbrida)
| Camada | Onde | O que faz |
|---|---|---|
| Lightmap (Cycles) | `build_bar.py` → `lm_<grupo>.jpg` | Luz das luminárias, céu e todo o rebatido (inclusive o do sol), com sombras macias. **Sem** o sol direto. |
| Sol em tempo real | `Sun` em `BakedBar.tsx` | Mesma direção/cor do sol do Blender (lida do `bar.json`). Única luz com sombra (4096 alta / 2048 média, PCF). |
| Reflexos | `env.hdr` (retrato 360° do bar) | Especular de todo PBR; luz difusa só dos objetos dinâmicos (no cenário o difuso vem do lightmap). |
| Materiais | glTF exportado pelo Blender | `MeshStandardMaterial` com cor (sRGB), normal, roughness, metal e AO (lineares). Ajuste de reflexo por material em `tune()`. |
| Pós | `World.tsx` | N8AO (contato de dinâmicos), SMAA, bloom leve só nas lâmpadas, tone mapping AgX. |

Regras: não somar `AmbientLight`/`HemisphereLight` (o lightmap já é a luz ambiente); não criar outra luz com sombra; trocar cor/textura de material **não** exige novo bake (o lightmap guarda só a irradiância), mas mudar luz ou geometria exige.

## Biblioteca de materiais (CC0)
Baixada por `python3 -I assets-src/bar/fetch_textures.py` para `client/public/textures/` (`<id>_diff|nor|rough|ao|metal.jpg`).

| Superfície | Material | Escala (m por repetição) |
|---|---|---|
| Piso de ladrilho antigo octogonal com tozetinho | procedural (`gen_octagon_floor`): tom por peça, borda boleada e lascada, rejunte sujo, trilha de desgaste | 2,0 (peças de 25 cm) |
| Azulejo da parede (barrado) | ambientCG Tiles049 tingido de bege | 0,9 |
| Pintura envelhecida das paredes internas e forro | Poly Haven painted_plaster_wall 2K | 2,5 / 2,0 |
| Reboco com imperfeições (fachada, vizinhos) | Poly Haven white_plaster_rough_02 2K, tingido | 2,5 |
| Madeira gasta (friso, prateleiras) | Poly Haven wood_table_worn | 1,0 |
| Vigas | Poly Haven dark_wood | 1,2 |
| Balcão, mesas, cadeiras, sinucas | modelos texturizados (`assets-src/props-new/out`) | — |
| Metal pintado da geladeira | ambientCG PaintedMetal004 (metal só onde a tinta lascou) | 1,0 |
| Alumínio dos ventiladores | ambientCG Metal050B | 0,5 |
| Feltro da sinuca / tabela | ambientCG Fabric034 tingido de verde | 0,5 |
| Pano de mesa xadrez | ambientCG Fabric080 | — |
| Vidro das garrafas | liso (roughness 0,04), reflexo forte do env | — |
| Plástico | ambientCG Plastic010 / texturas dos modelos Poly Haven | 1,0 |
