// Plays <Scene> figures: the scene renderer draws any moment, the shared player gives the controls.
import { type Scene, settleAt } from '@/scenes/engine';
import type { Theme } from '@/scenes/render';
import { attachPlayer } from './player';
import { sceneRenderer } from './scene-render';

document.querySelectorAll<HTMLElement>('[data-scene]').forEach((fig) => {
  if (fig.dataset.ready) return;
  fig.dataset.ready = '1';
  const scene = JSON.parse(fig.dataset.json ?? '{}') as Scene;
  const draw = sceneRenderer(fig, scene, (fig.dataset.theme ?? 'flat') as Theme);
  const range = fig.querySelector<HTMLInputElement>('.scene-range');
  attachPlayer(
    fig,
    { duration: scene.duration, chapters: scene.chapters, asks: scene.chapters.map((c) => c.ask), settle: (i) => settleAt(scene, i), render: draw, swipe: fig.querySelector<HTMLElement>('.scene-stage') },
    Number(range?.value ?? 0),
  );
});
