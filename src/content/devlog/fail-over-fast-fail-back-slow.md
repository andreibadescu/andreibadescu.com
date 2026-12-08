---
title: 'Fail over fast, fail back slow, and why a passing health probe lies'
description: 'Stopping a two-region service from flapping: asymmetric hysteresis, a hold-down controller when the load balancer has no switch for it, shallow vs deep health checks and synthetic transactions.'
date: 2026-12-08
tags: ['Reliability', 'SRE', 'Azure', 'Kubernetes']
quiz:
  - q: "Why doesn't \"fail over after three failed probes\" stop flapping?"
    options:
      - "Three is too many"
      - "The same short threshold also decides when traffic comes back, so a flaky region still bounces in and out"
      - "Probes can't count failures"
      - "Global load balancers ignore thresholds"
    answer: 1
    why: "A symmetric threshold only slows each switch down. Failback needs a much longer, separate condition."
  - q: "The shared database goes down. What should the liveness probe do?"
    options:
      - "Keep passing: it only checks that the process can respond"
      - "Fail, so the kubelet restarts every pod"
      - "Fail only on the primary region"
      - "Return 301"
    answer: 0
    why: "Restarting pods doesn't fix a shared dependency. It restarts the whole fleet at once and adds back-off delays to the recovery."
  - q: "Both regions fail on the same third-party dependency. What should the controller do?"
    options:
      - "Fail over to whichever region failed last"
      - "Alternate regions every minute"
      - "Hold the current state and alert a human"
      - "Hold down both regions"
    answer: 2
    why: "Moving traffic can't help when every target is broken the same way; it only adds the cost of switching."
---

The fast way to lose availability in a two-region setup isn't a slow failover. It's traffic bouncing between regions every few minutes because the global load balancer believes a health probe that only checks the top of the stack. My rule: **fail over fast, fail back slow, and don't trust a 200 until something has checked the layers underneath it.** If your load balancer has no built-in switch for that asymmetry, you can build it yourself by controlling what the load balancer's probe sees.

The running example in this post is a hypothetical payments API in two regions, West Europe (primary) and North Europe, behind Azure Front Door with priority routing. The ideas apply to any global load balancer that routes on health probes.

## Flapping, and why symmetric thresholds don't stop it

Flapping is a target going healthy, unhealthy, healthy again, with traffic following every change. It's an old problem: BGP route flap damping ([RFC 2439](https://www.rfc-editor.org/rfc/rfc2439)) exists because routes that keep changing overload the routers processing them.

The usual first answer is "only fail over after three failed probes". That's a threshold, and it helps against a single dropped probe. But it's symmetric: the same short window that decides when a region leaves also decides when it comes back. Front Door, for example, looks at the last *n* probe results and calls an origin healthy if at least *x* of them succeeded. The docs' example is a 30-second interval, a sample size of 5 and 3 successes required, so a window of about two and a half minutes. A region that fails for two minutes, recovers for two, and fails again moves traffic every time. With priority routing, Front Door sends traffic back to the higher-priority origin as soon as it counts as healthy again. A longer threshold makes each switch slower; it doesn't make the region stable, and it doesn't prove the region is actually working.

Each switch costs something, even when both regions are fine:

- **Cold caches.** The region taking over has cold application caches and connection pools, so latency goes up and the database behind it takes the misses.
- **Connection storms.** Every client reconnects at once: TLS handshakes, new database connections, maybe an autoscaler that hasn't caught up yet.
- **In-flight requests.** Requests on the old path can fail or time out mid-way. For a payments API that means retries, and retries need idempotency keys or you charge twice.
- **Data-layer state.** If the switch also moves database writes, you're dealing with replication lag, possible lost writes and a primary that needs reseeding. That's the expensive one.

So a flapping service can be down less often than a stable one and still be worse to use.

## Asymmetric hysteresis: a short trigger out, a long one back

Hysteresis means the condition to change state depends on the current state. Applied here:

- **Failing over**: quick. A few consecutive failures, tens of seconds. When the primary is broken, every second costs users.
- **Failing back**: slow. Only after **sustained** health, for example 15 minutes of continuous successful checks. **Any failure resets the timer.** A region that passes for 14 minutes and fails once starts again from zero.
- **Hold-down**: after a region has been failed out, it stays out for at least that window, whatever its probe says.

<figure class="flow" data-reveal aria-label="A region in service is held down after two failed synthetic checks; it returns to service only after fifteen minutes of continuous success with replicas caught up, and any failure restarts the timer">
<div class="flow-row">
<div class="flow-node is-accent">In service<small>probe returns 200</small></div>
<div class="flow-edge" aria-hidden="true"><i></i><em>2 fails</em></div>
<div class="flow-node is-dashed">Held down<small>probe returns 503 · timer at zero</small></div>
<div class="flow-edge" aria-hidden="true"><i></i><em>checks pass</em></div>
<div class="flow-node is-dashed">Proving itself<small>any failure → timer back to zero</small></div>
<div class="flow-edge" aria-hidden="true"><i></i><em>15 min clean</em></div>
<div class="flow-node is-accent">In service<small>replicas caught up · 200 again</small></div>
</div>
<figcaption>Leaving takes seconds; coming back takes a clean run of minutes.</figcaption>
</figure>

Kubernetes has a small version of this built in: a readiness probe's `successThreshold` can be higher than 1, so a pod has to pass several times in a row before it gets traffic back, while `failureThreshold` takes it out. (For liveness and startup probes `successThreshold` must be 1.) The idea is the same at the regional level, with a much longer window.

## Building it when there's no built-in switch

Assume the global load balancer gives you nothing beyond "probe this path, route to origins that return 200". You can't change how it decides, but you control what it sees.

1. **Each region serves a region health endpoint**, say `/healthz/region`, and the load balancer probes that. It returns 503 if the region's own deep checks fail, or if a hold-down flag is set for the region.
2. **A small controller runs outside both regions.** It runs synthetic transactions against each region directly (by its regional hostname, bypassing the load balancer), sets the hold-down flag when a region fails, and clears it only after sustained success.
3. **The flag lives in a store outside both regions**, and the controller writes its state there before acting, so a restart can't clear a hold-down early.

Failover doesn't depend on the controller: if the region's deep checks fail or the region doesn't answer at all, the probe fails and the load balancer moves traffic on its own. The controller's job is only to stop the region coming back too soon, so its checks should be at least as frequent, and its failure threshold no longer, than the load balancer's. Otherwise a short blip can move traffic out and back before the flag lands.

It also fails safe. If the controller dies, the flag stays as it was: a held-down region stays out, the healthy region keeps serving, and failback waits for the controller or a person. If the region can't read the store, it keeps the last value it read; a health pod that has never read a value starts as held. Alert on the controller's heartbeat so a dead controller doesn't go unnoticed for days.

The region health endpoint, as a sketch in Go:

```go
// Sketch: the path the global load balancer probes.
func regionHealth(w http.ResponseWriter, r *http.Request) {
	if holdDown.Load() { // refreshed from the flag store every few seconds; starts true
		http.Error(w, "held down", http.StatusServiceUnavailable)
		return
	}
	if !deps.Ready() { // cached result of this region's own database and queue checks, short timeouts
		http.Error(w, "dependency failing", http.StatusServiceUnavailable)
		return
	}
	w.WriteHeader(http.StatusOK)
}
```

It returns a status code and nothing else: dependency details don't belong on an unauthenticated path.

And the controller, as a sketch in Python. It's the decision logic only, without leader election, retries or the store client:

```python
# Sketch, not production code: hold-down logic for two regions.
FAIL_AFTER = 2         # consecutive failed synthetic checks before holding down
CLEAN_FOR = 15 * 60    # seconds of continuous success before failback
INTERVAL = 10          # seconds between checks

def tick(store, regions, now):
    results = {r: synthetic_payment(r) for r in regions}  # end to end, per region
    for r in regions:
        s = store.load(r)  # persisted: held, fails, clean_since
        others_ok = all(results[o].ok for o in regions if o != r)
        if results[r].ok:
            s.fails = 0
            s.clean_since = s.clean_since or now
        else:
            s.fails += 1
            s.clean_since = None  # any failure resets the timer
        if not s.held and s.fails >= FAIL_AFTER and others_ok:
            s.held = True   # fail over fast, but only if the other region works
        elif s.held and results[r].ok and not others_ok:
            s.held = False  # never keep out the only region that works
            alert(f"{r} released early: other region failing")
        elif s.held and s.clean_since and now - s.clean_since >= CLEAN_FOR and replicas_caught_up(r):
            s.held = False  # fail back slow
        store.save(r, s)    # persist before the regions read it
    if not any(res.ok for res in results.values()):
        alert("all regions failing: holding current state")
```

Two details matter here. First, the controller checks the **target** before moving traffic to it: it never holds down a region unless the other one is passing its own end-to-end checks, and it only releases a region after that region has proved itself. Second, it never holds down every region. That matters with Front Door: if every origin in a group fails its probes, Front Door treats them all as unhealthy and spreads traffic round robin across all of them. A held-down region would get traffic anyway.

When I want to look at what the load balancer sees, I probe each region directly:

```console
$ curl -sS -o /dev/null -w '%{http_code}\n' https://weu.payments.example.com/healthz/region
$ curl -sS -o /dev/null -w '%{http_code}\n' https://neu.payments.example.com/healthz/region
```

The exact Front Door settings for this setup (priority, sample size, probe interval and method) are in [Azure Front Door regional failover](/devlog/azure-front-door-regional-failover).

## A passing probe tells you about one layer

The other weak answer is "there's always a healthy region in the pool". That assumes the probe tells the truth. A 200 from the top layer says the process behind that path answered. It says nothing about the layers below unless something checked them.

### Liveness stays shallow

A liveness probe answers one question: is this process stuck in a way that a restart would fix? A deadlock, for example. It must not check the database.

Here's why. If liveness calls a shared database and the database goes down, every pod fails liveness at the same time and the kubelet restarts all of them. Restarting doesn't fix the database. Instead, the containers go into restart back-off (10s, 20s, 40s and so on, capped at five minutes by default), so when the database comes back the pods are still waiting out their back-off. Then they all start at once, warm up and open new connections together against a database that has only just recovered. The Kubernetes docs warn that incorrect liveness probes can cause cascading failures. The probe turned a dependency outage into an application outage that lasts longer.

### Readiness and regional health are deep

Readiness answers a different question: can this pod do useful work right now? The Kubernetes docs suggest exactly this split: liveness passes when the app itself is healthy, readiness also checks the back-end services it needs. A failed readiness probe removes the pod from its Services' EndpointSlices without restarting it, so it rejoins as soon as the dependency is back.

```yaml
startupProbe:
  httpGet:
    path: /healthz/live
    port: 8080
  periodSeconds: 5
  failureThreshold: 30
livenessProbe:
  httpGet:
    path: /healthz/live    # process responds, no dependencies
    port: 8080
  periodSeconds: 10
  failureThreshold: 6
readinessProbe:
  httpGet:
    path: /healthz/ready   # database, queue, required config
    port: 8080
  periodSeconds: 5
  failureThreshold: 2
  successThreshold: 3
```

Keep deep checks honest about which dependencies are required. If an optional dependency (a recommendations service, say) takes every pod out of rotation, the health check has caused the outage. Bound each dependency check with a short timeout, and cache the result rather than running a database query on every probe. The AWS Builders' Library goes further: there, fast-acting load balancer checks stay local, and slower central systems act on dependency checks. That's the same split as the hold-down controller.

### Synthetic transactions, end to end

Each probe checks one layer. To know the whole path works, send a real request down it. For the payments API, that's a test payment that charges no one: a dedicated test merchant and test card, handled by the provider's test mode or a stub at the edge of your system, flagged as synthetic. It goes in through the regional ingress, through the API and the services behind it, onto the queue, through the worker and into the database, and the check reads the result back. The Azure health endpoint monitoring pattern gives the rules for checks like this: isolated test accounts and data, no real-world side effects, clean up afterwards. Also keep synthetic traffic out of your business metrics.

This is the black-box monitoring the Google SRE book describes: it tests what users experience, and it works without real traffic, which is exactly the situation of a held-down region.

Combine it with real traffic. For a region serving users, the success rate of real requests (the SLI behind your SLO) is the best signal there is, and it covers the paths your synthetic check doesn't. Use both: synthetics for the region with no traffic and for quiet hours, real traffic for everything else. I wrote about choosing those SLIs in [SRE without the buzzwords](/devlog/sre-slos-error-budgets-and-incidents) and about the signals in [observability in practice](/devlog/observability-in-practice).

## When switching regions won't help

Sometimes both regions fail for the same reason: the shared payment processor is down, a global identity provider is failing, a bad configuration was rolled out to both regions, or both depend on the same database writer. Failing over then only adds the cost of switching to an outage that is still going on.

The controller sketch handles this with `others_ok`: it never moves traffic towards a region that is failing too, and when every region fails it keeps the current state and alerts a human. Holding still is the right move. For the same reason, keep dependencies both regions share out of `/healthz/region`, or both probes fail together and Front Door falls back to round robin. Watch those dependencies with alerts instead. The fix is somewhere else: a rollback, a feature flag, a degraded mode that queues payments for later. Working out how much of that shared risk you're carrying is the point of [five nines on a four-nines cloud](/devlog/five-nines-on-a-four-nines-cloud).

## Traffic failback is not data failback

Moving requests back to West Europe and moving the database writer back are two separate decisions, and only the first one should be automatic.

Say the outage forced the database writer over to North Europe. When West Europe recovers, its old database may have writes that never replicated, or it may need reseeding as a secondary. Traffic can return to West Europe while the writer stays in North Europe, at the cost of cross-region write latency. The controller sketch gates traffic failback on `replicas_caught_up`, so West Europe doesn't serve stale reads from a lagging replica.

Moving the writer back is a planned change: check replication health and lag, choose a quiet window, then use the database's planned failover, which synchronises before switching roles. With an Azure SQL failover group, for example, you run this against the server that should become primary again:

```console
$ az sql failover-group set-primary --name payments-fg --resource-group payments-weu-rg --server payments-sql-weu
```

Without `--allow-data-loss` that's a planned failover: the databases are synchronised before the roles switch, so no data is lost. A forced failover can lose data, which is fine for getting out of a dead region and not something to run because a dashboard went green. Azure's Well-Architected guidance says the same: automate failover, manage failback through a controlled process.

## The short version

- Symmetric thresholds slow switching down; they don't stop flapping. Fail over after a few failures, fail back after sustained health, and reset the timer on any failure.
- Without a built-in switch, control what the load balancer sees: the region health endpoint returns 503 while a hold-down flag is set.
- Run the controller outside both regions, persist its state, and make it fail safe: if it dies, the healthy region keeps serving and failback waits.
- Check the target before moving traffic to it, and never hold down the last working region.
- Liveness stays shallow; readiness and regional health go deep. A 200 from the top layer says nothing about the layers below it, so add end-to-end synthetic transactions and watch real-traffic success rate.
- When both regions fail on the same dependency, hold and alert.
- Traffic failback is automatic; moving the database writer back is a planned change, gated on replication health.

If you're draining pods during all this, [graceful termination](/devlog/graceful-termination) covers the shutdown side, and [the two-layer load balancer architecture](/devlog/two-layer-load-balancer-architecture) covers the health checks inside each region.

## Further reading

- [Liveness, readiness and startup probes](https://kubernetes.io/docs/concepts/configuration/liveness-readiness-startup-probes/) and [configuring them](https://kubernetes.io/docs/tasks/configure-pod-container/configure-liveness-readiness-startup-probes/), Kubernetes docs
- [Pod lifecycle: container restart back-off](https://kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/), Kubernetes docs
- [Health probes](https://learn.microsoft.com/en-us/azure/frontdoor/health-probes), [origins and origin groups](https://learn.microsoft.com/en-us/azure/frontdoor/origin) and [traffic routing methods](https://learn.microsoft.com/en-us/azure/frontdoor/routing-methods), Azure Front Door docs
- [Health Endpoint Monitoring pattern](https://learn.microsoft.com/en-us/azure/architecture/patterns/health-endpoint-monitoring), Azure Architecture Center
- [Failover and failback](https://learn.microsoft.com/en-us/azure/reliability/concept-failover-failback), Azure reliability docs
- [Develop a disaster recovery plan for multi-region deployments](https://learn.microsoft.com/en-us/azure/well-architected/design-guides/disaster-recovery), Azure Well-Architected Framework
- [Disaster recovery guidance for Azure SQL Database](https://learn.microsoft.com/en-us/azure/azure-sql/database/disaster-recovery-guidance) and [`az sql failover-group`](https://learn.microsoft.com/en-us/cli/azure/sql/failover-group)
- [Implementing health checks](https://aws.amazon.com/builders-library/implementing-health-checks/), Amazon Builders' Library
- [Monitoring distributed systems](https://sre.google/sre-book/monitoring-distributed-systems/), Google SRE book
- [RFC 2439: BGP route flap damping](https://www.rfc-editor.org/rfc/rfc2439)
