---
title: 'ss vs lsof: finding who is listening, who is connected and who is holding what'
description: 'ss reads sockets straight from the kernel and is fast; lsof shows every open file of every process. The commands I actually use for ports, connection states and deleted files eating disk space.'
date: 2026-09-28
tags: ['Linux', 'Networking', 'Debugging']
quiz:
  - q: "Which command lists listening TCP sockets quickly?"
    options:
      - "ls -l"
      - "ps aux"
      - "df -h"
      - "ss -ltn"
    answer: 3
    why: "ss reads socket state from the kernel directly."
  - q: "df says the disk is full but du can't find the files. What's likely?"
    options:
      - "A mount bug"
      - "Deleted files still held open by a process"
      - "Disk corruption"
      - "Inode limit"
    answer: 1
    why: "lsof +L1 finds deleted-but-open files; restarting the process frees the space."
  - q: "Why can ss be missing in a container?"
    options:
      - "It needs root"
      - "Minimal images don't include iproute2"
      - "Containers have no sockets"
      - "It's Linux-only"
    answer: 1
    why: "Bring it in with a debug container or nsenter from the node."
---

Two questions come up constantly on servers and in containers: **what's listening on this port?** and **who is this process talking to?** Two tools answer them, `ss` and `lsof`. They overlap, but they're built differently, and knowing which to reach for saves time.

## How they work

**`ss`** (socket statistics, part of iproute2) asks the kernel directly over netlink (the `sock_diag` interface). It only knows about sockets, but it gets them fast, even with hundreds of thousands of connections. It replaced `netstat`, which reads text files under `/proc/net` and has been deprecated for years.

**`lsof`** (list open files) walks `/proc/<pid>/fd` for every process and reports every open file descriptor: regular files, directories, sockets, pipes, devices. It's the more general tool, and on a busy host it can be noticeably slower.

Rule of thumb: **sockets, use ss. Anything about files, use lsof.**

## Who is listening?

```bash
ss -ltnp
```

<!-- terminal:ss-listen -->
<figure class="video">
<div class="video-scroll"><video data-autoplay muted loop playsinline controls preload="none" width="1280" height="600" poster="/media/terminals/ss-listen.jpg" aria-label="Terminal recording: Recorded in my lab: ss -ltn inside the api pod&#x27;s network namespace. nginx listens on port 80 for IPv4 and IPv6."><source src="/media/terminals/ss-listen.webm" type="video/webm"><source src="/media/terminals/ss-listen.mp4" type="video/mp4"></video></div>
<details class="transcript"><summary>Transcript</summary><pre><code>$ kubectl -n shop debug -it $POD --image=nicolaka/netshoot --target=api -- sh -
c 'sleep 2; ss -ltn'
y be because the container runtime doesn't support this feature.
ncluding credentials and sensitive information passed through the command promp
t.
State     Recv-Q    Send-Q       Local Address:Port       Peer Address:Port
LISTEN    0         511                0.0.0.0:80              0.0.0.0:*
LISTEN    0         511                   [::]:80                 [::]:*
if it is still running</code></pre></details>
<figcaption>Recorded in my lab: ss -ltn inside the api pod's network namespace. nginx listens on port 80 for IPv4 and IPv6.</figcaption>
</figure>
<!-- /terminal:ss-listen -->

- `-l` listening sockets, `-t` TCP (`-u` for UDP), `-n` numeric (don't resolve names, much faster), `-p` show the process.

```text
State   Recv-Q Send-Q Local Address:Port  Peer Address:Port Process
LISTEN  0      4096   127.0.0.1:8081      0.0.0.0:*        users:(("api",pid=1,fd=7))
LISTEN  0      4096   *:8080              *:*              users:(("api",pid=1,fd=6))
```

That first line explains a whole category of bugs: the app's admin port listens on **127.0.0.1**, so nothing outside the pod can reach it, and only port-forward works. The `Send-Q` column on a listening socket is the backlog size; `Recv-Q` is how many connections are waiting to be accepted. A `Recv-Q` near the backlog means the app isn't calling `accept()` fast enough.

The lsof equivalent:

```bash
lsof -nP -iTCP -sTCP:LISTEN
lsof -nP -i :8080
```

`-n` and `-P` skip name and port resolution. Always use them, or lsof will sit there doing DNS lookups.

## Who is connected?

```bash
ss -tnp state established
ss -tnp state established '( dport = :5432 )'      # connections to Postgres
ss -tn dst 10.0.4.12                              # everything towards one host
ss -tnoi state established '( sport = :8080 )'    # with timers and TCP internals
```

`-o` shows timers (keepalive, retransmission), `-i` shows TCP internals like RTT, congestion window and retransmits. Those two flags are how I spot connections stuck in retransmission or missing keepalive, which I described in [TCP hanging and why keepalive exists](/devlog/tcp-hanging-keepalive-timeouts).

Counting connections by state is a one-liner:

```bash
ss -Htan | awk '{print $1}' | sort | uniq -c | sort -rn
```

Thousands of `TIME-WAIT` usually means short-lived connections without pooling. Lots of `CLOSE-WAIT` means the **local application** isn't closing sockets after the peer did, which is almost always a bug in your code, not the network. `SYN-SENT` piling up means you're trying to reach something that doesn't answer.

And the overall summary:

```bash
ss -s
```

## What files does this process have open?

This is lsof territory:

```bash
lsof -p 1                 # everything process 1 has open
lsof /var/log/app.log     # who has this file open?
lsof +D /data             # everything open under a directory (slow on big trees)
```

### The disk is full, but du says it isn't

The classic: `df` shows the disk 100% full, `du` adds up to much less. A process is holding a **deleted** file open. The directory entry is gone, so `du` can't see it, but the space isn't freed until the last file descriptor closes. Log rotation without telling the app to reopen its log does this all the time.

```bash
lsof -nP +L1              # open files with a link count of 0, i.e. deleted
```

The fix is to restart or signal the process so it reopens its files. In a hurry, you can truncate the file through `/proc`:

```bash
: > /proc/<pid>/fd/<fd>
```

## In containers

Minimal images often have neither tool. Options:

- Run them from an ephemeral debug container that shares the pod's network (and with `--target`, the process namespace): `kubectl debug -it pod/api --image=nicolaka/netshoot --target=api`. More in [remote debugging onto containers](/devlog/remote-debugging-containers).
- Remember the network namespace is per **pod**, so `ss` in any container of the pod sees all the pod's sockets. Process names need the shared process namespace and permission to read the other process's `/proc` entries.
- Without any tools at all, `/proc/net/tcp` has every TCP socket in hexadecimal. Port `1F90` is 8080. State `0A` is LISTEN, `01` is ESTABLISHED. Not pleasant, but it's always there.

To see other users' processes with `-p` or with lsof, you need root or the right capabilities in that namespace.

## Cheat sheet

| Question | Command |
| --- | --- |
| What listens on which port? | `ss -ltnp` / `ss -lunp` |
| Who listens on 8080? | `ss -ltnp 'sport = :8080'` or `lsof -nP -i :8080` |
| Who's connected to the DB? | `ss -tnp state established '( dport = :5432 )'` |
| Connection count by state | `ss -Htan \| awk '{print $1}' \| sort \| uniq -c` |
| Stuck connections, timers, RTT | `ss -tnoi` |
| What does PID 1 have open? | `lsof -p 1` |
| Deleted files eating disk | `lsof -nP +L1` |

## The short version

- `ss` talks to the kernel over netlink: fast, socket-only, replaces netstat.
- `lsof` lists every open file of every process: slower, much more general.
- Watch `Recv-Q` on listeners, `CLOSE-WAIT` (your bug) and `TIME-WAIT` (no pooling).
- `lsof +L1` finds the deleted files that make `df` and `du` disagree.
