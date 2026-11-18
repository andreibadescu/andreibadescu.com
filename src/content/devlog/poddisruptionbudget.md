---
title: 'PodDisruptionBudget: the small object that decides whether your node upgrade works'
description: 'What PDBs protect against and what they ignore, minAvailable vs maxUnavailable, the single-replica trap that blocks drains forever, and unhealthyPodEvictionPolicy.'
date: 2026-11-02
tags: ['Kubernetes', 'Reliability']
quiz:
  - q: "What does a PDB protect against?"
    options:
      - "OOM kills"
      - "Crashes"
      - "Voluntary disruptions through the Eviction API (drains, upgrades)"
      - "Node failures"
    answer: 2
    why: "Crashes and deletes don't go through eviction, so PDBs don't apply."
  - q: "One replica with minAvailable: 1. What happens on drain?"
    options:
      - "It moves instantly"
      - "The PDB is ignored"
      - "Allowed disruptions is 0, so the drain retries forever"
      - "The pod is deleted"
    answer: 2
    why: "That's the single-replica trap: upgrades stall."
  - q: "What does the drain do when an eviction is refused?"
    options:
      - "Cordons another node"
      - "Gives up immediately"
      - "Retries until it succeeds or times out"
      - "Deletes the pod"
    answer: 2
    why: "The Eviction API returns 429 and kubectl drain retries."
---

Node pool upgrades are where PodDisruptionBudgets earn their keep, or where they ruin your evening. I've seen both: a three-replica API that stayed perfectly available through a full cluster upgrade, and an upgrade stuck for an hour because one forgotten PDB said "zero disruptions allowed".

## What a PDB actually limits

A PodDisruptionBudget limits how many pods matching a selector can be **voluntarily evicted** at the same time.

<!-- explainer:pdb-drain -->
<figure class="explainer" data-explainer aria-label="Explainer: draining a node with a PodDisruptionBudget, evictions allowed and refused, and the single-replica trap">
<div class="ex-stage">
<svg viewBox="0 0 800 400" role="img" aria-label="Two nodes with three api pods, a PodDisruptionBudget allowing one disruption, and a drain evicting pods one at a time">
<rect x="50" y="40" width="300" height="220" rx="14" fill="#ffffff" stroke="#9aa6bb" stroke-width="1.5"/><rect x="450" y="40" width="300" height="220" rx="14" fill="#ffffff" stroke="#9aa6bb" stroke-width="1.5"/>
<rect x="50" y="40" width="300" height="220" rx="14" fill="#f1f3f7" stroke="#9aa6bb" stroke-dasharray="6 6" data-from="2" data-to="5"/>
<image href="/devlog/icons/k8s/node.svg" x="64" y="52" width="34" height="34"/><image href="/devlog/icons/k8s/node.svg" x="464" y="52" width="34" height="34"/>
<g font-size="13" font-weight="600" fill="#171d2b"><text x="106" y="74">node-a</text><text x="506" y="74">node-b</text></g>
<text x="106" y="96" font-size="11" fill="#9a6700" font-family="IBM Plex Mono, monospace" data-from="2" data-to="4">cordoned · draining</text>
<text x="106" y="96" font-size="11" fill="#1a7f37" font-family="IBM Plex Mono, monospace" data-from="5" data-to="5">empty · upgrading</text>
<g font-size="11" text-anchor="middle" fill="#171d2b" font-family="IBM Plex Mono, monospace">
<g data-to="2"><image href="/devlog/icons/k8s/pod.svg" x="90" y="120" width="56" height="56"/><text x="118" y="194">api-1</text></g>
<g data-from="2" data-to="2"><text x="118" y="212" fill="#9a6700">terminating</text></g>
<g data-to="3"><image href="/devlog/icons/k8s/pod.svg" x="230" y="120" width="56" height="56"/><text x="258" y="194">api-2</text></g>
<g data-from="4" data-to="4"><image href="/devlog/icons/k8s/pod.svg" x="230" y="120" width="56" height="56" opacity="0.45"/><text x="258" y="194">api-2</text><text x="258" y="212" fill="#9a6700">terminating</text></g>
<g data-to="5"><image href="/devlog/icons/k8s/pod.svg" x="490" y="120" width="56" height="56"/><text x="518" y="194">api-3</text></g>
<g data-from="3" data-to="5"><image href="/devlog/icons/k8s/pod.svg" x="600" y="120" width="56" height="56"/><text x="628" y="194">api-4</text><text x="628" y="212" fill="#1a7f37">new · Ready</text></g>
<g data-from="5" data-to="5"><image href="/devlog/icons/k8s/pod.svg" x="680" y="190" width="44" height="44"/><text x="702" y="250">api-5</text></g>
</g>
<g data-from="2" data-to="2"><text x="200" y="250" text-anchor="middle" font-size="12" font-weight="600" fill="#1a7f37">evict api-1 → allowed</text></g>
<g data-from="3" data-to="3"><text x="200" y="250" text-anchor="middle" font-size="12" font-weight="600" fill="#cf222e">evict api-2 → 429, retry in 5s</text></g>
<g data-from="4" data-to="4"><text x="200" y="250" text-anchor="middle" font-size="12" font-weight="600" fill="#1a7f37">api-4 Ready → evict api-2 allowed</text></g>
<rect x="50" y="290" width="700" height="92" rx="12" fill="#ffffff" stroke="#e2e6ed"/>
<image href="/devlog/icons/k8s/quota.svg" x="66" y="306" width="34" height="34"/>
<text x="110" y="320" font-size="13" font-weight="600" fill="#171d2b">PodDisruptionBudget api</text>
<text x="110" y="340" font-size="11" fill="#626c7d" font-family="IBM Plex Mono, monospace" data-to="5">maxUnavailable: 1 · 3 replicas</text>
<text x="110" y="340" font-size="11" fill="#cf222e" font-family="IBM Plex Mono, monospace" data-from="6">minAvailable: 1 · 1 replica</text>
<g font-size="22" font-weight="700" font-family="IBM Plex Mono, monospace" text-anchor="end">
<text x="730" y="346" fill="#1a7f37" data-to="1">1</text><text x="730" y="346" fill="#cf222e" data-from="2" data-to="3">0</text><text x="730" y="346" fill="#1a7f37" data-from="4" data-to="5">1 → 0 → 1</text><text x="730" y="346" fill="#cf222e" data-from="6">0 forever</text>
</g>
<text x="730" y="368" font-size="10.5" fill="#626c7d" text-anchor="end" font-family="IBM Plex Mono, monospace">allowed disruptions</text>
<g data-from="6"><rect x="60" y="100" width="680" height="120" rx="12" fill="#ffebe9" stroke="#cf222e"/><text x="400" y="150" text-anchor="middle" font-size="15" font-weight="700" fill="#82071e">The single-replica trap</text><text x="400" y="176" text-anchor="middle" font-size="12" fill="#82071e">One replica + minAvailable: 1 means no eviction is ever allowed. The drain retries forever and the upgrade stalls.</text><text x="400" y="198" text-anchor="middle" font-size="12" fill="#82071e">Run two replicas, or don't give it a blocking PDB.</text></g>
</svg>
</div>
<div class="ex-bar" data-print-hide>
<button type="button" class="ex-btn" data-ex="prev" aria-label="Previous step">‹</button>
<button type="button" class="ex-btn ex-play" data-ex="play" aria-label="Play" aria-pressed="false"><span class="i-play">▶</span><span class="i-pause">❚❚</span></button>
<button type="button" class="ex-btn" data-ex="next" aria-label="Next step">›</button>
<div class="ex-progress" aria-hidden="true"><span></span><span></span><span></span><span></span><span></span><span></span></div>
</div>
<ol class="ex-steps">
<li value="1" data-duration="4000"><b>Three replicas, one budget.</b> <code>maxUnavailable: 1</code> means one pod may be voluntarily disrupted at a time.</li>
<li value="2" data-duration="5000"><b>kubectl drain node-a.</b> The node is cordoned, and the first eviction is allowed. Allowed disruptions drop to 0.</li>
<li value="3" data-duration="5000"><b>The second eviction is refused</b> with HTTP 429 while api-1's replacement isn't Ready yet. The drain simply retries.</li>
<li value="4" data-duration="5000"><b>The replacement is Ready, so the budget is back to 1</b>, and api-2 can go.</li>
<li value="5" data-duration="4500"><b>node-a is empty</b> and can be upgraded or removed, without the service ever dropping below two ready pods.</li>
<li value="6" data-duration="6000"><b>The trap:</b> with a single replica and <code>minAvailable: 1</code>, allowed disruptions stay at 0 forever and every node upgrade stalls.</li>
</ol>
</figure>
<!-- /explainer:pdb-drain -->

"Voluntary" has a specific meaning: evictions that go through the **Eviction API**. That covers:

- `kubectl drain`,
- managed node pool upgrades and node image updates (AKS, EKS and GKE drain through the Eviction API),
- cluster autoscaler scale-down,
- tools like the descheduler.

It does **not** cover:

- **Involuntary disruptions**: a node crashes, a VM is preempted, the kernel OOM-kills a container. A PDB can't prevent hardware failure; spreading pods across nodes and zones does ([topology spread constraints](/devlog/pod-anti-affinity-vs-topology-spread-constraints)).
- **`kubectl delete pod`**: a direct delete ignores PDBs.
- **Rolling updates of your Deployment**: those are governed by `maxUnavailable` and `maxSurge` in the Deployment strategy, not by the PDB.

## minAvailable vs maxUnavailable

```yaml
apiVersion: policy/v1
kind: PodDisruptionBudget
metadata:
  name: api
  namespace: shop
spec:
  maxUnavailable: 1
  selector:
    matchLabels:
      app: api
  unhealthyPodEvictionPolicy: AlwaysAllow
```

You set **one** of:

- **`minAvailable`**: at least this many (or this percentage) must stay available.
- **`maxUnavailable`**: at most this many (or this percentage) may be unavailable.

I almost always use **`maxUnavailable: 1`** (or a percentage for large deployments). It keeps working when you scale: with 3 replicas or 30, one at a time can go. `minAvailable: 2` written for three replicas becomes "zero disruptions allowed" the day someone scales down to two.

Check what's currently allowed:

```bash
kubectl get pdb -A
NAMESPACE   NAME   MIN AVAILABLE   MAX UNAVAILABLE   ALLOWED DISRUPTIONS   AGE
shop        api    N/A             1                 1                     41d
billing     jobs   1               N/A               0                     12d
```

**`ALLOWED DISRUPTIONS: 0`** is the column to watch. Any PDB showing zero will block every drain of a node that runs one of its pods.

## The single-replica trap

A Deployment with **one replica** and a PDB with `minAvailable: 1` (or `maxUnavailable: 0`) can never be evicted. The drain retries forever:

```text
error when evicting pods/"jobs-7d9f8-xk2l9" -n "billing" (will retry after 5s):
Cannot evict pod as it would violate the pod's disruption budget.
```

The upgrade stalls on that node. Depending on the platform, it eventually times out, fails, or force-deletes the pod anyway, so the PDB didn't even achieve its goal.

What to do instead:

- If it needs to stay up during maintenance, **run two replicas**. A PDB can't create availability that doesn't exist.
- If one replica is genuinely acceptable (a dev environment, an internal tool), **don't give it a blocking PDB**. Accept a short restart during upgrades.
- Never set `maxUnavailable: 0` "to be safe". It isn't safe; it's a blocked upgrade.

## Unhealthy pods shouldn't block drains

Picture three replicas, `maxUnavailable: 1`, and one pod is already crash-looping. It's unavailable, so the budget is used up, and the drain can't evict even the broken pod. You're blocked by the very pod you'd like to replace.

`unhealthyPodEvictionPolicy: AlwaysAllow` (stable since Kubernetes 1.31) fixes that: pods that aren't Ready can always be evicted, regardless of the budget. The default, `IfHealthyBudget`, only lets unhealthy pods go if the budget allows. I set `AlwaysAllow` on every PDB I write.

## Other mistakes I've seen

- **The selector matches the wrong pods.** A PDB selecting `app: api` that also matches a different Deployment's pods computes a budget across both. Use the same labels as the Deployment's selector.
- **Several PDBs selecting the same pod.** The Eviction API refuses to evict pods covered by more than one PDB. One workload, one PDB.
- **PDBs on quorum systems set too loosely.** For a three-member etcd, RabbitMQ or Kafka cluster, `maxUnavailable: 1` is right. Two at once loses quorum. My [RabbitMQ notes](/devlog/rabbitmq-on-kubernetes) cover that case.
- **No surge capacity.** During an upgrade, evicted pods need somewhere to go. If the cluster is full, they stay Pending and the budget stays used up. Upgrades with surge nodes (an extra node per pool during the upgrade) avoid this.

## How I check before an upgrade

```bash
# any PDB that currently allows zero disruptions?
kubectl get pdb -A -o json | jq -r '.items[] | select(.status.disruptionsAllowed == 0) | "\(.metadata.namespace)/\(.metadata.name)"'

# single-replica Deployments that have a PDB
kubectl get deploy -A -o json | jq -r '.items[] | select(.spec.replicas == 1) | "\(.metadata.namespace)/\(.metadata.name)"'
```

<!-- terminal:pdb-drain -->
<figure class="video">
<div class="video-scroll"><video data-autoplay muted loop playsinline controls preload="none" width="1280" height="840" poster="/media/terminals/pdb-drain.jpg" aria-label="Terminal recording: Recorded in my lab: a single-replica Redis with minAvailable: 1. Allowed disruptions is 0, so the drain retries the eviction every 5 seconds until it gives up."><source src="/media/terminals/pdb-drain.webm" type="video/webm"><source src="/media/terminals/pdb-drain.mp4" type="video/mp4"></video></div>
<details class="transcript"><summary>Transcript</summary><pre><code>$ kubectl -n shop get pdb
NAME    MIN AVAILABLE   MAX UNAVAILABLE   ALLOWED DISRUPTIONS   AGE
redis   1               N/A               0                     70m
$ kubectl drain $NODE --ignore-daemonsets --delete-emptydir-data --pod-selector
=app=redis --timeout=15s
node/devlog-worker2 cordoned
evicting pod shop/redis-5d85cc97f8-787lv
error when evicting pods/"redis-5d85cc97f8-787lv" -n "shop" (will retry after 5
s): Cannot evict pod as it would violate the pod's disruption budget.
evicting pod shop/redis-5d85cc97f8-787lv
error when evicting pods/"redis-5d85cc97f8-787lv" -n "shop" (will retry after 5
s): Cannot evict pod as it would violate the pod's disruption budget.
evicting pod shop/redis-5d85cc97f8-787lv
error when evicting pods/"redis-5d85cc97f8-787lv" -n "shop" (will retry after 5
s): Cannot evict pod as it would violate the pod's disruption budget.
evicting pod shop/redis-5d85cc97f8-787lv
There are pending pods in node "devlog-worker2" when an error occurred: error w
hen evicting pods/"redis-5d85cc97f8-787lv" -n "shop": global timeout reached: 1
5s
pod/redis-5d85cc97f8-787lv
error: unable to drain node "devlog-worker2" due to error: error when evicting
pods/"redis-5d85cc97f8-787lv" -n "shop": global timeout reached: 15s, continuin
g command...
There are pending nodes to be drained:
 devlog-worker2
error when evicting pods/"redis-5d85cc97f8-787lv" -n "shop": global timeout rea
ched: 15s</code></pre></details>
<figcaption>Recorded in my lab: a single-replica Redis with minAvailable: 1. Allowed disruptions is 0, so the drain retries the eviction every 5 seconds until it gives up.</figcaption>
</figure>
<!-- /terminal:pdb-drain -->

Fix whatever shows up before starting, not halfway through.

## The short version

- PDBs limit evictions through the Eviction API: drains, upgrades, autoscaler. Not crashes, deletes or rollouts.
- Prefer `maxUnavailable: 1` or a percentage; it scales with replicas.
- One replica plus a blocking PDB means a stuck drain. Run two replicas or skip the PDB.
- Set `unhealthyPodEvictionPolicy: AlwaysAllow`. Check `ALLOWED DISRUPTIONS` before every upgrade.
