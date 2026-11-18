---
title: 'Distributing load by killing connections'
description: 'Why new pods sit idle after a scale-out when clients hold long-lived connections, and how closing connections on purpose fixes it: max connection age, GOAWAY and controlled reconnects.'
date: 2026-07-20
tags: ['Networking', 'Kubernetes', 'Reliability']
---

Here's a graph I've seen more than once. Load goes up, the HPA adds four pods, and the four new pods do... nothing. CPU near zero. Meanwhile the original pods are still at 90%. The autoscaler did its job; the traffic didn't move.

The cause is almost always the same: **long-lived connections**.

## Kubernetes balances connections, not requests

A ClusterIP Service, implemented by kube-proxy (iptables, nftables, IPVS) or an eBPF replacement, picks a backend pod when a connection is **opened**. Every packet on that connection then goes to the same pod until it closes.

<figure class="term" data-reveal aria-label="Terminal: connections per pod after a scale-out">
<div class="term-bar" aria-hidden="true"><span></span><span></span><span></span><b>connections per pod after a scale-out</b></div>
<pre><code><span class="tl c"><i>$</i> for p in $(kubectl get pods -l app=api -o name); do echo "$p $(kubectl exec $p -- ss -Htn state established '( sport = :8080 )' | wc -l)"; done</span>
<span class="tl o">pod/api-6d4b9-2kq8x <span class="warn">412</span></span>
<span class="tl o">pod/api-6d4b9-7xw2p <span class="warn">398</span></span>
<span class="tl o">pod/api-6d4b9-h4n5d <span class="warn">405</span></span>
<span class="tl o">pod/api-6d4b9-m8r2t <span class="err">3</span></span>
<span class="tl o">pod/api-6d4b9-q9z6s <span class="err">1</span></span><span class="term-cursor" aria-hidden="true"></span></code></pre>
<figcaption>Two new pods, almost no connections: the old ones keep all the long-lived clients.</figcaption>
</figure>

That's perfect for short connections. It falls apart when connections live for hours:

- HTTP clients with keep-alive connection pools,
- HTTP/2 and gRPC, where one connection carries all requests,
- message brokers (AMQP, MQTT, Kafka clients),
- WebSockets,
- devices and services holding a persistent TCP session.

When you scale out, existing connections stay where they are. New pods only get **new** connections, and if clients rarely reconnect, that's a trickle. The imbalance also happens after a rolling update: the first pods to become ready get a stampede of reconnects, the last ones get almost nothing.

## The fix sounds wrong: close connections on purpose

If balancing happens at connect time, make connections reconnect regularly. Each reconnect is a new balancing decision, and over time the load spreads across whatever pods exist **now**.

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
