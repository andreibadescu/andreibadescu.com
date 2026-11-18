---
title: 'Why localhost doesn’t always resolve to 127.0.0.1'
description: 'localhost usually resolves to ::1 first. Why a sidecar calling "localhost" gets connection refused from a server on 127.0.0.1, what changed in Node.js, and the rule I follow for loopback addresses.'
date: 2026-11-07
tags: ['Networking', 'Linux', 'Debugging']
quiz:
  - q: "What does localhost usually resolve to first on modern systems?"
    options:
      - "::1"
      - "The pod IP"
      - "127.0.0.1"
      - "0.0.0.0"
    answer: 0
    why: "With IPv6 enabled, ::1 often comes first."
  - q: "A server binds 127.0.0.1 and the client connects to localhost. What can fail?"
    options:
      - "TLS fails"
      - "DNS times out"
      - "The client tries ::1 first and gets connection refused"
      - "Nothing"
    answer: 2
    why: "Good clients fall back to IPv4; many don't."
  - q: "What's the safest fix?"
    options:
      - "Disable IPv6 everywhere"
      - "Use an explicit address (127.0.0.1) or bind both families"
      - "Restart the pod"
      - "Use a Service"
    answer: 1
    why: "Be explicit on both sides."
---

A sidecar couldn't reach the app in the same pod. Same pod, same network namespace, the app was definitely listening. The sidecar was configured with `http://localhost:9090` and got **connection refused**. Change it to `http://127.0.0.1:9090` and it works.

Everyone assumes `localhost` means `127.0.0.1`. Very often, it doesn't.

## localhost has two addresses

Look at `/etc/hosts`. In a Kubernetes pod, the kubelet writes it, and it includes:

```text
127.0.0.1	localhost
::1	localhost ip6-localhost ip6-loopback
```

So `localhost` resolves to **both** the IPv4 loopback (`127.0.0.1`) and the IPv6 loopback (`::1`). Most Linux distributions do the same on hosts.

```console
$ getent ahosts localhost
::1             STREAM localhost
::1             DGRAM
::1             RAW
127.0.0.1       STREAM
127.0.0.1       DGRAM
127.0.0.1       RAW
```

When an application calls `getaddrinfo("localhost")`, it gets a list, sorted by the system's address selection rules (RFC 6724). Those rules **prefer IPv6** when it's available. So `::1` comes first.

## Where it breaks

Now combine that with a server that only listens on IPv4:

<figure class="flow" data-reveal aria-label="A client resolves localhost to ::1 first, gets connection refused, and only reaches the server on 127.0.0.1 if it falls back">
<div class="flow-row"><div class="flow-node">Client<small>http://localhost:9090</small></div><div class="flow-edge" aria-hidden="true"><i></i><em>resolve</em></div><div class="flow-col"><div class="flow-node is-dashed">::1<small>tried first · refused</small></div><div class="flow-node">127.0.0.1<small>fallback · works</small></div></div><div class="flow-edge" aria-hidden="true"><i></i></div><div class="flow-node is-accent">Server<small>listens on 127.0.0.1 only</small></div></div>
<figcaption>Good clients fall back to IPv4. Many don&#x27;t.</figcaption>
</figure>

```console
$ ss -ltn
State  Recv-Q Send-Q  Local Address:Port
LISTEN 0      4096    127.0.0.1:9090
```

A client connects to `localhost:9090`, tries `::1` first, and nothing listens on `[::1]:9090`. Connection refused.

What happens next depends on the client:

- **Good clients** try the next address (`127.0.0.1`) and succeed, maybe after a tiny delay. Many implement "Happy Eyeballs" (RFC 8305), racing IPv6 and IPv4.
- **Other clients** take the first address, fail, and report the error.

The reverse also happens: a server configured to bind to `localhost` may end up listening only on `::1`, and IPv4-only clients connecting to `127.0.0.1` fail.

## The Node.js story

This became famous with Node.js 17. Before that, Node reordered DNS results to put IPv4 first. Node 17 started returning addresses in the order the system gives them (`verbatim`), which meant `localhost` became `::1` first. Suddenly, local development setups everywhere broke: Node clients connecting to databases, mocks and dev servers that listened on `127.0.0.1` got `ECONNREFUSED ::1`.

Later Node versions added Happy-Eyeballs-style fallback (`autoSelectFamily`) on by default, which hides most of it. But every language, library and tool makes its own choice, and you can't assume they all fall back.

## It gets weirder when IPv6 is disabled

Some nodes and containers have IPv6 disabled at the kernel level. Then `::1` may not even exist on the loopback interface, but `/etc/hosts` still lists it. A client trying `::1` gets "cannot assign requested address" or "network unreachable" instead of "connection refused", and some libraries treat that as fatal rather than moving to the next address.

## DNS is usually not the problem

People sometimes suspect cluster DNS, because pods have search domains and `ndots:5` in `/etc/resolv.conf`. But resolvers check `/etc/hosts` first (that's the `files` entry in `/etc/nsswitch.conf`, and musl does it too), so `localhost` never reaches CoreDNS in a normal pod. The issue is the **two addresses** and their order, not DNS.

## How to check

```console
$ getent ahosts localhost             # what does this container resolve localhost to, and in what order?
$ ss -ltnp                            # what does the server actually listen on: 127.0.0.1, ::1, 0.0.0.0, [::]?
$ curl -4 http://localhost:9090/      # force IPv4
$ curl -6 http://localhost:9090/      # force IPv6
```

<!-- terminal:localhost-v6 -->
<figure class="video">
<div class="video-scroll"><video data-autoplay muted loop playsinline controls preload="none" width="1280" height="720" data-poster="/media/terminals/localhost-v6.jpg" aria-label="Terminal recording: Recorded in my lab: localhost resolves to ::1 first. A server bound to 127.0.0.1 refuses curl -6 and answers curl -4 with 200."><source src="/media/terminals/localhost-v6.webm" type="video/webm"><source src="/media/terminals/localhost-v6.mp4" type="video/mp4"></video></div>
<details class="transcript"><summary>Transcript</summary><pre><code>$ kubectl -n shop exec toolbox -- getent ahosts localhost
::1             STREAM localhost
::1             DGRAM  localhost
127.0.0.1       STREAM localhost
127.0.0.1       DGRAM  localhost
$ kubectl -n shop exec toolbox -- curl -6 -sS -m 3 http://localhost:9090/ -o /dev/null
curl: (7) Failed to connect to localhost:9090 after 0 ms: Could not connect to
server
command terminated with exit code 7
$ kubectl -n shop exec toolbox -- curl -4 -sS -m 3 http://localhost:9090/ -o /dev/null -w '%{http_code}\n'
200</code></pre></details>
<figcaption>Recorded in my lab: localhost resolves to ::1 first. A server bound to 127.0.0.1 refuses curl -6 and answers curl -4 with 200.</figcaption>
</figure>
<!-- /terminal:localhost-v6 -->

If `-4` works and `-6` fails, you've found it. More on reading `ss` output in [ss vs lsof](/devlog/ss-vs-lsof).

## The rule I follow

- **Clients: use the literal address.** For loopback connections in config files, sidecar settings and health checks, write `127.0.0.1` (or `::1` if you mean it). Never `localhost`. It removes a whole class of "works on my machine" bugs.
- **Servers: be explicit about what you bind.** `127.0.0.1` for things only the pod itself should reach (admin endpoints, metrics for a local sidecar). `0.0.0.0` (IPv4) or `::` (dual-stack on most systems) for things other pods must reach. Not `localhost`.
- **Remember that `localhost` is pod-wide in Kubernetes.** All containers in a pod share the network namespace, so a sidecar can reach the app on `127.0.0.1`, but other pods can't. That's also why `kubectl port-forward` can reach a server bound to `127.0.0.1` when nothing else can ([isolating traffic to a single pod](/devlog/isolating-traffic-to-a-single-pod)).

## The short version

- `localhost` usually resolves to `::1` and `127.0.0.1`, IPv6 first.
- A client trying `::1` against a server listening only on `127.0.0.1` gets connection refused, unless it falls back.
- Node.js 17 made this famous; other runtimes have their own behaviour.
- Use `127.0.0.1` explicitly in client config; bind servers to explicit addresses.
