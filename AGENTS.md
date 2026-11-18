# AGENTS.md

Instructions for coding agents. People should start with `README.md`.

## What this is

Andrei Badescu's DevOps portfolio, used to market him for senior DevOps, platform and SRE roles. Static Astro site on Cloudflare Pages: Astro components on Tailwind 4, no UI framework, CSS animations and one small script.

## Commands and verification

- `pnpm install`: Node 24, pnpm 10.
- `pnpm check`: must finish with 0 errors, 0 warnings, 0 hints.
- `pnpm test`: unit tests. Must pass.
- `pnpm build`: must pass. Always build through this script, never a bare `astro build`: `scripts/csp.mjs` writes the style and script hashes into `dist/_headers`, and without them the CSP blocks the page's CSS.
- `pnpm test:e2e`: Playwright against `dist/` under wrangler. Run `pnpm build` first. Must pass; add or update a spec when behaviour changes.
- `pnpm perf`: Lighthouse. Run after changes to the first screen, fonts or images; all four scores should stay at 100.
- Restart any running `wrangler pages dev` after a rebuild: it caches `_headers`, so new style hashes look like CSP violations.
- Pushing to `main` deploys to production on andreibadescu.com. Never push unless asked.
- andreibadescu.com reaches Pages through the Worker in `edge/` (README → Deployment). Content changes never need it redeployed; do not change its route or DNS without asking.

## Rules

**One home per fact.** Every fact, number and link is in `src/data/profile.ts`; components read it, never retype it. Derived numbers (years of experience, certification counts) are computed, not written.

**Only true and public.** Content comes from the public LinkedIn profile and public GitHub. Never invent roles, numbers, clients, quotes or skills. Nothing from internal systems, tickets, logs or customer data, even if it is on this machine. When in doubt, leave it out and ask.

**Devlog.** Articles in `src/content/devlog/` are Andrei's own writing. Profile facts still come only from `src/data/profile.ts`; don't add new claims about employers, customers or numbers to articles without asking, and never use anything from internal systems. Keep technical statements checkable, link related posts with `/devlog/<slug>`, and avoid Markdown table alignment (it renders as a `style` attribute). `pnpm test` checks slugs, internal links, series numbering and table alignment. Diagrams and charts follow the patterns in README → Devlog.

**Little JavaScript.** No UI framework. `src/scripts/motion.ts` is the only script; it adds classes, numbers and CSS variables to HTML that is already complete, so the page must read fine without it (an e2e test checks this). Reach for HTML and CSS first (`popover`, `<details>`, CSS animations); extend `motion.ts` only when CSS cannot do it.

**CSP.** Styles are allowed by hash only: never add a `style=""` attribute (the build fails). Per-element values go in classes (Tailwind arbitrary properties such as `[--a:50deg]`, written as literal strings) or are set from the script with `el.style.setProperty`. The only inline script is the hashed head snippet in `Base.astro`. A new third-party resource needs `public/_headers` updated.

**Look and voice.** White only, deep ink text and restrained blue accents; gold marks the Golden Kubestronaut credential. Tokens live in `src/styles/global.css`. Space Grotesk headings, Inter text, IBM Plex Mono labels. Keep the conversational opening sentence, with the large portrait (`src/assets/andrei-portrait.jpg`) on its left. Write in the first person, like a person, not a product page: no SaaS-style glows or dashboards. Keep the page printable as a CV: anything decorative or interactive gets `data-print-hide`.

**Motion.** Animate transform and opacity only. Under `prefers-reduced-motion` every animation is switched off, so an element's base style must be its complete, readable state; keyframes take it away and bring it back. Decorative art is `aria-hidden="true"` and repeats nothing that is not also in the text.

**Code style.** TypeScript strict, single quotes, semicolons, Tailwind utilities inline, compact components. Keep comments short and about why.

## Commits

A short topic, a colon, then what changed in plain words. Example: `Certifications: add CKS score and Credly link`.

## Media pipeline (devlog)

- Visuals are generated from `media/` (see README → Media pipeline): explainers (`media/explainers/*.html` → `pnpm media:explainers`), real terminal recordings (VHS tapes against the kind lab → `pnpm media:terminals`), lab UI screenshots (`pnpm media:screenshots`), and covers built from each post's own material (`pnpm media:covers`).
- Never hand-write fake terminal output in posts. Record it in the lab, or leave it out.
- No stock or metaphor photos (bees for Cilium, etc.): covers must show the article's real material. Re-run `pnpm media:covers` after adding a screenshot, explainer or recording to a post.
- Videos need `media-src 'self'` (in `public/_headers`); they play only while visible and never auto-play under reduced motion. SMIL animations (explainers, banners) are paused by `motion.ts` under reduced motion.
- Explainer captions use `<li value="n">` so numbering survives hiding the other steps.

## YAML style (always)

- Never write YAML flow mappings like `matchLabels: { app: payments }`, `- { name: x, value: y }` or `ports: [{ port: 80 }]`. Always use block style, one key per line:

  ```yaml
  matchLabels:
    app: payments
  ```

- This applies everywhere: code blocks in posts, frontmatter (quizzes, series), and YAML files in the repo (`media/lab/`). Empty `{}` / `[]` and short lists of plain scalars (`tags: ['a', 'b']`) are fine.
- `python3 scripts/yaml-block-style.py` converts any that slip in; `pnpm test` fails if one does.

## Terminal examples (always)

- Every command in a post is written with a `$ ` prompt so it's obviously a terminal, and command examples (with or without output) use ```console blocks. Those are rendered dark, like a terminal, with kubecolor-style colours (bold headers, green/amber/red states, IPs, ages, numbers): grammar in `src/lib/prism-console.mjs`.
- `python3 scripts/terminal-blocks.py` adds missing prompts and switches blocks to `console`; `pnpm test` fails if a command without `$` slips into a shell block.
- Recordings run `kubectl` through kubecolor (`media/terminals/bin/kubectl`, put first on PATH by `media/terminals/_settings.tape`).

## Lighthouse: 100 everywhere (always)

- Every page must score 100 for performance, accessibility, best practices and SEO, on mobile and desktop. Check with `pnpm build && pnpm perf:assert --all` before publishing (it exits non-zero below 100); CI asserts the key pages.
- What has kept it at 100: page titles (the LCP) must be visible from the first frame (`rise-lcp`, never an opacity fade); images that aren't the LCP are lazy and low priority; video posters load only near the viewport; nothing third-party.

## Content pipeline v2 (in progress, agreed with Andrei)

- **No videos.** Terminal sessions become HTML/CSS terminal steppers (`<Terminal>`): commands type out, output appears line by line in kubecolor colours, on a seekable timeline. Real output only, captured from the lab as text. Videos are removed article by article as the steppers land.
- **One animation engine.** Scenes are data (`src/scenes/<id>.ts`: nodes, links, chapters with captions and times, a timeline of tweens and packets). `<Scene>` renders SVG; the runtime uses the Web Animations API with paused animations driven by one clock, so playback is fluid and you can scrub to any moment or click any chapter ("slide 3"). Keyboard and swipe, mobile layout, reduced motion = no autoplay. The timeline is embedded as JSON (`<script type="application/json">`, CSP-safe).
- **Banners, cards and link previews are diagrams** rendered from the article's main scene. Never terminal text, never stock photos.
- **Authoring is MDX** (`.mdx` posts with `<Scene>`, `<Terminal>`, `<Quiz>`), `@astrojs/mdx` pinned. Markdown posts keep working until converted.
- **Styles under comparison:** flat, isometric 3D, hand-drawn sketch and dark blueprint, side by side on `/devlog/styles`. Andrei picks one after comparing.
- **Rollout:** pilot first on cilium-in-practice, poddisruptionbudget and graceful-termination; roll out to all posts only after Andrei approves.
- **Ideas parked (not to build yet):** a presentation mode per article (chapters as slides) and an AI-narrated video per article (scene timeline plus voiceover).
