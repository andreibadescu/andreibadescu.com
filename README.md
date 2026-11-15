# andreibadescu.com

Portfolio of Andrei Badescu, Senior DevOps Engineer and Romania's first Golden Kubestronaut. Its job is to get a recruiter or hiring manager from a LinkedIn click to an email in under a minute.

A static [Astro](https://astro.build) site on Tailwind 4, served by Cloudflare Pages. It ships no JavaScript. The previous B2B sales site lives, unpublished, in [andreibadescu/b2b-andreibadescu.com](https://github.com/andreibadescu/b2b-andreibadescu.com).

## Commands

Node 24 (`.node-version`) and pnpm 10 (`packageManager`, via Corepack).

| Command | What it does |
| --- | --- |
| `pnpm install` | Install. Versions younger than 7 days are refused (`pnpm-workspace.yaml`). |
| `pnpm dev` | Dev server on `http://localhost:4321`. No security headers here. |
| `pnpm build` | Build to `dist/`, then `scripts/csp.mjs` writes the inline style hashes into `dist/_headers`. Always build through this script. |
| `pnpm preview` | Build, then serve `dist/` with wrangler on `http://localhost:8788`, with the real headers. Restart it after a rebuild: wrangler caches `_headers`. |
| `pnpm check` | Type-check `.astro` and `.ts` files. Must report 0 errors, 0 warnings, 0 hints. |
| `pnpm test` | Unit tests (Vitest): dates, profile data, structured data. |
| `pnpm test:e2e` | Browser tests (Playwright, installed Google Chrome) against `dist/` under wrangler: CSP, headers, links, 404, phone layout, print. Run `pnpm build` first. |
| `pnpm perf` | Lighthouse, mobile and desktop, median of 3, against `dist/` under wrangler. Run `pnpm build` first. |

Last measured (`pnpm perf`, Nov 2026): 100 / 100 / 100 / 100 (performance, accessibility, best practices, SEO) on mobile and desktop.

## Changing the content

Every fact on the page is in `src/data/profile.ts`: roles, highlights, certifications and Credly links, skills, projects, recommendations, education, the availability line. Components only read from it. The source is the public LinkedIn profile; when LinkedIn changes, change this file. The years-of-experience figure is computed from `careerStart` at build time.

The link-preview image (`/og.png`) and the icons are rendered at build time from the same data by `src/lib/brand.ts` (resvg, the site fonts and `src/assets/andrei.jpg`), so they never go stale.

## Layout

```
src/data/profile.ts       every fact on the page
src/components/           one component per section, composed in src/pages/index.astro
src/layouts/Base.astro    <head>: meta, Open Graph, JSON-LD (src/lib/schema.ts)
src/lib/brand.ts          build-time OG image and icons (src/pages/*.png.ts, *.ico.ts, *.svg.ts)
src/styles/global.css     theme tokens, scroll reveal, print stylesheet
public/_headers           security and cache headers; CSP placeholders filled by scripts/csp.mjs
tests/unit, tests/e2e     Vitest and Playwright
```

## Deployment

Cloudflare Pages project `andreibadescu-portfolio`, connected to this repository through Cloudflare's GitHub app:

- Every push to `main` builds with `pnpm build` and publishes `dist/` to production on andreibadescu.com and www.andreibadescu.com.
- Other branches and pull requests get preview URLs on `*.andreibadescu-portfolio.pages.dev`.
- GitHub Actions (`.github/workflows/ci.yml`) runs check, unit tests, build and browser tests on every push and pull request, with actions pinned to commit SHAs. Dependabot updates them monthly, after a 7-day cooldown.

The andreibadescu.com zone is on Cloudflare DNS (mail stays on Zoho). Keep Email Address Obfuscation off; `Base.astro` also wraps the page in `<!--email_off-->`. Cloudflare Web Analytics is enabled on the zone and allowed by the CSP.

## Security

- CSP: `default-src 'none'`, scripts only from this origin and Cloudflare Web Analytics, styles only by hash. No `'unsafe-inline'`. A `style=""` attribute fails the build.
- HSTS (preload), `X-Frame-Options: DENY`, `nosniff`, strict referrer policy, COOP, a locked-down Permissions-Policy.
- No forms, no cookies, no third-party fonts or scripts, no secrets in the repository or the build.
