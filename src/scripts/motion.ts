/**
 * The page's only script. Everything it touches is already in the HTML; it only adds classes, numbers and
 * CSS variables (via CSSOM, which the CSP allows), so the page reads fine without it.
 */
const w = window as Window & { __motion?: boolean };
w.__motion = true;
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

// Work for things below the fold runs when the browser is idle, so it never adds to load-time blocking.
const idle = (fn: () => void) => ('requestIdleCallback' in window ? requestIdleCallback(fn, { timeout: 1500 }) : setTimeout(fn, 200));

// Reveal: [data-reveal] and [data-inview] get .is-in once they scroll into view.
const reveal = new IntersectionObserver(
  (entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      e.target.classList.add('is-in');
      reveal.unobserve(e.target);
    }
  },
  { rootMargin: '0px 0px -8% 0px', threshold: 0.12 },
);
document.querySelectorAll('[data-reveal], [data-inview]').forEach((el) => reveal.observe(el));

// Count-up: the HTML holds the final number; it counts up from zero the first time it is seen.
const fmt = new Intl.NumberFormat('en-US');
const countUp = (el: HTMLElement) => {
  const target = Number(el.dataset.count);
  const suffix = el.dataset.suffix ?? '';
  const start = performance.now();
  const duration = 1800;
  const tick = (now: number) => {
    const t = Math.min(1, (now - start) / duration);
    const eased = t === 1 ? 1 : 1 - 2 ** (-10 * t);
    el.textContent = `${fmt.format(Math.round(target * eased))}${suffix}`;
    if (t < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
};
if (!reduceMotion) {
  const counters = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        countUp(e.target as HTMLElement);
        counters.unobserve(e.target);
      }
    },
    { threshold: 0.6 },
  );
  document.querySelectorAll<HTMLElement>('[data-count]').forEach((el) => counters.observe(el));
}

// Navigation: glass once the page scrolls, and the link of the section in view is marked current.
const nav = document.querySelector('[data-nav]');
const onScroll = () => nav?.classList.toggle('is-scrolled', window.scrollY > 24);
addEventListener('scroll', onScroll, { passive: true });
onScroll();

const links = [...document.querySelectorAll<HTMLAnchorElement>('[data-nav-link]')];
const sections = new IntersectionObserver(
  (entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      for (const a of links) a.setAttribute('aria-current', String(a.hash === `#${e.target.id}`));
    }
  },
  { rootMargin: '-45% 0px -50% 0px' },
);
new Set(links.map((a) => a.hash.slice(1))).forEach((id) => {
  const s = document.getElementById(id);
  if (s) sections.observe(s);
});

// The mobile menu is a native popover; close it when a link inside is followed.
document.querySelectorAll<HTMLElement>('[popover]').forEach((menu) => {
  menu.querySelectorAll('a').forEach((a) => a.addEventListener('click', () => menu.hidePopover()));
});

// Copy the email address, falling back to the mail client.
document.querySelectorAll<HTMLButtonElement>('[data-copy]').forEach((btn) => {
  btn.addEventListener('click', async () => {
    const text = btn.dataset.copy ?? '';
    try {
      await navigator.clipboard.writeText(text);
      btn.dataset.state = 'copied';
      setTimeout(() => delete btn.dataset.state, 2200);
    } catch {
      location.href = `mailto:${text}`;
    }
  });
});

// Explainers: step-by-step teaching animations in devlog posts. The markup already holds every step's
// caption and every element of the scene; this only decides which step is showing. Elements carry
// data-from / data-to (1-based step numbers). Packets inside use SVG <animateMotion>, paused off-screen.
idle(() => {
document.querySelectorAll<HTMLElement>('[data-explainer]').forEach((fig) => {
  const steps = [...fig.querySelectorAll<HTMLLIElement>('.ex-steps > li')];
  const parts = [...fig.querySelectorAll<SVGElement | HTMLElement>('[data-from], [data-to]')];
  const dots = [...fig.querySelectorAll<HTMLElement>('.ex-progress > span')];
  const svg = fig.querySelector('svg');
  const play = fig.querySelector<HTMLButtonElement>('[data-ex="play"]');
  let step = 0;
  let timer = 0;
  let playing = false;
  let visible = false;

  const show = (i: number) => {
    step = (i + steps.length) % steps.length;
    const n = step + 1;
    fig.dataset.step = String(n);
    for (const el of parts) {
      const from = Number(el.dataset.from ?? 1);
      const to = Number(el.dataset.to ?? steps.length);
      el.classList.toggle('is-on', n >= from && n <= to);
    }
    steps.forEach((li, k) => li.classList.toggle('is-current', k === step));
    dots.forEach((d, k) => {
      d.classList.toggle('is-done', k < step);
      d.classList.toggle('is-active', k === step);
    });
    fig.style.setProperty('--ex-dur', `${Number(steps[step]?.dataset.duration ?? 4500)}ms`);
    // restart the fill animation of the active segment
    const active = dots[step];
    if (active) {
      active.classList.remove('is-active');
      void active.offsetWidth;
      active.classList.add('is-active');
    }
  };
  const schedule = () => {
    clearTimeout(timer);
    if (!playing || !visible) return;
    timer = window.setTimeout(() => {
      show(step + 1);
      schedule();
    }, Number(steps[step]?.dataset.duration ?? 4500));
  };
  const setPlaying = (on: boolean) => {
    playing = on;
    play?.setAttribute('aria-pressed', String(on));
    play?.setAttribute('aria-label', on ? 'Pause' : 'Play');
    fig.classList.toggle('is-playing', on);
    schedule();
  };
  fig.querySelector('[data-ex="next"]')?.addEventListener('click', () => (setPlaying(false), show(step + 1)));
  fig.querySelector('[data-ex="prev"]')?.addEventListener('click', () => (setPlaying(false), show(step - 1)));
  play?.addEventListener('click', () => setPlaying(!playing));
  steps.forEach((li, k) => li.addEventListener('click', () => (setPlaying(false), show(k))));

  show(0);
  fig.classList.add('is-ready');
  if (reduceMotion) svg?.pauseAnimations();
  new IntersectionObserver(
    ([e]) => {
      visible = Boolean(e?.isIntersecting);
      if (reduceMotion) return;
      if (visible) svg?.unpauseAnimations();
      else svg?.pauseAnimations();
      if (visible && !fig.dataset.started) {
        fig.dataset.started = '1';
        setPlaying(true);
      } else schedule();
    },
    { threshold: 0.45 },
  ).observe(fig);
});
});

// Recorded terminal sessions and other videos play only while on screen, and never on their own
// under reduced motion (the controls stay available).
// Posters load only when a video gets near the screen, so they never compete with the page's first paint.
{
  const posters = new IntersectionObserver(
    (entries) =>
      entries.forEach((e) => {
        if (!e.isIntersecting) return;
        const v = e.target as HTMLVideoElement;
        v.poster = v.dataset.poster ?? '';
        posters.unobserve(v);
      }),
    { rootMargin: '800px 0px' },
  );
  document.querySelectorAll<HTMLVideoElement>('video[data-poster]').forEach((v) => posters.observe(v));
}

document.querySelectorAll<HTMLVideoElement>('video[data-autoplay]').forEach((video) => {
  if (reduceMotion) return;
  new IntersectionObserver(
    ([e]) => {
      if (e?.isIntersecting) void video.play().catch(() => undefined);
      else video.pause();
    },
    { threshold: 0.5 },
  ).observe(video);
});


// Quizzes: check each answer as it's picked, explain it, and score the set.
idle(() => {
document.querySelectorAll<HTMLElement>('[data-quiz]').forEach((quiz) => {
  const items = [...quiz.querySelectorAll<HTMLLIElement>('.quiz-q')];
  const score = quiz.querySelector<HTMLElement>('.quiz-score');
  quiz.classList.add('is-ready');
  const update = () => {
    const done = items.filter((li) => li.dataset.state);
    if (done.length < items.length) return;
    const right = done.filter((li) => li.dataset.state === 'right').length;
    const verdict = right === items.length ? 'Perfect.' : right >= items.length / 2 ? 'Nice.' : 'Worth another read.';
    if (score) score.textContent = `You got ${right} of ${items.length}. ${verdict}`;
    quiz.dataset.done = right === items.length ? 'perfect' : 'yes';
  };
  for (const li of items) {
    li.addEventListener('change', (e) => {
      const input = e.target as HTMLInputElement;
      if (li.dataset.state) return;
      const answer = Number(li.dataset.answer);
      const ok = Number(input.value) === answer;
      li.dataset.state = ok ? 'right' : 'wrong';
      input.closest('label')?.classList.add('is-chosen');
      li.querySelector(`.quiz-opt[data-index="${answer}"]`)?.classList.add('is-correct');
      li.querySelectorAll('input').forEach((i) => (i.disabled = true));
      const why = li.querySelector('details');
      if (why) why.open = true;
      update();
    });
  }
  quiz.querySelector('[data-quiz-reset]')?.addEventListener('click', () => {
    for (const li of items) {
      delete li.dataset.state;
      li.querySelectorAll('input').forEach((i) => ((i.disabled = false), (i.checked = false)));
      li.querySelectorAll('.quiz-opt').forEach((l) => l.classList.remove('is-chosen', 'is-correct'));
      const why = li.querySelector('details');
      if (why) why.open = false;
    }
    delete quiz.dataset.done;
    if (score) score.textContent = '';
    items[0]?.querySelector('input')?.focus();
  });
});
});

// Reading progress: the line under the top edge and the reading meter in the article's left column.
// CSS scroll timelines drive the line where supported; this covers everything else and the meter.
{
  const bar = document.querySelector<HTMLElement>('.progress');
  const meter = document.querySelector<HTMLElement>('.read-meter');
  const left = document.querySelector<HTMLElement>('[data-read-left]');
  const article = document.querySelector<HTMLElement>('.prose');
  const native = CSS.supports('animation-timeline: scroll()');
  // "On this page": the current section is the last heading that has passed 30% of the viewport.
  const toc = [...document.querySelectorAll<HTMLAnchorElement>('.toc-link')];
  const heads = toc.map((a) => document.getElementById(decodeURIComponent(a.hash.slice(1))));
  let ticking = false;
  const paint = () => {
    ticking = false;
    const doc = document.documentElement;
    const page = Math.min(1, doc.scrollTop / Math.max(1, doc.scrollHeight - innerHeight));
    if (bar && !native) bar.style.transform = `scaleX(${page})`;
    if (toc.length) {
      let current = -1;
      heads.forEach((h, i) => h && h.getBoundingClientRect().top < innerHeight * 0.3 && (current = i));
      toc.forEach((a, i) => a.setAttribute('aria-current', String(i === current)));
    }
    if (article && (meter || left)) {
      const r = article.getBoundingClientRect();
      const read = Math.min(1, Math.max(0, (innerHeight * 0.4 - r.top) / r.height));
      if (meter) meter.style.transform = `scaleX(${read})`;
      if (left) left.textContent = String(Math.max(0, Math.ceil(Number(left.dataset.minutes) * (1 - read))));
    }
  };
  if (bar || meter || toc.length) {
    addEventListener('scroll', () => ticking || ((ticking = true), requestAnimationFrame(paint)), { passive: true });
    paint();
  }
}

// Deferred images: start loading once the page has loaded, and only when near the screen, then fade in.
{
  const load = (img: HTMLImageElement) => {
    img.addEventListener('load', () => img.classList.add('is-loaded'), { once: true });
    if (img.dataset.deferSrcset) img.srcset = img.dataset.deferSrcset;
    img.src = img.dataset.deferSrc ?? '';
    img.removeAttribute('data-defer-src');
  };
  const start = () => {
    const near = new IntersectionObserver(
      (entries) => entries.forEach((e) => e.isIntersecting && (near.unobserve(e.target), load(e.target as HTMLImageElement))),
      { rootMargin: '300px 0px' },
    );
    document.querySelectorAll<HTMLImageElement>('img[data-defer-src]').forEach((img) => near.observe(img));
  };
  if (document.readyState === 'complete') start();
  else addEventListener('load', start, { once: true });
}

// Explainer icons load when the explainer gets near the screen, not with the page.
{
  const icons = new IntersectionObserver(
    (entries) =>
      entries.forEach((e) => {
        if (!e.isIntersecting) return;
        e.target.querySelectorAll<SVGImageElement>('image[data-href]').forEach((img) => img.setAttribute('href', img.dataset.href ?? ''));
        icons.unobserve(e.target);
      }),
    { rootMargin: '600px 0px' },
  );
  document.querySelectorAll('[data-explainer]').forEach((fig) => icons.observe(fig));
}
