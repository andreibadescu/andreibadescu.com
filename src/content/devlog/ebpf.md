---
title: 'eBPF for infrastructure engineers: what it is and why it is everywhere now'
description: 'Small verified programs running inside the Linux kernel. How eBPF works, the hooks that matter, bpftrace one-liners I use, and where you already run it on Kubernetes.'
date: 2026-08-04
tags: ['eBPF', 'Linux', 'Kubernetes', 'Networking']
quiz:
  - q: "Why is eBPF considered safe to run in the kernel?"
    options:
      - "It's interpreted slowly"
      - "The verifier proves programs terminate and only access allowed memory"
      - "It's sandboxed by containers"
      - "It runs in user space"
    answer: 1
    why: "The verifier rejects unsafe programs before they're loaded, then the JIT compiles them."
  - q: "How do eBPF programs share data with user space?"
    options:
      - "Signals"
      - "Files in /tmp"
      - "Shared libraries"
      - "Maps and ring buffers"
    answer: 3
    why: "Maps (hash, array, ring buffer) are the bridge between kernel and user space."
  - q: "Which of these is a common eBPF hook for fast packet processing?"
    options:
      - "cron"
      - "inotify"
      - "XDP"
      - "systemd"
    answer: 2
    why: "XDP runs at the driver level, before the kernel network stack."
---

A few years ago eBPF was something kernel people talked about. Now it's in the CNI of most clusters I touch, in the security agent, in the observability stack, and in half the talks at KubeCon. If you run Kubernetes, you're already running eBPF programs. Here's what they are.

## The idea

eBPF lets you load small programs into the Linux kernel and attach them to events: a system call, a network packet arriving, a function being called, a scheduler decision. When the event happens, your program runs, in kernel context, at near-native speed.

Before eBPF, changing kernel behaviour meant a kernel module (powerful, and a crash takes the whole machine down) or a patch upstream (years). eBPF sits in between: programmable, but safe.

## Why it's safe enough to run in production

1. **The verifier.** Before a program loads, the kernel analyses every possible path: bounded loops, no out-of-bounds memory access, no invalid pointers, guaranteed termination. If it can't prove the program is safe, it refuses to load it.
2. **The JIT** compiles the bytecode to native instructions, so it's fast.
3. **Helpers and kfuncs**: programs can't call arbitrary kernel functions, only an approved set.
4. **Maps**: key/value structures (hashes, arrays, ring buffers) shared between eBPF programs and user space. That's how data gets out: counters, events, histograms.

Loading programs needs privileges: `CAP_BPF` plus `CAP_PERFMON` for tracing or `CAP_NET_ADMIN` for networking (or plain root on older kernels). Unprivileged eBPF is disabled by default on most distributions, and that's correct: an eBPF program can read a lot of kernel memory.

## Where programs attach

The hook decides what a program can see and do:

<figure class="flow" data-reveal aria-label="A tool loads an eBPF program, the verifier checks it, the JIT compiles it, and it attaches to kernel hooks, sending data back through maps">
<div class="flow-row"><div class="flow-node">bpftrace · Cilium<small>user space</small></div><div class="flow-edge" aria-hidden="true"><i></i><em>load</em></div><div class="flow-node is-accent">Verifier<small>proves it is safe</small></div><div class="flow-edge" aria-hidden="true"><i></i></div><div class="flow-node">JIT<small>native code</small></div><div class="flow-edge" aria-hidden="true"><i></i><em>attach</em></div><div class="flow-col"><div class="flow-node">kprobes · tracepoints</div><div class="flow-node">XDP · tc</div><div class="flow-node">LSM · cgroup</div></div></div>
<figcaption>Results flow back to user space through maps and ring buffers.</figcaption>
</figure>

- **kprobes / kretprobes**: any kernel function entry or return. Very flexible, but tied to kernel internals that change between versions.
- **tracepoints**: stable, documented instrumentation points (syscalls, scheduler, block I/O, networking). Prefer them when they exist.
- **uprobes**: functions in user-space binaries. Trace a TLS library or a Go function without changing the app.
- **XDP**: runs on a packet as soon as the NIC driver receives it, before the kernel network stack. Used for DDoS mitigation and very fast load balancing.
- **tc (traffic control)**: packets on ingress and egress of an interface, with full context. This is where most CNI datapaths live.
- **cgroup and socket hooks**: per-container decisions, for example rewriting `connect()` to a Service IP into a backend pod IP, so there's no per-packet NAT at all.
- **LSM**: security hooks, used to enforce policy at runtime.

**BTF and CO-RE** ("compile once, run everywhere") let one compiled program adapt to different kernel versions by reading type information from `/sys/kernel/btf/vmlinux`. That's why modern eBPF tools work across distros without compiling on each node.

## Things I use it for, directly

**bpftrace** is the fastest way to ask the kernel a question. A few one-liners from my notes:

<!-- terminal:bpftrace-exec -->
<figure class="video">
<div class="video-scroll"><video data-autoplay muted loop playsinline controls preload="none" width="1280" height="720" data-poster="/media/terminals/bpftrace-exec.jpg" aria-label="Terminal recording: Recorded on my lab VM: every new process on the node, live, from one tracepoint. The curl, nc and sleep processes are the demo frontend&#x27;s loop."><source src="/media/terminals/bpftrace-exec.webm" type="video/webm"><source src="/media/terminals/bpftrace-exec.mp4" type="video/mp4"></video></div>
<details class="transcript"><summary>Transcript</summary><pre><code>$ colima ssh -- sudo bpftrace -e 'tracepoint:sched:sched_process_exec { printf("%-8d %s\n", pid, comm); }'
Attaching 1 probe...
109546   curl
109549   nc
109550   sleep
109551   curl
109554   nc
109555   sleep
109556   curl
109559   nc
109560   sleep
109561   curl
109564   nc
109565   sleep
109566   curl
109569   nc
109570   sleep
109571   curl
109574   nc
109575   sleep
109576   curl
109579   nc
109580   sleep
109581   curl
109584   nc
109585   sleep
109586   curl
109589   nc</code></pre></details>
<figcaption>Recorded on my lab VM: every new process on the node, live, from one tracepoint. The curl, nc and sleep processes are the demo frontend's loop.</figcaption>
</figure>
<!-- /terminal:bpftrace-exec -->

```console
# Which processes are opening which files?
$ bpftrace -e 'tracepoint:syscalls:sys_enter_openat { printf("%s %s\n", comm, str(args->filename)); }'

# Every new process, with its parent (great for "what is this container actually running?")
$ bpftrace -e 'tracepoint:sched:sched_process_exec { printf("%d %s\n", pid, comm); }'

# TCP retransmissions per process
$ bpftrace -e 'kprobe:tcp_retransmit_skb { @[comm] = count(); }'

# Distribution of read() sizes for one process
$ bpftrace -e 'tracepoint:syscalls:sys_exit_read /comm == "postgres"/ { @bytes = hist(args->ret); }'
```

The **bcc tools** are ready-made versions of the common questions: `execsnoop`, `opensnoop`, `tcpconnect`, `tcplife`, `tcpretrans`, `biolatency`, `runqlat`. `tcplife` alone has answered many "which service keeps opening short connections to the database?" questions for me.

On Kubernetes nodes, I run these from a privileged `kubectl debug node/...` pod, or use **Inspektor Gadget**, which wraps the same tools with Kubernetes awareness (filter by namespace, pod, container).

```console
$ bpftool prog list   # what eBPF programs are loaded right now?
$ bpftool map list    # and their maps
```

Run `bpftool prog list` on a node with Cilium and you'll see dozens of programs. That's your networking.

## Where you're already running it

- **Cilium**: CNI, NetworkPolicy, kube-proxy replacement, load balancing, Gateway API, transparent encryption. I wrote about how far that goes in [Cilium killed service meshes and ingress controllers](/devlog/cilium-killed-service-meshes-and-ingress-controllers).
- **Hubble**: flow visibility on top of Cilium. Every connection, every drop, with the policy that caused it.
- **Tetragon** and **Falco**: runtime security, watching process execution, file access and network calls, and blocking with LSM hooks.
- **Profilers and APM agents**: continuous CPU profiling without instrumenting the code, feeding the same pipelines I describe in [OpenTelemetry from zero to production](/devlog/opentelemetry-from-zero-to-production).

## Limits worth knowing

- **Kernel version matters.** Features arrive release by release. Managed node images track LTS kernels, so check what your nodes run (`uname -r`) before choosing a tool that needs a recent feature.
- **kprobes break.** Kernel function names and signatures change. Tools built on tracepoints and CO-RE are much more robust.
- **Observability has overhead too.** Attaching to a very hot path (every packet, every syscall) costs CPU. Measure it.
- **Security.** Anyone who can load eBPF programs can observe the whole node. Treat `CAP_BPF` and `CAP_SYS_ADMIN` like root.

## The short version

- eBPF runs verified, JIT-compiled programs in the kernel, attached to events.
- Tracepoints and CO-RE for portable tools; XDP and tc for networking.
- `bpftrace`, bcc tools and Inspektor Gadget answer node-level questions in minutes.
- Your CNI, security agent and profiler probably already depend on it.
