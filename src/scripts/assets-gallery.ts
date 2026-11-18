// The asset gallery: every object moves the way it does in scenes; state colours and click-to-hop to try.
import type { Tone } from '@/scenes/engine';
import { ASSETS, drawAsset } from '@/scenes/assets/library';

const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const stages = [...document.querySelectorAll<HTMLButtonElement>('[data-asset]')];
if (stages.length) {
  let tone: Tone = 'default';
  const hops = new Map<string, number>();
  const draw = (t: number) => {
    for (const st of stages) {
      const kind = st.dataset.asset!;
      const def = ASSETS[kind]!;
      const since = hops.has(kind) ? t - hops.get(kind)! : 9;
      const hop = since < 0.8 ? 22 * Math.sin((Math.PI * since) / 0.8) : 0;
      const yaw = reduce ? 0.5 : def.motion === 'turn' ? 0.5 + t * 0.45 : def.motion === 'sway' ? 0.32 * Math.sin(t * 0.8) : 0;
      const fr = drawAsset(kind, { S: 84, yaw, tone, hop, t: reduce ? 0 : t });
      const els = st.querySelectorAll('.pc > *');
      fr.items.forEach((it, i) => {
        const e = els[i];
        if (!e) return;
        if (!it.visible) return void e.setAttribute('display', 'none');
        e.removeAttribute('display');
        if (it.points) e.setAttribute('points', it.points);
        if (it.d && !it.transform) e.setAttribute('d', it.d);
        if (it.transform) e.setAttribute('transform', it.transform);
        e.setAttribute('fill', it.fill);
        if (it.stroke) e.setAttribute('stroke', it.stroke);
      });
      const sh = st.querySelector('.asset-shadow');
      sh?.setAttribute('rx', fr.shadow.rx.toFixed(1));
      sh?.setAttribute('ry', fr.shadow.ry.toFixed(1));
    }
  };
  const start = performance.now();
  const loop = (now: number) => {
    draw((now - start) / 1000);
    if (!reduce) requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  document.querySelectorAll<HTMLButtonElement>('[data-tone]').forEach((b) =>
    b.addEventListener('click', () => {
      tone = b.dataset.tone as Tone;
      document.querySelectorAll('[data-tone]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      if (reduce) draw(0);
    }),
  );
  for (const st of stages) st.addEventListener('click', () => (hops.set(st.dataset.asset!, (performance.now() - start) / 1000), reduce && draw(0)));
}
