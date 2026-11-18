---
title: 'Cluster API: managing Kubernetes clusters with Kubernetes'
description: 'Management and workload clusters, providers, Machines and MachineDeployments, ClusterClass, the bootstrap-and-move workflow, upgrades by replacement, health checks, add-ons and when Cluster API beats Terraform.'
date: 2026-10-10
tags: ['Kubernetes', 'Platform Engineering', 'Cloud']
quiz:
  - q: "Where do Cluster API controllers run?"
    options:
      - "In every workload cluster"
      - "On your laptop only"
      - "In a management cluster"
      - "In etcd"
    answer: 2
    why: "The management cluster holds the Cluster objects and cloud credentials."
  - q: "How does Cluster API upgrade Kubernetes?"
    options:
      - "By editing etcd"
      - "By replacing machines: control plane first, then workers"
      - "By restarting kubelets"
      - "In place with apt"
    answer: 1
    why: "Immutable machines: new ones join, old ones drain and go."
  - q: "Is clusterctl move a backup?"
    options:
      - "Only with Velero"
      - "Only on Azure"
      - "Yes"
      - "No, it's a migration of Cluster API objects between clusters"
    answer: 3
    why: "Back up the management cluster separately."
---

The first cluster is a project. The fifth is a chore. By the twentieth, every cluster is slightly different: a flag someone added during an incident, a node pool created by hand, an upgrade that happened on one cluster and not the others. Terraform helps, but it only acts when someone runs it, and a Kubernetes upgrade is a sequence of careful steps, not a single `apply`.

**Cluster API** (CAPI) takes a different approach: describe clusters as Kubernetes resources, and let controllers create, upgrade, heal and delete them continuously. It's a Kubernetes SIG Cluster Lifecycle project, used under the hood by several commercial platforms, and it's one of the most useful tools I know for teams that run many clusters, especially on infrastructure without a managed Kubernetes service.

## The core idea

You already trust Kubernetes to keep three replicas of a Deployment running. Cluster API applies the same pattern to clusters themselves:

- A **Cluster** resource says "there should be a cluster called prod-weu-1 with three control plane nodes running Kubernetes v1.37".
- A **MachineDeployment** says "there should be five worker nodes of this size", the same way a Deployment says "five pods of this image".
- Controllers compare desired state with reality and act: create VMs, join them, replace broken ones, roll out new versions.

## Management cluster and workload clusters

<figure class="flow" data-reveal aria-label="A management cluster runs Cluster API controllers and provider controllers and reconciles several workload clusters in the cloud">
<div class="flow-row">
<div class="flow-group">
<b>Management cluster</b>
<div class="flow-node is-accent">Cluster API core<small>Cluster · Machine · MachineDeployment</small></div>
<div class="flow-node">Control plane + bootstrap providers<small>KubeadmControlPlane · KubeadmConfig</small></div>
<div class="flow-node">Infrastructure provider<small>CAPZ · CAPA · CAPV · Metal3</small></div>
</div>
<div class="flow-edge" aria-hidden="true"><i></i><em>cloud APIs</em></div>
<div class="flow-col">
<div class="flow-node">prod-weu-1<small>3 control plane · 6 workers</small></div>
<div class="flow-node">prod-neu-1<small>3 control plane · 6 workers</small></div>
<div class="flow-node is-dashed">staging-weu-1<small>1 control plane · 2 workers</small></div>
</div>
</div>
<figcaption>The management cluster holds the desired state of every cluster and the credentials to build them. Workload clusters run your apps and know nothing about Cluster API.</figcaption>
</figure>

- The **management cluster** runs the Cluster API controllers and holds the Cluster, Machine and provider resources. It has credentials for your cloud or hypervisor.
- **Workload clusters** are the clusters it creates and manages. Your applications run there. They don't run Cluster API themselves (unless you make one self-managing, more on that below).

## Providers: the plug-in model

Cluster API is a core plus providers, each responsible for one layer:

- **Infrastructure providers** create the machines and networking: **CAPZ** (Azure), **CAPA** (AWS), **CAPG** (Google Cloud), **CAPV** (vSphere), **CAPO** (OpenStack), **Metal3** (bare metal), and many more. There's also a Docker-based development provider for local testing; it's for experiments only.
- **Bootstrap providers** turn a machine into a node: the **kubeadm** bootstrap provider generates cloud-init that runs `kubeadm init` or `kubeadm join`. **Talos** has its own bootstrap and control plane providers, which I like a lot; my homelab runs on Talos.
- **Control plane providers** manage the control plane as a unit: **KubeadmControlPlane** creates, scales and upgrades control plane machines while keeping etcd healthy. Some infrastructure providers also manage hosted control planes such as AKS or EKS.
- **IPAM, runtime extension and add-on providers** fill the gaps: IP address management, lifecycle hooks, and installing things like the CNI into new clusters.

## The resources, top to bottom

<figure class="flow" data-reveal aria-label="Cluster references an infrastructure cluster and a control plane; MachineDeployments create MachineSets, which create Machines, each with an infrastructure machine and a bootstrap config">
<div class="flow-row">
<div class="flow-node is-accent">Cluster<small>network · version · topology</small></div>
<div class="flow-edge" aria-hidden="true"><i></i></div>
<div class="flow-col">
<div class="flow-node">Azure<wbr>Cluster<small>VNet · subnets · load balancer</small></div>
<div class="flow-node">Kubeadm<wbr>ControlPlane<small>control plane machines · etcd</small></div>
<div class="flow-node">Machine<wbr>Deployment<small>worker pool · rollout strategy</small></div>
</div>
<div class="flow-edge" aria-hidden="true"><i></i></div>
<div class="flow-node">MachineSet<small>one per template revision</small></div>
<div class="flow-edge" aria-hidden="true"><i></i></div>
<div class="flow-col">
<div class="flow-node">Machine<small>one per node</small></div>
<div class="flow-node">Azure<wbr>Machine<small>the VM</small></div>
<div class="flow-node">Kubeadm<wbr>Config<small>cloud-init to join</small></div>
</div>
</div>
<figcaption>The same pattern as Deployments, ReplicaSets and Pods, applied to nodes.</figcaption>
</figure>

- **Cluster**: the top-level object. Cluster network settings and references to the infrastructure cluster (for CAPZ an `AzureCluster`: VNet, subnets, API server load balancer) and to the control plane.
- **KubeadmControlPlane**: replicas, Kubernetes version and kubeadm configuration for the control plane. It replaces control plane machines one at a time and manages etcd membership as it goes.
- **MachineDeployment → MachineSet → Machine**: exactly like Deployment → ReplicaSet → Pod. Change the template (a new version, a new VM size, a new image) and the MachineDeployment creates a new MachineSet and rolls Machines over.
- **Machine**: one per node. It pairs an **infrastructure machine** (`AzureMachine`, the VM) with a **bootstrap config** (`KubeadmConfig`, the cloud-init that joins it to the cluster).
- **MachineHealthCheck**: watches node conditions and replaces Machines whose nodes stay unhealthy or never join.
- **MachinePool**: an alternative to MachineDeployments that maps to cloud-native scale sets.

A note on versions: Cluster API's current API is **v1beta2**. Recent releases have announced that v1beta1 will stop being served, so if you have older manifests, plan the migration rather than discovering it during an upgrade.

## ClusterClass: one template, many clusters

Writing all those objects for every cluster is verbose and invites drift. **ClusterClass** fixes that: a ClusterClass is a reusable template (infrastructure, control plane and worker templates, plus **variables** and **patches**), and each Cluster becomes a short description that references it:

```yaml
apiVersion: cluster.x-k8s.io/v1beta2
kind: Cluster
metadata:
  name: prod-weu-1
  namespace: clusters
  labels:
    environment: production
    cni: cilium
spec:
  clusterNetwork:
    pods:
      cidrBlocks: ["192.168.0.0/16"]
  topology:
    classRef:
      name: azure-standard-v3
    version: v1.37.0
    controlPlane:
      replicas: 3
    workers:
      machineDeployments:
        - class: general
          name: md-general
          replicas: 6
        - class: memory-optimised
          name: md-memory
          replicas: 2
    variables:
      - name: location
        value: westeurope
      - name: controlPlaneVMSize
        value: Standard_D4s_v5
```

This is a **managed topology**: the topology controller creates and maintains all the underlying objects. To upgrade the cluster you change **one field**, `spec.topology.version`, and the controller upgrades the control plane first, then each worker pool.

The ClusterClass itself is versioned like an API: when I change defaults (a new image, a hardened kubeadm config), I create `azure-standard-v4` and move clusters over one at a time, instead of editing a class that twenty clusters depend on.

ClusterClass is still behind the `ClusterTopology` feature gate, which you enable when initialising the management cluster (`export CLUSTER_TOPOLOGY=true` before `clusterctl init`). Despite the alpha label it's widely used, and it's the way I'd build anything new.

## Bootstrapping: the chicken-and-egg

Cluster API needs a Kubernetes cluster to create Kubernetes clusters. The standard answer is a short-lived bootstrap cluster:

```console
# 1. A throwaway local cluster
$ kind create cluster --name bootstrap

# 2. Turn it into a management cluster
$ export CLUSTER_TOPOLOGY=true
$ clusterctl init --infrastructure azure

# 3. Use it to create the real management cluster
$ kubectl apply -f management-cluster.yaml
$ clusterctl describe cluster mgmt -n clusters

# 4. Install Cluster API on the new cluster and move everything there
$ clusterctl get kubeconfig mgmt -n clusters > mgmt.kubeconfig
$ clusterctl init --kubeconfig mgmt.kubeconfig --infrastructure azure
$ clusterctl move --to-kubeconfig mgmt.kubeconfig

# 5. Throw away the bootstrap cluster
$ kind delete cluster --name bootstrap
```

`clusterctl move` pauses reconciliation, copies all Cluster API objects (and their secrets) to the target, and resumes there. After that the management cluster manages **itself**. It's a neat trick, but be clear about what it isn't: `move` is a migration tool, **not a backup**.

### Credentials without secrets

On Azure, CAPZ authenticates with an `AzureClusterIdentity`. I use the **workload identity** type, so the CAPZ controller authenticates with a federated user-assigned managed identity instead of a client secret stored in the cluster. If that sentence was a lot of nouns, my [Entra ID explainer](/devlog/azure-entra-id-explained) walks through managed identities and federation. The identity gets exactly the roles it needs on the resource groups it manages, nothing at subscription level unless necessary.

## Day 2: where Cluster API earns its keep

### Upgrades are replacements

Cluster API treats machines as **immutable**. Upgrading Kubernetes, changing the VM size, or rolling a new node image doesn't patch nodes in place; it creates new Machines and removes old ones:

<!-- explainer:capi-upgrade -->
<figure class="explainer" data-explainer aria-label="Explainer: Cluster API upgrades a cluster by replacing machines, control plane first and then workers, draining each node on the way">
<div class="ex-stage">
<svg viewBox="0 0 800 340" role="img" aria-label="Three control plane machines and three worker machines being replaced one at a time with machines running the new Kubernetes version">
<g font-size="13" font-weight="600" fill="#171d2b"><text x="40" y="52">Control plane</text><text x="40" y="192">Workers</text></g>
<g font-size="11" font-family="IBM Plex Mono, monospace" text-anchor="middle">
<g data-to="2"><image data-href="/devlog/icons/k8s/control-plane.svg" x="200" y="26" width="52" height="52"/><text x="226" y="96" fill="#626c7d">v1.36</text></g>
<g data-to="3"><image data-href="/devlog/icons/k8s/control-plane.svg" x="290" y="26" width="52" height="52"/><text x="316" y="96" fill="#626c7d">v1.36</text></g>
<g data-to="3"><image data-href="/devlog/icons/k8s/control-plane.svg" x="380" y="26" width="52" height="52"/><text x="406" y="96" fill="#626c7d">v1.36</text></g>
<g data-from="2"><image data-href="/devlog/icons/k8s/control-plane.svg" x="470" y="26" width="52" height="52"/><text x="496" y="96" fill="#1a7f37">v1.37</text></g>
<g data-from="3"><image data-href="/devlog/icons/k8s/control-plane.svg" x="560" y="26" width="52" height="52"/><text x="586" y="96" fill="#1a7f37">v1.37</text><image data-href="/devlog/icons/k8s/control-plane.svg" x="650" y="26" width="52" height="52"/><text x="676" y="96" fill="#1a7f37">v1.37</text></g>
<g data-to="4"><image data-href="/devlog/icons/k8s/node.svg" x="200" y="166" width="52" height="52"/><text x="226" y="236" fill="#626c7d">v1.36</text></g>
<g data-from="4" data-to="4"><text x="226" y="252" fill="#9a6700">draining</text></g>
<g data-to="4"><image data-href="/devlog/icons/k8s/node.svg" x="290" y="166" width="52" height="52"/><text x="316" y="236" fill="#626c7d">v1.36</text><image data-href="/devlog/icons/k8s/node.svg" x="380" y="166" width="52" height="52"/><text x="406" y="236" fill="#626c7d">v1.36</text></g>
<g data-from="4"><image data-href="/devlog/icons/k8s/node.svg" x="470" y="166" width="52" height="52"/><text x="496" y="236" fill="#1a7f37">v1.37</text></g>
<g data-from="5"><image data-href="/devlog/icons/k8s/node.svg" x="560" y="166" width="52" height="52"/><text x="586" y="236" fill="#1a7f37">v1.37</text><image data-href="/devlog/icons/k8s/node.svg" x="650" y="166" width="52" height="52"/><text x="676" y="236" fill="#1a7f37">v1.37</text></g>
</g>
<g font-size="11" font-family="IBM Plex Mono, monospace">
<text x="40" y="300" fill="#626c7d" data-to="1">spec.topology.version: v1.36.0</text>
<text x="40" y="300" fill="#2854d8" data-from="2">spec.topology.version: v1.37.0  ← the only change you make</text>
<text x="40" y="322" fill="#9a6700" data-from="2" data-to="2">new control plane machine joins etcd, then an old one is removed</text>
<text x="40" y="322" fill="#9a6700" data-from="3" data-to="3">control plane done, one machine at a time, etcd healthy throughout</text>
<text x="40" y="322" fill="#9a6700" data-from="4" data-to="4">workers: new node first, then cordon + drain (PDBs respected), then delete</text>
<text x="40" y="322" fill="#1a7f37" data-from="5">every node freshly built from the new image: no drift</text>
</g>
</svg>
</div>
<div class="ex-bar" data-print-hide>
<button type="button" class="ex-btn" data-ex="prev" aria-label="Previous step">‹</button>
<button type="button" class="ex-btn ex-play" data-ex="play" aria-label="Play" aria-pressed="false"><span class="i-play">▶</span><span class="i-pause">❚❚</span></button>
<button type="button" class="ex-btn" data-ex="next" aria-label="Next step">›</button>
<div class="ex-progress" aria-hidden="true"><span></span><span></span><span></span><span></span><span></span></div>
</div>
<ol class="ex-steps">
<li value="1" data-duration="4000"><b>A cluster on v1.36</b>: three control plane machines and three workers.</li>
<li value="2" data-duration="5000"><b>You change one field.</b> KubeadmControlPlane creates a new v1.37 control plane machine, waits for it to join etcd and be healthy, then removes an old one.</li>
<li value="3" data-duration="5000"><b>Control plane finished</b>, one machine at a time, with etcd quorum intact throughout.</li>
<li value="4" data-duration="5500"><b>Then each worker pool.</b> A new v1.37 node joins first; the old one is cordoned and drained, respecting PodDisruptionBudgets, then deleted.</li>
<li value="5" data-duration="4500"><b>Done.</b> Every machine was replaced from a known image and configuration, so there's nothing left to drift.</li>
</ol>
</figure>
<!-- /explainer:capi-upgrade -->

1. **Control plane first.** KubeadmControlPlane creates a new control plane machine with the new version, waits for it to join and for etcd to be healthy, then removes an old one. Repeat until all are replaced.
2. **Then workers**, pool by pool, according to each MachineDeployment's strategy (`maxSurge`, `maxUnavailable`). Old nodes are cordoned and **drained**, which respects your [PodDisruptionBudgets](/devlog/poddisruptionbudget).

That makes upgrades boring in the best way: every node is freshly built from a known image and configuration, so there's no drift to discover. It also means PDBs and [graceful termination](/devlog/graceful-termination) need to be right, because every upgrade drains every node. Set a drain timeout on Machines so a single blocking PDB can't stall a rollout forever, and alert when it's hit.

Recent releases have added an opt-in path for in-place updates through extensions, for cases where replacing machines is expensive (bare metal, large local disks). For cloud VMs I still prefer replacement.

### Node images

Each machine boots from an image that already contains a container runtime, kubelet and kubeadm for the target version. The Kubernetes **image-builder** project builds them for most infrastructures, and CAPZ can use reference images or images from your own Azure Compute Gallery. I build our own with image-builder in CI, so security patches go into a new image and a normal rolling upgrade, rather than SSH-ing anywhere.

### Self-healing

A `MachineHealthCheck` watches nodes for conditions like `Ready=False` or `Ready=Unknown` for longer than a timeout, and for machines that never become nodes. Unhealthy Machines are deleted, and the MachineSet creates replacements. It has a built-in safety brake: if too many machines are unhealthy at once (often a sign of a network or cloud problem, not of the machines themselves), it stops remediating rather than deleting the whole pool.

### Autoscaling

The Kubernetes **cluster-autoscaler** has a Cluster API provider: it runs against the management cluster and scales MachineDeployments between bounds you set with annotations:

```yaml
metadata:
  annotations:
    cluster.x-k8s.io/cluster-api-autoscaler-node-group-min-size: "3"
    cluster.x-k8s.io/cluster-api-autoscaler-node-group-max-size: "12"
```

When using managed topologies, leave `replicas` unset on autoscaled pools, so the topology controller and the autoscaler don't fight over the number.

### Observing it

`clusterctl describe cluster` prints the whole object tree with conditions, the fastest way to see where a rollout is stuck:

```console
$ clusterctl describe cluster prod-weu-1 -n clusters --show-conditions all
$ kubectl get machines -n clusters -l cluster.x-k8s.io/cluster-name=prod-weu-1 -o wide
$ kubectl get kubeadmcontrolplane -n clusters
```

The controllers also expose metrics; at minimum I alert on Machines stuck in `Provisioning` or `Deleting`, and on clusters whose conditions aren't `Ready` for more than 30 minutes.

## A new cluster isn't useful until it has add-ons

Cluster API gives you a cluster with no CNI, so nodes stay `NotReady` until something installs one. Options:

<!-- screenshot:argocd-guestbook -->

![Argo CD application tree for the guestbook example, Synced and Healthy](./images/argocd-guestbook.png)

<p class="img-caption">Argo CD in my lab syncing the guestbook example: Synced and Healthy, with the Service, Deployment, ReplicaSet and Pod it manages.</p>

<!-- /screenshot:argocd-guestbook -->

- **ClusterResourceSet**: applies a set of manifests to every new cluster matching a label. Simple, but limited for anything with lifecycle.
- **The Helm add-on provider (CAAPH)**: a `HelmChartProxy` installs a chart into every matching cluster and templates values from the Cluster object:

```yaml
apiVersion: addons.cluster.x-k8s.io/v1alpha1
kind: HelmChartProxy
metadata:
  name: cilium
  namespace: clusters
spec:
  clusterSelector:
    matchLabels:
      cni: cilium
  repoURL: https://helm.cilium.io/
  chartName: cilium
  version: <pinned-version>
  namespace: kube-system
  valuesTemplate: |
    kubeProxyReplacement: true
    k8sServiceHost: {{ .Cluster.spec.controlPlaneEndpoint.host }}
    k8sServicePort: {{ .Cluster.spec.controlPlaneEndpoint.port }}
    ipam:
      operator:
        clusterPoolIPv4PodCIDRList: ["{{ index .Cluster.spec.clusterNetwork.pods.cidrBlocks 0 }}"]
```

- **GitOps**: register each new cluster in Argo CD (an ApplicationSet with a cluster generator picks up clusters by label) and let Argo CD install the platform stack: CNI, cert-manager, ingress or Gateway, monitoring agents, policies.

My usual split: the CNI goes in through CAAPH, because nothing else works until it's there; everything else is GitOps. (Why I default to Cilium is [its own post](/devlog/cilium-in-practice).)

## Operating the management cluster

The management cluster is now the most powerful thing you run: it can create and **delete** every cluster. Treat it accordingly:

- **GitOps for Cluster objects**, with pull requests and review. A `kubectl delete cluster prod-weu-1` deletes the VMs, disks and load balancers. Restrict who can do that with RBAC, and turn off automatic pruning in Argo CD for the Cluster API resources, so a bad merge can't cascade into deletions.
- **High availability and backups.** Back up the Cluster API resources and secrets (Velero works) and test the restore. Without the management cluster, workload clusters keep running, but nobody can upgrade or heal them.
- **Pause for maintenance.** Setting `spec.paused: true` on a Cluster stops reconciliation, useful during a provider upgrade or an investigation.
- **Keep providers current.** `clusterctl upgrade plan` shows available provider versions; upgrade them regularly, one minor version at a time, reading the release notes for API deprecations.
- **Least-privilege cloud identity**, scoped per environment if you can: a staging management cluster should not be able to touch production resource groups.

## When to use Cluster API, and when not to

| Situation | My choice |
| --- | --- |
| A few clusters on one cloud with a good managed service | The managed service, created with Terraform (AKS, EKS) |
| Many clusters that must stay identical and be upgraded together | Cluster API with ClusterClass |
| On-premises, vSphere, OpenStack or bare metal | Cluster API; it's where it shines most |
| Multi-cloud with the same cluster shape everywhere | Cluster API |
| A platform team offering "a cluster" as a self-service product | Cluster API, behind Git or a portal |
| One cluster, one team | Neither; keep it simple |

Cluster API and Terraform also combine well: Terraform builds the landing zone (networks, identities, the management cluster itself), and Cluster API takes over the lifecycle of the workload clusters. That's the same boundary I described in [my Terraform rules](/devlog/terraform-lessons): Terraform for foundations, controllers for things that need continuous reconciliation.

## The short version

- Cluster API describes clusters as Kubernetes resources and reconciles them continuously from a management cluster.
- Providers plug in infrastructure (CAPZ, CAPA, CAPV, Metal3), bootstrap (kubeadm, Talos) and control plane management.
- MachineDeployment → MachineSet → Machine mirrors Deployment → ReplicaSet → Pod; the current API is v1beta2.
- ClusterClass plus managed topologies: one template, short Cluster objects, upgrades by changing one version field.
- Upgrades replace machines (control plane first), MachineHealthChecks heal, the cluster-autoscaler scales.
- Protect the management cluster: GitOps, no automatic pruning, backups, least-privilege cloud identity.
