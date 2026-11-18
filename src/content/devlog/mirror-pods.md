---
title: 'Mirror pods: why you cannot delete kube-apiserver with kubectl'
description: 'Static pods run straight from files on the node, and the API only shows a read-only mirror of them. How they work, how to change and stop them, and how to troubleshoot a broken control plane.'
date: 2026-10-23
tags: ['Kubernetes', 'Certifications', 'Debugging']
quiz:
  - q: "You delete the kube-apiserver pod. What happens?"
    options:
      - "The node reboots"
      - "etcd is wiped"
      - "Only the mirror object is deleted; the kubelet keeps the static pod and recreates the mirror"
      - "The API server stops"
    answer: 2
    why: "Static pods are run from files by the kubelet; the API only shows a mirror."
  - q: "How do you really stop a static pod?"
    options:
      - "Move its manifest out of the kubelet's static pod directory"
      - "Scale it to zero"
      - "kubectl delete"
      - "Cordon the node"
    answer: 0
    why: "The file is the source of truth."
  - q: "Where are static pod manifests on kubeadm clusters?"
    options:
      - "/var/lib/etcd"
      - "/etc/kubernetes/manifests"
      - "/opt/cni/bin"
      - "/var/log/pods"
    answer: 1
    why: "The kubelet watches that directory."
---

Here's a fun experiment on a kubeadm cluster:

```console
$ kubectl delete pod -n kube-system kube-apiserver-cp-1
```

The pod shows as Terminating for its grace period, then comes back with the same name and a fresh age, about a minute later in my lab. The API server answering your commands never stopped. You didn't delete a pod; you deleted a **mirror pod**.

## Static pods

Normally, pods are created through the API server, and the scheduler assigns them to nodes. That can't work for the control plane itself: the API server can't be scheduled by a scheduler that needs the API server.

<figure class="flow" data-reveal aria-label="The kubelet reads manifest files and runs the pods directly through the container runtime, and publishes a read-only mirror pod to the API server">
<div class="flow-row"><div class="flow-node">/etc/kubernetes/manifests<small>kube-apiserver.yaml</small></div><div class="flow-edge" aria-hidden="true"><i></i><em>watch</em></div><div class="flow-node is-accent">kubelet<small>no scheduler needed</small></div><div class="flow-edge" aria-hidden="true"><i></i></div><div class="flow-col"><div class="flow-node">containerd<small>the real containers</small></div><div class="flow-node is-dashed">API server<small>read-only mirror pod</small></div></div></div>
<figcaption>The file is the source of truth; the mirror is only a reflection.</figcaption>
</figure>

So the kubelet has a second source of pods: **files**. Every manifest in its static pod directory is run directly by the kubelet on that node, no API server required. On kubeadm clusters that directory is `/etc/kubernetes/manifests`:

```console
$ ls /etc/kubernetes/manifests
etcd.yaml  kube-apiserver.yaml  kube-controller-manager.yaml  kube-scheduler.yaml
```

The directory is set in the kubelet configuration:

```console
$ grep staticPodPath /var/lib/kubelet/config.yaml
staticPodPath: /etc/kubernetes/manifests
```

The kubelet watches the directory (and re-checks it periodically, every 20 seconds by default). Add a file and the pod starts. Change it and the pod is recreated. Remove it and the pod stops.

## Mirror pods

To make static pods visible, the kubelet creates a **mirror pod** for each one in the API server: a read-only reflection of the pod it's running. The name gets the node name appended (`kube-apiserver-cp-1`), and the object carries annotations that give it away:

<!-- terminal:mirror-pod -->
<figure class="video">
<div class="video-scroll"><video data-autoplay muted loop playsinline controls preload="none" width="1280" height="660" data-poster="/media/terminals/mirror-pod.jpg" aria-label="Terminal recording: Recorded in my lab: deleting the kube-apiserver mirror pod. The object goes Terminating while the API server keeps answering, and about a minute later the kubelet has created a new mirror object."><source src="/media/terminals/mirror-pod.webm" type="video/webm"><source src="/media/terminals/mirror-pod.mp4" type="video/mp4"></video></div>
<details class="transcript"><summary>Transcript</summary><pre><code>$ kubectl -n kube-system get pod kube-apiserver-devlog-control-plane
NAME                                  READY   STATUS    RESTARTS   AGE
kube-apiserver-devlog-control-plane   1/1     Running   0          83m
$ kubectl -n kube-system delete pod kube-apiserver-devlog-control-plane --wait=false
pod "kube-apiserver-devlog-control-plane" deleted from kube-system namespace
$ kubectl -n kube-system get pod kube-apiserver-devlog-control-plane
NAME                                  READY   STATUS        RESTARTS   AGE
kube-apiserver-devlog-control-plane   1/1     Terminating   0          83m
$ sleep 70
$ # about 70 seconds later
$ kubectl -n kube-system get pod kube-apiserver-devlog-control-plane
NAME                                  READY   STATUS    RESTARTS   AGE
kube-apiserver-devlog-control-plane   1/1     Running   0          68s</code></pre></details>
<figcaption>Recorded in my lab: deleting the kube-apiserver mirror pod. The object goes Terminating while the API server keeps answering, and about a minute later the kubelet has created a new mirror object.</figcaption>
</figure>
<!-- /terminal:mirror-pod -->

```yaml
metadata:
  annotations:
    kubernetes.io/config.mirror: 6f1c...
    kubernetes.io/config.source: file
  ownerReferences:
    - apiVersion: v1
      kind: Node
      name: cp-1
```

List all mirror pods in a cluster:

```console
$ kubectl get pods -A -o json | jq -r '
  .items[] | select(.metadata.annotations["kubernetes.io/config.mirror"])
  | "\(.metadata.namespace)/\(.metadata.name)"'
```

What you can and can't do through the API:

- **`kubectl get`, `describe`, `logs`**: work normally.
- **`kubectl delete`**: removes the mirror object only. The kubelet recreates it; the containers keep running.
- **`kubectl edit`**: doesn't change the real pod. The source of truth is the file on the node.

## How to actually change or stop a static pod

On the node:

```console
# change a flag: edit the file, the kubelet recreates the pod
$ sudo vi /etc/kubernetes/manifests/kube-apiserver.yaml

# stop it: move the file out of the directory
$ sudo mv /etc/kubernetes/manifests/kube-scheduler.yaml /tmp/

# start it again
$ sudo mv /tmp/kube-scheduler.yaml /etc/kubernetes/manifests/
```

Never leave a backup copy **inside** the manifests directory (`kube-apiserver.yaml.bak`). The kubelet may try to run it too, and two API servers fighting for the same port is a confusing afternoon.

## Limits of static pods

- No controller manages them: no ReplicaSet, no rolling update, no rescheduling to another node.
- They **can't reference other API objects**: no ServiceAccount, ConfigMap or Secret volumes. Everything they need comes from the node's filesystem (certificates under `/etc/kubernetes/pki`, kubeconfigs under `/etc/kubernetes`).
- They're tied to one node, by definition.

That's fine for what they're for: bootstrapping the control plane, and occasionally node-local components that must run even when the API server is down.

## Troubleshooting a broken control plane

This is where static pods matter in real life, and in the CKA. If the API server is down, `kubectl` is useless, so you go one level lower:

```console
# is the kubelet itself healthy?
$ systemctl status kubelet
$ journalctl -u kubelet --since "10 min ago" | tail -50

# what containers exist, including ones that keep crashing?
$ sudo crictl ps -a | grep -E 'apiserver|etcd|scheduler|controller'
$ sudo crictl logs <container-id>

# what did someone change?
$ sudo vi /etc/kubernetes/manifests/kube-apiserver.yaml
```

The usual suspects: a typo in a flag, a wrong path to a certificate, a YAML indentation error (the kubelet logs a parse error and runs nothing), an etcd endpoint that's wrong, or an expired certificate.

On managed clusters like AKS or EKS, the control plane isn't on your nodes, so you won't see these mirror pods. But the mechanism is still there on every node's kubelet, and knowing it explains why `kubectl delete` sometimes seems to do nothing.

For the full map of where kubeadm and the kubelet keep things on disk, see [/etc vs /var/lib: the paths that matter](/devlog/kubernetes-paths-etc-vs-var-lib).

## The short version

- Static pods are run by the kubelet from files in `staticPodPath` (kubeadm: `/etc/kubernetes/manifests`).
- The API shows a read-only mirror pod named `<pod>-<node>`; deleting or editing it changes nothing real.
- Edit the file to change a static pod, move it out of the directory to stop it.
- When the API server is down: `journalctl -u kubelet`, `crictl ps -a`, `crictl logs`, and the manifest files.
