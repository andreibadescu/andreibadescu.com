---
title: 'The two-layer load balancer architecture, and why almost every cluster ends up with it'
description: 'An L4 cloud load balancer in front of L7 proxies in the cluster: what each layer is for, client IPs, health checks, timeouts and the mistakes I see most.'
date: 2026-07-15
tags: ['Networking', 'Kubernetes', 'Cloud']
quiz:
  - q: "What does the first, L4 layer give you?"
    options:
      - "A stable address and raw TCP/UDP at scale"
      - "TLS termination"
      - "Path routing"
      - "Authentication"
    answer: 0
    why: "The L4 load balancer is fast and dumb: stable IPs, connections, health checks."
  - q: "Why can the app lose the client IP with externalTrafficPolicy: Cluster?"
    options:
      - "The LB strips it"
      - "IPv6"
      - "Traffic may hop through another node, which SNATs it"
      - "TLS hides it"
    answer: 2
    why: "Forwarding to a pod on another node needs SNAT so replies return the same way."
  - q: "How should timeouts relate across the layers?"
    options:
      - "Inner layers wait longer"
      - "Outer layers wait longer than inner ones"
      - "Only the app needs one"
      - "All equal"
    answer: 1
    why: "If an outer layer gives up first, it cuts connections the inner layers are still serving."
---

Draw the path of a request into almost any production Kubernetes cluster and you'll find the same shape: a cloud load balancer, then a set of proxy pods, then your application. People sometimes ask why there are two load balancers. Isn't one enough?

It's not redundancy. The two layers do different jobs.

<figure class="flow" data-reveal aria-label="Clients connect to an L4 cloud load balancer, which forwards TCP to L7 proxies in the cluster, which route HTTP and gRPC requests to Services and pods">
<div class="flow-row">
<div class="flow-node">Clients<small>browsers · APIs · devices</small></div>
<div class="flow-edge" aria-hidden="true"><i></i><em>TCP</em></div>
<div class="flow-node is-accent">L4 load balancer<small>Azure LB · AWS NLB · stable IP</small></div>
<div class="flow-edge" aria-hidden="true"><i></i><em>TCP</em></div>
<div class="flow-node is-accent">L7 proxies<small>Envoy · NGINX · TLS · routing</small></div>
<div class="flow-edge" aria-hidden="true"><i></i><em>HTTP / gRPC</em></div>
<div class="flow-col">
<div class="flow-node">Service A<small>pods</small></div>
<div class="flow-node">Service B<small>pods</small></div>
</div>
</div>
<figcaption>Layer 1 gives a stable address and raw TCP at scale; layer 2 understands requests.</figcaption>
</figure>

## Layer 1: the L4 load balancer

The cloud load balancer works on IPs and ports. It doesn't look inside the connection; it picks a backend for each new TCP connection (or UDP flow) and forwards packets.

What it's good at:

- **A stable public IP** that survives node replacements and cluster upgrades.
- **Scale and cost.** Millions of connections, no certificates, no parsing.
- **Any protocol.** TCP and UDP services that aren't HTTP (MQTT, AMQP, custom device protocols) can go straight through.
- **Health checks** that take dead nodes out quickly.

In Kubernetes you get one by creating a `Service` of type `LoadBalancer`. The cloud controller programs the LB to send traffic to the nodes (on the NodePort) or, with some CNIs and cloud settings, straight to pod IPs.

## Layer 2: L7 proxies

The proxies understand HTTP. That's where you need:

- **TLS termination** and certificate management (cert-manager plus your Gateway or Ingress).
- **Routing** by hostname, path, header or method, to many Services behind one IP.
- **Per-request load balancing.** An HTTP/2 connection carrying thousands of requests can still spread them across pods, which an L4 balancer can't do.
- **Retries, timeouts, rate limits, authentication, CORS, redirects.**
- **Observability**: request logs and metrics with status codes and latency.

In Kubernetes this layer is your Gateway API implementation or Ingress controller, running as a Deployment, exposed by that `LoadBalancer` Service. I compare the two APIs in [Ingress vs Gateway API](/devlog/ingress-vs-gateway-api).

## Why not just one layer?

- **Only L4**: you'd need one public IP per service, TLS in every app, and you'd lose per-request balancing and HTTP observability.
- **Only L7, as a managed cloud service** (Application Gateway, ALB): possible, and sometimes the right choice. But you trade portability, speed of configuration changes, and often cost. Many teams still put the managed L7 in front of in-cluster proxies for WAF features, which makes it three layers.

## Getting the client IP right

The question that always comes up: why do my apps see a node IP instead of the client's IP?

<!-- explainer:two-layer-client-ip -->
<figure class="explainer" data-explainer aria-label="Explainer: with externalTrafficPolicy Cluster the client IP is lost to SNAT; with Local, health checks keep traffic on nodes that run a proxy pod and the client IP is preserved">
<div class="ex-stage">
<svg viewBox="0 0 800 340" role="img" aria-label="A client reaches a cloud load balancer, two nodes, and a proxy pod on one of them, showing which source IP the proxy sees">
<defs><path id="ip-c" d="M96,150 L304,150 L360,112 L560,112 L560,200"/><path id="ip-l" d="M96,150 L304,150 L360,222 L540,222"/><path id="ip-l2" d="M96,150 L304,150 L360,90 L640,90"/></defs>
<line x1="96" y1="150" x2="196" y2="150" stroke="#c3cde0" stroke-width="2.5"/>
<image data-href="/devlog/icons/k8s/user.svg" x="40" y="122" width="56" height="56"/>
<text x="68" y="196" text-anchor="middle" font-size="12" font-weight="600" fill="#171d2b">client</text><text x="68" y="212" text-anchor="middle" font-size="10.5" fill="#626c7d" font-family="IBM Plex Mono, monospace">203.0.113.7</text>
<rect x="360" y="40" width="380" height="96" rx="12" fill="#ffffff" stroke="#9aa6bb"/><rect x="360" y="170" width="380" height="110" rx="12" fill="#ffffff" stroke="#9aa6bb"/>
<rect x="360" y="40" width="380" height="96" rx="12" fill="#f1f3f7" stroke="#cf222e" stroke-dasharray="6 6" data-from="2" data-to="2"/>
<image data-href="/devlog/icons/k8s/node.svg" x="372" y="50" width="28" height="28"/><image data-href="/devlog/icons/k8s/node.svg" x="372" y="180" width="28" height="28"/>
<g font-size="12" font-weight="600" fill="#171d2b"><text x="406" y="69">node-1 · no proxy pod</text><text x="406" y="199">node-2</text></g>
<image data-href="/devlog/icons/k8s/pod.svg" x="540" y="198" width="50" height="50"/><text x="565" y="266" text-anchor="middle" font-size="11" font-weight="600" fill="#171d2b">proxy pod</text>
<g data-to="1"><path d="M304,150 L360,112 L560,112 L560,198" fill="none" stroke="#c3cde0" stroke-width="2.5"/><circle r="5" fill="#9a6700"><animateMotion dur="2.6s" repeatCount="indefinite"><mpath href="#ip-c"/></animateMotion></circle><text x="580" y="128" font-size="10.5" fill="#9a6700" font-family="IBM Plex Mono, monospace">SNAT → 10.240.0.4</text><rect x="604" y="210" width="126" height="40" rx="8" fill="#ffebe9" stroke="#cf222e"/><text x="667" y="226" text-anchor="middle" font-size="10" fill="#82071e">proxy sees</text><text x="667" y="242" text-anchor="middle" font-size="11" font-weight="700" fill="#82071e" font-family="IBM Plex Mono, monospace">10.240.0.4</text></g>
<g data-from="2"><path d="M304,150 L360,222 L540,222" fill="none" stroke="#c3cde0" stroke-width="2.5"/><circle r="5" fill="#1a7f37"><animateMotion dur="2.2s" repeatCount="indefinite"><mpath href="#ip-l"/></animateMotion></circle><rect x="604" y="210" width="126" height="40" rx="8" fill="#dafbe1" stroke="#1a7f37"/><text x="667" y="226" text-anchor="middle" font-size="10" fill="#116329">proxy sees</text><text x="667" y="242" text-anchor="middle" font-size="11" font-weight="700" fill="#116329" font-family="IBM Plex Mono, monospace">203.0.113.7</text></g>
<g data-from="2" data-to="2"><text x="406" y="104" font-size="11" fill="#cf222e" font-family="IBM Plex Mono, monospace">health check fails → no traffic sent here</text></g>
<g data-from="3"><path d="M304,150 L360,90 L640,90" fill="none" stroke="#c3cde0" stroke-width="2.5"/><image data-href="/devlog/icons/k8s/pod.svg" x="640" y="64" width="46" height="46"/><circle r="5" fill="#1a7f37"><animateMotion dur="2.2s" begin="-1.1s" repeatCount="indefinite"><mpath href="#ip-l2"/></animateMotion></circle><text x="406" y="122" font-size="11" fill="#1a7f37" font-family="IBM Plex Mono, monospace">proxy pod here too → healthy, client IP kept</text></g>
<rect x="196" y="120" width="108" height="60" rx="10" fill="#ffffff" stroke="#9aa6bb"/><text x="250" y="146" text-anchor="middle" font-size="12" font-weight="700" fill="#171d2b">Cloud LB</text><text x="250" y="164" text-anchor="middle" font-size="10" fill="#626c7d" font-family="IBM Plex Mono, monospace">L4</text>
<g font-size="11" font-family="IBM Plex Mono, monospace"><text x="40" y="318" fill="#9a6700" data-to="1">externalTrafficPolicy: Cluster</text><text x="40" y="318" fill="#1a7f37" data-from="2">externalTrafficPolicy: Local</text></g>
</svg>
</div>
<div class="ex-bar" data-print-hide>
<button type="button" class="ex-btn" data-ex="prev" aria-label="Previous step">‹</button>
<button type="button" class="ex-btn ex-play" data-ex="play" aria-label="Play" aria-pressed="false"><span class="i-play">▶</span><span class="i-pause">❚❚</span></button>
<button type="button" class="ex-btn" data-ex="next" aria-label="Next step">›</button>
<div class="ex-progress" aria-hidden="true"><span></span><span></span><span></span></div>
</div>
<ol class="ex-steps">
<li value="1" data-duration="5000"><b>Cluster policy (the default).</b> The load balancer may send the connection to node-1, which has no proxy pod. node-1 forwards it to node-2 and SNATs it so replies return the same way. The client's IP is gone.</li>
<li value="2" data-duration="5500"><b>Local policy.</b> Nodes only forward to proxy pods on themselves. The load balancer's health check fails on node-1, so traffic only lands on nodes with a proxy pod, with no SNAT and the real client IP intact.</li>
<li value="3" data-duration="5000"><b>Spread the proxy pods</b> across nodes (topology spread constraints), so every node passes the health check and load stays balanced.</li>
</ol>
</figure>
<!-- /explainer:two-layer-client-ip -->

With the default `externalTrafficPolicy: Cluster`, a node that receives a packet may forward it to a proxy pod on another node, and to make the reply come back the same way it SNATs the source. The client IP is gone.

Options:

- **`externalTrafficPolicy: Local`** on the proxies' Service. Nodes only forward to proxy pods on themselves, no SNAT, the real client IP is preserved. The LB health-checks a special `healthCheckNodePort` and only sends traffic to nodes that run a proxy pod. Downside: traffic is balanced per node, not per pod, so spread the proxy pods evenly ([topology spread constraints](/devlog/pod-anti-affinity-vs-topology-spread-constraints) help).
- **PROXY protocol** between the LB and the proxy, if your LB supports it: the LB prepends the original client address to the connection. Both sides must agree, or every connection fails.
- **`X-Forwarded-For`** from layer 2 onwards. The proxies add it for the apps. Configure the proxies to trust only addresses from your LB, or clients can spoof it.

## Timeouts must nest

Every layer has an idle timeout, and they have to fit inside each other. The rule I use: **each server must keep idle connections open longer than the client in front of it**.

- App keepalive timeout **>** proxy's upstream idle timeout. Otherwise the proxy reuses a connection the app just closed, and you get random 502s under low traffic.
- Proxy's downstream idle timeout vs the L4 LB: the Azure Load Balancer's default idle timeout is 4 minutes. Long-lived idle connections through it need TCP keepalives or application heartbeats more often than that, or they're silently dropped.

I go deeper on this in [TCP hanging and why keepalive and timeouts exist](/devlog/tcp-hanging-keepalive-timeouts).

## Operating the proxy layer

The proxies are now the most important pods in the cluster: if they're down, everything is down. I treat them like it:

- At least three replicas, spread across zones and nodes.
- A [PodDisruptionBudget](/devlog/poddisruptionbudget) so drains can't take them all.
- An HPA on CPU or connections, with headroom.
- **Graceful termination**: when a proxy pod stops, the LB must stop sending it new connections before it exits. That means a readiness failure or preStop delay longer than the LB's health check interval. [Graceful termination](/devlog/graceful-termination) covers the details.
- Their own node pool, if traffic is heavy, so a noisy app can't starve them.

## Non-HTTP traffic

TCP services that aren't HTTP can skip layer 2: give them their own `LoadBalancer` Service, or use a Gateway API `TCPRoute` if your implementation supports it. Long-lived TCP connections have their own balancing problem, which I wrote about in [distributing load by killing connections](/devlog/distributing-load-by-killing-connections).

## The short version

- L4 gives you a stable IP and raw TCP/UDP at scale. L7 gives you TLS, routing and per-request balancing.
- Use `externalTrafficPolicy: Local` or PROXY protocol to keep client IPs.
- Idle timeouts must nest: each server waits longer than the client in front of it.
- The proxy layer is critical infrastructure: replicas, zones, PDB, HPA and graceful shutdown.
