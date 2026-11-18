// Finds overlapping labels in explainers: for every step, any two visible <text> elements (or a text and an
// icon) whose boxes intersect. Usage: node media/explainers/overlaps.mjs [slug ...]   (site served on :8792)
import { readdir, readFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const dir = 'src/content/devlog';
const all = [];
for (const f of await readdir(dir)) if (f.endsWith('.md') && (await readFile(`${dir}/${f}`, 'utf8')).includes('<!-- explainer:')) all.push(f.replace(/\.md$/, ''));
const slugs = process.argv.slice(2).length ? process.argv.slice(2) : all;
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 1280, height: 1000 }, reducedMotion: 'reduce' });
let total = 0;
for (const slug of slugs) {
  await page.goto(`http://localhost:8792/devlog/${slug}`, { waitUntil: 'networkidle' });
  const ex = page.locator('[data-explainer]').first();
  const n = await ex.locator('.ex-steps li').count();
  for (let s = 0; s < n; s++) {
    await ex.locator('.ex-steps li').nth(s).evaluate((el) => el.click());
    await page.waitForTimeout(150);
    const hits = await ex.evaluate((fig) => {
      const visible = (el) => { for (let e = el; e && e !== fig; e = e.parentElement) if (getComputedStyle(e).opacity === '0' || getComputedStyle(e).display === 'none') return false; return true; };
      const svg = fig.querySelector('.ex-stage svg');
      const box = (el) => { const b = el.getBBox(); return { l: b.x, t: b.y, r: b.x + b.width, b: b.y + b.height }; };
      const texts = [...svg.querySelectorAll('text')].filter(visible).map((el) => ({ el, r: box(el), t: el.textContent.trim() }));
      const images = [...svg.querySelectorAll('image')].filter(visible).map((el) => ({ el, r: box(el), t: `[${el.getAttribute('href').split('/').pop()}]` }));
      const rects = [...svg.querySelectorAll('rect')].filter(visible).filter((el) => !el.closest('defs')).map((el) => ({ r: box(el), t: 'rect' }));
      const lines = [...svg.querySelectorAll('line, path')].filter(visible).filter((el) => !el.closest('defs')).map((el) => el);
      const inter = (a, b, pad = 1) => Math.min(a.r, b.r) - Math.max(a.l, b.l) > pad && Math.min(a.b, b.b) - Math.max(a.t, b.t) > pad;
      const inside = (a, b) => a.l >= b.l - 1 && a.r <= b.r + 1 && a.t >= b.t - 1 && a.b <= b.b + 1;
      const segHits = (r, x1, y1, x2, y2) => { for (let k = 0; k <= 40; k++) { const x = x1 + ((x2 - x1) * k) / 40, y = y1 + ((y2 - y1) * k) / 40; if (x > r.l + 1 && x < r.r - 1 && y > r.t + 1 && y < r.b - 1) return true; } return false; };
      const out = [];
      for (let i = 0; i < texts.length; i++) {
        const a = texts[i];
        for (let j = i + 1; j < texts.length; j++) if (inter(a.r, texts[j].r, 2)) out.push(`text "${a.t.slice(0, 30)}" × text "${texts[j].t.slice(0, 30)}"`);
        for (const im of images) if (inter(a.r, im.r, 2)) out.push(`text "${a.t.slice(0, 30)}" × icon ${im.t}`);
        for (const rc of rects) if (inter(a.r, rc.r, 2) && !inside(a.r, rc.r) && !inside(rc.r, a.r)) out.push(`text "${a.t.slice(0, 30)}" × box edge`);
        for (const ln of lines) {
          if (ln.tagName === 'line') { if (segHits(a.r, +ln.getAttribute('x1'), +ln.getAttribute('y1'), +ln.getAttribute('x2'), +ln.getAttribute('y2'))) out.push(`text "${a.t.slice(0, 30)}" × line`); }
          else { const len = ln.getTotalLength(); for (let k = 0; k <= 60; k++) { const pt = ln.getPointAtLength((len * k) / 60); if (pt.x > a.r.l + 1 && pt.x < a.r.r - 1 && pt.y > a.r.t + 1 && pt.y < a.r.b - 1) { out.push(`text "${a.t.slice(0, 30)}" × path`); break; } } }
        }
      }
      return out;
    });
    for (const h of hits) { console.log(`${slug} step ${s + 1}: ${h}`); total++; }
  }
}
console.log('overlaps:', total);
await browser.close();
