// Records explainers playing through every step and saves them as MP4 (for LinkedIn posts or slides).
// Usage: node media/explainers/export.mjs [post-slug ...]   (site served on :8792) → media/explainers/out/<slug>.mp4
import { execFileSync } from 'node:child_process';
import { mkdir, readdir, readFile, rm } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const dir = 'src/content/devlog';
const all = [];
for (const f of await readdir(dir)) if (f.endsWith('.md') && (await readFile(`${dir}/${f}`, 'utf8')).includes('<!-- explainer:')) all.push(f.replace(/\.md$/, ''));
const slugs = process.argv.slice(2).length ? process.argv.slice(2) : all;
await mkdir('media/explainers/out', { recursive: true });
const tmp = '/tmp/explainer-video';
const browser = await chromium.launch({ channel: 'chrome' });
for (const slug of slugs) {
  await rm(tmp, { recursive: true, force: true });
  const size = { width: 1100, height: 1000 };
  const context = await browser.newContext({ viewport: size, recordVideo: { dir: tmp, size }, reducedMotion: 'no-preference' });
  const page = await context.newPage();
  const t0 = Date.now(); // the recording starts with the page
  await page.goto(`http://localhost:8792/devlog/${slug}`, { waitUntil: 'networkidle' });
  const ex = page.locator('[data-explainer]').first();
  await ex.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const box = await ex.boundingBox();
  const total = await ex.locator('.ex-steps li').evaluateAll((lis) => lis.reduce((t, li) => t + Number(li.dataset.duration ?? 4500), 0));
  const started = Date.now();
  await page.waitForTimeout(total + 800);
  const video = page.video();
  await context.close();
  const src = await video.path();
  const offset = (started - t0) / 1000;
  const [w, h, x, y] = [box.width, box.height, box.x, box.y].map((v) => Math.round(v / 2) * 2);
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-ss', String(offset + 0.5), '-i', src, '-vf', `crop=${w}:${h}:${x}:${y},scale=1080:-2`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', `media/explainers/out/${slug}.mp4`]);
  console.log('saved', `media/explainers/out/${slug}.mp4`);
}
await browser.close();
