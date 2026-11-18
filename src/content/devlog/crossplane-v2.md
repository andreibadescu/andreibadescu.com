---
title: 'Crossplane v2: building your own cloud APIs on Kubernetes'
description: 'Providers, managed resources, XRDs, compositions with function pipelines, namespaced XRs, Operations, credentials with workload identity, Crossplane vs Terraform, and the pitfalls that can delete a database.'
date: 2026-10-25
tags: ['Platform Engineering', 'Kubernetes', 'Cloud', 'Azure']
---

When I prepared for the Certified Cloud Native Platform Engineer exam, the tool that kept coming up was Crossplane. That matched what I see in platform teams: once you have Kubernetes, GitOps and a policy engine, the next question is always "how do app teams get a database without opening a ticket?".

Crossplane's answer is to turn Kubernetes into a **control plane for everything**: you define your own APIs, like `PostgresDatabase` or `MessageQueue`, and Crossplane reconciles them into real cloud resources, continuously. It graduated in the CNCF in November 2025, shortly after a major v2 release that changed several fundamentals. This post covers how v2 works, how I'd build with it, and where it bites.

## The idea in one paragraph

You install **providers** that teach Kubernetes about a cloud's resources (a storage account, a PostgreSQL server, a DNS zone) as custom resources. Then you define **your own** higher-level API with a **composite resource definition**, and a **composition** that says which real resources make up one instance of it. App teams create instances of your API in their namespace. Crossplane creates, updates and repairs everything underneath, forever, the same way Kubernetes keeps a Deployment's pods running.

<figure class="flow" data-reveal aria-label="A team creates a PostgresDatabase in its namespace; a composition function pipeline turns it into managed resources and Kubernetes objects; providers reconcile them with the Azure API">
<div class="flow-row">
<div class="flow-node">App team<small>PostgresDatabase · size: medium</small></div>
<div class="flow-edge" aria-hidden="true"><i></i><em>XR</em></div>
<div class="flow-node is-accent">Composition<small>function pipeline</small></div>
<div class="flow-edge" aria-hidden="true"><i></i><em>compose</em></div>
<div class="flow-col">
<div class="flow-node">Flexible<wbr>Server<small>managed resource</small></div>
<div class="flow-node">Database + firewall rules<small>managed resources</small></div>
<div class="flow-node is-dashed">Secret · ConfigMap<small>any Kubernetes object</small></div>
</div>
<div class="flow-edge" aria-hidden="true"><i></i><em>reconcile</em></div>
<div class="flow-node">Azure API<small>via provider-azure</small></div>
</div>
<figcaption>The team asks for what they need; the platform decides how it's built. Crossplane keeps the two in sync.</figcaption>
</figure>

## The building blocks

**Providers** are packages: a controller plus the CRDs for one service family. The big cloud providers are split into service-scoped packages (one for networking, one for PostgreSQL, one for storage...), so you only install what you use. Most are generated from the corresponding Terraform providers, which is why their coverage is so broad.

**Managed resources (MRs)** are those CRDs: one MR is one external resource, like a `FlexibleServer` or a `VirtualNetwork`. They have a `spec.forProvider` with the cloud resource's settings and a `status.atProvider` with what the cloud reports back.

**ProviderConfigs** tell a provider which credentials and account to use.

**Composite resource definitions (XRDs)** define your API: its group, kind and schema. They're like CRDs, with Crossplane wiring.

**Compositions** define what one instance of that API is made of, as a **pipeline of functions**.

**Composite resources (XRs)** are the instances app teams create.

**Operations** run day-2 tasks with the same function pipelines: once, on a schedule, or when a watched resource changes.

## What changed in v2

If you learned Crossplane before 2025, a few things are different:

- **Namespaced by default.** XRs and managed resources now live in namespaces, so ordinary Kubernetes RBAC decides who can create what. Namespaced managed resources use API groups with `.m.` in them (for example `s3.aws.m.upbound.io`). Coverage is rolling out provider by provider, so check whether the services you need have namespaced kinds yet; cluster-scoped legacy resources keep working.
- **Claims are gone** for new designs. They existed to give namespaced users a handle on cluster-scoped XRs. With namespaced XRs, you just create the XR in your namespace.
- **Compose anything.** A composition can create any Kubernetes resource (a Deployment, a ConfigMap, a CloudNativePG cluster), not just Crossplane managed resources. That makes "app plus its infrastructure" a single API.
- **Functions only.** The old native patch-and-transform mode (`mode: Resources`) is removed; compositions always run a function pipeline. Patch-and-transform still exists, as a function.
- **Operations** are new (and alpha at the time of writing).
- **Managed resource activation policies** let you install a provider but activate only the CRDs you need, instead of hundreds.
- Also removed: `ControllerConfig` (use `DeploymentRuntimeConfig`), external secret stores, and native connection details on XRs. Package references must now be fully qualified, including the registry.

## Installing Crossplane and a provider

```bash
helm repo add crossplane-stable https://charts.crossplane.io/stable
helm install crossplane crossplane-stable/crossplane \
  --namespace crossplane-system --create-namespace \
  --version <pinned-version>
```

Then providers and functions, as packages:

```yaml
apiVersion: pkg.crossplane.io/v1
kind: Provider
metadata:
  name: provider-azure-dbforpostgresql
spec:
  package: xpkg.upbound.io/upbound/provider-azure-dbforpostgresql:<version>
  runtimeConfigRef:
    name: azure-workload-identity
---
apiVersion: pkg.crossplane.io/v1
kind: Function
metadata:
  name: function-patch-and-transform
spec:
  package: xpkg.crossplane.io/crossplane-contrib/function-patch-and-transform:<version>
---
apiVersion: pkg.crossplane.io/v1
kind: Function
metadata:
  name: function-auto-ready
spec:
  package: xpkg.crossplane.io/crossplane-contrib/function-auto-ready:<version>
```

Pin versions, and read each provider's registry and licensing terms; vendors have changed which versions are freely available before.

### Credentials: no secrets if you can avoid them

The tempting first step is a client secret in a Kubernetes Secret. Don't. On AKS, give the provider a **user-assigned managed identity** through workload identity. A `DeploymentRuntimeConfig` adds the ServiceAccount annotation and pod label the provider pods need:

```yaml
apiVersion: pkg.crossplane.io/v1beta1
kind: DeploymentRuntimeConfig
metadata:
  name: azure-workload-identity
spec:
  serviceAccountTemplate:
    metadata:
      annotations:
        azure.workload.identity/client-id: <identity-client-id>
  deploymentTemplate:
    spec:
      selector: {}
      template:
        metadata:
          labels:
            azure.workload.identity/use: "true"
```

The ProviderConfig then tells the provider to use the projected token instead of a secret. The exact fields depend on the provider and version (the Upbound Azure providers use an `OIDCTokenFile` credentials source with the tenant, subscription and client IDs), so take them from your provider's docs. The identity gets RBAC only on the resource groups the platform manages. My [Entra ID explainer](/devlog/azure-entra-id-explained) covers how the federation works.

Use **separate ProviderConfigs and identities per environment**, so a mistake in a development composition can't touch production.

## Designing an API: the XRD

This is the part that makes Crossplane a platform tool rather than "Terraform in YAML". The XRD is the contract with your users, so design it for **them**: what they care about, not what Azure needs.

```yaml
apiVersion: apiextensions.crossplane.io/v2
kind: CompositeResourceDefinition
metadata:
  name: postgresdatabases.platform.example.com
spec:
  scope: Namespaced
  group: platform.example.com
  names:
    kind: PostgresDatabase
    plural: postgresdatabases
  versions:
    - name: v1alpha1
      served: true
      referenceable: true
      schema:
        openAPIV3Schema:
          type: object
          properties:
            spec:
              type: object
              properties:
                size:
                  type: string
                  enum: [small, medium, large]
                  default: small
                  description: "small: dev and test. medium: most production services. large: talk to the platform team first."
                version:
                  type: string
                  enum: ["16", "17"]
                  default: "17"
                highAvailability:
                  type: boolean
                  default: false
            status:
              type: object
              properties:
                host:
                  type: string
```

The user sees three fields with safe defaults. SKUs, storage, backup retention, private networking, tags, diagnostic settings and naming conventions are the platform's decisions, encoded once in the composition. That's the whole value: **golden paths as an API**.

Version your XRDs like any API (`v1alpha1`, `v1beta1`, `v1`), and avoid breaking changes in a served version.

## Implementing it: the composition

```yaml
apiVersion: apiextensions.crossplane.io/v1
kind: Composition
metadata:
  name: postgres-azure
  labels:
    provider: azure
spec:
  compositeTypeRef:
    apiVersion: platform.example.com/v1alpha1
    kind: PostgresDatabase
  mode: Pipeline
  pipeline:
    - step: compose-resources
      functionRef:
        name: function-patch-and-transform
      input:
        apiVersion: pt.fn.crossplane.io/v1beta1
        kind: Resources
        resources:
          - name: server
            base:
              # Namespaced Azure kinds use the ".m." group where the provider supports them.
              apiVersion: dbforpostgresql.azure.m.upbound.io/v1beta1
              kind: FlexibleServer
              spec:
                forProvider:
                  location: westeurope
                  resourceGroupName: rg-platform-databases
                  skuName: B_Standard_B1ms
                  storageMb: 32768
                  backupRetentionDays: 14
                  # admin credentials, private networking, maintenance window and tags omitted for brevity
            patches:
              - type: FromCompositeFieldPath
                fromFieldPath: spec.version
                toFieldPath: spec.forProvider.version
              - type: FromCompositeFieldPath
                fromFieldPath: spec.size
                toFieldPath: spec.forProvider.skuName
                transforms:
                  - type: map
                    map:
                      small: B_Standard_B1ms
                      medium: GP_Standard_D2ds_v5
                      large: GP_Standard_D4ds_v5
              - type: ToCompositeFieldPath
                fromFieldPath: status.atProvider.fqdn
                toFieldPath: status.host
    - step: mark-ready
      functionRef:
        name: function-auto-ready
```

A few notes:

- **`function-patch-and-transform`** is the familiar declarative style: base resources plus patches. For more logic, use **`function-go-templating`** (Go templates), **`function-kcl`**, a Python function, or write your own function in Go or Python. A pipeline can chain several, for example compose with templates, then validate, then mark ready.
- **`function-auto-ready`** marks the XR ready when all composed resources are ready, so users can wait on one condition.
- **Status back to the user**: patch useful values (host name, connection info location) back to the XR's status. In v2, XRs no longer have native connection details, so compose a Secret yourself with the information apps need.

Before applying, render it locally. The Crossplane CLI runs the function pipeline against a sample XR and prints what would be created:

```bash
crossplane render xr.yaml composition.yaml functions.yaml
```

That's my unit test for compositions: render in CI, compare with expected output, fail the pull request on unexpected changes. (Older CLIs have it as `crossplane beta render`.)

## Using it

The app team writes this, in their own namespace, in their own repository:

<figure class="term" data-reveal aria-label="Terminal: crossplane beta trace">
<div class="term-bar" aria-hidden="true"><span></span><span></span><span></span><b>crossplane beta trace</b></div>
<pre><code><span class="tl c"><i>$</i> crossplane beta trace postgresdatabase orders-db -n team-orders</span>
<span class="tl o">NAME                                      SYNCED   READY   STATUS</span>
<span class="tl o">PostgresDatabase/orders-db (team-orders)  True     <span class="warn">False</span>   Creating: Unready resources: server</span>
<span class="tl o">├─ FlexibleServer/orders-db-7k2lp         True     <span class="warn">False</span>   Creating</span>
<span class="tl o">├─ FlexibleServerDatabase/orders-db-x9d   True     <span class="warn">False</span>   Waiting for server</span>
<span class="tl o">└─ Secret/orders-db-connection            -        <span class="ok">True</span>    Available</span><span class="term-cursor" aria-hidden="true"></span></code></pre>
</figure>

```yaml
apiVersion: platform.example.com/v1alpha1
kind: PostgresDatabase
metadata:
  name: orders-db
  namespace: team-orders
spec:
  size: medium
  highAvailability: true
```

Argo CD syncs it; Crossplane builds the server; status shows the host when it's ready. Behind a portal like Backstage (a software template opens the pull request), developers never see YAML at all.

To follow what's happening:

```bash
kubectl get postgresdatabase -n team-orders
crossplane beta trace postgresdatabase orders-db -n team-orders   # the whole tree with readiness and errors
kubectl get managed                                              # every managed resource and its Synced/Ready state
kubectl describe flexibleserver <name> -n team-orders            # events from the provider: API errors, quota problems
```

`Synced=False` means Crossplane couldn't apply the desired state (bad parameters, permissions, quota). `Ready=False` means it's applied but the cloud resource isn't available yet. Most errors are the cloud API's own error message, surfaced in the MR's conditions and events.

## Operations: day 2, declaratively

v2's **Operations** run function pipelines that aren't about composing resources:

- an **Operation** runs once (a migration, a one-off fix),
- a **CronOperation** runs on a schedule (weekly maintenance, certificate checks),
- a **WatchOperation** runs when a watched resource changes (react to a new cluster, a changed config).

They're alpha, so I treat them as something to experiment with rather than build critical processes on. But they fill a real gap: before, these jobs needed custom controllers or CronJobs with scripts and credentials.

## Crossplane vs Terraform

I use both, so this isn't a "which is better" fight:

| | Terraform | Crossplane |
| --- | --- | --- |
| Model | Plan and apply when someone runs it | Continuous reconciliation |
| State | State file in remote storage | The Kubernetes API (etcd) |
| Drift | Detected at the next plan | Corrected automatically |
| Abstractions | Modules, consumed by people who run Terraform | XRDs: real APIs with RBAC, validation and status |
| Self-service | Pipelines and pull requests to a Terraform repo | Namespaced resources, GitOps, portals |
| Access control | Whoever can run the pipeline | Kubernetes RBAC per namespace and kind |
| Learning curve | Lower for a single team | Higher; you're designing APIs and running controllers |

My split: **Terraform for foundations** (landing zones, networks, the clusters themselves, the identities Crossplane uses), **Crossplane for self-service resources** that app teams create and own (databases, queues, buckets, DNS records). It's the same boundary as in [my Terraform rules](/devlog/terraform-lessons): Terraform where a person runs a planned change, controllers where things must be reconciled continuously. For whole clusters as a self-service product, [Cluster API](/devlog/cluster-api) fits in the same model.

## Pitfalls

**Deleting the XR deletes the database.** That's the design: the XR owns its resources. A bad merge, a namespace deletion or an over-eager GitOps prune can remove production data. Protections I use:

- leave `Delete` out of the **management policies** on stateful managed resources, so deleting the object leaves the cloud resource in place (it becomes "orphaned" and can be re-imported),
- Argo CD with pruning disabled (or requiring confirmation) for platform resources,
- Kubernetes RBAC so only the platform team can delete database XRs in production namespaces,
- cloud-side locks and backups as the last line of defence.

**Importing existing resources.** Create the managed resource with the external name of the existing resource and a management policy of `Observe` only. Crossplane reads it without changing anything; once the spec matches reality, widen the policies.

**Live composition changes.** Changing a composition can update or replace resources for every XR that uses it. Use composition revisions, and for sensitive APIs set the XR's composition update policy to manual, so XRs move to a new revision only when you choose.

**CRD bloat and controller resources.** Each provider installs many CRDs, and each provider pod needs memory and CPU. Install only the service-scoped providers you need, use activation policies to enable only the kinds you use, and give provider pods resource requests.

**Crossplane fights manual changes.** Someone changes a firewall rule in the portal, and Crossplane changes it back within minutes. That's the point, but tell people before they find out during an incident.

**Debugging needs Kubernetes and cloud knowledge.** A failed reconcile might be your composition, the provider, the cloud API, quota or permissions. Good conditions, events and `crossplane beta trace` help; so does alerting on managed resources that stay `Synced=False`.

## The short version

- Crossplane reconciles cloud resources from Kubernetes, and lets you publish your own APIs on top.
- v2: namespaced XRs and managed resources, no claims, compose any Kubernetes object, function pipelines only, Operations.
- Design XRDs for users: few fields, safe defaults; encode platform decisions in compositions.
- Workload identity instead of secrets; separate ProviderConfigs per environment.
- Render compositions in CI, trace XRs when debugging, protect stateful resources from deletion.
- Terraform for foundations, Crossplane for continuous, self-service resources.
