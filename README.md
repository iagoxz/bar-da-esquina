# 🍺 Bar da Esquina 3D

Bar de esquina brasileiro, multiplayer, no navegador. O próprio bar é o lobby: você entra, anda pela calçada de pedra portuguesa, conversa, chega perto de uma mesa e senta para jogar.

## Rodar

Requer Node 20+.

```bash
npm install
```

```bash
npm run dev
```

- Cliente (Vite): http://localhost:5173 — servidor (Colyseus): porta 3001; em dev o cliente conecta direto nela (`SERVER_PORT` muda a porta).
- Para jogar com outro computador da mesma rede: abra `http://SEU-IP:5173` nele (o Vite já escuta em todas as interfaces).
- Duas abas do mesmo navegador = dois jogadores (o token de sessão é por aba).
- **Não precisa reiniciar ao atualizar o código.** O cliente se atualiza sozinho (Vite). O servidor reinicia sozinho (`tsx watch`) e, em desenvolvimento, grava o estado do bar a cada segundo em `server/.dev-state-<porta>.json` e o restaura ao subir: jogadores, mesas, códigos de sala e partidas em andamento continuam, e os navegadores reconectam na mesma cadeira. Se a página recarregar estando no bar, ela entra de volta sozinha. (Em produção, `npm start`, o estado fica só na memória.)

Produção (um processo só, serve o build e o WebSocket na mesma porta):

```bash
npm run build && npm start
```

Portas: `PORT` (servidor, padrão 3001) e `SERVER_PORT` (para onde o Vite faz proxy em dev).

## Testes

```bash
npm test
```

- `shared/src/domino.test.ts` — regras, incluindo 300 partidas aleatórias completas checando invariantes (28 peças sempre, corrente consistente, vencedor ≥ alvo).
- `client/src/scene/dominoLayout.test.ts` — a corrente nunca se sobrepõe nem invade a zona das mãos.
- `server/test/e2e.ts` — sobe o servidor real, conecta 2 clientes, chat + anti-spam, sala privada por código, recusa de jogada fora da vez, e joga uma partida inteira.

```bash
npm run typecheck
```

## Testar sozinho
Crie uma sala privada no jogo, copie o código e rode um jogador-robô que entra e joga quando for a vez dele (dominó, truco ou sinuca):

```bash
npm run bot -w server -- CODIGO
```

## Como jogar
`WASD` anda · `Shift` corre · clique na tela para girar a câmera (Esc solta) · `E` senta · `F` assiste · `Enter` conversa · 💬 frases rápidas e emojis (aparecem em balão sobre o personagem).
- **Dominó:** clique numa peça destacada; se ela encaixa nas duas pontas, clique na ponta que brilha.
- **Truco:** clique na carta; TRUCO!/SEIS!/NOVE!/DOZE! no painel; "Jogar encoberta" a partir da 2ª vaza.
- **Sinuca:** mova o mouse para mirar, segure e puxe para baixo para dar força, solte para tacar; efeito na bolinha do painel; Q/E mira fina; V visão de cima.

## O que está pronto (Fases 1, 2 e 3)
- **Bar 3D navegável**: fachada amarela com barra vermelha e platibanda com letreiro, toldo listrado, portas de aço enroladas, calçada em L, orelhão, poste, casas do outro lado da rua, céu de fim de tarde. Dentro: piso de lajota, azulejo azul e branco, balcão com estufa de salgados e caixa registradora, prateleiras de garrafas (instanciadas), geladeira iluminada, quadro de preços a giz, cartazes ("Fiado só amanhã", forró, campeonato de dominó, time da várzea), jukebox, ventiladores que oscilam, lâmpadas penduradas, engradados, plantas, TV com futebol fictício sincronizado entre todos.
- **Personagens**: Seu Zé, Dona Cida e Biscoito (jogáveis) + NPCs; animações de idle, caminhar/correr sem deslizar, sentar, comemorar, frustração, acenar, conversar.
- **Câmeras**: terceira pessoa com colisão; primeira pessoa sentado; órbita de espectador; transições suaves.
- **Multiplayer real**: presença, interpolação, reconexão com retomada da cadeira/mão, chat do bar e da mesa (rate limit, anti-repetição, sanitização, silenciar), balões de fala.
- **Mesas**: placas com status visível de longe (livre / aguardando n/m / jogando + espectadores), interação por proximidade.
- **Salas**: procurar partida (matchmaking real em mesas públicas), sala privada com código de 5 letras, copiar código e link de convite (`?sala=CODIGO`), configurações (jogadores, pontos, espectadores), "pronto" de cada jogador.
- **Dominó completo** ([regras](docs/REGRAS-DOMINO.md)) com peças 3D, mão em pé, corrente que dobra nas bordas, destaque de jogadas válidas, compra, passe, timer de turno, resultado da rodada com mãos reveladas, placar e confete.
- **Áudio**: burburinho, ventiladores e torcida da TV espaciais, forrozinho sintetizado na jukebox, sons de peça e interface; volumes configuráveis.
- **Qualidade gráfica**: baixa / média / alta.

## O que falta (honesto)
| Item | Estado |
|---|---|
| Truco | Jogável 1x1 e 2x2 ([regras](docs/REGRAS-TRUCO.md)). Falta: sinais/frases próprias do truco e esconder o botão de aumento quando o pedido não cabe. |
| Sinuca | Jogável (bola 8, [regras e física](docs/REGRAS-SINUCA.md)); física simulada só no servidor. Falta: habilidade "Mestre da Tabela", sons de bola por colisão. |
| Habilidades especiais | Definidas e exibidas por personagem; o botão "Ligadas" está desabilitado até a Fase 5. |
| Modelos do Blender (GLB) | Blender não está instalado aqui; personagens são procedurais. Pipeline abaixo. |
| Contas, XP, ranking, amigos | Não iniciado (sem banco ainda). |
| Atraso para espectadores | Desnecessário no dominó (espectador nunca recebe mãos); entra com o truco. |
| Fila de matchmaking | Se todas as mesas públicas estão cheias, retorna erro em vez de esperar. |
| Chat: denúncia/filtro de palavras | Só rate limit, anti-repetição e silenciar. |

## Pipeline de arte (Blender → jogo)
1. Modelar e riggar no Blender mantendo os nomes de ossos do rig procedural: `hips, spine, neck, head, armL/R, elbowL/R, legL/R, kneeL/R`.
2. Animações como Actions (idle, walk, run, sit, cheer, sad, wave, talk) — Mixamo serve para base de locomoção, retargetada.
3. Exportar `.glb` e otimizar: `npx @gltf-transform/cli optimize in.glb out.glb --compress meshopt --texture-compress ktx2`.
4. Trocar o corpo em `client/src/scene/Character.tsx` por `useGLTF` + `useAnimations`; a interface `Pose` continua igual.

Arquitetura e decisões: [docs/ARQUITETURA.md](docs/ARQUITETURA.md).

## Cenário pré-iluminado (Blender)
O bar é modelado e iluminado por script no Blender; a luz (sol de fim de tarde, céu, lâmpadas, luz rebatida e sombras macias) é calculada no Cycles e gravada em lightmaps. No jogo, cada superfície = textura × lightmap; personagens e bolas usam o retrato 360° (`env.hdr`) como luz ambiente e projetam sombra em tempo real.

```bash
npx tsx assets-src/bar/export_layout.ts
```

```bash
/Applications/Blender.app/Contents/MacOS/Blender -b -P assets-src/bar/build_bar.py -- salvar
```

```bash
sh assets-src/bar/finish.sh
```

- `export_layout.ts`: exporta a planta (mesma fonte da colisão do jogo) para o Blender.
- `build_bar.py`: modela, ilumina, calcula os lightmaps (~20 min; `rapido` para testar em ~5 min) e exporta `client/public/models/bar/`.
- `finish.sh`: comprime a malha (meshopt) e os lightmaps (JPEG).

## Áudio
Ambiente gravado (CC0, Internet Archive — ver `client/public/audio/CREDITOS.md`) com fontes espaciais; efeitos de jogo sintetizados.
