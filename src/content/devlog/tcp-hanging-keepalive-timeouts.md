---
title: 'TCP hanging, and why keepalive and timeouts exist'
description: 'A TCP connection can be dead for hours while both sides think it is fine. Half-open connections, idle timeouts in load balancers and NAT, kernel defaults, and the settings I always change.'
date: 2026-07-25
tags: ['Networking', 'Linux', 'Reliability']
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

<figure class="flow" data-reveal aria-label="A client and server are connected through a load balancer that silently drops the flow after four idle minutes, leaving both sides with a half-open connection">
<div class="flow-row"><div class="flow-node">Client<small>thinks: ESTABLISHED</small></div><div class="flow-edge" aria-hidden="true"><i></i><em>idle</em></div><div class="flow-node is-accent">Load balancer<small>idle timeout 4 min</small></div><div class="flow-edge" aria-hidden="true"><i></i><em>dropped</em></div><div class="flow-node is-dashed">Server<small>forgot the flow</small></div></div>
<figcaption>Nobody sent a FIN or RST, so neither side knows the connection is gone.</figcaption>
</figure>

- **Azure Load Balancer**: 4 minutes idle by default (configurable).
- **AWS Network Load Balancer**: 350 seconds for TCP by default (configurable).
- **NAT gateways and firewalls**: anything from a few minutes to hours.
- **conntrack** on Linux nodes: kube-proxy sets the established-connection timeout, usually 24 hours.

When the entry is gone, the next packet on that connection is either dropped silently or answered with a RST. Silent drops are the worst: the sender retransmits, backing off, and only gives up much later.

## How long until the kernel notices?

The defaults are from a different era:

<figure class="term" data-reveal aria-label="Terminal: ss -tnoi">
<div class="term-bar" aria-hidden="true"><span></span><span></span><span></span><b>ss -tnoi</b></div>
<pre><code><span class="tl c"><i>$</i> ss -tnoi state established '( dport = :5672 )'</span>
<span class="tl o">Recv-Q Send-Q  Local Address:Port   Peer Address:Port</span>
<span class="tl o">0      0       10.244.2.31:48210    10.0.142.9:5672   <span class="ok">timer:(keepalive,41sec,0)</span></span>
<span class="tl o">         cubic rto:204 rtt:1.4/0.6 retrans:0/0</span>
<span class="tl o">0      2880    10.244.2.31:48230    10.0.142.9:5672   <span class="err">timer:(on,52sec,7)</span></span>
<span class="tl o">         cubic rto:61440 backoff:7 retrans:1/7 unacked:2</span><span class="term-cursor" aria-hidden="true"></span></code></pre>
<figcaption>The first connection has keepalive on. The second is retransmitting into the void: backoff 7, nobody answering.</figcaption>
</figure>

```bash
sysctl net.ipv4.tcp_keepalive_time    # 7200  (2 hours before the first probe)
sysctl net.ipv4.tcp_keepalive_intvl   # 75    (seconds between probes)
sysctl net.ipv4.tcp_keepalive_probes  # 9     (failed probes before giving up)
sysctl net.ipv4.tcp_retries2          # 15    (retransmissions of unacked data, about 15 minutes)
sysctl net.ipv4.tcp_syn_retries       # 6     (SYN retries, about 2 minutes to fail a connect)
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

```bash
ss -tnoi state established '( dport = :5672 )'
```

`-o` shows timers. A socket with `timer:(keepalive,...)` has keepalive on. One with no timer and an old idle time is a candidate for a half-open connection. A socket stuck with `timer:(on,...)` and a growing retransmit count is talking to someone who isn't there. More on reading `ss` output in [ss vs lsof](/devlog/ss-vs-lsof).

A packet capture settles it: if the last thing on the wire is your retransmissions with no reply, or a RST from the load balancer after exactly its idle timeout, you have your answer. I covered captures in [Wireshark for Kubernetes](/devlog/wireshark-for-kubernetes).

## The short version

- TCP can't detect a dead peer on an idle connection by itself.
- Load balancers and NAT drop idle flows after minutes; kernel defaults take hours.
- Enable keepalive per socket, with an idle time below the shortest timeout on the path, or better, use protocol heartbeats.
- Connect timeouts, read deadlines and `TCP_USER_TIMEOUT` on everything.
