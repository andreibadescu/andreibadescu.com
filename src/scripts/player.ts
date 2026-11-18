// Shared playback for timeline figures (scenes and terminal steppers): one clock, play/pause, a scrubber to any
// moment, a button per chapter (gliding there), keyboard and swipe, autoplay when on screen, reduced motion.
import type { Ask } from '@/scenes/engine';
import { fmtTime } from '@/scenes/render';

export type Timeline = {
  duration: number;
  chapters: { at: number }[];
  /** Where a jump to chapter i lands when paused: the moment its picture is complete. */
  settle: (i: number) => number;
  render: (t: number) => void;
  /** The element that takes swipes (left/right = next/previous chapter). */
  swipe?: HTMLElement | null;
  /** Predict, then reveal: a question per chapter (or none); playback pauses at that chapter and asks it first. */
  asks?: (Ask | undefined)[];
};

const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const glide = (p: number) => (p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2);

export function attachPlayer(fig: HTMLElement, tl: Timeline, initial: number) {
  const range = fig.querySelector<HTMLInputElement>('.scene-range')!;
  const time = fig.querySelector<HTMLElement>('.scene-time');
  const play = fig.querySelector<HTMLButtonElement>('[data-act="play"]');
  const segs = [...fig.querySelectorAll<HTMLElement>('.scene-seg')];
  const items = [...fig.querySelectorAll<HTMLLIElement>('.scene-chapters > li')];
  segs.forEach((s) => (s.style.flexGrow = s.dataset.weight ?? '1'));
  const chapterAt = (t: number) => {
    let i = 0;
    tl.chapters.forEach((c, k) => t >= c.at - 1e-6 && (i = k));
    return i;
  };

  let t = initial;
  let playing = false;
  let raf = 0;
  let last = 0;
  let tween: { from: number; to: number; start: number; dur: number } | null = null;

  const render = () => {
    tl.render(t);
    const ci = chapterAt(t);
    range.value = String(t);
    if (time) time.textContent = `${fmtTime(t)} / ${fmtTime(tl.duration)}`;
    segs.forEach((seg, i) => {
      const a = tl.chapters[i]!.at;
      const b = tl.chapters[i + 1]?.at ?? tl.duration;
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
      const next = Math.min(tl.duration, t + dt);
      // predict, then reveal: stop at the start of a chapter that asks a question
      const i = tl.chapters.findIndex((c, k) => k > 0 && tl.asks?.[k] && !answered.has(k) && t < c.at && next >= c.at);
      if (i > 0) {
        t = tl.chapters[i]!.at;
        setPlaying(false);
        ask(i);
      } else {
        t = next;
        if (t >= tl.duration) setPlaying(false);
      }
    }
    render();
    if (playing || tween) raf = requestAnimationFrame(frame);
    else (raf = 0), (last = 0);
  };
  const kick = () => {
    if (!raf) (last = 0), (raf = requestAnimationFrame(frame));
  };
  function setPlaying(on: boolean) {
    if (on && t >= tl.duration - 0.05) t = 0;
    playing = on;
    play?.setAttribute('aria-pressed', String(on));
    play?.setAttribute('aria-label', on ? 'Pause' : 'Play');
    fig.classList.toggle('is-playing', on);
    if (on) kick();
  }
  const seek = (to: number, smooth: boolean) => {
    dismiss();
    to = Math.min(tl.duration, Math.max(0, to));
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
    const k = Math.min(tl.chapters.length - 1, Math.max(0, i));
    // Playing: watch the chapter unfold from its start. Paused: land on its finished picture.
    seek(playing ? tl.chapters[k]!.at + 0.001 : tl.settle(k), true);
  };

  // the question card, built on first use
  const answered = new Set<number>();
  let card: HTMLDivElement | null = null;
  const ask = (i: number) => {
    const a = tl.asks![i]!;
    card?.remove();
    card = document.createElement('div');
    card.className = 'ask';
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-label', 'What happens next?');
    const kicker = document.createElement('p');
    kicker.className = 'ask-kicker';
    kicker.textContent = 'What happens next?';
    const q = document.createElement('p');
    q.className = 'ask-q';
    q.textContent = a.q;
    const opts = document.createElement('div');
    opts.className = 'ask-opts';
    const why = document.createElement('p');
    why.className = 'ask-why';
    const go = document.createElement('button');
    go.type = 'button';
    go.className = 'ask-go';
    go.textContent = 'Play on ▶';
    go.hidden = true;
    a.options.forEach((o, k) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ask-opt';
      b.textContent = o;
      b.addEventListener('click', () => {
        opts.querySelectorAll('button').forEach((x, j) => {
          x.disabled = true;
          x.classList.toggle('is-right', j === a.answer);
        });
        if (k !== a.answer) b.classList.add('is-wrong');
        why.textContent = `${k === a.answer ? 'Right. ' : 'Not quite. '}${a.why}`;
        go.hidden = false;
        go.focus();
      });
      opts.append(b);
    });
    go.addEventListener('click', () => {
      answered.add(i);
      card?.remove();
      card = null;
      setPlaying(true);
    });
    card.append(kicker, q, opts, why, go);
    fig.append(card);
    (opts.querySelector('button') as HTMLButtonElement | null)?.focus({ preventScroll: true });
  };
  const dismiss = () => {
    card?.remove();
    card = null;
  };

  play?.addEventListener('click', () => setPlaying(!playing));
  range.addEventListener('input', () => {
    setPlaying(false);
    seek(Number(range.value), false);
  });
  fig.querySelectorAll<HTMLButtonElement>('[data-goto]').forEach((b) => b.addEventListener('click', () => goto(Number(b.dataset.goto))));
  fig.addEventListener('keydown', (e) => {
    if (e.target === range && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) return;
    const ci = chapterAt(t);
    const keys: Record<string, () => void> = {
      ArrowRight: () => goto(ci + 1),
      // playing: restart the current chapter if well into it, like a media player; paused: previous chapter
      ArrowLeft: () => goto(playing && t - tl.chapters[ci]!.at > 0.8 ? ci : ci - 1),
      ' ': () => setPlaying(!playing),
      k: () => setPlaying(!playing),
      Home: () => seek(0, true),
      End: () => seek(tl.duration, true),
    };
    if (keys[e.key] && !(e.target instanceof HTMLButtonElement && e.key === ' ')) {
      e.preventDefault();
      keys[e.key]!();
    }
  });
  if (tl.swipe) {
    let sx = 0;
    let sy = 0;
    const el = tl.swipe;
    el.addEventListener('pointerdown', (e) => ((sx = e.clientX), (sy = e.clientY)), { passive: true });
    el.addEventListener('pointerup', (e) => {
      const dx = e.clientX - sx;
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(e.clientY - sy) * 1.5 && el.scrollWidth <= el.clientWidth + 2) goto(chapterAt(t) + (dx < 0 ? 1 : -1));
    });
  }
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
    { threshold: 0.3 },
  ).observe(fig);
  fig.classList.add('is-ready');
  render();
}
