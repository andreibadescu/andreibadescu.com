---
title: 'SRE without the buzzwords: SLOs, error budgets, toil and incidents'
description: 'Site Reliability Engineering in a normal team: choosing SLIs and SLOs, error budget policies, burn-rate alerts in Prometheus, incident roles, blameless postmortems, toil and humane on-call.'
date: 2026-08-17
tags: ['SRE', 'Reliability', 'Observability']
---

"We're doing SRE" can mean anything from "we renamed the ops team" to a mature practice with error budgets that actually stop releases. I've seen both. The ideas behind Site Reliability Engineering are simple and useful in any team, with or without the title, as long as you take the practices and skip the theatre.

Google's definition is "what happens when you ask a software engineer to design an operations team". Mine is more practical: **SRE is deciding, with numbers, how reliable a service needs to be, and then engineering, measuring and operating it to exactly that level, no less and no more.**

That "no more" is the part people forget. 100% reliability is the wrong target. It's impossible, it's extremely expensive, and your users can't tell the difference between 99.99% and 100% because their own Wi-Fi is less reliable than that.

## SLIs: measure what users feel

A **Service Level Indicator** is a measurement of user experience, expressed as a ratio:

```text
SLI = good events / valid events
```

Examples:

| Journey | SLI |
| --- | --- |
| API availability | requests answered with a non-5xx status / all requests |
| API latency | requests answered in under 300 ms / all requests |
| Checkout | checkouts completed without an error / checkouts started |
| Event pipeline freshness | events processed within 60 s of arrival / all events |
| Batch job | daily runs finished before 06:00 / daily runs |
| Data correctness | records passing validation / records written |

A few rules that make SLIs useful:

- **Measure as close to the user as you can.** The load balancer or gateway sees failures your pods never log (a pod that's down, a timeout, a TLS error). Client-side or synthetic measurements are even closer, but harder to collect.
- **Define "valid" carefully.** Do 4xx responses count? Usually not as failures: a 404 for a missing resource is the service working correctly. A 429 because you throttled a legitimate client might be.
- **Latency is a threshold, not an average.** "99% of requests under 300 ms" is an SLI. "Average latency 120 ms" isn't, because averages hide the slow tail where users actually suffer.

## SLOs: a target and a window

A **Service Level Objective** is a target for an SLI over a time window: **99.9% of requests succeed, measured over a rolling 30 days.**

The window matters as much as the number. A rolling 30-day window gives you a budget you can spend and recover. The difference between targets is bigger than it looks:

| SLO (30 days) | Error budget | That's roughly... |
| --- | --- | --- |
| 99% | 7 h 12 min | a working day of full outage per month |
| 99.5% | 3 h 36 min | a long lunch |
| 99.9% | 43 min 12 s | one bad deploy, rolled back slowly |
| 99.95% | 21 min 36 s | one incident, handled well |
| 99.99% | 4 min 19 s | barely enough to notice and react |

How I choose a target:

1. **Look at the last 90 days.** If you were at 99.7%, promising 99.99% next month is fiction. Start near what you actually deliver.
2. **Ask what users notice.** Internal batch tools might be fine at 99%. Payment flows need more.
3. **Respect dependencies.** A service can't be more available than the things it hard-depends on. Three serial dependencies at 99.9% each cap you around 99.7%, unless you degrade gracefully when they fail.
4. **Pick a number you'd actually act on.** If breaching it changes nothing, it's not an SLO, it's a decoration.

An **SLA** is different: a contract, with financial consequences, usually looser than the internal SLO. You want internal alarms to go off well before the contract is at risk.

## Error budgets: permission to take risks

The error budget is what makes SLOs more than a dashboard. If the SLO is 99.9%, then 0.1% of requests **are allowed to fail**. That budget is a resource the team spends: on deploys, experiments, migrations, and the incidents that will happen anyway.

<figure class="chart" data-reveal aria-labelledby="budget-caption">
<svg viewBox="0 0 640 270" role="img" aria-labelledby="budget-title budget-desc">
<title id="budget-title">Error budget remaining over a 30-day window</title>
<desc id="budget-desc">The budget starts at 100%. Steady consumption follows the ideal line until an incident on day 12 drops it from about 85% to 50%. Afterwards it burns slowly to about 30% by day 30, staying above the 25% release-freeze threshold.</desc>
<g stroke="#e2e6ed" stroke-width="1">
<line x1="50" y1="20" x2="620" y2="20"/><line x1="50" y1="70" x2="620" y2="70"/><line x1="50" y1="120" x2="620" y2="120"/><line x1="50" y1="170" x2="620" y2="170"/><line x1="50" y1="220" x2="620" y2="220"/>
</g>
<g fill="#626c7d" font-size="11">
<text x="40" y="24" text-anchor="end">100%</text><text x="40" y="74" text-anchor="end">75%</text><text x="40" y="124" text-anchor="end">50%</text><text x="40" y="174" text-anchor="end">25%</text><text x="40" y="224" text-anchor="end">0%</text>
<text x="50" y="242" text-anchor="middle">day 0</text><text x="335" y="242" text-anchor="middle">day 15</text><text x="620" y="242" text-anchor="middle">day 30</text>
</g>
<g class="chart-series"><line x1="50" y1="20" x2="620" y2="220" stroke="#b8c1d0" stroke-width="2" stroke-dasharray="6 6"/><text x="560" y="190" fill="#626c7d" font-size="11" text-anchor="end">steady burn</text></g>
<g class="chart-series"><line x1="50" y1="170" x2="620" y2="170" stroke="#be123c" stroke-width="1.5" stroke-dasharray="3 5"/><text x="58" y="188" fill="#be123c" font-size="11">freeze risky releases below 25%</text></g>
<g class="chart-series"><polyline points="50,20 164,35 278,50 284,120 450,140 620,160" fill="none" stroke="#2854d8" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/><circle cx="281" cy="85" r="5" fill="#2854d8"/><text x="292" y="88" fill="#171d2b" font-size="11">incident: 35% of the budget in an hour</text></g>
</svg>
<figcaption id="budget-caption">Error budget remaining over a rolling 30-day window. One incident can spend more than the rest of the month combined.</figcaption>
</figure>

An error budget only works with a **policy** agreed in advance, by engineering and product, not negotiated during an incident:

> **Error budget policy, orders API**
>
> - **Budget above 50%**: normal operations. Ship as often as you like; this is the time for risky migrations and chaos experiments.
> - **Budget between 25% and 50%**: extra care. Canary every change; no large migrations without a rollback plan reviewed by a second engineer.
> - **Budget below 25%**: feature freeze for risky changes. Only reliability fixes, security patches and low-risk changes ship until the budget recovers.
> - **Budget exhausted**: the team's next sprint prioritises the top items from recent postmortems.
> - **Single incident consuming more than 20% of the budget**: mandatory postmortem with action items.

The magic is that it turns "ops says no" vs "product says ship" into a shared rule based on data. When the budget is healthy, SRE should be the one pushing to ship **faster**.

## Alerting on SLOs: burn rates

The naive SLO alert, "page if the error ratio over the last 5 minutes exceeds 0.1%", is terrible. It fires on every blip and tells you nothing about whether the monthly objective is at risk.

**Burn rate** fixes that. It's how fast you're spending the budget compared to the rate that would exactly exhaust it at the end of the window:

```text
burn rate = observed error ratio / (1 − SLO)
```

With a 99.9% SLO, a 0.1% error ratio is burn rate 1: you'll use exactly the whole budget in 30 days. A 1.44% error ratio is burn rate 14.4: at that pace the whole monthly budget is gone in about two days, and 2% of it in one hour.

The recommended setup (from the Google SRE Workbook) uses **multiple windows and burn rates**: a long window to be sure the problem is significant, and a short window to be sure it's still happening, so the alert also resolves quickly after a fix.

| Severity | Burn rate | Long window | Short window | Budget consumed when it fires |
| --- | --- | --- | --- | --- |
| Page | 14.4 | 1 hour | 5 minutes | 2% |
| Page | 6 | 6 hours | 30 minutes | 5% |
| Ticket | 3 | 1 day | 2 hours | 10% |
| Ticket | 1 | 3 days | 6 hours | 10% |

In Prometheus, recording rules first, then alerts:

```yaml
groups:
  - name: slo-orders-api
    rules:
      # Error ratio over each window we need. Repeat for 30m, 1h, 2h, 6h, 1d and 3d.
      - record: slo:orders_api_errors:ratio_rate5m
        expr: |
          sum(rate(http_server_requests_total{job="orders-api", code=~"5.."}[5m]))
          /
          sum(rate(http_server_requests_total{job="orders-api"}[5m]))
      - record: slo:orders_api_errors:ratio_rate1h
        expr: |
          sum(rate(http_server_requests_total{job="orders-api", code=~"5.."}[1h]))
          /
          sum(rate(http_server_requests_total{job="orders-api"}[1h]))

      - alert: OrdersApiErrorBudgetFastBurn
        expr: |
          slo:orders_api_errors:ratio_rate1h > (14.4 * 0.001)
          and
          slo:orders_api_errors:ratio_rate5m > (14.4 * 0.001)
        labels:
          severity: page
        annotations:
          summary: "orders-api is spending its 30-day error budget 14x too fast"
          runbook_url: https://runbooks.example.com/orders-api/error-budget-burn

      - alert: OrdersApiErrorBudgetSlowBurn
        expr: |
          slo:orders_api_errors:ratio_rate6h > (6 * 0.001)
          and
          slo:orders_api_errors:ratio_rate30m > (6 * 0.001)
        labels:
          severity: page
```

Writing these by hand for every service gets tedious and error-prone. Tools like **Sloth** and **Pyrra** generate the recording and alerting rules from a short SLO definition, and **OpenSLO** is a vendor-neutral spec for describing SLOs as code. I generate them; I don't hand-write them anymore.

These alerts replaced most of the cause-based paging in teams I've worked with: no more pages for "CPU is 85%" when users are fine, and never a missed page when users are suffering in a way nobody predicted. (The rest of the alerting philosophy is in [Observability in practice](/devlog/observability-in-practice).)

## Toil: the work that eats engineering time

Google's definition of **toil** is precise and worth memorising. Toil is work that is:

- **manual**: a human runs it,
- **repetitive**: done again and again,
- **automatable**: a machine could do it,
- **tactical**: interrupt-driven, reactive,
- **without enduring value**: the service is no better afterwards,
- **scaling with the service**: more traffic or more customers means more of it.

Examples I've seen eat whole weeks: renewing certificates by hand, resizing node pools before known peaks, restarting a leaky service every few days, manually failing over databases, copying secrets between environments, approving access requests that follow a fixed rule.

The SRE rule of thumb is to keep toil **below 50%** of an engineer's time; the rest goes to engineering work that reduces future toil. To make that real:

1. **Measure it.** Tag tickets and interrupts as toil for a month. The number is usually shocking.
2. **Automate the top item**, then the next. cert-manager for certificates, autoscalers for capacity, operators for failovers, GitOps for environment drift.
3. **Fix causes, not symptoms.** A service restarted every three days needs its memory leak fixed, not a CronJob that restarts it. (Sometimes the CronJob buys you time. Put a removal date on it.)

## Incidents: a process, not heroics

Incidents will happen. What separates good teams is how quickly and calmly they respond.

<figure class="flow" data-reveal aria-label="Incident lifecycle: detect, declare, mitigate, resolve, review, follow up">
<div class="flow-row">
<div class="flow-node">Detect<small>alert · customer · colleague</small></div>
<div class="flow-edge" aria-hidden="true"><i></i></div>
<div class="flow-node is-accent">Declare<small>severity · channel · roles</small></div>
<div class="flow-edge" aria-hidden="true"><i></i></div>
<div class="flow-node is-accent">Mitigate<small>stop the bleeding first</small></div>
<div class="flow-edge" aria-hidden="true"><i></i></div>
<div class="flow-node">Resolve<small>root cause fixed or contained</small></div>
<div class="flow-edge" aria-hidden="true"><i></i></div>
<div class="flow-node">Review<small>blameless postmortem</small></div>
</div>
<figcaption>Mitigation comes before diagnosis: roll back, fail over or shed load first, understand later.</figcaption>
</figure>

### Severity levels

Agree on them before you need them:

| Severity | Meaning | Response |
| --- | --- | --- |
| SEV1 | Major user-facing outage or data loss risk | Page immediately, incident commander, status page, updates every 30 min |
| SEV2 | Significant degradation, some users affected | Page on-call, incident channel, updates every hour |
| SEV3 | Minor impact, workaround exists | Handle in working hours, ticket |

**Declare early, downgrade later.** Declaring an incident that turns out small costs a few minutes. Not declaring one that turns out big costs hours of uncoordinated work.

### Roles

For anything above a small incident, separate the jobs:

- **Incident commander (IC)**: coordinates. Decides, delegates, keeps the timeline, does **not** debug. The hardest role to do well and the most important.
- **Operations lead**: the people actually investigating and changing things.
- **Communications lead**: status updates to stakeholders and customers, so engineers aren't interrupted every five minutes.
- **Scribe**: records what was tried and when. The postmortem timeline writes itself.

In a small team, one person may hold two roles, but the IC should never also be the one with their head in the logs.

### Mitigate first

The first goal is to **stop user impact**, not to understand the cause. Roll back the last deploy. Fail over to the other region. Scale up. Disable the feature flag. Shed low-priority traffic. You can understand the cause afterwards, with the pressure off. This is why fast, boring rollbacks are one of the highest-value investments a platform team can make; it's also the core argument of my [canary deployments series](/devlog/canary-deployments-part-1).

## Postmortems: blameless and useful

After every significant incident, a written postmortem. **Blameless** doesn't mean nobody is accountable. It means we assume people acted reasonably with the information and tools they had, and we fix the system that let a reasonable action cause an outage. If someone could break production with one command, the problem is the system that allowed it.

My template:

1. **Summary**: two or three sentences a manager can read.
2. **Impact**: who was affected, how, for how long, and how much error budget it consumed.
3. **Timeline**: detection, key decisions, mitigation, resolution, in UTC.
4. **Root cause and contributing factors**: usually several. "The deploy had a bug" is never the whole story; why did tests, canary analysis and alerts not catch it?
5. **What went well**: worth repeating.
6. **What went wrong**.
7. **Where we got lucky**: my favourite section; it's where the next incident is hiding.
8. **Action items**: each with an owner, a priority and a due date, tracked in the normal backlog.

Then a short review meeting, and, crucially, **follow-through**. A postmortem whose action items are never done is a ritual, not an improvement. I track the percentage of postmortem actions closed within 30 days as a team health metric.

## On-call that doesn't burn people out

Reliability that depends on exhausted people isn't reliability. What I push for:

- **Enough people in the rotation.** Fewer than five or six people means someone is always on call or just was.
- **A pager budget.** Google's guideline is at most two incidents per 12-hour shift. More than that and on-call becomes a full-time firefighting job; fix the alerts or the service.
- **Every page is actionable**, with a runbook. Pages that need no action are bugs.
- **Weekly handover**: what happened, what's still open, what to watch.
- **Follow-the-sun** if the team spans time zones, so nobody is woken at night for routine issues.
- **Compensation and recovery time.** A night of pages means a late start the next day, without asking.

## Reliability is designed in, not added on

SLOs tell you how reliable you are. These patterns are how you get there:

- **Timeouts on every network call**, shorter than the caller's timeout. Waiting forever is how one slow dependency takes down everything. ([TCP hanging and why timeouts exist](/devlog/tcp-hanging-keepalive-timeouts).)
- **Retries with exponential backoff, jitter and a budget.** Unbounded retries turn a small outage into a retry storm.
- **Circuit breakers**: stop calling a failing dependency for a while; fail fast instead of piling up.
- **Load shedding and graceful degradation**: under overload, reject low-priority work early, or serve a cached or reduced response, rather than failing everything.
- **Idempotency**, so retries and redelivered messages are safe.
- **Bulkheads**: separate pools so one noisy consumer can't exhaust shared resources.
- **Graceful shutdown**, so deploys don't drop requests ([graceful termination](/devlog/graceful-termination)).

## Capacity and failure planning

- **Plan for losing a zone.** With three zones, each zone's share of capacity must be able to carry 50% of peak load, or losing one zone overloads the other two. Spread pods across zones ([topology spread constraints](/devlog/pod-anti-affinity-vs-topology-spread-constraints)) and keep headroom.
- **Know your limits before they find you**: cloud quotas, IP addresses, database connection limits, autoscaler maximums.
- **Load test** the critical journeys before big events, against production-like environments.
- **Define RTO and RPO** for each data store: how long you can be down, and how much data you can lose. Then **test restores**. A backup you've never restored is a hope, not a backup.

## Practising failure

**Game days** and **chaos engineering** are just controlled practice. Start small, in a test environment, with a hypothesis:

1. "If one pod of the orders API dies, error rate stays under the SLO." Kill a pod.
2. "If we drain a node, nothing drops." Drain a node during a load test.
3. "If the payment provider times out, checkout degrades gracefully." Inject latency into that dependency.
4. "If the primary database fails over, the app reconnects within 60 seconds." Fail it over.

Each experiment either confirms the system works as believed, or finds a problem on your schedule instead of at 3 a.m. Graduate to production experiments only once the basics pass reliably, and always with an abort button.

## Starting SRE in a team that has none

You don't need a reorganisation. In order:

1. Pick the **one or two user journeys** that matter most.
2. Define **SLIs** from metrics you already have, usually at the ingress or gateway.
3. Set **SLOs** from the last 90 days of data.
4. Replace noisy cause-based pages with **burn-rate alerts**.
5. Agree an **error budget policy** with product.
6. Introduce a **postmortem template** and actually do the action items.
7. **Measure toil** for a month and automate the biggest item.
8. Review SLOs **monthly**: are the targets still right, and what did the budget tell you?

## The short version

- SLIs measure user experience as good events over valid events; SLOs put a target and window on them.
- The error budget is permission to take risks; a pre-agreed policy decides what happens when it runs low.
- Alert on multi-window burn rates, not raw error ratios; generate the rules with Sloth, Pyrra or similar.
- Incidents: declare early, separate the commander from the debuggers, mitigate before diagnosing.
- Blameless postmortems with owned action items; measure and cut toil; keep on-call humane.
