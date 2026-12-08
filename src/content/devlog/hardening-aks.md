---
title: 'Hardening AKS as far as it reasonably goes'
description: 'Hardening AKS in six layers: API server access, workload identity, egress, admission and supply chain, nodes, and audit. The AKS setting behind each one, and the five to do first.'
date: 2026-12-08
tags: ['Kubernetes', 'Security', 'Azure']
quiz:
  - q: "You disabled local accounts on an existing AKS cluster. What else should you do?"
    options:
      - "Nothing, old admin kubeconfigs stop working on their own"
      - "Rotate the cluster certificates"
      - "Delete the Entra admin group"
      - "Restart every node"
    answer: 1
    why: "Admin kubeconfigs issued before the change hold certificates; rotating the cluster certificates revokes them."
  - q: "Why is egress the layer I care most about?"
    options:
      - "It's the cheapest to configure"
      - "Ingress controllers can't filter traffic"
      - "Stolen data and downloaded tooling both need an outbound connection"
      - "Kubernetes blocks egress by default"
    answer: 2
    why: "Once code runs in a pod, the attacker needs to send data out and pull tools in. A default route through a firewall with an allow-list stops both."
  - q: "SSH to the nodes is disabled. What still gives someone a root shell on a node?"
    options:
      - "Nothing, the node is sealed"
      - "kubectl port-forward"
      - "A Secret in kube-system"
      - "kubectl debug node, if they can create privileged pods"
    answer: 3
    why: "kubectl debug node doesn't need SSH. It runs a pod with host namespaces and the host filesystem, so control it with Pod Security admission and RBAC."
---

If I had to harden an AKS cluster as far as it reasonably goes, I wouldn't start with pod settings. I'd work through six layers, outside in: who can reach the API server, what identities pods have, where traffic can go (outbound most of all), what the cluster admits, what runs on the nodes, and what gets recorded when something changes. Each layer has a specific AKS setting behind it.

One shortcut: AKS Automatic clusters come with several of these already on, including API Server VNet Integration, Azure RBAC for Kubernetes authorization, Azure CNI Overlay powered by Cilium and the `NodeImage` node OS upgrade channel. On AKS Standard you turn them on yourself.

## 1. Control plane: few doors, all of them audited

The API server is the cluster. Anyone who can reach it with credentials can do whatever those credentials allow, so I shrink both the network path and the set of credentials.

**Network path.** Pick one of these:

- **Private cluster** (`--enable-private-cluster`): the API server gets a private endpoint in your VNet. Add `--disable-public-fqdn` so there isn't even a public DNS name for it.
- **API Server VNet Integration** (`--enable-apiserver-vnet-integration`): the API server sits behind an internal load balancer in a delegated subnet of your VNet, and node-to-API-server traffic stays private without a tunnel. It works for public and private clusters.
- **Authorized IP ranges** (`--api-server-authorized-ip-ranges`): the fallback for a public endpoint. You can't use them with a private cluster.

For a locked-down cluster I go private, with VNet integration. People come in through a VPN, ExpressRoute or a jump host; pipelines run on agents inside the network.

There's one more door to close on private clusters. `az aks command invoke` (the portal's **Run command**) runs `kubectl` inside the cluster through the Azure API, so it gets around your network restrictions. Turn it off with `--disable-run-command`; Azure Policy has a built-in audit for it.

**Credentials.** Use Entra ID for authentication, and every `kubectl` call comes from a real identity with MFA and Conditional Access:

- `--enable-aad` with `--enable-azure-rbac`: authorization comes from Azure role assignments (the docs now call this Microsoft Entra ID authorization for the Kubernetes API). The built-in roles are Azure Kubernetes Service RBAC Reader, Writer, Admin and Cluster Admin, assigned at cluster or namespace scope. Note that Writer can read Secrets and run pods as any ServiceAccount in the namespace, so it's more powerful than it sounds.
- `--disable-local-accounts`: without it, `az aks get-credentials --admin` hands out a static cluster-admin certificate that the docs call a non-auditable backdoor. If you disable local accounts on an existing cluster, **rotate the cluster certificates** afterwards to revoke admin kubeconfigs that already exist.
- **Break-glass through PIM.** Members of the group you pass in `--aad-admin-group-object-ids` are cluster admins. I make that group PIM-eligible with no standing members: an engineer activates it for a few hours, with a justification and, in production, an approver. AKS documents Privileged Identity Management for just-in-time access to both the control plane and node SSH. Day to day, people hold Reader or a namespace-scoped role.
- **Conditional Access** on the *Azure Kubernetes Service Microsoft Entra Server* application can require a compliant device for cluster access. PIM and Conditional Access both need Entra ID premium licensing.

[Azure Entra ID explained](/devlog/azure-entra-id-explained) covers the identity concepts behind this (Entra roles vs Azure RBAC, groups, PIM) if they're new to you.

## 2. Workload identity: no secrets in pods

A pod should never hold a long-lived credential for Azure. **Microsoft Entra Workload ID** lets a Kubernetes ServiceAccount exchange its projected token for an Entra token through a federated credential on a user-assigned managed identity. I use one identity per application, with role assignments only on what that application touches. The [Entra post](/devlog/azure-entra-id-explained) walks through the setup (`--enable-oidc-issuer --enable-workload-identity`, the ServiceAccount annotation and the `azure.workload.identity/use: "true"` pod label), so I won't repeat it.

For secrets that have to exist (third-party API keys, connection strings for things that don't support Entra), use the **Azure Key Vault provider for Secrets Store CSI Driver** (`--enable-addons azure-keyvault-secrets-provider`). The add-on creates its own managed identity and assigns it to the node scale set. I don't grant that identity anything, because it belongs to the node, not to an app. The `SecretProviderClass` should point at the app's own workload identity instead:

```yaml
apiVersion: secrets-store.csi.x-k8s.io/v1
kind: SecretProviderClass
metadata:
  name: shop-api-kv
  namespace: shop
spec:
  provider: azure
  parameters:
    usePodIdentity: "false"
    clientID: <identity-client-id>   # the app's user-assigned identity
    keyvaultName: kv-shop-prod
    tenantId: <tenant-id>
    objects: |
      array:
        - |
          objectName: payment-provider-key
          objectType: secret
```

For a CSI volume mount, the identity needs the cluster's OIDC issuer and a federated credential for the pod's ServiceAccount; the kubelet requests the token for the driver. Grant it `Key Vault Secrets User` on that one vault, and turn on autorotation so updated secrets reach the pod without a redeploy. Be careful with the option to sync mounted secrets into Kubernetes Secrets: it puts them back in etcd, which is what you were trying to avoid.

**Node identity.** By default every pod can reach the Instance Metadata Service at `169.254.169.254` and request tokens for the node's managed identities, including the kubelet identity. AKS has an IMDS restriction feature for non-host-network pods, but it's still in preview. Until it's GA, I make sure no egress policy allows that address, and I keep the kubelet identity's permissions minimal (typically `AcrPull` on one registry).

## 3. Network: default deny, and egress above all

**Dataplane.** I use Azure CNI powered by Cilium (`--network-plugin azure --network-plugin-mode overlay --network-dataplane cilium`). Cilium enforces Kubernetes NetworkPolicy itself, so there's no separate policy engine to run, and with Advanced Container Networking Services you get FQDN-based filtering, Layer 7 policies and WireGuard encryption on top. Two limitations to know: policies don't apply to `hostNetwork` pods, and `ipBlock` can't be used to allow node or pod IPs. [Cilium in practice](/devlog/cilium-in-practice) covers identities and debugging with Hubble.

**Default deny** in every application namespace, then explicit allows. The starting point is short:

```yaml
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: default-deny
  namespace: shop
spec:
  podSelector: {}
  policyTypes:
    - Ingress
    - Egress
```

Add an allow for DNS straight away, or nothing will resolve. Making this work across hundreds of namespaces and many teams is mostly about ownership, which I cover in [default-deny network policies at scale](/devlog/default-deny-network-policies-at-scale).

**Egress is where data leaves.** Ingress controls decide who can talk to your app. But once an attacker's code runs in a pod, through a compromised dependency or a remote code execution bug, it needs an outbound connection to send your data out and to download its tooling. If the cluster can open connections to anywhere on the internet, every other layer has to be perfect. So I route everything through a firewall that only allows what's needed:

<figure class="flow" data-reveal aria-label="Pod traffic passes Cilium network policy, then a user-defined route sends it to Azure Firewall, which only lets allow-listed destinations out; Azure services are reached through private endpoints">
<div class="flow-row"><div class="flow-node">Pod<small>shop-api</small></div><div class="flow-edge" aria-hidden="true"><i></i><em>policy</em></div><div class="flow-node">Cilium<small>default deny + FQDN</small></div><div class="flow-edge" aria-hidden="true"><i></i><em>0.0.0.0/0 UDR</em></div><div class="flow-node is-accent">Azure Firewall<small>allow-list</small></div><div class="flow-edge" aria-hidden="true"><i></i><em>allowed only</em></div><div class="flow-node is-dashed">Internet</div></div>
<figcaption>Two filters on the way out: Cilium per pod, the firewall for the whole cluster. ACR, Key Vault and databases never touch this path; they're private endpoints.</figcaption>
</figure>

- **Outbound type `userDefinedRouting`**: AKS creates no egress path; you attach a route table with `0.0.0.0/0` pointing at Azure Firewall (or another network virtual appliance) to the cluster subnet. Azure Firewall has an `AzureKubernetesService` FQDN tag that covers the endpoints AKS itself needs and is kept up to date. Microsoft suggests planning for at least 20 frontend IPs in production to avoid SNAT port exhaustion.
- A **NAT gateway** outbound type gives you a stable egress IP, but it doesn't filter anything. Fine for allow-listing at the destination, but it isn't egress control.
- The strictest option is a **network isolated cluster** (outbound type `none`, or `block`, which is in preview): AKS bootstraps from a private ACR cache instead of the public Microsoft Artifact Registry, and you open outbound access per feature.

**Private endpoints** for everything the workloads use: ACR (Premium SKU), Key Vault, databases, storage, with public network access disabled on each and private DNS zones linked to the cluster VNet. Then the firewall only handles real internet destinations.

Do you still need a service mesh for mTLS and L7 rules? [Network Policy vs Istio](/devlog/network-policy-vs-istio) and [Cilium killed service meshes and ingress controllers](/devlog/cilium-killed-service-meshes-and-ingress-controllers) answer that.

## 4. Admission and supply chain: only known images, only safe pods

**Pod Security Standards at restricted**, enforced with Pod Security admission labels on every application namespace and `privileged` only where a system component really needs it. [PSS, PSA and the old PSP](/devlog/pss-psa-and-psp) has the rollout process; restricted is also what blocks capabilities like [`SYS_PTRACE`](/devlog/sys-ptrace).

**A policy engine** for the rules PSA can't express. On AKS the obvious one is the **Azure Policy add-on** (`--enable-addons azure-policy`), which runs Gatekeeper for you and reports compliance in Azure. The built-in initiatives I assign:

- *Kubernetes cluster pod security restricted standards for Linux-based workloads* (or the baseline one first), with the effect switched from audit to deny once it's clean.
- *Kubernetes cluster containers should only use allowed images*, with a regex for your ACR's login server, so nothing gets pulled from Docker Hub directly.

The add-on doesn't support a separately installed Gatekeeper. If you'd rather write policies yourself, Kyverno or Kubernetes' own ValidatingAdmissionPolicy (CEL) are the alternatives.

**Signing and verification.** Sign images in CI with Notation, with the signing key kept in Key Vault, and verify signatures at admission. Be careful with the AKS **Image Integrity** feature (based on Ratify): it's in preview, supports only the audit effect, and the docs say not to use it for production registries or workloads. To actually block unsigned images today, I'd use Kyverno's `ImageValidatingPolicy` with a Notary attestor that trusts your signing certificate.

**Scanning.** Microsoft Defender for Containers does agentless vulnerability assessment of ACR images, running containers and nodes, and its gated deployment rules can audit or block deployments of images that don't meet your vulnerability policy. Keep scanning in the pipeline too; it just fails faster.

## 5. Nodes: patched, separated, no way in

- **Separate system and user node pools.** Taint the system pool with `CriticalAddonsOnly=true:NoSchedule` so application pods can't land next to CoreDNS and the CNI agents. Very sensitive workloads can get a pool of their own.
- **Patching on autopilot.** Set `--auto-upgrade-channel` (`patch` or `stable`) for Kubernetes versions and `--node-os-upgrade-channel` for the OS. `NodeImage` rolls nodes onto a new, patched image every week; `SecurityPatch` ships security fixes faster and reimages only when needed. Give each one a maintenance window (`aksManagedAutoUpgradeSchedule` and `aksManagedNodeOSUpgradeSchedule`) and set PodDisruptionBudgets so the rollouts are boring.
- **No SSH.** `--ssh-access disabled` on the cluster and on every node pool (the AKS docs still mark disabled SSH as preview). On an existing pool it takes effect after the next node image upgrade, and new pools default to SSH enabled, so put it in your node pool module. `entraid` is the other option if you need access with Conditional Access and PIM. Keep in mind that **`kubectl debug node` still works without SSH**: it starts a pod with host namespaces and the node's filesystem mounted. Enforcing baseline or restricted on namespaces blocks it there, and RBAC decides who can create pods in the namespaces that allow it.
- **Hardened OS.** Azure Linux is CIS Level 1 compliant, and AKS publishes CIS benchmark alignment for its Ubuntu images. For the strictest option, **Azure Container Linux** (GA from AKS 1.34) is immutable: `/usr` is read-only and protected by dm-verity, SELinux is enforcing, and it requires Trusted Launch with Secure Boot and vTPM. It supports only the `NodeImage` and `None` upgrade channels. If you tried Azure Linux with OS Guard, that preview is being retired from December 10, 2026, and Container Linux replaces it. [Azure Linux vs Amazon Linux](/devlog/azure-linux-vs-amazon-linux) has more on the distribution.
- **Encryption.** `--enable-encryption-at-host` encrypts temp disks and disk caches on the VM host. For Kubernetes Secrets in etcd, enable KMS data encryption, with customer-managed keys in Key Vault if your compliance rules require them.

Put together, the cluster-level part of all this is one command:

```console
$ az aks create -g rg-platform -n aks-prod \
  --enable-private-cluster --enable-apiserver-vnet-integration --disable-public-fqdn \
  --vnet-subnet-id <node-subnet-id> --apiserver-subnet-id <apiserver-subnet-id> \
  --enable-aad --enable-azure-rbac --aad-admin-group-object-ids <pim-group-id> --disable-local-accounts \
  --disable-run-command \
  --network-plugin azure --network-plugin-mode overlay --network-dataplane cilium \
  --outbound-type userDefinedRouting \
  --enable-oidc-issuer --enable-workload-identity \
  --enable-addons azure-keyvault-secrets-provider,azure-policy \
  --enable-defender \
  --os-sku AzureLinux --enable-encryption-at-host \
  --nodepool-taints CriticalAddonsOnly=true:NoSchedule \
  --auto-upgrade-channel stable --node-os-upgrade-channel NodeImage
```

In practice this lives in Terraform or Bicep, with the route table, firewall, private DNS zones and identities created first. User node pools, SSH settings and policy assignments go on top.

## 6. Detection and audit: know when the rules change

Prevention fails eventually; then what matters is whether anyone notices.

- **Diagnostic settings** on the cluster send `kube-audit-admin` (every write, without the high-volume `get` and `list` events) to a Log Analytics workspace in **resource-specific mode**, which lands in the `AKSAuditAdmin` table. Add `kube-audit` if you also need reads, and put that table on the Basic logs plan to keep the cost down. If your SIEM isn't Sentinel, the same diagnostic setting can stream to Event Hubs.
- **Alert on the changes that matter.** New or changed RoleBindings and ClusterRoleBindings from anything that isn't a system component:

```text
AKSAuditAdmin
| where ObjectRef.resource in ("clusterrolebindings", "rolebindings")
| where Verb in ("create", "update", "patch", "delete")
| extend Who = tostring(User.username)
| where Who !startswith "system:"
| project TimeGenerated, Who, Verb, Binding = tostring(ObjectRef.name), Namespace = tostring(ObjectRef.namespace)
```

  With Azure RBAC for Kubernetes, the most powerful grants don't happen in the cluster at all; they're Azure role assignments. So also alert in the Azure Activity Log on role assignment writes on the cluster's scope, on PIM activations of the admin group, and on writes to the managed cluster resource (that's where someone would re-enable local accounts).
- **Runtime detection** with Defender for Containers (`--enable-defender` deploys the sensor): alerts for suspicious activity in clusters, nodes and workloads, mapped to MITRE ATT&CK and visible in Defender XDR, plus binary drift detection and blocking for processes that weren't in the image.

## If you only do five things

1. **Private API server, Entra ID with Azure RBAC, local accounts disabled**, and cluster admin only through a PIM-eligible group.
2. **Workload ID for every app** and Key Vault through the CSI driver, with no Azure credentials in Secrets or environment variables.
3. **Egress through Azure Firewall** with `userDefinedRouting`, and private endpoints for ACR, Key Vault and databases.
4. **Restricted Pod Security** in every application namespace, plus Azure Policy allowing images only from your ACR.
5. **Audit logs to Log Analytics** with an alert on new role bindings and role assignments, and Defender for Containers switched on.

Everything else here (signing, Container Linux, network isolation, SSH off) is the next tier.

## Further reading

- [AKS: Manage local accounts](https://learn.microsoft.com/en-us/azure/aks/manage-local-accounts-managed-azure-ad)
- [AKS: Microsoft Entra ID authorization for the Kubernetes API](https://learn.microsoft.com/en-us/azure/aks/manage-azure-rbac)
- [AKS: Privileged Identity Management for cluster access](https://learn.microsoft.com/en-us/azure/aks/privileged-identity-management)
- [AKS: Conditional Access with Entra integration](https://learn.microsoft.com/en-us/azure/aks/access-control-managed-azure-ad)
- [AKS: Private clusters](https://learn.microsoft.com/en-us/azure/aks/private-clusters), [API Server VNet Integration](https://learn.microsoft.com/en-us/azure/aks/api-server-vnet-integration) and [authorized IP ranges](https://learn.microsoft.com/en-us/azure/aks/api-server-authorized-ip-ranges)
- [AKS: Command invoke and Run command](https://learn.microsoft.com/en-us/azure/aks/access-private-cluster)
- [AKS: Workload ID overview](https://learn.microsoft.com/en-us/azure/aks/workload-identity-overview) and [Secrets Store CSI Driver identity access](https://learn.microsoft.com/en-us/azure/aks/csi-secrets-store-identity-access)
- [AKS: Block pod access to IMDS (preview)](https://learn.microsoft.com/en-us/azure/aks/imds-restriction)
- [AKS: Azure CNI powered by Cilium](https://learn.microsoft.com/en-us/azure/aks/azure-cni-powered-by-cilium) and [Advanced Container Networking Services](https://learn.microsoft.com/en-us/azure/aks/advanced-container-networking-services-overview)
- [AKS: Outbound types](https://learn.microsoft.com/en-us/azure/aks/egress-outboundtype), [limit egress with Azure Firewall](https://learn.microsoft.com/en-us/azure/aks/limit-egress-traffic) and [network isolated clusters](https://learn.microsoft.com/en-us/azure/aks/concepts-network-isolated)
- [ACR: Private endpoints](https://learn.microsoft.com/en-us/azure/container-registry/container-registry-private-link)
- [Azure Policy for Kubernetes](https://learn.microsoft.com/en-us/azure/governance/policy/concepts/policy-for-kubernetes) and [built-in AKS policy definitions](https://learn.microsoft.com/en-us/azure/aks/policy-reference)
- [ACR: Sign images with Notation and Azure Key Vault](https://learn.microsoft.com/en-us/azure/container-registry/container-registry-tutorial-sign-build-push)
- [AKS: Image Integrity (preview)](https://learn.microsoft.com/en-us/azure/aks/image-integrity) and [Kyverno ImageValidatingPolicy](https://kyverno.io/docs/policy-types/image-validating-policy/)
- [Microsoft Defender for Containers](https://learn.microsoft.com/en-us/azure/defender-for-cloud/defender-for-containers-introduction)
- [AKS: System node pools](https://learn.microsoft.com/en-us/azure/aks/use-system-pools) and [node OS auto-upgrade](https://learn.microsoft.com/en-us/azure/aks/auto-upgrade-node-os-image)
- [AKS: Manage SSH access to nodes](https://learn.microsoft.com/en-us/azure/aks/manage-ssh-node-access)
- [Azure Container Linux for AKS](https://learn.microsoft.com/en-us/azure/aks/azure-container-linux-overview), [Azure Linux options for AKS](https://learn.microsoft.com/en-us/azure/azure-linux/get-started-aks) and [CIS Ubuntu benchmark for AKS](https://learn.microsoft.com/en-us/azure/aks/security-hardened-vm-host-image)
- [AKS: Host-based encryption](https://learn.microsoft.com/en-us/azure/aks/enable-host-encryption) and [KMS data encryption](https://learn.microsoft.com/en-us/azure/aks/kms-data-encryption-concepts)
- [Monitor AKS: resource logs](https://learn.microsoft.com/en-us/azure/aks/monitor-aks) and [AKSAuditAdmin table](https://learn.microsoft.com/en-us/azure/azure-monitor/reference/tables/aksauditadmin)
- [Kubernetes: Pod Security Standards](https://kubernetes.io/docs/concepts/security/pod-security-standards/)
