---
title: 'Isolating traffic to a single pod: port-forward, quarantining and raw bytes with nc'
description: 'How I talk to one specific pod, take a misbehaving pod out of the Service without killing it, and send raw TCP payloads with netcat to see exactly what it answers.'
date: 2026-07-10
tags: ['Kubernetes', 'Networking', 'Debugging']
quiz:
  - q: "kubectl port-forward svc/api 8080:80 sends traffic to..."
    options:
      - "The node"
      - "Every pod in turn"
      - "The Service's ClusterIP"
      - "One pod picked when the forward starts"
    answer: 3
    why: "port-forward to a Service resolves to a single pod and stays on it."
  - q: "How do you take a pod out of a Service without killing it?"
    options:
      - "Scale to zero"
      - "Change its label so the selector no longer matches"
      - "Cordon the node"
      - "kubectl delete pod"
    answer: 1
    why: "Relabelling removes it from endpoints; the ReplicaSet creates a replacement and you keep the original for debugging."
  - q: "Why send raw bytes with nc?"
    options:
      - "It tests the protocol itself, with no client library in the way"
      - "It bypasses NetworkPolicy"
      - "It's faster than curl"
      - "It encrypts traffic"
    answer: 0
    why: "Raw requests show whether the server or your client library is at fault."
---

A Service hides which pod you're talking to. That's the point of it, and it's exactly what gets in the way when one pod out of twelve is misbehaving. You curl the Service, get a healthy answer, curl again, get an error, and you have no idea which pod did what.

These are the techniques I use to pin traffic to one pod.

## Which pods are behind the Service?

Start by looking at what the Service actually routes to:

```console
$ kubectl get endpointslices -n shop -l kubernetes.io/service-name=api -o wide
$ kubectl get pods -n shop -l app=api -o wide
```

EndpointSlices show each pod IP and whether it's `ready`, `serving` and `terminating`. A pod that's running but not in the EndpointSlice isn't getting Service traffic, whatever the logs say.

## Talk to one pod: port-forward

```console
$ kubectl port-forward -n shop pod/api-6d4b9-x7k2p 8080:8080
$ curl -v http://127.0.0.1:8080/healthz
```

Port-forward tunnels through the API server and the kubelet into the pod's network namespace. Two consequences:

- It reaches ports bound to `127.0.0.1` inside the pod, which nothing else can. Admin and debug endpoints often live there.
- It bypasses the Service, NetworkPolicies on the pod-to-pod path, and the ingress. If it works through port-forward but not through the Service, the problem is in between.

`kubectl port-forward svc/api` exists too, but it picks one pod when you start it and stays there. It's not load balanced, which surprises people.

Port-forward is TCP only. For UDP you need to be inside the cluster.

## Talk to one pod from inside the cluster

To test the real network path to a specific pod IP, run a throwaway client in the same namespace:

```console
$ kubectl run nettest -n shop --rm -it --image=nicolaka/netshoot -- bash
$ nc -vz 10.244.2.31 8080
$ curl -s http://10.244.2.31:8080/healthz
```

This goes through the CNI and NetworkPolicies exactly like real pod-to-pod traffic does.

## Quarantine a pod without killing it

My favourite trick. If a pod is behaving badly and I want to investigate it, deleting it destroys the evidence. Instead I remove the label the Service and the ReplicaSet select on:

```console
$ kubectl label pod -n shop api-6d4b9-x7k2p app-
$ kubectl label pod -n shop api-6d4b9-x7k2p quarantine=true
```

Three things happen at once:

1. The Service selector no longer matches, so the pod drops out of the EndpointSlice and stops getting traffic.
2. The ReplicaSet no longer counts it, so it creates a replacement. Capacity is restored.
3. The pod keeps running, with its memory, open connections and local state intact, ready for `kubectl debug`, a heap dump or a packet capture.

Delete it manually when you're done; nothing else will. If a PodDisruptionBudget or HPA uses the same selector, they also stop counting it, which is usually what you want.

The reverse is useful too: a [debug copy](/devlog/remote-debugging-containers) of a pod with the Service labels kept will receive a share of real traffic. Do that only on purpose.

## Sending raw traffic with nc

Not everything speaks HTTP. For TCP protocols (a device protocol, Redis, SMTP, a custom binary format), `nc` lets you send exactly the bytes you want and see exactly what comes back.

<!-- terminal:raw-nc -->
<figure class="video">
<div class="video-scroll"><video data-autoplay muted loop playsinline controls preload="none" width="1280" height="540" data-poster="/media/terminals/raw-nc.jpg" aria-label="Terminal recording: Recorded in my lab: raw Redis commands with nc. PING answers +PONG, INFO returns the server section. No client library involved."><source src="/media/terminals/raw-nc.webm" type="video/webm"><source src="/media/terminals/raw-nc.mp4" type="video/mp4"></video></div>
<details class="transcript"><summary>Transcript</summary><pre><code>$ kubectl -n shop exec toolbox -- sh -c "printf 'PING\r\n' | nc -w 2 redis 6379"
+PONG
$ kubectl -n shop exec toolbox -- sh -c "printf 'INFO server\r\n' | nc -w 2 redis 6379 | head -5"
$627
# Server
redis_version:7.4.12
redis_git_sha1:00000000
redis_git_dirty:0</code></pre></details>
<figcaption>Recorded in my lab: raw Redis commands with nc. PING answers +PONG, INFO returns the server section. No client library involved.</figcaption>
</figure>
<!-- /terminal:raw-nc -->

Plain text protocols:

```console
$ printf 'PING\r\n' | nc -w 2 127.0.0.1 6379
$ printf 'EHLO test\r\nQUIT\r\n' | nc -w 5 127.0.0.1 25
```

HTTP by hand, when you want to control every header:

```console
$ printf 'GET /healthz HTTP/1.1\r\nHost: api\r\nConnection: close\r\n\r\n' | nc 127.0.0.1 8080
```

Binary protocols: write the payload as hex, convert it with `xxd`, and dump the reply as hex too:

```console
$ echo '7e01000a0102030405060708090a7e' | xxd -r -p | nc -w 3 127.0.0.1 9000 | xxd
```

That one-liner has saved me hours. It answers "does the server accept this exact frame?" without any client library, retry logic or serialisation in the way. Keep a few known-good frames in a text file and you have a smoke test for every pod.

UDP works the same way with `-u`:

```console
$ echo -n 'hello' | nc -u -w 1 10.244.2.31 5000
```

A note on flags: there are several netcats (OpenBSD, ncat, busybox, the traditional one), and `-q`, `-N` and `-w` behave differently between them. If `nc` hangs after sending, it's waiting for the server to close; add `-w 2` or `-N`/`-q 1` depending on your version. I wrote a whole post on [nc vs telnet](/devlog/nc-vs-telnet) and why I prefer nc for this.

## Putting it together

When one pod in a deployment is returning errors, I usually:

1. Find it: logs and metrics per pod, EndpointSlices to confirm it's serving.
2. Quarantine it by removing the selector label, so users stop hitting it and a replacement starts.
3. Port-forward to it and replay the failing request with curl or nc.
4. Attach a debug container or capture packets while I reproduce it.
5. Delete it once I have what I need.

## The short version

- EndpointSlices tell you which pods a Service really uses.
- Port-forward to a pod reaches it directly, including localhost-only ports; `svc/` port-forward sticks to one pod.
- Remove the selector label to quarantine a pod: no traffic, replacement created, evidence kept.
- `printf ... | nc` and `xxd -r -p | nc | xxd` send exact bytes and show exact replies.
