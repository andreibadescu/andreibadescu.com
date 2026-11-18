---
title: 'Terraform: the rules I follow after years of plans and applies'
description: 'State, locking and secrets, small blast radius, plan files in CI, pinned providers, import and moved blocks, drift detection, and where I stop using Terraform.'
date: 2026-10-08
tags: ['Terraform', 'Cloud', 'Azure']
quiz:
  - q: "Why apply exactly the plan reviewed in CI?"
    options:
      - "So what runs is what was reviewed, not a fresh plan"
      - "To save state"
      - "It's faster"
      - "Terraform requires it"
    answer: 0
    why: "terraform apply tfplan avoids surprises between review and apply."
  - q: "A plan shows -/+ on a database. What does it mean?"
    options:
      - "Destroy and recreate: a replacement"
      - "An update in place"
      - "A refresh"
      - "A no-op"
    answer: 0
    why: "-/+ means replacement, often forced by one attribute."
  - q: "How should you refactor resource addresses?"
    options:
      - "terraform state mv by hand"
      - "moved blocks in code"
      - "Delete and recreate"
      - "Edit the state file"
    answer: 1
    why: "moved blocks are reviewed and reproducible."
---

I've written Terraform across Azure and AWS for years, and recently made it official with the HashiCorp Terraform Associate. The exam checks the basics. The lessons below are the things I learned from running Terraform for real infrastructure, usually the hard way.

## 1. State is the most important file you own

Terraform's state maps your code to real resources. Lose it or corrupt it and Terraform no longer knows what it manages.

- **Remote state, always**, in a storage account or bucket with versioning turned on, so you can recover an older version.
- **Locking, always.** The `azurerm` backend locks with a blob lease. The S3 backend can now lock natively with a lock file (`use_lockfile = true`), so you no longer need a DynamoDB table.
- **State contains secrets.** Generated passwords, connection strings, private keys, all in plain text. Restrict access to the state storage like you would a Key Vault, and keep it private.

```hcl
terraform {
  backend "azurerm" {
    resource_group_name  = "rg-tfstate"
    storage_account_name = "sttfstateprod001"
    container_name       = "tfstate"
    key                  = "platform/aks/prod.tfstate"
    use_azuread_auth     = true
  }
}
```

`use_azuread_auth` means the pipeline's identity needs a data role on the container, not the storage account keys.

## 2. Small states, small blast radius

One giant state for everything means every plan takes minutes, every apply can touch anything, and one bad change can destroy unrelated resources.

I split by **environment** and by **component**: network, AKS cluster, databases, DNS, each in its own state. Changes are smaller, plans faster, permissions tighter (the app team's pipeline can't touch the network state).

**Terragrunt** helps here: it keeps backend config DRY, passes outputs between components with `dependency` blocks, and runs them in order. That's how I manage multiple environments without copy-pasting backends.

## 3. Plan in CI, apply exactly that plan

The plan is the review. What gets applied must be what was reviewed:

<!-- terminal:terraform-replace -->
<figure class="video">
<div class="video-scroll"><video data-autoplay muted loop playsinline controls preload="none" width="1280" height="840" data-poster="/media/terminals/terraform-replace.jpg" aria-label="Terminal recording: Recorded with a tiny real config: an input that forces replacement shows up as -/+ and &#x27;must be replaced&#x27;. On a database, that&#x27;s where you stop."><source src="/media/terminals/terraform-replace.webm" type="video/webm"><source src="/media/terminals/terraform-replace.mp4" type="video/mp4"></video></div>
<details class="transcript"><summary>Transcript</summary><pre><code>$ terraform plan -var zone=2 -no-color | sed -n '/Terraform will perform/,/^Plan:/p'
Terraform will perform the following actions:
&#10;  # terraform_data.database must be replaced
-/+ resource "terraform_data" "database" {
      ~ id               = "24173b94-363e-1704-3c6a-07085fc59824" -&gt; (known after apply)
      ~ input            = {
            name = "psql-orders-prod"
          ~ zone = "1" -&gt; "2"
        }
      ~ output           = {
          - name = "psql-orders-prod"
          - zone = "1"
        } -&gt; (known after apply)
      ~ triggers_replace = [
          ~ "1" -&gt; "2",
        ]
    }
&#10;Plan: 1 to add, 0 to change, 1 to destroy.</code></pre></details>
<figcaption>Recorded with a tiny real config: an input that forces replacement shows up as -/+ and 'must be replaced'. On a database, that's where you stop.</figcaption>
</figure>
<!-- /terminal:terraform-replace -->

```console
$ terraform plan -out=tfplan
$ terraform show -no-color tfplan > plan.txt   # attach to the pull request
$ terraform apply tfplan                       # applies exactly this, nothing new
```

If the infrastructure changed between plan and apply, the saved plan fails instead of doing something different. In pipelines I also run `terraform fmt -check` and `terraform validate`, and a policy or security scanner on the plan.

Reading the plan matters more than any tool: **`-/+` (replace) on a database or a cluster is the line that ruins weekends.** Look for it every time.

## 4. Pin everything

```hcl
terraform {
  required_version = "~> 1.13"
  required_providers {
    azurerm = { source = "hashicorp/azurerm", version = "~> 4.40" }
  }
}
```

And **commit `.terraform.lock.hcl`**. Without it, two engineers (or two pipeline runs) can resolve different provider versions and get different plans. Upgrade providers on purpose, in their own pull request, and read the changelog.

## 5. Refactor with blocks, not CLI surgery

Terraform now has declarative ways to change state, and they go through review like any other code:

```hcl
# Bring an existing resource under management
import {
  to = azurerm_resource_group.shop
  id = "/subscriptions/<sub-id>/resourceGroups/rg-shop"
}

# Rename or move into a module without destroying it
moved {
  from = azurerm_kubernetes_cluster.main
  to   = module.aks.azurerm_kubernetes_cluster.this
}

# Stop managing something without deleting it
removed {
  from = azurerm_storage_account.legacy
  lifecycle { destroy = false }
}
```

I haven't run `terraform state mv` by hand in a long time, and I don't miss it.

## 6. Modules: boring and versioned

- A module should do **one thing well** (an AKS cluster with our defaults, a Postgres flexible server with private networking), not wrap the whole provider in a hundred variables.
- **Version modules** with Git tags and reference the tag, so a module change doesn't silently change every environment.
- `for_each` over `count` for anything with identity. With `count`, removing the second item of a list shifts every index and recreates the rest.

## 7. Protect what can't be recreated

```hcl
resource "azurerm_postgresql_flexible_server" "main" {
  # ...
  lifecycle {
    prevent_destroy = true
    ignore_changes  = [zone]   # Azure may move the standby; don't fight it
  }
}
```

`prevent_destroy` on databases, key vaults and anything with data. `ignore_changes` only for fields something else legitimately manages, with a comment saying what.

## 8. Detect drift

Someone will change something in the portal "just for now". A scheduled pipeline catches it:

```console
$ terraform plan -detailed-exitcode -lock=false
# 0 = no changes, 1 = error, 2 = drift or pending changes
```

Exit code 2 opens a ticket or posts to the team channel. Fix drift by updating code or reverting the manual change, never by ignoring it until the next apply surprises someone.

## 9. Know where to stop

I use Terraform for **cloud infrastructure**: networks, clusters, databases, identities, DNS, the GitOps bootstrap. I don't use it for what runs **inside** Kubernetes: application manifests, Helm releases for apps, CRDs. That's GitOps territory (Argo CD), which reconciles continuously instead of only when someone runs apply. Self-service cloud resources for app teams fit the same model with [Crossplane](/devlog/crossplane-v2), and fleets of clusters with [Cluster API](/devlog/cluster-api). The Terraform/GitOps boundary is one of the best decisions I've made on platform work.

## A note on licensing

Since HashiCorp moved Terraform to the Business Source License in 2023 (and was later acquired by IBM), **OpenTofu** exists as an open-source fork under the Linux Foundation. For most users the code is compatible. Pick one per organisation and pin it; don't mix them across pipelines.

## The short version

- Remote, versioned, locked, access-controlled state. It contains secrets.
- Many small states; Terragrunt to keep them DRY.
- Apply the saved plan; look for `-/+` on anything stateful.
- Pin Terraform and providers, commit the lock file.
- `import`, `moved` and `removed` blocks instead of state surgery; scheduled drift detection.
- Terraform for cloud resources, GitOps for what runs in the cluster.
