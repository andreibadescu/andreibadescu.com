/**
 * The page's only script. Everything it touches is already in the HTML; it only adds classes, numbers and
 * CSS variables (via CSSOM, which the CSP allows), so the page reads fine without it.
 */
const w = window as Window & { __motion?: boolean };
w.__motion = true;
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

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
    dots.forEach((d, k) => d.classList.toggle('is-done', k <= step));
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

// Recorded terminal sessions and other videos play only while on screen, and never on their own
// under reduced motion (the controls stay available).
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

// Banner packets are SMIL animations: CSS can't stop them, so pause them under reduced motion.
if (reduceMotion) document.querySelectorAll<SVGSVGElement>('.cover > svg').forEach((svg) => svg.pauseAnimations());
