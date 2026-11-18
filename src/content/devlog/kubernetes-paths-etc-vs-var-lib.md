---
title: '/etc vs /var/lib: the most important paths on a Kubernetes node'
description: 'Configuration lives in /etc, state lives in /var/lib, sockets in /run and logs in /var/log. A map of every path I check on kubeadm nodes, and the symptom that sends me to each one.'
date: 2026-10-28
tags: ['Kubernetes', 'Linux', 'Certifications']
quiz:
  - q: "What lives under /etc/kubernetes?"
    options:
      - "Container logs"
      - "etcd data"
      - "Cluster configuration: kubeconfigs, PKI, static pod manifests"
      - "Images"
    answer: 2
    why: "/etc holds configuration; /var/lib holds state."
  - q: "Where does etcd keep its data on kubeadm control planes?"
    options:
      - "/var/lib/etcd"
      - "/etc/etcd"
      - "/tmp/etcd"
      - "/run/etcd"
    answer: 0
    why: "Back it up with etcdctl snapshot save."
  - q: "Container logs on a node are found under..."
    options:
      - "/opt/logs"
      - "/var/log/pods and /var/log/containers"
      - "/etc/logs"
      - "/var/lib/kubelet/logs"
    answer: 1
    why: "The runtime writes there; agents like Fluent Bit tail those files."
---

When something breaks on a Kubernetes node, the answer is usually a file. The trick is knowing which directory to look in. There's a simple logic to it, borrowed from the Linux filesystem hierarchy:

- **`/etc`**: configuration that people (or kubeadm) write.
- **`/var/lib`**: state the component manages itself. You read it, you back it up, you rarely edit it.
- **`/run`**: runtime files, mostly sockets. Gone after reboot.
- **`/var/log`**: logs.
- **`/opt`**: add-on binaries.

Here's the map for a kubeadm-built node.

## /etc/kubernetes: cluster configuration

```text
/etc/kubernetes/
├── admin.conf                 # kubeconfig for the cluster admin
├── super-admin.conf           # break-glass kubeconfig (newer kubeadm versions)
├── controller-manager.conf    # kubeconfig used by kube-controller-manager
├── scheduler.conf             # kubeconfig used by kube-scheduler
├── kubelet.conf               # kubeconfig used by the kubelet
├── manifests/                 # static pods: apiserver, etcd, controller-manager, scheduler
└── pki/                       # certificates and keys
    ├── ca.crt, ca.key         # cluster CA
    ├── apiserver.crt/.key
    ├── apiserver-kubelet-client.crt/.key
    ├── front-proxy-ca.*, front-proxy-client.*
    ├── sa.key, sa.pub         # signs and verifies ServiceAccount tokens
    └── etcd/                  # etcd's own CA and certificates
```

<!-- terminal:kubeadm-certs -->
<figure class="video">
<div class="video-scroll"><video data-autoplay muted loop playsinline controls preload="none" width="1280" height="960" data-poster="/media/terminals/kubeadm-certs.jpg" aria-label="Terminal recording: Recorded in my lab, on the kind control-plane node: the static pod manifests and kubeadm&#x27;s certificate expiry table."><source src="/media/terminals/kubeadm-certs.webm" type="video/webm"><source src="/media/terminals/kubeadm-certs.mp4" type="video/mp4"></video></div>
<details class="transcript"><summary>Transcript</summary><pre><code>$ docker exec devlog-control-plane ls /etc/kubernetes/manifests
etcd.yaml
kube-apiserver.yaml
kube-controller-manager.yaml
kube-scheduler.yaml
$ docker exec devlog-control-plane kubeadm certs check-expiration 2&gt;/dev/null | sed -n '3,22p'
&#10;CERTIFICATE                EXPIRES                  RESIDUAL TIME   CERTIFICATE AUTHORITY   EXTERNALLY MANAGED
admin.conf                 Nov 18, 2027 14:09 UTC   364d            ca
             no
apiserver                  Nov 18, 2027 14:09 UTC   364d            ca
             no
apiserver-etcd-client      Nov 18, 2027 14:09 UTC   364d            etcd-ca
             no
apiserver-kubelet-client   Nov 18, 2027 14:09 UTC   364d            ca
             no
controller-manager.conf    Nov 18, 2027 14:09 UTC   364d            ca
             no
etcd-healthcheck-client    Nov 18, 2027 14:09 UTC   364d            etcd-ca
             no
etcd-peer                  Nov 18, 2027 14:09 UTC   364d            etcd-ca
             no
etcd-server                Nov 18, 2027 14:09 UTC   364d            etcd-ca
             no
front-proxy-client         Nov 18, 2027 14:09 UTC   364d            front-proxy-ca          no
scheduler.conf             Nov 18, 2027 14:09 UTC   364d            ca</code></pre></details>
<figcaption>Recorded in my lab, on the kind control-plane node: the static pod manifests and kubeadm's certificate expiry table.</figcaption>
</figure>
<!-- /terminal:kubeadm-certs -->

- `manifests/` is where the control plane comes from. I wrote a whole post about [mirror pods and static pods](/devlog/mirror-pods).
- `pki/` is the first stop for "x509: certificate has expired". Check with:

```console
$ sudo kubeadm certs check-expiration
$ sudo openssl x509 -in /etc/kubernetes/pki/apiserver.crt -noout -enddate
```

- `admin.conf` is what you copy to `~/.kube/config` on a fresh control plane node. It's cluster-admin; treat it like a root password.

## /var/lib/kubelet: the kubelet's state

```text
/var/lib/kubelet/
├── config.yaml          # KubeletConfiguration (staticPodPath, cgroupDriver, eviction thresholds...)
├── kubeadm-flags.env    # extra flags kubeadm passes to the kubelet
├── pki/                 # kubelet client and serving certs (rotated automatically)
├── pods/<pod-uid>/      # per-pod data: volumes, mounted secrets, emptyDirs
├── plugins/             # CSI driver sockets
├── device-plugins/      # GPU and other device plugin sockets
└── cpu_manager_state, memory_manager_state
```

Yes, the kubelet's main config file is in `/var/lib`, not `/etc`. That's a kubeadm convention and it trips everyone up at least once.

- **Kubelet won't start after a change**: `config.yaml` and `kubeadm-flags.env`, plus the systemd drop-in (`10-kubeadm.conf`, under `/usr/lib/systemd/system/kubelet.service.d/` or `/etc/systemd/system/kubelet.service.d/` depending on the package).
- **Node NotReady with auth errors**: the kubelet's client certificate in `pki/` may have failed to rotate. `/etc/kubernetes/kubelet.conf` points at `pki/kubelet-client-current.pem`.
- **"Where is my emptyDir on disk?"**: `pods/<uid>/volumes/kubernetes.io~empty-dir/`. Secrets are mounted from tmpfs under the same tree.

## /var/lib/etcd: the cluster's database

Everything in the cluster, every object, lives here. Don't back it up by copying the directory from a running member. Take a snapshot:

```console
$ sudo ETCDCTL_API=3 etcdctl snapshot save /backup/etcd-$(date +%F).db \
  --endpoints=https://127.0.0.1:2379 \
  --cacert=/etc/kubernetes/pki/etcd/ca.crt \
  --cert=/etc/kubernetes/pki/etcd/server.crt \
  --key=/etc/kubernetes/pki/etcd/server.key
```

Notice the pattern: the data is in `/var/lib/etcd`, the certificates to reach it are in `/etc/kubernetes/pki/etcd`.

Slow disks under `/var/lib/etcd` show up as API server latency and leader elections. Put it on fast, dedicated storage.

## Container runtime: /etc/containerd, /var/lib/containerd, /run/containerd

- `/etc/containerd/config.toml`: runtime configuration. Registry mirrors, `SystemdCgroup = true` (must match the kubelet's cgroup driver), sandbox (pause) image.
- `/var/lib/containerd/`: images and container snapshots (the overlayfs layers). **The usual cause of node disk pressure.** `crictl rmi --prune` cleans unused images.
- `/run/containerd/containerd.sock`: the CRI socket the kubelet and `crictl` talk to. `crictl` reads its endpoint from `/etc/crictl.yaml`.

## Networking: /etc/cni/net.d and /opt/cni/bin

- `/etc/cni/net.d/`: CNI configuration files. The runtime uses the **first file in alphabetical order**. A leftover config from a previous CNI is a classic cause of pods getting IPs from the wrong range, or no IP at all.
- `/opt/cni/bin/`: the CNI plugin binaries (`bridge`, `loopback`, `portmap`, plus your CNI's own).

**Node NotReady with "network plugin not ready"**: one of these two directories is empty or wrong, or the CNI's DaemonSet pod on that node isn't running.

## Logs: /var/log/pods and /var/log/containers

```text
/var/log/pods/<namespace>_<pod>_<uid>/<container>/0.log   # the real files
/var/log/containers/<pod>_<namespace>_<container>-<id>.log  # symlinks to them
```

This is what `kubectl logs` reads (through the kubelet), and what log shippers like Fluent Bit tail with a `hostPath` mount. When the API server is down, you can still read the control plane's logs here, or with `crictl logs`.

The kubelet and containerd themselves log to the journal: `journalctl -u kubelet`, `journalctl -u containerd`.

## Symptom → path

| Symptom | Look at |
| --- | --- |
| API server down after a change | `/etc/kubernetes/manifests/`, `crictl ps -a`, `crictl logs` |
| Certificate expired | `/etc/kubernetes/pki/`, `kubeadm certs check-expiration` |
| Kubelet won't start | `/var/lib/kubelet/config.yaml`, `kubeadm-flags.env`, `journalctl -u kubelet` |
| Node NotReady, network plugin not ready | `/etc/cni/net.d/`, `/opt/cni/bin/`, the CNI pod |
| Disk pressure | `/var/lib/containerd/`, `/var/log/pods/` |
| Need an etcd backup | snapshot from `/var/lib/etcd` with certs in `/etc/kubernetes/pki/etcd/` |
| crictl can't connect | `/run/containerd/containerd.sock`, `/etc/crictl.yaml` |

On managed clusters (AKS, EKS), the control plane paths don't exist on your nodes, and providers use slightly different layouts for the kubelet and runtime. The logic is the same, though: config in `/etc`, state in `/var/lib`.

## The short version

- `/etc` is configuration, `/var/lib` is state, `/run` is sockets, `/var/log` is logs.
- `/etc/kubernetes/manifests` and `/etc/kubernetes/pki` are the control plane.
- The kubelet's config is in `/var/lib/kubelet/config.yaml`; etcd's data in `/var/lib/etcd`.
- Disk pressure: `/var/lib/containerd`. CNI problems: `/etc/cni/net.d` and `/opt/cni/bin`.
