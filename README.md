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
| `pnpm perf:assert --all` | The same for every page in the sitemap; fails if any score is below 100. |

Last measured (`pnpm perf`, Nov 2026), performance / accessibility / best practices / SEO: desktop 100 / 100 / 100 / 100 for `/`, `/devlog` and an article with an explainer, a recording and a screenshot (`/devlog/cilium-in-practice`); mobile 99 / 100 / 100 / 100 for all three (the largest image lands at about 2 s on throttled 4G).

## Design

The introduction is a conversational sentence beside a large portrait (`src/assets/andrei-portrait.jpg`). Earlier design explorations remain on the `design-variants` and `design-explorer` branches.

- **Look:** white, deep ink text and restrained blue (`#2854d8`), with pale neutral sections. Gold distinguishes the Golden Kubestronaut credential. Tokens live in `src/styles/global.css`.
- **Voice:** first person, with public experience and credentials from LinkedIn. No invented metrics or testimonials.
- **Type:** Space Grotesk headings, Inter body text and IBM Plex Mono labels. Fonts are bundled and served from this origin.
- **Motion:** short CSS entrances, scroll reveals and count-ups. Under `prefers-reduced-motion` everything shows its complete state. Reveals only hide content once the head snippet has marked the page as scripted, and that mark comes off if the script has not run within 3 seconds.

## Devlog

Articles live in `src/content/devlog/`, one Markdown file per post; the file name is the URL (`/devlog/<file-name>`). Frontmatter: `title`, `description` (220 characters at most), `date`, `tags`, and optionally `series: { name: '...', part: 1 }`. The schema is in `src/content.config.ts`.

The index (`/devlog`), tag pages, RSS feed (`/devlog/rss.xml`), each article's link-preview image (`/devlog/<slug>.png`, from `articleOgSvg` in `src/lib/brand.ts`) and the four latest posts on the home page are all generated from those files. Code blocks are highlighted by Prism, which uses classes; don't use column alignment in Markdown tables, because it renders as a `style` attribute that the CSP build check rejects.

**Diagrams** are plain HTML inside the Markdown: a `<figure class="flow" data-reveal>` with `.flow-row`, `.flow-node` (`is-accent`, `is-dashed`), `.flow-col`, `.flow-group` (with a `<b>` title) and `.flow-edge` (`<i></i>` for the moving dot, optional `<em>` label). Keep each figure free of blank lines so Markdown passes it through untouched. Charts are inline SVG inside `<figure class="chart" data-reveal>`, using presentation attributes and `.chart-series` groups; never `style` attributes. Both animate only when scrolled into view and are static under reduced motion. **Terminal screenshots** are `<figure class="term" data-reveal>` with a `.term-bar` (three `<span>` dots and a `<b>` title) and a `<pre><code>` of `<span class="tl c"><i>$</i> command</span>` and `<span class="tl o">output</span>` lines (`.ok`, `.err`, `.warn`, `.hl` for colour); lines type in one by one when scrolled into view. Their output is illustrative. Every article also gets a generated, animated cover (`src/components/Cover.astro`, seeded by the slug). Articles read in a centred column with the "On this page" rail on the right, which highlights the current section. Each post gets a topic icon from `src/lib/topics.ts` and up to three related posts by shared tags.

**SEO**: each article emits a `BlogPosting` + `BreadcrumbList` graph, the index a `Blog` with every post, tag pages a `CollectionPage`; the sitemap gets `lastmod` from each post's `updated` or `date` (see `astro.config.mjs`). Add `updated: YYYY-MM-DD` to a post's frontmatter when you revise it meaningfully.

**YAML style:** block style only, never inline mappings like `matchLabels: { app: payments }` (see AGENTS.md). `pnpm test` enforces it and `python3 scripts/yaml-block-style.py` fixes it.

The articles are written in Andrei's voice. Some include illustrative anecdotes that are his to edit; the technical content was checked against public sources in November 2026.

## Media pipeline

Everything visual in the devlog is generated or recorded from sources in `media/`, so it can be rebuilt.

| What | Source | Command |
| --- | --- | --- |
| Lab cluster | `media/lab/` (kind with Cilium, Hubble UI, Gateway API, Argo Rollouts, Argo CD, kube-prometheus-stack, demo apps) | `pnpm media:lab` / `pnpm media:lab:down` |
| Explainers | `media/explainers/<name>.html`: headers (`target`, `after`, `label`, optional `replace`), the SVG scene, then one `ms\|caption` line per step | `pnpm media:explainers` |
| Terminal recordings | `media/terminals/<name>.tape` (VHS), run against the lab | `pnpm media:terminals` |
| UI screenshots | `media/screenshots/capture.mjs` (Playwright, through port-forwards) | `pnpm media:screenshots` |
| Covers (cards, article hero, link previews) | `media/covers/build.mjs`: the post's lab screenshot, explainer, diagram or recording, framed with the project's logo | `pnpm media:covers` |
| Quizzes | `media/quizzes/quizzes.py` (3 questions per post; options shuffled deterministically) | `python3 media/quizzes/quizzes.py` |
| Overlap check | `media/explainers/overlaps.mjs` (labels crossing labels, icons, lines or box edges, per step) | `node media/explainers/overlaps.mjs` |

Tools: `brew install colima docker kind vhs cilium-cli hubble argocd argoproj/tap/kubectl-argo-rollouts` and `brew install --cask font-jetbrains-mono`; recordings use Menlo. The lab VM runs with `colima start --cpu 8 --memory 14`.

- **Explainers** step through a scene: elements carry `data-from`/`data-to` step numbers and packets use SVG `<animateMotion>`. They auto-play while on screen, pause off screen and never auto-play under reduced motion. Without JavaScript they show the final state and every caption. Preview steps with `node media/explainers/shots.mjs <slug> <out> <step...>`.
- **Recordings** are real commands in the lab. Each produces WebM + MP4 + a poster in `public/media/terminals/`, and the final screen becomes the transcript under the video. Videos play only while visible and never on their own under reduced motion. Hidden setup steps live in each tape's `Hide` section.
- **Covers** are built from each post's own material (preference: screenshot, explainer, terminal recording, diagram; a logo card when there's none), so every card and preview shows what the article is actually about. No stock photos.
- **Article pages** have the post's cover as hero, a byline with Andrei's photo, a left column (author card, reading meter, share) and the "On this page" column on the right. The 3px line at the top tracks scroll on every page. Pages cross-fade with CSS view transitions.
- **Icons**: the Kubernetes icon set (Apache-2.0 or CC BY 4.0) is in `public/devlog/icons/k8s/`; brand glyphs come from `simple-icons` (CC0).

## Changing the content

Every fact on the page is in `src/data/profile.ts`: roles, highlights, certifications and Credly links, the capability list, the toolkit, the certification story, skills, projects, recommendations, bio, education, the availability line. Components only read from it. The source is the public LinkedIn profile; when LinkedIn changes, change this file. The years-of-experience figure is computed from `careerStart` at build time.

The link-preview image (`/og.png`) and the icons are rendered at build time from the same data by `src/lib/brand.ts` (resvg, the site fonts and `src/assets/andrei.jpg`), so they never go stale.

## Layout

```
src/data/profile.ts       every fact on the page
src/content/devlog/       devlog articles (Markdown), schema in src/content.config.ts
src/pages/devlog/         devlog index, articles, tag pages, RSS feed, preview images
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
