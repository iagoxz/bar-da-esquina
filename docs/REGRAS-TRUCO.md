# Regras do truco — variante "Truco Paulista"

Implementada em [`shared/src/truco.ts`](../shared/src/truco.ts) e validada no servidor.

## Baralho e força
- **Baralho**: 40 cartas (sem 8, 9 e 10). Ids de carta: `${rank}${naipe}`, ex.: `7O`, `QP`.
- **Força normal** (fraca → forte): 4 < 5 < 6 < 7 < Q < J < K < A < 2 < 3. Fora das manilhas o naipe **não** desempata.
- **Vira**: depois de distribuir, uma carta é virada. A **manilha** é o rank seguinte ao da vira, cíclico (vira 3 → manilha 4).
- **Manilhas** ganham de qualquer carta; entre elas decide o naipe: ouros < espadas < copas < paus (zap).
- **Carta encoberta** (virada para baixo): permitida da 2ª vaza em diante; vale menos que qualquer carta e nunca é revelada (nem no fim da mão). Duas encobertas empatam entre si.

## Jogadores, times e turnos
- 2 jogadores (1x1: assento 0 = time 0, assento 1 = time 1) ou 4 (2x2: assentos 0 e 2 = time 0, 1 e 3 = time 1). Time = `assento % 2`.
- Turnos na ordem dos assentos.
- **Quem abre a mão**: a 1ª mão começa num assento sorteado pela seed; a cada mão passa para o assento seguinte (rodízio), independente de quem venceu.
- 3 cartas para cada.

## Vazas
- A mão é melhor de 3 vazas. Em cada vaza vence a carta mais forte; se as cartas mais fortes empatadas são de times diferentes, a vaza **cangou** (empate). Se as duas mais fortes são de parceiros, o time vence.
- **Quem abre a próxima vaza**: quem jogou primeiro a carta mais forte da vaza anterior (no empate, quem jogou primeiro uma das cartas empatadas).
- **Quem leva a mão**:
  - quem ganhar 2 vazas;
  - 1ª cangou → quem ganhar a 2ª; se a 2ª também cangar, decide a 3ª;
  - 1ª teve vencedor e a 2ª cangou → quem ganhou a 1ª;
  - cada time ganhou uma e a 3ª cangou → quem ganhou a 1ª;
  - as três cangaram → ninguém pontua (`reason: 'empate'`).

## Aposta (truco)
- A mão vale 1. Na **sua vez de jogar carta**, antes de jogar, você pode pedir aumento: 1→3 (truco), 3→6, 6→9, 9→12. Não existe 15.
- Responde o **próximo assento** no sentido dos turnos (sempre do time adversário). Opções:
  - **aceitar**: a mão passa a valer o valor pedido; o jogo continua com quem ia jogar;
  - **correr**: a mão acaba e o time que pediu ganha o valor **anterior** (o que valia antes do pedido);
  - **aumentar**: equivale a aceitar e pedir o próximo valor; responde o assento seguinte ao de quem aumentou (time que pediu antes). Se esse time correr, quem aumentou ganha o valor que acabou de aceitar.
- O mesmo time não pode pedir duas vezes seguidas: depois de um aumento aceito, só o adversário pode pedir o próximo.

## Mão de onze
- Quando **um** time tem `target - 1` pontos (11 no padrão), antes de qualquer jogada esse time decide: **jogar** (a mão vale 3) ou **correr** (o adversário ganha 1, `reason: 'onze'`).
- Quem decide é o primeiro jogador desse time na ordem dos turnos a partir de quem abre a mão. Simplificação: no 2x2 os parceiros **não** veem as cartas um do outro.
- Na mão de onze ninguém pede truco.
- **Mão de ferro**: os dois times com 11 → joga-se normalmente valendo 1, sem truco.

## Partida
- Vence o time que chegar primeiro a `target` pontos (padrão 12). Pontos que passam do alvo são somados normalmente.
- Fim da mão: `phase = 'handOver'`; o servidor chama `nextHandTruco` para distribuir a próxima. Ao atingir o alvo: `phase = 'matchOver'` e `matchWinner` = time.
- No fim da mão, `handResult.hands` revela as cartas que **ficaram na mão** de cada um (as jogadas já foram vistas; as encobertas continuam secretas).

## Tempo esgotado (`autoTruco`)
- Mão de onze pendente: joga. Aumento pendente: aceita.
- Na vez de jogar: a carta mais fraca que vence a mais forte da mesa; se nenhuma vence, a mais fraca. Nunca pede truco nem joga encoberta.
