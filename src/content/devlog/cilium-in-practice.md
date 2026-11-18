---
title: 'Cilium in practice: identities, network policies and debugging with Hubble'
description: 'How Cilium actually decides what traffic is allowed, installing it on AKS or your own cluster, writing L7 and FQDN policies, and the commands I use when a packet goes missing.'
date: 2026-09-10
tags: ['Cilium', 'Kubernetes', 'Networking', 'Security']
---

I've written about [why Cilium replaces so many components](/devlog/cilium-killed-service-meshes-and-ingress-controllers). That post was the "why". This one is the "how": the mental model, the install, the policies I write most, and the debugging workflow I use when someone says "the network is broken".

## How Cilium thinks: identities, not IPs

Traditional network policy implementations translate rules into IP addresses: "pod A (10.244.1.7) may talk to pod B (10.244.3.12)". Every time a pod restarts and gets a new IP, rules on every node must be rewritten. In a busy cluster that's constant churn.

<figure class="flow" data-reveal aria-label="A pod&#x27;s labels map to a numeric identity, the identity is checked against eBPF policy maps, and the datapath returns a verdict">
<div class="flow-row"><div class="flow-node">Pod labels<small>app=api · ns=shop</small></div><div class="flow-edge" aria-hidden="true"><i></i></div><div class="flow-node is-accent">Identity<small>ID 31842</small></div><div class="flow-edge" aria-hidden="true"><i></i><em>lookup</em></div><div class="flow-node">eBPF policy map<small>31842 → 20511 :5432</small></div><div class="flow-edge" aria-hidden="true"><i></i></div><div class="flow-node">Verdict<small>forward or drop</small></div></div>
<figcaption>A new pod IP changes one map entry; the policy itself stays the same.</figcaption>
</figure>

Cilium works with **security identities** instead:

1. Every pod becomes a Cilium **endpoint**.
2. Cilium takes the pod's identity-relevant labels (`app=api`, the namespace, the ServiceAccount...) and maps that label set to a numeric **identity**. Every pod with the same labels, on any node, gets the same identity.
3. Identities are stored cluster-wide (as `CiliumIdentity` resources by default), and each node keeps an **IP → identity** map in eBPF.
4. Policies are compiled into eBPF maps of "identity X may reach identity Y on port Z".

When a packet arrives, the datapath looks up the source identity and checks the policy map. A pod restarting with a new IP only changes one entry in the IP-to-identity map; the policy itself doesn't change. That's why Cilium stays fast with thousands of pods and lots of churn.

There are also **reserved identities** for things that aren't pods: `host`, `remote-node`, `kube-apiserver`, `world` (anything outside the cluster). You can use them in policies as **entities**.

```bash
kubectl get ciliumidentities
kubectl get ciliumendpoints -n shop     # each pod, its identity and policy status
```

## The pieces

- **cilium-agent** (DaemonSet): one per node. Manages endpoints, compiles and loads eBPF programs, enforces policy, runs the per-node Envoy for L7 features.
- **cilium-operator** (Deployment): cluster-wide housekeeping such as IPAM and garbage-collecting identities.
- **Hubble** (in the agent) plus **Hubble Relay** (cluster-wide API) and optionally the **Hubble UI**: flow visibility.
- The **cilium CLI** on your laptop for install, status and tests, and **`cilium-dbg`** inside the agent pods for node-level debugging.

## Installing it

### On AKS

On AKS you don't install Cilium yourself: you choose **Azure CNI Powered by Cilium** as the dataplane, and Microsoft manages the agent. It's also the default network on AKS Automatic.

```bash
az aks create \
  --resource-group rg-platform --name aks-prod \
  --network-plugin azure \
  --network-plugin-mode overlay \
  --network-dataplane cilium \
  --enable-acns
```

- `--network-plugin-mode overlay` gives pods IPs from a separate CIDR, so they don't consume VNet addresses. It's the right choice for most clusters.
- `--enable-acns` turns on **Advanced Container Networking Services**: Hubble-based flow logs and metrics, plus FQDN filtering. L7 policies need an extra setting.

Know the managed limitations before designing around features: for example, `ipBlock` rules can't be used to allow node or pod IPs (use selectors instead), and policies don't apply to `hostNetwork` pods. Check the AKS docs for the current list; it shrinks with every release.

### On your own cluster

With the cilium CLI, replacing kube-proxy from day one:

```bash
cilium install --version <version> \
  --set kubeProxyReplacement=true \
  --set k8sServiceHost=<api-server-address> \
  --set k8sServicePort=6443 \
  --set hubble.relay.enabled=true \
  --set hubble.ui.enabled=true

cilium status --wait
cilium connectivity test
```

`k8sServiceHost` and `k8sServicePort` are needed because without kube-proxy, nothing else tells the agent how to reach the API server before Service routing works. In production I install with Helm through GitOps, but the values are the same.

`cilium connectivity test` deploys test workloads into a dedicated namespace and checks dozens of paths: pod to pod, pod to Service, node to pod, egress, policies. Run it after every install and every upgrade.

## Network policies, the Cilium way

Standard Kubernetes `NetworkPolicy` works with Cilium unchanged. `CiliumNetworkPolicy` adds what NetworkPolicy can't express.

The rule that surprises people is the same in both: **a pod with no policy selecting it allows everything. As soon as one policy selects it for ingress (or egress), everything not explicitly allowed in that direction is denied.**

### L7: allow specific HTTP calls

```yaml
apiVersion: cilium.io/v2
kind: CiliumNetworkPolicy
metadata:
  name: api-from-frontend
  namespace: shop
spec:
  endpointSelector:
    matchLabels: { app: api }
  ingress:
    - fromEndpoints:
        - matchLabels: { app: frontend }
      toPorts:
        - ports: [{ port: "8080", protocol: TCP }]
          rules:
            http:
              - { method: GET, path: "/api/.*" }
              - { method: POST, path: "/api/orders" }
```

The frontend can `GET` anything under `/api/` and `POST` orders. Anything else gets an HTTP 403 from Cilium's Envoy, not a silent drop, which makes it easy to spot. L7 rules route the traffic through the proxy, so use them where they add value, not on every port.

### FQDN egress: "this pod may only call api.stripe.com"

```yaml
apiVersion: cilium.io/v2
kind: CiliumNetworkPolicy
metadata:
  name: payments-egress
  namespace: shop
spec:
  endpointSelector:
    matchLabels: { app: payments }
  egress:
    # 1. DNS, through Cilium's DNS proxy, so it learns which IPs the names resolve to
    - toEndpoints:
        - matchLabels:
            k8s:io.kubernetes.pod.namespace: kube-system
            k8s:k8s-app: kube-dns
      toPorts:
        - ports: [{ port: "53", protocol: ANY }]
          rules:
            dns:
              - matchPattern: "*"
    # 2. HTTPS only to the names we allow
    - toFQDNs:
        - matchName: api.stripe.com
      toPorts:
        - ports: [{ port: "443", protocol: TCP }]
```

The first rule is the one everyone forgets. Without a DNS rule, Cilium never sees the lookups, never learns the IPs behind `api.stripe.com`, and the `toFQDNs` rule matches nothing. The pod's DNS also breaks, because egress is now default-deny.

### Entities and cluster-wide policies

```yaml
egress:
  - toEntities: ["kube-apiserver"]     # operators and controllers that talk to the API
  - toEntities: ["world"]              # anything outside the cluster (use sparingly)
```

`CiliumClusterwideNetworkPolicy` applies across namespaces, which is how I set baselines like "every namespace can reach DNS" or "nothing reaches the cloud metadata endpoint except approved pods".

### Roll out with audit mode

Turning on default-deny in a live namespace is how outages happen. Cilium has a **policy audit mode**: policies are evaluated, violations are reported as `AUDIT` verdicts in Hubble, but nothing is dropped. Enable it (cluster-wide with the `policyAuditMode` setting, or per endpoint), deploy your policies, watch Hubble for a few days, fix what would have broken, then switch enforcement on.

## Debugging with Hubble

This is the part that changed my day-to-day the most. Instead of guessing, I ask Hubble what happened to the traffic.

<figure class="term" data-reveal aria-label="Terminal: hubble observe">
<div class="term-bar" aria-hidden="true"><span></span><span></span><span></span><b>hubble observe</b></div>
<pre><code><span class="tl c"><i>$</i> hubble observe --namespace shop --verdict DROPPED --last 2</span>
<span class="tl o">Nov 18 09:14:03.512: shop/api-6d4b9-x7k2p:48210 (ID:31842) &lt;&gt; shop/postgres-0:5432 (ID:20511) <span class="err">policy-verdict:none INGRESS DENIED</span> (TCP Flags: SYN)</span>
<span class="tl o">Nov 18 09:14:03.512: shop/api-6d4b9-x7k2p:48210 (ID:31842) &lt;&gt; shop/postgres-0:5432 (ID:20511) <span class="err">Policy denied DROPPED</span> (TCP Flags: SYN)</span><span class="term-cursor" aria-hidden="true"></span></code></pre>
<figcaption>Source and destination identities, the port and the reason, in one line.</figcaption>
</figure>

```bash
cilium hubble port-forward &        # Relay on localhost:4245

# everything dropped in a namespace, live
hubble observe --namespace shop --verdict DROPPED --follow

# why can't the API reach Postgres?
hubble observe --from-pod shop/api --to-pod shop/postgres --last 50

# DNS lookups from one pod (and NXDOMAIN answers)
hubble observe --pod shop/payments --protocol dns

# HTTP requests with status codes, if L7 visibility is enabled for that traffic
hubble observe --namespace shop --protocol http

# only policy decisions
hubble observe --namespace shop --type policy-verdict
```

A dropped flow tells you the source and destination identities, the port and the reason (`Policy denied`, `Stale or unroutable IP`, and so on). For "policy denied", the fix is in your policies, not the network. That single answer settles most "is it the network?" debates in minutes.

It's also why I stopped using ping for this: ICMP tells you nothing about whether port 5432 is allowed ([why ping is usually useless](/devlog/ping-is-usually-useless)). Run `nc -vz` from the source pod while `hubble observe` is running, and you see the exact verdict.

## When Hubble isn't enough: cilium-dbg on the node

Every agent pod has `cilium-dbg` for node-level state:

```bash
CILIUM_POD=$(kubectl -n kube-system get pod -l k8s-app=cilium \
  --field-selector spec.nodeName=<node> -o name)

kubectl -n kube-system exec $CILIUM_POD -- cilium-dbg status --verbose
kubectl -n kube-system exec $CILIUM_POD -- cilium-dbg endpoint list          # endpoints, identities, policy enforcement
kubectl -n kube-system exec $CILIUM_POD -- cilium-dbg service list           # Service → backend mappings (kube-proxy replacement)
kubectl -n kube-system exec $CILIUM_POD -- cilium-dbg identity list
kubectl -n kube-system exec $CILIUM_POD -- cilium-dbg monitor --type drop    # live drops on this node
```

`service list` is the one to check when a Service works on some nodes and not others: it shows what that node's eBPF load balancer thinks the backends are. Pair it with what I covered in [eBPF for infrastructure engineers](/devlog/ebpf) and [isolating traffic to a single pod](/devlog/isolating-traffic-to-a-single-pod), and there isn't much left that can hide.

## Things that bit me

- **The missing DNS rule** in FQDN policies, described above. Every single time someone new writes one.
- **`hostNetwork` pods** use the node's identity, so per-pod policies don't apply to them.
- **Labels change identities.** Adding a label that's identity-relevant (for example a per-build label) creates a new identity per value. Thousands of identities slow everything down. Cilium excludes common high-cardinality labels by default; review the label filter if you add your own.
- **MTU with tunnelling.** VXLAN or Geneve adds headers. If pod MTU isn't lowered accordingly, large packets get dropped while small ones work, which looks like "TLS hangs but curl to /healthz works".
- **Upgrades.** Cilium touches networking, policy, Services and ingress at once. I upgrade one minor version at a time, on the latest patch of the current minor first, read the upgrade notes every time, run the preflight check, and run `cilium connectivity test` in staging before production.

## The short version

- Cilium enforces policy by identity (a label set), not by IP, which is why it scales with churn.
- On AKS, choose Azure CNI Powered by Cilium with overlay, plus ACNS for Hubble and FQDN filtering.
- `CiliumNetworkPolicy` adds L7 HTTP rules, FQDN egress (don't forget the DNS rule) and entities like `world` and `kube-apiserver`.
- Roll out with policy audit mode, then debug with `hubble observe --verdict DROPPED` and `cilium-dbg` on the node.
