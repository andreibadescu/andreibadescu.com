---
title: 'Remote debugging onto containers without breaking production'
description: 'Ephemeral containers, process namespace sharing, debug copies and attaching real debuggers to Go, .NET, Python, Node and Java apps running in Kubernetes.'
date: 2026-06-25
tags: ['Kubernetes', 'Debugging', 'Security']
---

"Can you just exec into it?" is the question I get most often when something is wrong in a pod. Half the time the answer is no: the image is distroless, there's no shell, the filesystem is read-only and the process runs as a non-root user. That's a good thing. It also means you need better tools than `kubectl exec`.

Here's the ladder I climb, from least to most invasive.

## 1. Ephemeral containers with `kubectl debug`

An ephemeral container is a temporary container added to a running pod. It shares the pod's network namespace, and with `--target` it also shares the **process namespace** of one container.

<figure class="term" data-reveal aria-label="Terminal: kubectl debug --target">
<div class="term-bar" aria-hidden="true"><span></span><span></span><span></span><b>kubectl debug --target</b></div>
<pre><code><span class="tl c"><i>$</i> kubectl debug -it pod/payments-5d8f9 --image=busybox:1.36 --target=payments --profile=general</span>
<span class="tl o">Targeting container "payments". If you don't see processes from this container it may be because the container runtime doesn't support this feature.</span>
<span class="tl o">Defaulting debug container name to debugger-k2x9q.</span>
<span class="tl c"><i>/ #</i> ps aux</span>
<span class="tl o">PID   USER     TIME  COMMAND</span>
<span class="tl o">    1 10001     2:41 <span class="hl">/app/payments --config /etc/payments/config.yaml</span></span>
<span class="tl o">   23 root      0:00 sh</span>
<span class="tl c"><i>/ #</i> ls /proc/1/root/etc/payments/</span>
<span class="tl o">config.yaml  tls.crt  tls.key</span><span class="term-cursor" aria-hidden="true"></span></code></pre>
</figure>

```bash
kubectl debug -it pod/payments-5d8f9 \
  --image=busybox:1.36 \
  --target=payments \
  --profile=general
```

Inside it you can:

- see the app's processes with `ps`,
- read its filesystem through `/proc/<pid>/root/` (the app's config, its temp files, mounted secrets),
- check its open sockets with `ss -tnp` or `netstat`,
- test connectivity from exactly the same network identity as the app.

```bash
ps aux
ls /proc/1/root/app/config
cat /proc/1/environ | tr '\0' '\n'   # careful: environment often contains secrets
```

Ephemeral containers can't be removed once added. They stop when you exit, and they disappear when the pod is replaced. That's fine for debugging, but it's a reason to get the change rolled out and the pod recycled afterwards.

## 2. A debug copy of the pod

If you need to change the pod, restart it with a different command, or use a different image, don't touch the original. Make a copy:

```bash
kubectl debug pod/payments-5d8f9 -it \
  --copy-to=payments-debug \
  --container=payments \
  --image=registry.example.com/payments:1.42-debug \
  --share-processes \
  -- sh
```

The copy has the same spec but isn't owned by the Deployment, so it won't be replaced. By default `kubectl debug` drops the pod's labels (`--keep-labels=false`), so the copy isn't behind the Service either. If you keep the labels, it **will** receive real traffic. When that's what I want, I do it on purpose, as described in [isolating traffic to a single pod](/devlog/isolating-traffic-to-a-single-pod).

## 3. The node

When the problem is below the pod (kubelet, container runtime, disk, conntrack), debug the node:

```bash
kubectl debug node/aks-nodepool1-123 -it --image=ubuntu
chroot /host
crictl ps
journalctl -u kubelet --since "15 min ago"
```

Delete the debug pod afterwards. It runs with host namespaces, so leaving it behind is a security risk.

## Attaching a real debugger

Sometimes logs and `ps` aren't enough and you need breakpoints. The pattern is the same for every runtime: start a debug server inside the pod, keep it bound to localhost, and reach it with `kubectl port-forward`.

```bash
kubectl port-forward pod/payments-debug 2345:2345
```

Never expose a debug port with a Service or bind it to `0.0.0.0` on a pod that receives traffic. A debugger is remote code execution by design.

### Go: Delve

```bash
# in the debug container, sharing the process namespace
dlv attach $(pidof payments) --headless --listen=127.0.0.1:2345 --api-version=2
```

Attaching needs `ptrace`, which needs the `SYS_PTRACE` capability. `--profile=general` adds it to the ephemeral container. I wrote a whole post about [SYS_PTRACE and why it's restricted](/devlog/sys-ptrace).

### .NET

The `dotnet-dump`, `dotnet-trace` and `dotnet-counters` tools talk to the runtime over a diagnostic socket in `/tmp`. Run them from a sidecar or ephemeral container that can see the app's `/tmp` (shared process namespace plus `/proc/<pid>/root/tmp` works, or an `emptyDir` mounted at `/tmp` in both containers).

```bash
dotnet-counters monitor -p 1
dotnet-dump collect -p 1 -o /tmp/payments.dmp
```

A memory dump of a production process contains whatever was in memory, including secrets and customer data. Handle it accordingly.

### Python: debugpy

Start the app under `debugpy` in a debug copy, never in the real Deployment:

```bash
python -m debugpy --listen 127.0.0.1:5678 --wait-for-client -m app
```

Then port-forward 5678 and attach from your IDE.

### Node.js

```bash
node --inspect=127.0.0.1:9229 server.js
```

Or send `SIGUSR1` to a running Node process: it starts the inspector on 127.0.0.1:9229 without a restart. Port-forward and open `chrome://inspect`.

### Java

The JVM debug agent has to be there at start-up:

```bash
JAVA_TOOL_OPTIONS="-agentlib:jdwp=transport=dt_socket,server=y,suspend=n,address=127.0.0.1:5005"
```

For live diagnostics without restarting, `jcmd` from a sidecar with a shared process namespace gives you thread dumps, heap info and JFR recordings.

## Rules I follow

- **Debug copies, not live pods**, whenever I need to change anything.
- **Localhost plus port-forward**, never exposed debug ports.
- **Time-box it.** A breakpoint in a live process pauses every request it handles.
- **Clean up**: delete debug copies and node debug pods, and roll the Deployment if I added ephemeral containers.
- **Tell people.** I post in the team channel when I'm attaching a debugger to anything that serves traffic.

## The short version

- `kubectl debug --target` for looking around a distroless pod.
- `--copy-to` when you need to change things, minus the Service labels.
- `kubectl debug node/` when the problem is below the pod.
- Debuggers listen on 127.0.0.1 and you reach them with port-forward. Attaching needs `SYS_PTRACE`.
