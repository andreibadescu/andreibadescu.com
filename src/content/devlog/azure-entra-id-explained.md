---
title: 'Azure Entra ID explained for noobies'
description: 'Tenants, users and groups, two completely different RBAC systems, app registrations vs service principals, managed identities and workload identity on AKS. The Entra ID tour I give every new engineer.'
date: 2026-10-03
tags: ['Azure', 'Security', 'Cloud']
quiz:
  - q: "What's the best credential for workloads on AKS?"
    options:
      - "Workload identity with a federated managed identity"
      - "A client secret in a Secret"
      - "A shared key"
      - "A user's password"
    answer: 0
    why: "Federation lets the pod's ServiceAccount token be exchanged without any stored secret."
  - q: "Azure RBAC vs Entra roles: which grants access to Azure resources?"
    options:
      - "Azure RBAC role assignments"
      - "Neither"
      - "Entra roles"
      - "Both equally"
    answer: 0
    why: "Entra roles govern the directory; Azure RBAC governs subscriptions and resources."
  - q: "App registration vs enterprise application:"
    options:
      - "Two unrelated objects"
      - "Same thing"
      - "Both are users"
      - "The app's definition vs its instance (service principal) in a tenant"
    answer: 3
    why: "A registration defines the app; the enterprise app is its service principal."
---

Every engineer who joins an Azure team hits the same wall in their first week: "I'm Owner on the subscription, why can't I create an app registration?" or "The pipeline has a service principal, but which one, and where is its secret?"

Entra ID (it was called Azure Active Directory until 2023) isn't hard. It's just full of similar-sounding words. Here's the tour I give.

## The tenant is the root of everything

A **tenant** is one instance of Entra ID: a directory of identities for one organisation, with its own tenant ID (a GUID) and domain like `contoso.onmicrosoft.com`.

- Users, groups, applications and their permissions live **in the tenant**.
- Azure **subscriptions** (where resources and bills live) **trust exactly one tenant** for authentication.
- One tenant can have many subscriptions. Subscriptions can be organised into **management groups**.

```text
Tenant (identities)
 └─ Management group
     └─ Subscription (billing + resources)
         └─ Resource group
             └─ Resource (VM, AKS cluster, Key Vault...)
```

## Identities: who can sign in

- **Users**: people. Members of your organisation, or **guests** invited from other tenants.
- **Groups**: collections of users (and other identities). Assign permissions to groups, never to individuals; then joining and leaving the team is one group change.
- **Service principals**: identities for applications and automation.
- **Managed identities**: service principals that Azure manages for you, with no secrets. More on these below, because they're the most important part.

## Two RBAC systems, and why you're confused

This is the number one source of confusion. There are **two separate permission systems**:

**Entra roles** control the **directory**: creating users, managing groups, registering applications, granting consent. Examples: Global Administrator, User Administrator, Application Administrator. They're assigned at tenant level.

**Azure RBAC** controls **resources**: VMs, storage, AKS, Key Vault. Examples: Owner, Contributor, Reader, plus hundreds of specific roles like "Key Vault Secrets User". Assigned at a **scope**: management group, subscription, resource group or single resource, and inherited downwards.

Being **Owner** of a subscription gives you **nothing** in the directory. Being **Global Administrator** gives you nothing on resources by default. That's why "I'm Owner, why can't I register an app?" happens. Different system.

```console
# Azure RBAC: give a group read access to one resource group
$ az role assignment create \
  --assignee-object-id <group-object-id> --assignee-principal-type Group \
  --role Reader \
  --scope /subscriptions/<sub-id>/resourceGroups/rg-shop
```

Least privilege means the smallest role at the smallest scope. "Contributor on the subscription" for a pipeline that deploys one app is far too much.

## App registrations vs enterprise applications

The other naming trap.

- An **app registration** is the **definition** of an application: its name, redirect URIs, the APIs it exposes, the permissions it asks for, and its credentials. It lives in one "home" tenant.
- An **enterprise application** is a **service principal**: the **instance** of that application in a specific tenant, which is what actually gets permissions and role assignments.

When you register an app in your tenant, you get both: the registration and a service principal for it in the same tenant. A multi-tenant SaaS app has one registration in the vendor's tenant and a service principal in every customer tenant that uses it.

When you give a pipeline "a service principal", you assign Azure roles to the enterprise application, and it authenticates with credentials configured on the app registration.

## Credentials: from worst to best

1. **Client secrets**: a password for the app. They expire, get copied into variables, end up in logs. Avoid where you can.
2. **Certificates**: better, but you still have to store and rotate them.
3. **Federated credentials (workload identity federation)**: no secret at all. Entra trusts tokens from an external identity provider, such as GitHub Actions, Azure DevOps, or a Kubernetes cluster, for a specific subject. The pipeline exchanges its own OIDC token for an Entra token.
4. **Managed identities**: for things running **in Azure**. Azure creates and rotates the credentials, and your code just asks for a token.

## Managed identities

- **System-assigned**: created with a resource (a VM, a Function App), deleted with it. One identity per resource.
- **User-assigned**: a standalone Azure resource you create once and attach to one or more resources. Survives the resources it's attached to, so role assignments don't need re-creating.

I prefer user-assigned identities for anything managed with Terraform: the identity and its role assignments are created first, and the compute that uses it can be replaced freely.

## Workload identity on AKS

Pods shouldn't use node identities or secrets to reach Azure. **Microsoft Entra Workload ID** lets a Kubernetes ServiceAccount act as a user-assigned managed identity:

<figure class="flow" data-reveal aria-label="A pod presents its Kubernetes ServiceAccount token to Entra ID, which trusts it through a federated credential and returns an access token for Key Vault">
<div class="flow-row"><div class="flow-node">Pod<small>ServiceAccount token</small></div><div class="flow-edge" aria-hidden="true"><i></i><em>exchange</em></div><div class="flow-node is-accent">Entra ID<small>federated credential</small></div><div class="flow-edge" aria-hidden="true"><i></i><em>access token</em></div><div class="flow-node">Managed identity<small>id-shop-api</small></div><div class="flow-edge" aria-hidden="true"><i></i><em>RBAC</em></div><div class="flow-node">Key Vault<small>secrets</small></div></div>
<figcaption>No secret anywhere: the cluster&#x27;s OIDC issuer vouches for the ServiceAccount.</figcaption>
</figure>

```console
# 1. Cluster: enable the OIDC issuer and workload identity
$ az aks update -g rg-platform -n aks-prod --enable-oidc-issuer --enable-workload-identity
ISSUER=$(az aks show -g rg-platform -n aks-prod --query oidcIssuerProfile.issuerUrl -o tsv)

# 2. Identity: create it and trust the ServiceAccount's tokens
$ az identity create -g rg-shop -n id-shop-api
$ az identity federated-credential create -g rg-shop --identity-name id-shop-api --name shop-api \
  --issuer "$ISSUER" --subject system:serviceaccount:shop:shop-api --audience api://AzureADTokenExchange

# 3. Permissions: only what it needs
$ az role assignment create --assignee <identity-principal-id> --role "Key Vault Secrets User" --scope <key-vault-id>
```

```yaml
apiVersion: v1
kind: ServiceAccount
metadata:
  name: shop-api
  namespace: shop
  annotations:
    azure.workload.identity/client-id: <identity-client-id>
---
# and on the pod template:
metadata:
  labels:
    azure.workload.identity/use: "true"
spec:
  serviceAccountName: shop-api
```

The Azure SDKs pick it up automatically with `DefaultAzureCredential`. No secret anywhere, and the token only works for that ServiceAccount in that namespace in that cluster.

## Signing in to AKS with Entra ID

For people, integrate the cluster with Entra ID and **disable local accounts**, so every `kubectl` user is a real identity with MFA. Then choose how authorisation works: **Kubernetes RBAC with Entra groups** (RoleBindings that reference group object IDs) or **Azure RBAC for Kubernetes** (role assignments on the cluster resource). `kubelogin` handles the token flow on the command line.

## Things to set up early

- **MFA and Conditional Access** for every human, especially admins.
- **Privileged Identity Management (PIM)**: admin roles are eligible, not permanent. You activate them for a few hours with a justification.
- **Groups for everything**, named consistently (`grp-aks-prod-readers`).
- **No long-lived secrets in pipelines**: use federated credentials.
- **Review guest users and app consents** regularly.

## The short version

- Tenant holds identities; subscriptions trust one tenant and hold resources.
- Entra roles govern the directory; Azure RBAC governs resources. Owner is not Global Admin.
- App registration is the definition; enterprise application (service principal) is the instance that gets permissions.
- Prefer managed identities and federated credentials. On AKS, use Workload ID instead of secrets.
