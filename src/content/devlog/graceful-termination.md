---
title: 'Graceful termination in Kubernetes: why your rolling updates drop requests'
description: 'The race between endpoint removal and SIGTERM, preStop sleep, handling signals as PID 1, draining connections and consumers, and the grace period maths.'
date: 2026-10-13
tags: ['Kubernetes', 'Reliability', 'Delivery']
---

Every team eventually notices the same thing: during a rolling update, a handful of requests fail. A few 502s from the ingress, a couple of "connection reset" errors in a client. Nothing dramatic, so it gets ignored, until a customer's integration retries badly and it becomes a ticket.

It's almost never the new version. It's the **old pods shutting down badly**.

## What happens when a pod is deleted

When a pod is deleted (rolling update, scale-down, node drain), the API server marks it as terminating. Then **two things happen in parallel**, and that's the whole problem:

<figure class="flow" data-reveal aria-label="Two parallel paths start when a pod is deleted: the network removes the endpoint while the kubelet runs preStop, sends SIGTERM and finally SIGKILL">
<div class="flow-row"><div class="flow-node is-accent">Pod deleted<small>deletionTimestamp set</small></div><div class="flow-edge" aria-hidden="true"><i></i><em>A</em></div><div class="flow-node">EndpointSlice<small>endpoint terminating</small></div><div class="flow-edge" aria-hidden="true"><i></i></div><div class="flow-node">kube-proxy · gateways<small>rules updated</small></div><div class="flow-edge" aria-hidden="true"><i></i></div><div class="flow-node">Cloud LB<small>next health check</small></div></div>
<div class="flow-row"><div class="flow-node is-accent">Pod deleted<small>same moment</small></div><div class="flow-edge" aria-hidden="true"><i></i><em>B</em></div><div class="flow-node">preStop<small>sleep 10s</small></div><div class="flow-edge" aria-hidden="true"><i></i></div><div class="flow-node">SIGTERM<small>stop accepting, drain</small></div><div class="flow-edge" aria-hidden="true"><i></i></div><div class="flow-node is-dashed">SIGKILL<small>after grace period</small></div></div>
<figcaption>Path A takes seconds; path B starts immediately. The preStop sleep gives path A time to finish.</figcaption>
</figure>

**Path A, the network:**

1. The EndpointSlice controller marks the pod's endpoint as not ready (terminating).
2. kube-proxy (or your eBPF datapath) on every node updates its rules.
3. Ingress controllers and Gateway implementations update their upstream lists.
4. External load balancers notice on their next health check.

**Path B, the kubelet:**

1. Runs the `preStop` hook, if there is one.
2. Sends `SIGTERM` to PID 1 of each container.
3. Waits until `terminationGracePeriodSeconds` (default 30) has passed since the start of termination.
4. Sends `SIGKILL` to whatever is left.

Path A takes time: seconds across a big cluster, longer through a cloud load balancer. Path B starts immediately. If your app exits on SIGTERM straight away, it's gone while parts of the network still send it new connections. Those are your 502s.

## Fix 1: wait before shutting down

Give the network time to stop sending traffic before the app stops accepting it. The `preStop` hook runs **before** SIGTERM:

```yaml
spec:
  terminationGracePeriodSeconds: 45
  containers:
    - name: api
      lifecycle:
        preStop:
          sleep:
            seconds: 10
```

The native `sleep` action is stable since Kubernetes 1.34. On older clusters, people used `exec: { command: ["sleep", "10"] }`, which needs a `sleep` binary in the image (distroless images don't have one).

How long? Longer than it takes your slowest traffic source to stop: a few seconds for in-cluster Services, more for ingress proxies, and longer than the health check interval times the failure threshold for pods behind a cloud load balancer with `externalTrafficPolicy: Local`.

## Fix 2: handle SIGTERM properly

After the sleep, the app gets SIGTERM. It should:

1. **Stop accepting new connections** (close the listener).
2. **Finish in-flight requests**.
3. **Close idle keep-alive connections**, telling clients to reconnect elsewhere (`Connection: close` on HTTP/1.1, GOAWAY on HTTP/2 and gRPC).
4. For workers and consumers: **stop fetching new messages**, finish or nack the current ones so they're redelivered, then close the connection to the broker.
5. Flush logs, metrics and buffers, then exit 0.

In Go, `http.Server.Shutdown` does steps 1 to 3:

```go
srv := &http.Server{Addr: ":8080", Handler: mux}
go srv.ListenAndServe()

stop := make(chan os.Signal, 1)
signal.Notify(stop, syscall.SIGTERM, os.Interrupt)
<-stop

ctx, cancel := context.WithTimeout(context.Background(), 25*time.Second)
defer cancel()
_ = srv.Shutdown(ctx) // stops accepting, waits for in-flight requests
```

Most frameworks have an equivalent (ASP.NET Core's host shutdown timeout, Spring Boot's `server.shutdown=graceful`, Node's `server.close()`).

## Fix 3: make sure the signal arrives at all

A surprising number of apps never receive SIGTERM, then get SIGKILLed 30 seconds later. The usual causes:

- **Shell form in the Dockerfile**: `CMD npm start` runs `/bin/sh -c "npm start"`. The shell is PID 1 and doesn't forward signals to its child. Use the exec form: `CMD ["node", "server.js"]`.
- **Wrapper scripts**: an `entrypoint.sh` that ends with `node server.js` instead of `exec node server.js`. Without `exec`, the script stays PID 1 and swallows the signal.
- **npm or other launchers** in between, which don't always pass signals on.
- **PID 1 semantics**: the kernel doesn't apply default signal actions to PID 1 in a namespace. If your process has no SIGTERM handler, SIGTERM does **nothing**. A tiny init like `tini` (or Docker's `--init`) forwards signals and reaps zombies.

Quick test: `kubectl delete pod` and watch how long it takes. Exactly the grace period means your app ignored SIGTERM.

## The grace period maths

`terminationGracePeriodSeconds` covers **everything**: preStop plus shutdown. With a 10-second preStop sleep and a 25-second shutdown timeout, 30 seconds isn't enough. I use:

```text
grace period ≥ preStop sleep + longest request or message + a few seconds of margin
```

Long-running workers (video processing, big batch messages) may need minutes. Better to make the work interruptible than to set a huge grace period that slows down every rollout and node drain.

## A few related details

- **Readiness probes don't need to fail** during shutdown for traffic to stop; endpoint removal starts at deletion. Failing readiness on SIGTERM doesn't hurt, though.
- **Terminating endpoints**: if a Service has no ready endpoints at all, kube-proxy can still send traffic to endpoints that are terminating but still serving, rather than dropping it. That's a safety net, not a strategy.
- **Native sidecars** (init containers with `restartPolicy: Always`, stable since 1.33) are stopped **after** the main containers, so a proxy or log shipper sidecar outlives the app during shutdown. With the old pattern of regular sidecar containers, they could die first.
- **PodDisruptionBudgets** decide how many pods can be terminating at once during drains. See [PodDisruptionBudget](/devlog/poddisruptionbudget).
- Long-lived connections need extra care: closing them deliberately is also how you [spread load across new pods](/devlog/distributing-load-by-killing-connections).

## How I test it

The metric to watch is the error side of your SLI; see [SRE without the buzzwords](/devlog/sre-slos-error-budgets-and-incidents) for why every dropped request counts against the error budget.

<figure class="term" data-reveal aria-label="Terminal: hey during a rollout">
<div class="term-bar" aria-hidden="true"><span></span><span></span><span></span><b>hey during a rollout</b></div>
<pre><code><span class="tl c"><i>$</i> hey -z 120s -c 50 http://api.shop.svc/api/orders   # meanwhile: kubectl rollout restart deploy/api</span>
<span class="tl o">Status code distribution:</span>
<span class="tl o">  [200] 182340 responses</span>
<span class="tl o">  <span class="err">[502] 37 responses</span></span>
<span class="tl o">Error distribution:</span>
<span class="tl o">  <span class="err">[12] Get "http://api.shop.svc/api/orders": read: connection reset by peer</span></span><span class="term-cursor" aria-hidden="true"></span></code></pre>
<figcaption>Before the fix: 49 failed requests in one rollout. After preStop and proper SIGTERM handling: zero.</figcaption>
</figure>


Run a load generator (`hey`, `k6`, `vegeta`) against the Service, roll the Deployment a few times, and count non-2xx responses. The target is zero. Then do the same while draining a node. It takes ten minutes and finds these problems before customers do.

## The short version

- Endpoint removal and SIGTERM happen in parallel; without a delay, pods die while still receiving traffic.
- `preStop: sleep` for a few seconds, then handle SIGTERM: stop accepting, finish, close keep-alives, exit.
- Make sure PID 1 gets the signal: exec-form CMD, `exec` in scripts, or tini.
- Grace period ≥ preStop + longest work + margin. Test with a load generator during a rollout.
