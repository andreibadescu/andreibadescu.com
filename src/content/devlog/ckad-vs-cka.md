---
title: 'CKAD vs CKA: which one first, and how I prepared for both'
description: 'I passed the CKAD in May and the CKA in August, then the CKS six days later. What each exam covers, how they feel on the day, and the habits that saved me minutes.'
date: 2026-09-13
tags: ['Certifications', 'Kubernetes']
quiz:
  - q: "Which exam focuses on running the cluster itself?"
    options:
      - "CKA"
      - "CKAD"
      - "CKS"
      - "KCNA"
    answer: 0
    why: "CKA covers installation, upgrades, etcd backup and troubleshooting nodes."
  - q: "What saves the most time in both exams?"
    options:
      - "Writing YAML from memory"
      - "Using a GUI"
      - "Generating manifests with kubectl create --dry-run=client -o yaml"
      - "Reading docs for every task"
    answer: 2
    why: "Imperative generation gives a correct skeleton in seconds."
  - q: "What format are both exams?"
    options:
      - "Multiple choice"
      - "Oral"
      - "Hands-on tasks in real clusters"
      - "Essay"
    answer: 2
    why: "Both are performance-based, solved in a terminal."
---

I passed the **CKAD** in May 2026 and the **CKA** in August, followed six days later by the **CKS** with 93/100. The most common question I get on LinkedIn is "which one should I do first?". Here's my honest answer, plus what I'd tell myself before the first exam.

## Same format, different job

Both are performance-based exams from the Linux Foundation and CNCF:

- **2 hours**, about 15 to 20 tasks, in a remote desktop running in your browser.
- **Real clusters.** You get a terminal and solve tasks with `kubectl`, editing YAML in vim or nano.
- **The Kubernetes docs are allowed**, nothing else.
- **Pass mark 66%.** Two attempts included, and each purchase comes with two killer.sh simulator sessions.
- Certifications are valid for two years.

The difference is who the exam imagines you are.

**CKAD** is "you deploy and run applications on Kubernetes":

- Pods, Deployments, rolling updates and rollbacks, Jobs and CronJobs,
- ConfigMaps, Secrets, resource requests and limits, ServiceAccounts, SecurityContexts,
- probes, logs, debugging a failing pod,
- Services and NetworkPolicies,
- multi-container pods, Helm and Kustomize basics, and deployment strategies like blue-green and canary.

**CKA** is "you run the cluster":

- installing and upgrading clusters with kubeadm, managing nodes,
- RBAC, Services and networking, DNS, the CNI,
- storage: StorageClasses, PVs, PVCs,
- scheduling: taints, tolerations, affinity, resource management,
- and a large chunk of **troubleshooting**: a broken kubelet, a broken control plane component, a node that's NotReady, a Service with no endpoints.

There's a lot of overlap: maybe half the skills are the same. CKAD tasks are shorter and more numerous; CKA tasks are fewer but can involve SSHing to a node and reading `journalctl`.

## Which one first?

- **You're a developer, or new to Kubernetes**: CKAD first. It builds kubectl speed on objects you use daily, and that speed is half the CKA.
- **You're in ops, platform or SRE**: CKA first. It's the one employers ask for in those roles, and it's a prerequisite for the CKS.
- **You want all of them** (I was working towards Kubestronaut): CKAD, then CKA, then CKS while the CKA knowledge is fresh. That order worked very well for me. The CKS felt like a continuation of the CKA, not a new subject.

## What actually made the difference

**Speed with imperative commands.** Don't write YAML from scratch. Generate it:

<!-- terminal:kubectl-dry-run -->
<figure class="video">
<div class="video-scroll"><video data-autoplay muted loop playsinline controls preload="none" width="1280" height="780" data-poster="/media/terminals/kubectl-dry-run.jpg" aria-label="Terminal recording: Recorded in my lab: generating a Deployment skeleton instead of typing YAML from memory."><source src="/media/terminals/kubectl-dry-run.webm" type="video/webm"><source src="/media/terminals/kubectl-dry-run.mp4" type="video/mp4"></video></div>
<details class="transcript"><summary>Transcript</summary><pre><code>$ kubectl create deploy web --image=nginx:1.27 --replicas=3 --dry-run=client -o yaml | head -16
apiVersion: apps/v1
kind: Deployment
metadata:
  labels:
    app: web
  name: web
spec:
  replicas: 3
  selector:
    matchLabels:
      app: web
  strategy: {}
  template:
    metadata:
      labels:
        app: web</code></pre></details>
<figcaption>Recorded in my lab: generating a Deployment skeleton instead of typing YAML from memory.</figcaption>
</figure>
<!-- /terminal:kubectl-dry-run -->

```console
$ export do="--dry-run=client -o yaml"
$ kubectl create deploy web --image=nginx:1.27 --replicas=3 $do > web.yaml
$ kubectl run tmp --image=busybox:1.36 --restart=Never --rm -it -- wget -qO- http://web
$ kubectl expose deploy web --port=80 --target-port=8080
$ kubectl create cm app-config --from-literal=MODE=prod $do
$ kubectl create role pod-reader --verb=get,list,watch --resource=pods $do
$ kubectl set image deploy/web nginx=nginx:1.28
$ kubectl rollout undo deploy/web
```

**`kubectl explain`** instead of searching the docs for a field name:

```console
$ kubectl explain pod.spec.containers.livenessProbe --recursive | less
```

**A small vim setup**, typed at the start (it takes 20 seconds):

```text
set expandtab tabstop=2 shiftwidth=2
```

**Always switch context.** Every task tells you which cluster or context to use. Running a correct command against the wrong cluster scores zero. I copied the context command from each task before reading anything else.

**Triage.** Read the weight of each task. If something isn't working after a few minutes, flag it and move on. Coming back with fresh eyes at the end rescued two tasks for me.

**Verify.** After each task, check it: `kubectl get`, `describe`, a quick `curl` from a temporary pod. A typo in a label selector fails silently.

## How I prepared

- Daily practice in a real cluster at home, not just videos. My homelab runs Kubernetes anyway, so I'd break things and fix them.
- The two killer.sh sessions, about a week before each exam. They're harder than the real thing on purpose. Scoring poorly there is normal, and the explanations afterwards are the valuable part.
- For the CKA: kubeadm upgrades and control plane troubleshooting until they were boring. Static pods and kubelet config are the core of it, and I wrote about [mirror pods](/devlog/mirror-pods) and [the paths that matter on a node](/devlog/kubernetes-paths-etc-vs-var-lib) because of that preparation.

## On the day

Clear the desk completely, close every other app, and start the check-in early: ID verification and room scanning took longer than I expected. The remote desktop has a little lag, so learn the copy/paste shortcuts in the practice environment beforehand.

## The short version

- Same format: two hours, live clusters, docs allowed, 66% to pass.
- CKAD is apps on Kubernetes; CKA is running the cluster, with lots of troubleshooting.
- Developers start with CKAD; ops people with CKA; Kubestronaut hopefuls do CKAD, CKA, then CKS.
- Imperative commands, `kubectl explain`, context switching and triage win the exam.
