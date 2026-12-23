import { createRoot } from 'react-dom/client';
import { App } from './ui/App';
import './ui/styles.css';

// as texturas pintadas em canvas usam as fontes: espera carregarem (com teto, para não travar offline)
const fonts = ['48px Bungee', '700 48px Caveat', '800 48px Nunito'].map((f) => document.fonts.load(f));
Promise.race([Promise.all(fonts), new Promise((r) => setTimeout(r, 2500))]).finally(() =>
  createRoot(document.getElementById('root')!).render(<App />),
);
