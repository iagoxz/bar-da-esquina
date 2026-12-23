import { useEffect, useRef, useState } from 'react';
import { EMOJIS, QUICK_PHRASES } from '@bar/shared';
import { sendChat, sendEmote, toast, useGame } from '../store';
import { sfx } from '../audio/audio';
import { CHAR_COLOR } from '../scene/Avatars';

export function Chat() {
  const { chat, chatTab, unread, place, meId, muted, set } = useGame();
  const atTable = !!(place.tableId || place.watching);
  const [text, setText] = useState('');
  const [quick, setQuick] = useState(false);
  const [min, setMin] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const tab = atTable ? chatTab : 'bar';
  const msgs = chat.filter((m) => m.channel === tab && !muted.includes(m.from));

  // Enter abre o chat; Esc devolve o foco ao jogo
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter' && document.activeElement !== input.current && !(document.activeElement instanceof HTMLInputElement)) {
        e.preventDefault();
        setMin(false);
        document.exitPointerLock?.();
        input.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    log.current?.scrollTo({ top: 1e6 });
    if (unread[tab]) set({ unread: { ...unread, [tab]: 0 } });
    const last = msgs[msgs.length - 1];
    if (last && last.from !== meId && Date.now() - last.at < 2000) sfx('pop');
  }, [msgs.length, tab]); // eslint-disable-line react-hooks/exhaustive-deps

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    const t = text.trim();
    if (!t) return input.current?.blur();
    if (await sendChat(t)) setText('');
  };

  const mute = (id: string, name: string) => {
    if (id === meId) return;
    const on = !muted.includes(id);
    set({ muted: on ? [...muted, id] : muted.filter((m) => m !== id) });
    toast(on ? `${name} silenciado.` : `${name} pode falar de novo.`);
  };

  return (
    <div className={`plate chat ${min ? 'min' : ''}`}>
      <div className="chat-tabs">
        <button className={tab === 'bar' ? 'on' : ''} onClick={() => set({ chatTab: 'bar' })}>
          Bar {unread.bar > 0 && tab !== 'bar' && <span className="badge">{unread.bar}</span>}
        </button>
        {atTable && (
          <button className={tab === 'table' ? 'on' : ''} onClick={() => set({ chatTab: 'table' })}>
            Mesa {unread.table > 0 && tab !== 'table' && <span className="badge">{unread.table}</span>}
          </button>
        )}
        <span className="sp" />
        <button onClick={() => setQuick(!quick)} title="Frases rápidas">💬</button>
        <button onClick={() => setMin(!min)} title={min ? 'Expandir' : 'Recolher'}>{min ? '▴' : '▾'}</button>
      </div>
      <div className="log" ref={log}>
        {!msgs.length && <div className="empty">{tab === 'bar' ? 'Ninguém falou nada ainda. Puxa assunto!' : 'Conversa da mesa aparece aqui.'}</div>}
        {msgs.map((m) => (
          <div key={m.id} className="m">
            <time>{new Date(m.at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</time>
            <b style={{ color: '#2a1a10', textDecorationColor: CHAR_COLOR[m.character] }} title={m.from === meId ? '' : 'Clique para silenciar'} onClick={() => mute(m.from, m.name)}>
              <span style={{ background: CHAR_COLOR[m.character], borderRadius: 4, padding: '0 4px', border: '1.5px solid #2a1a10' }}>{m.name}</span>
            </b>{' '}
            {m.text}
          </div>
        ))}
      </div>
      {quick && (
        <div className="quick">
          {QUICK_PHRASES.map((q) => (
            <button key={q} onClick={() => (sendEmote(q), setQuick(false))}>{q}</button>
          ))}
          {EMOJIS.map((q) => (
            <button key={q} className="emo" onClick={() => (sendEmote(q), setQuick(false))}>{q}</button>
          ))}
        </div>
      )}
      <form onSubmit={send}>
        <input
          ref={input}
          value={text}
          maxLength={200}
          placeholder={tab === 'bar' ? 'Falar com o bar… (Enter)' : 'Falar com a mesa… (Enter)'}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === 'Escape' && input.current?.blur()}
        />
        <button className="btn small">➤</button>
      </form>
    </div>
  );
}
