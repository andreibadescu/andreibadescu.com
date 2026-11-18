---
title: 'Ingress vs Gateway API, now that ingress-nginx is retired'
description: 'Why Ingress hit its limits, what Gateway API does differently with GatewayClass, Gateway and Routes, and how I migrate a cluster off ingress-nginx without a big-bang cutover.'
date: 2026-09-03
tags: ['Kubernetes', 'Networking', 'Gateway API']
quiz:
  - q: "Who owns which part in Gateway API?"
    options:
      - "Only cluster admins"
      - "One team owns everything"
      - "Developers own GatewayClass"
      - "Infra owns GatewayClass, platform owns Gateway, app teams own Routes"
    answer: 3
    why: "The resources map to roles, which Ingress never did."
  - q: "A route shows ResolvedRefs=False BackendNotFound. What's wrong?"
    options:
      - "The backend Service reference doesn't exist"
      - "The Gateway is down"
      - "DNS"
      - "TLS expired"
    answer: 0
    why: "The route attached but points at a Service name that isn't there."
  - q: "Why plan a migration off ingress-nginx?"
    options:
      - "The project was retired"
      - "It doesn't support TLS"
      - "It's slow"
      - "It needs Windows"
    answer: 0
    why: "With ingress-nginx retired, new work should target Gateway API implementations."
---

For years the answer to "how do I get HTTP traffic into my cluster?" was: install ingress-nginx, write an Ingress. Roughly half of all clusters did exactly that. Then, on 24 March 2026, **ingress-nginx was retired**: no more releases, no bug fixes, no security patches. Existing installs keep working, which is precisely the danger: nothing breaks until someone finds a vulnerability.

So this is a good moment to compare the two APIs properly.

## What Ingress does well, and where it stops

An Ingress maps hostnames and paths to Services, with optional TLS:

```yaml
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: shop
  annotations:
    nginx.ingress.kubernetes.io/proxy-read-timeout: "60"
    nginx.ingress.kubernetes.io/canary: "true"            # every vendor has its own
    nginx.ingress.kubernetes.io/canary-weight: "10"
spec:
  ingressClassName: nginx
  tls:
    - hosts: ["shop.example.com"]
      secretName: shop-tls
  rules:
    - host: shop.example.com
      http:
        paths:
          - path: /api
            pathType: Prefix
            backend:
              service:
                name: shop-api
                port:
                  number: 80
```

The spec covers the basics. Everything else (timeouts, header matching, weights, rewrites, redirects, CORS, auth) lives in **annotations**, and annotations are different for every controller. An Ingress written for NGINX doesn't mean the same thing to Traefik or HAProxy. That's why moving off ingress-nginx is real work, not a find-and-replace.

Ingress also mixes concerns in one object: the app team writes routes, but the same resource carries TLS and implicitly the load balancer. And it's HTTP only.

The Ingress API itself isn't being removed. It's frozen: it will keep working with other controllers, but it won't gain features.

## How Gateway API is shaped

Gateway API splits the problem into resources that map to **who owns what**:

<figure class="flow" data-reveal aria-label="GatewayClass is owned by the infrastructure provider, Gateway by the platform team, and HTTPRoutes by app teams; routes send traffic to Services">
<div class="flow-row"><div class="flow-node">GatewayClass<small>infrastructure provider</small></div><div class="flow-edge" aria-hidden="true"><i></i></div><div class="flow-node is-accent">Gateway<small>platform team · TLS · listeners</small></div><div class="flow-edge" aria-hidden="true"><i></i><em>attach</em></div><div class="flow-col"><div class="flow-node">HTTPRoute<small>team shop</small></div><div class="flow-node">HTTPRoute<small>team billing</small></div></div><div class="flow-edge" aria-hidden="true"><i></i></div><div class="flow-col"><div class="flow-node">Service<small>shop-api</small></div><div class="flow-node">Service<small>billing-api</small></div></div></div>
<figcaption>Each resource maps to the people who own it.</figcaption>
</figure>

- **GatewayClass** (infrastructure provider): which implementation handles Gateways of this class. Cilium, Envoy Gateway, Istio, NGINX Gateway Fabric, Traefik, cloud load balancers.
- **Gateway** (platform team): the actual entry point: listeners, ports, hostnames, TLS certificates, which namespaces may attach routes.
- **Routes** (app teams): `HTTPRoute`, `GRPCRoute`, `TLSRoute`, plus TCP and UDP routes in implementations that support them. They attach to a Gateway and send traffic to Services.

```yaml
apiVersion: gateway.networking.k8s.io/v1
kind: Gateway
metadata:
  name: public
  namespace: gateway
spec:
  gatewayClassName: cilium
  listeners:
    - name: https
      protocol: HTTPS
      port: 443
      hostname: "*.example.com"
      tls:
        certificateRefs:
          - name: wildcard-example-com
      allowedRoutes:
        namespaces:
          from: Selector
          selector:
            matchLabels:
              gateway-access: public
---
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
      timeouts:
        request: 60s
      backendRefs:
        - name: shop-api
          port: 80
          weight: 90
        - name: shop-api-canary
          port: 80
          weight: 10
```

Everything that needed an annotation above is now **in the spec**: timeouts, weights, header and query matching, redirects, URL rewrites, request and response header changes, mirroring. Implementations prove what they support through conformance tests, and since v1.4 a GatewayClass reports its `supportedFeatures` in its status. TLS from the gateway to the backends got a standard API too (`BackendTLSPolicy`, generally available in v1.4).

## The parts I like most

- **Separation of ownership.** The platform team owns the Gateway and certificates; app teams own their HTTPRoutes in their namespaces. RBAC maps cleanly onto that.
- **Safe cross-namespace references.** A route can only attach to a Gateway that allows its namespace, and a route pointing to a Service in another namespace needs a `ReferenceGrant` in that namespace. With Ingress, cross-namespace routing was either impossible or a security hole.
- **Weights are first-class**, which makes canary releases portable. My [Argo Rollouts setup](/devlog/canary-deployments-argo-rollouts-part-2) just changes `weight` on an HTTPRoute.
- **Status tells you what's wrong.** `kubectl describe httproute` shows whether the route was accepted by the Gateway and whether its backends resolved.

<!-- terminal:httproute-status -->
<figure class="video">
<div class="video-scroll"><video data-autoplay muted loop playsinline controls preload="none" width="1280" height="540" data-poster="/media/terminals/httproute-status.jpg" aria-label="Terminal recording: Recorded in my lab with Cilium&#x27;s Gateway API: the route is Accepted by its Gateway, but ResolvedRefs is False with BackendNotFound, because the backend name has a typo."><source src="/media/terminals/httproute-status.webm" type="video/webm"><source src="/media/terminals/httproute-status.mp4" type="video/mp4"></video></div>
<details class="transcript"><summary>Transcript</summary><pre><code>$ kubectl -n shop get httproute shop -o jsonpath='{range .status.parents[*].conditions[*]}{.type}={.status} {.reason}{"\n"}{end}'
Accepted=True Accepted
ResolvedRefs=False BackendNotFound</code></pre></details>
<figcaption>Recorded in my lab with Cilium's Gateway API: the route is Accepted by its Gateway, but ResolvedRefs is False with BackendNotFound, because the backend name has a typo.</figcaption>
</figure>
<!-- /terminal:httproute-status -->

## Migrating off ingress-nginx

How I approach it:

1. **Inventory.** `kubectl get ingress -A` and, more importantly, every annotation in use. Annotations are where the migration effort is.
2. **Pick an implementation.** If your CNI already offers Gateway API (Cilium does), that's one less component. Otherwise Envoy Gateway or another conformant implementation.
3. **Convert.** The `ingress2gateway` tool translates Ingress resources (and some provider-specific annotations) into Gateway API resources. Treat its output as a draft and review it.
4. **Run both side by side.** The new Gateway gets its own load balancer IP. Test with `curl --resolve shop.example.com:443:<new-ip> https://shop.example.com/api`.
5. **Move DNS gradually**, one hostname at a time, with a low TTL. Rollback is changing a DNS record back.
6. **Remove ingress-nginx** once its request rate is zero.

Things that commonly need attention: regex paths (Gateway API has `RegularExpression` path matching only as an extended feature), snippets and custom NGINX config (no equivalent, by design), and auth annotations (look at your implementation's policy resources).

## Which one for new work?

Gateway API, without hesitation. It's GA, it's where the community invests, it's portable, and the role split works well for platform teams. Ingress remains fine for simple setups with a maintained controller, but I wouldn't start anything new on it.

If you're wondering how Gateway API relates to plain Services, I wrote a separate post on [Service vs Gateway API](/devlog/service-vs-gateway-api).

## The short version

- ingress-nginx is retired; running it means running unpatched edge software.
- Ingress puts everything beyond host/path into vendor annotations. Gateway API puts it in the spec.
- GatewayClass, Gateway and Routes map to infrastructure, platform and app teams.
- Migrate side by side with a new IP, `curl --resolve`, and DNS moves per hostname.
