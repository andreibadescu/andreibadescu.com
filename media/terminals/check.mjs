// Checks a recorded terminal on a post: plays when in view, no console/CSP errors, and saves a screenshot.
// Usage: node media/terminals/check.mjs <post-slug> <screenshot.png>   (site served on :8792)
import { chromium } from '@playwright/test';
const [, , slug, out] = process.argv;
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const errors = [];
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
await page.goto(`http://localhost:8792/devlog/${slug}`, { waitUntil: 'networkidle' });
const fig = page.locator('figure.video').first();
await fig.scrollIntoViewIfNeeded();
await page.waitForTimeout(3500);
const state = await fig.locator('video').evaluate((v) => ({ paused: v.paused, t: Math.round(v.currentTime * 10) / 10, w: v.videoWidth }));
await fig.screenshot({ path: out });
console.log(slug, JSON.stringify(state), 'errors:', JSON.stringify(errors));
await browser.close();
