---
title: 'The two-layer load balancer architecture, and why almost every cluster ends up with it'
description: 'An L4 cloud load balancer in front of L7 proxies in the cluster: what each layer is for, client IPs, health checks, timeouts and the mistakes I see most.'
date: 2026-07-15
tags: ['Networking', 'Kubernetes', 'Cloud']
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

<figure class="term" data-reveal aria-label="Terminal: the gateway Service">
<div class="term-bar" aria-hidden="true"><span></span><span></span><span></span><b>the gateway Service</b></div>
<pre><code><span class="tl c"><i>$</i> kubectl get svc -n gateway public-gateway -o wide</span>
<span class="tl o">NAME             TYPE           CLUSTER-IP    EXTERNAL-IP     PORT(S)                      AGE</span>
<span class="tl o">public-gateway   LoadBalancer   10.0.118.40   <span class="hl">20.105.88.12</span>    80:31380/TCP,443:31390/TCP   41d</span>
<span class="tl c"><i>$</i> kubectl get svc -n gateway public-gateway -o jsonpath='{.spec.externalTrafficPolicy}'</span>
<span class="tl o"><span class="ok">Local</span></span><span class="term-cursor" aria-hidden="true"></span></code></pre>
</figure>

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
