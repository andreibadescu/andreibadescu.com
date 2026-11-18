---
title: 'Graceful termination in Kubernetes: why your rolling updates drop requests'
description: 'The race between endpoint removal and SIGTERM, preStop sleep, handling signals as PID 1, draining connections and consumers, and the grace period maths.'
date: 2026-10-13
tags: ['Kubernetes', 'Reliability', 'Delivery']
quiz:
  - q: "Why do requests fail during rollouts without a preStop hook?"
    options:
      - "DNS caching"
      - "Readiness probes"
      - "Pods start slowly"
      - "SIGTERM arrives before every proxy has removed the pod's endpoint"
    answer: 3
    why: "Endpoint removal and SIGTERM start at the same time; the network is slower."
  - q: "What does a short preStop sleep buy you?"
    options:
      - "Faster shutdown"
      - "More replicas"
      - "Time for the endpoint to disappear before the app stops"
      - "Longer grace period"
    answer: 2
    why: "The pod keeps serving while traffic drains away, then gets SIGTERM."
  - q: "What happens when terminationGracePeriodSeconds runs out?"
    options:
      - "The node drains"
      - "Nothing"
      - "The pod restarts"
      - "The kubelet sends SIGKILL"
    answer: 3
    why: "After the grace period, the process is killed."
---

Every team eventually notices the same thing: during a rolling update, a handful of requests fail. A few 502s from the ingress, a couple of "connection reset" errors in a client. Nothing dramatic, so it gets ignored, until a customer's integration retries badly and it becomes a ticket.

It's almost never the new version. It's the **old pods shutting down badly**.

## What happens when a pod is deleted

When a pod is deleted (rolling update, scale-down, node drain), the API server marks it as terminating. Then **two things happen in parallel**, and that's the whole problem:

<!-- explainer:graceful-termination -->
<figure class="explainer" data-explainer aria-label="Explainer: why pods drop requests during a rolling update, and how a preStop sleep fixes it">
<div class="ex-stage">
<svg viewBox="0 0 800 420" role="img" aria-label="Clients send requests through a Service to an old pod and a new pod, while two timelines show endpoint removal and the kubelet's shutdown sequence">
<defs><path id="gt-a" d="M96,178 L286,178 L540,98"/><path id="gt-b" d="M96,178 L286,178 L540,268"/></defs>
<g stroke="#c3cde0" stroke-width="2.5" fill="none" stroke-linecap="round">
<line x1="96" y1="178" x2="230" y2="178"/>
<line x1="286" y1="178" x2="540" y2="268"/>
<line x1="286" y1="178" x2="540" y2="98" data-to="3"/>
<line x1="286" y1="178" x2="540" y2="98" stroke-dasharray="6 7" data-from="5" data-to="5"/>
</g>
<image data-href="/devlog/icons/k8s/user.svg" x="40" y="150" width="56" height="56"/>
<image data-href="/devlog/icons/k8s/svc.svg" x="230" y="150" width="56" height="56"/>
<image data-href="/devlog/icons/k8s/pod.svg" x="540" y="70" width="56" height="56"/>
<image data-href="/devlog/icons/k8s/pod.svg" x="540" y="240" width="56" height="56"/>
<g font-size="13" font-weight="600" fill="#171d2b" text-anchor="middle">
<text x="68" y="226">Clients</text><text x="258" y="226">Service</text><text x="568" y="146">pod v1</text><text x="568" y="316">pod v2</text>
</g>
<g font-size="12" font-family="IBM Plex Mono, monospace">
<text x="610" y="96" fill="#1a7f37" data-to="1">Ready</text>
<text x="610" y="96" fill="#9a6700" data-from="2" data-to="2">Terminating</text>
<text x="610" y="96" fill="#cf222e" data-from="3" data-to="4">SIGTERM → exited</text>
<text x="610" y="96" fill="#9a6700" data-from="5" data-to="5">preStop: sleep 10s</text>
<text x="610" y="96" fill="#1a7f37" data-from="6">exited 0, drained</text>
<text x="610" y="270" fill="#1a7f37">Ready</text>
</g>
<g fill="#2854d8">
<circle r="5"><animateMotion dur="1.8s" repeatCount="indefinite"><mpath href="#gt-b"/></animateMotion></circle>
<circle r="5"><animateMotion dur="1.8s" begin="-0.9s" repeatCount="indefinite"><mpath href="#gt-b"/></animateMotion></circle>
</g>
<g fill="#2854d8" data-to="2">
<circle r="5"><animateMotion dur="1.8s" begin="-0.45s" repeatCount="indefinite"><mpath href="#gt-a"/></animateMotion></circle>
<circle r="5"><animateMotion dur="1.8s" begin="-1.35s" repeatCount="indefinite"><mpath href="#gt-a"/></animateMotion></circle>
</g>
<g data-from="3" data-to="3">
<g fill="#cf222e"><circle r="5"><animateMotion dur="1.8s" begin="-0.45s" repeatCount="indefinite"><mpath href="#gt-a"/></animateMotion></circle><circle r="5"><animateMotion dur="1.8s" begin="-1.35s" repeatCount="indefinite"><mpath href="#gt-a"/></animateMotion></circle></g>
<text x="508" y="86" font-size="26" font-weight="700" fill="#cf222e">✕</text>
<text x="330" y="84" font-size="12" fill="#cf222e" font-family="IBM Plex Mono, monospace">502 connection refused</text>
</g>
<g fill="#1a7f37" data-from="5" data-to="5"><circle r="5"><animateMotion dur="1.8s" begin="-0.45s" repeatCount="indefinite"><mpath href="#gt-a"/></animateMotion></circle><circle r="5"><animateMotion dur="1.8s" begin="-1.35s" repeatCount="indefinite"><mpath href="#gt-a"/></animateMotion></circle></g>
<g data-from="4" data-to="4"><rect x="330" y="30" width="190" height="30" rx="8" fill="#ffebe9" stroke="#cf222e"/><text x="425" y="50" text-anchor="middle" font-size="12" font-weight="600" fill="#82071e">37 requests already failed</text></g>
<g data-from="6"><rect x="330" y="30" width="190" height="30" rx="8" fill="#dafbe1" stroke="#1a7f37"/><text x="425" y="50" text-anchor="middle" font-size="12" font-weight="600" fill="#116329">0 failed requests</text></g>
<g font-size="11" fill="#626c7d" font-family="IBM Plex Mono, monospace">
<line x1="40" y1="332" x2="760" y2="332" stroke="#e2e6ed"/>
<text x="180" y="326">0s delete</text><text x="430" y="326">10s</text><text x="700" y="326">30s grace</text>
</g>
<g data-from="2">
<text x="40" y="358" font-size="12" font-weight="600" fill="#171d2b">A · network</text>
<text x="40" y="392" font-size="12" font-weight="600" fill="#171d2b">B · kubelet</text>
<rect class="ex-grow" x="180" y="346" width="90" height="16" rx="5" fill="#bcd0fb"/>
<text x="280" y="358" font-size="11" fill="#626c7d">endpoints removed everywhere after a few seconds</text>
</g>
<g data-from="2" data-to="4"><rect x="180" y="380" width="8" height="16" rx="2" fill="#cf222e"/><text x="196" y="392" font-size="11" fill="#cf222e">SIGTERM at 0s, before the network caught up</text></g>
<g data-from="5"><rect class="ex-grow" x="180" y="380" width="250" height="16" rx="5" fill="#ffe8b3"/><rect x="430" y="380" width="8" height="16" rx="2" fill="#1a7f37"/><text x="446" y="392" font-size="11" fill="#116329">preStop 10s, then SIGTERM: no traffic left</text></g>
</svg>
</div>
<div class="ex-bar" data-print-hide>
<button type="button" class="ex-btn" data-ex="prev" aria-label="Previous step">‹</button>
<button type="button" class="ex-btn ex-play" data-ex="play" aria-label="Play" aria-pressed="false"><span class="i-play">▶</span><span class="i-pause">❚❚</span></button>
<button type="button" class="ex-btn" data-ex="next" aria-label="Next step">›</button>
<div class="ex-progress" aria-hidden="true"><span></span><span></span><span></span><span></span><span></span><span></span></div>
</div>
<ol class="ex-steps">
<li value="1" data-duration="4000"><b>Normal traffic.</b> The Service spreads requests across both pods.</li>
<li value="2" data-duration="5000"><b>The pod is deleted, and two things start at once.</b> (A) the network starts removing the pod's endpoint from every node and proxy; (B) the kubelet starts shutting the pod down.</li>
<li value="3" data-duration="5500"><b>Without a preStop hook, B wins the race.</b> The kubelet sends SIGTERM immediately, the app exits, and requests that are still routed to it fail.</li>
<li value="4" data-duration="5000"><b>The network catches up, too late.</b> Seconds later the endpoint is gone everywhere, but clients have already seen errors.</li>
<li value="5" data-duration="6000"><b>With <code>preStop: sleep 10s</code>, the pod keeps serving</b> while the endpoint disappears from the network. SIGTERM only arrives once no new traffic is coming.</li>
<li value="6" data-duration="5000"><b>Clean exit.</b> The app finishes in-flight requests and exits 0. Zero failed requests during the rollout.</li>
</ol>
</figure>
<!-- /explainer:graceful-termination -->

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

Run a load generator (`hey`, `k6`, `vegeta`) against the Service, roll the Deployment a few times, and count non-2xx responses. The target is zero. Then do the same while draining a node. It takes ten minutes and finds these problems before customers do.

## The short version

- Endpoint removal and SIGTERM happen in parallel; without a delay, pods die while still receiving traffic.
- `preStop: sleep` for a few seconds, then handle SIGTERM: stop accepting, finish, close keep-alives, exit.
- Make sure PID 1 gets the signal: exec-form CMD, `exec` in scripts, or tini.
- Grace period ≥ preStop + longest work + margin. Test with a load generator during a rollout.
