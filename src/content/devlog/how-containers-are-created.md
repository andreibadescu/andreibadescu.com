---
title: 'How containers are created: namespaces, cgroups and chroot, by hand'
description: 'A container is a normal Linux process with a restricted view. Namespaces, cgroups, chroot and pivot_root, a container built with unshare, and what kubelet, containerd and runc add.'
date: 2026-10-18
tags: ['Linux', 'Kubernetes', 'Security']
quiz:
  - q: "Which kernel feature limits a container's memory?"
    options:
      - "cgroups"
      - "seccomp"
      - "chroot"
      - "Namespaces"
    answer: 0
    why: "cgroups enforce limits; namespaces only change what a process sees."
  - q: "Which namespaces do containers in one pod share?"
    options:
      - "All of them"
      - "Network, IPC and UTS, held by the pause container"
      - "Mount and PID"
      - "None"
    answer: 1
    why: "That's why containers in a pod talk over localhost."
  - q: "Why pivot_root instead of chroot?"
    options:
      - "It's older"
      - "It's faster to type"
      - "chroot needs root"
      - "It actually swaps the root and lets the old one be unmounted"
    answer: 3
    why: "chroot is escapable; pivot_root changes the mount namespace's root."
---

"A container is a lightweight VM" is the explanation most people hear first, and it causes a lot of wrong intuitions later. A container is **a normal Linux process** that the kernel shows a restricted view of the system. No hypervisor, no second kernel.

Once you've built one by hand, a lot of Kubernetes behaviour suddenly makes sense. Let's do that.

## Three kernel features

**Namespaces** control what a process can **see**. Each namespace type isolates one thing:

<!-- explainer:how-containers -->
<figure class="explainer" data-explainer aria-label="Explainer: an ordinary process becomes a container by adding PID, network and mount namespaces, a new root filesystem, cgroup limits, and dropped capabilities">
<div class="ex-stage">
<svg viewBox="0 0 800 360" role="img" aria-label="A process surrounded by successive isolation layers, with a panel describing what the process can see at each step">
<rect x="40" y="30" width="420" height="300" rx="16" fill="#ffffff" stroke="#e2e6ed"/>
<text x="56" y="54" font-size="11" fill="#626c7d" font-family="IBM Plex Mono, monospace">host kernel</text>
<rect x="64" y="66" width="372" height="248" rx="14" fill="#f6f8fa" stroke="#7c3aed" stroke-width="1.5" data-from="6"/><text x="80" y="86" font-size="10.5" fill="#7c3aed" font-family="IBM Plex Mono, monospace" data-from="6">capabilities dropped · seccomp</text>
<rect x="84" y="96" width="332" height="206" rx="12" fill="#fff8e6" stroke="#9a6700" stroke-width="1.5" data-from="5"/><text x="100" y="116" font-size="10.5" fill="#9a6700" font-family="IBM Plex Mono, monospace" data-from="5">cgroup · memory.max 256Mi · cpu.max 0.5</text>
<rect x="104" y="126" width="292" height="164" rx="10" fill="#eef4ff" stroke="#2854d8" stroke-width="1.5" data-from="4"/><text x="120" y="146" font-size="10.5" fill="#2854d8" font-family="IBM Plex Mono, monospace" data-from="4">mnt ns + pivot_root · image layers</text>
<rect x="124" y="156" width="252" height="122" rx="10" fill="#effaf2" stroke="#1a7f37" stroke-width="1.5" data-from="3"/><text x="140" y="176" font-size="10.5" fill="#1a7f37" font-family="IBM Plex Mono, monospace" data-from="3">net ns · lo + eth0 (veth)</text>
<rect x="144" y="186" width="212" height="80" rx="10" fill="#ffffff" stroke="#cf222e" stroke-width="1.5" data-from="2"/><text x="160" y="206" font-size="10.5" fill="#cf222e" font-family="IBM Plex Mono, monospace" data-from="2">pid ns</text>
<rect x="190" y="216" width="120" height="38" rx="8" fill="#171d2b"/><text x="250" y="240" text-anchor="middle" font-size="12" font-weight="700" fill="#ffffff" font-family="IBM Plex Mono, monospace">/app/server</text>
<g font-size="12" fill="#36404f">
<text x="490" y="60" font-size="13" font-weight="700" fill="#171d2b">What the process sees</text>
<g data-to="1"><text x="490" y="92">• every process on the host</text><text x="490" y="116">• the host's network interfaces</text><text x="490" y="140">• the host's whole filesystem</text><text x="490" y="164">• all of root's powers, no limits</text></g>
<g data-from="2" data-to="2"><text x="490" y="92">• it is PID 1</text><text x="490" y="116">• ps shows only itself</text><text x="490" y="140">• still the host network and files</text></g>
<g data-from="3" data-to="3"><text x="490" y="92">• only lo, until the CNI</text><text x="490" y="116">  plugs in eth0: 10.244.1.17</text><text x="490" y="140">• its own routes and iptables</text></g>
<g data-from="4" data-to="4"><text x="490" y="92">• / is the image's filesystem</text><text x="490" y="116">• overlayfs: read-only layers</text><text x="490" y="140">  + one writable layer</text><text x="490" y="164">• the old root is unmounted</text></g>
<g data-from="5" data-to="5"><text x="490" y="92">• memory capped at 256Mi:</text><text x="490" y="116">  above it, the OOM killer</text><text x="490" y="140">• half a CPU, then throttled</text></g>
<g data-from="6"><text x="490" y="92">• root, but without most powers</text><text x="490" y="116">• dangerous syscalls filtered</text><text x="490" y="152" font-weight="700" fill="#171d2b">That's a container:</text><text x="490" y="176">a normal process, same kernel,</text><text x="490" y="200">with a restricted view.</text></g>
</g>
</svg>
</div>
<div class="ex-bar" data-print-hide>
<button type="button" class="ex-btn" data-ex="prev" aria-label="Previous step">‹</button>
<button type="button" class="ex-btn ex-play" data-ex="play" aria-label="Play" aria-pressed="false"><span class="i-play">▶</span><span class="i-pause">❚❚</span></button>
<button type="button" class="ex-btn" data-ex="next" aria-label="Next step">›</button>
<div class="ex-progress" aria-hidden="true"><span></span><span></span><span></span><span></span><span></span><span></span></div>
</div>
<ol class="ex-steps">
<li value="1" data-duration="4000"><b>An ordinary process</b> sees everything on the host: every process, every interface, the whole filesystem.</li>
<li value="2" data-duration="4500"><b>A new PID namespace.</b> The process is PID 1 and can only see itself and its children.</li>
<li value="3" data-duration="4500"><b>A new network namespace.</b> At first it only has a loopback interface; the CNI plugin adds eth0 through a veth pair and gives it the pod's IP.</li>
<li value="4" data-duration="5000"><b>A new mount namespace and pivot_root.</b> The image's layers, stacked with overlayfs, become the root filesystem.</li>
<li value="5" data-duration="4500"><b>cgroups set the limits.</b> This is what your Kubernetes requests and limits turn into, and where OOM kills come from.</li>
<li value="6" data-duration="5500"><b>Capabilities dropped, syscalls filtered.</b> What's left is a container: still a normal process on the same kernel, with a restricted view.</li>
</ol>
</figure>
<!-- /explainer:how-containers -->

| Namespace | Isolates |
| --- | --- |
| `mnt` | the mount table, so the process sees its own filesystem tree |
| `pid` | process IDs, so the process is PID 1 and can't see host processes |
| `net` | interfaces, IPs, routes, iptables, sockets |
| `uts` | hostname and domain name |
| `ipc` | System V IPC and POSIX message queues |
| `user` | user and group IDs (root inside can be unprivileged outside) |
| `cgroup` | the view of the cgroup hierarchy |
| `time` | the boot and monotonic clocks |

**cgroups** control what a process can **use**: CPU, memory, I/O, number of processes. Kubernetes requests and limits end up as cgroup settings. When a container is "OOMKilled", that's the kernel enforcing the cgroup's `memory.max`.

**A different root filesystem**, through `chroot` or `pivot_root`, so the process sees the image's files as `/`.

Add **capabilities** (splitting root's power into pieces), **seccomp** (filtering system calls) and **AppArmor or SELinux**, and you have everything a container runtime uses.

## Build one in five commands

On any Linux machine with root, no Docker needed. First, a root filesystem: Alpine's minimal tarball is a few megabytes.

```console
$ mkdir -p /tmp/ctr/rootfs && cd /tmp/ctr
$ curl -sSL https://dl-cdn.alpinelinux.org/alpine/v3.20/releases/x86_64/alpine-minirootfs-3.20.3-x86_64.tar.gz \
  | tar -xz -C rootfs
```

Now start a shell in new namespaces, with that directory as its root:

```console
$ sudo unshare --mount --uts --ipc --net --pid --fork \
  --mount-proc=/tmp/ctr/rootfs/proc \
  chroot /tmp/ctr/rootfs /bin/sh
```

Inside:

```console
$ hostname demo && hostname     # changes only inside: uts namespace
$ ps aux                        # PID 1 is our shell: pid namespace
$ ip addr                       # only a 'lo' interface, and it's down: net namespace
$ cat /etc/os-release           # Alpine, whatever the host runs: different root
```

That's a container. It has no network yet (a runtime would create a veth pair and move one end inside), and no resource limits. Let's add a memory limit with cgroup v2, from a **second terminal on the host**:

```console
$ sudo mkdir /sys/fs/cgroup/demo
$ echo 64M | sudo tee /sys/fs/cgroup/demo/memory.max
$ echo <pid-of-the-unshare-shell> | sudo tee /sys/fs/cgroup/demo/cgroup.procs
```

Allocate more than 64 MB inside and the kernel's OOM killer ends it. Same mechanism as a pod hitting its memory limit.

Explore from the host side too:

```console
$ lsns                        # every namespace on the host and which process holds it
$ ls -l /proc/<pid>/ns        # the namespaces of one process
```

## chroot vs pivot_root

My demo uses `chroot`, which only changes how paths are resolved for the process. A privileged process can escape a chroot. Real runtimes use **`pivot_root`** inside a new mount namespace: the new root becomes the actual root of that mount namespace, the old root is unmounted, and there's nothing left to escape back to.

The image's files aren't copied either. Runtimes stack the image layers with **overlayfs**: read-only lower layers from the image, a writable upper layer for the container, merged into one view. That's why writes inside a container disappear when it's removed, and why the node's disk fills up under `/var/lib/containerd` (more on node paths in [/etc vs /var/lib](/devlog/kubernetes-paths-etc-vs-var-lib)).

## What Kubernetes adds on top

When the kubelet starts a pod, the chain looks like this:

<figure class="flow" data-reveal aria-label="The kubelet calls containerd over the CRI, containerd starts a shim, the shim runs runc, which creates the namespaces and starts your process">
<div class="flow-row"><div class="flow-node">kubelet<small>pod spec</small></div><div class="flow-edge" aria-hidden="true"><i></i><em>CRI gRPC</em></div><div class="flow-node is-accent">containerd<small>images · snapshots</small></div><div class="flow-edge" aria-hidden="true"><i></i></div><div class="flow-node">shim<small>parent of the process</small></div><div class="flow-edge" aria-hidden="true"><i></i><em>OCI bundle</em></div><div class="flow-node">runc<small>namespaces · cgroups · pivot_root</small></div><div class="flow-edge" aria-hidden="true"><i></i><em>execve</em></div><div class="flow-node is-accent">Your process<small>PID 1 in the container</small></div></div>
<figcaption>runc exits after start-up; the shim stays as the parent so containerd can restart.</figcaption>
</figure>

<!-- terminal:lsns-pod -->
<figure class="video">
<div class="video-scroll"><video data-autoplay muted loop playsinline controls preload="none" width="1280" height="660" data-poster="/media/terminals/lsns-pod.jpg" aria-label="Terminal recording: Recorded on a lab node: the nginx container has its own mnt, pid and cgroup namespaces, while net, uts and ipc belong to the pod&#x27;s pause process."><source src="/media/terminals/lsns-pod.webm" type="video/webm"><source src="/media/terminals/lsns-pod.mp4" type="video/mp4"></video></div>
<details class="transcript"><summary>Transcript</summary><pre><code>$ docker exec devlog-worker sh -c 'lsns -p $(ps -eo pid,args | awk "/nginx: master/ {print \$1; exit}")'
        NS TYPE   NPROCS   PID USER COMMAND
4026531837 user       85     1 root /sbin/init
4026532689 time       85     1 root /sbin/init
4026532845 net        11  1779 1001 /pause
4026533165 uts        11  1779 1001 /pause
4026533166 ipc        11  1779 1001 /pause
4026533303 mnt         9  2425 1001 nginx: master process nginx -g daemon off;
4026533304 pid         9  2425 1001 nginx: master process nginx -g daemon off;
4026533305 cgroup      9  2425 1001 nginx: master process nginx -g daemon off;</code></pre></details>
<figcaption>Recorded on a lab node: the nginx container has its own mnt, pid and cgroup namespaces, while net, uts and ipc belong to the pod's pause process.</figcaption>
</figure>
<!-- /terminal:lsns-pod -->

```text
kubelet  --CRI (gRPC)-->  containerd  -->  containerd-shim-runc-v2  -->  runc
```

1. The kubelet asks the runtime (over the CRI) to create a **pod sandbox**. The runtime starts a tiny **pause** container that holds the pod's network namespace (and IPC namespace). The CNI plugin is called to give that namespace an interface and an IP.
2. For each container, containerd pulls and unpacks the image into snapshots and writes an OCI bundle: a root filesystem plus a `config.json` describing namespaces, mounts, cgroups, capabilities and seccomp.
3. **runc** reads the bundle, creates the process with new namespaces (joining the sandbox's network namespace instead of creating one), sets up cgroups, does `pivot_root`, drops capabilities, applies seccomp, and finally `execve`s your entrypoint. Then runc exits; the shim stays as the parent of your process.

That explains a lot of everyday Kubernetes:

- **Containers in a pod share `localhost`** because they share the pause container's network namespace.
- **`shareProcessNamespace: true`** puts all containers in one PID namespace, which is how ephemeral debug containers can see the app's processes ([remote debugging onto containers](/devlog/remote-debugging-containers)).
- **You can enter a container's namespaces from the node** without exec:

```console
PID=$(crictl inspect --output go-template --template '{{.info.pid}}' <container-id>)
$ nsenter -t "$PID" -n ss -ltnp     # the container's sockets, with the node's tools
```

- **Security is the kernel's job.** Every container on a node shares one kernel, which is why capabilities like [`SYS_PTRACE`](/devlog/sys-ptrace), `privileged: true` and host namespaces matter so much. If you need a stronger boundary, sandboxed runtimes like gVisor or Kata Containers add one.

The kernel keeps making this cheaper: Linux 7.0 added new `open_tree()` flags to make the mount setup for containers faster, which I mentioned in [Linux 7.0 for infra people](/devlog/linux-kernel-7-0).

## The short version

- A container is a process with namespaces (what it sees), cgroups (what it uses) and its own root filesystem.
- `unshare` plus `chroot` plus a cgroup is a container in five commands.
- Runtimes use `pivot_root`, overlayfs layers, capabilities and seccomp on top.
- In Kubernetes: kubelet → CRI → containerd → shim → runc, with a pause container holding the pod's network namespace.
