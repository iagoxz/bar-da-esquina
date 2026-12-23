// Texturas pintadas em canvas: piso, azulejo, reboco, cartazes, quadro de preços, peças de dominó.
// Geradas uma vez e cacheadas. Ver docs/ARQUITETURA.md sobre a troca futura por texturas KTX2 do Blender.
import * as THREE from 'three';

const cache = new Map<string, THREE.CanvasTexture>();

type Draw = (g: CanvasRenderingContext2D, w: number, h: number) => void;

export function canvasTex(key: string, w: number, h: number, draw: Draw, repeat?: [number, number]) {
  const hit = cache.get(key);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(...repeat);
  }
  cache.set(key, t);
  return t;
}

// pseudo-aleatório determinístico para a arte não "piscar" entre recarregamentos
function rand(seed: number) {
  return () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
}

function grain(g: CanvasRenderingContext2D, w: number, h: number, amount: number, seed = 1) {
  const img = g.getImageData(0, 0, w, h);
  const r = rand(seed);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (r() - 0.5) * amount;
    img.data[i] += n;
    img.data[i + 1] += n;
    img.data[i + 2] += n;
  }
  g.putImageData(img, 0, 0);
}

function stains(g: CanvasRenderingContext2D, w: number, h: number, n: number, color: string, seed = 3) {
  const r = rand(seed);
  for (let i = 0; i < n; i++) {
    const x = r() * w, y = r() * h, rad = 10 + r() * 60;
    const gr = g.createRadialGradient(x, y, 0, x, y, rad);
    gr.addColorStop(0, color);
    gr.addColorStop(1, 'transparent');
    g.fillStyle = gr;
    g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
}

/** Azulejo antigo azul e branco com motivo de flor e alguns trocados por outro modelo. */
export const azulejoTex = () =>
  canvasTex('azulejo', 512, 512, (g, w) => {
    const n = 4, s = w / n, r = rand(11);
    g.fillStyle = '#cfd6d4';
    g.fillRect(0, 0, w, w);
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const x = i * s + 2, y = j * s + 2, k = s - 4, cx = x + k / 2, cy = y + k / 2;
        const odd = r() < 0.1;
        g.fillStyle = odd ? '#f2ead0' : '#f4f3ec';
        g.fillRect(x, y, k, k);
        g.strokeStyle = g.fillStyle = odd ? '#3f7a4f' : '#2e5b8f';
        g.lineWidth = 3;
        // cantos (formam círculos ao juntar 4 azulejos)
        for (const [ax, ay] of [[x, y], [x + k, y], [x, y + k], [x + k, y + k]]) {
          g.beginPath();
          g.arc(ax, ay, k * 0.22, 0, Math.PI * 2);
          g.stroke();
        }
        // flor central
        for (let p = 0; p < 4; p++) {
          g.beginPath();
          g.ellipse(cx + Math.cos((p * Math.PI) / 2) * k * 0.14, cy + Math.sin((p * Math.PI) / 2) * k * 0.14, k * 0.11, k * 0.05, (p * Math.PI) / 2, 0, Math.PI * 2);
          g.fill();
        }
        g.beginPath();
        g.arc(cx, cy, k * 0.05, 0, Math.PI * 2);
        g.fillStyle = '#d9a43a';
        g.fill();
        if (r() < 0.15) {
          g.strokeStyle = 'rgba(60,60,60,0.5)';
          g.lineWidth = 1;
          g.beginPath();
          g.moveTo(x + r() * k, y);
          g.lineTo(x + r() * k, y + k);
          g.stroke();
        }
      }
    grain(g, w, w, 14, 5);
  });

export const ceilingTex = () =>
  canvasTex('ceiling', 512, 512, (g, w, h) => {
    g.fillStyle = '#d9cfb8';
    g.fillRect(0, 0, w, h);
    // forro de PVC em réguas
    for (let y = 0; y < h; y += 32) {
      g.fillStyle = 'rgba(0,0,0,0.08)';
      g.fillRect(0, y, w, 2);
    }
    stains(g, w, h, 10, 'rgba(120,90,40,0.15)', 21);
    grain(g, w, h, 10, 6);
  }, [6, 6]);

/** Calçada de pedra portuguesa em ondas preto e branco. */
export const calcadaTex = () =>
  canvasTex('calcada', 512, 512, (g, w, h) => {
    g.fillStyle = '#e9e5dc';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#2b2b2b';
    for (let band = -1; band < 4; band++) {
      g.beginPath();
      for (let x = 0; x <= w; x += 8) g.lineTo(x, band * 128 + 40 + Math.sin((x / w) * Math.PI * 2) * 34);
      for (let x = w; x >= 0; x -= 8) g.lineTo(x, band * 128 + 88 + Math.sin((x / w) * Math.PI * 2) * 34);
      g.fill();
    }
    // pedrinhas
    const r = rand(23);
    g.strokeStyle = 'rgba(120,120,110,0.5)';
    for (let i = 0; i < 2600; i++) {
      const x = r() * w, y = r() * h;
      g.lineWidth = 1;
      g.strokeRect(x, y, 6 + r() * 5, 6 + r() * 5);
    }
    grain(g, w, h, 20, 12);
  }, [8, 2]);

// ------------------------------------------------------------ cartazes
function paper(g: CanvasRenderingContext2D, w: number, h: number, bg: string) {
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  stains(g, w, h, 6, 'rgba(120,80,20,0.18)', w + h);
  grain(g, w, h, 20, w);
}

function center(g: CanvasRenderingContext2D, text: string, y: number, font: string, color: string, w: number) {
  g.font = font;
  g.fillStyle = color;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, w / 2, y);
}

export const posterTex = (kind: 'forro' | 'domino' | 'fiado' | 'time' | 'karaoke') =>
  canvasTex(`poster-${kind}`, 512, 720, (g, w, h) => {
    if (kind === 'forro') {
      paper(g, w, h, '#f6d34a');
      g.fillStyle = '#c0392b';
      g.fillRect(0, 0, w, 150);
      center(g, 'FORRÓ', 80, '110px Bungee', '#fff3d0', w);
      center(g, 'SÁBADO • 21H', 210, '54px Bungee', '#1d1d1b', w);
      center(g, 'Trio Pé de Serra', 320, '700 72px Caveat', '#1d1d1b', w);
      center(g, 'Sanfona, zabumba', 420, '700 52px Caveat', '#5a2a12', w);
      center(g, 'e triângulo!', 475, '700 52px Caveat', '#5a2a12', w);
      center(g, 'ENTRADA FRANCA', 640, '44px Bungee', '#c0392b', w);
    } else if (kind === 'domino') {
      paper(g, w, h, '#f2efe6');
      center(g, 'CAMPEONATO', 90, '62px Bungee', '#1f4e79', w);
      center(g, 'DE DOMINÓ', 165, '62px Bungee', '#1f4e79', w);
      for (let i = 0; i < 3; i++) {
        const x = 110 + i * 110, y = 230;
        g.fillStyle = '#fbfaf5';
        g.strokeStyle = '#222';
        g.lineWidth = 5;
        g.fillRect(x, y, 90, 170);
        g.strokeRect(x, y, 90, 170);
        g.fillStyle = '#222';
        g.fillRect(x + 8, y + 83, 74, 4);
        for (const [px, py] of [[25, 25], [65, 65], [45, 45], [25, 110], [65, 145]].slice(0, 3 + i))
          g.beginPath(), g.arc(x + px, y + py, 8, 0, 7), g.fill();
      }
      center(g, 'Inscrições no balcão', 480, '700 58px Caveat', '#222', w);
      center(g, 'Prêmio: 1 engradado', 560, '700 58px Caveat', '#a12', w);
      center(g, '(e a glória eterna)', 620, '700 40px Caveat', '#555', w);
    } else if (kind === 'fiado') {
      paper(g, w, h, '#fbf7ea');
      g.strokeStyle = '#a12';
      g.lineWidth = 14;
      g.strokeRect(20, 20, w - 40, h - 40);
      center(g, 'FIADO', 220, '120px Bungee', '#a12', w);
      center(g, 'SÓ', 360, '120px Bungee', '#a12', w);
      center(g, 'AMANHÃ', 500, '96px Bungee', '#a12', w);
      center(g, 'a gerência', 630, '700 50px Caveat', '#333', w);
    } else if (kind === 'time') {
      paper(g, w, h, '#efe7d4');
      center(g, 'E.C. ESQUINA', 70, '58px Bungee', '#d35400', w);
      center(g, 'Campeão da Várzea 1994', 135, '700 48px Caveat', '#1d1d1b', w);
      // "foto" desbotada do time
      g.fillStyle = '#8fa86a';
      g.fillRect(40, 180, w - 80, 380);
      const r = rand(99);
      for (let row = 0; row < 2; row++)
        for (let i = 0; i < 6; i++) {
          const x = 80 + i * 70 + (row ? 35 : 0), y = 300 + row * 120;
          g.fillStyle = `hsl(25, 40%, ${30 + r() * 30}%)`;
          g.beginPath();
          g.arc(x, y, 20, 0, 7);
          g.fill();
          g.fillStyle = i % 2 ? '#d35400' : '#1f3b73';
          g.fillRect(x - 24, y + 20, 48, 60);
        }
      g.fillStyle = 'rgba(255,230,180,0.25)';
      g.fillRect(40, 180, w - 80, 380);
      center(g, 'Saudades, Tião Canhoto (camisa 10)', 620, '700 36px Caveat', '#333', w);
    } else {
      paper(g, w, h, '#2b1847');
      center(g, 'KARAOKÊ', 120, '82px Bungee', '#ff5fa2', w);
      center(g, 'TODA QUINTA', 220, '52px Bungee', '#ffe066', w);
      center(g, 'Solte a voz,', 380, '700 64px Caveat', '#fff', w);
      center(g, 'segure o copo.', 450, '700 64px Caveat', '#fff', w);
      center(g, '🎤', 600, '120px serif', '#fff', w);
    }
  });

/** Quadro-negro de preços escrito a giz. */
export const priceBoardTex = () =>
  canvasTex('prices', 1024, 640, (g, w, h) => {
    g.fillStyle = '#5b3a1f';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#23302a';
    g.fillRect(24, 24, w - 48, h - 48);
    stains(g, w, h, 30, 'rgba(255,255,255,0.05)', 41);
    const items: [string, string][] = [
      ['Cerveja 600ml', '12,00'],
      ['Cachaça (dose)', '5,00'],
      ['Coxinha', '7,00'],
      ['Pastel de queijo', '8,00'],
      ['Torresmo (porção)', '18,00'],
      ['Refri lata', '6,00'],
      ['Água', '4,00'],
    ];
    center(g, 'Cardápio do Zé', 80, '700 72px Caveat', '#f7f1d8', w);
    g.font = '700 54px Caveat';
    items.forEach(([n, p], i) => {
      const y = 160 + i * 64;
      g.textAlign = 'left';
      g.fillStyle = '#f2f0e6';
      g.fillText(n, 70, y);
      g.textAlign = 'right';
      g.fillStyle = '#ffd86b';
      g.fillText('R$ ' + p, w - 70, y);
      g.strokeStyle = 'rgba(255,255,255,0.15)';
      g.setLineDash([4, 10]);
      g.beginPath();
      g.moveTo(420, y + 6);
      g.lineTo(w - 260, y + 6);
      g.stroke();
      g.setLineDash([]);
    });
    g.save();
    g.translate(w - 170, h - 70);
    g.rotate(-0.08);
    center(g, '* fiado não!', 0, '700 44px Caveat', '#ff8c8c', 0);
    g.restore();
  });

export const facadeSignTex = () =>
  canvasTex('facade', 1024, 256, (g, w, h) => {
    g.fillStyle = '#f2c230';
    g.fillRect(0, 0, w, h);
    stains(g, w, h, 20, 'rgba(110,70,10,0.25)', 61);
    g.strokeStyle = '#b8321f';
    g.lineWidth = 12;
    g.strokeRect(14, 14, w - 28, h - 28);
    center(g, 'BAR DA ESQUINA', 110, '112px Bungee', '#b8321f', w);
    center(g, 'Petiscos • Sinuca • Dominó • Truco', 200, '700 54px Caveat', '#2a1a0a', w);
    grain(g, w, h, 18, 62);
  });

export const crateTex = (hue: number) =>
  canvasTex(`crate-${hue}`, 256, 128, (g, w, h) => {
    g.fillStyle = `hsl(${hue}, 75%, 42%)`;
    g.fillRect(0, 0, w, h);
    g.fillStyle = `hsl(${hue}, 70%, 30%)`;
    for (let x = 18; x < w; x += 44) g.fillRect(x, 18, 26, h - 36);
    center(g, 'GELADA', h / 2, '34px Bungee', '#fff6dc', w);
    grain(g, w, h, 18, hue);
  });

/** Placa da mesa com o nome e um "selo" de status. */
export function tablePlate(label: string, status: string, color: string) {
  const key = `plate-${label}-${status}`;
  return canvasTex(key, 512, 200, (g, w, h) => {
    g.fillStyle = '#2a1a10';
    g.beginPath();
    g.roundRect(0, 0, w, h, 26);
    g.fill();
    g.fillStyle = '#f6ecd2';
    g.beginPath();
    g.roundRect(8, 8, w - 16, h - 16, 20);
    g.fill();
    center(g, label, 72, '52px Bungee', '#2a1a10', w);
    g.fillStyle = color;
    g.beginPath();
    g.roundRect(w / 2 - 150, 112, 300, 62, 31);
    g.fill();
    center(g, status, 145, '800 36px Nunito', '#fff', w);
  });
}

export function nameTag(name: string, color: string) {
  return canvasTex(`name-${name}-${color}`, 512, 96, (g, w, h) => {
    g.font = '800 54px Nunito';
    const tw = Math.min(w - 8, g.measureText(name).width + 48);
    g.fillStyle = 'rgba(20,12,6,0.72)';
    g.beginPath();
    g.roundRect((w - tw) / 2, 8, tw, h - 16, 40);
    g.fill();
    g.fillStyle = color;
    g.beginPath();
    g.arc((w - tw) / 2 + 26, h / 2, 9, 0, 7);
    g.fill();
    center(g, name, h / 2 + 2, '800 54px Nunito', '#fff7e6', w + 20);
  });
}

// ------------------------------------------------------------ dominó
const PIPS: Record<number, [number, number][]> = {
  0: [],
  1: [[0.5, 0.5]],
  2: [[0.25, 0.25], [0.75, 0.75]],
  3: [[0.25, 0.25], [0.5, 0.5], [0.75, 0.75]],
  4: [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]],
  5: [[0.25, 0.25], [0.75, 0.25], [0.5, 0.5], [0.25, 0.75], [0.75, 0.75]],
  6: [[0.25, 0.22], [0.75, 0.22], [0.25, 0.5], [0.75, 0.5], [0.25, 0.78], [0.75, 0.78]],
};

/** Face da peça: valor `a` na metade esquerda (-x), `b` na direita (+x). */
export const tileFaceTex = (a: number, b: number) =>
  canvasTex(`tile-${a}-${b}`, 256, 128, (g, w, h) => {
    g.fillStyle = '#f7f2e4';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#c9bfa6';
    g.fillRect(w / 2 - 2, 12, 4, h - 24);
    g.fillStyle = '#b08a2e';
    g.beginPath();
    g.arc(w / 2, h / 2, 7, 0, 7);
    g.fill();
    for (const [v, ox] of [[a, 0], [b, w / 2]] as const)
      for (const [px, py] of PIPS[v]) {
        g.fillStyle = '#0d0d0d';
        g.beginPath();
        g.arc(ox + 16 + px * (w / 2 - 32), 16 + py * (h - 32), 13, 0, 7);
        g.fill();
      }
  });

// ------------------------------------------------------------ baralho do truco (40 cartas, verso próprio do bar)
const SUIT_GLYPH: Record<string, string> = { O: '♦', E: '♠', C: '♥', P: '♣' };
const SUIT_RED: Record<string, boolean> = { O: true, C: true, E: false, P: false };

export const cardFaceTex = (r: string, s: string) =>
  canvasTex(`card-${r}${s}`, 256, 360, (g, w, h) => {
    g.fillStyle = '#fbf7ec';
    g.beginPath();
    g.roundRect(0, 0, w, h, 22);
    g.fill();
    g.strokeStyle = '#d8cfba';
    g.lineWidth = 4;
    g.stroke();
    const color = SUIT_RED[s] ? '#c0261e' : '#1c1c22';
    const glyph = SUIT_GLYPH[s];
    g.fillStyle = color;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    // cantos grandes: legível sentado à mesa
    g.font = '900 64px Nunito, sans-serif';
    g.fillText(r, 40, 46);
    g.font = '52px serif';
    g.fillText(glyph, 40, 100);
    g.save();
    g.translate(w - 40, h - 46);
    g.rotate(Math.PI);
    g.font = '900 64px Nunito, sans-serif';
    g.fillText(r, 0, 0);
    g.font = '52px serif';
    g.fillText(glyph, 0, -54);
    g.restore();
    // centro: figura (letra grande com moldura) ou naipe grande
    if ('QJK'.includes(r)) {
      g.strokeStyle = color;
      g.lineWidth = 5;
      g.beginPath();
      g.roundRect(64, 96, w - 128, h - 192, 14);
      g.stroke();
      g.font = '900 120px Bungee, sans-serif';
      g.fillText(r, w / 2, h / 2 - 4);
      g.font = '46px serif';
      g.fillText(glyph, w / 2, h / 2 + 70);
    } else {
      g.font = `${r === 'A' ? 190 : 150}px serif`;
      g.fillText(glyph, w / 2, h / 2 + 8);
    }
  });

export const cardBackTex = () =>
  canvasTex('card-back', 256, 360, (g, w, h) => {
    g.fillStyle = '#fbf7ec';
    g.beginPath();
    g.roundRect(0, 0, w, h, 22);
    g.fill();
    g.fillStyle = '#b8322a';
    g.beginPath();
    g.roundRect(14, 14, w - 28, h - 28, 14);
    g.fill();
    g.strokeStyle = 'rgba(255,240,200,0.55)';
    g.lineWidth = 3;
    for (let i = -h; i < w + h; i += 22) {
      g.beginPath();
      g.moveTo(i, 14);
      g.lineTo(i + h, h);
      g.stroke();
    }
    g.fillStyle = '#f2c230';
    g.beginPath();
    g.arc(w / 2, h / 2, 62, 0, 7);
    g.fill();
    g.fillStyle = '#b8322a';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = '30px Bungee, sans-serif';
    g.fillText('BAR DA', w / 2, h / 2 - 14);
    g.fillText('ESQUINA', w / 2, h / 2 + 18);
  });

// ------------------------------------------------------------ bolas de sinuca (mapa equirretangular por número)
const BALL_COLORS = ['#f4f1e6', '#f2c418', '#1d4fa3', '#c8281e', '#5b2a86', '#e0761c', '#1d7a3e', '#7a1f1f', '#151515'];
export const ballTex = (id: number) =>
  canvasTex(`ball-${id}`, 256, 128, (g, w, h) => {
    const color = BALL_COLORS[id === 0 ? 0 : id === 8 ? 8 : ((id - 1) % 8) + 1];
    const stripe = id > 8;
    g.fillStyle = stripe || id === 0 ? '#f6f2e6' : color;
    g.fillRect(0, 0, w, h);
    if (stripe) {
      g.fillStyle = color;
      g.fillRect(0, h * 0.3, w, h * 0.4);
    }
    if (id === 0) {
      g.fillStyle = '#c8281e'; // pontinho vermelho da branca, ajuda a ver o efeito girando
      for (const x of [w * 0.25, w * 0.75]) {
        g.beginPath();
        g.arc(x, h / 2, 5, 0, 7);
        g.fill();
      }
      return;
    }
    for (const x of [w * 0.25, w * 0.75]) {
      g.fillStyle = '#fbf8ee';
      g.beginPath();
      g.ellipse(x, h / 2, 17, 22, 0, 0, 7);
      g.fill();
      g.fillStyle = '#151515';
      g.font = '900 26px Nunito, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(String(id), x, h / 2 + 1);
    }
  });

// ------------------------------------------------------------ piso cerâmico octogonal e azulejo bege (bar clássico)
/** Cor: lajota creme octogonal com tozetinho escuro; o mesmo desenho em cinza serve de bumpMap. */
function octTiles(g: CanvasRenderingContext2D, w: number, bump: boolean) {
  const n = 4, s = w / n, c = s * 0.29; // c = corte do octógono
  g.fillStyle = bump ? '#202020' : '#6d5a48'; // rejunte
  g.fillRect(0, 0, w, w);
  const r = rand(5);
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      const x = i * s, y = j * s, gap = 2.5;
      g.fillStyle = bump ? '#e8e8e8' : `hsl(${36 + r() * 6}, ${32 + r() * 8}%, ${80 + r() * 5}%)`;
      g.beginPath();
      g.moveTo(x + c, y + gap);
      g.lineTo(x + s - c, y + gap);
      g.lineTo(x + s - gap, y + c);
      g.lineTo(x + s - gap, y + s - c);
      g.lineTo(x + s - c, y + s - gap);
      g.lineTo(x + c, y + s - gap);
      g.lineTo(x + gap, y + s - c);
      g.lineTo(x + gap, y + c);
      g.closePath();
      g.fill();
      if (!bump) {
        // leve degradê de brilho em cada peça
        const gr = g.createRadialGradient(x + s * 0.35, y + s * 0.3, 2, x + s / 2, y + s / 2, s * 0.7);
        gr.addColorStop(0, 'rgba(255,255,255,0.18)');
        gr.addColorStop(1, 'rgba(0,0,0,0.06)');
        g.fillStyle = gr;
        g.fill();
      }
    }
  // tozetinhos nos cantos (quadrado girado 45°)
  for (let i = 0; i <= n; i++)
    for (let j = 0; j <= n; j++) {
      g.fillStyle = bump ? '#d0d0d0' : '#3b2c25';
      g.beginPath();
      const x = i * s, y = j * s, k = c - 4;
      g.moveTo(x, y - k);
      g.lineTo(x + k, y);
      g.lineTo(x, y + k);
      g.lineTo(x - k, y);
      g.closePath();
      g.fill();
    }
  if (!bump) {
    stains(g, w, w, 10, 'rgba(90,60,30,0.10)', 77);
    grain(g, w, w, 12, 78);
  }
}
export const octFloorTex = () => canvasTex('oct-floor', 1024, 1024, (g, w) => octTiles(g, w, false), [9, 7]);
export const octFloorBump = () => {
  const t = canvasTex('oct-floor-bump', 512, 512, (g, w) => octTiles(g, w, true), [9, 7]);
  t.colorSpace = THREE.NoColorSpace;
  return t;
};

function squareTiles(g: CanvasRenderingContext2D, w: number, bump: boolean) {
  const n = 6, s = w / n, r = rand(9);
  g.fillStyle = bump ? '#202020' : '#b9a789';
  g.fillRect(0, 0, w, w);
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      g.fillStyle = bump ? '#e6e6e6' : `hsl(${42 + r() * 5}, ${48 + r() * 8}%, ${76 + r() * 6}%)`;
      g.fillRect(i * s + 2, j * s + 2, s - 4, s - 4);
      if (!bump) {
        const gr = g.createLinearGradient(i * s, j * s, i * s + s, j * s + s);
        gr.addColorStop(0, 'rgba(255,255,255,0.2)');
        gr.addColorStop(1, 'rgba(0,0,0,0.05)');
        g.fillStyle = gr;
        g.fillRect(i * s + 2, j * s + 2, s - 4, s - 4);
      }
    }
  if (!bump) grain(g, w, w, 8, 91);
}
export const beigeTileTex = () => canvasTex('beige-tile', 512, 512, (g, w) => squareTiles(g, w, false));
export const beigeTileBump = () => {
  const t = canvasTex('beige-tile-bump', 256, 256, (g, w) => squareTiles(g, w, true));
  t.colorSpace = THREE.NoColorSpace;
  return t;
};
