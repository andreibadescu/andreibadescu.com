---
title: 'Ephemeral environments: disable enableServiceLinks'
description: 'Kubernetes injects environment variables for every Service in the namespace into every pod. In busy namespaces that means slow starts, failed starts and overridden config.'
date: 2026-11-12
tags: ['Kubernetes', 'Delivery', 'Debugging']
quiz:
  - q: "What does enableServiceLinks do?"
    options:
      - "Enables DNS"
      - "Enables NetworkPolicy"
      - "Injects environment variables for every Service in the namespace"
      - "Links pods together"
    answer: 2
    why: "Docker-links-style variables like REDIS_PORT=tcp://… for each Service."
  - q: "Why does it hurt in busy preview namespaces?"
    options:
      - "It uses more CPU on nodes"
      - "It breaks probes"
      - "Hundreds of variables slow startup and can override app config"
      - "It's slow DNS"
    answer: 2
    why: "A Service named redis even sets REDIS_PORT, breaking apps that expect a number."
  - q: "How do you turn it off?"
    options:
      - "Delete Services"
      - "Restart kubelet"
      - "Use a ConfigMap"
      - "Set enableServiceLinks: false in the pod spec"
    answer: 3
    why: "Apps should use DNS names instead."
---

We gave every pull request its own environment: a namespace with the full set of services, created on demand and deleted after merge. It worked nicely until a few services started crashing at start-up, **only** in preview environments, with errors like:

```text
invalid port: "tcp://10.0.87.14:6379"
```

The app expected `REDIS_PORT=6379`. Kubernetes had helpfully set `REDIS_PORT` to something else. The culprit is a pod setting most people have never heard of: **`enableServiceLinks`**.

## What service links are

When a container starts, the kubelet injects environment variables for **every Service in the pod's namespace** that exists at that moment. It's a leftover from Docker's old `--link` feature, from before cluster DNS was standard. For a Service called `redis` with port 6379, you get:

<!-- terminal:servicelinks-env -->
<figure class="video">
<div class="video-scroll"><video data-autoplay muted loop playsinline controls preload="none" width="1280" height="660" data-poster="/media/terminals/servicelinks-env.jpg" aria-label="Terminal recording: Recorded in my lab: 62 Services in a namespace means 62 sets of injected variables in every pod, and a Service called redis defines REDIS_PORT=tcp://…, which breaks apps that expect a port number."><source src="/media/terminals/servicelinks-env.webm" type="video/webm"><source src="/media/terminals/servicelinks-env.mp4" type="video/mp4"></video></div>
<details class="transcript"><summary>Transcript</summary><pre><code>$ kubectl config use-context kind-devlog &gt;/dev/null &amp;&amp; kubectl create ns preview &gt;/dev/null 2&gt;&amp;1; for i in $(seq 1 60); do kubectl -n preview create service clusterip svc-$i --tcp=80:80 &gt;/dev/null 2&gt;&amp;1; done; kubectl -n preview create service clusterip redis --tcp=6379:6379 &gt;/dev/null 2&gt;&amp;1; kubectl -n preview run app --image=busybox:1.36 --restart=Never -- sleep 3600 &gt;/dev/null 2&gt;&amp;1; kubectl
-n preview wait --for=condition=Ready pod/app --timeout=120s &gt;/dev/null; clear
kubectl -n preview exec app -- sh -c 'env | grep -c _SERVICE_HOST'
kubectl -n preview exec app -- sh -c 'env | grep ^REDIS_PORT'</code></pre></details>
<figcaption>Recorded in my lab: 62 Services in a namespace means 62 sets of injected variables in every pod, and a Service called redis defines REDIS_PORT=tcp://…, which breaks apps that expect a port number.</figcaption>
</figure>
<!-- /terminal:servicelinks-env -->

```text
REDIS_SERVICE_HOST=10.0.87.14
REDIS_SERVICE_PORT=6379
REDIS_PORT=tcp://10.0.87.14:6379
REDIS_PORT_6379_TCP=tcp://10.0.87.14:6379
REDIS_PORT_6379_TCP_PROTO=tcp
REDIS_PORT_6379_TCP_PORT=6379
REDIS_PORT_6379_TCP_ADDR=10.0.87.14
```

Seven variables per Service port. **It's on by default** for every pod.

Check one of your pods:

```console
$ kubectl exec -n preview-1234 deploy/api -- env | grep -c '_SERVICE_HOST'
```

## Why it hurts in ephemeral environments

Preview and test environments tend to put **many Services in one namespace**: the whole application stack, its databases, queues, mocks, plus whatever each team added. Sometimes several stacks share a namespace. Then:

**1. Name collisions override your config.** Your app reads `REDIS_PORT`, `KAFKA_PORT`, `DB_PORT`, `API_SERVICE_HOST`... and a Service named `redis`, `kafka`, `db` or `api` in the same namespace defines exactly those names. Explicit `env:` entries in your pod spec take precedence over injected service variables, so you only notice when the app relies on a default or reads a variable you didn't set explicitly. That's why it works in one environment and fails in another: it depends on which Services happen to exist.

**2. Order dependence.** Variables are only injected for Services that exist **when the container starts**. Create the Services in a different order, or restart a pod later, and the environment is different. Debugging that is miserable.

**3. Huge environments slow or break starts.** A namespace with hundreds of Services gives each container thousands of variables. Process start-up gets slower, some runtimes and shells choke on it, and past a certain size the kernel refuses to start the process at all:

```text
exec /app/server: argument list too long
```

That's the kernel's limit on the total size of arguments plus environment for `execve`. The pod goes into CrashLoopBackOff for a reason that has nothing to do with your code.

**4. Noise and leakage.** Every pod learns the IP and port of every other Service in the namespace, whether it needs them or not.

## The fix

One line in the pod spec:

```yaml
spec:
  enableServiceLinks: false
  containers:
    - name: api
      image: registry.example.com/api:2.3.1
      env:
        - name: REDIS_HOST
          value: redis.preview-1234.svc.cluster.local
```

Services are still reachable by **DNS** (`redis`, `redis.<namespace>`, `redis.<namespace>.svc.cluster.local`), which is what every modern app should use anyway.

One thing that does **not** go away: `KUBERNETES_SERVICE_HOST` and `KUBERNETES_SERVICE_PORT`. Those point at the API server and are always injected, because client libraries use them for in-cluster configuration. Good, that's the one you want.

## Making it the default

You don't want to rely on every chart remembering:

- **Put it in your base Helm chart or Kustomize base** so every workload gets it.
- **Mutate it in** with a policy engine. With Kyverno, a small mutate policy that sets `enableServiceLinks: false` on all pods in namespaces labelled as ephemeral.
- **Name variables defensively**: prefix your app's settings (`APP_REDIS_PORT`), so they can't collide with Docker-link style names.

Before switching it off in an existing environment, check that nothing actually relies on the injected variables:

```console
$ grep -rE '_SERVICE_(HOST|PORT)|_PORT_[0-9]+_TCP' charts/ src/
```

Old apps sometimes do. Replace them with DNS names, then turn it off.

## The short version

- By default, every pod gets ~7 environment variables per Service port in its namespace.
- In busy namespaces that means config collisions, order-dependent behaviour and, at worst, `argument list too long`.
- Set `enableServiceLinks: false` and use DNS names; `KUBERNETES_SERVICE_*` stays.
- Make it the default in your base chart or with a mutating policy.
