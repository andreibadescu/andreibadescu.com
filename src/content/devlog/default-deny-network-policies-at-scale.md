---
title: 'Default deny with a thousand services: build the system, not the policies'
description: 'Default deny is easy to switch on and hard to live with at scale. How I split ownership, generate policies from a small per-service declaration, roll out with Cilium audit mode and keep it correct in CI.'
date: 2026-12-08
tags: ['Kubernetes', 'Security', 'Networking', 'Cilium', 'Platform Engineering']
quiz:
  - q: "In a Kubernetes NetworkPolicy, what does `podSelector: {}` in the spec select?"
    options:
      - "No pods"
      - "Only pods without labels"
      - "Every pod in the policy's namespace"
      - "Every pod in the cluster"
    answer: 2
    why: "An empty selector matches everything in scope, and a NetworkPolicy's scope is its own namespace."
  - q: "You want no pod to reach the cloud metadata endpoint, whatever its own policies allow. What expresses that?"
    options:
      - "A Kubernetes NetworkPolicy with a deny rule"
      - "An egressDeny rule in a CiliumClusterwideNetworkPolicy"
      - "Removing the DNS rule"
      - "An empty egress list"
    answer: 1
    why: "NetworkPolicy only has allow rules. Cilium deny rules take precedence over any allow, including those in NetworkPolicy."
  - q: "What does Cilium's policy audit mode do?"
    options:
      - "Drops denied traffic and logs it"
      - "Only applies policies to new pods"
      - "Turns Hubble off to save resources"
      - "Allows all traffic and reports what policy would have dropped as AUDIT verdicts"
    answer: 3
    why: "Nothing is enforced while it's on, so you see the would-be drops in Hubble without breaking anything."
---

You've switched on default deny. Now there are a thousand services on the cluster, and the question is how the right traffic keeps getting through while the wrong traffic doesn't. The usual answer is "watch the traffic in Hubble, map it, write the policies, test". That's right for ten services. For a thousand, it turns the platform team into a ticket queue that every release waits on. The answer that scales is a system: the platform team doesn't write the policies, it builds the thing that writes them, and each service team declares its own traffic next to its code.

This is how I'd build that system with Kubernetes NetworkPolicy and Cilium. For how Cilium enforces policy underneath (identities, eBPF, Hubble basics), see [Cilium in practice](/devlog/cilium-in-practice).

## Why "observe, map, write" doesn't scale

Hand-written policies fail at scale for three reasons:

- **Nobody owns them.** The platform team writes a policy for a service it doesn't know. When the service adds a dependency, the policy is wrong and nobody notices until something gets dropped.
- **Observation only shows what already happened.** A month-end batch job or a failover path that didn't run while you were watching won't be in the map.
- **Every change waits on one team.** A new caller means a ticket, and a release waits for it.

The fix is to split the work by who knows the answer.

## Split the ownership

**The platform team owns a cluster-wide baseline.** It switches on default deny for ingress and egress, and allows only what every workload needs: DNS, the monitoring scrape, the gateway, any node-local agents. It also holds the few rules nobody is allowed to override.

**Service teams own their allow rules**, in their own repository or Helm chart: who may call me, on which port, and what I call.

With Cilium, the baseline is one `CiliumClusterwideNetworkPolicy`. In Cilium, an endpoint goes into default deny for a direction as soon as any policy with rules in that direction selects it. So this policy is the default deny, with the shared exceptions built in:

```yaml
apiVersion: cilium.io/v2
kind: CiliumClusterwideNetworkPolicy
metadata:
  name: platform-baseline
spec:
  description: "Default deny for enrolled namespaces, plus what every workload needs"
  endpointSelector:
    matchExpressions:
      - key: io.kubernetes.pod.namespace
        operator: In
        values:
          - shop
          - payments
  ingress:
    # Prometheus scrapes the port named "metrics"
    - fromEndpoints:
        - matchLabels:
            k8s:io.kubernetes.pod.namespace: monitoring
            app.kubernetes.io/name: prometheus
      toPorts:
        - ports:
            - port: "metrics"
              protocol: TCP
    # Cilium's own Gateway API / Ingress (Envoy) shows up as the ingress entity
    - fromEntities:
        - ingress
  egress:
    # DNS through Cilium's DNS proxy, which toFQDNs rules depend on
    - toEndpoints:
        - matchLabels:
            k8s:io.kubernetes.pod.namespace: kube-system
            k8s:k8s-app: kube-dns
      toPorts:
        - ports:
            - port: "53"
              protocol: UDP
            - port: "53"
              protocol: TCP
          rules:
            dns:
              - matchPattern: "*"
    # A node-local agent, for example an OpenTelemetry collector DaemonSet
    - toEndpoints:
        - matchLabels:
            k8s:io.kubernetes.pod.namespace: observability
            app.kubernetes.io/name: otel-agent
      toPorts:
        - ports:
            - port: "4317"
              protocol: TCP
  egressDeny:
    # No service policy can allow this
    - toCIDR:
        - 169.254.169.254/32
```

A few notes on it:

- **The namespace list is the rollout switch.** Enrolling a namespace is a one-line PR. Platform namespaces (`kube-system`, monitoring, the gateway) stay out and get their own policies, written by the platform team.
- **The gateway rule** opens pods to the shared gateway; routes still decide what's actually exposed. If you want it tighter, move it into the service template as a "this service has a route" flag. With a gateway that runs as ordinary pods (not Cilium's Envoy), select its namespace and labels instead of the `ingress` entity.
- **`egressDeny`** is what vanilla NetworkPolicy can't do. Cilium deny rules take precedence over allow rules, whether those come from a `CiliumNetworkPolicy`, a `CiliumClusterwideNetworkPolicy` or a Kubernetes `NetworkPolicy`.

Without Cilium, you can do the same with plain NetworkPolicy, per namespace: a `default-deny-all` policy (`podSelector: {}`, both `policyTypes`) plus an allow-DNS policy, created whenever a namespace is created by whatever provisions namespaces. A Kyverno generate rule can do it too. Upstream, the SIG Network `ClusterNetworkPolicy` API (an alpha CRD, with Admin and Baseline tiers) is meant for exactly this kind of cluster-wide baseline, and Cilium 1.20 supports it. I'd watch it, but I'd build on the APIs above today.

## Make it declarative and reviewable

Service teams shouldn't write NetworkPolicy YAML either. They fill in a small declaration in their chart's values, and a shared template owned by the platform team renders it. The PR that changes a service's traffic is reviewed like any other code, and GitOps (Argo CD, Flux) deploys it.

<figure class="flow" data-reveal aria-label="A service's values file is rendered by the platform's shared template, reviewed and tested in a pull request, and deployed by GitOps next to the platform baseline">
<div class="flow-row"><div class="flow-node">values.yaml<small>service repo · callers, dependencies</small></div><div class="flow-edge" aria-hidden="true"><i></i><em>render</em></div><div class="flow-node is-accent">Shared template<small>platform chart</small></div><div class="flow-edge" aria-hidden="true"><i></i><em>review + CI</em></div><div class="flow-node">Pull request<small>CODEOWNERS · policy tests</small></div><div class="flow-edge" aria-hidden="true"><i></i><em>GitOps</em></div><div class="flow-node">Cluster<small>baseline + service policies</small></div></div>
<figcaption>The service team declares, the platform template renders, review and tests gate the change.</figcaption>
</figure>

The declaration for an `orders` service in the `shop` namespace:

```yaml
networkPolicy:
  callers:
    - namespace: shop
      app: checkout
      ports:
        - 8080
    - namespace: shop
      app: frontend
      ports:
        - 8080
  dependencies:
    - namespace: payments
      app: payments-api
      ports:
        - 8443
  externalHosts:
    - name: api.stripe.com
      ports:
        - 443
```

The ingress half of the shared template (egress mirrors it with `to`):

```yaml
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: {{ include "svc.name" . }}
spec:
  podSelector:
    matchLabels:
      app.kubernetes.io/name: {{ include "svc.name" . }}
  policyTypes:
    - Ingress
    - Egress
  ingress:
    {{- range .Values.networkPolicy.callers }}
    - from:
        - namespaceSelector:
            matchLabels:
              kubernetes.io/metadata.name: {{ .namespace }}
          podSelector:
            matchLabels:
              app.kubernetes.io/name: {{ .app }}
      ports:
        {{- range .ports }}
        - protocol: TCP
          port: {{ . }}
        {{- end }}
    {{- end }}
```

And what it renders:

```yaml
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: orders
spec:
  podSelector:
    matchLabels:
      app.kubernetes.io/name: orders
  policyTypes:
    - Ingress
    - Egress
  ingress:
    - from:
        - namespaceSelector:
            matchLabels:
              kubernetes.io/metadata.name: shop
          podSelector:
            matchLabels:
              app.kubernetes.io/name: checkout
      ports:
        - protocol: TCP
          port: 8080
    - from:
        - namespaceSelector:
            matchLabels:
              kubernetes.io/metadata.name: shop
          podSelector:
            matchLabels:
              app.kubernetes.io/name: frontend
      ports:
        - protocol: TCP
          port: 8080
  egress:
    - to:
        - namespaceSelector:
            matchLabels:
              kubernetes.io/metadata.name: payments
          podSelector:
            matchLabels:
              app.kubernetes.io/name: payments-api
      ports:
        - protocol: TCP
          port: 8443
```

Why I like this shape:

- **The team that knows the answer writes it**, in a format that's hard to get wrong. Nobody hand-indents a `from` peer.
- **Both sides declare.** `orders` lists `payments-api` as a dependency, and `payments-api` lists `orders` as a caller. NetworkPolicy needs both: the connection only works if the source's egress and the destination's ingress both allow it. A mismatch fails in review or CI, not in production.
- **The template encodes the conventions once**: always the namespace and the pod together, always the standard labels, never IPs.

## Select by identity, never by IP

Pod IPs change on every restart, so policies should select by labels.

- **Namespaces by name**, using the `kubernetes.io/metadata.name` label. The control plane sets it on every namespace, and it can't be changed.
- **Pods by one agreed label**, such as `app.kubernetes.io/name` from the Kubernetes recommended labels. Enforce it at admission, or the template's selectors will match nothing. A built-in `ValidatingAdmissionPolicy` (stable since 1.30) is enough; Kyverno or Gatekeeper work too:

```yaml
apiVersion: admissionregistration.k8s.io/v1
kind: ValidatingAdmissionPolicy
metadata:
  name: require-app-name-label
spec:
  failurePolicy: Fail
  matchConstraints:
    resourceRules:
      - apiGroups:
          - apps
        apiVersions:
          - v1
        operations:
          - CREATE
          - UPDATE
        resources:
          - deployments
          - statefulsets
          - daemonsets
  validations:
    - expression: "has(object.spec.template.metadata.labels) && 'app.kubernetes.io/name' in object.spec.template.metadata.labels"
      message: "Pod templates must set app.kubernetes.io/name; network policies select on it."
```

  It needs a `ValidatingAdmissionPolicyBinding` with `validationActions` set to `Deny` (or `Warn` first). I check workload templates rather than Pods so the error shows up on `apply`, not later on a ReplicaSet.

- **ServiceAccounts**, where the CNI supports them. Vanilla NetworkPolicy can only select pods, namespaces and IP blocks, but Cilium exposes the ServiceAccount as the `io.cilium.k8s.policy.serviceaccount` label, usable in any selector.
- **External dependencies by name.** The `externalHosts` entry above renders a `CiliumNetworkPolicy` with a `toFQDNs` rule (`matchName: api.stripe.com`, port 443). Cilium learns the IPs behind the name from DNS answers, which is why the baseline's DNS rule goes through the DNS proxy.

Labels are only as trustworthy as whoever can create pods. Anyone who can create pods in a namespace can give them any label or any of that namespace's ServiceAccounts. That's why the template always pairs the pod selector with a namespace selector: the namespace is the real trust boundary, and RBAC guards it.

## Roll out without an outage

Cilium's **policy audit mode** lets you see what the policies would drop without dropping anything. It's set for the whole agent (Helm value `policyAuditMode=true`, agent flag `--policy-audit-mode`) or per endpoint with `cilium-dbg endpoint config <id> PolicyAuditMode=Enabled`. The per-endpoint setting resets when the agent restarts, so it's for debugging one workload, not for a rollout. While audit mode is on, nothing is enforced on that node, so don't leave it on in production. On managed Cilium, check whether you can change it at all.

Because the switch is per agent, I use it to discover, and the baseline's namespace list to enforce:

1. **Discover.** Before anything is enforced, turn audit mode on, apply the baseline for every application namespace and let the teams ship their declarations. Watch the would-be drops for long enough to catch weekly jobs and failovers:

```console
$ hubble observe --type policy-verdict --verdict AUDIT --namespace shop --follow
$ hubble observe --type policy-verdict --verdict AUDIT --to-namespace payments -o json
```

   Each one gives the source and destination identities, the port and the direction. Each is a line missing from someone's declaration, or traffic that shouldn't exist.
2. **Narrow, then enforce.** Cut the baseline's list down to the namespaces with no AUDIT verdicts left, then turn audit mode off (`policyAuditMode=false`) and restart the Cilium agents so they pick it up.
3. **Enrol the rest**, a few namespaces per PR.

One catch: a NetworkPolicy that selects a pod isolates it on its own, so turning audit mode off also enforces every service policy already deployed. If you want the baseline to be the only switch, have the template render `CiliumNetworkPolicy` with `enableDefaultDeny` set to `false` for ingress and egress. Policies like that are ignored when Cilium decides whether a pod is in default deny, so they only ever add allows. That doesn't work for L7 rules: an L7 rule without an allow-all still drops traffic.

When something breaks after enforcement, ask Hubble before touching a policy:

```console
$ hubble observe --namespace shop --verdict DROPPED --follow
$ hubble observe --from-pod shop/orders --drop-reason-desc POLICY_DENIED --last 20 -o json
```

Look at `drop_reason_desc` first. `POLICY_DENIED` means the fix is in a declaration; anything else is a network problem, not a policy one. The direction tells you which side's declaration is missing the line: an egress drop is on the caller, an ingress drop on the callee. The source labels tell you who is actually calling, which is often not who you expected. Recent versions also name the policies involved (`ingress_allowed_by`, `egress_denied_by` and similar fields), and Cilium 1.20 extended that to audit verdicts. To find the packet itself, see [Wireshark for Kubernetes](/devlog/wireshark-for-kubernetes) and [isolating traffic to a single pod](/devlog/isolating-traffic-to-a-single-pod).

## Keep it correct over time

Policies drift the day after rollout. Three things keep them honest:

- **Tests in CI, generated from the same declaration.** A render test (helm-unittest, or a golden-file diff) catches template mistakes. A connectivity job does the rest: spin up kind with Cilium, apply the baseline and the rendered policies, start probe pods with each declared caller's labels plus one stranger, and check that the declared calls connect and the stranger's don't.

```console
$ helm template orders ./chart -f values.yaml > rendered.yaml
$ kubectl apply -f baseline.yaml -f rendered.yaml
$ kubectl -n shop exec probe-checkout -- nc -z -w 3 orders 8080
$ kubectl -n shop exec probe-stranger -- nc -z -w 3 orders 8080
```

  The first probe must succeed and the second must fail.
- **Alerts on drops along declared paths.** Enable the Hubble `drop` metric with labels (`hubble.metrics.enabled` entry `drop:labelsContext=source_namespace,source_workload,destination_namespace,destination_workload`), then alert when a pair that's in someone's declaration shows `POLICY_DENIED` drops. Drops from strangers are the policy working; drops on a declared path are an incident:

```text
sum by (source_workload, destination_workload) (
  rate(hubble_drop_total{reason="POLICY_DENIED", destination_namespace="shop", destination_workload="orders", source_workload=~"checkout|frontend"}[5m])
) > 0
```

  The chart can render that rule from `callers` too.
- **Ownership in CODEOWNERS** (or your platform's equivalent). The platform team owns the baseline and the shared template. Each service team owns its `values.yaml`. Changes that widen exposure, like egress to `world` or a new caller from another namespace, can require a platform reviewer in CI.

## The pitfalls everyone hits

- **Forgetting DNS egress.** Default-deny egress blocks DNS too, and the Kubernetes docs warn about it. Everything breaks, and it looks like a network outage. It's the first line of the baseline for that reason.
- **Health checks.** NetworkPolicy always allows traffic from the pod's own node, and Cilium lets the local node reach its pods by default (the `allow-localhost` agent option), so kubelet probes keep working. Checks from anywhere else don't get that pass: a `hostNetwork` agent on another node arrives as `remote-node`, and cloud load balancer probes arrive from outside.
- **Webhooks.** The API server has to reach admission webhook pods, and operators have to reach the API server. In Cilium that's `fromEntities` and `toEntities` with `kube-apiserver`. On AKS and GKE, the Cilium docs warn the entity may not match ingress traffic from the control plane, and suggest `fromEntities: cluster` on just the webhook port. Check in Hubble what it actually arrives as.
- **Empty selectors mean "all".** `podSelector: {}` in the spec selects every pod in the namespace, and `namespaceSelector: {}` in a peer selects every namespace. One YAML dash also changes the meaning: `namespaceSelector` and `podSelector` in one `from` entry is an AND, but as two entries it's an OR, which can open a pod to a whole namespace. And an `ingress` list holding one empty rule (`- {}`) means opposite things: in NetworkPolicy it allows everything, in a `CiliumNetworkPolicy` it allows nothing.
- **NetworkPolicy is additive.** Policies never conflict: what's allowed is the union of every policy that selects the pod, and there are no deny rules. You can't take something away by adding another NetworkPolicy. For a rule nobody may override, use a Cilium `ingressDeny` or `egressDeny`. Cilium deny rules don't support L7 or `toFQDNs`.

## The short version

- Don't write a thousand policies; build the template that writes them.
- The platform team owns a cluster-wide baseline: default deny, DNS, monitoring, the gateway, node agents, and the few hard denies.
- Service teams declare callers, dependencies and external hosts in their own values; a shared template renders them, reviewed in the PR and deployed by GitOps.
- Select by namespace name and one enforced label, never IPs; FQDN rules for anything outside the cluster.
- Discover with audit mode, enforce by growing the baseline's namespace list, debug with `hubble observe --verdict DROPPED`.
- Test the declared paths in CI, alert on drops along them, and put the files in CODEOWNERS.

To see how this compares with doing the same in a service mesh, read [NetworkPolicy vs Istio](/devlog/network-policy-vs-istio). For the cluster-level controls around it, see [hardening AKS](/devlog/hardening-aks).

## Further reading

- [Network Policies](https://kubernetes.io/docs/concepts/services-networking/network-policies/), Kubernetes documentation
- [Validating Admission Policy](https://kubernetes.io/docs/reference/access-authn-authz/validating-admission-policy/), Kubernetes documentation
- [Policy Enforcement Modes](https://docs.cilium.io/en/stable/security/policy/intro/), Cilium documentation
- [Using Kubernetes Constructs In Policy](https://docs.cilium.io/en/stable/security/policy/kubernetes/), Cilium documentation
- [Layer 3 policies: entities and DNS-based rules](https://docs.cilium.io/en/stable/security/policy/layer3/), Cilium documentation
- [Deny Policies](https://docs.cilium.io/en/stable/security/policy/deny/), Cilium documentation
- [Creating Policies from Verdicts (policy audit mode)](https://docs.cilium.io/en/stable/security/policy-creation/), Cilium documentation
- [Monitoring & Metrics: Hubble metrics](https://docs.cilium.io/en/stable/observability/metrics/), Cilium documentation
- [Hubble flow API reference](https://docs.cilium.io/en/stable/_api/v1/flow/README/), Cilium documentation
- [ClusterNetworkPolicy API overview](https://network-policy-api.sigs.k8s.io/api-overview/), Kubernetes SIG Network
- [Cilium 1.20.0 release notes](https://github.com/cilium/cilium/releases/tag/v1.20.0), GitHub
