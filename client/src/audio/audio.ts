// Áudio 100% sintetizado com WebAudio: sem arquivos de terceiros, sem licença a pagar.
// Fontes espaciais (PannerNode HRTF) para ventilador, TV e jukebox; efeitos curtos para jogo e UI.
// ponytail: síntese é placeholder de qualidade "ok"; trocar por gravações próprias (OGG) quando houver foley.
import { FANS, JUKEBOX, TV } from '../scene/layout';

let ctx: AudioContext | null = null;
let master: GainNode, music: GainNode, fx: GainNode, amb: GainNode;
let noiseBuf: AudioBuffer;
const levels = { music: 0.5, sfx: 0.8 };

export function setVolumes(m: number, s: number) {
  levels.music = m;
  levels.sfx = s;
  if (!ctx) return;
  music.gain.setTargetAtTime(m * 0.5, ctx.currentTime, 0.1);
  fx.gain.setTargetAtTime(s, ctx.currentTime, 0.1);
  amb.gain.setTargetAtTime(s * 0.6, ctx.currentTime, 0.1);
}

function panner(x: number, y: number, z: number, ref = 2) {
  const p = ctx!.createPanner();
  p.panningModel = 'HRTF';
  p.distanceModel = 'inverse';
  p.refDistance = ref;
  p.rolloffFactor = 1.4;
  p.positionX.value = x;
  p.positionY.value = y;
  p.positionZ.value = z;
  return p;
}

function noise(loop = true) {
  const s = ctx!.createBufferSource();
  s.buffer = noiseBuf;
  s.loop = loop;
  return s;
}

/** Inicia o áudio (precisa de um gesto do usuário). Idempotente. */
export function initAudio() {
  if (ctx) return void ctx.resume();
  ctx = new AudioContext();
  master = ctx.createGain();
  master.connect(ctx.destination);
  music = ctx.createGain();
  fx = ctx.createGain();
  amb = ctx.createGain();
  [music, fx, amb].forEach((g) => g.connect(master));
  setVolumes(levels.music, levels.sfx);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

  // ambiente gravado (CC0, client/public/audio/CREDITOS.md): fundo do salão + fontes espaciais
  void FANS;
  void startAmbience();

  // torcida da TV (fica mais alta nos gols)
  const crowd = noise();
  const cbp = ctx.createBiquadFilter();
  cbp.type = 'bandpass';
  cbp.frequency.value = 1100;
  cbp.Q.value = 0.5;
  tvGain = ctx.createGain();
  tvGain.gain.value = 0; // silêncio fora dos lances: só a explosão da torcida nos gols
  crowd.connect(cbp).connect(tvGain).connect(panner(TV.x, TV.y, TV.z + 0.3, 1.5)).connect(amb);
  crowd.start();

  startMusic();
}

let tvGain: GainNode;
export function crowdSwell(big: boolean) {
  if (!ctx) return;
  const t = ctx.currentTime;
  tvGain.gain.cancelScheduledValues(t);
  tvGain.gain.setTargetAtTime(big ? 0.6 : 0.25, t, 0.1);
  tvGain.gain.setTargetAtTime(0, t + (big ? 3 : 1.2), 0.8);
}

export function setListener(px: number, py: number, pz: number, fx_: number, fy: number, fz: number) {
  if (!ctx || ![px, py, pz, fx_, fy, fz].every(Number.isFinite)) return; // NaN não pode derrubar o quadro
  const l = ctx.listener;
  if (l.positionX) {
    l.positionX.value = px;
    l.positionY.value = py;
    l.positionZ.value = pz;
    l.forwardX.value = fx_;
    l.forwardY.value = fy;
    l.forwardZ.value = fz;
    l.upX.value = 0;
    l.upY.value = 1;
    l.upZ.value = 0;
  }
}

// ------------------------------------------------------------ efeitos
type Sfx = 'clack' | 'click' | 'pop' | 'nope' | 'win' | 'sit' | 'ball' | 'cue' | 'pocket';
export function sfx(kind: Sfx) {
  if (!ctx) return;
  const t = ctx.currentTime;
  const env = (g: GainNode, peak: number, dur: number) => {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  };
  if (kind === 'clack') {
    // peça batendo na mesa: estalo agudo + corpo grave de madeira
    for (const [f, q, peak, dur] of [[2600, 4, 0.9, 0.06], [420, 2, 0.6, 0.12]] as const) {
      const n = noise(false);
      const b = ctx.createBiquadFilter();
      b.type = 'bandpass';
      b.frequency.value = f * (0.9 + Math.random() * 0.2);
      b.Q.value = q;
      const g = ctx.createGain();
      env(g, peak, dur);
      n.connect(b).connect(g).connect(fx);
      n.start(t);
      n.stop(t + dur + 0.02);
    }
    return;
  }
  if (kind === 'ball' || kind === 'cue') {
    // bola de resina: estalo seco e agudo (parciais inarmônicas com decaimento muito rápido)
    const base = kind === 'cue' ? 1800 : 2900 + Math.random() * 500;
    for (const [mul, peak, dur] of [[1, 0.5, 0.05], [1.73, 0.25, 0.035], [2.61, 0.12, 0.025]] as const) {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = base * mul;
      env(g, peak * (kind === 'cue' ? 0.8 : 1), dur);
      o.connect(g).connect(fx);
      o.start(t);
      o.stop(t + dur + 0.02);
    }
    return;
  }
  if (kind === 'pocket') {
    // bola caindo e rolando no bolso: baque grave + chacoalhar curto
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(160, t);
    o.frequency.exponentialRampToValueAtTime(70, t + 0.2);
    env(g, 0.7, 0.25);
    o.connect(g).connect(fx);
    o.start(t);
    o.stop(t + 0.3);
    return;
  }
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.connect(g).connect(fx);
  if (kind === 'click') (o.frequency.value = 900), env(g, 0.15, 0.05);
  if (kind === 'sit') (o.type = 'triangle'), o.frequency.setValueAtTime(220, t), o.frequency.exponentialRampToValueAtTime(140, t + 0.15), env(g, 0.3, 0.18);
  if (kind === 'pop') (o.type = 'sine'), o.frequency.setValueAtTime(600, t), o.frequency.exponentialRampToValueAtTime(1200, t + 0.06), env(g, 0.18, 0.09);
  if (kind === 'nope') (o.type = 'square'), (o.frequency.value = 140), env(g, 0.08, 0.15);
  if (kind === 'win') {
    o.type = 'triangle';
    [523, 659, 784, 1047].forEach((f, i) => o.frequency.setValueAtTime(f, t + i * 0.1));
    g.gain.setValueAtTime(0.25, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.7);
  }
  o.start(t);
  o.stop(t + 0.8);
}

// ------------------------------------------------------------ jukebox: forrozinho sintetizado
// Progressão I–vi–IV–V em Dó, 112 BPM: zabumba, triângulo, baixo e "sanfona" (serra filtrada).
function startMusic() {
  const c = ctx!;
  const out = c.createGain();
  out.gain.value = 0.9;
  out.connect(panner(JUKEBOX.x, 1.0, JUKEBOX.z + 0.4, 2.5)).connect(music);
  const bpm = 112, beat = 60 / bpm, eighth = beat / 2;
  const chords = [
    [261.6, 329.6, 392.0],
    [220.0, 261.6, 329.6],
    [174.6, 220.0, 261.6],
    [196.0, 246.9, 293.7],
  ];
  const bass = [130.8, 110.0, 87.3, 98.0];
  let next = c.currentTime + 0.2;
  let step = 0;

  const hit = (time: number, f0: number, f1: number, dur: number, peak: number, type: OscillatorType = 'sine') => {
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, time);
    o.frequency.exponentialRampToValueAtTime(f1, time + dur);
    g.gain.setValueAtTime(peak, time);
    g.gain.exponentialRampToValueAtTime(0.0001, time + dur);
    o.connect(g).connect(out);
    o.start(time);
    o.stop(time + dur + 0.02);
  };
  const tri = (time: number, open: boolean) => {
    const n = noise(false);
    const h = c.createBiquadFilter();
    h.type = 'highpass';
    h.frequency.value = 7000;
    const g = c.createGain();
    g.gain.setValueAtTime(open ? 0.08 : 0.04, time);
    g.gain.exponentialRampToValueAtTime(0.0001, time + (open ? 0.12 : 0.03));
    n.connect(h).connect(g).connect(out);
    n.start(time);
    n.stop(time + 0.15);
  };
  const accordion = (time: number, freqs: number[], dur: number) => {
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1800;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.linearRampToValueAtTime(0.035, time + 0.02);
    g.gain.setValueAtTime(0.035, time + dur * 0.7);
    g.gain.linearRampToValueAtTime(0.0001, time + dur);
    lp.connect(g).connect(out);
    for (const f of freqs)
      for (const det of [-6, 6]) {
        const o = c.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = f;
        o.detune.value = det;
        o.connect(lp);
        o.start(time);
        o.stop(time + dur + 0.02);
      }
  };

  setInterval(() => {
    while (next < c.currentTime + 0.3) {
      const bar = Math.floor(step / 8) % 4;
      const s = step % 8;
      // zabumba: 1 e "e do 2"; bacalhau leve no contratempo
      if (s === 0 || s === 3) hit(next, 110, 50, 0.25, 0.5);
      if (s === 6) hit(next, 95, 45, 0.18, 0.3);
      tri(next, s % 2 === 1);
      if (s === 0 || s === 4) hit(next, bass[bar], bass[bar] * 0.99, eighth * 1.6, 0.22, 'triangle');
      if (s === 2 || s === 6) accordion(next, chords[bar], eighth * 1.4);
      next += eighth;
      step++;
    }
  }, 60);
}

// ------------------------------------------------------------ ambiente gravado
async function loadBuffer(url: string) {
  const r = await fetch(url);
  return ctx!.decodeAudioData(await r.arrayBuffer());
}

function loopAt(buf: AudioBuffer, gain: number, pos: [number, number, number] | null, ref = 3) {
  const src = ctx!.createBufferSource();
  src.buffer = buf;
  src.loop = true;
  const g = ctx!.createGain();
  g.gain.value = gain;
  const chain = src.connect(g);
  if (pos) chain.connect(panner(pos[0], pos[1], pos[2], ref)).connect(amb);
  else chain.connect(amb);
  src.start(0, Math.random() * buf.duration); // começa num ponto aleatório: dois loops nunca soam iguais
}

async function startAmbience() {
  const [conversa, loucas, mesas, turma] = await Promise.all(
    ['bar_conversa', 'bar_loucas', 'bar_mesas', 'bar_turma'].map((n) => loadBuffer(`/audio/${n}.mp3`)),
  );
  loopAt(conversa, 0.35, null); // fundo do salão, sem direção
  loopAt(loucas, 0.9, [-6, 1.2, -4.6], 2.5); // balcão: copos e louça
  loopAt(mesas, 0.8, [-2.8, 1.1, 1.6], 3); // mesas do meio
  // de vez em quando uma turma animada numa mesa qualquer
  const burst = () => {
    const s = ctx!.createBufferSource();
    s.buffer = turma;
    const g = ctx!.createGain();
    g.gain.value = 0.7;
    const spots: [number, number, number][] = [[-6.4, 1.1, 3.6], [0.8, 1.1, 4.2], [-4.6, 1.1, 9.3], [5.2, 1.2, 1.8]];
    s.connect(g).connect(panner(...spots[Math.floor(Math.random() * spots.length)], 2.5)).connect(amb);
    s.start();
    setTimeout(burst, 40000 + Math.random() * 50000);
  };
  setTimeout(burst, 15000);
}
