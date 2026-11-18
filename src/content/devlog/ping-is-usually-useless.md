---
title: 'Why ping is usually useless, and what to use instead'
description: 'ICMP tells you almost nothing about whether a service works. Blocked ICMP, unpingable ClusterIPs, missing NET_RAW and proxies that answer for everyone. Use nc, bash /dev/tcp or curl instead.'
date: 2026-09-23
tags: ['Networking', 'Debugging', 'Kubernetes']
quiz:
  - q: "Why does ping to a Service ClusterIP fail even when the Service works?"
    options:
      - "The pod is down"
      - "ClusterIPs answer on their ports, not to ICMP"
      - "DNS fails"
      - "The Service is broken"
    answer: 1
    why: "A ClusterIP is a virtual address for TCP/UDP ports; ICMP isn't forwarded."
  - q: "What's a better first test?"
    options:
      - "traceroute"
      - "arp"
      - "ifconfig"
      - "nc -vz to the actual port"
    answer: 3
    why: "Connecting to the real port tests what the application needs."
  - q: "When is ping still useful?"
    options:
      - "Checking basic reachability and latency between hosts that allow ICMP"
      - "Testing HTTP"
      - "Never"
      - "Testing TLS"
    answer: 0
    why: "Between hosts that answer ICMP, it's a quick reachability and latency check."
---

"I can't reach the database." "Can you ping it?" "No." "Ok, so it's the network."

Probably not. That conversation has sent more people down the wrong path than any other debugging habit I know. In cloud and Kubernetes environments, ping is usually the wrong question, and its answer is often misleading in both directions.

## What ping actually tests

Ping sends an ICMP Echo Request and waits for an Echo Reply. That's it. A successful ping tells you that **something at that IP address answers ICMP**. It doesn't tell you:

- whether anything listens on the port you care about,
- whether a firewall allows that port,
- whether the thing that answered is the server or a load balancer in front of it,
- whether the application works.

And a failed ping doesn't tell you the host is unreachable. It only tells you ICMP didn't come back.

## Why it fails when everything is fine

**ICMP is commonly blocked.** Cloud security groups, network security groups, firewalls and hardened hosts often drop ICMP while allowing the TCP port your service uses. The service works, ping fails.

**Kubernetes ClusterIPs don't answer ping.** A ClusterIP isn't assigned to any interface. With kube-proxy in iptables or nftables mode (and with eBPF replacements), it only exists as rules for specific TCP, UDP or SCTP ports. There's nothing to answer an ICMP echo:

```console
$ ping -c 2 10.0.142.17          # ClusterIP of a perfectly healthy Service
2 packets transmitted, 0 received, 100% packet loss
$ nc -vz 10.0.142.17 80
Connection to 10.0.142.17 80 port [tcp/http] succeeded!
```

In IPVS mode the ClusterIP is bound to a dummy interface, so it **does** answer ping, even if every backend is dead. Misleading in the other direction.

**NetworkPolicies.** Standard NetworkPolicy rules are about TCP, UDP and SCTP ports. With a default-deny policy and rules that only allow specific ports, ICMP is dropped while the allowed ports work fine.

**Your container can't ping.** Sending raw ICMP needs the `NET_RAW` capability (or the kernel's unprivileged ICMP sockets enabled through `ping_group_range`). A pod that follows the [restricted Pod Security Standard](/devlog/pss-psa-and-psp) drops all capabilities:

```text
ping: socket: Operation not permitted
```

That's not a network problem. That's your security context working. And distroless images don't have ping at all.

## Why it succeeds when everything is broken

- The **host is up but the service crashed**. Ping is answered by the kernel, not the app.
- A **load balancer or proxy** answers for an IP while every backend behind it is down.
- **The wrong port is firewalled.** ICMP allowed, TCP 5432 blocked.

## What to use instead

Test what you actually need: **a TCP connection to the right port**, ideally followed by a real request.

<!-- terminal:ping-vs-nc -->
<figure class="video">
<div class="video-scroll"><video data-autoplay muted loop playsinline controls preload="none" width="1280" height="630" data-poster="/media/terminals/ping-vs-nc.jpg" aria-label="Terminal recording: Recorded in my lab: ping to a Service&#x27;s ClusterIP loses every packet, while nc to the real port connects at once. A ClusterIP answers on its ports, not to ICMP."><source src="/media/terminals/ping-vs-nc.webm" type="video/webm"><source src="/media/terminals/ping-vs-nc.mp4" type="video/mp4"></video></div>
<details class="transcript"><summary>Transcript</summary><pre><code>$ kubectl -n shop exec toolbox -- ping -c 3 -W 1 redis
PING redis.shop.svc.cluster.local (10.96.214.168) 56(84) bytes of data.
--- redis.shop.svc.cluster.local ping statistics ---
3 packets transmitted, 0 received, 100% packet loss, time 2064ms
&#10;command terminated with exit code 1
$ kubectl -n shop exec toolbox -- nc -vz -w 3 redis 6379
Connection to redis (10.96.214.168) 6379 port [tcp/redis] succeeded!</code></pre></details>
<figcaption>Recorded in my lab: ping to a Service's ClusterIP loses every packet, while nc to the real port connects at once. A ClusterIP answers on its ports, not to ICMP.</figcaption>
</figure>
<!-- /terminal:ping-vs-nc -->

```console
# netcat: open the port, tell me what happened, give up after 3 seconds
$ nc -vz -w 3 postgres.db.svc.cluster.local 5432

# no netcat? bash can do it
$ timeout 3 bash -c '</dev/tcp/postgres.db.svc.cluster.local/5432' && echo open || echo closed

# HTTP: test the real thing, with timing
$ curl -sv -o /dev/null -w 'connect=%{time_connect} total=%{time_total}\n' http://api.shop.svc/healthz

# TLS: the handshake and the certificate
$ openssl s_client -connect api.example.com:443 -servername api.example.com </dev/null

# telnet works too, interactively
$ telnet postgres.db.svc.cluster.local 5432
```

I compared the tools in [nc vs telnet](/devlog/nc-vs-telnet).

Then **read the result**, because the three outcomes mean different things:

| Result | Meaning | Look at |
| --- | --- | --- |
| Connected | TCP handshake completed with something | The application, or what's in front of it |
| Connection refused | Host reachable, nothing listening (or an active reject) | Is the process up? Right port? Listening on 0.0.0.0 or only 127.0.0.1? |
| Timeout | No answer at all | Firewalls, NSGs, security groups, NetworkPolicies, routing, wrong IP |

That table alone is more useful than any ping.

## When ping is still useful

Ping isn't worthless. It's just a narrow tool:

- **Latency and packet loss** between two hosts you know answer ICMP. `mtr` is even better, and `mtr --tcp --port 443` traces with TCP, so firewalls that block ICMP don't hide the path.
- **MTU problems**: `ping -M do -s 1472 host` sends a 1500-byte packet that may not be fragmented. If small pings work and this fails, something on the path has a smaller MTU, a common issue with VPNs and overlay networks.
- **A quick DNS check**: ping resolves the name first, so you see which IP it picked, though `dig` or `getent hosts` is the proper tool.

## The short version

- Ping tests ICMP to an IP, not your service on its port.
- It fails for healthy services (blocked ICMP, ClusterIPs, NetworkPolicies, no `NET_RAW`) and succeeds for broken ones.
- Use `nc -vz`, `bash /dev/tcp` or `curl -v`, and read connected vs refused vs timeout.
- Keep ping (and `mtr --tcp`) for latency, loss and MTU.
