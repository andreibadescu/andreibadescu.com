// Screenshots of article banners, for review. Usage: node media/explainers/banners.mjs <out-prefix> <slug> [slug...]
import { chromium } from '@playwright/test';
const [, , out, ...slugs] = process.argv;
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
const errors = [];
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
for (const [i, slug] of slugs.entries()) {
  await page.goto(`http://localhost:8792/devlog/${slug}`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1200);
  await page.locator('.cover').screenshot({ path: `${out}-${i}.png` });
}
if (errors.length) console.log('console errors:', JSON.stringify(errors));
await browser.close();
