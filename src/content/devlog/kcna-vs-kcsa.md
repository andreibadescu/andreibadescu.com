---
title: 'KCNA vs KCSA: the two Kubernetes associate exams, compared'
description: 'Both are 90-minute multiple-choice exams, and they test very different things. What each one covers, who should take it, and why I found them harder than expected after the hands-on exams.'
date: 2026-09-18
tags: ['Certifications', 'Kubernetes', 'Security']
quiz:
  - q: "What format are KCNA and KCSA?"
    options:
      - "Interviews"
      - "Hands-on labs"
      - "Essays"
      - "Multiple-choice exams"
    answer: 3
    why: "Both associate exams are multiple choice."
  - q: "Which focuses on security?"
    options:
      - "CKAD"
      - "KCNA"
      - "KCSA"
      - "CKA"
    answer: 2
    why: "KCSA covers cluster, workload and supply-chain security concepts."
  - q: "Why can they be harder than expected?"
    options:
      - "They're timed at 10 minutes"
      - "They need a cluster"
      - "Broad scope: many projects and concepts, worded precisely"
      - "They need coding"
    answer: 2
    why: "Breadth and precise wording catch people who only know their daily tools."
---

The **KCNA** and **KCSA** are the two associate-level Kubernetes certifications. They're the "easy" ones in the Kubestronaut set, and I took both on the same day in August as part of a five-exam marathon. I expected them to be a formality after the CKA and CKS. They weren't, quite.

## Same format

- **Multiple choice**, about 60 questions in 90 minutes.
- **Online and proctored**, same check-in process as the hands-on exams.
- **No terminal, no docs.** It's what you know, not what you can look up.
- The commonly quoted pass mark is 75%, higher than the 66% of CKA and CKAD.
- One retake included, valid for two years.

## KCNA: Kubernetes and Cloud Native Associate

KCNA is broad and shallow. It checks that you understand the cloud native landscape and how Kubernetes fits into it:

- **Kubernetes fundamentals**: the API, control plane components, pods, Deployments, Services, scheduling, namespaces.
- **Container orchestration**: runtimes, networking, storage, security basics, service meshes at a concept level.
- **Cloud native application delivery**: GitOps, CI/CD, Helm, Argo, Flux.
- **Cloud native architecture**: autoscaling, serverless, observability (metrics, logs, traces, Prometheus, OpenTelemetry), CNCF project maturity levels, open standards (OCI, CRI, CNI, CSI), roles and personas.

**Who it's for**: people new to Kubernetes, developers who want a structured overview, managers, pre-sales and support engineers. It's a good first exam if you've never taken a CNCF one, because the proctoring experience is the same and the stakes are lower.

## KCSA: Kubernetes and Cloud Native Security Associate

KCSA is narrower and deeper, all about security:

- **Cloud native security overview**: the 4Cs (cloud, cluster, container, code), shared responsibility, isolation.
- **Cluster component security**: API server, etcd, kubelet, container runtime, networking, storage.
- **Kubernetes security fundamentals**: [Pod Security Standards and admission](/devlog/pss-psa-and-psp), RBAC, Secrets, ServiceAccounts, NetworkPolicies, audit logging.
- **Threat modelling**: trust boundaries, persistence, privilege escalation, denial of service, data access.
- **Platform security**: supply chain (image signing, SBOMs, scanning), admission control, service mesh and PKI, connectivity.
- **Compliance**: frameworks like CIS benchmarks and NIST, and the tooling that checks them.

**Who it's for**: anyone heading towards CKS, platform engineers who own cluster security, and security people who need to speak Kubernetes. If you're doing CKS, KCSA is good conceptual groundwork, but CKS doesn't require it.

## Side by side

| | KCNA | KCSA |
| --- | --- | --- |
| Focus | Kubernetes and the cloud native ecosystem | Kubernetes and cloud native security |
| Breadth | Very broad | Narrower, deeper |
| Best before | CKAD or CKA | CKS |
| Hardest part for me | Ecosystem trivia (project maturity, which project does what) | Threat-model wording and compliance frameworks |
| Format | 60 multiple-choice questions, 90 minutes | 60 multiple-choice questions, 90 minutes |

## Why they were harder than I expected

On a hands-on exam, if you don't remember something, you can try it, read the error and fix it. On a multiple-choice exam you either know it or you don't, and the wrong answers are written to look right. A few things that tripped people I know (and almost tripped me):

- **Wording.** "Which component **stores** cluster state" vs "which component **validates** requests". Read every word.
- **Ecosystem questions.** KCNA expects you to know roughly what Prometheus, Fluentd, Jaeger, Linkerd, Argo, Flux, Harbor or Falco do, and which are graduated CNCF projects.
- **Frameworks.** KCSA asks about compliance and threat-modelling concepts you might never touch day to day.

## How I'd prepare

- **KCNA**: read the Kubernetes concepts docs end to end, skim the CNCF landscape for each category, and know the open standards (OCI, CRI, CNI, CSI) and where Gateway API fits. A week or two if you already use Kubernetes.
- **KCSA**: the Kubernetes security docs (RBAC, Pod Security, NetworkPolicy, Secrets, audit), the CIS Kubernetes Benchmark at a high level, supply chain concepts (signing, SBOM, provenance) and the 4Cs model. If you've done CKS, review the concepts behind what you did with your hands.
- For both: practice questions to get used to the style, then read the explanations, especially for the ones you got right by guessing.

## Are they worth it?

For the Kubestronaut title, they're mandatory: it requires all five Kubernetes certifications (KCNA, KCSA, CKAD, CKA, CKS). On their own, they matter most early in a career, as proof of structured knowledge. If you already have CKA or CKS, an employer won't hire you for KCNA. But I still learned things in preparation, especially on the KCSA side, that I've used since.

## The short version

- Both: about 60 multiple-choice questions in 90 minutes, no docs, no terminal.
- KCNA is a broad tour of Kubernetes and the CNCF ecosystem. KCSA is Kubernetes security concepts.
- KCNA fits beginners and developers; KCSA fits people heading to CKS or owning cluster security.
- Don't underestimate them: careful reading beats speed.
