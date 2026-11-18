---
title: 'Linux 7.0: what actually matters if you run servers and containers'
description: 'The version number is just a number. What is interesting for infrastructure people: permanent Rust, lazy preemption, io_uring filters, faster container setup, XFS self-healing, swap and AccECN.'
date: 2026-08-09
tags: ['Linux', 'Kernel']
---

Linux 7.0 came out on 12 April 2026, and the first question I got was "what's the big change?". The honest answer: the version number. Linus bumps the major number when the minor one gets uncomfortably large, not because of a breaking change. 7.0 follows 6.19 the same way 6.0 followed 5.19.

That said, there's plenty in it for people who run servers and containers. These are the parts I paid attention to.

## Rust is no longer an experiment

Rust support in the kernel has officially lost its "experimental" label. There's no Rust you need to care about on your nodes today, but it's a big signal: new drivers, especially GPU and storage ones, will increasingly be written in Rust. Over time that should mean fewer memory-safety bugs in exactly the code that runs with the most privilege.

## Lazy preemption by default

The scheduler now uses **lazy preemption** as the default model. Instead of choosing at build time between "no preemption" (throughput, used by many server kernels) and "full preemption" (latency, used by desktops), lazy preemption lets normal tasks run until a natural point while still preempting promptly for real-time work.

For servers, it's one less build-time trade-off distro maintainers have to make. If you run latency-sensitive workloads, watch tail latency when your nodes eventually get a 7.x kernel, and don't be surprised if it changes, in either direction.

Related: a new **time-slice extension** mechanism in `rseq`. A user-space thread holding a lock can ask the scheduler for a little more time before being preempted, so it doesn't get descheduled in the middle of a critical section while other threads spin. Databases and language runtimes are the obvious users.

## io_uring gets filtering

io_uring is the fast asynchronous I/O interface, and also one of the kernel's biggest sources of security bugs in recent years. Many platforms have simply turned it off for untrusted workloads.

7.0 adds **filtering for io_uring operations** using classic BPF, similar in spirit to seccomp for system calls. That opens the door to allowing io_uring in containers, but only the operations you approve. I expect container runtimes and seccomp profiles to take advantage of this over the next releases.

## Faster, simpler container setup

New `open_tree(2)` flags make it faster and simpler to build the mount setup a container needs. There's also **nullfs**, an immutable, empty root filesystem, useful as a clean starting point. None of this changes how you use Kubernetes; it changes how runtimes like runc and crun can do their job, and should shave time off container start. If you want to know what that setup actually involves, I explained it in [how containers are created](/devlog/how-containers-are-created).

## Storage: errors you can see, filesystems that repair themselves

- A new **generic file I/O error reporting** API lets filesystems report metadata corruption and I/O errors to user space through fsnotify, in a standard way. Monitoring tools can subscribe instead of scraping `dmesg`.
- **XFS self-healing**: XFS can now stream health events to user space, and a systemd-managed daemon (`xfs_healer`) triggers online repair while the filesystem stays mounted.
- Btrfs and ext4 got performance work, and swap got faster under memory pressure.

For stateful workloads on Kubernetes nodes, this is the kind of change you never notice until the day it saves you a node rebuild.

## Networking: AccECN by default

**Accurate ECN** is enabled by default. Classic ECN lets routers mark packets instead of dropping them when queues fill up, but only tells the sender "there was congestion" once per round trip. AccECN reports how much congestion there was. That's a building block for low-latency congestion control in data centres. You won't change anything for it, but it's a nice example of the network stack still evolving.

## Security housekeeping

- **SHA-1 module signing is gone**, and post-quantum **ML-DSA** signatures for modules are supported. If you build custom kernels or sign out-of-tree modules (some GPU and storage drivers), check your signing setup before you upgrade.
- Clang static analysis can now check locking contexts at compile time, catching a class of bugs before they ship.

## When will my nodes run it?

Not soon, probably, and that's fine. Managed Kubernetes node images follow LTS kernels:

<figure class="term" data-reveal aria-label="Terminal: kernel versions per node">
<div class="term-bar" aria-hidden="true"><span></span><span></span><span></span><b>kernel versions per node</b></div>
<pre><code><span class="tl c"><i>$</i> kubectl get nodes -o custom-columns=NAME:.metadata.name,OS:.status.nodeInfo.osImage,KERNEL:.status.nodeInfo.kernelVersion</span>
<span class="tl o">NAME                         OS                    KERNEL</span>
<span class="tl o">aks-system-12345-vmss000000  Azure Linux 3.0       <span class="hl">6.6.161.1-1.azl3</span></span>
<span class="tl o">ip-10-0-12-41.ec2.internal   Amazon Linux 2023     <span class="hl">6.18.16-18.222.amzn2023.x86_64</span></span>
<span class="tl o">workstation                  Arch Linux            <span class="ok">7.0.3-arch1-1</span></span><span class="term-cursor" aria-hidden="true"></span></code></pre>
<figcaption>Managed node images follow LTS kernels; a rolling distro on a workstation gets 7.0 first.</figcaption>
</figure>

- **Azure Linux 3.0** runs a 6.6 LTS kernel, with a 6.12 hardware-enablement option.
- **Amazon Linux 2023** moved its default kernel from 6.1 to 6.18 in August 2026, with 6.1 and 6.12 still available.
- Ubuntu node images move with Ubuntu's own kernel schedule.

I compared the two cloud distributions in [Azure Linux and Amazon Linux](/devlog/azure-linux-vs-amazon-linux). For eBPF-heavy tools ([eBPF for infrastructure engineers](/devlog/ebpf)), the kernel version on your nodes matters more than most people think, so `uname -r` is worth checking before you adopt something new.

## The short version

- 7.0 is a normal release with a round number.
- Interesting for infra: permanent Rust, lazy preemption, io_uring filtering, faster container mount setup, XFS self-healing, standard I/O error reporting, AccECN.
- If you sign modules, SHA-1 is gone.
- Your managed nodes will get it through LTS kernels, on the distribution's schedule.
