---
title: 'Moving on-prem to Azure: AVS, native VMs or AKS?'
description: 'What Azure VMware Solution is, why "bare-metal Azure VMs" is a contradiction, and how lift-and-shift to AVS, rehosting to Azure VMs and refactoring to AKS compare and combine in a migration.'
date: 2026-12-08
tags: ['Azure', 'Cloud', 'Kubernetes', 'Platform Engineering']
quiz:
  - q: "Which of these gives you whole physical servers running VMware ESXi, managed by Microsoft?"
    options:
      - "Azure Dedicated Host"
      - "A large Azure VM size"
      - "Azure VMware Solution"
      - "An AKS node pool"
    answer: 2
    why: "AVS private clouds are vSphere clusters built from dedicated bare-metal hosts. Dedicated Host gives you a physical server, but you still run Azure VMs on Azure's hypervisor."
  - q: "What's the usual tool for moving VMware VMs into AVS without changing them?"
    options:
      - "VMware HCX"
      - "kubectl"
      - "Azure Site Recovery"
      - "Azure Data Box"
    answer: 0
    why: "HCX connects on-prem vSphere to the private cloud and offers vMotion, bulk migration, replication assisted vMotion and cold migration."
  - q: "Since November 2025, where does the VMware Cloud Foundation licence for a new AVS deployment come from?"
    options:
      - "It's included in the AVS host price"
      - "It isn't needed in Azure"
      - "Azure Hybrid Benefit"
      - "You buy it from Broadcom and register it on the private cloud"
    answer: 3
    why: "New deployments must use portable VCF (BYOL); Microsoft no longer includes the licence with new AVS nodes."
---

Ordinary Azure VMs are never bare metal. When a workload in Azure really runs on dedicated physical hosts, for a VMware estate that almost always means AVS. Azure VMware Solution (AVS) rents you whole physical servers running VMware, so you can move a vSphere estate into Azure without changing it. Native Azure VMs mean changing the hypervisor, and AKS means changing the application. Most real migrations end up using more than one of these, so it's worth knowing what each one gives you and what it takes away.

## What AVS actually is

Azure VMware Solution gives you a **private cloud**: VMware vSphere clusters built from **dedicated bare-metal hosts** in Azure data centres, with vCenter Server, vSAN, vSphere and NSX already deployed. Microsoft racks the hardware and deploys, patches and upgrades ESXi, vCenter, vSAN and NSX. You run your VMs on top, with the same vSphere tools you use on-prem.

A few facts that come up straight away:

- **Clusters are 3 to 16 hosts.** Three is the minimum; Microsoft recommends at least four so vSAN still has room while a host is in maintenance.
- **Hosts are fixed SKUs**: AV36, AV36P, AV48, AV52 and AV64, with 36 to 64 physical cores and 576 GB to 1.5 TB of RAM each. Which ones you can get depends on the region, and you need an approved host quota before you can deploy.
- **You pay per host**, pay-as-you-go or with 1- or 3-year reserved instances. A VM that's switched off still sits on a host you pay for.
- **Two generations.** Gen 1 connects to your Azure virtual networks through a Microsoft-managed ExpressRoute circuit. Gen 2 (AV64 only) puts the hosts directly in an Azure virtual network.
- **You don't get root.** There's no ESXi root and no `administrator@vsphere.local`. You get the CloudAdmin role in vCenter and NSX, and Microsoft keeps the rest.

### Is it bare metal? A one-line answer for each

- **Azure VMware Solution:** yes. Dedicated physical hosts running ESXi, and you manage the VMs on them through vCenter.
- **Azure Dedicated Host:** a dedicated physical server, but not bare metal for you. You place ordinary Azure VMs on it and they still run on Azure's hypervisor. You get hardware isolation and some control over maintenance, and you pay per host, however many VMs you put on it.
- **Regular Azure VMs:** no. They're guests on the Azure hypervisor, which is based on Hyper-V, on hardware shared with other customers. A big VM size is still a VM.
- **AKS:** no. Node pools are Azure VMs (scale sets), so the same answer applies.

Strictly, AVS isn't Azure's only non-virtualised option: **Azure Large Instances** (BareMetal Infrastructure) serve a few specialised workloads such as SAP HANA. For a vSphere estate, though, AVS is the bare-metal answer.

## Three ways to move a VMware estate

### 1. Lift and shift to AVS

You keep vSphere and move VMs as they are with **VMware HCX**. HCX pairs your on-prem vCenter with the private cloud, can stretch Layer 2 networks so VMs keep their IP addresses, and offers several migration types: **HCX vMotion** (live, one VM at a time), **bulk migration** (in parallel, with a reboot at cutover), **replication assisted vMotion** (live and in parallel), **cold migration**, and OS assisted migration for Hyper-V and KVM guests. On-prem must be vSphere 6.5 or later.

- **You gain:** speed. No re-platforming, the same tools, runbooks and backup software. It's the fastest way out of a data centre with a contract end date.
- **You give up:** cloud elasticity. You scale in whole hosts and pay for them whether they're busy or not. You also keep the VMware skills requirement and the VMware licence (more on that below).

### 2. Rehost to native Azure VMs

You keep the OS and the application but swap the hypervisor. **Azure Migrate** handles this. The docs now call it **Azure Catalyst (formerly Azure Migrate)**, but it's the same service. An appliance in your data centre discovers servers and collects performance data. Assessments then tell you about Azure readiness, right-sizing, cost and dependencies (they can also size an AVS deployment). The migration tool replicates VMware VMs to Azure, agentless or agent-based.

- **You gain:** per-VM sizing and billing, autoscaling with scale sets, and native Azure tools for backup, DR, patching and monitoring. No VMware licence.
- **You give up:** some speed and some sameness. Every VM changes hypervisor, drivers and agents, IP addressing usually changes, and each one needs testing. The OS is still yours to patch.

### 3. Refactor to AKS or PaaS

You containerise the application or move parts of it to managed services (App Service, Azure SQL, and so on). Azure Migrate can assess web apps for App Service and AKS, but most of the work is engineering: building images, externalising configuration and state, setting up pipelines.

- **You gain:** the most cloud benefit. Scaling per pod and per node, rolling deployments, a managed Kubernetes control plane, and far fewer servers to patch by hand.
- **You give up:** time, and the comfort of the old model. It takes the most work per application, and the team needs Kubernetes skills (I wrote about [running clusters declaratively with Cluster API](/devlog/cluster-api) and [what hardening AKS involves](/devlog/hardening-aks)).

### Side by side

| | AVS | Native Azure VMs | AKS / PaaS |
| --- | --- | --- | --- |
| What changes | Location only | Hypervisor | Application |
| Main tool | VMware HCX | Azure Migrate (Azure Catalyst) | Your build pipeline |
| Speed to exit a data centre | Fastest | Medium | Slowest |
| Skills needed | vSphere, NSX | Azure IaaS | Kubernetes, cloud-native |
| Billed by | Host | VM size | Node VMs, or the service |
| Scales in | Whole hosts | VMs | Pods and nodes |
| VMware licence | Yes, portable VCF | No | No |

## The licensing change you need to know about

Broadcom changed VMware licensing for all the hyperscalers, and Microsoft documents what it means for AVS:

- Since **1 November 2025**, Microsoft no longer includes the VMware Cloud Foundation (VCF) licence with new AVS nodes. New deployments use **portable VCF** (bring your own licence): you buy a VCF subscription from Broadcom and register it per private cloud, by core count.
- License-included pay-as-you-go deployments had to move to portable VCF by **31 October 2026**.
- License-included reserved instances retire on **30 August 2027**. You exchange them for VCF BYOL reservations or move the workloads off AVS.

AVS isn't going away, only the license-included SKUs are. But the business case now has two invoices, Microsoft's for hosts and Broadcom's for VCF: one more reason to treat AVS as a stage, not a destination.

```console
$ az vmware private-cloud list --resource-group rg-avs --output table
$ az vmware private-cloud get-vcf-license --resource-group rg-avs --private-cloud-name avs-weu-01
```

## How they combine in a real programme

The pattern I find makes the most sense: **AVS as a bridge, AKS and managed services as the destination.**

1. Move the estate to AVS with HCX to hit the data-centre exit date. Nothing changes inside the VMs.
2. Rehost the simple, stable servers to native Azure VMs once you have time, which shrinks the number of AVS hosts.
3. Refactor the applications that change often, or need to scale, onto AKS and PaaS, and drain them out of AVS.
4. Give hosts back as clusters empty. Cluster size and reservation terms are planning inputs: you can't go below three hosts in a cluster, and a 3-year reservation is a commitment.

<figure class="flow" data-reveal aria-label="On-premises vSphere moves to Azure VMware Solution through HCX; workloads are later rehosted to Azure VMs or refactored onto AKS and managed services, all connected through a hub virtual network">
<div class="flow-row"><div class="flow-node">On-prem vSphere<small>data centre to exit</small></div><div class="flow-edge" aria-hidden="true"><i></i><em>HCX</em></div><div class="flow-node is-accent">Azure VMware Solution<small>bridge · same VMs</small></div><div class="flow-edge" aria-hidden="true"><i></i><em>modernise</em></div><div class="flow-col"><div class="flow-node">Azure VMs<small>rehosted servers</small></div><div class="flow-node">AKS · PaaS<small>refactored apps</small></div></div></div>
<figcaption>Everything talks through the hub: ExpressRoute and Global Reach to on-prem, the hub virtual network to AVS and the spokes.</figcaption>
</figure>

### The networking between them

During the move, all three places have to talk to each other: on-prem, AVS and your Azure virtual networks.

- **On-prem to AVS:** with **ExpressRoute Global Reach** you link your own ExpressRoute circuit to the AVS private cloud's circuit at the Microsoft edge. You need it because an ExpressRoute gateway won't pass traffic from one circuit to another. Where Global Reach isn't available (some locations don't allow it), you build the routing with Azure VMs instead, and the Cloud Adoption Framework has worked examples. VPN and Virtual WAN are also supported ways to connect.
- **AVS to Azure:** in Gen 1, the private cloud's circuit connects to an ExpressRoute gateway in your **hub** virtual network. For production, Microsoft recommends the Ultra Performance gateway with FastPath. In Gen 2, the hosts are in a virtual network already.
- **Spokes:** AKS clusters and VM workloads sit in spoke virtual networks peered to the hub, so a pod on AKS can reach a database still on AVS mid-migration. Agree non-overlapping IP ranges across on-prem, AVS and the spokes before deploying anything.

## Operational differences that bite

**Who patches what.** On AVS, Microsoft patches ESXi, vCenter, vSAN and NSX on its own schedule (you get notified through Service Health). You patch the guest OS and everything in it. On native VMs, Azure runs the hypervisor and the guest OS is yours to patch, with Azure Update Manager to help. On AKS, Microsoft runs the control plane, and you choose a node OS upgrade channel (`NodeImage` is the default for new clusters) and a Kubernetes upgrade cadence. The work doesn't disappear on any path. It moves.

**Backup and DR.** AVS VMs aren't Azure VMs, so Azure Backup and Azure Site Recovery for Azure VMs don't apply to them directly. You use VMware-style tools: partner backup products (Veeam, Commvault, Rubrik, Cohesity and others) and VMware Live Site Recovery, Zerto or JetStream for DR. For Live Site Recovery, AVS only handles install, uninstall and upgrade, and for all the partner tools, support comes from the vendor, not Microsoft. Native VMs get Azure Backup and Site Recovery. AKS has Azure Backup for AKS for cluster state and persistent volumes, but the best AKS DR is a cluster you can rebuild from code (I wrote about [Terraform lessons](/devlog/terraform-lessons) and [designing past a single region's SLA](/devlog/five-nines-on-a-four-nines-cloud)).

**Identity.** vCenter in AVS uses Active Directory over LDAPS as an identity source, added with a run command because CloudAdmin can't add one itself. So AVS keeps you dependent on AD. Azure VMs can sign in with Entra ID, and AKS uses Entra ID for people and workload identity for pods (see [Entra ID explained](/devlog/azure-entra-id-explained)). The AVS resource itself, in the Azure portal, is controlled by Azure RBAC.

**Monitoring.** AVS sends platform logs to Azure Monitor. To manage and monitor the VMs inside it like Azure resources, you enable **Arc-enabled AVS** and install the Arc agent. Native VMs and AKS plug straight into Azure Monitor. Expect two monitoring worlds, vCenter and Azure, for as long as AVS is part of the estate.

## A short decision guide

Questions I'd ask before choosing a path for any group of workloads:

- **What's the deadline?** A hard data-centre exit date pushes toward AVS first. No deadline gives you room to rehost or refactor properly.
- **How deep is the VMware dependency?** NSX micro-segmentation, vSphere-specific appliances, vendor support that's only certified on vSphere, a VMware DR runbook. The deeper it goes, the stronger the case for AVS.
- **What can the team run?** A vSphere team is productive on AVS on day one. Native Azure and Kubernetes need skills you may have to build or hire.
- **Compliance and isolation?** Dedicated hosts (AVS or Azure Dedicated Host) can be a requirement. Check what your regulator actually asks for before assuming it rules out shared hosts.
- **How long will the workload live?** Something retiring in 18 months doesn't deserve a rewrite. Something central to the business for the next ten years probably does.
- **What do the licences cost?** VCF from Broadcom for AVS, plus Windows Server and SQL Server, where Azure Hybrid Benefit and Extended Security Updates come into it on every path.

And one follow-up question is worth asking in any migration discussion: **"Are any workloads going through AVS first, or straight to AKS?"** The answer shows whether there's a deadline, how much VMware stays, which network and identity setups must coexist, and whether the plan has a date for leaving AVS or only for arriving.

## The short version

- AVS is VMware on dedicated bare-metal hosts. Azure VMs (Dedicated Host included) and AKS nodes are not bare metal.
- AVS with HCX is fastest, native VMs change the hypervisor, AKS and PaaS take the most work and give the most back.
- New AVS deployments need a portable VCF licence from Broadcom.
- AVS works well as a bridge out of the data centre, with AKS and managed services as the destination, joined by ExpressRoute, Global Reach and hub-spoke.
- Patching, backup, identity and monitoring differ per path. Plan to run two at once.

## Further reading

- [Introduction to Azure VMware Solution](https://learn.microsoft.com/azure/azure-vmware/introduction)
- [Azure VMware Solution Generation 2](https://learn.microsoft.com/azure/azure-vmware/native-introduction)
- [Azure VMware Solution FAQ](https://learn.microsoft.com/azure/azure-vmware/faq)
- [Save costs with Azure VMware Solution reserved instances](https://learn.microsoft.com/azure/azure-vmware/reserved-instance)
- [Portable VMware Cloud Foundation licensing reference for AVS](https://learn.microsoft.com/azure/azure-vmware/portable-vcf-licensing-reference)
- [AVS license-included service retirement](https://learn.microsoft.com/azure/azure-vmware/license-included-service-retirement)
- [VMware HCX migration considerations](https://learn.microsoft.com/azure/azure-vmware/architecture-migrate)
- [AVS networking architecture](https://learn.microsoft.com/azure/azure-vmware/architecture-networking)
- [AVS access and identity architecture](https://learn.microsoft.com/azure/azure-vmware/architecture-identity)
- [Backup solutions for AVS VMs](https://learn.microsoft.com/azure/azure-vmware/ecosystem-back-up-vms)
- [Disaster recovery solutions for AVS VMs](https://learn.microsoft.com/azure/azure-vmware/ecosystem-disaster-recovery-vms)
- [Deploy Arc-enabled VMware vSphere for AVS](https://learn.microsoft.com/azure/azure-vmware/deploy-arc-for-azure-vmware-solution)
- [az vmware private-cloud reference](https://learn.microsoft.com/cli/azure/vmware/private-cloud)
- [Azure Catalyst (formerly Azure Migrate) overview](https://learn.microsoft.com/azure/migrate/migrate-services-overview)
- [Azure Dedicated Host](https://learn.microsoft.com/azure/virtual-machines/dedicated-hosts)
- [Hypervisor security on the Azure fleet](https://learn.microsoft.com/azure/security/fundamentals/hypervisor)
- [What is Azure Large Instances?](https://learn.microsoft.com/azure/azure-large-instances/what-is-azure-large-instances)
- [AKS core concepts](https://learn.microsoft.com/azure/aks/concepts-clusters-workloads)
- [AKS node OS auto-upgrade](https://learn.microsoft.com/azure/aks/auto-upgrade-node-os-image)
- [Azure Backup for AKS](https://learn.microsoft.com/azure/backup/azure-kubernetes-service-backup-overview)
- [Azure Site Recovery overview](https://learn.microsoft.com/azure/site-recovery/site-recovery-overview)
- [Azure Update Manager](https://learn.microsoft.com/azure/update-manager/overview)
