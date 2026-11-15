# andreibadescu.com

Portfolio of Andrei Badescu, Senior DevOps Engineer and Romania's first Golden Kubestronaut. Its job is to get a recruiter or hiring manager from a LinkedIn click to an email in under a minute.

A static [Astro](https://astro.build) site on Tailwind 4, served by Cloudflare Pages. Animations are CSS; the only script is `src/scripts/motion.ts` (about 1 KB gzipped), and the page reads fine without it. The previous B2B sales site lives, unpublished, in [andreibadescu/b2b-andreibadescu.com](https://github.com/andreibadescu/b2b-andreibadescu.com).

## Commands

Node 24 (`.node-version`) and pnpm 10 (`packageManager`, via Corepack).

| Command | What it does |
| --- | --- |
| `pnpm install` | Install. Versions younger than 7 days are refused (`pnpm-workspace.yaml`). |
| `pnpm dev` | Dev server on `http://localhost:4321`. No security headers here. |
| `pnpm build` | Build to `dist/`, then `scripts/csp.mjs` writes the inline style and script hashes into `dist/_headers`. Always build through this script. |
| `pnpm preview` | Build, then serve `dist/` with wrangler on `http://localhost:8788`, with the real headers. Restart it after a rebuild: wrangler caches `_headers`. |
| `pnpm check` | Type-check `.astro` and `.ts` files. Must report 0 errors, 0 warnings, 0 hints. |
| `pnpm test` | Unit tests (Vitest): dates, profile data, page structure, structured data. |
| `pnpm test:e2e` | Browser tests (Playwright, installed Google Chrome) against `dist/` under wrangler: CSP and headers, links, 404, reveals and counters, reduced motion, no-JavaScript fallback, copy button, phone layout and menu, print. Run `pnpm build` first. |
| `pnpm perf` | Lighthouse, mobile and desktop, median of 3, against `dist/` under wrangler. Run `pnpm build` first. |

Last measured (`pnpm perf`, Nov 2026), performance / accessibility / best practices / SEO: mobile 99 / 100 / 100 / 100, desktop 100 / 100 / 100 / 100.

## Design

Chosen from a set of 100 first-screen variants (branch `design-variants`): the conversational layout with Fraunces and Inter on warm paper.

- **Look:** light only. Warm paper (`#f7f4ee`), ink, one forest-green accent; gold only for the Golden Kubestronaut medal. Tokens live in `src/styles/global.css`.
- **Voice:** first person throughout. The hero is one sentence with the photo inline; section headings talk like a person ("What I do", "Where I’ve worked", "How I got here").
- **Type:** Fraunces for headings (italic for the one emphasised phrase), Inter for text. Both from Fontsource, bundled and served from this origin.
- **Motion:** the first screen rises on load and the photo pops in, with CSS only; below it, sections reveal on scroll and marker highlights draw themselves (`data-reveal`, set by the script); numbers count up; timeline dots fill as roles scroll in. Under `prefers-reduced-motion` nothing animates and every element shows its complete state. Reveals only hide content once the head snippet has marked the page as scripted, and that mark comes off if the script has not run within 3 seconds.

## Changing the content

Every fact on the page is in `src/data/profile.ts`: roles, highlights, certifications and Credly links, the capability list, the toolkit, the certification story, skills, projects, recommendations, bio, education, the availability line. Components only read from it. The source is the public LinkedIn profile; when LinkedIn changes, change this file. The years-of-experience figure is computed from `careerStart` at build time.

The link-preview image (`/og.png`) and the icons are rendered at build time from the same data by `src/lib/brand.ts` (resvg, the site fonts and `src/assets/andrei.jpg`), so they never go stale.

## Layout

```
src/data/profile.ts       every fact on the page
src/components/           one component per section, composed in src/pages/index.astro
src/components/logos/     employer logos, one colour (currentColor)
src/scripts/motion.ts     the only script: scroll reveals, count-ups, nav state, mobile menu, copy email
src/layouts/Base.astro    <head>: fonts, meta, Open Graph, JSON-LD (src/lib/schema.ts)
src/lib/brand.ts          build-time OG image and icons (src/pages/*.png.ts, *.ico.ts, *.svg.ts)
src/styles/global.css     design tokens, fonts, motion primitives, reduced motion, print stylesheet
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

- CSP: `default-src 'none'`, scripts only from this origin, Cloudflare Web Analytics and the hashed head snippet; styles only by hash. No `'unsafe-inline'`. A `style=""` attribute fails the build; the script sets CSS variables through the CSSOM instead, which the CSP allows.
- HSTS (preload), `X-Frame-Options: DENY`, `nosniff`, strict referrer policy, COOP, a locked-down Permissions-Policy.
- No forms, no cookies, no third-party fonts or scripts, no secrets in the repository or the build. The clipboard is only written when the visitor presses the copy button.
