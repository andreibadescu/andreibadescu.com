---
title: 'Service vs Gateway API: not competitors, layers'
description: 'Services give a stable address and L4 load balancing to a set of pods; Gateway API routes requests to Services. When to use LoadBalancer Services, when a Gateway, and how GAMMA brings routing to east-west traffic.'
date: 2026-11-17
tags: ['Kubernetes', 'Networking', 'Gateway API']
quiz:
  - q: "What does a Service provide?"
    options:
      - "Authentication"
      - "TLS"
      - "L7 routing"
      - "A stable virtual IP and DNS name in front of a set of pods"
    answer: 3
    why: "Services are L4 load balancing to endpoints."
  - q: "What is GAMMA?"
    options:
      - "A CNI"
      - "Gateway API applied to east-west (service-to-service) traffic"
      - "A scheduler"
      - "A monitoring tool"
    answer: 1
    why: "Routes attach to Services to split or route internal traffic."
  - q: "Where do a Service's backend pod IPs live?"
    options:
      - "In EndpointSlices"
      - "In the Service spec"
      - "In ConfigMaps"
      - "In the Ingress"
    answer: 0
    why: "The EndpointSlice controller keeps them in sync with ready pods."
---

After my post on [Ingress vs Gateway API](/devlog/ingress-vs-gateway-api), the most common follow-up question was: "So do I still need Services? And when do I use a `LoadBalancer` Service instead of a Gateway?"

Short answer: yes, you still need Services, and the two don't compete. They're different layers of the same path.

## What a Service is

A Service gives a set of pods:

- **a stable virtual IP** (the ClusterIP) and **a DNS name** (`api.shop.svc.cluster.local`),
- **L4 load balancing** across the ready pods that match its selector, tracked in EndpointSlices,
- optionally, exposure outside the cluster.

The types:

| Type | What it does |
| --- | --- |
| `ClusterIP` | Virtual IP reachable inside the cluster. The default and the building block for everything else. |
| Headless (`clusterIP: None`) | No virtual IP; DNS returns the pod IPs directly. For StatefulSets and client-side load balancing. |
| `NodePort` | ClusterIP plus a port on every node. Mostly a building block for load balancers. |
| `LoadBalancer` | NodePort plus a cloud load balancer with an external (or internal) IP. |
| `ExternalName` | A DNS CNAME to something outside the cluster. No proxying at all. |

A Service knows about **IPs, ports and connections**. It doesn't know about hostnames, paths, headers, TLS certificates or individual HTTP requests. It picks a pod per connection, which has consequences for long-lived connections ([distributing load by killing connections](/devlog/distributing-load-by-killing-connections)).

## What Gateway API is

Gateway API describes **how traffic is routed into and between Services**:

- a **Gateway** is an entry point with listeners: ports, protocols, hostnames, TLS,
- **Routes** (`HTTPRoute`, `GRPCRoute`, `TLSRoute`, and TCP and UDP routes where supported) match requests and send them to **backends**,
- and those backends are... **Services**.

```yaml
apiVersion: gateway.networking.k8s.io/v1
kind: HTTPRoute
metadata:
  name: shop
  namespace: shop
spec:
  parentRefs:
    - name: public
      namespace: gateway
  hostnames: ["shop.example.com"]
  rules:
    - matches:
        - path:
            type: PathPrefix
            value: /api
      backendRefs:        # a Service
        - name: api
          port: 80
    - backendRefs:   # another Service
        - name: frontend
          port: 80
```

Most implementations use the Service only to find the pods (through its EndpointSlices) and then send traffic straight to pod IPs, balancing per request. But the Service is still the unit you route to. And the Gateway itself is usually exposed by... a `LoadBalancer` Service that the implementation creates. Layers all the way down, as in the [two-layer load balancer architecture](/devlog/two-layer-load-balancer-architecture).

## So when do I use which?

**HTTP, HTTPS or gRPC from outside the cluster**: a **Gateway with routes**. You get TLS, many hostnames on one IP, path and header routing, weights for canaries, timeouts, and per-request balancing.

**Non-HTTP TCP or UDP from outside** (MQTT, AMQP, a database for a migration tool, a custom device protocol): a **`LoadBalancer` Service** is usually the simplest and most robust choice. `TCPRoute` and `UDPRoute` exist but are less widely supported; use them if your implementation does and you want everything behind one Gateway.

**Internal pod-to-pod traffic**: a plain **ClusterIP Service** and its DNS name. That's still the default for east-west traffic.

**Internal traffic that needs routing rules** (canary weights, header-based routing, timeouts between services): **GAMMA**.

## GAMMA: Gateway API for east-west traffic

GAMMA (Gateway API for Mesh Management and Administration) lets you attach a route to a **Service** instead of a Gateway:

<figure class="flow" data-reveal aria-label="A client pod calls the payments Service; an HTTPRoute attached to that Service splits requests 90/10 between two versions">
<div class="flow-row"><div class="flow-node">Client pod<small>calls payments</small></div><div class="flow-edge" aria-hidden="true"><i></i></div><div class="flow-node is-accent">Service payments<small>HTTPRoute parent</small></div><div class="flow-edge" aria-hidden="true"><i></i><em>weights</em></div><div class="flow-col"><div class="flow-node">payments-v1<small>90%</small></div><div class="flow-node">payments-v2<small>10%</small></div></div></div>
<figcaption>Same API as north-south routing, applied to calls inside the cluster.</figcaption>
</figure>

```yaml
apiVersion: gateway.networking.k8s.io/v1
kind: HTTPRoute
metadata:
  name: payments-canary
  namespace: shop
spec:
  parentRefs:
    - group: ""
      kind: Service
      name: payments
      port: 80
  rules:
    - backendRefs:
        - name: payments-v1
          port: 80
          weight: 90
        - name: payments-v2
          port: 80
          weight: 10
```

Every client calling `payments` inside the cluster now gets the 90/10 split, without changing anything in the clients. You need an implementation that supports GAMMA (Istio, Linkerd, Cilium and others), because something has to intercept the traffic per request. The nice part is that north-south and east-west routing use the **same API**. I talked about Cilium's support for this in [Cilium killed service meshes and ingress controllers](/devlog/cilium-killed-service-meshes-and-ingress-controllers).

## Side by side

| | Service | Gateway API |
| --- | --- | --- |
| Layer | L4 (IP, port, connection) | L7 for HTTP and gRPC, L4 with TCP/UDP routes |
| Balances | Per connection | Per request (HTTP/gRPC) |
| Knows hostnames, paths, headers | No | Yes |
| TLS termination | No | Yes, on the Gateway |
| Traffic splitting | No | Weights on backendRefs |
| Owned by | App team (with the workload) | Platform team (Gateway) and app teams (Routes) |
| Needed for Gateway API to work | | Yes, Services are the backends |

## Small things that trip people up

- **Ports**: an HTTPRoute's `backendRefs.port` is the **Service** port, not the container port. The Service maps it to `targetPort`.
- **Readiness**: a Gateway only routes to pods the Service considers ready. If the route is accepted but you get 503s, check the Service's EndpointSlices.
- **Cross-namespace backends** need a `ReferenceGrant` in the Service's namespace.
- **Session affinity**: a Service's `sessionAffinity: ClientIP` works per client IP at L4; behind a Gateway, the client IP the Service sees is the Gateway's. Use your implementation's session persistence instead.

<!-- terminal:endpointslices -->
<figure class="video">
<div class="video-scroll"><video data-autoplay muted loop playsinline controls preload="none" width="1280" height="450" data-poster="/media/terminals/endpointslices.jpg" aria-label="Terminal recording: Recorded in my lab: the EndpointSlice behind the api Service, listing the pod IPs it sends traffic to."><source src="/media/terminals/endpointslices.webm" type="video/webm"><source src="/media/terminals/endpointslices.mp4" type="video/mp4"></video></div>
<details class="transcript"><summary>Transcript</summary><pre><code>$ kubectl -n shop get endpointslices -l kubernetes.io/service-name=api
NAME        ADDRESSTYPE   PORTS   ENDPOINTS                                AGE
api-wjkvg   IPv4          80      10.244.3.189,10.244.1.246,10.244.2.113   158m</code></pre></details>
<figcaption>Recorded in my lab: the EndpointSlice behind the api Service, listing the pod IPs it sends traffic to.</figcaption>
</figure>
<!-- /terminal:endpointslices -->

## The short version

- Services give pods a stable name, IP and L4 balancing. Gateway API routes requests to Services.
- External HTTP/gRPC: Gateway. External raw TCP/UDP: usually a LoadBalancer Service.
- Internal calls: ClusterIP Services; add GAMMA routes when you need weights or header routing east-west.
- Route ports are Service ports, and 503s behind an accepted route usually mean no ready endpoints.
