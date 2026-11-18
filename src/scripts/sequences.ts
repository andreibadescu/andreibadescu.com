// Plays sequence diagrams: each message draws from sender to receiver while in flight (a dot travels with it),
// lanes taking part light up, and the shared player gives scrubbing, chapters, keyboard and swipe.
import { along } from '@/scenes/engine';
import { attachPlayer } from './player';

type M = { at: number; dur: number; from: number; to: number; points: [number, number][] };
type Data = { duration: number; chapters: { at: number }[]; msgs: M[] };

/** The first fraction p of a polyline. */
const partial = (pts: [number, number][], p: number) => {
  const seg = pts.slice(1).map((q, i) => Math.hypot(q[0] - pts[i]![0], q[1] - pts[i]![1]));
  const total = seg.reduce((a, b) => a + b, 0);
  let left = p * total;
  const out: [number, number][] = [pts[0]!];
  for (let i = 0; i < seg.length; i++) {
    if (left >= seg[i]!) {
      out.push(pts[i + 1]!);
      left -= seg[i]!;
    } else {
      const k = seg[i]! ? left / seg[i]! : 0;
      out.push([pts[i]![0] + (pts[i + 1]![0] - pts[i]![0]) * k, pts[i]![1] + (pts[i + 1]![1] - pts[i]![1]) * k]);
      break;
    }
  }
  return out.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
};

document.querySelectorAll<HTMLElement>('[data-seq]').forEach((fig) => {
  if (fig.dataset.ready) return;
  fig.dataset.ready = '1';
  const d = JSON.parse(fig.dataset.json ?? '{}') as Data;
  const msgs = [...fig.querySelectorAll<SVGGElement>('[data-msg]')];
  const lanes = [...fig.querySelectorAll<SVGGElement>('[data-lane]')];
  const render = (t: number) => {
    const active = new Set<number>();
    msgs.forEach((g, k) => {
      const m = d.msgs[k]!;
      const p = Math.min(1, Math.max(0, (t - m.at) / m.dur));
      g.classList.toggle('is-on', t >= m.at);
      g.classList.toggle('is-flying', t >= m.at && p < 1);
      const line = g.querySelector('polyline')!;
      line.setAttribute('points', partial(m.points, Math.max(0.001, p)));
      const [x, y] = along(m.points, p);
      const dot = g.querySelector('circle')!;
      dot.setAttribute('cx', x.toFixed(1));
      dot.setAttribute('cy', y.toFixed(1));
      if (t >= m.at && p < 1) active.add(m.from).add(m.to);
    });
    lanes.forEach((g, i) => g.classList.toggle('is-active', active.has(i)));
  };
  const settle = (i: number) => {
    const end = d.chapters[i + 1]?.at ?? d.duration;
    const last = d.msgs.filter((m) => m.at < end).at(-1);
    return last ? Math.min(end - 0.05, last.at + last.dur + 0.1) : d.chapters[i]!.at;
  };
  attachPlayer(fig, { duration: d.duration, chapters: d.chapters, settle, render, swipe: fig.querySelector<HTMLElement>('.scene-stage') }, d.duration);
});
