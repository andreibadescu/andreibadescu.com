// Plays terminal steppers: commands type out character by character, output lines appear in order, and the
// shared player gives play/pause, scrubbing, chapter jumps, keyboard and swipe.
import type { StepTiming } from '@/terminals/engine';
import { attachPlayer } from './player';

type Data = { duration: number; steps: StepTiming[]; chapters: { at: number }[] };

document.querySelectorAll<HTMLElement>('[data-term]').forEach((fig) => {
  if (fig.dataset.ready) return;
  fig.dataset.ready = '1';
  const d = JSON.parse(fig.dataset.json ?? '{}') as Data;
  const body = fig.querySelector<HTMLElement>('[data-term-body]')!;
  const cmds = [...fig.querySelectorAll<HTMLElement>('.tl-cmd')];
  const outs = [...fig.querySelectorAll<HTMLElement>('.tl-out')];
  // Each command's text nodes with their full text, so typing can show any number of characters (and still wrap).
  const typers = cmds.map((el) => {
    const nodes: [Text, string][] = [];
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) nodes.push([n as Text, (n as Text).data]);
    return { nodes, len: nodes.reduce((a, [, s]) => a + s.length, 0) };
  });
  const type = (i: number, n: number) => {
    let left = n;
    for (const [node, full] of typers[i]!.nodes) {
      const k = Math.max(0, Math.min(full.length, left));
      if (node.data.length !== k) node.data = full.slice(0, k);
      left -= full.length;
    }
  };
  let shown = -1;
  const render = (t: number) => {
    let visible = 0;
    cmds.forEach((el, i) => {
      const s = d.steps[i]!;
      const on = t >= s.start;
      const p = Math.min(1, Math.max(0, (t - s.start) / (s.typeEnd - s.start)));
      el.classList.toggle('is-on', on);
      el.classList.toggle('is-typing', on && p < 1);
      // the "$ " prompt appears at once, the command types out
      type(i, on ? Math.round(2 + p * (typers[i]!.len - 2)) : 0);
      if (on) visible++;
    });
    outs.forEach((el) => {
      const on = t >= d.steps[Number(el.dataset.step)]!.lines[Number(el.dataset.line)]!;
      el.classList.toggle('is-on', on);
      if (on) visible++;
    });
    fig.classList.toggle('is-done', t >= (d.steps.at(-1)?.end ?? 0) - 1.2);
    if (visible !== shown) {
      shown = visible;
      body.scrollTop = body.scrollHeight;
    }
  };
  const settle = (i: number) => (d.steps[i]!.lines.at(-1) ?? d.steps[i]!.typeEnd) + 0.25;
  attachPlayer(fig, { duration: d.duration, chapters: d.chapters, settle, render, swipe: body }, d.duration);
});
