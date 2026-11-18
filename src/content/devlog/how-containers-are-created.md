---
title: 'How containers are created: namespaces, cgroups and chroot, by hand'
description: 'A container is a normal Linux process with a restricted view. Namespaces, cgroups, chroot and pivot_root, a container built with unshare, and what kubelet, containerd and runc add.'
date: 2026-10-18
tags: ['Linux', 'Kubernetes', 'Security']
---

"A container is a lightweight VM" is the explanation most people hear first, and it causes a lot of wrong intuitions later. A container is **a normal Linux process** that the kernel shows a restricted view of the system. No hypervisor, no second kernel.

Once you've built one by hand, a lot of Kubernetes behaviour suddenly makes sense. Let's do that.

## Three kernel features

**Namespaces** control what a process can **see**. Each namespace type isolates one thing:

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

```bash
mkdir -p /tmp/ctr/rootfs && cd /tmp/ctr
curl -sSL https://dl-cdn.alpinelinux.org/alpine/v3.20/releases/x86_64/alpine-minirootfs-3.20.3-x86_64.tar.gz \
  | tar -xz -C rootfs
```

Now start a shell in new namespaces, with that directory as its root:

```bash
sudo unshare --mount --uts --ipc --net --pid --fork \
  --mount-proc=/tmp/ctr/rootfs/proc \
  chroot /tmp/ctr/rootfs /bin/sh
```

Inside:

```bash
hostname demo && hostname     # changes only inside: uts namespace
ps aux                        # PID 1 is our shell: pid namespace
ip addr                       # only a 'lo' interface, and it's down: net namespace
cat /etc/os-release           # Alpine, whatever the host runs: different root
```

That's a container. It has no network yet (a runtime would create a veth pair and move one end inside), and no resource limits. Let's add a memory limit with cgroup v2, from a **second terminal on the host**:

```bash
sudo mkdir /sys/fs/cgroup/demo
echo 64M | sudo tee /sys/fs/cgroup/demo/memory.max
echo <pid-of-the-unshare-shell> | sudo tee /sys/fs/cgroup/demo/cgroup.procs
```

Allocate more than 64 MB inside and the kernel's OOM killer ends it. Same mechanism as a pod hitting its memory limit.

Explore from the host side too:

```bash
lsns                        # every namespace on the host and which process holds it
ls -l /proc/<pid>/ns        # the namespaces of one process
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

<figure class="term" data-reveal aria-label="Terminal: lsns for one container">
<div class="term-bar" aria-hidden="true"><span></span><span></span><span></span><b>lsns for one container</b></div>
<pre><code><span class="tl c"><i>$</i> sudo lsns -p $(pidof payments)</span>
<span class="tl o">        NS TYPE    NPROCS   PID USER   COMMAND</span>
<span class="tl o">4026533112 mnt          1 41822 10001  /app/payments</span>
<span class="tl o">4026533116 pid          1 41822 10001  /app/payments</span>
<span class="tl o">4026533171 cgroup       1 41822 10001  /app/payments</span>
<span class="tl o">4026533113 uts          2 41790 65535  <span class="hl">/pause</span></span>
<span class="tl o">4026533114 ipc          2 41790 65535  <span class="hl">/pause</span></span>
<span class="tl o">4026533001 net          2 41790 65535  <span class="hl">/pause</span></span><span class="term-cursor" aria-hidden="true"></span></code></pre>
<figcaption>The app has its own mount, PID and cgroup namespaces; network, IPC and UTS belong to the pause container.</figcaption>
</figure>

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

```bash
PID=$(crictl inspect --output go-template --template '{{.info.pid}}' <container-id>)
nsenter -t "$PID" -n ss -ltnp     # the container's sockets, with the node's tools
```

- **Security is the kernel's job.** Every container on a node shares one kernel, which is why capabilities like [`SYS_PTRACE`](/devlog/sys-ptrace), `privileged: true` and host namespaces matter so much. If you need a stronger boundary, sandboxed runtimes like gVisor or Kata Containers add one.

The kernel keeps making this cheaper: Linux 7.0 added new `open_tree()` flags to make the mount setup for containers faster, which I mentioned in [Linux 7.0 for infra people](/devlog/linux-kernel-7-0).

## The short version

- A container is a process with namespaces (what it sees), cgroups (what it uses) and its own root filesystem.
- `unshare` plus `chroot` plus a cgroup is a container in five commands.
- Runtimes use `pivot_root`, overlayfs layers, capabilities and seccomp on top.
- In Kubernetes: kubelet → CRI → containerd → shim → runc, with a pause container holding the pod's network namespace.
