import { useEffect, useState } from 'react';
import { GAMES, TABLES, ends, legalPlays } from '@bar/shared';
import { gameAction, leaveTable, setReady, toast, useGame } from '../store';
import { sfx } from '../audio/audio';
import { SinucaHud, TrucoHud } from './GameHuds';
import { CHAR_COLOR } from '../scene/Avatars';

/** Painel lateral quando o jogador está numa mesa (esperando ou assistindo) + HUD do jogo. */
export function TablePanel() {
  const place = useGame((s) => s.place);
  const game = useGame((s) => s.game);
  const tid = place.tableId ?? place.watching;
  if (!tid) return null;
  if (game && game.tableId === tid) {
    const kind = TABLES.find((t) => t.id === tid)?.kind;
    return kind === 'truco' ? <TrucoHud /> : kind === 'sinuca' ? <SinucaHud /> : <DominoHud />;
  }
  return place.watching ? <Watching tid={tid} /> : <Waiting tid={tid} />;
}

function Watching({ tid }: { tid: string }) {
  const def = TABLES.find((t) => t.id === tid)!;
  return (
    <div className="plate table-panel">
      <h3>👀 Assistindo</h3>
      <p style={{ margin: '6px 0' }}>{def.label} — esperando a partida começar.</p>
      <button className="btn cream" onClick={leaveTable}>Sair (ou ande com WASD)</button>
    </div>
  );
}

function Waiting({ tid }: { tid: string }) {
  const { tables, players, meId, lastCode, place } = useGame();
  const t = tables[tid];
  const def = TABLES.find((d) => d.id === tid)!;
  if (!t) return null;
  const mod = GAMES[def.kind]!;
  const n = t.seats.filter(Boolean).length;
  const myReady = place.seat !== null && t.ready[place.seat];
  const code = t.isPrivate ? lastCode : null;
  const need = t.isPrivate ? t.capacity : mod.minPlayers;
  const link = code ? `${location.origin}${location.pathname}?sala=${code}` : '';
  const copy = async () => {
    await navigator.clipboard?.writeText(code!);
    toast('Código copiado!');
  };
  const share = async () => {
    if (navigator.share) await navigator.share({ title: 'Bar da Esquina', text: `Bora uma partida? Código ${code}`, url: link }).catch(() => {});
    else (await navigator.clipboard?.writeText(link), toast('Link de convite copiado!'));
  };
  return (
    <div className="plate table-panel">
      <h3>{def.label}</h3>
      <div className="muted" style={{ fontWeight: 800 }}>
        {t.isPrivate ? 'Sala privada' : 'Mesa pública'} · até {t.config?.target ?? 50} pontos
      </div>
      {code && (
        <div style={{ margin: '10px 0' }}>
          <div className="row">
            <span className="code-big">{code}</span>
          </div>
          <div className="row" style={{ marginTop: 8 }}>
            <button className="btn small" onClick={copy}>📋 Copiar código</button>
            <button className="btn small cream" onClick={share}>📨 Convidar</button>
          </div>
        </div>
      )}
      <ul className="seats">
        {Array.from({ length: t.capacity }, (_, i) => {
          const id = t.seats[i];
          const p = id ? players[id] : null;
          return id ? (
            <li key={i}>
              <span className="mini-avatar" style={{ background: p ? CHAR_COLOR[p.character] : '#ccc' }} />
              {p?.name ?? '…'} {id === meId && <span className="tag">você</span>}
              <span className={`ok ${t.ready[i] ? 'yes' : ''}`}>{t.ready[i] ? 'PRONTO' : 'esperando'}</span>
            </li>
          ) : (
            <li key={i} className="empty">cadeira vazia</li>
          );
        })}
      </ul>
      <p className="hand" style={{ fontSize: 20, margin: '4px 0 10px' }}>
        {n < need ? `Faltam ${need - n} pra começar.` : 'Começa quando todo mundo marcar pronto.'}
      </p>
      <div className="row">
        <button className={`btn ${myReady ? 'cream' : 'green'}`} onClick={() => (sfx('click'), setReady(!myReady))}>
          {myReady ? 'Não tô pronto' : 'Tô pronto!'}
        </button>
        <button className="btn red" onClick={leaveTable}>Levantar</button>
      </div>
    </div>
  );
}

// ------------------------------------------------------------ HUD do dominó
function DominoHud() {
  const { game, tables, players, place } = useGame();
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, []);
  if (!game) return null;
  const v = game.view;
  const t = tables[game.tableId];
  const me = v.you;
  const myTurn = v.phase === 'playing' && v.turn === me;
  const canPlay = myTurn && v.hand ? legalPlays(v.hand, v.chain, v.mustStart).length > 0 : false;
  const e = ends(v.chain);
  const nameOf = (gs: number) => players[v.order[gs]]?.name ?? 'Alguém';
  const deadline = t?.turnDeadline;
  const left = deadline ? Math.max(0, deadline - now) : 0;

  let status = '';
  if (v.phase === 'playing') {
    if (me === null) status = `Vez de ${nameOf(v.turn)}`;
    else if (!myTurn) status = `Vez de ${nameOf(v.turn)}…`;
    else if (v.mustStart && !v.chain.length) status = `Sua vez! Abra com a carroça ${v.mustStart[0]}|${v.mustStart[1]}`;
    else if (canPlay) status = 'Sua vez! Clique numa peça que encaixe';
    else status = v.boneyard ? 'Sem jogada: compre do monte' : 'Sem jogada: passe a vez';
  }

  const confirmLeave = () => {
    if (me === null || confirm('Levantar agora encerra a partida para todo mundo. Levantar mesmo?')) leaveTable();
  };

  return (
    <>
      <div className="scoreboard">
        {v.order.map((id, gs) => (
          <div key={id} className={`plate score ${v.turn === gs && v.phase === 'playing' ? 'turn' : ''} ${gs === me ? 'me' : ''}`}>
            <div className="nm" style={{ borderBottom: `3px solid ${CHAR_COLOR[players[id]?.character ?? 'ze']}` }}>{nameOf(gs)}</div>
            <div className="pts">{v.scores[gs]}</div>
            <div className="tiles">🁫 {v.handCounts[gs]} peças</div>
            {v.turn === gs && v.phase === 'playing' && deadline && (
              <div className="timer"><i style={{ transform: `scaleX(${left / 30000})` }} /></div>
            )}
          </div>
        ))}
      </div>

      <div className="plate dock">
        <span className={`status ${myTurn ? 'mine' : ''}`}>{status || ' '}</span>
        {e && <span className="ends">Pontas <b>{e[0]}</b> e <b>{e[1]}</b></span>}
        {me !== null && (
          <>
            <button className="btn blue" disabled={!myTurn || canPlay || !v.boneyard} onClick={() => gameAction({ type: 'draw' })}>
              Comprar ({v.boneyard})
            </button>
            <button className="btn cream" disabled={!myTurn || canPlay || v.boneyard > 0} onClick={() => gameAction({ type: 'pass' })}>
              Passar
            </button>
          </>
        )}
        <span className="muted" style={{ fontWeight: 800, fontSize: 12 }}>até {v.target}</span>
        <button className="btn small red" onClick={confirmLeave}>{me === null ? 'Sair' : 'Levantar'}</button>
      </div>

      {v.phase !== 'playing' && v.handResult && <HandResult />}
      {place.watching && (
        <div className="plate table-panel" style={{ width: 220 }}>
          <b>👀 Você está assistindo</b>
          <div className="muted">As peças na mão de cada um ficam escondidas.</div>
        </div>
      )}
    </>
  );
}

function HandResult() {
  const { game, players } = useGame();
  const v = game!.view;
  const r = v.handResult!;
  const over = v.phase === 'matchOver';
  const champ = over ? v.matchWinner : r.winner;
  const iWon = champ !== null && champ === v.you;
  const name = (gs: number) => players[v.order[gs]]?.name ?? 'Alguém';
  useEffect(() => {
    if (iWon) sfx('win');
  }, [iWon]);
  const title = over
    ? `${name(v.matchWinner!)} venceu a partida!`
    : r.winner === null
      ? 'Mesa fechada — empate!'
      : `${name(r.winner)} ${r.reason === 'batida' ? 'bateu!' : 'ganhou na fechada!'}`;
  return (
    <>
      {iWon && <Confetti />}
      <div className={`plate result ${iWon ? 'win' : ''}`}>
        <h2>{title}</h2>
        {r.winner !== null && <div className="hand" style={{ fontSize: 26 }}>+{r.points} pontos</div>}
        <table>
          <tbody>
            {v.order.map((id, gs) => (
              <tr key={id}>
                <td style={{ textAlign: 'left' }}>{name(gs)}</td>
                <td>{r.pips[gs]} na mão</td>
                <td><b>{v.scores[gs]}</b> pts</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="hand" style={{ fontSize: 20, marginBottom: 0 }}>
          {over ? 'A mesa volta a ficar livre pra revanche em instantes. Bora revanche?' : 'Próxima rodada já já…'}
        </p>
      </div>
    </>
  );
}

function Confetti() {
  const colors = ['#c0392b', '#f2c230', '#2e5b8f', '#2e9d5b', '#ff8fb1'];
  return (
    <div className="confetti">
      {Array.from({ length: 60 }, (_, i) => (
        <i key={i} style={{ left: `${(i * 37) % 100}%`, background: colors[i % 5], animationDelay: `${(i % 12) * 0.08}s`, transform: `rotate(${i * 23}deg)` }} />
      ))}
    </div>
  );
}
