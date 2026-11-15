# AGENTS.md

Instructions for coding agents. People should start with `README.md`.

## What this is

Andrei Badescu's DevOps portfolio, used to market him for senior DevOps, platform and SRE roles. Static Astro site on Cloudflare Pages: Astro components on Tailwind 4, no UI framework, no JavaScript shipped.

## Commands and verification

- `pnpm install`: Node 24, pnpm 10.
- `pnpm check`: must finish with 0 errors, 0 warnings, 0 hints.
- `pnpm test`: unit tests. Must pass.
- `pnpm build`: must pass. Always build through this script, never a bare `astro build`: `scripts/csp.mjs` writes the style hashes into `dist/_headers`, and without them the CSP blocks the page's CSS.
- `pnpm test:e2e`: Playwright against `dist/` under wrangler. Run `pnpm build` first. Must pass; add or update a spec when behaviour changes.
- `pnpm perf`: Lighthouse. Run after changes to the first screen, fonts or images; all four scores should stay at 100.
- Restart any running `wrangler pages dev` after a rebuild: it caches `_headers`, so new style hashes look like CSP violations.
- Pushing to `main` deploys to production on andreibadescu.com. Never push unless asked.
- andreibadescu.com reaches Pages through the Worker in `edge/` (README → Deployment). Content changes never need it redeployed; do not change its route or DNS without asking.

## Rules

**One home per fact.** Every fact, number and link is in `src/data/profile.ts`; components read it, never retype it. Derived numbers (years of experience, certification counts) are computed, not written.

**Only true and public.** Content comes from the public LinkedIn profile and public GitHub. Never invent roles, numbers, clients, quotes or skills. Nothing from internal systems, tickets, logs or customer data, even if it is on this machine. When in doubt, leave it out and ask.

**No JavaScript.** Do not add scripts or a UI framework. Reach for HTML and CSS first (`<details>`, CSS scroll-driven animations). If a script is ever unavoidable, use an Astro component `<script>` (bundled, same-origin) and update the e2e test that asserts there are none.

**CSP.** Styles are allowed by hash only: never add a `style=""` attribute (the build fails) or an inline `<script>`. A new third-party resource needs `public/_headers` updated.

**Look.** Dark only; tokens in `src/styles/global.css`. Gold is reserved for the Golden Kubestronaut, green for "healthy". Respect `prefers-reduced-motion`. Keep the page printable as a CV: anything decorative or interactive gets `data-print-hide`.

**Code style.** TypeScript strict, single quotes, semicolons, Tailwind utilities inline, compact components. Keep comments short and about why.

## Commits

A short topic, a colon, then what changed in plain words. Example: `Certifications: add CKS score and Credly link`.
