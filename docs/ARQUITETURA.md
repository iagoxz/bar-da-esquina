# Arquitetura — Bar da Esquina 3D

## Visão em uma frase
O **bar é o lobby**: um mundo 3D compartilhado onde cada mesa é uma sala. O servidor é a única autoridade sobre quem está onde, quem senta, de quem é a vez e o que é uma jogada válida. O cliente só apresenta e envia intenções.

```
┌──────────────────────── client/ (React + R3F) ────────────────────────┐
│ ui/        menu, HUD, chat, painéis de mesa (DOM)                     │
│ scene/     bar, personagens, câmeras, colisão, dominó 3D (Three.js)   │
│ store.ts   Zustand + Colyseus: estado recebido e ações → servidor     │
│ audio/     WebAudio sintetizado e espacial                            │
└──────────────┬────────────────────────────────────────────────────────┘
               │ Colyseus: sala única "bar", mensagens (protocolo em shared/src/index.ts)
┌──────────────┴──────── server/ (Node + Colyseus) ─────────────────────┐
│ index.ts   identidade, presença, movimento, chat/anti-spam, http      │
│ tables.ts  mesas = salas: assentos, códigos, matchmaking, timers      │
└──────────────┬────────────────────────────────────────────────────────┘
               │ importa como biblioteca pura
┌──────────────┴──────── shared/ (TypeScript puro) ─────────────────────┐
│ index.ts   protocolo, layout das mesas, personagens, GameModule       │
│ domino.ts  motor de regras do dominó (determinístico, testado)        │
└───────────────────────────────────────────────────────────────────────┘
```

## Decisões e impactos

| Decisão | Por quê | Impacto / custo |
|---|---|---|
| **React Three Fiber + Drei** | Cena 3D declarativa, convive com a UI React, ecossistema maduro (instancing, Html, Billboard, Environment). | Re-render React não pode acontecer por frame: animação e movimento vivem em `useFrame` com refs e objetos mutáveis (`local`, `snapBuffers`, `poses`). |
| **Colyseus só como transporte e matchmaking** | Uma sala `bar` com todo mundo; mensagens com resposta usam `room.request()` (o handler retorna o Ack). Truco e dominó têm **informação oculta**, então o estado **não** usa Schema sincronizado: o servidor envia `view(state, seat)` por pessoa. Identidade é o token da aba: numa queda ou reinício o cliente entra de novo e o servidor devolve o lugar (sem `allowReconnection`). | Sem delta automático de estado (não precisa no volume atual). Para escalar, `@colyseus/redis-presence` + `redis-driver` e salas por mesa. |
| **Regras em `shared/`, puras** | Mesmo código valida no servidor e destaca jogadas no cliente; testável em Node sem rede. | Nenhuma regra mora em componente visual. O cliente nunca decide nada sozinho. |
| **Interface `GameModule`** | Novo jogo = implementar `create/act/auto/view/turn/advance/over` e registrar em `GAMES`. O servidor não conhece regras específicas. | Truco e sinuca entram sem tocar em salas, matchmaking, timers nem chat. |
| **Movimento: cliente prediz, servidor limita** | Andar precisa ser instantâneo. O servidor aplica limite de velocidade (anti-teleporte) e limites do mapa; outros jogadores veem a posição do servidor, interpolada 120 ms no passado. | Colisão fina com móveis só no cliente (posição no bar é cosmética; nada de jogo depende dela). Sentar/levantar é posicionado pelo servidor. |
| **Identidade por token de aba** | `sessionStorage` = cada aba é um jogador; recarregar a aba reconecta no mesmo lugar (45 s de tolerância). | Sem contas ainda. Persistência (PostgreSQL) entra junto com progressão. |
| **Estado em memória** | Uma instância do bar, sem banco: começa a jogar hoje. | Reiniciar o servidor zera mesas. Ver "Escala" abaixo. |
| **Arte procedural (v1)** | Blender não está instalado nesta máquina. Personagens e móveis são feitos de formas orgânicas (torneados, cápsulas, elipsoides, bordas arredondadas) e texturas pintadas em canvas — nada de cubo cru. | O rig procedural (quadril/joelho/ombro/cotovelo/pescoço) é a mesma hierarquia que o GLB terá: trocar por modelos do Blender muda só `Character.tsx`. |
| **Áudio sintetizado** | Zero arquivos de terceiros, zero licença. Fontes espaciais HRTF (ventiladores, TV, jukebox). | Qualidade "boa o bastante"; substituir por foley gravado (OGG) na fase de polimento. |

## Sincronização (o que é autoridade de quem)

| Dado | Autoridade | Transporte |
|---|---|---|
| Posição andando | cliente prediz → servidor limita | `move` 15 Hz ↑, `snaps` 15 Hz ↓ (interpolação 120 ms) |
| Sentar / assistir / levantar | servidor | `table:*` com ack → `place` |
| Estado das mesas | servidor | `tables` (broadcast quando muda) |
| Estado do jogo | servidor | `game:state` **por destinatário** (mão própria; dos outros, só a contagem) |
| Eventos (início, batida, fim) | servidor | `game:event` para o bar inteiro (NPCs e avatares reagem) |
| Tempo de turno | servidor (30 s) | `turnDeadline` na mesa; ao estourar, `auto()` joga pelo ausente |
| TV do bar | relógio de parede | determinístico por `Date.now()`: todos veem o mesmo gol ao mesmo tempo |

**Espectadores** recebem `view(state, null)`: nunca recebem mãos ocultas — não existe atraso a configurar porque não há o que vazar. O atraso opcional para streamers faz sentido no truco (sinais/blefe) e entra com ele.

## Personagens, câmeras e "bar vivo"
- `Character.tsx`: corpo torneado com barriga paramétrica, cabeça caricata (nariz, orelhas, olhos que piscam, sobrancelhas que expressam frustração/alegria, boca que fala), acessórios por personagem. Animações procedurais: idle (respiração, olhar em volta), caminhada/corrida com **passada proporcional à distância percorrida** (o pé não desliza), sentar, comemorar, frustração, aceno, conversa, limpar balcão.
- Câmera terceira pessoa: braço de mola com raycast contra as paredes e o teto. Primeira pessoa sentado: atrás e acima da própria cabeça (que fica oculta — você vê seus ombros e braços sobre a mesa), olhar sutil com o mouse, respiração. Transições com easing entre os modos.
- NPCs: Seu Tonho (anda atrás do balcão, limpa, cumprimenta quem chega), Juvenal (torcedor no banquinho, reage aos gols da TV), Marlene e Kelvinho (conversam na calçada), um vira-lata caramelo que abana o rabo quando você chega perto. Todos comentam batidas e vitórias reais das mesas.

## Escala (quando crescer)
1. **Várias instâncias do bar** ("Bar da Esquina — Unidade 2"): cada processo é um bar; um balanceador põe o jogador num bar com vagas. Matchmaking entre bares via Redis.
2. **Redis**: presença, códigos de sala globais e presença/driver do Colyseus (`@colyseus/redis-presence`, `@colyseus/redis-driver`).
3. **PostgreSQL**: contas, histórico de partidas, estatísticas, XP. O motor emite `handResult`/`matchOver` — é onde se grava.
4. **Sinuca**: simulação física determinística no servidor (passo fixo, inteiros/ponto fixo), o cliente reproduz a trajetória que o servidor calculou para a tacada. Nenhum cliente simula o resultado oficial.

## Riscos técnicos
| Risco | Mitigação |
|---|---|
| Física da sinuca divergente entre jogadores | Servidor é dono da simulação; clientes só reproduzem. Passo fixo determinístico. |
| Desempenho em notebooks fracos | 3 níveis de qualidade (sombras, nº de luzes, DPR, pós-processamento), `AdaptiveDpr`, instancing de garrafas. Próximo: LOD e KTX2 quando houver GLBs. |
| Arte procedural não chegar no nível desejado | Hierarquia de rig compatível com GLB; pipeline Blender → glTF-Transform (Draco/Meshopt + KTX2) documentado no README. |
| Estado em memória perdido ao reiniciar | Aceito no MVP; persistência entra com contas. |
| Abuso no chat | Rate limit (token bucket), anti-repetição, sanitização, silenciar por jogador. Próximo: denúncia e filtro de palavras. |
