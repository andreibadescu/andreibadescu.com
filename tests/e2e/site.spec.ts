import { expect, test } from '@playwright/test';

test('the home page loads cleanly, with no JavaScript and no console errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));

  const res = await page.goto('/');
  expect(res?.status()).toBe(200);
  await expect(page.locator('h1')).toHaveText('Andrei Badescu');
  // Every image declares its size, so nothing shifts while it loads.
  expect(await page.locator('img:not([width]), img:not([height])').count()).toBe(0);
  // No scripts: the only <script> is the JSON-LD data block.
  expect(await page.locator('script:not([type="application/ld+json"])').count()).toBe(0);
  // Scroll through so every lazy image loads, then check nothing complained (CSP violations included).
  await page.evaluate(async () => {
    for (let y = 0; y < document.documentElement.scrollHeight; y += 600) {
      window.scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 20));
    }
  });
  await page.waitForLoadState('networkidle');
  expect(errors).toEqual([]);
});

test('security headers are served, with no unsafe-inline', async ({ request }) => {
  const headers = (await request.get('/')).headers();
  const csp = headers['content-security-policy'] ?? '';
  expect(csp).toContain("default-src 'none'");
  expect(csp).toContain("script-src 'self'");
  expect(csp).toMatch(/style-src 'self' 'sha256-/);
  expect(csp).not.toContain('unsafe-inline');
  expect(csp).not.toContain('__INLINE_');
  expect(headers['x-frame-options']).toBe('DENY');
  expect(headers['x-content-type-options']).toBe('nosniff');
  expect(headers['strict-transport-security']).toContain('max-age=');
  expect(headers['cross-origin-opener-policy']).toBe('same-origin');
});

test('every in-page link points at a section that exists', async ({ page }) => {
  await page.goto('/');
  const targets = await page.$$eval('a[href^="#"]', (as) => [...new Set(as.map((a) => a.getAttribute('href')!.slice(1)))]);
  expect(targets.length).toBeGreaterThan(5);
  for (const id of targets) await expect(page.locator(`[id="${id}"]`), `#${id}`).toHaveCount(1);
});

test('external links use https and the email link is a mailto', async ({ page }) => {
  await page.goto('/');
  const hrefs = await page.$$eval('a[href]', (as) => as.map((a) => a.getAttribute('href')!));
  for (const href of hrefs.filter((h) => !h.startsWith('#') && !h.startsWith('/') && !h.startsWith('mailto:'))) expect(href).toMatch(/^https:\/\//);
  expect(hrefs).toContain('mailto:andrei@andreibadescu.com');
});

test('structured data parses and describes the person', async ({ page }) => {
  await page.goto('/');
  const data = JSON.parse((await page.locator('script[type="application/ld+json"]').textContent()) ?? '{}');
  expect(data['@type']).toBe('ProfilePage');
  expect(data.mainEntity.name).toBe('Andrei Badescu');
  expect(data.mainEntity.hasCredential.length).toBe(17);
});

test('icons, preview image, robots and sitemap are served', async ({ request }) => {
  for (const [path, type] of [
    ['/og.png', 'image/png'],
    ['/favicon.svg', 'image/svg+xml'],
    ['/favicon.ico', 'image/'],
    ['/apple-touch-icon.png', 'image/png'],
    ['/robots.txt', 'text/plain'],
    ['/sitemap-index.xml', 'xml'],
  ]) {
    const res = await request.get(path);
    expect(res.status(), path).toBe(200);
    expect(res.headers()['content-type'], path).toContain(type);
  }
});

test('unknown paths get the 404 page with a 404 status', async ({ page }) => {
  const res = await page.goto('/no-such-page');
  expect(res?.status()).toBe(404);
  await expect(page.locator('h1')).toHaveText('This page does not exist.');
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 375, height: 812 }, isMobile: true });

  test('nothing is wider than the screen, even where a parent clips it', async ({ page }) => {
    await page.goto('/');
    const wide = await page.evaluate(() =>
      [...document.querySelectorAll('body *')]
        .filter((e) => !e.closest('pre, nav') && e.getBoundingClientRect().right > window.innerWidth + 1)
        .map((e) => `${e.tagName.toLowerCase()}.${String(e.getAttribute('class') ?? '').slice(0, 40)}`),
    );
    expect(wide).toEqual([]);
  });
});

test('printing hides the navigation and the decorative terminal', async ({ page }) => {
  await page.goto('/');
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('header')).toBeHidden();
  await expect(page.locator('#top pre')).toBeHidden();
  await expect(page.locator('#experience')).toBeVisible();
});
