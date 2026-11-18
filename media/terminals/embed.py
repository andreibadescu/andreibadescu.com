#!/usr/bin/env python3
"""
Puts recorded terminal sessions into devlog posts as <video> figures with a transcript.
Each entry: recording name, post slug, aria title of an older hand-made terminal figure to replace
(or None), heading to insert after (or None = same place as the replaced figure), caption.
Entries with recording None only remove the old figure. Idempotent: <!-- terminal:name --> markers.
"""
import html
import pathlib
import re

ROOT = pathlib.Path(__file__).resolve().parents[2]
POSTS = ROOT / 'src/content/devlog'
TAPES = ROOT / 'media/terminals'

E = [
    ('tcpdump-pod', 'wireshark-for-kubernetes', 'kubectl debug · tcpdump', None, "Recorded in my lab: an ephemeral netshoot container shares the api pod's network namespace, so tcpdump sees the frontend's request arrive: SYN, SYN-ACK, ACK, then the HTTP request."),
    ('debug-ephemeral', 'remote-debugging-containers', 'kubectl debug --target', None, "Recorded in my lab: a busybox debug container targeting nginx sees its processes (the nginx master is PID 1) and its files through /proc/1/root."),
    ('raw-nc', 'isolating-traffic-to-a-single-pod', 'nc · xxd', None, 'Recorded in my lab: raw Redis commands with nc. PING answers +PONG, INFO returns the server section. No client library involved.'),
    ('keepalive-ss', 'tcp-hanging-keepalive-timeouts', 'ss -tnoi', None, 'Recorded in my lab: two idle connections to Redis. Only the one with SO_KEEPALIVE has a keepalive timer (next probe in 50 seconds); the other would stay silent forever.'),
    ('nc-results', 'nc-vs-telnet', 'nc -vz', None, "Recorded in my lab: an open port connects at once. Port 81 isn't defined on the Service and 10.20.0.9 doesn't exist, so both time out: a timeout means nothing answered, not that something refused."),
    ('bpftrace-exec', 'ebpf', 'bpftrace', None, "Recorded on my lab VM: every new process on the node, live, from one tracepoint. The curl, nc and sleep processes are the demo frontend's loop."),
    ('kernel-versions', 'linux-kernel-7-0', 'kernel versions per node', None, "My lab's nodes (kind on a Colima VM) run Ubuntu's 6.8 kernel. Node images follow long-term-support kernels, which is why 7.0 reaches clusters later than desktops."),
    ('strace-profiles', 'sys-ptrace', 'strace in a debug container', None, 'Recorded in my lab: the same strace, first with the baseline debug profile (no SYS_PTRACE: Operation not permitted), then with general (attached).'),
    ('psa-dry-run', 'pss-psa-and-psp', 'server-side dry run', None, 'Recorded in my lab: a server-side dry run lists every pod that would violate restricted, before anything is enforced.'),
    ('pdb-drain', 'poddisruptionbudget', 'kubectl get pdb · drain', None, 'Recorded in my lab: a single-replica Redis with minAvailable: 1. Allowed disruptions is 0, so the drain retries the eviction every 5 seconds until it gives up.'),
    ('mirror-pod', 'mirror-pods', 'deleting a mirror pod', None, 'Recorded in my lab: deleting the kube-apiserver mirror pod. The object goes Terminating while the API server keeps answering, and about a minute later the kubelet has created a new mirror object.'),
    ('kubeadm-certs', 'kubernetes-paths-etc-vs-var-lib', 'kubeadm certs check-expiration', None, "Recorded in my lab, on the kind control-plane node: the static pod manifests and kubeadm's certificate expiry table."),
    ('localhost-v6', 'localhost-is-not-127-0-0-1', 'curl -4 vs curl -6', None, 'Recorded in my lab: localhost resolves to ::1 first. A server bound to 127.0.0.1 refuses curl -6 and answers curl -4 with 200.'),
    ('servicelinks-env', 'disable-enableservicelinks-ephemeral-environments', 'env in a preview namespace', None, 'Recorded in my lab: 62 Services in a namespace means 62 sets of injected variables in every pod, and a Service called redis defines REDIS_PORT=tcp://…, which breaks apps that expect a port number.'),
    ('rollout-canary', 'canary-deployments-argo-rollouts-part-2', 'kubectl argo rollouts get rollout', None, 'Recorded in my lab: a new image starts the canary. Argo Rollouts pauses at step 1 with 20% weight: one canary pod next to the stable ReplicaSet.'),
    ('hubble-drops', 'cilium-in-practice', 'hubble observe', None, "Recorded in my lab: a policy only lets the frontend call the api. The toolbox pod's curl times out (exit 28) and Hubble shows why: both identities, the port, and Policy denied DROPPED."),
    ('terraform-replace', 'terraform-lessons', 'terraform plan', None, "Recorded with a tiny real config: an input that forces replacement shows up as -/+ and 'must be replaced'. On a database, that's where you stop."),
    ('ss-listen', 'ss-vs-lsof', 'df vs du vs lsof', 'Who is listening?', "Recorded in my lab: ss -ltn inside the api pod's network namespace. nginx listens on port 80 for IPv4 and IPv6."),
    ('ping-vs-nc', 'ping-is-usually-useless', 'ping vs nc', None, "Recorded in my lab: ping to a Service's ClusterIP loses every packet, while nc to the real port connects at once. A ClusterIP answers on its ports, not to ICMP."),
    ('lsns-pod', 'how-containers-are-created', 'lsns for one container', None, "Recorded on a lab node: the nginx container has its own mnt, pid and cgroup namespaces, while net, uts and ipc belong to the pod's pause process."),
    ('kubectl-dry-run', 'ckad-vs-cka', 'imperative YAML', None, 'Recorded in my lab: generating a Deployment skeleton instead of typing YAML from memory.'),
    ('anti-affinity-pending', 'pod-anti-affinity-vs-topology-spread-constraints', 'the fourth replica', None, "Recorded in my lab: four replicas that must not share a zone, on three zones. The fourth stays Pending: 3 nodes didn't match the anti-affinity rules and the control plane is tainted."),
    ('httproute-status', 'ingress-vs-gateway-api', 'HTTPRoute status', None, "Recorded in my lab with Cilium's Gateway API: the route is Accepted by its Gateway, but ResolvedRefs is False with BackendNotFound, because the backend name has a typo."),
    ('endpointslices', 'service-vs-gateway-api', 'EndpointSlices behind a Service', None, 'Recorded in my lab: the EndpointSlice behind the api Service, listing the pod IPs it sends traffic to.'),
    ('cilium-status', 'cilium-killed-service-meshes-and-ingress-controllers', 'cilium status', None, 'Recorded in my lab: four nodes on Kubernetes v1.37, with Cilium, its operator, Envoy and Hubble Relay healthy and managing every pod.'),
    (None, 'cluster-api', 'clusterctl describe cluster', None, None),
    (None, 'crossplane-v2', 'crossplane beta trace', None, None),
    (None, 'rabbitmq-on-kubernetes', 'rabbitmqctl list_queues', None, None),
    (None, 'graceful-termination', 'hey during a rollout', None, None),
    (None, 'azure-linux-vs-amazon-linux', 'az aks nodepool list', None, None),
    (None, 'distributing-load-by-killing-connections', 'connections per pod after a scale-out', None, None),
    (None, 'two-layer-load-balancer-architecture', 'the gateway Service', None, None),
]

NOISE = re.compile(r"^(if it is still running$|Targeting container|Defaulting debug|All commands and output|If you don't see|mation passed|'t support this|Session ended, the ephemeral|cfstp -c|.* -c debugger-)")


def figure(name, caption):
    tape = (TAPES / f'{name}.tape').read_text()
    height = int((re.search(r'^Set Height (\d+)', tape, re.M) or [0, 720])[1])
    lines = [l for l in (TAPES / 'out' / f'{name}.final.txt').read_text().splitlines() if not NOISE.match(l)]
    # A blank line would end the HTML block in Markdown, so blank lines become a &#10; at the start of the next line.
    out, carry = [], ''
    for line in re.sub(r'\n{3,}', '\n\n', '\n'.join(lines)).strip().split('\n'):
        if line.strip():
            out.append(carry + html.escape(line, quote=False))
            carry = ''
        else:
            carry += '&#10;'
    transcript = '\n'.join(out)
    src = f'/media/terminals/{name}'
    return (
        f'<!-- terminal:{name} -->\n'
        f'<figure class="video">\n'
        f'<div class="video-scroll"><video data-autoplay muted loop playsinline controls preload="none" width="1280" height="{height}" data-poster="{src}.jpg" aria-label="Terminal recording: {html.escape(caption, quote=True)}">'
        f'<source src="{src}.webm" type="video/webm"><source src="{src}.mp4" type="video/mp4"></video></div>\n'
        f'<details class="transcript"><summary>Transcript</summary><pre><code>{transcript}</code></pre></details>\n'
        f'<figcaption>{html.escape(caption, quote=False)}</figcaption>\n'
        f'</figure>\n'
        f'<!-- /terminal:{name} -->'
    )


for name, slug, old_title, heading, caption in E:
    post = POSTS / f'{slug}.md'
    text = post.read_text()
    marker = re.compile(rf'<!-- terminal:{name} -->.*?<!-- /terminal:{name} -->', re.S) if name else None
    if marker and marker.search(text):
        post.write_text(marker.sub(lambda _: figure(name, caption), text))
        print(f'{name} → {slug} (updated)')
        continue
    pos = None
    if old_title:
        old = re.compile(r'<figure class="term"[^>]*aria-label="Terminal: ' + re.escape(html.escape(old_title, quote=True)) + r'".*?</figure>\n?', re.S)
        m = old.search(text)
        if m:
            pos = m.start()
            text = text[:m.start()] + text[m.end():]
    if name:
        block = figure(name, caption)
        if heading:
            lines = text.split('\n')
            i = next(k for k, l in enumerate(lines) if l.startswith('#') and l.lstrip('#').strip() == heading)
            j = i + 1
            while lines[j].strip() == '':
                j += 1
            while j < len(lines) and lines[j].strip() != '':
                j += 1
            lines[j:j] = ['', block]
            text = '\n'.join(lines)
        elif pos is not None:
            text = text[:pos] + block + '\n' + text[pos:]
        else:
            raise SystemExit(f'{name}: no place to put it in {slug}')
    post.write_text(re.sub(r'\n{3,}', '\n\n', text))
    print(f'{name or "removed"} → {slug}')
