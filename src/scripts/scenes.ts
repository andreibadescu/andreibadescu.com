// Plays <Scene> figures: one clock, a frame loop that asks the engine for the exact state at time t, and
// controls to play, scrub anywhere, jump to any chapter (gliding there), use the keyboard or swipe.
import { chapterAt, type Scene, settleAt, stateAt } from '@/scenes/engine';
import { attachPlayer } from './player';
import { metricsOf, packetPoint, polyPoints, project, type Theme, wirePoints } from '@/scenes/render';
import { type ModelKind, modelFrame, modelMotion, type PieceKind, pieceFrame, pieceMotion, type TokenKind, tokenFrame, tokenMotion } from '@/scenes/token3d';


document.querySelectorAll<HTMLElement>('[data-scene]').forEach((fig) => {
  if (fig.dataset.ready) return;
  fig.dataset.ready = '1';
  const scene = JSON.parse(fig.dataset.json ?? '{}') as Scene;
  const theme = (fig.dataset.theme ?? 'flat') as Theme;
  const byId = Object.fromEntries(scene.nodes.map((n) => [n.id, n]));
  const nodes = [...fig.querySelectorAll<SVGGElement>('[data-node]')];
  const zoneLabels = [...fig.querySelectorAll<SVGTextElement>('[data-zone-label]')];
  const links = [...fig.querySelectorAll<SVGPolylineElement>('[data-link]')];
  const packets = new Map([...fig.querySelectorAll<SVGCircleElement>('[data-packet]')].map((c) => [c.dataset.packet!, c]));
  const text = new WeakMap<Element, string>();
  const setText = (el: Element | null, v: string) => {
    if (el && text.get(el) !== v) (el.textContent = v), text.set(el, v);
  };
  const setTone = (el: Element, tone: string) => {
    const cur = [...el.classList].find((c) => c.startsWith('tone-'));
    if (cur !== `tone-${tone}`) {
      if (cur) el.classList.remove(cur);
      el.classList.add(`tone-${tone}`);
    }
  };

  const render = (t: number) => {
    const s = stateAt(scene, t);
    for (const el of nodes) {
      const id = el.dataset.node!;
      const n = byId[id]!;
      const v = s.nodes[id]!;
      el.setAttribute('opacity', v.opacity.toFixed(3));
      setTone(el, v.tone);
      if (n.shape === 'zone') {
        const r = el.querySelector('rect');
        r?.setAttribute('x', String(v.x - n.w! / 2));
        r?.setAttribute('y', String(v.y - n.h! / 2));
      } else {
        const [x, y] = n.shape === 'chip' ? [v.x, v.y] : project(theme, scene, v.x, v.y);
        el.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${v.scale.toFixed(3)})`);
      }
      setText(el.querySelector('[data-label]'), v.label);
      setText(el.querySelector('[data-sub]'), v.sub);
      // 3D pieces: recompute every face, its lighting and the symbol on top for this moment
      const piece = el.dataset.piece as (PieceKind | ModelKind) | undefined;
      if (piece) {
        const size = (n.size ?? 56) * metricsOf(theme).scale;
        const model = piece === 'mpod' || piece === 'msvc';
        const mo = model ? modelMotion(scene, id, t, piece as ModelKind) : pieceMotion(scene, id, t);
        const fr = model ? modelFrame(piece as ModelKind, size, mo.theta, v.tone, mo.hop) : pieceFrame(piece, n.icon, size, mo.theta, v.tone, mo.hop);
        const els = el.querySelectorAll('.pc > *');
        fr.items.forEach((it, i) => {
          const e = els[i];
          if (!e) return;
          if (!it.visible) return void e.setAttribute('display', 'none');
          e.removeAttribute('display');
          if (it.points) e.setAttribute('points', it.points);
          if (it.d && !it.transform) e.setAttribute('d', it.d);
          if (it.transform) e.setAttribute('transform', it.transform);
          if (it.tag === 'polygon') e.setAttribute('fill', it.fill);
          else if (it.stroke) e.setAttribute('stroke', it.stroke);
        });
        const sh = el.querySelector('.tok-shadow');
        sh?.setAttribute('rx', fr.shadow.rx.toFixed(1));
        sh?.setAttribute('ry', fr.shadow.ry.toFixed(1));
        sh?.setAttribute('opacity', fr.shadow.opacity.toFixed(2));
      }
      // 3D symbols: recompute faces, lighting and the glyph decal for this moment
      const kind = el.dataset.token as TokenKind | undefined;
      if (kind) {
        const mo = tokenMotion(scene, id, t, kind);
        const fr = tokenFrame(kind, (n.size ?? 56) * metricsOf(theme).scale, mo.theta, v.tone, mo.hop);
        const polys = el.querySelectorAll('.tok3d > polygon');
        fr.faces.forEach((f, i) => {
          const p = polys[i];
          if (!p) return;
          if (f.visible) {
            p.removeAttribute('display');
            p.setAttribute('points', f.points);
            p.setAttribute('fill', f.fill);
          } else p.setAttribute('display', 'none');
        });
        const glyph = el.querySelector('.tok-glyph');
        if (glyph) {
          glyph.setAttribute('transform', fr.glyph.transform);
          if (fr.glyph.visible) glyph.removeAttribute('display');
          else glyph.setAttribute('display', 'none');
        }
        const sh = el.querySelector('.tok-shadow');
        sh?.setAttribute('rx', fr.shadow.rx.toFixed(1));
        sh?.setAttribute('ry', fr.shadow.ry.toFixed(1));
        sh?.setAttribute('opacity', fr.shadow.opacity.toFixed(2));
      }
    }
    for (const el of zoneLabels) {
      const v = s.nodes[el.dataset.zoneLabel!]!;
      el.setAttribute('opacity', v.opacity.toFixed(3));
      setTone(el, v.tone);
      setText(el, v.label);
    }
    const wires: Record<string, ReturnType<typeof wirePoints>> = {};
    for (const l of scene.links) wires[l.id] = wirePoints(theme, scene, s, l);
    for (const el of links) {
      const v = s.links[el.dataset.link!]!;
      el.setAttribute('points', polyPoints(wires[el.dataset.link!]!));
      el.setAttribute('opacity', v.opacity.toFixed(3));
      setTone(el, v.tone);
    }
    const seen = new Set<string>();
    for (const p of s.packets) {
      const key = `${p.flow}:${p.slot}`;
      const el = packets.get(key);
      if (!el) continue;
      seen.add(key);
      const [px, py] = packetPoint(wires[p.link]!, p.q);
      el.setAttribute('cx', px.toFixed(1));
      el.setAttribute('cy', py.toFixed(1));
      el.setAttribute('opacity', p.opacity.toFixed(3));
    }
    for (const [key, el] of packets) if (!seen.has(key)) el.setAttribute('opacity', '0');
  };

  // On narrow screens the picture keeps a readable size and scrolls sideways; the view pans to each chapter's
  // action (where its changes happen), so nobody has to swipe to find it.
  const stage = fig.querySelector<HTMLElement>('.scene-stage')!;
  const focusX = scene.chapters.map((c, i) => {
    const end = scene.chapters[i + 1]?.at ?? scene.duration;
    const st = stateAt(scene, settleAt(scene, i));
    const xs = scene.steps
      .filter((s) => s.node && s.at >= c.at && s.at < end)
      .map((s) => {
        const n = byId[s.node!]!;
        const v = st.nodes[n.id]!;
        return n.shape === 'chip' ? v.x : project(theme, scene, v.x, v.y)[0];
      });
    return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
  });
  let lastChapter = -1;
  const pan = (t: number) => {
    const ci = chapterAt(scene, t);
    if (ci === lastChapter) return;
    lastChapter = ci;
    const fx = focusX[ci];
    if (fx == null || stage.scrollWidth <= stage.clientWidth + 2) return;
    const px = (fx / scene.width) * stage.scrollWidth;
    stage.scrollTo({ left: Math.max(0, px - stage.clientWidth / 2), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  };
  const draw = (t: number) => {
    render(t);
    pan(t);
  };
  const range = fig.querySelector<HTMLInputElement>('.scene-range');
  attachPlayer(fig, { duration: scene.duration, chapters: scene.chapters, settle: (i) => settleAt(scene, i), render: draw, swipe: fig.querySelector<HTMLElement>('.scene-stage') }, Number(range?.value ?? 0));
});
