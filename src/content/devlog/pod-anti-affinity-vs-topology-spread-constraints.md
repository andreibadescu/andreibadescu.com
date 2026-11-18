---
title: 'Pod anti-affinity vs topology spread constraints'
description: 'Both spread pods across nodes and zones, and they fail in very different ways. Why hard anti-affinity leaves pods Pending, how maxSkew works, and the defaults I put on every Deployment.'
date: 2026-08-24
tags: ['Kubernetes', 'Scheduling', 'Reliability']
quiz:
  - q: "Required anti-affinity on zone, 4 replicas, 3 zones. What happens?"
    options:
      - "The deployment fails"
      - "Two share a zone"
      - "All schedule"
      - "The fourth replica stays Pending"
    answer: 3
    why: "Required rules are hard: with no zone left, the scheduler can't place it."
  - q: "What do topology spread constraints express instead?"
    options:
      - "Keep the counts balanced within a maximum skew"
      - "Node affinity"
      - "Never together"
      - "Always together"
    answer: 0
    why: "maxSkew limits how uneven the spread may get, without forbidding sharing."
  - q: "Do these rules rebalance pods that are already running?"
    options:
      - "Yes, continuously"
      - "Only on weekends"
      - "No, they only apply at scheduling time"
      - "Only with a PDB"
    answer: 2
    why: "Rebalancing needs a descheduler or a rollout."
---

You have three replicas and three availability zones. You want one replica per zone, so a zone outage doesn't take the service down. Kubernetes gives you two ways to say that: **pod anti-affinity** and **topology spread constraints**. They look similar in YAML and behave very differently when things go wrong.

## Pod anti-affinity: "never together"

Anti-affinity says: don't schedule this pod into a topology domain (a node, a zone) that already has a pod matching this selector.

<!-- terminal:anti-affinity-pending -->
<figure class="video">
<div class="video-scroll"><video data-autoplay muted loop playsinline controls preload="none" width="1280" height="720" data-poster="/media/terminals/anti-affinity-pending.jpg" aria-label="Terminal recording: Recorded in my lab: four replicas that must not share a zone, on three zones. The fourth stays Pending: 3 nodes didn&#x27;t match the anti-affinity rules and the control plane is tainted."><source src="/media/terminals/anti-affinity-pending.webm" type="video/webm"><source src="/media/terminals/anti-affinity-pending.mp4" type="video/mp4"></video></div>
<details class="transcript"><summary>Transcript</summary><pre><code>$ kubectl -n shop get pods -l app=zonal -o custom-columns=NAME:.metadata.name,STATUS:.status.phase,NODE:.spec.nodeName
NAME                     STATUS    NODE
zonal-786849df77-drwpb   Running   devlog-worker3
zonal-786849df77-nb544   Pending   &lt;none&gt;
zonal-786849df77-xp77f   Running   devlog-worker
zonal-786849df77-xzm2q   Running   devlog-worker2
$ kubectl -n shop get events --field-selector reason=FailedScheduling -o custom-columns=MESSAGE:.message | tail -1
0/4 nodes are available: 1 node(s) had untolerated taint(s), 3 node(s) didn't match pod anti-affinity rules. preemption: 0/4 nodes are available: 1 Preemption is not helpful for scheduling, 3 No preemption victims found for incoming pod.</code></pre></details>
<figcaption>Recorded in my lab: four replicas that must not share a zone, on three zones. The fourth stays Pending: 3 nodes didn't match the anti-affinity rules and the control plane is tainted.</figcaption>
</figure>
<!-- /terminal:anti-affinity-pending -->

```yaml
affinity:
  podAntiAffinity:
    requiredDuringSchedulingIgnoredDuringExecution:
      - labelSelector:
          matchLabels:
            app: api
        topologyKey: topology.kubernetes.io/zone
```

It's binary. Either a domain has a matching pod or it doesn't. That leads to the classic traps:

- **Required + zone** means at most **one pod per zone**. With three zones, replica number four is Pending forever. So is the surge pod during a rolling update, which means your rollout gets stuck.
- **Required + hostname** means at most one pod per node. Scale above your node count and pods go Pending. Drain a node in a small cluster and the evicted pod may have nowhere to go.
- **Preferred** (`preferredDuringSchedulingIgnoredDuringExecution`) avoids Pending pods, but it's just a score. Under pressure, the scheduler will happily put everything in one zone.

Inter-pod affinity and anti-affinity are also expensive to compute; the Kubernetes docs warn against them in clusters with more than a few hundred nodes.

## Topology spread constraints: "keep it balanced"

Topology spread constraints talk about **skew**: the difference between the domain with the most matching pods and the one with the fewest.

```yaml
topologySpreadConstraints:
  - maxSkew: 1
    topologyKey: topology.kubernetes.io/zone
    whenUnsatisfiable: DoNotSchedule
    labelSelector:
      matchLabels:
        app: api
    matchLabelKeys: ["pod-template-hash"]
```

With `maxSkew: 1` across three zones, six replicas become 2/2/2, seven become 3/2/2, and you can keep scaling. That's the behaviour you actually wanted.

The fields that matter:

- **`maxSkew`**: how unbalanced you tolerate. 1 is strict.
- **`whenUnsatisfiable`**: `DoNotSchedule` (hard, pods stay Pending if placing them would break the skew) or `ScheduleAnyway` (soft, the scheduler prefers balanced placements).
- **`matchLabelKeys: ["pod-template-hash"]`**: counts only pods from the **same ReplicaSet**. Without it, during a rolling update old and new pods are counted together, and after the old ones are gone the new ones can end up unbalanced.
- **`minDomains`**: with `DoNotSchedule`, treats missing domains as having zero pods. Useful with cluster autoscaling, so the scheduler waits for a node in the empty zone instead of stacking pods in the existing ones.
- **`nodeAffinityPolicy` / `nodeTaintsPolicy`**: whether nodes the pod can't run on anyway (because of node affinity or taints) count as domains. Get this wrong and the skew is computed against a zone the pod could never use.

## They only act at scheduling time

Neither feature moves running pods. If a zone goes down, pods are rescheduled into the remaining zones, and when the zone comes back, nothing moves them back. Same after a node pool upgrade. If balance matters, the **descheduler** can evict pods that violate the constraints so they're placed again.

Also note: the scheduler only knows about pods, not traffic. A perfectly spread Deployment can still have one hot pod if clients hold long connections. That's a different problem, covered in [distributing load by killing connections](/devlog/distributing-load-by-killing-connections).

## Cluster defaults

If a pod has no constraints at all, the default scheduler applies soft defaults: spread across hostnames and zones with `ScheduleAnyway`. That's better than nothing but not something I rely on for anything important. You can change the cluster-wide defaults in the scheduler configuration, but on managed clusters I prefer explicit constraints in each chart.

## What I use

For a typical stateless service with three or more replicas:

```yaml
topologySpreadConstraints:
  - maxSkew: 1
    topologyKey: topology.kubernetes.io/zone
    whenUnsatisfiable: DoNotSchedule
    labelSelector:
      matchLabels:
        app: api
    matchLabelKeys: ["pod-template-hash"]
  - maxSkew: 1
    topologyKey: kubernetes.io/hostname
    whenUnsatisfiable: ScheduleAnyway
    labelSelector:
      matchLabels:
        app: api
    matchLabelKeys: ["pod-template-hash"]
```

Hard balance across zones, soft balance across nodes. Plus a [PodDisruptionBudget](/devlog/poddisruptionbudget), because spreading pods doesn't help if a drain evicts them all at once.

I still use **required anti-affinity** in two cases:

- quorum systems (etcd, RabbitMQ, Kafka, ZooKeeper) where two members on one node is genuinely unacceptable and the replica count is fixed,
- keeping two **different** workloads apart, for example a noisy batch job away from a latency-sensitive API.

## The short version

- Anti-affinity is "never in the same domain": with `required` it caps replicas at the number of domains and can block rollouts.
- Topology spread is "keep the counts balanced": it scales, and `matchLabelKeys: [pod-template-hash]` keeps it correct during rollouts.
- Both only act at scheduling time; use the descheduler if you need rebalancing.
- My default: zone spread hard, node spread soft, PDB alongside.
