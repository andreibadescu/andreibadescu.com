---
title: 'Pod anti-affinity vs topology spread constraints'
description: 'Both spread pods across nodes and zones, and they fail in very different ways. Why hard anti-affinity leaves pods Pending, how maxSkew works, and the defaults I put on every Deployment.'
date: 2026-08-24
tags: ['Kubernetes', 'Scheduling', 'Reliability']
---

You have three replicas and three availability zones. You want one replica per zone, so a zone outage doesn't take the service down. Kubernetes gives you two ways to say that: **pod anti-affinity** and **topology spread constraints**. They look similar in YAML and behave very differently when things go wrong.

## Pod anti-affinity: "never together"

Anti-affinity says: don't schedule this pod into a topology domain (a node, a zone) that already has a pod matching this selector.

<figure class="term" data-reveal aria-label="Terminal: the fourth replica">
<div class="term-bar" aria-hidden="true"><span></span><span></span><span></span><b>the fourth replica</b></div>
<pre><code><span class="tl c"><i>$</i> kubectl get pods -l app=api -o wide</span>
<span class="tl o">NAME             READY   STATUS    NODE</span>
<span class="tl o">api-6d4b9-2kq8x  1/1     Running   aks-np-vmss000000   (zone 1)</span>
<span class="tl o">api-6d4b9-7xw2p  1/1     Running   aks-np-vmss000003   (zone 2)</span>
<span class="tl o">api-6d4b9-h4n5d  1/1     Running   aks-np-vmss000006   (zone 3)</span>
<span class="tl o">api-6d4b9-m8r2t  0/1     <span class="err">Pending</span>   &lt;none&gt;</span>
<span class="tl c"><i>$</i> kubectl describe pod api-6d4b9-m8r2t | tail -1</span>
<span class="tl o">  Warning  FailedScheduling  12s  default-scheduler  0/9 nodes are available: <span class="err">9 node(s) didn't match pod anti-affinity rules</span>.</span><span class="term-cursor" aria-hidden="true"></span></code></pre>
</figure>

```yaml
affinity:
  podAntiAffinity:
    requiredDuringSchedulingIgnoredDuringExecution:
      - labelSelector:
          matchLabels: { app: api }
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
      matchLabels: { app: api }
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
    labelSelector: { matchLabels: { app: api } }
    matchLabelKeys: ["pod-template-hash"]
  - maxSkew: 1
    topologyKey: kubernetes.io/hostname
    whenUnsatisfiable: ScheduleAnyway
    labelSelector: { matchLabels: { app: api } }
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
