# Regras da sinuca — bola 8 (2 jogadores)

Implementada em [`shared/src/sinuca.ts`](../shared/src/sinuca.ts). A física roda **só no servidor**; o cliente
reproduz os quadros de `lastShot.frames`, então todos veem exatamente o mesmo resultado.

## Regras

- **Bolas**: 0 = branca, 1–7 **lisas**, 8 **preta**, 9–15 **listradas**.
- **Saída**: triângulo com o ápice no ponto de pé (z = −0,6), a 1 no ápice, a 8 no centro e uma bola de cada grupo
  nos cantos do fundo; as demais são embaralhadas pela seed. Branca na cabeceira (z = +0,6). Quem sai na 1ª partida é
  sorteado pela seed; nas seguintes, a saída alterna.
- **Mesa aberta**: até os grupos serem definidos, vale acertar primeiro qualquer bola menos a 8.
- **Grupos**: definidos na primeira tacada **válida, depois da saída**, que encaçapar bolas de **um só grupo** — o
  jogador fica com esse grupo e o adversário com o outro. Encaçapar bolas dos dois grupos mantém a mesa aberta. Bolas
  caídas na saída não definem grupo.
- **Continua jogando** quem encaçapa, sem falta, pelo menos uma bola do próprio grupo (mesa aberta: qualquer bola menos
  a 8; na saída: qualquer bola). Bolas do adversário encaçapadas ficam fora.
- **Faltas** (a vez passa e o adversário fica com **bola na mão**):
  1. branca na caçapa;
  2. branca não toca nenhuma bola;
  3. primeiro toque em bola do adversário, ou na 8 antes de limpar o próprio grupo (com o grupo limpo, o primeiro toque
     tem de ser na 8);
  4. depois do primeiro contato nenhuma bola toca a tabela e nenhuma cai.
  Bolas encaçapadas numa tacada com falta continuam fora (não voltam à mesa).
- **Bola na mão**: o jogador pode, antes de tacar, posicionar a branca **uma vez** em qualquer ponto livre da mesa
  (ação `place`): dentro da área de jogo, sem encostar em outra bola e fora da boca das caçapas. Se não posicionar,
  taca de onde a branca está (se ela caiu, volta ao ponto livre mais próximo da cabeceira).
- **A 8**: encaçapar a 8 com o próprio grupo já limpo **antes** da tacada e sem falta ⇒ vence a partida. Encaçapar a 8
  antes disso (inclusive na saída, ou junto com a última bola do grupo) ou com falta ⇒ perde.
- **Partidas**: `races` = número de partidas que é preciso vencer (corrida até N; padrão 1 = uma partida só, máx. 9).
  Ao fim de uma partida que não decide o jogo, o triângulo é remontado na mesma ação. `matchWinner` é preenchido ao fim.
- **Tempo estourado** (`autoSinuca`): com bola na mão, devolve a branca à cabeceira; senão mira, pela bola fantasma, na
  bola válida mais próxima rumo à caçapa de corte mais fino, com força 0,5.

## Modelo físico

Mesa em metros, plano x/z, origem no centro: x ∈ [−0,54, 0,54] (largura), z ∈ [−1,09, 1,09] (comprimento). Bolas de
raio 0,028 e massa igual. Caçapas nos cantos e no meio das laterais compridas (x = ±0,54, z = 0).

| Parâmetro | Valor |
| --- | --- |
| Passo base | 1/120 s, subdividido para nenhuma bola andar mais que R/2 por subpasso (≈ 1/480 s na tacada mais forte) |
| Velocidade da tacada | `power` 0..1 → 0..5,5 m/s, direção (sin angle, cos angle) |
| Atrito de rolamento | desaceleração constante de 0,8 m/s²; para abaixo de 0,005 m/s |
| Bola-bola | impulso elástico com restituição 0,95; sobreposição desfeita meio a meio |
| Tabela | restituição 0,75 (só a componente normal) |
| Captura | centro da bola a menos de 0,05 (canto) / 0,045 (meio) do centro da caçapa |
| Bocas | sem tabela a até 0,07 do canto e a ±0,05 da caçapa do meio; bola que passa da borda da mesa ali cai na caçapa mais próxima |
| `spinX` | soma `spinX · 0,25 rad` ao ângulo de saída da branca na sua primeira tabela (desde que continue saindo da tabela) |
| `spinY` | no primeiro contato da branca, soma à velocidade dela `spinY · 0,5 · v_impacto` na direção original da tacada (+ = follow, − = draw) |
| Limite | 20 s simulados (aí tudo para) |

- **Determinismo**: só aritmética de ponto flutuante em ordem fixa (bolas por id), sem aleatoriedade nem relógio.
  Mesmo estado + mesma tacada ⇒ mesmos quadros.
- **Energia**: atrito, restituições < 1 e a correção de sobreposição (que não mexe em velocidade) só tiram energia. A
  única exceção é o `spinY`, que representa a energia de rotação guardada na branca.
- **Replay**: `lastShot.start` traz as posições antes da tacada; `frames` são amostrados a 30 Hz com só as bolas que se
  moveram desde o quadro anterior (posições arredondadas a 0,1 mm). Bola encaçapada some dos quadros seguintes; o tempo e a
  caçapa estão em `events.pocketed`. Ao fim, micro-sobreposições são acomodadas e entram no último quadro.
