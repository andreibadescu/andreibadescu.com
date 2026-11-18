---
title: 'Canary deployments, part 1: what a canary actually needs'
description: 'Before any tooling: traffic splitting, the metrics that decide, backwards-compatible changes and an automatic way back. Why replica-count canaries lie to you.'
date: 2026-06-30
tags: ['Delivery', 'Kubernetes', 'Reliability']
series: { name: 'Canary deployments', part: 1 }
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

<figure class="flow" data-reveal aria-label="Users go through an L7 router that sends 95 percent of requests to the stable version and 5 percent to the canary; metrics from both feed the analysis">
<div class="flow-row"><div class="flow-node">Users<small>real traffic</small></div><div class="flow-edge" aria-hidden="true"><i></i><em>requests</em></div><div class="flow-node is-accent">L7 router<small>Gateway · weights</small></div><div class="flow-edge" aria-hidden="true"><i></i></div><div class="flow-col"><div class="flow-node">Stable v1.8<small>95%</small></div><div class="flow-node is-accent">Canary v1.9<small>5%</small></div></div><div class="flow-edge" aria-hidden="true"><i></i><em>metrics</em></div><div class="flow-node">Analysis<small>canary vs stable</small></div></div>
<figcaption>Per-request weights at L7, metrics per version, and an analysis that can say no.</figcaption>
</figure>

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
