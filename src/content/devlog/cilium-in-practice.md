---
title: 'Cilium in practice: identities, network policies and debugging with Hubble'
description: 'How Cilium actually decides what traffic is allowed, installing it on AKS or your own cluster, writing L7 and FQDN policies, and the commands I use when a packet goes missing.'
date: 2026-09-10
tags: ['Cilium', 'Kubernetes', 'Networking', 'Security']
quiz:
  - q: "How does Cilium identify pods for policy?"
    options:
      - "By node name"
      - "By container ID"
      - "By identities derived from labels"
      - "By IP address"
    answer: 2
    why: "Identities survive IP churn: a restart changes the IP, not the identity."
  - q: "A pod restarts with a new IP. What changes in the policy map?"
    options:
      - "The node restarts"
      - "Nothing; only the IP-to-identity cache entry changes"
      - "Every rule is rewritten"
      - "The policy is deleted"
    answer: 1
    why: "Policy is keyed by identity, so only ipcache updates."
  - q: "Which tool shows why a packet was dropped?"
    options:
      - "hubble observe --verdict DROPPED"
      - "kubectl logs"
      - "ping"
      - "nslookup"
    answer: 0
    why: "Hubble shows source and destination identities, port and the drop reason."
---

I've written about [why Cilium replaces so many components](/devlog/cilium-killed-service-meshes-and-ingress-controllers). That post was the "why". This one is the "how": the mental model, the install, the policies I write most, and the debugging workflow I use when someone says "the network is broken".

## How Cilium thinks: identities, not IPs

Traditional network policy implementations translate rules into IP addresses: "pod A (10.244.1.7) may talk to pod B (10.244.3.12)". Every time a pod restarts and gets a new IP, rules on every node must be rewritten. In a busy cluster that's constant churn.

<!-- explainer:cilium-identity -->
<figure class="explainer" data-explainer aria-label="Explainer: Cilium maps pod labels to identities and enforces policy by identity in eBPF, so pod restarts don&#x27;t touch policy and unlabelled pods are dropped">
<div class="ex-stage">
<svg viewBox="0 0 800 400" role="img" aria-label="An api pod and a postgres pod with Cilium identities, an eBPF policy map allowing api to postgres on port 5432, and a frontend pod being denied">
<defs><path id="ci-ok" d="M150,110 L630,110"/><path id="ci-no" d="M150,318 L440,318"/></defs>
<image data-href="/devlog/icons/k8s/pod.svg" x="90" y="82" width="56" height="56"/><image data-href="/devlog/icons/k8s/pod.svg" x="634" y="82" width="56" height="56"/>
<g font-size="13" font-weight="600" fill="#171d2b" text-anchor="middle"><text x="118" y="156">api</text><text x="662" y="156">postgres</text></g>
<g font-size="11" font-family="IBM Plex Mono, monospace" text-anchor="middle" fill="#626c7d"><text x="118" y="172">app=api</text><text x="662" y="172">app=postgres</text></g>
<g font-size="12" font-weight="700" font-family="IBM Plex Mono, monospace" text-anchor="middle"><text x="118" y="70" fill="#2854d8">ID 31842</text><text x="662" y="70" fill="#2854d8">ID 20511</text></g>
<g font-size="11" font-family="IBM Plex Mono, monospace" text-anchor="middle" fill="#626c7d"><text x="118" y="188" data-to="3">10.244.1.17</text><text x="118" y="188" fill="#9a6700" data-from="4">10.244.2.40 (restarted)</text></g>
<line x1="150" y1="110" x2="630" y2="110" stroke="#c3cde0" stroke-width="2.5"/>
<g data-from="2"><rect x="290" y="196" width="220" height="66" rx="10" fill="#ffffff" stroke="#2854d8"/><text x="400" y="216" text-anchor="middle" font-size="11" font-weight="600" fill="#171d2b">eBPF policy map on every node</text><text x="400" y="238" text-anchor="middle" font-size="12" font-weight="700" fill="#2854d8" font-family="IBM Plex Mono, monospace">31842 → 20511 : 5432</text><text x="400" y="254" text-anchor="middle" font-size="10.5" fill="#626c7d" font-family="IBM Plex Mono, monospace">allow</text></g>
<g fill="#1a7f37" data-from="3" data-to="4"><circle r="5"><animateMotion dur="1.8s" repeatCount="indefinite"><mpath href="#ci-ok"/></animateMotion></circle><circle r="5"><animateMotion dur="1.8s" begin="-0.9s" repeatCount="indefinite"><mpath href="#ci-ok"/></animateMotion></circle><text x="390" y="98" text-anchor="middle" font-size="11" font-family="IBM Plex Mono, monospace">source ID 31842 → allowed</text></g>
<g data-from="4" data-to="4"><text x="400" y="300" text-anchor="middle" font-size="11" fill="#9a6700" font-family="IBM Plex Mono, monospace">new IP: one ipcache entry changes · the policy map doesn't</text></g>
<g data-from="5"><image data-href="/devlog/icons/k8s/pod.svg" x="90" y="290" width="56" height="56"/><text x="118" y="364" text-anchor="middle" font-size="13" font-weight="600" fill="#171d2b">frontend</text><text x="118" y="380" text-anchor="middle" font-size="11" fill="#626c7d" font-family="IBM Plex Mono, monospace">ID 9001</text><circle r="5" fill="#cf222e"><animateMotion dur="1.6s" repeatCount="indefinite"><mpath href="#ci-no"/></animateMotion></circle><text x="452" y="326" font-size="22" font-weight="700" fill="#cf222e">✕</text><text x="490" y="316" font-size="11" fill="#cf222e" font-family="IBM Plex Mono, monospace">no entry for 9001 → DROPPED</text><text x="490" y="334" font-size="11" fill="#626c7d" font-family="IBM Plex Mono, monospace">hubble: Policy denied</text></g>
</svg>
</div>
<div class="ex-bar" data-print-hide>
<button type="button" class="ex-btn" data-ex="prev" aria-label="Previous step">‹</button>
<button type="button" class="ex-btn ex-play" data-ex="play" aria-label="Play" aria-pressed="false"><span class="i-play">▶</span><span class="i-pause">❚❚</span></button>
<button type="button" class="ex-btn" data-ex="next" aria-label="Next step">›</button>
<div class="ex-progress" aria-hidden="true"><span></span><span></span><span></span><span></span><span></span></div>
</div>
<ol class="ex-steps">
<li value="1" data-duration="4500"><b>Labels become identities.</b> Every pod with the same identity-relevant labels gets the same numeric identity, on every node.</li>
<li value="2" data-duration="5000"><b>Policies compile to identity pairs.</b> "api may reach postgres on 5432" becomes one entry in an eBPF map: 31842 → 20511 : 5432.</li>
<li value="3" data-duration="5000"><b>Each packet is checked by identity.</b> The datapath looks up the source IP's identity, finds the allow entry and forwards.</li>
<li value="4" data-duration="5500"><b>The api pod restarts with a new IP.</b> Only the IP-to-identity entry changes; the policy map stays as it is. That's why Cilium scales with churn.</li>
<li value="5" data-duration="5500"><b>A pod without the label tries.</b> frontend has identity 9001, there's no entry for it, so the packet is dropped, and Hubble records exactly why.</li>
</ol>
</figure>
<!-- /explainer:cilium-identity -->

Cilium works with **security identities** instead:

1. Every pod becomes a Cilium **endpoint**.
2. Cilium takes the pod's identity-relevant labels (`app=api`, the namespace, the ServiceAccount...) and maps that label set to a numeric **identity**. Every pod with the same labels, on any node, gets the same identity.
3. Identities are stored cluster-wide (as `CiliumIdentity` resources by default), and each node keeps an **IP → identity** map in eBPF.
4. Policies are compiled into eBPF maps of "identity X may reach identity Y on port Z".

When a packet arrives, the datapath looks up the source identity and checks the policy map. A pod restarting with a new IP only changes one entry in the IP-to-identity map; the policy itself doesn't change. That's why Cilium stays fast with thousands of pods and lots of churn.

There are also **reserved identities** for things that aren't pods: `host`, `remote-node`, `kube-apiserver`, `world` (anything outside the cluster). You can use them in policies as **entities**.

```console
$ kubectl get ciliumidentities
$ kubectl get ciliumendpoints -n shop     # each pod, its identity and policy status
```

## The pieces

- **cilium-agent** (DaemonSet): one per node. Manages endpoints, compiles and loads eBPF programs, enforces policy, runs the per-node Envoy for L7 features.
- **cilium-operator** (Deployment): cluster-wide housekeeping such as IPAM and garbage-collecting identities.
- **Hubble** (in the agent) plus **Hubble Relay** (cluster-wide API) and optionally the **Hubble UI**: flow visibility.
- The **cilium CLI** on your laptop for install, status and tests, and **`cilium-dbg`** inside the agent pods for node-level debugging.

## Installing it

### On AKS

On AKS you don't install Cilium yourself: you choose **Azure CNI Powered by Cilium** as the dataplane, and Microsoft manages the agent. It's also the default network on AKS Automatic.

```console
$ az aks create \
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

```console
$ cilium install --version <version> \
  --set kubeProxyReplacement=true \
  --set k8sServiceHost=<api-server-address> \
  --set k8sServicePort=6443 \
  --set hubble.relay.enabled=true \
  --set hubble.ui.enabled=true

$ cilium status --wait
$ cilium connectivity test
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
    matchLabels:
      app: api
  ingress:
    - fromEndpoints:
        - matchLabels:
            app: frontend
      toPorts:
        - ports:
            - port: "8080"
              protocol: TCP
          rules:
            http:
              - method: GET
                path: "/api/.*"
              - method: POST
                path: "/api/orders"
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
    matchLabels:
      app: payments
  egress:
    # 1. DNS, through Cilium's DNS proxy, so it learns which IPs the names resolve to
    - toEndpoints:
        - matchLabels:
            k8s:io.kubernetes.pod.namespace: kube-system
            k8s:k8s-app: kube-dns
      toPorts:
        - ports:
            - port: "53"
              protocol: ANY
          rules:
            dns:
              - matchPattern: "*"
    # 2. HTTPS only to the names we allow
    - toFQDNs:
        - matchName: api.stripe.com
      toPorts:
        - ports:
            - port: "443"
              protocol: TCP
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

<!-- terminal:hubble-drops -->
<figure class="video">
<div class="video-scroll"><video data-autoplay muted loop playsinline controls preload="none" width="1280" height="780" data-poster="/media/terminals/hubble-drops.jpg" aria-label="Terminal recording: Recorded in my lab: a policy only lets the frontend call the api. The toolbox pod&#x27;s curl times out (exit 28) and Hubble shows why: both identities, the port, and Policy denied DROPPED."><source src="/media/terminals/hubble-drops.webm" type="video/webm"><source src="/media/terminals/hubble-drops.mp4" type="video/mp4"></video></div>
<details class="transcript"><summary>Transcript</summary><pre><code>$ kubectl -n shop exec toolbox -- curl -s -m 3 http://api/ ; echo "curl exit code: $?"
command terminated with exit code 28
curl exit code: 28
$ hubble observe -n shop --verdict DROPPED --last 3
Nov 18 16:57:10.831: shop/toolbox:34654 (ID:34730) &lt;&gt; shop/api-74cbf7b5c-cfstp:80 (ID:28215) Policy denied DROPPED (TCP Flags: SYN)
Nov 18 16:57:11.855: shop/toolbox:34654 (ID:34730) &lt;&gt; shop/api-74cbf7b5c-cfstp:80 (ID:28215) policy-verdict:none INGRESS DENIED (TCP Flags: SYN)
Nov 18 16:57:11.855: shop/toolbox:34654 (ID:34730) &lt;&gt; shop/api-74cbf7b5c-cfstp:80 (ID:28215) Policy denied DROPPED (TCP Flags: SYN)</code></pre></details>
<figcaption>Recorded in my lab: a policy only lets the frontend call the api. The toolbox pod's curl times out (exit 28) and Hubble shows why: both identities, the port, and Policy denied DROPPED.</figcaption>
</figure>
<!-- /terminal:hubble-drops -->

<!-- screenshot:hubble-ui-service-map -->

![Hubble UI showing the shop namespace service map and a live flow table](./images/hubble-ui-service-map.png)

<p class="img-caption">Hubble UI in my lab: the shop namespace's service map, built from real flows (frontend → api → redis). The toolbox's probes to ports 81 and 5432 leave the cluster as "world", and the table underneath lists each flow with its verdict.</p>

<!-- /screenshot:hubble-ui-service-map -->

```console
$ cilium hubble port-forward &        # Relay on localhost:4245

# everything dropped in a namespace, live
$ hubble observe --namespace shop --verdict DROPPED --follow

# why can't the API reach Postgres?
$ hubble observe --from-pod shop/api --to-pod shop/postgres --last 50

# DNS lookups from one pod (and NXDOMAIN answers)
$ hubble observe --pod shop/payments --protocol dns

# HTTP requests with status codes, if L7 visibility is enabled for that traffic
$ hubble observe --namespace shop --protocol http

# only policy decisions
$ hubble observe --namespace shop --type policy-verdict
```

A dropped flow tells you the source and destination identities, the port and the reason (`Policy denied`, `Stale or unroutable IP`, and so on). For "policy denied", the fix is in your policies, not the network. That single answer settles most "is it the network?" debates in minutes.

It's also why I stopped using ping for this: ICMP tells you nothing about whether port 5432 is allowed ([why ping is usually useless](/devlog/ping-is-usually-useless)). Run `nc -vz` from the source pod while `hubble observe` is running, and you see the exact verdict.

## When Hubble isn't enough: cilium-dbg on the node

Every agent pod has `cilium-dbg` for node-level state:

```console
CILIUM_POD=$(kubectl -n kube-system get pod -l k8s-app=cilium \
  --field-selector spec.nodeName=<node> -o name)

$ kubectl -n kube-system exec $CILIUM_POD -- cilium-dbg status --verbose
$ kubectl -n kube-system exec $CILIUM_POD -- cilium-dbg endpoint list          # endpoints, identities, policy enforcement
$ kubectl -n kube-system exec $CILIUM_POD -- cilium-dbg service list           # Service → backend mappings (kube-proxy replacement)
$ kubectl -n kube-system exec $CILIUM_POD -- cilium-dbg identity list
$ kubectl -n kube-system exec $CILIUM_POD -- cilium-dbg monitor --type drop    # live drops on this node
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
