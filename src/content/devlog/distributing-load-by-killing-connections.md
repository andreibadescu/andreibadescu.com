---
title: 'Distributing load by killing connections'
description: 'Why new pods sit idle after a scale-out when clients hold long-lived connections, and how closing connections on purpose fixes it: max connection age, GOAWAY and controlled reconnects.'
date: 2026-07-20
tags: ['Networking', 'Kubernetes', 'Reliability']
quiz:
  - q: "Why do new pods get no traffic after a scale-out with gRPC clients?"
    options:
      - "Existing long-lived connections stay on the old pods"
      - "Pods start slowly"
      - "DNS caching only"
      - "Readiness probes"
    answer: 0
    why: "kube-proxy balances connections, not requests; HTTP/2 reuses one connection."
  - q: "What does max connection age with GOAWAY achieve?"
    options:
      - "Faster requests"
      - "Clients reconnect periodically, and each reconnect is rebalanced"
      - "Fewer pods"
      - "TLS renegotiation"
    answer: 1
    why: "Recycling connections spreads them across all current pods."
  - q: "What's the alternative to recycling connections?"
    options:
      - "Session affinity"
      - "More replicas"
      - "Per-request balancing at L7 (a proxy or client-side balancing)"
      - "Bigger pods"
    answer: 2
    why: "An L7 proxy or gRPC client balancing picks a backend per request."
---

Here's a graph I've seen more than once. Load goes up, the HPA adds four pods, and the four new pods do... nothing. CPU near zero. Meanwhile the original pods are still at 90%. The autoscaler did its job; the traffic didn't move.

The cause is almost always the same: **long-lived connections**.

## Kubernetes balances connections, not requests

A ClusterIP Service, implemented by kube-proxy (iptables, nftables, IPVS) or an eBPF replacement, picks a backend pod when a connection is **opened**. Every packet on that connection then goes to the same pod until it closes.

That's perfect for short connections. It falls apart when connections live for hours:

- HTTP clients with keep-alive connection pools,
- HTTP/2 and gRPC, where one connection carries all requests,
- message brokers (AMQP, MQTT, Kafka clients),
- WebSockets,
- devices and services holding a persistent TCP session.

When you scale out, existing connections stay where they are. New pods only get **new** connections, and if clients rarely reconnect, that's a trickle. The imbalance also happens after a rolling update: the first pods to become ready get a stampede of reconnects, the last ones get almost nothing.

## The fix sounds wrong: close connections on purpose

If balancing happens at connect time, make connections reconnect regularly. Each reconnect is a new balancing decision, and over time the load spreads across whatever pods exist **now**.

<!-- explainer:distributing-load -->
<figure class="explainer" data-explainer aria-label="Explainer: long-lived connections keep load on old pods after a scale-out until connections are closed on purpose and clients reconnect to the new pods">
<div class="ex-stage">
<svg viewBox="0 0 800 380" role="img" aria-label="Clients hold long-lived connections through a Service to three pods; two new pods get no traffic until connections are recycled">
<defs><path id="dl-1" d="M96,188 L286,188 L520,48"/><path id="dl-2" d="M96,188 L286,188 L520,118"/><path id="dl-3" d="M96,188 L286,188 L520,188"/><path id="dl-4" d="M96,188 L286,188 L520,258"/><path id="dl-5" d="M96,188 L286,188 L520,328"/></defs>
<g stroke="#c3cde0" stroke-width="2.5" fill="none" stroke-linecap="round"><line x1="96" y1="188" x2="230" y2="188"/><line x1="286" y1="188" x2="520" y2="48"/><line x1="286" y1="188" x2="520" y2="118"/><line x1="286" y1="188" x2="520" y2="188"/></g>
<g stroke="#c3cde0" stroke-width="2.5" fill="none" stroke-dasharray="5 7" data-from="2" data-to="2"><line x1="286" y1="188" x2="520" y2="258"/><line x1="286" y1="188" x2="520" y2="328"/></g>
<g stroke="#c3cde0" stroke-width="2.5" fill="none" data-from="3"><line x1="286" y1="188" x2="520" y2="258"/><line x1="286" y1="188" x2="520" y2="328"/></g>
<image data-href="/devlog/icons/k8s/user.svg" x="40" y="160" width="56" height="56"/>
<image data-href="/devlog/icons/k8s/svc.svg" x="230" y="160" width="56" height="56"/>
<image data-href="/devlog/icons/k8s/pod.svg" x="520" y="22" width="52" height="52"/><image data-href="/devlog/icons/k8s/pod.svg" x="520" y="92" width="52" height="52"/><image data-href="/devlog/icons/k8s/pod.svg" x="520" y="162" width="52" height="52"/>
<g data-from="2"><image data-href="/devlog/icons/k8s/pod.svg" x="520" y="232" width="52" height="52"/><image data-href="/devlog/icons/k8s/pod.svg" x="520" y="302" width="52" height="52"/><text x="470" y="262" font-size="11" fill="#626c7d" text-anchor="end">new</text><text x="470" y="332" font-size="11" fill="#626c7d" text-anchor="end">new</text></g>
<g font-size="13" font-weight="600" fill="#171d2b" text-anchor="middle"><text x="68" y="236">Clients</text><text x="258" y="236">Service</text></g>
<text x="590" y="16" font-size="11" fill="#626c7d" font-family="IBM Plex Mono, monospace">CPU</text>
<g data-to="2"><rect x="590" y="40" width="150" height="14" rx="4" fill="#cf222e"/><rect x="590" y="110" width="140" height="14" rx="4" fill="#cf222e"/><rect x="590" y="180" width="145" height="14" rx="4" fill="#cf222e"/></g>
<g data-from="2" data-to="2"><rect x="590" y="250" width="4" height="14" rx="2" fill="#9aa6bb"/><rect x="590" y="320" width="4" height="14" rx="2" fill="#9aa6bb"/><text x="602" y="261" font-size="11" fill="#626c7d">idle</text><text x="602" y="331" font-size="11" fill="#626c7d">idle</text></g>
<g data-from="3" data-to="3"><rect x="590" y="40" width="120" height="14" rx="4" fill="#9a6700"/><rect x="590" y="110" width="110" height="14" rx="4" fill="#9a6700"/><rect x="590" y="180" width="115" height="14" rx="4" fill="#9a6700"/><rect class="ex-grow" x="590" y="250" width="50" height="14" rx="4" fill="#2854d8"/><rect class="ex-grow" x="590" y="320" width="45" height="14" rx="4" fill="#2854d8"/></g>
<g data-from="4"><rect x="590" y="40" width="88" height="14" rx="4" fill="#1a7f37"/><rect x="590" y="110" width="84" height="14" rx="4" fill="#1a7f37"/><rect x="590" y="180" width="86" height="14" rx="4" fill="#1a7f37"/><rect x="590" y="250" width="85" height="14" rx="4" fill="#1a7f37"/><rect x="590" y="320" width="87" height="14" rx="4" fill="#1a7f37"/></g>
<g fill="#2854d8"><circle r="5"><animateMotion dur="1.6s" repeatCount="indefinite"><mpath href="#dl-1"/></animateMotion></circle><circle r="5"><animateMotion dur="1.6s" begin="-0.5s" repeatCount="indefinite"><mpath href="#dl-2"/></animateMotion></circle><circle r="5"><animateMotion dur="1.6s" begin="-1.1s" repeatCount="indefinite"><mpath href="#dl-3"/></animateMotion></circle></g>
<g fill="#2854d8" data-to="2"><circle r="5"><animateMotion dur="1.6s" begin="-0.8s" repeatCount="indefinite"><mpath href="#dl-1"/></animateMotion></circle><circle r="5"><animateMotion dur="1.6s" begin="-0.2s" repeatCount="indefinite"><mpath href="#dl-2"/></animateMotion></circle><circle r="5"><animateMotion dur="1.6s" begin="-1.4s" repeatCount="indefinite"><mpath href="#dl-3"/></animateMotion></circle></g>
<g fill="#2854d8" data-from="3"><circle r="5"><animateMotion dur="1.6s" begin="-0.4s" repeatCount="indefinite"><mpath href="#dl-4"/></animateMotion></circle><circle r="5"><animateMotion dur="1.6s" begin="-1.2s" repeatCount="indefinite"><mpath href="#dl-5"/></animateMotion></circle></g>
<g data-from="3" data-to="3"><rect x="300" y="24" width="150" height="26" rx="7" fill="#fff8c5" stroke="#9a6700"/><text x="375" y="41" text-anchor="middle" font-size="11" font-weight="600" fill="#7d4e00" font-family="IBM Plex Mono, monospace">GOAWAY · max age 5m</text></g>
</svg>
</div>
<div class="ex-bar" data-print-hide>
<button type="button" class="ex-btn" data-ex="prev" aria-label="Previous step">‹</button>
<button type="button" class="ex-btn ex-play" data-ex="play" aria-label="Play" aria-pressed="false"><span class="i-play">▶</span><span class="i-pause">❚❚</span></button>
<button type="button" class="ex-btn" data-ex="next" aria-label="Next step">›</button>
<div class="ex-progress" aria-hidden="true"><span></span><span></span><span></span><span></span></div>
</div>
<ol class="ex-steps">
<li value="1" data-duration="4500"><b>Long-lived connections.</b> Each client opened a connection once, and kube-proxy picked a pod at that moment. Every request since then goes to the same pod.</li>
<li value="2" data-duration="5000"><b>The HPA adds two pods.</b> They're Ready, but existing connections don't move. Old pods stay hot, new pods sit idle.</li>
<li value="3" data-duration="5500"><b>Close connections on purpose.</b> The server sends GOAWAY (HTTP/2, gRPC) or <code>Connection: close</code> once a connection reaches its maximum age. Clients reconnect, and each reconnect is a new balancing decision.</li>
<li value="4" data-duration="5000"><b>Balanced.</b> Within one max-age period, connections spread across all five pods, without a single failed request.</li>
</ol>
</figure>
<!-- /explainer:distributing-load -->

The trick is to do it gracefully, so clients don't see errors.

## HTTP/1.1: limit requests or lifetime per connection

Most servers and proxies can close a keep-alive connection after N requests or T seconds, by answering with `Connection: close`. The client finishes its request and opens a fresh connection for the next one.

NGINX, for example:

```nginx
keepalive_requests 1000;  # close after 1000 requests on one connection
keepalive_time 1h;        # and never keep one longer than an hour
```

On the client side, set a maximum lifetime on pooled connections. In .NET that's `SocketsHttpHandler.PooledConnectionLifetime`; most HTTP client libraries have an equivalent.

```csharp
var handler = new SocketsHttpHandler { PooledConnectionLifetime = TimeSpan.FromMinutes(5) };
```

That also fixes the other classic problem with long pools: DNS changes never being picked up.

## gRPC and HTTP/2: max connection age and GOAWAY

HTTP/2 has a polite way to say "please go elsewhere": the **GOAWAY** frame. The server tells the client to stop opening new streams on this connection, lets in-flight streams finish, and the client opens a new connection.

gRPC servers expose this as keepalive parameters:

```go
grpc.NewServer(grpc.KeepaliveParams(keepalive.ServerParameters{
    MaxConnectionAge:      5 * time.Minute,  // send GOAWAY after ~5 minutes
    MaxConnectionAgeGrace: 30 * time.Second, // let in-flight RPCs finish
}))
```

gRPC adds jitter to the age, so connections don't all expire at the same second. With a five-minute age, a scale-out is balanced within about five minutes, with no client errors.

Envoy has the same idea as `max_connection_duration`, which is useful when the app itself can't do it.

## Raw TCP: controlled disconnects

For custom TCP protocols there's no GOAWAY. You have to close the socket, and the client has to reconnect. That only works if the clients already **reconnect well**:

- exponential backoff,
- **jitter**, so a thousand clients don't reconnect in the same 100 ms,
- and the protocol tolerates a reconnect: session resumption, idempotent messages, or at least no data loss on disconnect.

With that in place, the server side can:

- set a maximum session age with random jitter (for example 1 to 3 hours),
- or, after a scale-out, shed a fraction of connections from the busiest pods: close 10% now, more a few minutes later, until the counts even out.

Never drop everything at once. A synchronised reconnect of a whole fleet is a self-inflicted DDoS, and the pods that become ready first will take the hit.

## Or balance per request

The other answer is to stop relying on connection-level balancing:

- An **L7 proxy or service mesh** in front of the pods can balance every HTTP/2 request individually, even if the client holds one connection to the proxy.
- **Client-side load balancing**: gRPC clients can resolve a headless Service and keep connections to all pods, spreading calls across them. It works well, but every client must implement it correctly, and it needs periodic re-resolution to discover new pods.

These are great for HTTP and gRPC. For raw TCP, controlled disconnects are often the only option.

## How I know it's working

- **Connections per pod** as a metric. If one pod holds 3x the connections of another, balancing isn't happening.
- After a scale-out, the per-pod request rate should converge within one max-age period.
- Error rates during the reconnect wave should stay flat. If they spike, the graceful part isn't graceful.

## The short version

- Services balance new connections. Long-lived connections pin load to old pods.
- Close connections on purpose: `Connection: close` after N requests, gRPC `MaxConnectionAge` with GOAWAY, max session age with jitter for raw TCP.
- Clients must reconnect with backoff and jitter, or this becomes an outage.
- Alternatively balance per request with an L7 proxy or client-side load balancing.
