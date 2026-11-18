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

## Content pipeline v2 (pilot done on 3 posts; roll out after Andrei approves)

- **Style:** `day-mix` (src/scenes/render.ts `DEFAULT_THEME`): isometric daylight platforms; Kubernetes symbols are real 3D objects (src/scenes/token3d.ts: lit heptagonal prisms with the glyph on the face). Services and controllers stand and sway; pods lie on their node and turn. Objects spin in when they appear and flip/hop when their tone changes. `/devlog/styles` (noindex) keeps the alternatives.
- **Posts are MDX** when converted: `import Scene from '@/components/scene/Scene.astro'` and `Terminal`, then `<Scene id="pdb-drain" />`, `<Terminal id="pdb-drain" />`. No HTML comments in MDX. Frontmatter `scene: <id>` marks the post's main scene: its cover (card, banner, link preview) is drawn from it by `pnpm media:covers`.
- **Scenes** (`src/scenes/<id>.scene.ts`): nodes (icon, zone, chip), links (`via: 'x'|'y'` routes elbows along the floor), steps (timed changes of position, opacity, scale, tone, label, sub), flows (packets along links), chapters (title, caption, optional settle). Use `place: 'below'` when a label would hit a line. `pnpm test` runs `src/scenes/layout-check.ts` on every chapter: no link through an object's footprint, no colliding labels, nothing off-canvas. Fix the layout until it passes.
- **Terminal steppers** (`src/terminals/<id>.term.ts`): real lab output only. Record with VHS (`media/terminals/*.tape`, kubectl goes through kubecolor), then `python3 media/terminals/to-steppers.py <name>` writes the steps; write each step's title and caption by hand. Videos are not used any more.
- **Player** (`src/scripts/player.ts`): shared by scenes and terminals: play/pause, scrub, chapter jump (paused lands on the finished picture), arrows/space, swipe, autoplay on screen, none under reduced motion. On phones scenes pan to each chapter's action.
- **Ideas parked (not to build yet):** a presentation mode per article (chapters as slides) and an AI-narrated video per article (scene timeline plus voiceover).

## Teaching formats (all approved by Andrei; next: improve and integrate)

Live on `/devlog/lab` (noindex, not in the sitemap), all on the shared player (`src/scripts/player.ts`):
- **Session** (`<Session id>`, `src/sessions/<id>.session.ts`): a real terminal session drives a scene built from its own line timings. Terminal left, picture right when the figure is ≥760px wide (container query), stacked below that.
- **Live numbers** (`src/components/explore/`: `Num`, `PdbExplorable`, `ErrorBudget`; runtime `src/scripts/explorables.ts`): editable YAML and sentences, instant results, YAML lines light up what they control.
- **Playable mini-cluster** (`<Cluster>`, `src/scripts/cluster.ts`): ReplicaSet, scheduler, eviction API + PDB, node failure, delete, scale, event log, 3D pods.
- **Sequence diagrams** (`<Sequence id>`, `src/sequences/<id>.seq.ts`).
- **Predict, then reveal** (`<Scene id predict />`, `ask` on scene chapters).

Andrei's direction (Nov 2026): keep all of them; show YAML, terminal and the 3D cluster together; more 3D assets for cluster objects, as a reusable library; integrate the formats rather than keep them separate. He especially likes the 3D cluster visualisation. Objects are the Kubernetes symbols themselves in 3D (pod = cube, Service = its icon shape with depth); never hexagon pedestals or stock shapes.

### Integration plan (proposed to Andrei, Nov 2026)
1. **3D asset library** (`src/scenes/assets/`, one module per object: pod, deployment, replicaset, statefulset, daemonset, job, service, ingress, gateway, node, namespace, configmap, secret, pv/pvc, networkpolicy, hpa, user/client, load balancer, registry/image), each with geometry, footprint and label spots for the layout check, plus a gallery page to review them.
2. **Workbench** figure: YAML (editable, live numbers) and terminal on the left, the 3D cluster on the right, one timeline with chapters and predict questions; wide on desktop, stacked on phones.
3. **One simulator** (`src/sim/`, extracted from the mini-cluster): drives playgrounds and can record scripted runs into seekable scenes, so every animation can end with "now try it yourself".
4. Sequence diagrams stay 2D (official icons) for what-happens-when flows, linked to the same chapters.
5. Roll out: the 3 pilots first, then the other 35 articles.
