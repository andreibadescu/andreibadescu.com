---
title: 'Five nines on a cloud that promises four'
description: 'Azure SLAs top out around 99.99%, and five nines is 5 minutes a year. The arithmetic, two active regions, no human in the failover path, the data layer, safe changes, and proving it with a region-down test.'
date: 2026-12-08
tags: ['Reliability', 'SRE', 'Azure', 'Cloud', 'Kubernetes']
quiz:
  - q: "Four dependencies in series, each with a 99.99% SLA. What is the composite?"
    options:
      - "99.99%, the lowest of them"
      - "About 99.96%"
      - "99.999%, because there are four of them"
      - "It can't be calculated"
    answer: 1
    why: "Availabilities in series multiply: 0.9999⁴ ≈ 0.9996, about 3.5 hours of downtime a year."
  - q: "Why does a single-writer database with automatic failover want a third region?"
    options:
      - "Azure requires three regions for replication"
      - "It makes reads faster"
      - "A majority quorum survives losing any one region; with two, losing the majority side needs a human"
      - "To double the write throughput"
    answer: 2
    why: "With 2+2+1 voting members across three regions, any region can fail and the other two still hold a majority to elect a primary."
  - q: "A payment request times out in region A and the client retries; Front Door sends the retry to region B. What stops a double charge?"
    options:
      - "Front Door deduplicates POST requests"
      - "An idempotency key, checked against a store that both regions see consistently"
      - "Sticky sessions"
      - "A shorter timeout"
    answer: 1
    why: "The key identifies the operation, not the request. It must be visible in region B, or region B will charge again."
---

Five nines is 5.26 minutes of downtime a year, and no single Azure region is sold to you at that level: VMs spread across availability zones get 99.99%, and every dependency in series pulls the number down. So five nines can't come from picking better services. It comes from the architecture around them: at least two regions that each carry the full load, failover without a human, a data layer designed for losing a region, changes that roll themselves back, and a test that proves it. The usual list (more replicas, topology spread, a DR plan) is right, but it describes four nines. This post is about the gap.

My running example is a hypothetical payments API on AKS: clients call it to authorise and capture payments, it writes to a ledger database and publishes events to a stream.

## The arithmetic first

The budget at each level, for a 365.25-day year and a 30-day month:

| Availability | Downtime per year | Downtime per 30 days |
| --- | --- | --- |
| 99.9% | 8 h 46 min | 43.2 min |
| 99.95% | 4 h 23 min | 21.6 min |
| 99.99% | 52.6 min | 4.3 min |
| 99.999% | 5.26 min | 26 s |

<figure class="chart" data-reveal aria-labelledby="nines-caption">
<svg viewBox="0 0 640 220" role="img" aria-labelledby="nines-title nines-desc">
<title id="nines-title">Yearly downtime budget at four availability targets</title>
<desc id="nines-desc">Horizontal bars on a linear scale. 99.9% allows about 526 minutes a year, 99.95% about 263 minutes, 99.99% about 53 minutes and 99.999% about 5 minutes, which is barely visible next to the others.</desc>
<g fill="#171d2b" font-size="12" font-family="IBM Plex Mono, monospace">
<text x="100" y="37" text-anchor="end">99.9%</text><text x="100" y="87" text-anchor="end">99.95%</text><text x="100" y="137" text-anchor="end">99.99%</text><text x="100" y="187" text-anchor="end">99.999%</text>
</g>
<g class="chart-series"><rect x="110" y="20" width="440" height="26" rx="4" fill="#b8c1d0"/><text x="558" y="37" fill="#626c7d" font-size="11">8 h 46 min</text></g>
<g class="chart-series"><rect x="110" y="70" width="220" height="26" rx="4" fill="#b8c1d0"/><text x="338" y="87" fill="#626c7d" font-size="11">4 h 23 min</text></g>
<g class="chart-series"><rect x="110" y="120" width="44" height="26" rx="4" fill="#b8c1d0"/><text x="162" y="137" fill="#626c7d" font-size="11">52.6 min</text></g>
<g class="chart-series"><rect x="110" y="170" width="5" height="26" rx="2" fill="#2854d8"/><text x="123" y="187" fill="#171d2b" font-size="11">5.26 min: shorter than getting paged and logging in</text></g>
</svg>
<figcaption id="nines-caption">Yearly downtime budget, linear scale. Each nine divides the budget by ten.</figcaption>
</figure>

Two rules do most of the work.

**In series, availabilities multiply.** If a request needs the load balancer, the nodes, the database and the message broker, and each is 99.99%, the path is 0.9999⁴ ≈ 99.96%: about 3.5 hours a year. That's why one region can't get there: everything inside it is in series, and the region itself is a failure domain. The AKS reliability guide says it plainly: AKS clusters are single-region resources, and if the region is unavailable, so is the cluster. (The AKS Standard tier SLA is 99.95% for the API server with zones, and it covers the control plane, not your pods.)

**In parallel, unavailabilities multiply.** Two independent regions at 99.96% each give 1 − (0.0004)² = 99.99998%, about 5 seconds a year. On paper, five nines with room to spare.

That paper number rests on two assumptions that are both false in practice:

- **Failures are independent.** They aren't when both regions run the same release, the same configuration, the same certificate that expires at the same minute, or the same global dependencies (DNS, identity, the edge). A bad change pushed to both regions at once is one failure, not two.
- **Failover is instant.** It isn't. While health probes notice a region is down and traffic moves, the requests sent there fail. If detection and shift take three minutes and the broken region carried half the traffic, that event cost the equivalent of 1.5 minutes of full downtime. Three of those a year and most of the five-nines budget is gone, with the design working exactly as intended.

Then there's the layer in front: the global router is in series with both regions, and Azure Front Door's SLA is 99.99%. Multiply that in and SLA arithmetic says you can't beat four nines. That's where I stop treating SLAs as a forecast: an SLA is the level below which the provider pays credits, not a prediction. The Well-Architected Framework says the workload's SLO should state the business target, "not just a composite of those dependencies". Five nines is an objective you engineer for and measure on your own requests; the SLA product shows you where the risks are.

## Two active regions, each able to carry everything

The shape that can get there is active-active in at least two regions, with a global entry point that sends each request to a healthy region.

<figure class="flow" data-reveal aria-label="Clients reach Azure Front Door, which routes to two active regions with three zones each; both regions use a ledger database with a quorum across three regions and a mirrored event stream">
<div class="flow-row">
<div class="flow-node">Clients<small>payment API calls</small></div>
<div class="flow-edge" aria-hidden="true"><i></i></div>
<div class="flow-node is-accent">Azure Front Door<small>health probes · latency routing</small></div>
<div class="flow-edge" aria-hidden="true"><i></i></div>
<div class="flow-col">
<div class="flow-node">Region A · 3 zones<small>AKS · sized for 100% of peak</small></div>
<div class="flow-node">Region B · 3 zones<small>AKS · sized for 100% of peak</small></div>
</div>
<div class="flow-edge" aria-hidden="true"><i></i><em>replicated</em></div>
<div class="flow-col">
<div class="flow-node">Ledger database<small>one writer · quorum over 3 regions</small></div>
<div class="flow-node is-dashed">Event stream<small>mirrored · idempotent consumers</small></div>
</div>
</div>
<figcaption>Both regions serve traffic all the time. Losing either one is a capacity event the other absorbs, not a recovery project.</figcaption>
</figure>

Three details decide whether it works.

**Each region is sized for the whole load.** This is N+1 at the region level. With two regions, each runs at no more than 50% of capacity at peak; with three, about 67%. The Well-Architected guidance calls this "active-active overprovisioned", as opposed to "active-active at capacity", where you scale up after the failure and accept degradation meanwhile. I don't want five nines to depend on scaling up during a regional outage, when everyone else in the surviving region may be doing the same. On-demand capacity reservations can guarantee VM capacity in a region or zone, and AKS node pools can use them.

**Active-active, not active-passive.** A passive region is one you hope works; an active one proves it on every request. Failover becomes "stop sending traffic to A", the fastest thing a router can do, not "start B".

**Routing at the edge.** Front Door probes each region's origin and stops sending traffic to an unhealthy one, so detection and failover happen outside the failing region. Probe design and timings are in [regional failover with Azure Front Door](/devlog/azure-front-door-regional-failover). If the edge itself is a risk you can't accept, Azure's guidance describes a second ingress path behind Traffic Manager, and warns that the complexity can make availability worse.

## Inside each region: three zones

Region-level redundancy doesn't replace zone-level redundancy; it sits on top of it. A zone failure should never escalate into a region failover, because a region failover always costs something.

- **AKS node pools across three availability zones**, with enough headroom that losing one zone leaves two thirds of the capacity able to serve the region's full share.
- **Zone-redundant dependencies.** State in the cluster on Azure Disks should use zone-redundant storage (ZRS); a locally redundant disk is pinned to one zone. Managed services (database, cache, broker, load balancer) go in their zone-redundant configurations.
- **Pods spread across zones and protected from voluntary disruptions.** Covered already: [topology spread constraints](/devlog/pod-anti-affinity-vs-topology-spread-constraints), [PodDisruptionBudgets](/devlog/poddisruptionbudget) and [graceful termination](/devlog/graceful-termination), so normal cluster churn drops nothing.

None of this gets you to five nines alone. It makes the common failures (a node, a zone, an upgrade) cost nothing, so the budget is left for the rare ones.

## No human in the loop

Five minutes a year is less time than it takes me to notice a page, get to a laptop, connect, sign in and open a dashboard, before I've diagnosed anything. The Google SRE book puts it in three words: "Humans add latency." So every failover in the request path has to be automatic, and humans are there to fix the cause afterwards.

That sounds obvious until you read the failover defaults of managed data services:

- **Azure SQL failover groups** with the Microsoft-managed policy wait for a grace period that can't be set below one hour, and the documentation recommends the customer-managed policy instead.
- **Azure Cosmos DB** single-write-region accounts with service-managed failover: Microsoft's own guidance says declaring the outage and failing over can take one hour or more, and recommends a forced failover (an offline region operation) for faster recovery.
- **Confluent Cloud Cluster Linking** with manual switchover: the RTO "depends on your tooling and failover procedures".

None of these is a flaw. Failing over a database too eagerly loses data, so providers are conservative and leave the fast path to you. For five nines that means automation that watches the same signals as your SLO, decides from outside the region that the region is gone, and triggers each dependency's documented failover in a known order, with guard rails: a minimum interval between failovers and a health check on the target, so a flapping probe can't bounce the platform back and forth. Coming back is a different decision with different risks; [fail over fast, fail back slow](/devlog/fail-over-fast-fail-back-slow) covers it.

## The data layer is the hard part

Stateless services are easy to run in two places. Money isn't. Two questions have to be answered with the business, in writing, before any technology is chosen.

**How much data may we lose when a region dies?** That's the RPO. Cross-region replication is usually asynchronous, so it's rarely zero by default. Cosmos DB documents an RPO of under 15 minutes for session, consistent prefix and eventual consistency across regions, and zero only with strong consistency. Confluent says Cluster Linking's RPO is the mirroring lag, and that zero RPO needs synchronous replication, which Confluent Cloud doesn't support. For a ledger I'd expect "no acknowledged payment may be lost", and the design has to make that true.

**Who is allowed to write?** There are two families:

- **One writer, with fencing.** Exactly one primary accepts writes; replicas follow. Safety comes from a majority quorum: a primary that loses contact with the majority steps down, so two regions can never both write. The catch: no single region may hold a majority of voters. MongoDB Atlas recommends five nodes over three regions (2+2+1) for automatic failover in a regional outage, and says that with only two regions, losing the majority region needs an operator. With write concern `majority`, an acknowledged write is on at least three of the five nodes, which in a 2+2+1 layout means at least two regions: lose any region and the write survives. The price is cross-region latency on every write.
- **Many writers, with conflicts.** Cosmos DB with multiple write regions accepts writes in every region, so there's no write failover, and Microsoft quotes up to 99.999% availability for multi-write accounts. But strong consistency isn't supported with multiple write regions, and concurrent updates to one item are resolved by policy, last-writer-wins on the timestamp by default. Fine for a session, wrong for a balance.

For the payments example I'd keep the ledger single-writer with a three-region quorum, and use multi-writer storage only for data where a merge is harmless.

**The stream has the same problem.** With Cluster Linking, mirror topics are read-only, offset-preserving copies until you promote or fail them over, which is the fencing. Consumer offsets are synced periodically (every 30 seconds by default), so after a failover consumers can process some messages a second time. Every consumer has to be idempotent anyway.

**Idempotency keys make retries safe.** A client that times out doesn't know whether the payment went through, so it retries, and during a failover the retry lands in the other region. The client sends a key that identifies the operation (Stripe's API is a good public reference: the first result is saved and returned for repeats). The server stores the key and result in the same transaction as the payment, and a repeat gets the stored result instead of a second charge. The subtle part: the key store must be as consistent as the ledger. If region B checks a cache that region A's write hasn't reached yet, B charges again. Keep the keys with the ledger, behind the same single writer, and pass the key on to the payment provider so their side deduplicates too.

## Most outages are changes

Google's SRE book says roughly 70% of outages are due to changes in a live system. At five nines one bad deploy that reaches everyone for five minutes spends the whole year, so changes need the same treatment as failures: small blast radius and automatic recovery.

- **Progressive delivery with automatic rollback** on the SLO signal: a canary takes a small share of real traffic, its error rate and latency are compared with stable, and it's rolled back without a human if they're worse. The requirements are in [canary deployments, part 1](/devlog/canary-deployments-part-1) and the implementation in [part 2 with Argo Rollouts](/devlog/canary-deployments-argo-rollouts-part-2).
- **One region at a time.** Roll out to region A, let it bake, then region B. That stops a bad change becoming the correlated failure that takes out both "independent" regions. Infrastructure and configuration go through the same pipeline.
- **Feature flags** to separate deploying code from turning behaviour on, so the fastest rollback is a flag, not a redeploy.
- **An error budget policy that freezes risky changes** when the budget is spent. At five nines the 30-day budget is 26 seconds, or 1 failed request in 100,000; at a hypothetical 100 requests a second that's about 2,600 failed requests a month. The mechanics of SLOs, burn-rate alerts and budget policies are in [SRE without the buzzwords](/devlog/sre-slos-error-budgets-and-incidents).

## Prove it under load

A design that has never lost a region has a theoretical availability. The number worth reporting is the one measured while a region fails under real traffic. The experiment I'd run, first in a production-like environment and later in production with an abort button:

1. **Run sustained load** across both regions at peak level, with the test client measuring every request.
2. **Take a region away.** Azure Chaos Studio can block traffic with network security group rules, shut down compute by availability zone, deny Key Vault access, fail over a Cosmos DB account and inject Chaos Mesh faults into AKS. Cutting a whole region's network off is the closest thing to a real regional outage.
3. **Measure what users saw**, not what the dashboards said: failed requests, the time from fault to Front Door moving traffic, the time until error rates returned to normal, the replication lag at the moment of the cut (your real RPO), and the number of duplicate charges, which must be zero.
4. **Compare with the budget.** If losing a region costs the equivalent of 90 seconds of full downtime, the design can afford about three such events a year. Decide whether that matches how often you expect them.

Repeat it after every significant change to routing, data or failover automation: those parts rot silently.

## The short version

- Five nines is 5.26 minutes a year. Series dependencies multiply down; one region can't get there.
- Parallel regions multiply unavailability on paper; correlated failures and failover time spend the real budget.
- At least two active regions, each sized for 100% of peak, three zones each, behind a global router.
- Automate every failover in the request path; managed defaults can take an hour.
- Agree the RPO, keep money single-writer with a three-region quorum, make writes and consumers idempotent.
- Canary with automatic rollback, one region at a time, and freeze risk when the budget is spent.
- Fail a region under load and measure what users saw.

## Further reading

- [Well-Architected: recommendations for defining reliability targets](https://learn.microsoft.com/en-us/azure/well-architected/reliability/metrics) (composite SLOs, multi-region targets)
- [Well-Architected: recommendations for highly available multi-region design](https://learn.microsoft.com/en-us/azure/well-architected/reliability/highly-available-multi-region-design)
- [Reliability in Azure Virtual Machines](https://learn.microsoft.com/en-us/azure/reliability/reliability-virtual-machines) and [SLAs for online services](https://www.microsoft.com/licensing/docs/view/Service-Level-Agreements-SLA-for-Online-Services)
- [AKS Free, Standard and Premium pricing tiers](https://learn.microsoft.com/en-us/azure/aks/free-standard-pricing-tiers) and [reliability in AKS](https://learn.microsoft.com/en-us/azure/reliability/reliability-aks)
- [Global routing redundancy for mission-critical web applications](https://learn.microsoft.com/en-us/azure/architecture/guide/networking/global-web-applications/overview)
- [On-demand capacity reservation](https://learn.microsoft.com/en-us/azure/virtual-machines/capacity-reservation-overview)
- [Azure SQL Database failover groups](https://learn.microsoft.com/en-us/azure/azure-sql/database/failover-group-sql-db)
- [Reliability in Azure Cosmos DB for NoSQL](https://learn.microsoft.com/en-us/azure/reliability/reliability-cosmos-db-nosql), [disaster recovery guidance](https://learn.microsoft.com/en-us/azure/cosmos-db/disaster-recovery-guidance) and [conflict resolution policies](https://learn.microsoft.com/en-us/azure/cosmos-db/conflict-resolution-policies)
- [Confluent Cloud: disaster recovery and failover with Cluster Linking](https://docs.confluent.io/cloud/current/multi-cloud/cluster-linking/dr-failover.html) and [mirror topics](https://docs.confluent.io/cloud/current/multi-cloud/cluster-linking/mirror-topics-cc.html)
- [MongoDB Atlas: multi-region deployment paradigm](https://www.mongodb.com/docs/atlas/architecture/current/deployment-paradigms/multi-region/)
- [Stripe API: idempotent requests](https://docs.stripe.com/api/idempotent_requests)
- [Azure Chaos Studio fault library](https://learn.microsoft.com/en-us/azure/chaos-studio/chaos-studio-fault-library)
- [Google SRE book: introduction](https://sre.google/sre-book/introduction/)
