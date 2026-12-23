import { useEffect, useRef, useState } from 'react';
import { CHARACTERS, GAMES, GAME_LABEL, TABLES } from '@bar/shared';
import { leaveBar, sit, useGame, watch } from '../store';
import { sfx } from '../audio/audio';
import { CHAR_COLOR } from '../scene/Avatars';

export function TopBar() {
  const { conn, players, meId, set } = useGame();
  const me = meId ? players[meId] : undefined;
  const name = me?.name ?? useGame.getState().name;
  const character = me?.character ?? useGame.getState().character;
  const ch = CHARACTERS.find((c) => c.id === character)!;
  const online = Object.keys(players).length;
  return (
    <div className="topbar">
      <div className="plate profile">
        <div className="avatar" style={{ background: CHAR_COLOR[character] }}>{name.slice(0, 2).toUpperCase()}</div>
        <div>
          <div className="n">{name}</div>
          <div className="s">
            <span className={`dot ${conn === 'online' ? '' : 'off'}`} />
            {conn === 'online' ? `${ch.name} · ${online} no bar` : 'Reconectando…'}
          </div>
        </div>
      </div>
      <div className="tools">
        <button className="btn icon-btn cream" data-tip="Quem está no bar" aria-label="Quem está no bar" onClick={() => set({ modal: 'players' })}>👥</button>
        <button className="btn icon-btn" data-tip="Procurar partida" aria-label="Procurar partida" onClick={() => set({ modal: 'find' })}>🔎</button>
        <button className="btn icon-btn" data-tip="Criar sala privada" aria-label="Criar sala privada" onClick={() => set({ modal: 'create' })}>➕</button>
        <button className="btn icon-btn cream" data-tip="Entrar com código" aria-label="Entrar com código" onClick={() => set({ modal: 'code' })}>🔑</button>
        <button className="btn icon-btn cream" data-tip="Configurações" aria-label="Configurações" onClick={() => set({ modal: 'settings' })}>⚙️</button>
        <button className="btn icon-btn red" data-tip="Sair do bar" aria-label="Sair do bar" onClick={leaveBar}>🚪</button>
      </div>
    </div>
  );
}

/** Interação contextual ao chegar perto de uma mesa (E = sentar, F = assistir). */
export function TablePrompt() {
  const near = useGame((s) => s.nearTable);
  const t = useGame((s) => (s.nearTable ? s.tables[s.nearTable] : undefined));
  const busy = useGame((s) => !!(s.place.tableId || s.place.watching || s.modal));
  const def = TABLES.find((d) => d.id === near);
  const playable = !!(def && GAMES[def.kind]);
  const seated = t?.seats.filter(Boolean).length ?? 0;
  const canSit = playable && t && t.status !== 'jogando' && !t.isPrivate && seated < t.capacity;
  const canWatch = playable && t && t.spectators && t.status !== 'livre';

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (busy || !def || document.activeElement instanceof HTMLInputElement) return;
      if (e.code === 'KeyE' && canSit) (sfx('click'), sit(def.id));
      if (e.code === 'KeyF' && canWatch) (sfx('click'), watch(def.id));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, def, canSit, canWatch]);

  if (!def || busy) return null;
  let status = 'Mesa livre — senta aí!';
  if (!playable) status = `${GAME_LABEL[def.kind]} está em construção — por enquanto só dá pra olhar.`;
  else if (t?.status === 'jogando') status = `Partida rolando · ${t.watchers} assistindo`;
  else if (t?.isPrivate) status = 'Mesa reservada — precisa do código';
  else if (seated) status = `Aguardando jogadores (${seated}/${t!.capacity})`;
  return (
    <div className="plate prompt" key={def.id}>
      <h3>{def.label}</h3>
      <div className="st">{status}</div>
      <div className="row">
        {canSit && (
          <button className="btn red" onClick={() => sit(def.id)}>
            <span className="k">E</span> {seated ? 'Entrar na partida' : 'Sentar e aguardar'}
          </button>
        )}
        {canWatch && (
          <button className="btn cream" onClick={() => watch(def.id)}>
            <span className="k">F</span> Assistir
          </button>
        )}
        {playable && !t?.isPrivate && t?.status === 'livre' && (
          <button className="btn cream" onClick={() => useGame.getState().set({ modal: 'create' })}>Criar sala privada</button>
        )}
      </div>
    </div>
  );
}

export function Toasts() {
  const toasts = useGame((s) => s.toasts);
  return (
    <div className="toasts">
      {toasts.map((t) => (
        <div key={t.id} className={`plate toast ${t.kind}`}>{t.text}</div>
      ))}
    </div>
  );
}

export function Help() {
  const { seenHelp, set } = useGame();
  if (seenHelp) return null;
  return (
    <div className="plate help">
      <h4>Chegou no bar!</h4>
      <ul>
        <li><span className="kbd">WASD</span>andar · <span className="kbd">Shift</span>correr</li>
        <li><span className="kbd">Clique</span>girar a câmera (Esc solta)</li>
        <li><span className="kbd">E</span>sentar · <span className="kbd">F</span>assistir</li>
        <li><span className="kbd">Enter</span>conversar</li>
      </ul>
      <button className="btn small" onClick={() => set({ seenHelp: true })}>Valeu, entendi!</button>
    </div>
  );
}

export function Searching() {
  const mm = useGame((s) => s.mm);
  const [dots, setDots] = useState(0);
  const t0 = useRef(0);
  useEffect(() => {
    if (mm.state !== 'searching') return;
    t0.current = Date.now();
    const id = setInterval(() => setDots((d) => (d + 1) % 4), 400);
    return () => clearInterval(id);
  }, [mm.state]);
  if (mm.state === 'idle') return null;
  const close = () => useGame.getState().set({ mm: { state: 'idle' } });
  return (
    <div className="searching">
      <div className="plate">
        {mm.state === 'searching' ? (
          <>
            <div className="spinner" />
            <h2 style={{ fontFamily: 'var(--title)', margin: 0 }}>Procurando mesa{'.'.repeat(dots)}</h2>
            <p className="hand" style={{ fontSize: 22 }}>{GAME_LABEL[mm.kind!]} · olhando as mesas públicas</p>
          </>
        ) : (
          <>
            <h2 style={{ fontFamily: 'var(--title)', margin: 0 }}>Não rolou 😕</h2>
            <p>{mm.msg}</p>
            <button className="btn" onClick={close}>Fechar</button>
          </>
        )}
      </div>
    </div>
  );
}
