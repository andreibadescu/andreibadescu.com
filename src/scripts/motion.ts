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

// Spotlight: cards light up under the cursor.
document.querySelectorAll<HTMLElement>('[data-spotlight]').forEach((el) => {
  el.addEventListener('pointermove', (ev) => {
    const r = el.getBoundingClientRect();
    el.style.setProperty('--x', `${ev.clientX - r.left}px`);
    el.style.setProperty('--y', `${ev.clientY - r.top}px`);
  });
});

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
