---
title: 'Cilium killed service meshes and ingress controllers (for most clusters)'
description: 'A provocative title with a real point: one eBPF-based CNI now covers kube-proxy, policy, Gateway API, encryption and observability. Where that holds, and where you still want a mesh.'
date: 2026-09-08
tags: ['Cilium', 'Kubernetes', 'Networking', 'eBPF']
quiz:
  - q: "What made sidecar meshes expensive?"
    options:
      - "DNS lookups"
      - "Licences"
      - "A proxy in every pod: memory, CPU, latency and operational load"
      - "Larger images"
    answer: 2
    why: "Per-pod proxies multiply resource use and complicate upgrades."
  - q: "Where does Cilium enforce most of its networking?"
    options:
      - "In a central proxy"
      - "In the app"
      - "In iptables only"
      - "In eBPF in the kernel, with Envoy for L7 where needed"
    answer: 3
    why: "eBPF handles L3/L4; a per-node Envoy handles L7 policy and Gateway API."
  - q: "When do you still want a full service mesh?"
    options:
      - "Never"
      - "When you need advanced per-request traffic control and mTLS features beyond Cilium's"
      - "For DNS"
      - "For storage"
    answer: 1
    why: "Rich L7 traffic management can still justify a mesh."
---

A typical cluster from a few years ago had: a CNI for pod networking, kube-proxy for Services, an ingress controller, a service mesh with a sidecar in every pod for mTLS and traffic management, and a separate tool for network flow visibility. Five components, five upgrade cycles, five sets of CRDs, and a lot of YAML.

On the clusters I build now, most of that is one thing: **Cilium**. I hold both the Cilium and Istio associate certifications, so this isn't tribalism. It's what I've seen work.

## What Cilium covers

**Pod networking and NetworkPolicy.** The starting point, done in eBPF. On top of standard NetworkPolicy, `CiliumNetworkPolicy` adds L7 rules (HTTP methods and paths, DNS names, Kafka topics) and FQDN-based egress, like "this pod may only call `api.stripe.com`".

<!-- terminal:cilium-status -->
<figure class="video">
<div class="video-scroll"><video data-autoplay muted loop playsinline controls preload="none" width="1280" height="600" data-poster="/media/terminals/cilium-status.jpg" aria-label="Terminal recording: Recorded in my lab: four nodes on Kubernetes v1.37, with Cilium, its operator, Envoy and Hubble Relay healthy and managing every pod."><source src="/media/terminals/cilium-status.webm" type="video/webm"><source src="/media/terminals/cilium-status.mp4" type="video/mp4"></video></div>
<details class="transcript"><summary>Transcript</summary><pre><code>$ kubectl get nodes
NAME                   STATUS   ROLES           AGE    VERSION
devlog-control-plane   Ready    control-plane   165m   v1.37.0
devlog-worker          Ready    &lt;none&gt;          165m   v1.37.0
devlog-worker2         Ready    &lt;none&gt;          165m   v1.37.0
devlog-worker3         Ready    &lt;none&gt;          165m   v1.37.0
$ cilium status | grep -E 'Cilium:|Operator:|Envoy|Hubble Relay|Cluster Pods' /¯¯\__/¯¯\    Cilium:             OK
 \__/¯¯\__/    Operator:           OK
 /¯¯\__/¯¯\    Envoy DaemonSet:    OK
 \__/¯¯\__/    Hubble Relay:       OK
Cluster Pods:          34/35 managed by Cilium</code></pre></details>
<figcaption>Recorded in my lab: four nodes on Kubernetes v1.37, with Cilium, its operator, Envoy and Hubble Relay healthy and managing every pod.</figcaption>
</figure>
<!-- /terminal:cilium-status -->

**kube-proxy replacement.** Service load balancing in eBPF instead of iptables or IPVS. For pod-to-Service traffic, Cilium rewrites the destination at `connect()` time, so there's no per-packet NAT at all. Fewer iptables rules, faster updates in big clusters, and source IPs preserved for many paths. With kube-proxy's IPVS mode on its way out upstream, it's a good time to make this jump.

**Ingress and Gateway API.** Cilium implements Gateway API (and Ingress) using an Envoy proxy it manages on each node. No separate ingress controller Deployment. I covered the API itself in [Ingress vs Gateway API](/devlog/ingress-vs-gateway-api).

**Encryption.** Transparent WireGuard or IPsec between nodes, so pod traffic is encrypted on the wire without touching the apps.

**Mesh-style traffic management.** Cilium supports **GAMMA** (Gateway API for mesh): an `HTTPRoute` whose parent is a Service instead of a Gateway, giving you weighted routing, header matching and timeouts for east-west traffic, handled by the per-node Envoy.

**Observability.** **Hubble** shows every flow with source and destination identities, verdicts and the policy that dropped it, plus L7 details for HTTP, DNS and Kafka when enabled. "Why can't A talk to B?" becomes one command:

```console
$ hubble observe --from-pod shop/api --to-pod shop/postgres --verdict DROPPED
```

**Multi-cluster** with Cluster Mesh, and **egress gateways** for fixed outbound IPs.

## Why that matters: sidecars were expensive

The sidecar model put a proxy next to every pod. It worked, and it cost:

- CPU and memory per pod, multiplied by every replica of every service,
- start-up ordering problems (the app starts before its proxy is ready),
- upgrades that require restarting every workload to pick up a new proxy,
- an extra hop and extra latency on every request, in both directions,
- a large, complex control plane to operate.

Most teams I talked to installed a mesh for three things: **mTLS everywhere, visibility, and canary routing**. Cilium gives you encryption, Hubble and Gateway API weights without a single sidecar.

The rest of the industry reached the same conclusion: Istio's **ambient mode** also drops sidecars, using a per-node `ztunnel` for L4 and optional per-namespace waypoint proxies for L7. Recent Cilium versions even integrate with ztunnel. Sidecar-free is now the mainstream direction, not a Cilium-only idea.

## Where you still want a real mesh

The title says "most clusters" on purpose. A dedicated mesh still earns its place when you need:

- **Strong per-workload identity with certificate-based mTLS** that auditors can verify, and authorisation policies based on those identities. Cilium's transparent encryption protects the wire, but node-level encryption isn't the same thing as each workload presenting its own certificate. Cilium has mutual authentication features; check their maturity in the version you run before you sell them to a security team.
- **Rich per-service resilience**: retries with budgets, outlier detection, circuit breaking, fault injection, configured per route and per client.
- **Complex multi-cluster traffic policy**: locality-aware failover and weighting across clusters and regions.
- **Non-Kubernetes workloads** (VMs) that must join the same identity and policy domain.

If none of those are on your requirements list, you probably don't need a mesh. If one is, Istio ambient on top of Cilium is a perfectly reasonable combination.

## The trade-offs of putting everything in one component

- **Your CNI is now critical for everything.** A Cilium upgrade touches networking, policy, Services and ingress at once. Test upgrades in a staging cluster first, read the upgrade notes every time, and roll the agent DaemonSet gradually.
- **Kernel requirements.** Advanced features need recent kernels. Check what your node images run ([Azure Linux and Amazon Linux](/devlog/azure-linux-vs-amazon-linux) have different defaults).
- **Managed offerings vary.** Some managed Kubernetes services ship a Cilium-based datapath with a subset of features. Know which features you actually get before designing around them.
- **Gateway API on Cilium needs kube-proxy replacement enabled**, so it's an architecture decision, not a toggle.

For the hands-on side (identities, policies, Hubble and `cilium-dbg`), see [Cilium in practice](/devlog/cilium-in-practice).

## The short version

- Cilium covers networking, policy, Service load balancing, Gateway API, encryption, GAMMA routing and flow visibility in one eBPF-based component.
- Most teams installed a mesh for mTLS, visibility and canaries; Cilium covers most of that without sidecars.
- Keep a mesh for workload-identity mTLS, advanced resilience, complex multi-cluster or VMs.
- One component doing everything raises the stakes of its upgrades. Stage them.
