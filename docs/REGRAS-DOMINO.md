# Regras do dominó — variante "Dominó com Compra" (individual)

Implementada em [`shared/src/domino.ts`](../shared/src/domino.ts) e validada no servidor.

- **Peças**: jogo duplo-seis tradicional, 28 peças (0|0 a 6|6).
- **Jogadores**: 2 a 4, cada um por si (sem duplas nesta variante).
- **Distribuição**: 7 peças para cada. O que sobra forma o **monte** (14 com 2 jogadores, 7 com 3, 0 com 4).
- **Abertura**: na primeira rodada, quem tem a **maior carroça** (6|6, senão 5|5…) começa e é **obrigado** a abrir com ela. Sem carroças na mesa, abre quem tem a peça mais pesada. Nas rodadas seguintes, abre quem venceu a anterior, com qualquer peça.
- **Turno**: no sentido dos assentos. Na sua vez:
  1. jogue uma peça que encaixe numa das duas pontas; ou
  2. sem jogada, **compre** do monte (uma por vez) até poder jogar; ou
  3. sem jogada e com o monte vazio, **passe**.
  Não é permitido comprar nem passar tendo jogada.
- **Batida**: quem fica sem peças vence a rodada e marca a **soma dos pontos nas mãos de todos os adversários**.
- **Mesa fechada**: se todos passam em sequência, vence quem tiver **menos pontos na mão** e marca a soma dos adversários. Empate no menor = ninguém marca; abre a próxima o jogador seguinte.
- **Partida**: vence quem chegar primeiro a **50, 100 ou 150 pontos** (configurável na sala privada; mesas públicas usam 50).
- **Tempo**: 30 s por jogada. Estourou, o servidor joga a primeira peça válida, compra ou passa pelo jogador.
- **Saída**: levantar no meio da partida encerra a partida para a mesa (ninguém fica jogando com cadeira vazia). Cair a conexão não conta como saída: há 45 s para voltar, e o tempo de turno continua valendo.

Próximas variantes previstas (configuráveis por sala): duplas com 4 jogadores sem monte, e "pontos nas pontas" (múltiplos de 5).
