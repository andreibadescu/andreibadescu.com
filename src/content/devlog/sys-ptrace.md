---
title: 'SYS_PTRACE: the capability that makes debugging work and security teams nervous'
description: 'What ptrace allows, why containers drop CAP_SYS_PTRACE by default, why Pod Security baseline forbids it, and how I get strace, gdb and Delve working in Kubernetes without opening a hole.'
date: 2026-08-14
tags: ['Security', 'Linux', 'Kubernetes', 'Debugging']
quiz:
  - q: "Why does strace fail with 'Operation not permitted' in a default debug container?"
    options:
      - "The container lacks the SYS_PTRACE capability"
      - "SELinux is off"
      - "The pod is not running"
      - "strace is broken"
    answer: 0
    why: "Attaching with ptrace needs CAP_SYS_PTRACE, which baseline doesn't add."
  - q: "Which kubectl debug profile adds SYS_PTRACE?"
    options:
      - "general"
      - "baseline"
      - "netadmin"
      - "restricted"
    answer: 0
    why: "The general profile adds SYS_PTRACE; baseline and restricted don't."
  - q: "What else limits who can ptrace whom on Linux?"
    options:
      - "DNS"
      - "cgroups"
      - "Yama's ptrace_scope"
      - "iptables"
    answer: 2
    why: "kernel.yama.ptrace_scope restricts tracing even for the same user."
---

You attach a debug container to a pod, run `strace -p 1`, and get:

```text
strace: attach: ptrace(PTRACE_SEIZE, 1): Operation not permitted
```

Same story with `gdb -p`, `dlv attach`, `py-spy dump` or even reading `/proc/1/environ` sometimes. They all hit the same wall: **ptrace**, and the capability that controls it, `CAP_SYS_PTRACE`.

## What ptrace is

`ptrace(2)` is the system call that lets one process observe and control another: read and write its memory and registers, stop it, single-step it, intercept its system calls. It's how debuggers and `strace` work.

<!-- terminal:strace-profiles -->
<figure class="video">
<div class="video-scroll"><video data-autoplay muted loop playsinline controls preload="none" width="1280" height="900" poster="/media/terminals/strace-profiles.jpg" aria-label="Terminal recording: Recorded in my lab: the same strace, first with the baseline debug profile (no SYS_PTRACE: Operation not permitted), then with general (attached)."><source src="/media/terminals/strace-profiles.webm" type="video/webm"><source src="/media/terminals/strace-profiles.mp4" type="video/mp4"></video></div>
<details class="transcript"><summary>Transcript</summary><pre><code>$ kubectl -n shop debug -it $POD --image=alpine:3.20 --target=api --profile=bas
eline -- sh -c 'sleep 1; apk add -q strace; strace -p 1'
y be because the container runtime doesn't support this feature.
ncluding credentials and sensitive information passed through the command promp
t.
strace: attach: ptrace(PTRACE_SEIZE, 1): Operation not permitted
if it is still running
$ kubectl -n shop debug -it $POD --image=alpine:3.20 --target=api --profile=gen
eral -- sh -c 'sleep 1; apk add -q strace; timeout 3 strace -p 1'
y be because the container runtime doesn't support this feature.
ncluding credentials and sensitive information passed through the command promp
t.
strace: Process 1 attached
rt_sigsuspend([], 8strace: Process 1 detached
 &lt;detached ...&gt;
if it is still running</code></pre></details>
<figcaption>Recorded in my lab: the same strace, first with the baseline debug profile (no SYS_PTRACE: Operation not permitted), then with general (attached).</figcaption>
</figure>
<!-- /terminal:strace-profiles -->

Which also makes it one of the most powerful things a process can do. With ptrace on a target you can:

- read secrets straight out of its memory (tokens, keys, decrypted data),
- change its behaviour by writing to its memory or registers,
- inject code into it.

## Who is allowed to ptrace whom

The kernel checks several things before allowing an attach:

1. **Same user, and the target is dumpable.** By default you can ptrace your own processes.
2. **`CAP_SYS_PTRACE`** bypasses the user check: you can trace processes owned by anyone in your PID namespace. That includes root tracing a non-root process, which isn't allowed without this capability.
3. **Yama `ptrace_scope`** (on most distros) adds restrictions on top:

```bash
cat /proc/sys/kernel/yama/ptrace_scope
# 0 = classic rules
# 1 = only descendants (a debugger can trace what it starts, not attach to others)
# 2 = only with CAP_SYS_PTRACE
# 3 = no ptrace at all
```

Reading `/proc/<pid>/mem`, `/proc/<pid>/environ` and some other `/proc` files uses the same access checks, which is why "I'm root in my debug container and still can't read the app's environment" happens.

## Why containers don't get it

Container runtimes give containers a small default capability set, and `SYS_PTRACE` isn't in it. On top of that, Kubernetes **Pod Security Standards** forbid it at the **baseline** level: baseline only allows adding a short list of capabilities (`CHOWN`, `KILL`, `NET_BIND_SERVICE`, `SETUID` and a few others), and `SYS_PTRACE` isn't one of them. Restricted goes further and requires dropping everything. I explained the levels in [PSS, PSA and the old PSP](/devlog/pss-psa-and-psp).

That's the right default. If you share a process namespace between containers (`shareProcessNamespace: true`), a container with `SYS_PTRACE` can read the memory of every other container in the pod, sidecars with credentials included. With `hostPID: true`, it can read every process on the node.

## Getting debugging to work anyway

### Use an ephemeral container with the right profile

`kubectl debug` has profiles. **`general`** (the default) adds `SYS_PTRACE` to the debug container; **`baseline`** and **`restricted`** don't.

```bash
kubectl debug -it pod/orders-7f9c --image=nicolaka/netshoot --target=orders --profile=general
strace -f -p 1 -e trace=network
```

The app container keeps its locked-down security context. Only the temporary debug container has the capability, and it goes away when the pod is replaced.

### Know what Pod Security admission will say

Pod Security admission also checks ephemeral containers. In a namespace labelled `pod-security.kubernetes.io/enforce: baseline` or `restricted`, adding a debug container with `SYS_PTRACE` is rejected:

```text
Error from server (Forbidden): pods "orders-7f9c" is forbidden: violates PodSecurity "baseline:latest":
non-default capabilities (container "debugger-x2k9" must not include "SYS_PTRACE" in securityContext.capabilities.add)
```

Your options, from best to worst:

- **Don't need ptrace.** Many things work without it. Logs, `ss`, `/proc/<pid>/status`, network captures and runtime-specific tools (like .NET's diagnostic socket) often answer the question.
- **Match the app's user.** If the debug container runs as the same UID as the app, the "same user" rule applies and you can attach without the capability (as long as Yama allows it). Use `kubectl debug --custom` with a small JSON or YAML file that sets `securityContext.runAsUser`.
- **Debug a copy elsewhere.** `kubectl debug --copy-to` into a namespace with a more permissive policy, reproduce there.
- **A break-glass exemption** in the Pod Security admission configuration for a specific user or group, used rarely and audited. Don't relax the namespace label for everyone.

### Never add it to the app container "just in case"

I've seen Deployments with `SYS_PTRACE` added permanently because someone needed `py-spy` once. That capability then sits in production for years. If profiling is a regular need, use a continuous profiler designed for it (many use eBPF and run as a separate, controlled agent) rather than giving every app container the power to read every other process.

## Quick reference

| I want to... | Needs ptrace? |
| --- | --- |
| `strace -p`, `gdb -p`, `dlv attach`, `py-spy dump` | Yes |
| Read another user's `/proc/<pid>/environ` or `/proc/<pid>/mem` | Yes (or same UID) |
| `ps`, `/proc/<pid>/status`, `ls /proc/<pid>/root` | Usually not |
| `tcpdump` in the pod's network namespace | No (needs `NET_RAW`/`NET_ADMIN` instead) |
| .NET `dotnet-counters` / `dotnet-dump` via the diagnostic socket | No, it uses the socket |

## The short version

- ptrace means reading and controlling another process. `CAP_SYS_PTRACE` lets you do it across users.
- It's off by default in containers and forbidden by Pod Security baseline, on purpose.
- Use `kubectl debug --profile=general` in an ephemeral container, or match the app's UID.
- Never add it permanently to an application container.
