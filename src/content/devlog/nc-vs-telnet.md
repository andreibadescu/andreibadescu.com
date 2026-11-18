---
title: 'nc vs telnet: why I stopped reaching for telnet'
description: 'Both open a TCP connection and let you type. But telnet is a protocol client with opinions about your bytes, and nc is a raw pipe. When each one fits, and the netcat flavours that will confuse you.'
date: 2026-07-30
tags: ['Networking', 'Linux', 'Debugging']
quiz:
  - q: "What is telnet, really?"
    options:
      - "An SSH replacement"
      - "A port scanner"
      - "A client for the Telnet protocol, with option negotiation"
      - "A raw TCP pipe"
    answer: 2
    why: "telnet speaks the Telnet protocol; it may send bytes you didn't type."
  - q: "What does nc -vz host port check?"
    options:
      - "HTTP status"
      - "Whether a TCP connection can be opened, without sending data"
      - "ICMP reachability"
      - "DNS only"
    answer: 1
    why: "-z connects and closes; -v reports the result."
  - q: "A connection 'timed out' rather than 'refused' usually means..."
    options:
      - "Wrong protocol"
      - "Nothing answered at all: filtered, dropped or unroutable"
      - "TLS error"
      - "Nothing is listening"
    answer: 1
    why: "Refused means a host replied with RST; a timeout means silence."
---

"Can you telnet to the database on 5432?" is still how a lot of people say "is the port open?". It works, mostly. But telnet and netcat are not interchangeable, and the differences show up at the worst moment: in a minimal container, in a script, or with a binary protocol.

## telnet is a protocol client

Telnet is the client for the Telnet protocol (RFC 854), from 1969-ish, designed for remote terminals. Connecting to arbitrary ports was a side effect, not the goal.

What that means in practice:

- **It interprets bytes.** The byte `0xFF` is the Telnet "Interpret As Command" marker. If the server sends `0xFF` followed by option bytes, the client tries to negotiate terminal options. With a binary protocol, your output gets eaten or mangled.
- **It's line-oriented and interactive.** It's built for a human typing. Piping data into it is unreliable: it may exit before the reply arrives.
- **The escape key** is `Ctrl-]`, then `quit`. Everybody has been stuck in a telnet session at least once.
- **It's usually not installed.** Minimal images and many distros don't ship it anymore.

For "does this port accept a connection?", telnet is fine. For anything else, it's the wrong tool.

## nc is a raw pipe

Netcat reads stdin, writes it to a socket, and writes whatever comes back to stdout. No interpretation, no negotiation. That makes it scriptable and binary-safe.

<!-- terminal:nc-results -->
<figure class="video">
<div class="video-scroll"><video data-autoplay muted loop playsinline controls preload="none" width="1280" height="630" data-poster="/media/terminals/nc-results.jpg" aria-label="Terminal recording: Recorded in my lab: an open port connects at once. Port 81 isn&#x27;t defined on the Service and 10.20.0.9 doesn&#x27;t exist, so both time out: a timeout means nothing answered, not that something refused."><source src="/media/terminals/nc-results.webm" type="video/webm"><source src="/media/terminals/nc-results.mp4" type="video/mp4"></video></div>
<details class="transcript"><summary>Transcript</summary><pre><code>$ kubectl -n shop exec toolbox -- nc -vz -w 3 redis 6379
Connection to redis (10.96.214.168) 6379 port [tcp/redis] succeeded!
$ kubectl -n shop exec toolbox -- nc -vz -w 3 api 81
nc: connect to api (10.96.240.58) port 81 (tcp) timed out: Operation in progress
command terminated with exit code 1
$ kubectl -n shop exec toolbox -- nc -vz -w 3 10.20.0.9 5432
nc: connect to 10.20.0.9 port 5432 (tcp) timed out: Operation in progress
command terminated with exit code 1</code></pre></details>
<figcaption>Recorded in my lab: an open port connects at once. Port 81 isn't defined on the Service and 10.20.0.9 doesn't exist, so both time out: a timeout means nothing answered, not that something refused.</figcaption>
</figure>
<!-- /terminal:nc-results -->

```console
# Is the port open? (-z: just connect, -v: tell me, -w: timeout)
$ nc -vz -w 3 postgres.db.svc 5432

# Talk to a text protocol
$ printf 'PING\r\n' | nc -w 2 redis.cache.svc 6379

# Send binary bytes and see the binary reply
$ echo '0102ff00' | xxd -r -p | nc -w 2 10.0.0.5 9000 | xxd

# UDP
$ echo -n 'test' | nc -u -w 1 syslog.svc 514

# Listen on a port (debugging the other side of a connection)
$ nc -l 8080            # OpenBSD netcat
$ nc -l -p 8080         # traditional / busybox netcat
```

That last one is underrated: when someone claims "your service never sends us anything", run `nc -l` on their port in a test environment and watch what arrives.

## The netcat flavours

This is where nc gets confusing. There are several implementations, and their flags disagree:

| Flavour | Where you find it | Quirks |
| --- | --- | --- |
| OpenBSD netcat | Debian/Ubuntu `netcat-openbsd`, macOS | `-N` closes after stdin EOF; `-l` takes the port directly |
| Traditional netcat | older distros `netcat-traditional` | `-q N` to quit N seconds after EOF; `-l -p port` |
| ncat (Nmap) | RHEL/Fedora `nmap-ncat` | TLS with `--ssl`, `--sh-exec`, different `-z` history |
| BusyBox nc | Alpine, many tiny images | minimal flags, `-w` works, check `nc --help` |

The symptom of a flavour mismatch is usually "nc sends my data and then hangs". It's waiting for the server to close the connection. Depending on the version, add `-w 2`, `-N` or `-q 1`. When in doubt: `nc -h 2>&1 | head`.

## When neither is installed

In a distroless or locked-down image, you often have neither. Some alternatives:

```console
# bash can open TCP connections itself
$ timeout 3 bash -c '</dev/tcp/postgres.db.svc/5432' && echo open || echo closed

# curl can do raw TCP with the telnet scheme
$ curl -v telnet://postgres.db.svc:5432

# TLS endpoints: see the handshake and certificate
$ openssl s_client -connect api.example.com:443 -servername api.example.com
```

Or, better, attach an ephemeral debug container with a proper toolbox (`kubectl debug -it pod/x --image=nicolaka/netshoot --target=app`), which I covered in [remote debugging onto containers](/devlog/remote-debugging-containers).

## What a result actually means

Whichever tool you use, read the result carefully:

- **"Connected" / "succeeded"**: something accepted the TCP handshake. It might be a load balancer or proxy, not the actual service.
- **"Connection refused"**: the host answered with a RST. You reached it, nothing listens on that port (or a firewall actively rejects).
- **Timeout**: no answer at all. A firewall, security group, NetworkPolicy or routing problem is dropping packets, or the IP doesn't exist.

That distinction is exactly why [ping is usually useless](/devlog/ping-is-usually-useless) for this job: it can't tell you any of it.

## The short version

- telnet is a terminal protocol client: interactive, interprets `0xFF`, often missing.
- nc is a raw, scriptable, binary-safe pipe. It's what I use for ports and protocols.
- Know your netcat flavour; "hangs after sending" means you need `-w`, `-N` or `-q`.
- No tools? `bash /dev/tcp`, `curl telnet://`, `openssl s_client`, or a debug container.
