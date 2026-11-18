---
title: 'PodDisruptionBudget: the small object that decides whether your node upgrade works'
description: 'What PDBs protect against and what they ignore, minAvailable vs maxUnavailable, the single-replica trap that blocks drains forever, and unhealthyPodEvictionPolicy.'
date: 2026-11-02
tags: ['Kubernetes', 'Reliability']
---

Node pool upgrades are where PodDisruptionBudgets earn their keep, or where they ruin your evening. I've seen both: a three-replica API that stayed perfectly available through a full cluster upgrade, and an upgrade stuck for an hour because one forgotten PDB said "zero disruptions allowed".

## What a PDB actually limits

A PodDisruptionBudget limits how many pods matching a selector can be **voluntarily evicted** at the same time.

<figure class="flow" data-reveal aria-label="Drains, upgrades and the autoscaler call the Eviction API, which checks the PodDisruptionBudget and either evicts the pod or refuses with a retry">
<div class="flow-row"><div class="flow-col"><div class="flow-node">kubectl drain</div><div class="flow-node">Node upgrade</div><div class="flow-node">Cluster autoscaler</div></div><div class="flow-edge" aria-hidden="true"><i></i><em>evict</em></div><div class="flow-node is-accent">Eviction API<small>checks the PDB</small></div><div class="flow-edge" aria-hidden="true"><i></i></div><div class="flow-col"><div class="flow-node">Allowed<small>pod evicted</small></div><div class="flow-node is-dashed">Denied<small>429 · retry later</small></div></div></div>
<figcaption>Deletes, crashes and Deployment rollouts never go through this path.</figcaption>
</figure>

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

<figure class="term" data-reveal aria-label="Terminal: kubectl get pdb · drain">
<div class="term-bar" aria-hidden="true"><span></span><span></span><span></span><b>kubectl get pdb · drain</b></div>
<pre><code><span class="tl c"><i>$</i> kubectl get pdb -A</span>
<span class="tl o">NAMESPACE   NAME   MIN AVAILABLE   MAX UNAVAILABLE   ALLOWED DISRUPTIONS   AGE</span>
<span class="tl o">shop        api    N/A             1                 <span class="ok">1</span>                     41d</span>
<span class="tl o">billing     jobs   1               N/A               <span class="err">0</span>                     12d</span>
<span class="tl c"><i>$</i> kubectl drain aks-nodepool1-123 --ignore-daemonsets --delete-emptydir-data</span>
<span class="tl o">evicting pod billing/jobs-7d9f8-xk2l9</span>
<span class="tl o"><span class="err">error when evicting pods/"jobs-7d9f8-xk2l9" -n "billing" (will retry after 5s): Cannot evict pod as it would violate the pod's disruption budget.</span></span><span class="term-cursor" aria-hidden="true"></span></code></pre>
<figcaption>One PDB with zero allowed disruptions is enough to stall a node pool upgrade.</figcaption>
</figure>

Fix whatever shows up before starting, not halfway through.

## The short version

- PDBs limit evictions through the Eviction API: drains, upgrades, autoscaler. Not crashes, deletes or rollouts.
- Prefer `maxUnavailable: 1` or a percentage; it scales with replicas.
- One replica plus a blocking PDB means a stuck drain. Run two replicas or skip the PDB.
- Set `unhealthyPodEvictionPolicy: AlwaysAllow`. Check `ALLOWED DISRUPTIONS` before every upgrade.
