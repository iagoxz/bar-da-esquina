import { useEffect } from 'react';
import { World } from '../scene/World';
import { Menu, Modals } from './Menu';
import { Help, Searching, TablePrompt, Toasts, TopBar } from './Hud';
import { Chat } from './Chat';
import { TablePanel } from './TablePanel';
import { connect, useGame } from '../store';
import { initAudio, setVolumes } from '../audio/audio';

export function App() {
  const screen = useGame((s) => s.screen);
  const music = useGame((s) => s.music);
  const sfxVol = useGame((s) => s.sfx);
  useEffect(() => setVolumes(music, sfxVol), [music, sfxVol]);
  useEffect(() => {
    // navegadores só liberam áudio depois de um gesto do usuário
    const go = () => initAudio();
    window.addEventListener('pointerdown', go, { once: true });
    window.addEventListener('keydown', go, { once: true });
    // link de convite: ?sala=CODIGO abre direto o "entrar com código"
    if (new URLSearchParams(location.search).get('sala')) useGame.getState().set({ modal: 'code' });
    // recarregou a página (atualização de código, F5) estando no bar: volta direto, sem passar pelo menu.
    // O servidor reconhece o token da aba e devolve a mesma cadeira/partida.
    else if (sessionStorage.getItem('bar-in') === '1' && useGame.getState().name.trim().length >= 2)
      void connect().then((ok) => ok && useGame.getState().set({ screen: 'bar' }));
  }, []);
  // depois da checagem acima (efeitos rodam em ordem): lembra se esta aba está no bar
  useEffect(() => sessionStorage.setItem('bar-in', screen === 'bar' ? '1' : ''), [screen]);
  return (
    <>
      <World />
      {screen === 'menu' ? (
        <Menu />
      ) : (
        <div className="ui">
          <TopBar />
          <Help />
          <TablePrompt />
          <TablePanel />
          <Chat />
          <Searching />
        </div>
      )}
      <Modals />
      <Toasts />
    </>
  );
}
