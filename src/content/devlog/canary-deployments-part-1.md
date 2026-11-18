---
title: 'Canary deployments, part 1: what a canary actually needs'
description: 'Before any tooling: traffic splitting, the metrics that decide, backwards-compatible changes and an automatic way back. Why replica-count canaries lie to you.'
date: 2026-06-30
tags: ['Delivery', 'Kubernetes', 'Reliability']
series:
  name: 'Canary deployments'
  part: 1
quiz:
  - q: "What makes a canary different from a rolling update?"
    options:
      - "It uses blue-green Services"
      - "It's faster"
      - "A small, controlled share of real traffic plus metrics that can stop it"
      - "It needs two clusters"
    answer: 2
    why: "A canary is a measured experiment with an automatic way back, not just a gradual rollout."
  - q: "Why split traffic at L7 instead of by pod count?"
    options:
      - "It's cheaper"
      - "Pods can't be counted"
      - "kube-proxy doesn't support it"
      - "Per-request weights give exact percentages regardless of replica count"
    answer: 3
    why: "With 10 pods, one canary pod is 10%; an L7 router can send exactly 1% or 5%."
  - q: "What must the analysis compare?"
    options:
      - "Canary vs stable, over the same period"
      - "Canary vs its own past"
      - "CPU usage only"
      - "Logs volume"
    answer: 0
    why: "Comparing with stable at the same time removes noise from traffic patterns."
---

A rolling update answers one question: "do the new pods start and pass their readiness probe?" That's a low bar. A pod can be ready and still return the wrong prices, leak memory over an hour, or break one client in ten.

A canary release answers a better question: "does the new version behave as well as the old one, **for real users**, before everyone gets it?" This post is about what that needs. [Part 2](/devlog/canary-deployments-argo-rollouts-part-2) is the implementation with Argo Rollouts.

## Rolling, blue-green, canary

- **Rolling update**: replace pods a few at a time. Old and new run together for a while, but you don't control who gets which, and the only gate is readiness.
- **Blue-green**: run the full new version next to the old one, test it, then switch all traffic at once. Fast rollback, but the switch is all-or-nothing and you pay for two full environments during the release.
- **Canary**: send a small, controlled share of real traffic to the new version, measure, then increase step by step. Rollback means moving that small share back.

Canary costs more to set up. It pays back the first time a bad release reaches 5% of traffic for three minutes instead of 100% for twenty.

## 1. Real traffic splitting

The first requirement is controlling the share of requests that reach the canary. The tempting shortcut is replica count: 9 stable pods and 1 canary pod behind the same Service should be 10%, right?

<!-- explainer:canary-rollout -->
<figure class="explainer" data-explainer aria-label="Explainer: a canary release moving from 5% to 100% of traffic while analysis compares it with the stable version, and what an abort looks like">
<div class="ex-stage">
<svg viewBox="0 0 800 400" role="img" aria-label="Users send requests through a gateway that splits traffic between a stable and a canary version, with an analysis panel comparing their error rates">
<defs><path id="cr-s" d="M96,178 L276,178 L520,98"/><path id="cr-c" d="M96,178 L276,178 L520,262"/></defs>
<g stroke="#c3cde0" stroke-width="2.5" fill="none" stroke-linecap="round"><line x1="96" y1="178" x2="220" y2="178"/><line x1="276" y1="178" x2="520" y2="98"/><line x1="276" y1="178" x2="520" y2="262"/></g>
<image data-href="/devlog/icons/k8s/user.svg" x="40" y="150" width="56" height="56"/>
<image data-href="/devlog/icons/k8s/ing.svg" x="220" y="150" width="56" height="56"/>
<image data-href="/devlog/icons/k8s/rs.svg" x="520" y="70" width="56" height="56"/>
<image data-href="/devlog/icons/k8s/rs.svg" x="520" y="234" width="56" height="56"/>
<g font-size="13" font-weight="600" fill="#171d2b" text-anchor="middle"><text x="68" y="226">Users</text><text x="248" y="226">Gateway</text><text x="548" y="146">stable · v1.8</text><text x="548" y="310">canary · v1.9</text></g>
<g font-size="15" font-weight="700" font-family="IBM Plex Mono, monospace">
<text x="380" y="118" fill="#2854d8" data-to="1">100%</text><text x="316" y="262" fill="#9aa6bb" data-to="1">0%</text>
<text x="380" y="118" fill="#2854d8" data-from="2" data-to="2">95%</text><text x="316" y="262" fill="#9a6700" data-from="2" data-to="2">5%</text>
<text x="380" y="118" fill="#2854d8" data-from="3" data-to="3">75%</text><text x="316" y="262" fill="#9a6700" data-from="3" data-to="3">25%</text>
<text x="380" y="118" fill="#2854d8" data-from="4" data-to="4">50%</text><text x="316" y="262" fill="#9a6700" data-from="4" data-to="4">50%</text>
<text x="380" y="118" fill="#9aa6bb" data-from="5" data-to="5">0%</text><text x="316" y="262" fill="#1a7f37" data-from="5" data-to="5">100%</text>
<text x="380" y="118" fill="#2854d8" data-from="6">100%</text><text x="316" y="262" fill="#cf222e" data-from="6">0% · aborted</text>
</g>
<g fill="#2854d8" data-to="4"><circle r="5"><animateMotion dur="2s" repeatCount="indefinite"><mpath href="#cr-s"/></animateMotion></circle><circle r="5"><animateMotion dur="2s" begin="-0.66s" repeatCount="indefinite"><mpath href="#cr-s"/></animateMotion></circle><circle r="5"><animateMotion dur="2s" begin="-1.33s" repeatCount="indefinite"><mpath href="#cr-s"/></animateMotion></circle></g>
<g fill="#2854d8" data-from="6"><circle r="5"><animateMotion dur="2s" repeatCount="indefinite"><mpath href="#cr-s"/></animateMotion></circle><circle r="5"><animateMotion dur="2s" begin="-1s" repeatCount="indefinite"><mpath href="#cr-s"/></animateMotion></circle></g>
<g fill="#9a6700" data-from="2" data-to="2"><circle r="5"><animateMotion dur="4s" repeatCount="indefinite"><mpath href="#cr-c"/></animateMotion></circle></g>
<g fill="#9a6700" data-from="3" data-to="4"><circle r="5"><animateMotion dur="2s" repeatCount="indefinite"><mpath href="#cr-c"/></animateMotion></circle><circle r="5"><animateMotion dur="2s" begin="-1s" repeatCount="indefinite"><mpath href="#cr-c"/></animateMotion></circle></g>
<g fill="#1a7f37" data-from="5" data-to="5"><circle r="5"><animateMotion dur="2s" repeatCount="indefinite"><mpath href="#cr-c"/></animateMotion></circle><circle r="5"><animateMotion dur="2s" begin="-0.66s" repeatCount="indefinite"><mpath href="#cr-c"/></animateMotion></circle><circle r="5"><animateMotion dur="2s" begin="-1.33s" repeatCount="indefinite"><mpath href="#cr-c"/></animateMotion></circle></g>
<g data-from="6"><text x="590" y="270" font-size="24" font-weight="700" fill="#cf222e">✕</text></g>
<g data-from="2">
<rect x="40" y="326" width="720" height="62" rx="10" fill="#ffffff" stroke="#e2e6ed"/>
<text x="56" y="348" font-size="12" font-weight="600" fill="#171d2b">Analysis · error rate, canary vs stable (Prometheus, every minute)</text>
<text x="56" y="372" font-size="11" fill="#626c7d" font-family="IBM Plex Mono, monospace">stable 0.3%</text>
<rect x="150" y="363" width="18" height="10" rx="3" fill="#1a7f37"/>
<text x="400" y="372" font-size="11" fill="#626c7d" font-family="IBM Plex Mono, monospace">canary</text>
</g>
<g data-from="2" data-to="2"><text x="452" y="372" font-size="11" fill="#626c7d" font-family="IBM Plex Mono, monospace">collecting…</text></g>
<g data-from="3" data-to="5"><rect x="452" y="363" width="22" height="10" rx="3" fill="#1a7f37"/><text x="482" y="372" font-size="11" fill="#1a7f37" font-family="IBM Plex Mono, monospace">0.4% ✓ pass</text></g>
<g data-from="6"><rect class="ex-grow" x="452" y="363" width="230" height="10" rx="3" fill="#cf222e"/><text x="690" y="372" font-size="11" fill="#cf222e" font-family="IBM Plex Mono, monospace">4.2% ✕</text></g>
</svg>
</div>
<div class="ex-bar" data-print-hide>
<button type="button" class="ex-btn" data-ex="prev" aria-label="Previous step">‹</button>
<button type="button" class="ex-btn ex-play" data-ex="play" aria-label="Play" aria-pressed="false"><span class="i-play">▶</span><span class="i-pause">❚❚</span></button>
<button type="button" class="ex-btn" data-ex="next" aria-label="Next step">›</button>
<div class="ex-progress" aria-hidden="true"><span></span><span></span><span></span><span></span><span></span><span></span></div>
</div>
<ol class="ex-steps">
<li value="1" data-duration="4000"><b>Before the release</b>, 100% of requests go to the stable version.</li>
<li value="2" data-duration="5000"><b>The canary starts at 5%.</b> The gateway sends one request in twenty to v1.9, and analysis starts comparing its error rate with stable's.</li>
<li value="3" data-duration="5000"><b>Analysis passes, so the weight goes to 25%.</b> Weights are per request at L7, not per pod, so the split is exact.</li>
<li value="4" data-duration="5000"><b>Still healthy at 50%.</b> Each step waits long enough to collect meaningful data before moving on.</li>
<li value="5" data-duration="5000"><b>Promoted.</b> v1.9 becomes the new stable and the old ReplicaSet scales down.</li>
<li value="6" data-duration="6000"><b>And when a canary is bad:</b> its error rate jumps to 4.2% against 0.3% for stable, the analysis fails, and traffic snaps back to stable within seconds. No human needed.</li>
</ol>
</figure>
<!-- /explainer:canary-rollout -->

Not really:

- kube-proxy balances **connections**, not requests. Clients with long-lived connections (HTTP/2, gRPC, connection pools) stay on whichever pod they first hit. One busy client can put 40% of traffic on your "10%" canary, or none.
- You can only do steps in multiples of one pod. 1% needs 99 stable pods.
- Scaling stable for capacity reasons silently changes the canary weight.

Real splitting happens at L7, in something that sees every request: an ingress controller or Gateway API implementation that supports weighted backends, or a service mesh. That's why I consider a traffic router mandatory for canaries, not optional.

## 2. Metrics that can say no

A canary is only as good as the signal you use to judge it. I want, at minimum:

- **Error rate** of the canary, compared with the stable version **over the same window**. Comparing against a fixed threshold ignores that errors vary by time of day.
- **Latency**, p95 or p99, also canary vs stable.
- **Saturation**: CPU, memory and, if relevant, queue depth or connection count. A memory leak won't show up as errors for an hour.
- **A business metric** if you have one: orders placed, messages processed, logins. Some bugs return 200 OK with wrong content.

If you already have SLOs, judge the canary against the same SLIs; I explain how in [SRE without the buzzwords](/devlog/sre-slos-error-budgets-and-incidents).

The metrics must be **labelled by version** (pod template hash, image tag or a `version` label), otherwise you're averaging canary and stable together and the canary hides in the noise.

And each step needs enough traffic to be statistically meaningful. Five requests at 1% for two minutes proves nothing. Low-traffic services need longer steps or bigger percentages.

## 3. Changes that can run side by side

During a canary, old and new code run at the same time against the same database, the same queues and the same caches. Everything has to be compatible in both directions:

- **Database migrations** use expand/contract: first add the new column (both versions work), deploy, backfill, then remove the old column in a later release. Never rename or drop something the stable version still reads.
- **Message formats**: new consumers must read old messages, and old consumers must ignore new fields.
- **Caches and sessions**: if the new version writes a cache entry the old version can't parse, a rollback breaks users.

If a change can't run side by side, it isn't a candidate for canary. Use a feature flag or a maintenance window instead.

## 4. An automatic way back

A human watching dashboards is not a rollback strategy. The release should pause or abort on its own when the metrics say so, and moving traffic back to stable should take seconds.

That means: the stable pods stay running until the canary is fully promoted, and the abort path is tested. I run a deliberate bad release in a test environment every so often, just to watch it roll back.

## 5. A plan with steps

A typical plan for a service with decent traffic:

| Step | Canary traffic | Hold | Gate |
| --- | --- | --- | --- |
| 1 | 5% | 5 min | error rate and p99 vs stable |
| 2 | 25% | 10 min | same, plus memory trend |
| 3 | 50% | 10 min | same |
| 4 | 100% | | promote |

Plus an optional step 0: route only requests with a header (say `x-canary: true`) to the new version, so the team can test it in production before any user sees it.

## Sticky users

If a user hits the canary on one request and stable on the next, UI changes flicker and multi-step flows can break. Some traffic routers support session affinity or header-based routing for this. At minimum, know whether your app cares.

## The short version

- Replica-count canaries aren't real canaries. You need an L7 traffic router.
- Judge the canary against stable, per version, on errors, latency, saturation and a business signal.
- Old and new must run side by side: expand/contract migrations, compatible messages.
- Rollback is automatic and tested, not a person watching Grafana.

In [part 2](/devlog/canary-deployments-argo-rollouts-part-2) I'll turn this into an Argo Rollouts manifest with an analysis step that can abort a release on its own.
