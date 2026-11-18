// Plays terminal steppers: the terminal renderer draws any moment, the shared player gives the controls.
import { attachPlayer } from './player';
import { type TermData, terminalRenderer } from './terminal-render';

document.querySelectorAll<HTMLElement>('[data-term]').forEach((fig) => {
  if (fig.dataset.ready) return;
  fig.dataset.ready = '1';
  const d = JSON.parse(fig.dataset.json ?? '{}') as TermData;
  const render = terminalRenderer(fig, d);
  const settle = (i: number) => (d.steps[i]!.lines.at(-1) ?? d.steps[i]!.typeEnd) + 0.25;
  attachPlayer(fig, { duration: d.duration, chapters: d.chapters, settle, render, swipe: fig.querySelector<HTMLElement>('[data-term-body]') }, d.duration);
});
