---
title: 'Wireshark for Kubernetes: capturing packets from a pod you cannot shell into'
description: 'How I capture traffic from distroless pods and nodes with tcpdump, stream it into Wireshark, and the filters I use to find the problem in minutes.'
date: 2026-06-20
tags: ['Networking', 'Kubernetes', 'Debugging']
---

Logs tell you what the application thinks happened. Packets tell you what actually happened. When two systems disagree about a connection ("we sent it", "we never got it"), I stop reading logs and capture traffic.

The problem on Kubernetes is that the pod you care about usually has no shell, no tcpdump and no root. Here's how I get around that.

## Capture from inside the pod's network namespace

Every container in a pod shares one network namespace. An **ephemeral container** added with `kubectl debug` joins that namespace, so it sees exactly the same interfaces and traffic as the app, even if the app image is distroless.

<figure class="term" data-reveal aria-label="Terminal: kubectl debug · tcpdump">
<div class="term-bar" aria-hidden="true"><span></span><span></span><span></span><b>kubectl debug · tcpdump</b></div>
<pre><code><span class="tl c"><i>$</i> kubectl debug -it pod/api-7c9f8 --image=nicolaka/netshoot --target=api -- tcpdump -i eth0 -nn port 8080</span>
<span class="tl o">listening on eth0, link-type EN10MB (Ethernet), snapshot length 262144 bytes</span>
<span class="tl o">09:14:03.512 IP 10.244.1.17.51834 &gt; 10.244.3.12.8080: Flags <span class="hl">[S</span>], seq 1802201136, win 64240</span>
<span class="tl o">09:14:03.513 IP 10.244.3.12.8080 &gt; 10.244.1.17.51834: Flags <span class="hl">[S.</span>], ack 1802201137, win 65160</span>
<span class="tl o">09:14:03.513 IP 10.244.1.17.51834 &gt; 10.244.3.12.8080: Flags [.], ack 1, win 502</span>
<span class="tl o">09:14:03.514 IP 10.244.1.17.51834 &gt; 10.244.3.12.8080: Flags [P.], length 142: HTTP: GET /api/orders HTTP/1.1</span>
<span class="tl o">09:14:03.531 IP 10.244.3.12.8080 &gt; 10.244.1.17.51834: Flags [P.], length 512: HTTP: HTTP/1.1 <span class="ok">200 OK</span></span><span class="term-cursor" aria-hidden="true"></span></code></pre>
<figcaption>A full TCP handshake and one request, captured from inside a distroless pod.</figcaption>
</figure>

```bash
kubectl debug -it pod/api-7c9f8 \
  --image=nicolaka/netshoot \
  --target=api \
  -- tcpdump -i eth0 -nn port 8080
```

`--target` also shares the process namespace with the `api` container, which is handy later when you want `ss -tnp` to show process names.

For anything longer than a few seconds, write a pcap file instead of reading text. I stream it straight to my laptop:

```bash
kubectl debug -q -i pod/api-7c9f8 \
  --image=nicolaka/netshoot --target=api \
  -- tcpdump -i eth0 -U -w - 'port 8080' > api.pcap
```

- `-i` without `-t`: no TTY, so the binary stream isn't mangled.
- `-U` flushes every packet, so you don't lose the tail when you hit Ctrl-C.
- `-w -` writes pcap to stdout.

If you have Wireshark installed locally you can even pipe it live: `... | wireshark -k -i -`.

There's also the `ksniff` kubectl plugin, which automates the same idea. I prefer knowing what's happening underneath, because when the plugin doesn't work in a locked-down cluster you're back to these commands anyway.

## Capture on the node

Sometimes the packet never reaches the pod: it's dropped by a NetworkPolicy, rewritten by kube-proxy or lost between nodes. Then I capture on the node.

```bash
kubectl debug node/aks-system-12345 -it --image=nicolaka/netshoot
# the node's root filesystem is mounted at /host, and we share its network namespace
tcpdump -i any -nn host 10.244.3.17 and port 8080 -w /tmp/node.pcap
```

To find the pod's interface on the host side, look up its IP, then match the veth. With most CNIs, `ip route get <pod-ip>` on the node tells you which interface the traffic leaves on. Capturing on that veth and on the node's main interface at the same time shows you whether the packet made it through the node or died inside it.

Copy the file off with `kubectl cp` against the debug pod, then delete the debug pod. Node debug pods are privileged, so don't leave them lying around.

## Capture filters vs display filters

Two different languages, and mixing them up is the classic mistake:

- **Capture filters** (tcpdump, BPF syntax) decide what gets written: `host 10.0.0.5 and port 443`. Keep them broad enough that you don't filter out the problem.
- **Display filters** (Wireshark syntax) decide what you look at: `ip.addr == 10.0.0.5 && tcp.port == 443`.

The display filters I use the most:

```text
tcp.flags.reset == 1                 # who is resetting connections
tcp.analysis.retransmission          # packet loss or a dead peer
tcp.analysis.zero_window             # receiver can't keep up
tcp.time_delta > 1                   # gaps of more than a second inside a stream
tcp.flags.syn == 1 && tcp.flags.ack == 0   # every new connection attempt
dns.flags.rcode != 0                 # DNS errors (NXDOMAIN, SERVFAIL)
```

## What to look at first

1. **Statistics > Conversations.** Which IPs and ports are talking, how much, for how long. Often the answer is "the client is talking to the wrong IP".
2. **Follow > TCP Stream** on one connection. You see the conversation as the two sides saw it.
3. **The handshake.** SYN with no SYN-ACK: something is dropping it (firewall, NetworkPolicy, nothing listening on a reachable host). SYN answered by RST: the host is reachable but nothing listens on that port.
4. **Who closes first.** A FIN or RST from the load balancer after exactly 4 minutes of silence is an idle timeout, not an application bug.
5. **Retransmissions** that grow in interval (1s, 2s, 4s...) mean the other side has disappeared.

## Non-standard ports and TLS

Wireshark guesses protocols by port. If your service speaks HTTP on 8081 or AMQP on a custom port, right-click a packet, **Decode As...**, and pick the protocol.

For TLS, you'll see the handshake (SNI, certificate, cipher) but not the payload. That's often enough: a handshake that fails tells you about expired certs or SNI mismatches. If you control the client and need the payload, many runtimes can write session keys to the file in `SSLKEYLOGFILE`, and Wireshark can decrypt with it. Only ever do that in a test environment.

## Be careful with what you capture

A packet capture can contain credentials, tokens and personal data. I treat pcaps like secrets: capture the narrowest filter that answers the question, keep the file local, and delete it when I'm done. Never attach a raw capture to a ticket.

## The short version

- `kubectl debug --target` puts tcpdump inside a distroless pod's network namespace.
- `kubectl debug node/...` for node-level captures when the packet never arrives.
- Stream pcap with `-i -U -w -`, open in Wireshark, start with Conversations and Follow TCP Stream.
- Handshake, who closes first, and retransmissions explain most "network issues".
