// Plays sessions: one clock drives both the terminal (commands typing, output appearing) and the scene it describes.
import type { Scene } from '@/scenes/engine';
import type { Theme } from '@/scenes/render';
import { attachPlayer } from './player';
import { sceneRenderer } from './scene-render';
import { type TermData, terminalRenderer } from './terminal-render';

document.querySelectorAll<HTMLElement>('[data-session]').forEach((fig) => {
  if (fig.dataset.ready) return;
  fig.dataset.ready = '1';
  const { scene, term } = JSON.parse(fig.dataset.json ?? '{}') as { scene: Scene; term: TermData };
  const draw = sceneRenderer(fig, scene, (fig.dataset.theme ?? 'flat') as Theme);
  const termEl = fig.querySelector<HTMLElement>('.session-term')!;
  termEl.classList.add('is-ready');
  const type = terminalRenderer(termEl, term);
  const settle = (i: number) => (term.steps[i]!.lines.at(-1) ?? term.steps[i]!.typeEnd) + 0.25;
  attachPlayer(
    fig,
    {
      duration: term.duration,
      chapters: term.chapters,
      settle,
      render: (t) => {
        draw(t);
        type(t);
      },
      swipe: fig.querySelector<HTMLElement>('.scene-stage'),
    },
    term.duration,
  );
});
