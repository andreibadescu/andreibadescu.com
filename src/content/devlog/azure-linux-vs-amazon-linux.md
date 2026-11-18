---
title: 'Azure Linux and Amazon Linux: the clouds’ own distributions, compared'
description: 'What Azure Linux 3.0 and Amazon Linux 2023 are, how they differ from Ubuntu, what changes for AKS and EKS node pools, and the end-of-life dates you should already have dealt with.'
date: 2026-08-20
tags: ['Linux', 'Azure', 'AWS', 'Kubernetes']
quiz:
  - q: "What do Azure Linux and Amazon Linux have in common?"
    options:
      - "Both are vendor-maintained distros tuned for their own cloud"
      - "Same codebase"
      - "Both are Windows"
      - "Both are Debian-based"
    answer: 0
    why: "Each cloud ships its own minimal, supported distro for nodes and VMs."
  - q: "What's the main reason to move AKS node pools to Azure Linux?"
    options:
      - "It's required"
      - "A smaller, Microsoft-supported image with fewer packages to patch"
      - "Cheaper VMs"
      - "More features than Ubuntu"
    answer: 1
    why: "Smaller images mean less attack surface and a single vendor for support."
  - q: "How do you migrate a node pool's OS safely?"
    options:
      - "Restart the nodes"
      - "Edit the VMSS image directly"
      - "Add a new pool, cordon and drain the old one"
      - "In place with apt"
    answer: 2
    why: "A new pool plus drain respects PDBs and lets you roll back."
---

Both big clouds now ship their own Linux distribution and push it as the default for container hosts. I run Kubernetes on Azure day to day and have used EKS too, so I get asked: are these just rebranded RHEL clones? Should I switch my node pools? Here's how I see them.

## Azure Linux

Azure Linux (it used to be called CBL-Mariner) is Microsoft's own distribution, built from source and used internally across Azure before it was offered to customers. On AKS it's an OS SKU you choose per node pool.

- **Current version: Azure Linux 3.0.** Generally available on AKS from Kubernetes 1.32.
- **RPM-based**, with `tdnf` (a small dnf-compatible package manager) instead of apt.
- **Minimal by design**: only the packages a container host needs. Smaller image, fewer CVEs to patch, faster node boot.
- **Kernel**: a 6.6 LTS kernel by default, with a 6.12 hardware-enablement option.
- **containerd 2.0** by default on 3.0, plus FIPS images (including ARM64) and Trusted Launch support.
- **AKS Automatic** uses Azure Linux for the system node pool by default.

```console
$ az aks nodepool add \
  --resource-group rg-platform --cluster-name aks-prod \
  --name azl3 --os-sku AzureLinux --mode User
```

Ask for `--os-sku AzureLinux`, not a specific version, and AKS picks the right Azure Linux version for your Kubernetes version.

**Azure Linux 2.0 is done.** AKS stopped supporting it on 30 November 2025, the node image is frozen, and from 31 October 2026 the images are removed, so you can't scale those node pools anymore. If you still have 2.0 pools, migrating them is not optional.

## Amazon Linux 2023

Amazon Linux 2023 (AL2023) is AWS's general-purpose distribution and the default for new EKS-optimised AMIs.

- **Fedora-based upstream**, RPM and `dnf`. Not binary-compatible with any RHEL release, and **EPEL doesn't apply**, which catches people migrating scripts.
- **Deterministic updates**: each AMI is locked to a specific repository version. `dnf upgrade` doesn't silently pull newer packages; you move to a new release version on purpose. That's great for reproducible nodes.
- **Kernel choice**: 6.1, 6.12 or 6.18 AMIs. The default kernel moved from 6.1 to 6.18 on 17 August 2026 for newly launched instances from the default AMIs.
- **Secure defaults**: IMDSv2 required by default, SELinux present (permissive by default), cgroup v2.
- **Support until June 2029.**
- On EKS, nodes are configured with **`nodeadm`** and a `NodeConfig` YAML instead of the old `bootstrap.sh` script. That's the biggest change when you migrate launch templates.

**Amazon Linux 2 reached end of support on 30 June 2026.** No more standard security updates. AL2-based node groups and AMIs should be gone.

AWS also has **Bottlerocket**, a separate, immutable, container-only OS with an API instead of a shell. It's a different philosophy and worth a look if you want nodes nobody can SSH into and change.

## Side by side

| | Azure Linux 3.0 | Amazon Linux 2023 | Ubuntu (for comparison) |
| --- | --- | --- | --- |
| Base | Built from source by Microsoft | Fedora-based upstream | Debian-based |
| Packages | RPM, `tdnf` | RPM, `dnf` | DEB, `apt` |
| Default kernel | 6.6 LTS (6.12 HWE option) | 6.18 for new default AMIs (6.1, 6.12 available) | Ubuntu kernel series |
| Update model | Rolling monthly node images | Versioned, deterministic repositories | Regular apt updates, node image updates |
| Main use | AKS node pools, Azure services | EC2, EKS nodes | Everywhere |
| Container runtime on Kubernetes | containerd 2.0 | containerd | containerd |

## What actually changes for you

Honestly, for workloads: almost nothing. Your containers bring their own userland. A container built on Debian runs the same on an Azure Linux node as on an Ubuntu node; it just shares a different kernel.

What changes is everything **on the node**:

- **DaemonSets that touch the host**: security agents, log shippers, GPU drivers, anything with a `hostPath` into `/etc` or `/var/log`, or that installs packages at start-up. Check vendor support for the distribution before migrating.
- **Node bootstrap scripts and custom images**: `apt` commands become `tdnf` or `dnf`, `bootstrap.sh` becomes `nodeadm` on EKS.
- **Kernel version**: matters for eBPF tooling ([eBPF for infrastructure engineers](/devlog/ebpf)) and some CNI features. I touched on kernel versions in [Linux 7.0](/devlog/linux-kernel-7-0).
- **Debugging on the node**: different package names, `tdnf` instead of `apt`, and fewer tools installed by default. `kubectl debug node/... --image=<your toolbox>` avoids caring.

## My take

- On a managed Kubernetes service, I default to the cloud's own distribution for node pools. It's what the provider tests most, patches fastest and tunes for their hypervisor.
- I keep an Ubuntu pool only when a vendor agent or driver doesn't support the native distro yet.
- I migrate with a **new node pool**, not in place: add an Azure Linux or AL2023 pool, cordon and drain the old pool (with [PodDisruptionBudgets](/devlog/poddisruptionbudget) in place), watch for a few days, then delete the old one.
- And I put the end-of-life dates in the team calendar. Both clouds gave plenty of warning for Azure Linux 2.0 and Amazon Linux 2. Nobody should be surprised by them.

## The short version

- Azure Linux 3.0 on AKS and AL2023 on EKS are minimal, cloud-tuned, RPM-based container hosts.
- Azure Linux 2.0 and Amazon Linux 2 are end of life.
- Workloads don't care; node-level agents, bootstrap scripts and kernel-dependent tools do.
- Migrate with a parallel node pool and drain the old one.
