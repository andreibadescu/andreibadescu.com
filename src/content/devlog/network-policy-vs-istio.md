---
title: 'NetworkPolicy or Istio? Layers, not alternatives'
description: 'NetworkPolicy decides which pods may connect; Istio proves who is calling and decides what each caller may do. What each layer stops, why sensitive paths get both, and how to roll them out safely.'
date: 2026-12-08
tags: ['Kubernetes', 'Security', 'Networking']
quiz:
  - q: "The payments namespace has STRICT mTLS and no AuthorizationPolicy. A compromised pod inside the mesh calls POST /refunds. What happens?"
    options:
      - "It is blocked, because STRICT mTLS only allows trusted callers"
      - "It succeeds: the pod's proxy presents a valid mesh certificate, and with no ALLOW policies the request is allowed"
      - "It is blocked by the CNI"
      - "It is downgraded to plaintext"
    answer: 1
    why: "mTLS proves who is calling. Without an AuthorizationPolicy nothing decides what that caller may do, and Istio allows the request."
  - q: "Which statement about Kubernetes NetworkPolicy is correct?"
    options:
      - "It selects pods and filters their connections at L3/L4, and is enforced by the CNI"
      - "It only applies to north-south traffic"
      - "It can allow GET but deny POST"
      - "It is enforced by the API server"
    answer: 0
    why: "NetworkPolicy works on pods, namespaces, IP blocks and ports, mostly for pod-to-pod traffic, and does nothing without a network plugin that enforces it."
  - q: "In ambient mode, an ALLOW policy with an HTTP methods rule is enforced by ztunnel instead of a waypoint. What is the result?"
    options:
      - "Only GET requests get through"
      - "The policy is ignored and all traffic is allowed"
      - "Traffic is denied, because ztunnel skips L7 rules and no ALLOW rule ever matches"
      - "ztunnel forwards the request to istiod to evaluate"
    answer: 2
    why: "ztunnel only understands L4 attributes. L7 rules need a waypoint, attached with targetRefs."
---

"Why use network policies and not Istio?" assumes you have to choose. You don't, because they don't do the same job. **NetworkPolicy decides which pods can open a connection to which**, at L3/L4, for every pod in the cluster. **Istio proves who is calling and decides what each caller may do**, request by request. One is a floor, the other is a lock on each door. On anything sensitive I run both.

A version of the argument I hear often goes: "Istio is for east-west, network policies are namespace-wide, I want north-south too, so Istio is the wrong tool." Every part of that is backwards. NetworkPolicy is mostly about pod-to-pod (east-west) traffic, it selects individual pods rather than whole namespaces, and Istio handles north-south traffic with its ingress and egress gateways. Let's take the two layers apart properly.

This is the companion to [Cilium killed service meshes and ingress controllers](/devlog/cilium-killed-service-meshes-and-ingress-controllers), which asks when you need a mesh at all. Here the question is narrower: if you do run Istio, why keep network policies too?

## Two layers, two jobs

### NetworkPolicy: who may connect

NetworkPolicy is a Kubernetes API, but Kubernetes doesn't enforce it: the network plugin does. Without a CNI that supports it, a NetworkPolicy object does nothing at all.

- It's **L3/L4**: you allow traffic by pod labels, namespace labels, IP blocks and ports, for TCP, UDP and SCTP.
- It's **per pod**. The object lives in a namespace, but its `podSelector` picks pods. `podSelector: {}` happens to select every pod in the namespace, which is where the "namespace-wide" idea comes from.
- Pods are **open by default**. Once any policy selects a pod for ingress or egress, only what some policy allows gets through. Rules are allow-only and add up.
- It's **enforced outside the application**, on the node. With Cilium that's eBPF in the kernel; the app can't switch it off from inside its container.
- It covers **every pod and every protocol** over those transports: Postgres, Redis, Kafka, DNS, pods in the mesh and pods that never will be.

The Kubernetes docs are clear about what it can't do: nothing TLS-related, no HTTP-level rules, no logging of blocked connections, no targeting Services by name, and no forcing internal traffic through a common gateway. For those they point you at a service mesh.

It costs almost nothing to run: the CNI is already there. Cilium extends it with `CiliumNetworkPolicy` (HTTP rules through a node-local Envoy, DNS-based egress), covered in [Cilium in practice](/devlog/cilium-in-practice). Those identities come from pod labels, though, not from a certificate the caller has to present.

### Istio: who is calling, and what may they do

Istio adds things a packet filter can't:

- **Workload identity.** istiod issues every workload an X.509 certificate tied to its Kubernetes service account, as a SPIFFE ID like `spiffe://cluster.local/ns/shop/sa/checkout`. Policies refer to it as the principal `cluster.local/ns/shop/sa/checkout`.
- **Mutual TLS.** Both sides present certificates, so traffic is encrypted *and* each side knows who the other is. `PeerAuthentication` sets the mode: `PERMISSIVE` (the default, accepts mTLS and plaintext) or `STRICT` (mTLS only).
- **Request-level authorization.** `AuthorizationPolicy` can match the caller's principal or namespace, the HTTP method, path, port and JWT claims, with `ALLOW`, `DENY`, `CUSTOM` (external authorizer) and `AUDIT` actions.
- **Traffic management**: retries, timeouts, traffic splitting, and gateways at the edge.

That costs real things: a control plane to run and upgrade, a data plane (a sidecar per pod, or ztunnel per node plus waypoints in ambient mode), more CRDs, certificate lifecycle, and the time it takes a team to learn it.

<figure class="flow" data-reveal aria-label="A request from checkout to payments passes three checks: NetworkPolicy decides whether the connection may open, mTLS proves which workload is calling, and AuthorizationPolicy decides whether this request is allowed">
<div class="flow-row">
<div class="flow-node">checkout pod<small>sa: checkout</small></div>
<div class="flow-edge" aria-hidden="true"><i></i></div>
<div class="flow-node is-accent">Network policy<small>L3/L4 · may it connect?</small></div>
<div class="flow-edge" aria-hidden="true"><i></i></div>
<div class="flow-node is-accent">mTLS<small>who is calling?</small></div>
<div class="flow-edge" aria-hidden="true"><i></i></div>
<div class="flow-node is-accent">Authorization policy<small>method · path</small></div>
<div class="flow-edge" aria-hidden="true"><i></i></div>
<div class="flow-node">payments pod</div>
</div>
<figcaption>Three questions on the way from checkout to payments, asked in order. NetworkPolicy answers the first for every pod; Istio answers the other two for pods in the mesh.</figcaption>
</figure>

## East-west and north-south, defined properly

**East-west** is traffic between workloads inside the cluster: checkout calling payments, an API calling its database. **North-south** crosses the cluster edge: clients coming in through a load balancer, and pods going out to external APIs.

| Traffic | NetworkPolicy | Istio |
| --- | --- | --- |
| Pod to pod (east-west) | Its main job: which pods may reach which, on which ports | Sidecars or ztunnel and waypoints: mTLS, identity, per-request rules |
| Into the cluster (north-south) | Can limit which pods the gateway may reach; `ipBlock` on external sources is unreliable because the load balancer may rewrite the source IP | Ingress gateway, configured with Istio's Gateway API or the Kubernetes Gateway API |
| Out of the cluster (north-south) | `ipBlock` egress rules by CIDR and port | Egress gateway as a controlled exit point, which still needs NetworkPolicy to enforce it |

That last row matters. Istio's own docs say it **cannot securely enforce** that all egress goes through the egress gateway, because a pod that bypasses its sidecar escapes Istio's control. Their suggested fix is a firewall or a NetworkPolicy that denies egress not coming from the gateway. The layers depend on each other. For the edge itself, see [Ingress vs Gateway API](/devlog/ingress-vs-gateway-api) and [the two-layer load balancer architecture](/devlog/two-layer-load-balancer-architecture); Istio says it intends to make the Gateway API its default traffic management API.

## Someone is already inside a pod

The useful way to compare layers is to assume the first one has failed. Say an attacker has code execution in the `frontend` pod through a vulnerable dependency. What stops them from moving on to payments?

- **Nothing in place:** the frontend can connect to every pod and port in the cluster.
- **NetworkPolicy only:** the frontend can reach only what it's allowed to. If it's allowed to reach payments on 8080, it can send *any* request there. A packet filter can't tell `POST /payments` from `POST /refunds`.
- **STRICT mTLS only:** pods outside the mesh can no longer connect. But the frontend is in the mesh: its proxy presents a valid certificate. With no AuthorizationPolicy, Istio allows the request. **mTLS proves who is calling; it doesn't decide what they may do.**
- **mTLS plus AuthorizationPolicy:** payments now knows the caller is `frontend` and refuses it, and only lets `checkout` call the one endpoint it needs.

Here's that setup. First, mTLS only, for the whole namespace:

```yaml
apiVersion: security.istio.io/v1
kind: PeerAuthentication
metadata:
  name: default
  namespace: payments
spec:
  mtls:
    mode: STRICT
```

Then deny by default. An `AuthorizationPolicy` with an empty spec matches nothing, so it allows nothing for every workload in the namespace:

```yaml
apiVersion: security.istio.io/v1
kind: AuthorizationPolicy
metadata:
  name: allow-nothing
  namespace: payments
spec: {}
```

And allow exactly one thing: the `checkout` service account may `POST /payments` to the payments API.

```yaml
apiVersion: security.istio.io/v1
kind: AuthorizationPolicy
metadata:
  name: checkout-creates-payments
  namespace: payments
spec:
  selector:
    matchLabels:
      app: payments-api
  action: ALLOW
  rules:
    - from:
        - source:
            principals:
              - cluster.local/ns/shop/sa/checkout
      to:
        - operation:
            methods:
              - POST
            paths:
              - /payments
```

Istio evaluates `CUSTOM`, then `DENY`, then `ALLOW` policies, and a request no `ALLOW` policy matches is denied. So checkout calling `POST /refunds` gets a 403 `RBAC: access denied`, and so does the frontend calling anything. Two details from Istio's docs worth following: `principals` only works with mTLS, so pair it with `STRICT` rather than `PERMISSIVE`, where plaintext requests could slip past identity-based rules; and prefer `ALLOW` with positive matches like this one, because a mismatch then fails closed with a 403 instead of opening a bypass.

Underneath it, the floor. This is a plain NetworkPolicy in the same namespace: payments pods accept connections only from checkout pods in `shop`, on 8080.

```yaml
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: payments-api-ingress
  namespace: payments
spec:
  podSelector:
    matchLabels:
      app: payments-api
  policyTypes:
    - Ingress
  ingress:
    - from:
        - namespaceSelector:
            matchLabels:
              kubernetes.io/metadata.name: shop
          podSelector:
            matchLabels:
              app: checkout
      ports:
        - protocol: TCP
          port: 8080
```

Now the frontend can't even open a connection to payments, and if this policy is ever loosened by mistake, the mesh still refuses the request. Each layer covers the other's failure.

## Why sensitive paths get both

Running the mesh alone leaves gaps that NetworkPolicy closes cheaply:

- **Pods outside the mesh.** Jobs, operators, a namespace nobody labelled, anything still on `PERMISSIVE`. NetworkPolicy applies to them regardless.
- **Traffic the mesh doesn't see.** Istio's sidecar redirection handles TCP only; UDP and ICMP aren't captured. Some ports are excluded from capture by default, and pods can exclude more with annotations.
- **A bypassed or broken proxy.** Istio's security model says it plainly: a compromised workload can send arbitrary traffic and bypass its own sidecar, because the app and its sidecar share a network namespace. What it can't do is bypass *another* pod's proxy. NetworkPolicy, enforced on the node, limits where that arbitrary traffic can go. Istio's security best practices recommend exactly this layering as defence in depth.
- **Egress.** As above, only something outside Istio can make the egress gateway mandatory.

And there's a third layer people forget: the cloud. If an attacker in the checkout pod can use its workload identity, network rules don't matter for anything that identity can reach over the cloud's API. Give each service account its own cloud identity with the narrowest role that works (one secret, one bucket, read-only where possible), so network access never turns into data access. I go into that in [Hardening AKS](/devlog/hardening-aks).

## Rolling it out without an outage

The order I use:

1. **NetworkPolicy first.** Watch real flows (Hubble, if you're on Cilium), then default-deny each namespace and allow what you saw. Doing that across many namespaces is its own topic: [default-deny network policies at scale](/devlog/default-deny-network-policies-at-scale).
2. **mTLS: PERMISSIVE, then STRICT, per namespace.** PERMISSIVE is the default, so nothing breaks when workloads join the mesh. Check which clients still send plaintext, move them into the mesh, then apply `STRICT` to that namespace. Once every namespace is done, a `STRICT` policy in the root namespace (usually `istio-system`) covers the mesh.
3. **AuthorizationPolicy in dry run.** Istio has an `istio.io/dry-run: "true"` annotation that evaluates a policy without enforcing it. It's experimental (Alpha), supports only `ALLOW` and `DENY` policies, and its documented task uses sidecars, so check it works on the data plane and version you run. Results show up as `shadow denied` lines in the proxy's debug log, as metrics and as trace tags. Don't confuse it with the `AUDIT` action, which only marks requests for an audit plugin and doesn't preview anything.
4. **Enforce**, one namespace at a time, by removing the annotation.

When something breaks, the symptom usually tells you which layer did it:

- **HTTP 403 with `RBAC: access denied`:** an Istio AuthorizationPolicy, in a sidecar or a waypoint. Turn on RBAC debug logging on the target to see which policy matched. (A Cilium L7 policy also answers with a 403, and Hubble shows it as an L7 flow.)
- **The connection closes with no HTTP response** (curl exits with code 56 in Istio's own examples): STRICT mTLS rejecting a plaintext client, or an L4 policy enforced by ztunnel. Check the ztunnel logs on the destination node.
- **A timeout:** usually a NetworkPolicy drop. Cilium silently drops denied packets by default, so the client just waits.

```console
$ istioctl proxy-config log deploy/payments-api -n payments --level rbac:debug
$ hubble observe --namespace payments --verdict DROPPED
```

The full workflow from symptom to cause is in [From alert to root cause](/devlog/from-alert-to-root-cause).

## Ambient mode changes the cost argument

Most of the "Istio is too expensive" case was about sidecars. Ambient mode splits the data plane in two:

- **ztunnel**, a per-node proxy written in Rust, handles L3/L4 only: mTLS, L4 authorization and telemetry. Traffic between pods in the mesh travels in HBONE tunnels on port 15008. A namespace joins with the label `istio.io/dataplane-mode=ambient`, with no sidecar injected and no application restart.
- **Waypoints**, Envoy deployments that usually serve one namespace, add L7: HTTP authorization, routing, retries. You deploy them only where you need them, and attach L7 policies to them with `targetRefs`.

So you can get identity and mTLS everywhere for the cost of a DaemonSet, and pay for L7 proxies only on the paths that need request-level rules. That removes most of the cost argument against the mesh layer. A few things change, though:

- **L7 rules must go to a waypoint.** ztunnel can't read HTTP and skips L7 rules. An `ALLOW` policy with a `methods` or `paths` rule enforced by ztunnel denies everything; a `DENY` policy with only L7 rules blocks nothing. My `POST /payments` policy above would need `targetRefs` pointing at the waypoint or the Service, instead of a `selector`.
- **Identity shifts at the waypoint.** Once a waypoint is in the path, the destination ztunnel sees the waypoint's identity, not the original caller's. Put source-identity rules on the waypoint, and add a workload policy so its ztunnel only accepts mesh traffic that comes through the waypoint.
- **NetworkPolicy must make room.** Istio says ambient never bypasses NetworkPolicy, so your policies must allow inbound TCP 15008, and the link-local address ambient uses for kubelet health probes (`169.254.7.127/32`, plus an IPv6 address on dual-stack clusters), or probes may start failing when pods join.

That last point is the whole article in one detail: even Istio's newest data plane is designed to sit *on top of* network policies, not to replace them.

## The short version

- NetworkPolicy: L3/L4, per pod, enforced by the CNI, covers every pod and protocol, almost free. It decides who may connect.
- Istio: workload identity, mTLS and request-level authorization, plus gateways for north-south. It decides who is calling and what they may do.
- mTLS alone doesn't stop a compromised pod that's in the mesh. AuthorizationPolicy, deny by default, does.
- Run both on sensitive paths, and keep cloud permissions narrow so network access isn't data access.
- Roll out policies first, then PERMISSIVE to STRICT, then dry-run authorization, then enforce.

## Further reading

- [Kubernetes: Network Policies](https://kubernetes.io/docs/concepts/services-networking/network-policies/)
- [Istio: Security concepts](https://istio.io/latest/docs/concepts/security/)
- [Istio: PeerAuthentication reference](https://istio.io/latest/docs/reference/config/security/peer_authentication/)
- [Istio: AuthorizationPolicy reference](https://istio.io/latest/docs/reference/config/security/authorization-policy/)
- [Istio: Mutual TLS migration](https://istio.io/latest/docs/tasks/security/authentication/mtls-migration/)
- [Istio: Authorization dry run](https://istio.io/latest/docs/tasks/security/authorization/authz-dry-run/)
- [Istio: Security best practices](https://istio.io/latest/docs/ops/best-practices/security/)
- [Istio: Security model](https://istio.io/latest/docs/ops/deployment/security-model/)
- [Istio: Egress gateways](https://istio.io/latest/docs/tasks/traffic-management/egress/egress-gateway/)
- [Istio: Kubernetes Gateway API](https://istio.io/latest/docs/tasks/traffic-management/ingress/gateway-api/)
- [Istio: Ambient mode overview](https://istio.io/latest/docs/ambient/overview/)
- [Istio: Use Layer 4 security policy (ambient)](https://istio.io/latest/docs/ambient/usage/l4-policy/)
- [Istio: Use Layer 7 features (ambient)](https://istio.io/latest/docs/ambient/usage/l7-features/)
- [Istio: Ambient and Kubernetes NetworkPolicy](https://istio.io/latest/docs/ambient/usage/networkpolicy/)
- [Cilium: Layer 7 policies](https://docs.cilium.io/en/stable/security/policy/layer7/)
- [Cilium: Policy deny response handling](https://docs.cilium.io/en/stable/security/policy/intro/#policy-deny-response-handling)
