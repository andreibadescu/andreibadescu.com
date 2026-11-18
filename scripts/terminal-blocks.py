#!/usr/bin/env python3
"""
Turns command examples in devlog posts into terminal sessions: every command line gets a "$ " prompt and the
block becomes ```console (highlighted like a terminal, kubecolor-style). Output lines, comments, continuation
lines (after a trailing backslash), heredoc bodies and the inside of for/while/if blocks are left alone.
Usage: python3 scripts/terminal-blocks.py [--check]
"""
import pathlib
import re
import sys

COMMANDS = set('''kubectl kubecolor sudo ss az aws curl wget lsof hubble echo clusterctl nc sysctl terraform tofu cilium bpftrace
printf cat helm crossplane bpftool journalctl timeout openssl chroot ps ls export kind tcpdump tshark systemctl telnet mkdir
hostname ip lsns nsenter unshare mount umount crictl ctr etcdctl kubeadm docker podman getent dig nslookup host ping strace gdb dlv
git argocd watch grep awk jq yq tar cp mv rm cd pivot_root apt apk yum dnf uname id whoami env tee kill top free df du iptables
nft conntrack ethtool tc rabbitmqctl rabbitmq-diagnostics colima brew go python3 node npm pnpm make ssh scp xxd socat file
readlink which find sed base64 for while if kubectl-argo-rollouts vhs istioctl flux kustomize openssl stat dmesg modprobe
lsmod perf cosign trivy vault consul nerdctl crane skopeo'''.split())

ENV = re.compile(r'^(?:[A-Za-z_][A-Za-z0-9_]*=(?:"[^"]*"|\'[^\']*\'|\$\([^)]*\)|\S)*\s+)*')


def is_command(line):
    s = line.strip()
    if not s or s.startswith('#') or s.startswith('$ '):
        return False
    rest = ENV.sub('', s, count=1)
    if rest == '':  # pure VAR=value assignment
        return bool(re.match(r'^[A-Za-z_][A-Za-z0-9_]*=\$\(', s))  # POD=$(kubectl ...) is a command
    word = re.split(r'[\s;|]', rest, maxsplit=1)[0]
    return word in COMMANDS or word.startswith('./')


def convert(body):
    lines, out = body.split('\n'), []
    found = False
    cont = heredoc = None
    depth = 0
    for line in lines:
        s = line.strip()
        if heredoc:
            out.append(line)
            if s == heredoc:
                heredoc = None
            continue
        if cont or depth:
            out.append(line)
        elif line.startswith('$ '):
            found = True
            out.append(line)
        elif is_command(line):
            found = True
            out.append('$ ' + line)
        else:
            out.append(line)
            continue
        cont = line.rstrip().endswith('\\')
        m = re.search(r"<<-?\s*'?\"?(\w+)'?\"?", line)
        if m:
            heredoc = m.group(1)
        depth += len(re.findall(r'(?:^|[\s;])(?:do|then)(?:$|\s)', s)) - len(re.findall(r'(?:^|[\s;])(?:done|fi)(?:$|[\s;])', s))
        depth = max(depth, 0)
    return '\n'.join(out), found


check = '--check' in sys.argv
changed = []
for f in sorted(pathlib.Path(__file__).resolve().parents[1].glob('src/content/devlog/*.md')):
    s = f.read_text()

    def repl(m):
        lang, body = m.group(1), m.group(2)
        if lang not in ('bash', 'sh', 'shell', 'text', 'console', ''):
            return m.group(0)
        new, found = convert(body)
        return f'```console\n{new}```' if found else m.group(0)

    new = re.sub(r'^```(\w*)\n(.*?)^```', repl, s, flags=re.S | re.M)
    if new != s:
        changed.append(f.name)
        if not check:
            f.write_text(new)
print(('would change: ' if check else 'changed: ') + (', '.join(changed) or 'nothing'))
sys.exit(1 if check and changed else 0)
