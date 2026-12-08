import { expect, test } from '@playwright/test';

test('the home page loads cleanly, with one small same-origin script and no console errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));

  const res = await page.goto('/');
  expect(res?.status()).toBe(200);
  await expect(page).toHaveTitle('Andrei Badescu - DevOps');
  await expect(page.locator('h1')).toHaveCount(1);
  await expect(page.locator('h1')).toContainText('I’m Andrei');
  await expect(page.locator('h1')).toContainText('Golden Kubestronaut.');
  await expect(page.locator('#top')).toContainText('Senior DevOps Engineer');
  await expect(page.locator('#top a[href="#certifications"]')).toContainText('Golden Kubestronaut');
  // Every image declares its size, so nothing shifts while it loads.
  expect(await page.locator('img:not([width]), img:not([height])').count()).toBe(0);
  // Scripts: only same-origin files (plus the CSP-hashed head snippet and the JSON-LD data block).
  for (const src of await page.locator('script[src]').evaluateAll((els) => els.map((e) => e.getAttribute('src')))) expect(src).toMatch(/^\/_astro\//);
  // Scroll through so every lazy image loads and every reveal plays, then check nothing complained (CSP included).
  await page.evaluate(async () => {
    for (let y = 0; y < document.documentElement.scrollHeight; y += 600) {
      window.scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 20));
    }
  });
  await page.waitForLoadState('networkidle');
  const js = await page.evaluate(() =>
    performance
      .getEntriesByType('resource')
      .filter((e) => (e as PerformanceResourceTiming).initiatorType === 'script')
      .reduce((sum, e) => sum + (e as PerformanceResourceTiming).transferSize, 0),
  );
  expect(js).toBeLessThan(10_000);
  expect(errors).toEqual([]);
});

test('security headers are served, with no unsafe-inline', async ({ request }) => {
  const headers = (await request.get('/')).headers();
  const csp = headers['content-security-policy'] ?? '';
  expect(csp).toContain("default-src 'none'");
  expect(csp).toMatch(/script-src 'self' 'sha256-/);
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
  await expect(page.locator('h1')).toHaveText('This page wandered off.');
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
});

test('under reduced motion nothing animates and everything is visible', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
  for (const el of await page.locator('[data-reveal]').all()) await expect(el).toHaveCSS('opacity', '1');
});

test('without JavaScript every section is still visible', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto('/');
  for (const el of await page.locator('[data-reveal]').all()) await expect(el).toHaveCSS('opacity', '1');
  await context.close();
});

test.describe('with motion', () => {
  test.use({ reducedMotion: 'no-preference' });

  test('sections reveal as they scroll into view', async ({ page }) => {
    await page.goto('/');
    const card = page.locator('#expertise [data-reveal]').nth(3);
    await expect(card).not.toHaveClass(/is-in/);
    await card.scrollIntoViewIfNeeded();
    await expect(card).toHaveClass(/is-in/);
    await expect(card).toHaveCSS('opacity', '1', { timeout: 3000 });
  });

  test('the numbers count up to their real values', async ({ page }) => {
    await page.goto('/');
    const devices = page.locator('[data-count]').first();
    await devices.scrollIntoViewIfNeeded();
    await expect(devices).toHaveText('120,000+', { timeout: 5000 });
  });
});

test('the email address copies to the clipboard', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/');
  const button = page.locator('button[data-copy]');
  await button.click();
  await expect(button).toHaveAttribute('data-state', 'copied');
  await expect(button.getByText('Copied to clipboard')).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('andrei@andreibadescu.com');
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 375, height: 812 }, isMobile: true });

  test('nothing readable is wider than the screen', async ({ page }) => {
    await page.goto('/');
    const wide = await page.evaluate(() =>
      [...document.querySelectorAll('body *')]
        // Only what people read: elements holding text or images. Rotated layout wrappers have big boxes but no content.
        .filter((e) => e.tagName === 'IMG' || [...e.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim()))
        // Decorative art and the toolkit marquee run past the edges on purpose; their parents clip them.
        .filter((e) => !e.closest('pre, [aria-hidden="true"], .marquee, [popover]') && e.getBoundingClientRect().right > window.innerWidth + 1)
        .map((e) => `${e.tagName.toLowerCase()}.${String(e.getAttribute('class') ?? '').slice(0, 40)}`),
    );
    expect(wide).toEqual([]);
  });

  test('the menu opens, and following a link closes it', async ({ page }) => {
    await page.goto('/');
    const menu = page.locator('#menu');
    await expect(menu).toBeHidden();
    await page.locator('button[popovertarget="menu"]').first().click();
    await expect(menu).toBeVisible();
    await menu.getByRole('link', { name: 'Experience' }).click();
    await expect(menu).toBeHidden();
    await expect(page).toHaveURL(/#experience$/);
  });
});

test('printing hides the navigation and the buttons', async ({ page }) => {
  await page.goto('/');
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('header')).toBeHidden();
  await expect(page.locator('#top .btn').first()).toBeHidden();
  await expect(page.locator('#experience')).toBeVisible();
});

test.describe('devlog', () => {
  test('the home page links to the devlog and its latest posts', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('header nav a[href="/devlog"]')).toHaveCount(1);
    await expect(page.locator('#devlog a[href^="/devlog/"]').first()).toBeVisible();
  });

  test('the index lists every post, and every post renders cleanly under the CSP', async ({ page }) => {
    const errors: string[] = [];
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('/devlog');
    await expect(page.locator('h1')).toHaveCount(1);
    const links = [...new Set(await page.locator('main ol a[href^="/devlog/"]').evaluateAll((as) => as.map((a) => a.getAttribute('href')!)))];
    expect(links.length).toBeGreaterThanOrEqual(30);
    for (const href of links) {
      const res = await page.goto(href);
      expect(res?.status(), href).toBe(200);
      await expect(page.locator('h1'), href).toHaveCount(1);
      // SEO tags must be in the head: stray markup before <html> pushes them into the body.
      await expect(page.locator('head meta[name="description"]'), href).toHaveCount(1);
      await expect(page.locator('head link[rel="canonical"]'), href).toHaveAttribute('href', `https://andreibadescu.com${href}`);
      await expect(page.locator('.prose h2').first(), href).toBeVisible();
      expect(await page.locator('meta[property="og:image"]').getAttribute('content'), href).toContain(`${href}.png`);
    }
    expect(errors).toEqual([]);
  });

  test('code blocks are highlighted with classes, and the article links back home', async ({ page }) => {
    await page.goto('/devlog/how-containers-are-created');
    await expect(page.locator('.prose pre code .token').first()).toBeVisible();
    await expect(page.locator('header nav a[href="/#expertise"]')).toHaveCount(1);
    const data = JSON.parse((await page.locator('script[type="application/ld+json"]').textContent()) ?? '{}');
    const types = data['@graph'].map((n: { '@type': string }) => n['@type']);
    expect(types).toEqual(['BlogPosting', 'BreadcrumbList']);
    expect(data['@graph'][0].author.name).toBe('Andrei Badescu');
    await expect(page.locator('nav[aria-label="Breadcrumb"] a[href="/devlog"]')).toHaveCount(1);
    await expect(page.locator('#related-title')).toBeVisible();
  });

  test('tag pages, the RSS feed and the article preview images are served', async ({ page, request }) => {
    const res = await page.goto('/devlog/tags/kubernetes');
    expect(res?.status()).toBe(200);
    await expect(page.locator('main ol li').first()).toBeVisible();
    const rss = await request.get('/devlog/rss.xml');
    expect(rss.status()).toBe(200);
    expect(await rss.text()).toContain('<item>');
    const png = await request.get('/devlog/graceful-termination.png');
    expect(png.headers()['content-type']).toContain('image/png');
  });
});

test.describe('devlog graphics', () => {
  test.use({ reducedMotion: 'no-preference' });

  test('diagrams reveal and their arrows animate once in view', async ({ page }) => {
    await page.goto('/devlog/observability-in-practice');
    const figure = page.locator('figure.flow').first();
    await figure.scrollIntoViewIfNeeded();
    await expect(figure).toHaveClass(/is-in/);
    await expect(figure.locator('.flow-node').first()).toHaveCSS('opacity', '1', { timeout: 3000 });
    expect(await figure.locator('.flow-edge i').first().evaluate((el) => getComputedStyle(el).animationPlayState)).toBe('running');
  });

  test('explainers auto-play on screen and can be stepped through', async ({ page }) => {
    await page.goto('/devlog/distributing-load-by-killing-connections');
    const ex = page.locator('[data-explainer]').first();
    await ex.scrollIntoViewIfNeeded();
    await expect(ex).toHaveClass(/is-playing/);
    await expect(ex.locator('.ex-steps li.is-current')).toHaveCount(1);
    await ex.locator('[data-ex="play"]').click();
    await expect(ex).not.toHaveClass(/is-playing/);
    await ex.locator('.ex-steps li').first().evaluate((el) => (el as HTMLElement).click());
    await expect(ex).toHaveAttribute('data-step', '1');
    await ex.locator('[data-ex="next"]').click();
    await expect(ex).toHaveAttribute('data-step', '2');
    await expect(ex.locator('.ex-steps li.is-current')).toHaveAttribute('value', '2');
    await ex.locator('[data-ex="prev"]').click();
    await expect(ex).toHaveAttribute('data-step', '1');
  });

  test('recorded terminal sessions play while visible and have a transcript', async ({ page }) => {
    await page.goto('/devlog/ping-is-usually-useless');
    const fig = page.locator('figure.video').first();
    await fig.scrollIntoViewIfNeeded();
    await expect.poll(() => fig.locator('video').evaluate((v: HTMLVideoElement) => !v.paused && v.currentTime > 0), { timeout: 8000 }).toBe(true);
    await expect(fig.locator('details.transcript pre')).toContainText('ping');
  });
});

test('under reduced motion, diagrams are complete and the toolkit is a plain list', async ({ page }) => {
  await page.goto('/devlog/opentelemetry-from-zero-to-production');
  await expect(page.locator('figure.flow .flow-node').first()).toHaveCSS('opacity', '1');
  await page.goto('/devlog/distributing-load-by-killing-connections');
  await expect(page.locator('[data-explainer]').first()).not.toHaveClass(/is-playing/);
  await page.goto('/devlog/poddisruptionbudget');
  await page.locator('figure[data-scene]').evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(800);
  await expect(page.locator('figure[data-scene]')).not.toHaveClass(/is-playing/);
  await page.goto('/devlog/ping-is-usually-useless');
  await page.locator('figure.video').first().scrollIntoViewIfNeeded();
  await page.waitForTimeout(1500);
  expect(await page.locator('figure.video video').first().evaluate((v: HTMLVideoElement) => v.paused)).toBe(true);
  await page.goto('/');
  await expect(page.locator('.marquee-track[aria-hidden="true"]')).toBeHidden();
  await expect(page.locator('.marquee-track').first()).toHaveCSS('animation-name', 'none');
});

test('the sitemap carries last-modified dates for devlog posts', async ({ request }) => {
  const xml = await (await request.get('/sitemap-0.xml')).text();
  expect(xml).toMatch(/<loc>https:\/\/andreibadescu\.com\/devlog\/cluster-api<\/loc><lastmod>2026-10-10/);
});

test('articles have a cover, a centred reading column and an "On this page" rail that tracks the section', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/devlog/graceful-termination');
  await expect(page.locator('.hero-cover img')).toBeVisible();
  await expect(page.locator('header a[rel="author"]')).toHaveText('Andrei Badescu');
  await expect(page.locator('aside [data-read-left]')).toBeVisible();
  const box = (await page.locator('article').boundingBox())!;
  expect(Math.abs(box.x + box.width / 2 - 720)).toBeLessThan(8);
  // Scroll like a reader until a section heading passes the middle of the screen.
  await expect
    .poll(async () => {
      await page.mouse.wheel(0, 250);
      await page.waitForTimeout(120);
      return page.locator('.toc-link[aria-current="true"]').count();
    }, { timeout: 15000 })
    .toBe(1);
});

test('devlog cards show their cover, and the credits page lists icons and logos', async ({ page }) => {
  await page.goto('/devlog');
  const cards = page.locator('main ol.border-t > li');
  expect(await cards.locator('img').count()).toBe(await cards.count());
  await page.goto('/devlog/credits');
  await expect(page.locator('main')).toContainText('Kubernetes Icons Set');
});

test('every article ends with a quiz that checks and scores answers', async ({ page }) => {
  await page.goto('/devlog/graceful-termination');
  const quiz = page.locator('[data-quiz]');
  const qs = quiz.locator('.quiz-q');
  expect(await qs.count()).toBe(3);
  for (let i = 0; i < 3; i++) {
    const answer = Number(await qs.nth(i).getAttribute('data-answer'));
    await qs.nth(i).locator('.quiz-opt').nth(answer).click();
    await expect(qs.nth(i)).toHaveAttribute('data-state', 'right');
  }
  await expect(quiz.locator('.quiz-score')).toHaveText(/You got 3 of 3/);
  await quiz.locator('[data-quiz-reset]').click();
  await expect(qs.first()).not.toHaveAttribute('data-state', /./);
});

test('scenes play, scrub and jump to any chapter; terminal steppers type real sessions', async ({ page }) => {
  await page.goto('/devlog/poddisruptionbudget');
  const scene = page.locator('figure[data-scene]');
  await scene.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  // players load when their figure comes near the viewport
  await expect(scene).toHaveClass(/is-ready/);
  // reduced motion (the default in these tests): no autoplay, but play works
  await expect(scene).not.toHaveClass(/is-playing/);
  await scene.locator('[data-act="play"]').click();
  await expect(scene).toHaveClass(/is-playing/);
  await scene.locator('[data-act="play"]').click();
  await scene.locator('[data-goto="2"]').click();
  await expect(scene.locator('.scene-chapters li').nth(2)).toHaveClass(/is-current/);
  await expect.poll(async () => Number(await scene.locator('.scene-range').inputValue())).toBeGreaterThan(10);
  await scene.locator('.scene-range').evaluate((el: HTMLInputElement) => { el.value = '27'; el.dispatchEvent(new Event('input', { bubbles: true })); });
  await expect(scene.locator('.scene-chapters li').nth(5)).toHaveClass(/is-current/);
  await scene.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(scene.locator('.scene-chapters li').nth(4)).toHaveClass(/is-current/);

  const term = page.locator('figure[data-term]');
  await term.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await expect(term).toHaveClass(/is-ready/);
  await expect(term.locator('.tl-cmd').first()).toHaveClass(/is-on/);
  await term.locator('[data-goto="1"]').click();
  await expect(term.locator('.tl-out').last()).toHaveClass(/is-on/, { timeout: 5000 });
  await expect(term.locator('.tl-cmd').nth(1)).toContainText('kubectl drain');
});

test('the teaching-formats lab works: session, live numbers, mini-cluster, sequence, predict-then-reveal', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('/devlog/lab');
  // live numbers: switching to minAvailable 3 with 3 replicas blocks the drain
  const ex = page.locator('[data-explorable="pdb"]');
  await ex.locator('[data-toggle="mode"]').click();
  await ex.locator('[data-num="budget"] [data-d="1"]').click();
  await ex.locator('[data-num="budget"] [data-d="1"]').click();
  await expect(ex.locator('[data-out="allowed"]')).toHaveText('0');
  await expect(ex).toHaveClass(/is-blocked/);
  // mini-cluster: a drain with the budget at "every pod must stay up" is refused
  const cl = page.locator('[data-cluster]');
  await cl.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await cl.locator('[data-act="pdb"]').click();
  await cl.locator('[data-act="pdb"]').click();
  await cl.locator('[data-act="drain"]').click();
  await expect(cl.locator('.cluster-log')).toContainText('Cannot evict', { timeout: 6000 });
  // sequence: jumping to the last chapter shows every message
  const seq = page.locator('figure[data-seq]');
  await seq.locator('[data-goto="3"]').click();
  await expect(seq.locator('.seq-msg.is-on')).toHaveCount(13);
  // predict, then reveal: playing into chapter 3 asks first
  const sc = page.locator('figure[data-scene]').last();
  await sc.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await sc.locator('.scene-range').evaluate((el: HTMLInputElement) => { el.value = '9.4'; el.dispatchEvent(new Event('input', { bubbles: true })); });
  await sc.locator('[data-act="play"]').click();
  await expect(sc.locator('.ask')).toBeVisible({ timeout: 4000 });
  await sc.locator('.ask-opt').nth(1).click();
  await expect(sc.locator('.ask-opt.is-right')).toHaveCount(1);
  await sc.locator('.ask-go').click();
  await expect(sc.locator('.ask')).toHaveCount(0);
  await expect(page.locator('figure[data-session] .tl-cmd').first()).toHaveClass(/is-on/);
  expect(errors).toEqual([]);
});
