// Screenshots of an explainer's stage at given steps, for reviewing changes.
// Usage: node media/explainers/shots.mjs <post-slug> <output-prefix> <step> [step...]   (site served on :8792)
import { chromium } from '@playwright/test';

const [, , slug, out, ...steps] = process.argv;
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 1100, height: 900 } });
const errors = [];
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
await page.goto(`http://localhost:8792/devlog/${slug}`, { waitUntil: 'networkidle' });
const ex = page.locator('[data-explainer]').first();
await ex.scrollIntoViewIfNeeded();
await page.waitForTimeout(600);
await ex.locator('[data-ex=play]').click();
for (const [k, s] of steps.entries()) {
  await ex.locator('.ex-steps li').nth(Number(s) - 1).evaluate((el) => el.click());
  await page.waitForTimeout(2600);
  await ex.locator('.ex-stage').screenshot({ path: `${out}-${k}.png` });
}
if (errors.length) console.log(slug, 'console errors:', JSON.stringify(errors));
await browser.close();
