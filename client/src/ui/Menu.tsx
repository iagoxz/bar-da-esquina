import { CHARACTERS, GAME_LABEL, GAMES, type GameKind, type RoomConfig } from '@bar/shared';
import { useState } from 'react';
import { connect, createRoom, findMatch, joinCode, toast, useGame } from '../store';
import { initAudio, sfx } from '../audio/audio';

const KIND_ICON: Record<GameKind, string> = { domino: '🁫', truco: '🃏', sinuca: '🎱' };

/** Garante nome válido, conecta e entra no bar. */
async function enter(): Promise<boolean> {
  const s = useGame.getState();
  if (s.name.trim().length < 2) {
    toast('Diz teu nome primeiro (2 a 16 letras).', 'error');
    return false;
  }
  initAudio();
  if (!(await connect())) return false;
  s.set({ screen: 'bar', modal: null });
  return true;
}

export function Menu() {
  const { name, character, set } = useGame();
  const ch = CHARACTERS.find((c) => c.id === character)!;
  const pickChar = (id: typeof character) => (sfx('click'), set({ character: id }));
  return (
    <div className="menu">
      <div className="menu-left">
        <div className="logo">
          <div className="bulbs">
            {Array.from({ length: 10 }, (_, i) => (
              <i key={i} style={{ left: `${i * 11}%`, top: i % 2 ? '100%' : 0, animationDelay: `${i * 0.16}s` }} />
            ))}
          </div>
          <h1>BAR DA<br />ESQUINA</h1>
          <div className="sub">sinuca • truco • dominó</div>
        </div>
        <div className="plate menu-card">
          <label htmlFor="nm">Como te chamam no bar?</label>
          <input id="nm" maxLength={16} value={name} placeholder="Seu apelido" onChange={(e) => set({ name: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && enter()} />
          <label>Quem você vai ser hoje?</label>
          <div className="char-pick">
            {CHARACTERS.map((c) => (
              <button key={c.id} className={c.id === character ? 'on' : ''} onClick={() => pickChar(c.id)}>
                {c.name}
              </button>
            ))}
          </div>
          <div className="menu-buttons">
            <button className="btn big red" onClick={enter}>🍺 Entrar no Bar</button>
            <button className="btn" onClick={() => set({ modal: 'find' })}>🔎 Procurar Partida</button>
            <button className="btn" onClick={() => set({ modal: 'create' })}>➕ Criar Sala</button>
            <button className="btn cream" onClick={() => set({ modal: 'code' })}>🔑 Entrar com Código</button>
            <button className="btn cream" onClick={() => set({ modal: 'chars' })}>🎭 Personagens</button>
            <button className="btn cream" onClick={() => set({ modal: 'settings' })} style={{ gridColumn: '1 / -1' }}>⚙️ Configurações</button>
          </div>
        </div>
      </div>
      <div />
      <CharCard id={ch.id} className="plate char-card" />
      <div className="footer-note">Puxa uma cadeira que a casa é sua.</div>
    </div>
  );
}

function CharCard({ id, className }: { id: string; className?: string }) {
  const c = CHARACTERS.find((x) => x.id === id)!;
  return (
    <div className={className}>
      <h2>{c.name}</h2>
      <div className="title">{c.title}</div>
      <p>{c.bio}</p>
      <div className="quote">“{c.catchphrase}”</div>
      <div className="ability">
        <b>{c.ability.name}</b>
        <span className="tag">{GAME_LABEL[c.ability.game]}</span>
        <p style={{ margin: '6px 0 0' }}>{c.ability.desc}</p>
        <small className="muted">Habilidades valem só no modo especial, anunciado antes da partida (em desenvolvimento).</small>
      </div>
    </div>
  );
}

// ------------------------------------------------------------ modais
export function Modals() {
  const modal = useGame((s) => s.modal);
  if (!modal) return null;
  const close = () => useGame.getState().set({ modal: null });
  return (
    <div className="backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="plate modal">
        <button className="btn small cream close" onClick={close}>✕</button>
        {modal === 'find' && <FindModal />}
        {modal === 'create' && <CreateModal />}
        {modal === 'code' && <CodeModal />}
        {modal === 'chars' && <CharsModal />}
        {modal === 'settings' && <SettingsModal />}
        {modal === 'players' && <PlayersModal />}
      </div>
    </div>
  );
}

function KindPicker({ value, onChange }: { value: GameKind; onChange: (k: GameKind) => void }) {
  return (
    <div className="kind-grid">
      {(['domino', 'truco', 'sinuca'] as GameKind[]).map((k) => (
        <button key={k} className={`kind ${value === k ? 'on' : ''}`} disabled={!GAMES[k]} onClick={() => onChange(k)}>
          <div className="ico">{KIND_ICON[k]}</div>
          <b>{GAME_LABEL[k]}</b>
          <small>{GAMES[k] ? 'Disponível' : 'Em construção'}</small>
        </button>
      ))}
    </div>
  );
}

const inBar = () => useGame.getState().screen === 'bar' || enter();

function FindModal() {
  const [kind, setKind] = useState<GameKind>('domino');
  return (
    <>
      <h2>Procurar partida</h2>
      <KindPicker value={kind} onChange={setKind} />
      <p className="hand" style={{ fontSize: 22 }}>A gente te leva até uma mesa pública com gente esperando (ou abre uma nova).</p>
      <button
        className="btn big red"
        style={{ width: '100%' }}
        onClick={async () => {
          if (!(await inBar())) return;
          useGame.getState().set({ modal: null });
          await findMatch(kind);
        }}
      >
        Achar mesa de {GAME_LABEL[kind]}
      </button>
    </>
  );
}

function CreateModal() {
  const [kind, setKind] = useState<GameKind>('domino');
  const [cfg, setCfg] = useState<RoomConfig>({ players: 2, target: 50, spectators: true });
  const mod = GAMES[kind];
  const pick = (k: GameKind) => {
    setKind(k);
    setCfg({ players: k === 'domino' ? 2 : 2, target: k === 'truco' ? 12 : 50, races: 1, spectators: cfg.spectators });
  };
  return (
    <>
      <h2>Criar sala privada</h2>
      <KindPicker value={kind} onChange={pick} />
      {mod && (
        <>
          <div className="field">
            <span>Jogadores</span>
            <div className="seg">
              {mod.playerCounts.map((n) => (
                <button key={n} className={cfg.players === n ? 'on' : ''} onClick={() => setCfg({ ...cfg, players: n })}>{n}</button>
              ))}
            </div>
          </div>
          {kind !== 'sinuca' ? (
            <div className="field">
              <span>Partida até</span>
              <div className="seg">
                {(kind === 'truco' ? [12, 24] : [50, 100, 150]).map((n) => (
                  <button key={n} className={cfg.target === n ? 'on' : ''} onClick={() => setCfg({ ...cfg, target: n })}>{n} pontos</button>
                ))}
              </div>
            </div>
          ) : (
            <div className="field">
              <span>Melhor de</span>
              <div className="seg">
                {[1, 3, 5].map((n) => (
                  <button key={n} className={(cfg.races ?? 1) === Math.ceil(n / 2) ? 'on' : ''} onClick={() => setCfg({ ...cfg, races: Math.ceil(n / 2) })}>
                    {n === 1 ? '1 partida' : `${n} partidas`}
                  </button>
                ))}
              </div>
            </div>
          )}
          <div className="field">
            <span>Espectadores</span>
            <div className="seg">
              <button className={cfg.spectators ? 'on' : ''} onClick={() => setCfg({ ...cfg, spectators: true })}>Pode assistir</button>
              <button className={!cfg.spectators ? 'on' : ''} onClick={() => setCfg({ ...cfg, spectators: false })}>Só quem joga</button>
            </div>
          </div>
          <div className="field">
            <span>Habilidades especiais</span>
            <div className="seg">
              <button className="on">Desligadas</button>
              <button disabled title="Chega na Fase 5">Ligadas (em breve)</button>
            </div>
          </div>
        </>
      )}
      <button
        className="btn big red"
        style={{ width: '100%' }}
        disabled={!mod}
        onClick={async () => {
          if (!(await inBar())) return;
          if (await createRoom(kind, cfg)) useGame.getState().set({ modal: null });
        }}
      >
        Reservar mesa e gerar código
      </button>
    </>
  );
}

function CodeModal() {
  const [code, setCode] = useState(new URLSearchParams(location.search).get('sala') ?? '');
  const go = async () => {
    if (!(await inBar())) return;
    if (await joinCode(code)) useGame.getState().set({ modal: null });
  };
  return (
    <>
      <h2>Entrar com código</h2>
      <p className="hand" style={{ fontSize: 22, margin: '0 0 10px' }}>Pede o código pra quem criou a mesa.</p>
      <div className="row">
        <input
          autoFocus
          value={code}
          maxLength={5}
          placeholder="EX: K7M2Q"
          style={{ fontFamily: 'var(--title)', fontSize: 26, letterSpacing: 6, textTransform: 'uppercase', flex: 1 }}
          onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
          onKeyDown={(e) => e.key === 'Enter' && code.length === 5 && go()}
        />
        <button className="btn big red" disabled={code.length !== 5} onClick={go}>Entrar</button>
      </div>
    </>
  );
}

function CharsModal() {
  const { character, set } = useGame();
  const screen = useGame((s) => s.screen);
  return (
    <>
      <h2>Personagens</h2>
      {screen === 'bar' && <p className="muted">Para trocar de personagem, saia e entre de novo no bar.</p>}
      <div className="seg" style={{ marginBottom: 10 }}>
        {CHARACTERS.map((c) => (
          <button key={c.id} className={c.id === character ? 'on' : ''} disabled={screen === 'bar'} onClick={() => set({ character: c.id })}>
            {c.name}
          </button>
        ))}
      </div>
      <CharCard id={character} />
    </>
  );
}

function SettingsModal() {
  const s = useGame();
  return (
    <>
      <h2>Configurações</h2>
      <div className="field">
        <span>Qualidade gráfica</span>
        <div className="seg">
          {(['baixa', 'media', 'alta'] as const).map((q) => (
            <button key={q} className={s.quality === q ? 'on' : ''} onClick={() => s.set({ quality: q })}>
              {q === 'media' ? 'Média' : q[0].toUpperCase() + q.slice(1)}
            </button>
          ))}
        </div>
        <small className="muted">Baixa: sem sombras, menos luzes. Alta: sombras finas, reflexos e brilho.</small>
      </div>
      <label className="field" style={{ display: 'block' }}>
        <span>Música da jukebox — {Math.round(s.music * 100)}%</span>
        <input type="range" min={0} max={1} step={0.05} value={s.music} onChange={(e) => s.set({ music: +e.target.value })} />
      </label>
      <label className="field" style={{ display: 'block' }}>
        <span>Efeitos e ambiente — {Math.round(s.sfx * 100)}%</span>
        <input type="range" min={0} max={1} step={0.05} value={s.sfx} onChange={(e) => s.set({ sfx: +e.target.value })} />
      </label>
      <label className="field" style={{ display: 'block' }}>
        <span>Sensibilidade do mouse — {s.sensitivity.toFixed(1)}x</span>
        <input type="range" min={0.3} max={2.5} step={0.1} value={s.sensitivity} onChange={(e) => s.set({ sensitivity: +e.target.value })} />
      </label>
    </>
  );
}

function PlayersModal() {
  const { players, meId, muted, set } = useGame();
  const list = Object.values(players);
  return (
    <>
      <h2>No bar agora ({list.length})</h2>
      <ul className="seats">
        {list.map((p) => (
          <li key={p.id}>
            <span className="mini-avatar" style={{ background: { ze: '#ffd24a', cida: '#ff8fb1', biscoito: '#ff9a3c' }[p.character] }} />
            {p.name} {p.id === meId && <span className="tag">você</span>}
            {p.id !== meId && (
              <button
                className="btn small cream"
                style={{ marginLeft: 'auto' }}
                onClick={() => set({ muted: muted.includes(p.id) ? muted.filter((m) => m !== p.id) : [...muted, p.id] })}
              >
                {muted.includes(p.id) ? '🔊 Ouvir' : '🔇 Silenciar'}
              </button>
            )}
          </li>
        ))}
      </ul>
      <small className="muted">Silenciar esconde chat e balões dessa pessoa só para você.</small>
    </>
  );
}
