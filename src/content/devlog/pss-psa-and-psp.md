---
title: 'PSS, PSA and the old PSP: Pod security in Kubernetes, explained once'
description: 'PodSecurityPolicy is gone. Pod Security Standards define the rules, Pod Security admission enforces them with namespace labels. How the three levels work and how I roll out restricted without breaking anything.'
date: 2026-08-29
tags: ['Security', 'Kubernetes']
quiz:
  - q: "What replaced PodSecurityPolicy?"
    options:
      - "RBAC"
      - "Pod Security Standards enforced by Pod Security Admission"
      - "OPA only"
      - "NetworkPolicy"
    answer: 1
    why: "PSP was removed in 1.25; PSA applies the standards per namespace."
  - q: "What are PSA's three modes?"
    options:
      - "strict, loose, off"
      - "on, off, dry-run"
      - "allow, deny, log"
      - "enforce, audit, warn"
    answer: 3
    why: "Enforce rejects, audit records, warn shows warnings to the user."
  - q: "How do you see what restricted would break before enforcing?"
    options:
      - "A server-side dry run of the namespace label"
      - "Restart pods"
      - "Enforce and wait"
      - "Read every manifest"
    answer: 0
    why: "kubectl label --dry-run=server lists violating pods without changing anything."
---

Three acronyms, one topic, endless confusion. Let's sort it out.

- **PSP** (PodSecurityPolicy): the old mechanism. Deprecated in 1.21, **removed in 1.25**. If you still see it in a chart, that chart is very old.
- **PSS** (Pod Security Standards): the **rules**. Three levels describing what a pod is allowed to do.
- **PSA** (Pod Security admission): the built-in **enforcer** of those rules, configured with namespace labels.

## Why PSP had to go

PSP worked, but it was hard to use correctly:

- A policy applied to a pod if the pod's creator **or** its ServiceAccount had RBAC `use` permission on it. Working out which policy applied to a pod was genuinely difficult.
- It could **mutate** pods (set defaults), and when several policies matched, the choice of which one won was confusing.
- Turning it on without policies broke the whole cluster.

The replacement keeps it deliberately simple: fixed levels, applied per namespace, no mutation.

## The three Pod Security Standards

**Privileged**: no restrictions. For system components like CNI agents, CSI drivers and node-level monitoring.

**Baseline**: blocks known privilege escalations, while running most ordinary apps unchanged. Among other things, no:

- `privileged: true`, `hostNetwork`, `hostPID`, `hostIPC`,
- `hostPath` volumes,
- host ports,
- capabilities beyond a small default list (so no `NET_ADMIN`, no [`SYS_PTRACE`](/devlog/sys-ptrace)),
- unsafe sysctls, custom AppArmor or SELinux overrides that weaken the defaults.

**Restricted**: hardened best practice. Everything in baseline, plus:

- `runAsNonRoot: true`,
- `allowPrivilegeEscalation: false`,
- drop **all** capabilities (only `NET_BIND_SERVICE` may be added back),
- `seccompProfile` of `RuntimeDefault` or `Localhost`,
- only safe volume types (configMap, secret, emptyDir, projected, PVCs and similar).

A container spec that passes restricted looks like this:

```yaml
securityContext:
  runAsNonRoot: true
  runAsUser: 10001
  allowPrivilegeEscalation: false
  readOnlyRootFilesystem: true   # not required by PSS, but I add it anyway
  capabilities:
    drop: ["ALL"]
  seccompProfile:
    type: RuntimeDefault
```

## Pod Security admission: three modes, per namespace

PSA is configured with labels on the namespace:

```yaml
apiVersion: v1
kind: Namespace
metadata:
  name: shop
  labels:
    pod-security.kubernetes.io/enforce: restricted
    pod-security.kubernetes.io/enforce-version: latest
    pod-security.kubernetes.io/audit: restricted
    pod-security.kubernetes.io/warn: restricted
```

- **enforce**: pods that violate the level are rejected.
- **audit**: violations are recorded in the API server audit log.
- **warn**: the user gets a warning when they apply something that violates it.

Two details that matter:

- **enforce only checks Pods.** If a Deployment's template violates the level, the Deployment is created happily, and then the ReplicaSet fails to create pods. You see it in `kubectl describe rs`, not when you apply. **warn and audit also check workload templates**, which is why I always set them alongside enforce.
- **`-version`** pins the rules to a Kubernetes version (`v1.37`) or `latest`. Pinning protects you from a future release tightening a level under you.

Ephemeral containers are checked too, which is why `kubectl debug` with extra capabilities gets rejected in restricted namespaces.

## Rolling out restricted without breaking things

My process for an existing cluster:

<!-- terminal:psa-dry-run -->
<figure class="video">
<div class="video-scroll"><video data-autoplay muted loop playsinline controls preload="none" width="1280" height="630" data-poster="/media/terminals/psa-dry-run.jpg" aria-label="Terminal recording: Recorded in my lab: a server-side dry run lists every pod that would violate restricted, before anything is enforced."><source src="/media/terminals/psa-dry-run.webm" type="video/webm"><source src="/media/terminals/psa-dry-run.mp4" type="video/mp4"></video></div>
<details class="transcript"><summary>Transcript</summary><pre><code>$ kubectl label --dry-run=server --overwrite ns shop pod-security.kubernetes.io/enforce=restricted
Warning: existing pods in namespace "shop" violate the new PodSecurity enforce
level "restricted:latest"
Warning: api-74cbf7b5c-cfstp (and 10 other pods): allowPrivilegeEscalation != false, unrestricted capabilities, runAsNonRoot != true, seccompProfile
namespace/shop labeled (server dry run)</code></pre></details>
<figcaption>Recorded in my lab: a server-side dry run lists every pod that would violate restricted, before anything is enforced.</figcaption>
</figure>
<!-- /terminal:psa-dry-run -->

1. **Label every namespace with `warn` and `audit` at restricted**, enforce nothing yet.
2. **Dry-run the enforce label** to see which running pods would fail:

```console
$ kubectl label --dry-run=server --overwrite ns shop pod-security.kubernetes.io/enforce=restricted
```

   The API server answers with a warning for every existing pod that would violate the level.

3. Fix the charts: add the security context above, make images run as non-root, move writable paths to `emptyDir`.
4. **Enforce baseline everywhere** as a quick win, then restricted namespace by namespace.
5. System namespaces (`kube-system`, CNI, CSI, monitoring agents) get `privileged` explicitly, with a comment saying why.

Cluster-wide defaults and exemptions (specific users, RuntimeClasses or namespaces) live in the `PodSecurity` admission configuration of the API server. On managed clusters you may not control that file, so namespace labels are the main tool.

## When PSA isn't enough

PSA is intentionally limited: three levels, no custom rules, no mutation. When you need more, such as "images only from our registry", "every pod must have resource limits", or "no `latest` tags", add a policy engine:

- **ValidatingAdmissionPolicy**: built into Kubernetes, rules written in CEL, no extra components.
- **Kyverno** or **OPA Gatekeeper**: richer policies, mutation, reports and exceptions.

I use PSA as the floor everywhere, and a policy engine for organisation-specific rules on top.

## The short version

- PSP is removed. PSS defines privileged, baseline and restricted; PSA enforces them per namespace.
- Set `enforce`, `audit` and `warn` together; enforce alone only reports failures on ReplicaSets.
- Dry-run the enforce label with `--dry-run=server` before turning it on.
- Use a policy engine for anything beyond the three levels.
