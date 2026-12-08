---
title: 'Regional failover with Azure Front Door, setting by setting'
description: 'Fail over between regions at the edge, not in the app. Every Front Door probe and load-balancing setting, the arithmetic for how fast a region goes down and comes back, and the metrics that prove it worked.'
date: 2026-12-08
tags: ['Azure', 'Networking', 'Reliability', 'Cloud']
quiz:
  - q: "With sample_size 4 and successful_samples_required 3, how many failed probes in a row take an origin out?"
    options:
      - "1"
      - "2"
      - "3"
      - "4"
    answer: 1
    why: "Healthy means at least 3 of the last 4 probes passed. After 2 failures only 2 of 4 can pass, so the origin is out."
  - q: "What does Front Door do when every origin in the group fails its health probes?"
    options:
      - "Returns 503 to every client"
      - "Keeps sending traffic to the last healthy origin"
      - "Treats them all as unhealthy and round-robins across all of them"
      - "Fails over to another origin group"
    answer: 2
    why: "With no healthy origin left, Front Door routes round robin across all of them until one recovers. A probe that fails everywhere disables your failover."
  - q: "Which probe response counts as healthy?"
    options:
      - "Any 2xx"
      - "Any 2xx or 3xx"
      - "Anything except 5xx"
      - "Only 200 OK"
    answer: 3
    why: "Front Door counts any status other than 200, or no valid HTTP response, as a failed probe. A 204, a redirect or a 401 all fail."
---

How do you fail over from one region to another? At the edge, not in the app. The app in each region should not know or care where it runs; something in front of both regions decides where each request goes. On Azure that's usually Front Door, and the failover is only as good as six or seven settings on one origin group. "We'd watch the success rate and p99 latency" names good signals, but Front Door doesn't read your dashboards. It reads health probes, and it decides with the probe path, method and interval, the sample size, the successful samples required and the latency sensitivity. This post goes through each one, with the arithmetic for how long a region takes to go out and to come back.

Everything here is Front Door Standard and Premium (`Microsoft.Cdn/profiles`). The running example is a payments API deployed in West Europe and North Europe.

## The shape: one origin group, one origin per region

<figure class="flow" data-reveal aria-label="Clients connect to Azure Front Door, which probes and forwards requests to the ingress of two regions: West Europe at priority 1 and North Europe at priority 2">
<div class="flow-row">
<div class="flow-node">Clients<small>apps · browsers</small></div>
<div class="flow-edge" aria-hidden="true"><i></i><em>HTTPS</em></div>
<div class="flow-node is-accent">Azure Front Door<small>edge POPs · WAF · one origin group</small></div>
<div class="flow-edge" aria-hidden="true"><i></i><em>probes</em></div>
<div class="flow-col">
<div class="flow-node">West Europe ingress<small>origin · priority 1</small></div>
<div class="flow-node is-dashed">North Europe ingress<small>origin · priority 2</small></div>
</div>
</div>
<figcaption>Front Door owns the decision. Each region only has to say honestly whether it can serve.</figcaption>
</figure>

Each origin is the front door of one region: an Application Gateway, or a public load balancer in front of the cluster's L7 proxies ([the two-layer setup](/devlog/two-layer-load-balancer-architecture)). Microsoft is explicit that an origin is the endpoint for your application, not your database or storage tier.

For each request, Front Door narrows the origins down in a fixed order:

1. Origins that are enabled and healthy.
2. Of those, the ones with the best priority (1 to 5, lower wins).
3. Of those, the ones within the latency sensitivity band of the fastest, as measured from the edge location that received the request.
4. Among what's left, traffic is split by weight (1 to 1,000).

That gives two shapes:

- **Active-passive**: West Europe at priority 1, North Europe at priority 2. All traffic goes to West Europe while it's healthy; North Europe only gets traffic when no priority-1 origin is healthy.
- **Active-active**: both at priority 1, and latency sensitivity plus weights decide the split.

Why at the edge? Front Door is a reverse proxy at its points of presence, so moving traffic is a routing decision on the next request, not a DNS change. Traffic Manager, the DNS-based alternative, stops returning an unhealthy endpoint, but its own docs warn that earlier DNS answers may still be cached by resolvers and clients, which keep using the dead endpoint. Front Door also retries a request on another eligible origin, best effort, if it can't open a TCP connection, even before the probes have noticed.

What Front Door moves is requests. It doesn't move your data. If West Europe holds the primary database, sending traffic to North Europe is the easy half; promoting the replica there is a separate decision with its own gate, which I cover in [five nines on a four-nines cloud](/devlog/five-nines-on-a-four-nines-cloud).

## Health probes, setting by setting

Every Front Door edge location probes every origin on its own. Four settings on the origin group control it.

**Path.** One path for all origins in the group, and it is case sensitive. Don't use `/`, even though Terraform defaults to it. Give each region a dedicated endpoint such as `/healthz/region` that answers one question: can this region serve the API right now? More on what it should check below.

**Protocol.** `Http` or `Https`. Probes use the same ports as the client traffic and you can't override them. I use HTTPS, so the probe goes through the same TLS path as real requests. A gRPC probe type is in preview for gRPC origins.

**Method.** `HEAD` or `GET`. HEAD is the default for new profiles and the one Microsoft recommends, because there's no body to generate or send. Either way, **only 200 OK is healthy**. Any other status, including a 204, a redirect or a 401, or no valid HTTP response at all, counts as a failure. Front Door also uses the probe to measure latency, timed from just before it sends the request to the last byte of the response, on a new TCP connection each time.

**Interval.** 1 to 255 seconds. A shorter interval means faster detection, and more probe traffic, multiplied by every edge location. Microsoft's estimate: at 30 seconds, each origin gets about two probes per minute per edge location, so around 200 a minute with 100 locations. At 10 seconds that's three times as many. Front Door probes less often from locations that don't receive real traffic, and an origin in several origin groups is probed at the shortest interval among them. The probes carry `User-Agent: Edge Health Probe`, which is useful for keeping them out of rate limits and request dashboards.

## Load-balancing settings: where the damping lives

Three more settings on the origin group decide what the probe results mean.

- **Sample size** (`sample_size`, call it *n*): how many recent probe results Front Door looks at.
- **Successful samples required** (`successful_samples_required`, *x*): how many of those must have passed for the origin to count as healthy.
- **Latency sensitivity** (`additional_latency_in_milliseconds`): how much slower than the fastest origin another one can be and still get traffic.

The health rule is simple: **an origin is healthy if at least *x* of its last *n* probes passed**. Microsoft's example: a 30-second interval, *n* = 5 and *x* = 3 means looking at the last five probes, about 150 seconds, and needing three of them to pass.

From that rule you can work out both directions for a region that fails hard and stays down:

- **Going out**: it takes *n* − *x* + 1 consecutive failures. The first failing probe arrives up to one interval after the breakage, so the region is out after (*n* − *x*) to (*n* − *x* + 1) intervals.
- **Coming back**: starting from all failures, it needs *x* passes, so (*x* − 1) to *x* intervals after it is really fixed.
- **Blips**: up to *n* − *x* failures inside the window are absorbed. That's the damping.

| Interval | *n* | *x* | Out after | Back after | Blips absorbed |
| --- | --- | --- | --- | --- | --- |
| 30 s | 4 | 3 | 2 failures, 30–60 s | 3 passes, 60–90 s | 1 in 4 |
| 10 s | 4 | 3 | 2 failures, 10–20 s | 3 passes, 20–30 s | 1 in 4 |
| 10 s | 6 | 5 | 2 failures, 10–20 s | 5 passes, 40–50 s | 1 in 6 |

Read those as approximate. Each edge location evaluates its own probes, so the switch rolls across the network rather than happening at one global instant, and the times don't include how long each probe takes to fail. The point of the table is the shape. A larger *x* makes the way back slower without making the way out slower, and that asymmetry is what you want. *n* = *x* is a hair trigger: one failed probe takes the region out. A small *x* compared with *n* keeps a half-broken region in rotation for a long time.

The origin group also has `trafficRestorationTimeToHealedOrNewEndpointsInMinutes` (Terraform: `restore_traffic_time_to_healed_or_new_endpoint_in_minutes`). It sounds like the fail-back hold-down you want, but both the ARM reference and the provider docs say it isn't used yet. So with priorities, fail-back is automatic as soon as the primary collects *x* passes. If you want a longer hold-down, it has to live in the health endpoint or in a runbook. [Fail over fast, fail back slow](/devlog/fail-over-fast-fail-back-slow) goes into hold-downs and flapping in depth.

**Latency sensitivity** only matters between origins with the same priority. At 0 ms every edge location sends all its traffic to whichever origin it measures as fastest, and weights only apply when latencies are exactly equal. With a band of, say, 50 ms, both regions get traffic by weight from any edge location where they're within 50 ms of each other. In active-active this is what keeps traffic from moving on small latency changes. In active-passive, priorities decide and the band does nothing for failover.

Finally, what happens when **every** origin fails its probes: Front Door treats them all as unhealthy and sends traffic round robin across all of them until one recovers. It won't blackhole you, but it also means a probe that fails everywhere at once (an auth change, a shared dependency) quietly turns failover off.

## Making the probe mean something

The settings only decide how fast Front Door reacts. Whether it reacts to the right thing depends on the health endpoint:

- **Check what this region needs to serve**: the app is up, it can reach its regional dependencies (database connection, cache, secrets) and it isn't overloaded.
- **Leave out what the other region shares.** If the endpoint fails when a global dependency is down, both regions fail together and you're back to round robin across two broken origins.
- **Keep it cheap.** With a 10-second interval it gets hundreds of requests a minute per region. Run the deep checks in the background and let the endpoint return the last result.
- **Return 503 to drain a region on purpose.** Any non-200 counts as a failure, so the endpoint going 503 (before maintenance, or when the region decides it's degraded) takes the region out after *n* − *x* + 1 probes with no Front Door change. In-flight requests still need [graceful termination](/devlog/graceful-termination).

The other lever is the operator's: disabling the origin stops both routing and probes to it.

```console
$ az afd origin update --resource-group rg-edge --profile-name fd-payments --origin-group-name payments-api --origin-name payments-weu --enabled-state Disabled
```

Deep checks, hysteresis and flapping are covered properly in [fail over fast, fail back slow](/devlog/fail-over-fast-fail-back-slow).

## Watching it

During a failover I want to see three things: the region marked down, traffic arriving at the other region, and users getting successful responses again. Front Door's metrics cover all three, split by the right dimensions:

- **Origin Health Percentage** (`OriginHealthPercentage`, by `Origin` and `OriginGroup`): the share of successful probes. The first sign that a region is going.
- **Origin Request Count** (`OriginRequestCount`, by `Origin`, `HttpStatus`, `HttpStatusGroup`): proof that traffic moved, and per-origin error rates. Origin timeouts show up as status `0`.
- **Origin Latency** (`OriginLatency`, by `Origin`): users far from the standby region will see it get slower after failover.
- **Percentage of 5XX** and **Request Count** (by `Endpoint`, `ClientRegion`, `ClientCountry`): what users experienced. There's no `Origin` dimension on these, so per-region errors come from Origin Request Count.

```console
$ az monitor metrics list --resource "$FD_PROFILE_ID" --metrics OriginHealthPercentage --dimension Origin --interval 1m
$ az monitor metrics list --resource "$FD_PROFILE_ID" --metrics OriginRequestCount --dimension Origin HttpStatusGroup --interval 1m
```

Logs need a diagnostic setting; they're off by default. `FrontDoorAccessLog` has every request, with the origin name, the POP and an `ErrorInfo` such as `OriginTimeout` or `OriginConnectionRefused`. `FrontDoorHealthProbeLog` records every *failed* probe with the POP that sent it, the result and the status code, which is how you spot a region failing from some POPs and not others. Requests per origin per minute:

```text
AzureDiagnostics
| where ResourceProvider == "MICROSOFT.CDN" and Category == "FrontDoorAccessLog"
| summarize Requests = count() by bin(TimeGenerated, 1m), originName = originName_s, status = httpStatusCode_s
```

Alerts I'd start with: Origin Health Percentage per origin dropping (warning), Percentage of 5XX on the endpoint above the SLO's budget burn rate (page, see [SLOs and error budgets](/devlog/sre-slos-error-budgets-and-incidents)), and Origin Request Count on the standby rising above zero (notify: a failover happened, and someone has to decide about the data).

## A configuration that does this

Active-passive, HTTPS HEAD probes every 10 seconds, out after two failures and back after five passes (the last row of the table):

```hcl
resource "azurerm_cdn_frontdoor_origin_group" "payments" {
  name                     = "payments-api"
  cdn_frontdoor_profile_id = azurerm_cdn_frontdoor_profile.main.id
  session_affinity_enabled = false # Terraform defaults to true; this API is stateless

  health_probe {
    protocol            = "Https"
    path                = "/healthz/region"
    request_type        = "HEAD"
    interval_in_seconds = 10
  }

  load_balancing {
    sample_size                        = 6
    successful_samples_required        = 5
    additional_latency_in_milliseconds = 50
  }
}

resource "azurerm_cdn_frontdoor_origin" "weu" {
  name                           = "payments-weu"
  cdn_frontdoor_origin_group_id  = azurerm_cdn_frontdoor_origin_group.payments.id
  enabled                        = true
  host_name                      = "payments-weu.example.com"
  origin_host_header             = "payments-weu.example.com"
  certificate_name_check_enabled = true
  priority                       = 1
  weight                         = 1000
}

resource "azurerm_cdn_frontdoor_origin" "neu" {
  name                           = "payments-neu"
  cdn_frontdoor_origin_group_id  = azurerm_cdn_frontdoor_origin_group.payments.id
  enabled                        = true
  host_name                      = "payments-neu.example.com"
  origin_host_header             = "payments-neu.example.com"
  certificate_name_check_enabled = true
  priority                       = 2
  weight                         = 1000
}
```

For active-active, give both origins `priority = 1` and set the weights to the split you want. Microsoft's pages and the Terraform provider give different default weights (50, 1,000 and 500), so I always set them explicitly. The same group settings from the CLI:

```console
$ az afd origin-group update --resource-group rg-edge --profile-name fd-payments --origin-group-name payments-api --probe-path /healthz/region --probe-protocol Https --probe-request-type HEAD --probe-interval-in-seconds 10 --sample-size 6 --successful-samples-required 5 --additional-latency-in-milliseconds 50
```

## Mistakes I look for

- **Probing `/`.** It might redirect (a failure), be expensive, or be answered by something that says nothing about the API.
- **A probe path behind auth.** The 401 fails every region at once, everything is "unhealthy", and Front Door round-robins across all of them. Failover is off and nothing tells you.
- **Wrong case in the probe path.** It's case sensitive.
- **An aggressive interval with a heavy GET endpoint.** Multiply by every edge location before you pick 5 seconds.
- **`sample_size` equal to `successful_samples_required`.** One lost probe takes a region out.
- **Expecting the traffic restoration setting to slow fail-back.** It isn't used.
- **Caching left on for API routes.** Microsoft recommends separate routes for static and dynamic content, with caching disabled on the dynamic ones. A cacheable response with no `Cache-Control` is cached for a random one to three days.
- **Alerting only on the endpoint's 5xx percentage.** It can't tell you which region is failing.
- **WAF in detection mode forever.** Detection is for tuning; Microsoft's guidance is to switch to prevention afterwards, because detection mode provides no protection.
- **A standby that can't take the load.** Priority 2 receives 100% of the traffic the moment priority 1 goes out.

## Further reading

- [Health probes](https://learn.microsoft.com/en-us/azure/frontdoor/health-probes), Microsoft Learn
- [Traffic routing methods to origin](https://learn.microsoft.com/en-us/azure/frontdoor/routing-methods), Microsoft Learn
- [Origins and origin groups](https://learn.microsoft.com/en-us/azure/frontdoor/origin), Microsoft Learn
- [How to configure origins](https://learn.microsoft.com/en-us/azure/frontdoor/how-to-configure-origin), Microsoft Learn
- [Microsoft.Cdn/profiles/originGroups template reference](https://learn.microsoft.com/en-us/azure/templates/microsoft.cdn/profiles/origingroups), Microsoft Learn
- [Monitoring data reference for Azure Front Door](https://learn.microsoft.com/en-us/azure/frontdoor/monitor-front-door-reference) and [Monitor Azure Front Door](https://learn.microsoft.com/en-us/azure/frontdoor/monitor-front-door), Microsoft Learn
- [Caching with Azure Front Door](https://learn.microsoft.com/en-us/azure/frontdoor/front-door-caching), Microsoft Learn
- [Best practices for Web Application Firewall on Azure Front Door](https://learn.microsoft.com/en-us/azure/web-application-firewall/afds/waf-front-door-best-practices), Microsoft Learn
- [Traffic Manager endpoint monitoring](https://learn.microsoft.com/en-us/azure/traffic-manager/traffic-manager-monitoring), Microsoft Learn
- [az afd origin-group](https://learn.microsoft.com/en-us/cli/azure/afd/origin-group) and [az afd origin](https://learn.microsoft.com/en-us/cli/azure/afd/origin), Azure CLI reference
- [azurerm_cdn_frontdoor_origin_group](https://registry.terraform.io/providers/hashicorp/azurerm/latest/docs/resources/cdn_frontdoor_origin_group) and [azurerm_cdn_frontdoor_origin](https://registry.terraform.io/providers/hashicorp/azurerm/latest/docs/resources/cdn_frontdoor_origin), Terraform Registry
