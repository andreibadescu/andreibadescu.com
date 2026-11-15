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
edge/                     the Worker route that serves andreibadescu.com from Pages (see Deployment)
public/_headers           security and cache headers; CSP placeholders filled by scripts/csp.mjs
tests/unit, tests/e2e     Vitest and Playwright
```

## Deployment

Cloudflare Pages project `andreibadescu-portfolio` (build `pnpm build`, output `dist`, linked to this repository):

- GitHub Actions (`.github/workflows/ci.yml`) runs check, unit tests, build and browser tests on every push and pull request, with actions pinned to commit SHAs.
- On `main`, once they all pass, the `deploy` job calls the Pages deploy hook (repository secret `CLOUDFLARE_DEPLOY_HOOK`). Cloudflare then builds the commit and publishes it; andreibadescu.com serves it a minute later. A commit that fails CI never reaches production.
- Cloudflare's GitHub app does not have access to this repository, so there are no automatic preview URLs. To get them for branches and pull requests, add the repository to the app (GitHub → Settings → Applications → Cloudflare Workers and Pages → Configure). The app would then also build `main` on push, alongside the hook.
- Dependabot opens grouped dependency updates monthly, after a 7-day cooldown. TypeScript stays on 6 until `astro check` supports 7.

How andreibadescu.com reaches the Pages project:

- **Apex:** a Worker route, `andreibadescu.com/*` → Worker `andreibadescu-apex` (`edge/`), passes every request to the Pages production deployment, headers and status codes unchanged. It is there because attaching the apex to the Pages project directly needs the zone's CNAME for `andreibadescu.com` pointed at `andreibadescu-portfolio.pages.dev`, which takes DNS edit rights. The Worker never needs redeploying; content changes go through Pages. Redeploy after editing it: `pnpm exec wrangler deploy --config edge/wrangler.jsonc`.
- **www:** a zone Redirect Rule sends `www.andreibadescu.com` to the apex (301).
- **To remove the Worker:** in the dashboard, open DNS → Records, point the `andreibadescu.com` CNAME at `andreibadescu-portfolio.pages.dev` (or remove and re-add the domain under Pages → `andreibadescu-portfolio` → Custom domains, which does it for you). Once the custom domain shows Active, run `pnpm exec wrangler delete --config edge/wrangler.jsonc`.

The andreibadescu.com zone is on Cloudflare DNS (mail stays on Zoho). Keep Email Address Obfuscation off; `Base.astro` also wraps the page in `<!--email_off-->`. Cloudflare Web Analytics is enabled on the zone and allowed by the CSP.

The old Pages project `andreibadescu` (the B2B site, now `b2b-andreibadescu.com`) has no custom domains left and only answers on `andreibadescu.pages.dev`.

## Security

- CSP: `default-src 'none'`, scripts only from this origin and Cloudflare Web Analytics, styles only by hash. No `'unsafe-inline'`. A `style=""` attribute fails the build.
- HSTS (preload), `X-Frame-Options: DENY`, `nosniff`, strict referrer policy, COOP, a locked-down Permissions-Policy.
- No forms, no cookies, no third-party fonts or scripts, no secrets in the repository or the build.
