---
title: 'Mirror pods: why you cannot delete kube-apiserver with kubectl'
description: 'Static pods run straight from files on the node, and the API only shows a read-only mirror of them. How they work, how to change and stop them, and how to troubleshoot a broken control plane.'
date: 2026-10-23
tags: ['Kubernetes', 'Certifications', 'Debugging']
---

Here's a fun experiment on a kubeadm cluster:

```bash
kubectl delete pod -n kube-system kube-apiserver-cp-1
```

The pod disappears and comes back within a second or two, with the same name. The API server never actually stopped. You didn't delete a pod; you deleted a **mirror pod**.

## Static pods

Normally, pods are created through the API server, and the scheduler assigns them to nodes. That can't work for the control plane itself: the API server can't be scheduled by a scheduler that needs the API server.

So the kubelet has a second source of pods: **files**. Every manifest in its static pod directory is run directly by the kubelet on that node, no API server required. On kubeadm clusters that directory is `/etc/kubernetes/manifests`:

```bash
$ ls /etc/kubernetes/manifests
etcd.yaml  kube-apiserver.yaml  kube-controller-manager.yaml  kube-scheduler.yaml
```

The directory is set in the kubelet configuration:

```bash
$ grep staticPodPath /var/lib/kubelet/config.yaml
staticPodPath: /etc/kubernetes/manifests
```

The kubelet watches the directory (and re-checks it periodically, every 20 seconds by default). Add a file and the pod starts. Change it and the pod is recreated. Remove it and the pod stops.

## Mirror pods

To make static pods visible, the kubelet creates a **mirror pod** for each one in the API server: a read-only reflection of the pod it's running. The name gets the node name appended (`kube-apiserver-cp-1`), and the object carries annotations that give it away:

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

```bash
kubectl get pods -A -o json | jq -r '
  .items[] | select(.metadata.annotations["kubernetes.io/config.mirror"])
  | "\(.metadata.namespace)/\(.metadata.name)"'
```

What you can and can't do through the API:

- **`kubectl get`, `describe`, `logs`**: work normally.
- **`kubectl delete`**: removes the mirror object only. The kubelet recreates it; the containers keep running.
- **`kubectl edit`**: doesn't change the real pod. The source of truth is the file on the node.

## How to actually change or stop a static pod

On the node:

```bash
# change a flag: edit the file, the kubelet recreates the pod
sudo vi /etc/kubernetes/manifests/kube-apiserver.yaml

# stop it: move the file out of the directory
sudo mv /etc/kubernetes/manifests/kube-scheduler.yaml /tmp/

# start it again
sudo mv /tmp/kube-scheduler.yaml /etc/kubernetes/manifests/
```

Never leave a backup copy **inside** the manifests directory (`kube-apiserver.yaml.bak`). The kubelet may try to run it too, and two API servers fighting for the same port is a confusing afternoon.

## Limits of static pods

- No controller manages them: no ReplicaSet, no rolling update, no rescheduling to another node.
- They **can't reference other API objects**: no ServiceAccount, ConfigMap or Secret volumes. Everything they need comes from the node's filesystem (certificates under `/etc/kubernetes/pki`, kubeconfigs under `/etc/kubernetes`).
- They're tied to one node, by definition.

That's fine for what they're for: bootstrapping the control plane, and occasionally node-local components that must run even when the API server is down.

## Troubleshooting a broken control plane

This is where static pods matter in real life, and in the CKA. If the API server is down, `kubectl` is useless, so you go one level lower:

```bash
# is the kubelet itself healthy?
systemctl status kubelet
journalctl -u kubelet --since "10 min ago" | tail -50

# what containers exist, including ones that keep crashing?
sudo crictl ps -a | grep -E 'apiserver|etcd|scheduler|controller'
sudo crictl logs <container-id>

# what did someone change?
sudo vi /etc/kubernetes/manifests/kube-apiserver.yaml
```

The usual suspects: a typo in a flag, a wrong path to a certificate, a YAML indentation error (the kubelet logs a parse error and runs nothing), an etcd endpoint that's wrong, or an expired certificate.

On managed clusters like AKS or EKS, the control plane isn't on your nodes, so you won't see these mirror pods. But the mechanism is still there on every node's kubelet, and knowing it explains why `kubectl delete` sometimes seems to do nothing.

For the full map of where kubeadm and the kubelet keep things on disk, see [/etc vs /var/lib: the paths that matter](/devlog/kubernetes-paths-etc-vs-var-lib).

## The short version

- Static pods are run by the kubelet from files in `staticPodPath` (kubeadm: `/etc/kubernetes/manifests`).
- The API shows a read-only mirror pod named `<pod>-<node>`; deleting or editing it changes nothing real.
- Edit the file to change a static pod, move it out of the directory to stop it.
- When the API server is down: `journalctl -u kubelet`, `crictl ps -a`, `crictl logs`, and the manifest files.
