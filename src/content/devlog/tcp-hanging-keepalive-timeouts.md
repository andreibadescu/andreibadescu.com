---
title: 'TCP hanging, and why keepalive and timeouts exist'
description: 'A TCP connection can be dead for hours while both sides think it is fine. Half-open connections, idle timeouts in load balancers and NAT, kernel defaults, and the settings I always change.'
date: 2026-07-25
tags: ['Networking', 'Linux', 'Reliability']
quiz:
  - q: "Why can a TCP connection hang for hours?"
    options:
      - "A middlebox silently dropped the flow; neither side was told"
      - "Slow disks"
      - "DNS"
      - "TCP has a 2-hour timeout"
    answer: 0
    why: "No FIN or RST arrives, so both ends think it's still established."
  - q: "On Linux, when does the first keepalive probe go out by default?"
    options:
      - "After 2 hours, and only if the socket enabled keepalive"
      - "After 4 minutes"
      - "After 60 seconds"
      - "Never"
    answer: 0
    why: "tcp_keepalive_time defaults to 7200 s, and keepalive is off unless the app turns it on."
  - q: "What's often better than kernel keepalive?"
    options:
      - "Application heartbeats and timeouts on every call"
      - "Disabling Nagle"
      - "UDP"
      - "Larger buffers"
    answer: 0
    why: "Protocol heartbeats (AMQP, HTTP/2 PING) and timeouts detect dead peers at the app level."
---

A service stops processing messages. No errors, no crash, CPU flat. Restart it and everything works again. A week later, same thing.

I've debugged this pattern enough times to have a reflex now: **a TCP connection died silently, and nothing was configured to notice.**

## TCP doesn't know the other side is gone

TCP only finds out a connection is broken when it tries to send something and doesn't get an acknowledgement. If neither side sends anything, a connection can stay "ESTABLISHED" forever, even if:

- the peer crashed or was powered off without sending FIN or RST,
- a load balancer, firewall or NAT gateway dropped the flow because it was idle,
- the network path changed and packets are going nowhere.

This is a **half-open connection**. Your side thinks it's connected. The other side has no idea who you are. A consumer blocked in `recv()` on a half-open connection will wait until the heat death of the universe.

## Middleboxes forget idle connections

Every stateful device between client and server keeps a table of flows, and drops entries that are idle for too long:

<!-- explainer:tcp-keepalive -->
<figure class="explainer" data-explainer aria-label="Explainer: a load balancer silently forgets an idle TCP connection, leaving both ends hanging, and how keepalive probes prevent or detect it">
<div class="ex-stage">
<svg viewBox="0 0 800 380" role="img" aria-label="A consumer and a broker connected through a load balancer whose flow table entry expires after four idle minutes">
<defs><path id="tk-f" d="M128,150 L672,150"/><path id="tk-b" d="M672,150 L128,150"/></defs>
<line x1="128" y1="150" x2="300" y2="150" stroke="#c3cde0" stroke-width="2.5"/><line x1="500" y1="150" x2="672" y2="150" stroke="#c3cde0" stroke-width="2.5"/>
<image data-href="/devlog/icons/k8s/pod.svg" x="70" y="122" width="56" height="56"/><image data-href="/devlog/icons/k8s/pod.svg" x="674" y="122" width="56" height="56"/>
<g font-size="11" font-family="IBM Plex Mono, monospace" text-anchor="middle">
<text x="98" y="102" fill="#1a7f37" data-to="5">ESTABLISHED</text><text x="702" y="102" fill="#1a7f37" data-to="5">ESTABLISHED</text>
<text x="98" y="102" fill="#1a7f37" data-from="6">reconnecting</text><text x="702" y="102" fill="#9aa6bb" data-from="6">(restarted)</text>
</g>
<g fill="#2854d8" data-to="1"><circle r="5"><animateMotion dur="1.6s" repeatCount="indefinite"><mpath href="#tk-f"/></animateMotion></circle><circle r="5"><animateMotion dur="1.6s" begin="-0.8s" repeatCount="indefinite"><mpath href="#tk-b"/></animateMotion></circle></g>
<g data-from="2" data-to="2"><rect x="300" y="222" width="200" height="10" rx="4" fill="#f1f3f7"/><rect class="ex-grow" x="300" y="222" width="200" height="10" rx="4" fill="#d4a72c"/><text x="400" y="252" text-anchor="middle" font-size="11" fill="#626c7d">silence… the idle timer runs to 4 minutes</text></g>
<g data-from="3" data-to="4"><text x="400" y="88" text-anchor="middle" font-size="12" font-weight="600" fill="#cf222e">no FIN, no RST: nobody is told</text></g>
<g data-from="4" data-to="4"><circle r="5" fill="#cf222e"><animateMotion dur="2.4s" repeatCount="indefinite" path="M672,150 L500,150"/></circle><text x="560" y="230" text-anchor="middle" font-size="11" fill="#cf222e" font-family="IBM Plex Mono, monospace">message dropped</text><text x="98" y="230" text-anchor="middle" font-size="11" fill="#cf222e" font-family="IBM Plex Mono, monospace">recv() waits… for hours</text></g>
<g data-from="5" data-to="5"><circle r="3.5" fill="#1a7f37"><animateMotion dur="3s" repeatCount="indefinite"><mpath href="#tk-f"/></animateMotion></circle><circle r="3.5" fill="#1a7f37"><animateMotion dur="3s" begin="-1.5s" repeatCount="indefinite"><mpath href="#tk-b"/></animateMotion></circle><text x="400" y="240" text-anchor="middle" font-size="11" fill="#116329" font-family="IBM Plex Mono, monospace">keepalive probe every 60s · ACK</text></g>
<g data-from="6"><circle r="3.5" fill="#cf222e"><animateMotion dur="1.8s" repeatCount="indefinite" path="M128,150 L560,150"/></circle><text x="400" y="240" text-anchor="middle" font-size="11" fill="#cf222e" font-family="IBM Plex Mono, monospace">probe 1 … 2 … 3: no ACK → socket closed</text><text x="98" y="230" text-anchor="middle" font-size="11" fill="#116329" font-family="IBM Plex Mono, monospace">error → reconnect</text></g>
<g font-size="11" fill="#626c7d" font-family="IBM Plex Mono, monospace"><text x="40" y="320">Linux defaults: keepalive OFF per socket · first probe after 2h · Azure LB idle timeout 4 min</text><text x="40" y="344">Fix: SO_KEEPALIVE with TCP_KEEPIDLE=60s, or protocol heartbeats (AMQP, MQTT, HTTP/2 PING)</text></g>
<rect x="300" y="104" width="200" height="92" rx="12" fill="#ffffff" stroke="#9aa6bb" stroke-width="1.5"/>
<g font-size="13" font-weight="600" fill="#171d2b" text-anchor="middle"><text x="98" y="198">consumer</text><text x="702" y="198">broker</text><text x="400" y="126">Load balancer</text></g>
<g font-size="10.5" font-family="IBM Plex Mono, monospace" text-anchor="middle">
<text x="400" y="150" fill="#171d2b" data-to="2">10.0.1.7 ↔ 10.0.4.2:5672</text>
<text x="400" y="150" fill="#cf222e" text-decoration="line-through" data-from="3" data-to="4">10.0.1.7 ↔ 10.0.4.2:5672</text>
<text x="400" y="150" fill="#1a7f37" data-from="5">10.0.1.7 ↔ 10.0.4.2:5672</text>
<text x="400" y="172" fill="#626c7d" data-to="1">idle 0s</text>
<text x="400" y="172" fill="#9a6700" data-from="2" data-to="2">idle 3m59s…</text>
<text x="400" y="172" fill="#cf222e" data-from="3" data-to="4">entry expired, dropped</text>
<text x="400" y="172" fill="#1a7f37" data-from="5" data-to="5">idle reset every 60s</text>
<text x="400" y="172" fill="#cf222e" data-from="6">peer gone: 3 probes lost</text>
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
<li value="1" data-duration="4000"><b>A healthy connection.</b> Every hop keeps state for the flow, including the load balancer's flow table.</li>
<li value="2" data-duration="5000"><b>Then it goes quiet.</b> No messages for a few minutes, so the load balancer's idle timer keeps running.</li>
<li value="3" data-duration="5000"><b>After 4 minutes, the load balancer forgets the flow</b>, silently. Both ends still think the connection is ESTABLISHED.</li>
<li value="4" data-duration="5500"><b>The next message disappears.</b> The broker's packet hits a load balancer that no longer knows the flow; the consumer blocks in <code>recv()</code> for hours.</li>
<li value="5" data-duration="5500"><b>With keepalive every 60 seconds</b>, a tiny probe crosses the path before the idle timer expires, so every middlebox keeps the entry alive.</li>
<li value="6" data-duration="5500"><b>And if the peer really is gone,</b> unanswered probes make the kernel close the socket. The app gets an error and reconnects, instead of hanging.</li>
</ol>
</figure>
<!-- /explainer:tcp-keepalive -->

- **Azure Load Balancer**: 4 minutes idle by default (configurable).
- **AWS Network Load Balancer**: 350 seconds for TCP by default (configurable).
- **NAT gateways and firewalls**: anything from a few minutes to hours.
- **conntrack** on Linux nodes: kube-proxy sets the established-connection timeout, usually 24 hours.

When the entry is gone, the next packet on that connection is either dropped silently or answered with a RST. Silent drops are the worst: the sender retransmits, backing off, and only gives up much later.

## How long until the kernel notices?

The defaults are from a different era:

<!-- terminal:keepalive-ss -->
<figure class="video">
<div class="video-scroll"><video data-autoplay muted loop playsinline controls preload="none" width="1280" height="600" data-poster="/media/terminals/keepalive-ss.jpg" aria-label="Terminal recording: Recorded in my lab: two idle connections to Redis. Only the one with SO_KEEPALIVE has a keepalive timer (next probe in 50 seconds); the other would stay silent forever."><source src="/media/terminals/keepalive-ss.webm" type="video/webm"><source src="/media/terminals/keepalive-ss.mp4" type="video/mp4"></video></div>
<details class="transcript"><summary>Transcript</summary><pre><code>$ kubectl -n shop exec toolbox -- ss -tno '( dport = :6379 )'
State Recv-Q Send-Q Local Address:Port   Peer Address:Port
ESTAB 0      0       10.244.2.142:59232 10.96.214.168:6379
ESTAB 0      0       10.244.2.142:59246 10.96.214.168:6379 timer:(keepalive,50sec,0)</code></pre></details>
<figcaption>Recorded in my lab: two idle connections to Redis. Only the one with SO_KEEPALIVE has a keepalive timer (next probe in 50 seconds); the other would stay silent forever.</figcaption>
</figure>
<!-- /terminal:keepalive-ss -->

```console
$ sysctl net.ipv4.tcp_keepalive_time    # 7200  (2 hours before the first probe)
$ sysctl net.ipv4.tcp_keepalive_intvl   # 75    (seconds between probes)
$ sysctl net.ipv4.tcp_keepalive_probes  # 9     (failed probes before giving up)
$ sysctl net.ipv4.tcp_retries2          # 15    (retransmissions of unacked data, about 15 minutes)
$ sysctl net.ipv4.tcp_syn_retries       # 6     (SYN retries, about 2 minutes to fail a connect)
```

- An idle connection with keepalive **enabled** is declared dead after 2 hours + 9 × 75 seconds, about 2 hours 11 minutes.
- An idle connection **without** keepalive is never declared dead.
- A connection with unacknowledged data gives up after roughly 15 minutes of retransmissions.
- A connect to a black-holed address takes about two minutes to fail.

And keepalive is **off by default** for every socket. The application has to ask for it with `SO_KEEPALIVE`.

## Keepalive: make idle connections talk

TCP keepalive sends an empty probe after a period of silence. If the peer answers, the connection is alive and every middlebox on the path refreshes its idle timer. If it doesn't, the kernel closes the socket and the application gets an error it can handle.

You can set the timers per socket, which is what I do, because changing node sysctls affects everything:

```python
import socket
s = socket.create_connection(("broker", 5672))
s.setsockopt(socket.SOL_SOCKET, socket.SO_KEEPALIVE, 1)
s.setsockopt(socket.IPPROTO_TCP, socket.TCP_KEEPIDLE, 60)   # first probe after 60 s idle
s.setsockopt(socket.IPPROTO_TCP, socket.TCP_KEEPINTVL, 10)  # then every 10 s
s.setsockopt(socket.IPPROTO_TCP, socket.TCP_KEEPCNT, 3)     # dead after 3 misses
```

The rule: **keepalive idle time must be shorter than the shortest idle timeout on the path.** Behind an Azure LB with a 4-minute timeout, 60 seconds is a safe choice.

In Kubernetes you can also set `net.ipv4.tcp_keepalive_time` per pod through `securityContext.sysctls`; it's a namespaced sysctl, though your cluster may need to allow it.

## Application heartbeats are often better

Many protocols have their own heartbeat, and it's usually the better tool because it proves the **application** is alive, not just the kernel:

- AMQP heartbeats (RabbitMQ),
- MQTT keepalive,
- HTTP/2 PING frames and gRPC keepalive,
- WebSocket ping/pong.

Turn them on, and set the interval below the path's idle timeout. A RabbitMQ client with heartbeats disabled behind a 4-minute load balancer timeout is exactly the "stops processing after a quiet weekend" bug.

## Timeouts: never wait forever

Keepalive handles idle connections. Timeouts handle everything else. Every network call in my code has:

- a **connect timeout** (a few seconds, not the kernel's two minutes),
- a **read timeout** or overall request deadline,
- for long-lived streams, `TCP_USER_TIMEOUT`: the maximum time sent data can stay unacknowledged before the kernel kills the connection. It turns the ~15-minute retransmission phase into something like 30 seconds.

```python
s.setsockopt(socket.IPPROTO_TCP, socket.TCP_USER_TIMEOUT, 30_000)  # milliseconds
```

## How to spot it

```console
$ ss -tnoi state established '( dport = :5672 )'
```

`-o` shows timers. A socket with `timer:(keepalive,...)` has keepalive on. One with no timer and an old idle time is a candidate for a half-open connection. A socket stuck with `timer:(on,...)` and a growing retransmit count is talking to someone who isn't there. More on reading `ss` output in [ss vs lsof](/devlog/ss-vs-lsof).

A packet capture settles it: if the last thing on the wire is your retransmissions with no reply, or a RST from the load balancer after exactly its idle timeout, you have your answer. I covered captures in [Wireshark for Kubernetes](/devlog/wireshark-for-kubernetes).

## The short version

- TCP can't detect a dead peer on an idle connection by itself.
- Load balancers and NAT drop idle flows after minutes; kernel defaults take hours.
- Enable keepalive per socket, with an idle time below the shortest timeout on the path, or better, use protocol heartbeats.
- Connect timeouts, read deadlines and `TCP_USER_TIMEOUT` on everything.
