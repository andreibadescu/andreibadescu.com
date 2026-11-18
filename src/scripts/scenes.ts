// Plays <Scene> figures: one clock, a frame loop that asks the engine for the exact state at time t, and
// controls to play, scrub anywhere, jump to any chapter (gliding there), use the keyboard or swipe.
import { chapterAt, type Scene, settleAt, stateAt } from '@/scenes/engine';
import { fmtTime, metricsOf, packetPoint, polyPoints, project, type Theme, wirePoints } from '@/scenes/render';
import { type TokenKind, tokenFrame, tokenMotion } from '@/scenes/token3d';

const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const glide = (p: number) => (p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2);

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
  const range = fig.querySelector<HTMLInputElement>('.scene-range')!;
  const time = fig.querySelector<HTMLElement>('.scene-time');
  const play = fig.querySelector<HTMLButtonElement>('[data-act="play"]');
  const segs = [...fig.querySelectorAll<HTMLElement>('.scene-seg')];
  const items = [...fig.querySelectorAll<HTMLLIElement>('.scene-chapters > li')];
  segs.forEach((s) => (s.style.flexGrow = s.dataset.weight ?? '1'));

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

  let t = Number(range.value);
  let playing = false;
  let raf = 0;
  let last = 0;
  let tween: { from: number; to: number; start: number; dur: number } | null = null;

  const render = () => {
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
    const ci = chapterAt(scene, t);
    range.value = String(t);
    if (time) time.textContent = `${fmtTime(t)} / ${fmtTime(scene.duration)}`;
    segs.forEach((seg, i) => {
      const a = scene.chapters[i]!.at;
      const b = scene.chapters[i + 1]?.at ?? scene.duration;
      seg.style.setProperty('--fill', Math.min(1, Math.max(0, (t - a) / (b - a))).toFixed(4));
    });
    items.forEach((li, i) => li.classList.toggle('is-current', i === ci));
  };

  const frame = (now: number) => {
    const dt = last ? Math.min(0.1, (now - last) / 1000) : 0;
    last = now;
    if (tween) {
      const p = Math.min(1, (now - tween.start) / tween.dur);
      t = tween.from + (tween.to - tween.from) * glide(p);
      if (p >= 1) tween = null;
    } else if (playing) {
      t = Math.min(scene.duration, t + dt);
      if (t >= scene.duration) setPlaying(false);
    }
    render();
    if (playing || tween) raf = requestAnimationFrame(frame);
    else (raf = 0), (last = 0);
  };
  const kick = () => {
    if (!raf) (last = 0), (raf = requestAnimationFrame(frame));
  };
  function setPlaying(on: boolean) {
    if (on && t >= scene.duration - 0.05) t = 0;
    playing = on;
    play?.setAttribute('aria-pressed', String(on));
    play?.setAttribute('aria-label', on ? 'Pause' : 'Play');
    fig.classList.toggle('is-playing', on);
    if (on) kick();
  }
  const seek = (to: number, smooth: boolean) => {
    to = Math.min(scene.duration, Math.max(0, to));
    if (smooth && !reduce) {
      tween = { from: t, to, start: performance.now(), dur: Math.min(1100, 300 + Math.abs(to - t) * 45) };
      kick();
    } else {
      tween = null;
      t = to;
      render();
    }
  };
  const goto = (i: number) => {
    const k = Math.min(scene.chapters.length - 1, Math.max(0, i));
    // Playing: watch the chapter unfold from its start. Paused: land on its finished picture.
    seek(playing ? scene.chapters[k]!.at + 0.001 : settleAt(scene, k), true);
  };

  play?.addEventListener('click', () => setPlaying(!playing));
  range.addEventListener('input', () => {
    setPlaying(false);
    seek(Number(range.value), false);
  });
  fig.querySelectorAll<HTMLButtonElement>('[data-goto]').forEach((b) => b.addEventListener('click', () => goto(Number(b.dataset.goto))));
  fig.addEventListener('keydown', (e) => {
    if (e.target === range && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) return;
    const ci = chapterAt(scene, t);
    const keys: Record<string, () => void> = {
      ArrowRight: () => goto(ci + 1),
      ArrowLeft: () => goto(t - scene.chapters[ci]!.at > 0.8 ? ci : ci - 1),
      ' ': () => setPlaying(!playing),
      k: () => setPlaying(!playing),
      Home: () => seek(0, true),
      End: () => seek(scene.duration, true),
    };
    if (keys[e.key] && !(e.target instanceof HTMLButtonElement && e.key === ' ')) {
      e.preventDefault();
      keys[e.key]!();
    }
  });
  // Swipe left/right on the picture to change chapter.
  const stage = fig.querySelector<HTMLElement>('.scene-stage')!;
  let sx = 0;
  let sy = 0;
  stage.addEventListener('pointerdown', (e) => ((sx = e.clientX), (sy = e.clientY)), { passive: true });
  stage.addEventListener('pointerup', (e) => {
    const dx = e.clientX - sx;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(e.clientY - sy) * 1.5 && stage.scrollWidth <= stage.clientWidth + 2) goto(chapterAt(scene, t) + (dx < 0 ? 1 : -1));
  });

  // Start from the beginning the first time it's on screen; pause when it leaves, resume when it's back.
  let started = false;
  let resume = false;
  new IntersectionObserver(
    ([e]) => {
      if (e?.isIntersecting) {
        if (!started) {
          started = true;
          if (!reduce) {
            t = 0;
            render();
            setPlaying(true);
          }
        } else if (resume) setPlaying(true);
        resume = false;
      } else if (playing) {
        resume = true;
        setPlaying(false);
      }
    },
    { threshold: 0.45 },
  ).observe(fig);
  fig.classList.add('is-ready');
  render();
});
