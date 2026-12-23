// Overlay de desempenho: abra o jogo com ?debug na URL.
import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';

export const DEBUG = new URLSearchParams(location.search).has('debug');

export function Perf() {
  const { gl, scene } = useThree();
  const el = useRef<HTMLDivElement | null>(null);
  const acc = useRef({ frames: 0, t: performance.now(), worst: 0, last: performance.now() });
  useEffect(() => {
    const d = document.createElement('div');
    d.style.cssText = 'position:fixed;left:50%;bottom:4px;transform:translateX(-50%);z-index:99;font:700 12px monospace;background:#000c;color:#7f7;padding:3px 8px;border-radius:4px;pointer-events:none';
    document.body.appendChild(d);
    el.current = d;
    (window as unknown as { __perf: unknown }).__perf = { gl, scene };
    return () => d.remove();
  }, [gl, scene]);
  useFrame(() => {
    const a = acc.current, now = performance.now();
    a.worst = Math.max(a.worst, now - a.last);
    a.last = now;
    a.frames++;
    if (now - a.t > 1000) {
      const fps = (a.frames * 1000) / (now - a.t);
      const i = gl.info;
      const txt = `${fps.toFixed(0)} fps · pior ${a.worst.toFixed(0)}ms · ${i.render.calls} draws · ${(i.render.triangles / 1000).toFixed(0)}k tris · ${i.programs?.length ?? 0} shaders`;
      if (el.current) el.current.textContent = txt;
      (window as unknown as { __perfLast: string }).__perfLast = txt;
      Object.assign(a, { frames: 0, t: now, worst: 0 });
    }
  });
  return null;
}
