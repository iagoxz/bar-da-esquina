// HUD do truco e da sinuca. Só lê a visão que o servidor mandou e envia ações; nada de regra aqui.
import { useEffect, useRef, useState } from 'react';
import type { SinucaView, TrucoView } from '@bar/shared';
import { gameAction, leaveTable, useGame } from '../store';
import { useTrucoUi } from '../scene/Truco3D';
import { useSinucaUi } from '../scene/Sinuca3D';
import { CHAR_COLOR } from '../scene/Avatars';
import { sfx } from '../audio/audio';

const SUIT: Record<string, string> = { O: '♦', E: '♠', C: '♥', P: '♣' };
const RAISE_WORD: Record<number, string> = { 1: 'TRUCO!', 3: 'SEIS!', 6: 'NOVE!', 9: 'DOZE!' };
const VALUE_WORD: Record<number, string> = { 3: 'TRUCO!', 6: 'SEIS!', 9: 'NOVE!', 12: 'DOZE!' };

function useNames(order: string[]) {
  const players = useGame((s) => s.players);
  return (seat: number) => players[order[seat]]?.name ?? 'Alguém';
}

function Timer() {
  const game = useGame((s) => s.game);
  const deadline = useGame((s) => (s.game ? s.tables[s.game.tableId]?.turnDeadline : null));
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, []);
  if (!game || !deadline) return null;
  return (
    <div className="timer" style={{ position: 'relative', left: 0, right: 0, bottom: 0, marginTop: 6 }}>
      <i style={{ transform: `scaleX(${Math.max(0, deadline - now) / 30000})` }} />
    </div>
  );
}

function LeaveButton({ spectator }: { spectator: boolean }) {
  return (
    <button
      className="btn small red"
      onClick={() => (spectator || confirm('Levantar agora encerra a partida para todo mundo. Levantar mesmo?')) && leaveTable()}
    >
      {spectator ? 'Sair' : 'Levantar'}
    </button>
  );
}

// ------------------------------------------------------------ truco
export function TrucoHud() {
  const game = useGame((s) => s.game)!;
  const players = useGame((s) => s.players);
  const v = game.view as unknown as TrucoView & { order: string[] };
  const name = useNames(v.order);
  const hidden = useTrucoUi((s) => s.hidden);
  const [flash, setFlash] = useState<string | null>(null);
  const lastKey = useRef('');

  // letreiro gigante quando alguém pede truco/aumenta: é o momento da partida (e da live)
  useEffect(() => {
    const m = v.lastMove;
    const key = `${v.handNo}-${m?.seat}-${m?.type}-${m?.value ?? ''}`;
    if (key === lastKey.current) return;
    lastKey.current = key;
    if (m?.type === 'raise' && m.value) {
      setFlash(`${name(m.seat)}: ${VALUE_WORD[m.value] ?? m.value}`);
      sfx('win');
      setTimeout(() => setFlash(null), 1800);
    }
    if (m?.type === 'run') {
      setFlash(`${name(m.seat)} correu!`);
      sfx('nope');
      setTimeout(() => setFlash(null), 1500);
    }
  }, [v.lastMove, v.handNo]); // eslint-disable-line react-hooks/exhaustive-deps

  const spectator = v.you === null;
  const myTeam = v.team ?? 0;
  const teamSeats = (t: number) => v.order.map((_, i) => i).filter((i) => i % 2 === t);
  const teamLabel = (t: number) => teamSeats(t).map(name).join(' e ');
  const myTurn = v.phase === 'playing' && v.turn === v.you && !spectator;
  const respond = !!v.pending && v.pending.respondSeat === v.you;
  const decideEleven = !!v.eleven && v.eleven.seat === v.you;
  const canRaise = myTurn && !v.pending && !v.eleven && !v.noTruco && v.stake < 12;
  const nextOnRespond = v.pending && v.pending.value < 12 ? RAISE_WORD[v.pending.value] : null;

  let status = '';
  if (v.phase === 'playing') {
    if (v.eleven) status = decideEleven ? 'Mão de onze: joga ou corre?' : `Mão de onze — ${name(v.eleven.seat)} decide`;
    else if (v.pending) status = respond ? `${VALUE_WORD[v.pending.value]} Aceita, corre ou aumenta?` : `Pediram ${VALUE_WORD[v.pending.value]} esperando resposta…`;
    else if (myTurn) status = 'Sua vez! Clique numa carta';
    else if (v.turn !== null) status = `Vez de ${name(v.turn)}…`;
  }
  const r = v.handResult;

  return (
    <>
      <div className="scoreboard">
        {[myTeam, 1 - myTeam].map((t) => (
          <div key={t} className={`plate score ${v.turn !== null && v.turn % 2 === t && v.phase === 'playing' ? 'turn' : ''}`}>
            <div className="nm">{spectator ? `Dupla ${t + 1}` : t === myTeam ? 'Nós' : 'Eles'}</div>
            <div className="pts">{v.scores[t]}</div>
            <div className="tiles">
              {teamSeats(t).map((i) => (
                <span key={i} style={{ borderBottom: `3px solid ${CHAR_COLOR[players[v.order[i]]?.character ?? 'ze']}`, marginRight: 4 }}>
                  {name(i)}
                </span>
              ))}
            </div>
          </div>
        ))}
        <div className="plate score" style={{ minWidth: 150 }}>
          <div className="nm">Valendo</div>
          <div className="pts">{v.stake}</div>
          <div className="tiles">
            Vira {v.vira.r}
            <span style={{ color: 'OC'.includes(v.vira.s) ? '#c0261e' : '#1c1c22' }}>{SUIT[v.vira.s]}</span> · manilha {v.manilha}
          </div>
          <div className="tiles">
            {[0, 1, 2].map((i) => {
              const t = v.tricks[i];
              const c = t === undefined ? '#ddd' : t === null ? '#999' : t === myTeam ? '#2e9d5b' : '#c0392b';
              return <span key={i} style={{ display: 'inline-block', width: 12, height: 12, borderRadius: 6, background: c, margin: '0 2px', border: '2px solid #2a1a10' }} />;
            })}
          </div>
        </div>
      </div>

      {flash && (
        <div className="truco-flash">{flash}</div>
      )}

      <div className="plate dock">
        <span className={`status ${myTurn || respond || decideEleven ? 'mine' : ''}`}>{status || ' '}</span>
        {canRaise && (
          <button className="btn red big" style={{ flex: '1 1 100%' }} onClick={() => gameAction({ type: 'raise' })}>
            {RAISE_WORD[v.stake]}
          </button>
        )}
        {respond && (
          <>
            <button className="btn green" onClick={() => gameAction({ type: 'accept' })}>Aceitar</button>
            <button className="btn cream" onClick={() => gameAction({ type: 'run' })}>Correr</button>
            {nextOnRespond && (
              <button className="btn red" style={{ flex: '1 1 100%' }} onClick={() => gameAction({ type: 'raise' })}>
                {nextOnRespond}
              </button>
            )}
          </>
        )}
        {decideEleven && (
          <>
            <button className="btn green" onClick={() => gameAction({ type: 'eleven', play: true })}>Jogar (vale 3)</button>
            <button className="btn cream" onClick={() => gameAction({ type: 'eleven', play: false })}>Correr</button>
          </>
        )}
        {myTurn && !v.pending && !v.eleven && v.tricks.length > 0 && (
          <button className={`btn small ${hidden ? 'blue' : 'cream'}`} onClick={() => useTrucoUi.setState({ hidden: !hidden })}>
            {hidden ? '🂠 Próxima vai encoberta' : 'Jogar encoberta'}
          </button>
        )}
        <span className="muted" style={{ fontWeight: 800, fontSize: 12 }}>até {v.target}</span>
        <LeaveButton spectator={spectator} />
        <div style={{ width: '100%' }}>
          <Timer />
        </div>
      </div>

      {v.phase !== 'playing' && r && (
        <div className={`plate result ${r.winnerTeam === myTeam && !spectator ? 'win' : ''}`}>
          <h2>
            {v.phase === 'matchOver' && v.matchWinner !== null
              ? `${teamLabel(v.matchWinner)} ${v.players === 4 ? 'venceram' : 'venceu'}!`
              : r.winnerTeam === null
                ? 'Cangou!'
                : `${teamLabel(r.winnerTeam)} +${r.points}`}
          </h2>
          <p className="hand" style={{ fontSize: 22, margin: '6px 0 0' }}>
            {r.reason === 'correu' ? 'Correram do pedido.' : r.reason === 'onze' ? 'Correram na mão de onze.' : r.reason === 'empate' ? 'Ninguém pontua.' : 'Levou nas vazas.'}{' '}
            {v.phase === 'matchOver' ? 'Bora revanche?' : 'Próxima mão já já…'}
          </p>
        </div>
      )}
    </>
  );
}

// ------------------------------------------------------------ sinuca
const GROUP_LABEL = { solids: 'Lisas (1–7)', stripes: 'Listradas (9–15)' } as const;

export function SinucaHud() {
  const game = useGame((s) => s.game)!;
  const v = game.view as unknown as SinucaView & { order: string[] };
  const name = useNames(v.order);
  const { spinX, spinY, power, overview, replaying } = useSinucaUi();
  const spectator = v.you === null;
  const myTurn = v.phase === 'playing' && v.turn === v.you && !spectator;
  const left = (g: 'solids' | 'stripes' | null) =>
    g ? v.balls.filter((b) => !b.pocketed && (g === 'solids' ? b.id >= 1 && b.id <= 7 : b.id >= 9)).map((b) => b.id) : [];

  let status = '';
  if (v.phase === 'matchOver') status = v.matchWinner !== null ? `${name(v.matchWinner)} venceu!` : 'Fim de jogo';
  else if (replaying) status = 'Olha a jogada…';
  else if (myTurn && v.ballInHand) status = 'Bola na mão: clique na mesa para posicionar a branca';
  else if (myTurn) status = v.isBreak ? 'Sua vez! Abra o jogo' : 'Sua vez!';
  else status = `Vez de ${name(v.turn)}…`;

  const setSpin = (e: React.MouseEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * 2 - 1, y = -(((e.clientY - r.top) / r.height) * 2 - 1);
    const len = Math.hypot(x, y);
    const k = len > 1 ? 1 / len : 1;
    useSinucaUi.setState({ spinX: +(x * k).toFixed(2), spinY: +(y * k).toFixed(2) });
    sfx('click');
  };

  return (
    <>
      <div className="scoreboard">
        {v.order.map((_, seat) => (
          <div key={seat} className={`plate score ${v.turn === seat && v.phase === 'playing' ? 'turn' : ''} ${seat === v.you ? 'me' : ''}`}>
            <div className="nm">{name(seat)}</div>
            <div className="tiles">{v.groups[seat] ? GROUP_LABEL[v.groups[seat]!] : 'mesa aberta'}</div>
            <div className="balls-left">
              {left(v.groups[seat]).map((id) => (
                <i key={id} className={`pball ${id > 8 ? 'stripe' : ''}`} data-id={id}>{id}</i>
              ))}
            </div>
            {v.races > 1 && <div className="tiles">{v.wins[seat]} de {v.races}</div>}
          </div>
        ))}
      </div>

      <div className="plate dock">
        <span className={`status ${myTurn && !replaying ? 'mine' : ''}`}>{status}</span>
        {v.lastShot && !replaying && <span className="muted" style={{ width: '100%', textAlign: 'center', fontWeight: 800 }}>{v.lastShot.result}</span>}
        {myTurn && !v.ballInHand && !replaying && (
          <>
            <div className="spin" onClick={setSpin} title="Efeito: clique onde o taco bate na branca">
              <i style={{ left: `${50 + spinX * 40}%`, top: `${50 - spinY * 40}%` }} />
            </div>
            <div className="power">
              <i style={{ height: `${power * 100}%` }} />
            </div>
            <span style={{ fontSize: 12, fontWeight: 800, flex: 1 }}>
              Mire com o mouse · segure e puxe para baixo · solte para tacar · Q/E mira fina
            </span>
          </>
        )}
        <button className={`btn small ${overview ? 'blue' : 'cream'}`} onClick={() => useSinucaUi.setState({ overview: !overview })}>
          Visão de cima (V)
        </button>
        <LeaveButton spectator={spectator} />
        <div style={{ width: '100%' }}>
          <Timer />
        </div>
      </div>
    </>
  );
}
