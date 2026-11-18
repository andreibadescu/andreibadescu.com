# End-of-article quizzes. Run: python3 media/quizzes/quizzes.py  (writes `quiz:` into each post's frontmatter)
Q = {
'rabbitmq-on-kubernetes': [
 ("Where does a RabbitMQ producer actually publish a message?", ["Directly to a queue", "To an exchange, which routes it by bindings", "To a consumer", "To a stream partition"], 1, "Producers publish to exchanges; bindings decide which queues get a copy."),
 ("When should a consumer ack a message?", ["As soon as it's received", "After the work is done and persisted", "Never, auto-ack is safer", "Before reading it"], 1, "Acking after the work means a crash redelivers the message instead of losing it."),
 ("Which queue type is the default choice for replicated, durable queues?", ["Classic mirrored", "Quorum queues", "Transient queues", "Lazy queues"], 1, "Quorum queues (Raft) replaced classic mirroring for durable, replicated queues."),
],
'wireshark-for-kubernetes': [
 ("What's the easiest way to capture inside a distroless pod?", ["SSH into the container", "An ephemeral debug container sharing its network namespace", "Install tcpdump in the image", "Restart the pod with privileged: true"], 1, "kubectl debug --target adds a container with tools that sees the pod's interfaces."),
 ("Capture filters vs display filters: which reduces what's written to disk?", ["Display filters", "Capture filters (BPF)", "Both equally", "Neither"], 1, "Capture filters run in the kernel before packets are saved; display filters only hide them in Wireshark."),
 ("A SYN gets no SYN-ACK in your capture. What does it suggest?", ["The app is slow", "Nothing answered: dropped, filtered or nothing listening on a reachable path", "TLS failed", "DNS failed"], 1, "No SYN-ACK means the handshake never completed: look at policies, routes and listeners."),
],
'remote-debugging-containers': [
 ("What does --target do in kubectl debug?", ["Picks the node", "Shares the target container's process namespace", "Copies the pod", "Sets the image"], 1, "With --target the debug container sees the target's processes, and its files via /proc/<pid>/root."),
 ("Why can't you just kubectl exec into many production images?", ["exec is disabled by default", "Distroless images have no shell or tools", "exec needs root", "It only works on nodes"], 1, "Minimal images ship no shell, so you bring the tools in an ephemeral container."),
 ("When is a debug copy of the pod (--copy-to) the better choice?", ["Always", "When you need to change the command or image without touching the live pod", "When the node is down", "For network captures"], 1, "A copy lets you change things freely while the real pod keeps serving."),
],
'canary-deployments-part-1': [
 ("What makes a canary different from a rolling update?", ["It's faster", "A small, controlled share of real traffic plus metrics that can stop it", "It needs two clusters", "It uses blue-green Services"], 1, "A canary is a measured experiment with an automatic way back, not just a gradual rollout."),
 ("Why split traffic at L7 instead of by pod count?", ["It's cheaper", "Per-request weights give exact percentages regardless of replica count", "Pods can't be counted", "kube-proxy doesn't support it"], 1, "With 10 pods, one canary pod is 10%; an L7 router can send exactly 1% or 5%."),
 ("What must the analysis compare?", ["Canary vs its own past", "Canary vs stable, over the same period", "CPU usage only", "Logs volume"], 1, "Comparing with stable at the same time removes noise from traffic patterns."),
],
'canary-deployments-argo-rollouts-part-2': [
 ("What does a Rollout's pause step without a duration do?", ["Waits 30 seconds", "Waits until someone (or something) promotes it", "Aborts", "Skips the step"], 1, "An indefinite pause holds the canary until a manual or automated promotion."),
 ("What does an AnalysisRun failing do to the rollout?", ["Nothing", "Aborts it and shifts traffic back to stable", "Promotes faster", "Deletes the stable ReplicaSet"], 1, "Failed analysis aborts: weights go back to stable automatically."),
 ("Which command shows the canary's current step and weights?", ["kubectl get pods", "kubectl argo rollouts get rollout <name>", "kubectl describe svc", "kubectl top pods"], 1, "The plugin shows status, step, set and actual weight, and the ReplicaSet tree."),
],
'isolating-traffic-to-a-single-pod': [
 ("kubectl port-forward svc/api 8080:80 sends traffic to...", ["Every pod in turn", "One pod picked when the forward starts", "The Service's ClusterIP", "The node"], 1, "port-forward to a Service resolves to a single pod and stays on it."),
 ("How do you take a pod out of a Service without killing it?", ["kubectl delete pod", "Change its label so the selector no longer matches", "Scale to zero", "Cordon the node"], 1, "Relabelling removes it from endpoints; the ReplicaSet creates a replacement and you keep the original for debugging."),
 ("Why send raw bytes with nc?", ["It's faster than curl", "It tests the protocol itself, with no client library in the way", "It encrypts traffic", "It bypasses NetworkPolicy"], 1, "Raw requests show whether the server or your client library is at fault."),
],
'two-layer-load-balancer-architecture': [
 ("What does the first, L4 layer give you?", ["Path routing", "A stable address and raw TCP/UDP at scale", "TLS termination", "Authentication"], 1, "The L4 load balancer is fast and dumb: stable IPs, connections, health checks."),
 ("Why can the app lose the client IP with externalTrafficPolicy: Cluster?", ["TLS hides it", "Traffic may hop through another node, which SNATs it", "The LB strips it", "IPv6"], 1, "Forwarding to a pod on another node needs SNAT so replies return the same way."),
 ("How should timeouts relate across the layers?", ["All equal", "Outer layers wait longer than inner ones", "Inner layers wait longer", "Only the app needs one"], 1, "If an outer layer gives up first, it cuts connections the inner layers are still serving."),
],
'distributing-load-by-killing-connections': [
 ("Why do new pods get no traffic after a scale-out with gRPC clients?", ["Readiness probes", "Existing long-lived connections stay on the old pods", "DNS caching only", "Pods start slowly"], 1, "kube-proxy balances connections, not requests; HTTP/2 reuses one connection."),
 ("What does max connection age with GOAWAY achieve?", ["Faster requests", "Clients reconnect periodically, and each reconnect is rebalanced", "Fewer pods", "TLS renegotiation"], 1, "Recycling connections spreads them across all current pods."),
 ("What's the alternative to recycling connections?", ["Bigger pods", "Per-request balancing at L7 (a proxy or client-side balancing)", "More replicas", "Session affinity"], 1, "An L7 proxy or gRPC client balancing picks a backend per request."),
],
'tcp-hanging-keepalive-timeouts': [
 ("Why can a TCP connection hang for hours?", ["Slow disks", "A middlebox silently dropped the flow; neither side was told", "TCP has a 2-hour timeout", "DNS"], 1, "No FIN or RST arrives, so both ends think it's still established."),
 ("On Linux, when does the first keepalive probe go out by default?", ["After 60 seconds", "After 2 hours, and only if the socket enabled keepalive", "Never", "After 4 minutes"], 1, "tcp_keepalive_time defaults to 7200 s, and keepalive is off unless the app turns it on."),
 ("What's often better than kernel keepalive?", ["Larger buffers", "Application heartbeats and timeouts on every call", "Disabling Nagle", "UDP"], 1, "Protocol heartbeats (AMQP, HTTP/2 PING) and timeouts detect dead peers at the app level."),
],
'nc-vs-telnet': [
 ("What is telnet, really?", ["A raw TCP pipe", "A client for the Telnet protocol, with option negotiation", "A port scanner", "An SSH replacement"], 1, "telnet speaks the Telnet protocol; it may send bytes you didn't type."),
 ("What does nc -vz host port check?", ["DNS only", "Whether a TCP connection can be opened, without sending data", "HTTP status", "ICMP reachability"], 1, "-z connects and closes; -v reports the result."),
 ("A connection 'timed out' rather than 'refused' usually means...", ["Nothing is listening", "Nothing answered at all: filtered, dropped or unroutable", "TLS error", "Wrong protocol"], 1, "Refused means a host replied with RST; a timeout means silence."),
],
'ebpf': [
 ("Why is eBPF considered safe to run in the kernel?", ["It runs in user space", "The verifier proves programs terminate and only access allowed memory", "It's sandboxed by containers", "It's interpreted slowly"], 1, "The verifier rejects unsafe programs before they're loaded, then the JIT compiles them."),
 ("How do eBPF programs share data with user space?", ["Files in /tmp", "Maps and ring buffers", "Signals", "Shared libraries"], 1, "Maps (hash, array, ring buffer) are the bridge between kernel and user space."),
 ("Which of these is a common eBPF hook for fast packet processing?", ["cron", "XDP", "systemd", "inotify"], 1, "XDP runs at the driver level, before the kernel network stack."),
],
'linux-kernel-7-0': [
 ("Why do most clusters see a new kernel later than desktops?", ["Kernels are banned on servers", "Node images follow long-term-support kernels", "Kubernetes pins kernels", "Containers ship kernels"], 1, "Managed node images track LTS kernels and validated releases."),
 ("What does a container use: its own kernel or the host's?", ["Its own", "The host's", "A copy of the host's", "A virtual one"], 1, "Containers share the node's kernel, which is why kernel features matter for every pod."),
 ("Which language became a stable part of kernel development?", ["Go", "Rust", "Zig", "C++"], 1, "Rust support moved out of the experimental phase."),
],
'azure-linux-vs-amazon-linux': [
 ("What do Azure Linux and Amazon Linux have in common?", ["Same codebase", "Both are vendor-maintained distros tuned for their own cloud", "Both are Debian-based", "Both are Windows"], 1, "Each cloud ships its own minimal, supported distro for nodes and VMs."),
 ("What's the main reason to move AKS node pools to Azure Linux?", ["It's required", "A smaller, Microsoft-supported image with fewer packages to patch", "More features than Ubuntu", "Cheaper VMs"], 1, "Smaller images mean less attack surface and a single vendor for support."),
 ("How do you migrate a node pool's OS safely?", ["In place with apt", "Add a new pool, cordon and drain the old one", "Restart the nodes", "Edit the VMSS image directly"], 1, "A new pool plus drain respects PDBs and lets you roll back."),
],
'sys-ptrace': [
 ("Why does strace fail with 'Operation not permitted' in a default debug container?", ["strace is broken", "The container lacks the SYS_PTRACE capability", "The pod is not running", "SELinux is off"], 1, "Attaching with ptrace needs CAP_SYS_PTRACE, which baseline doesn't add."),
 ("Which kubectl debug profile adds SYS_PTRACE?", ["baseline", "general", "restricted", "netadmin"], 1, "The general profile adds SYS_PTRACE; baseline and restricted don't."),
 ("What else limits who can ptrace whom on Linux?", ["cgroups", "Yama's ptrace_scope", "iptables", "DNS"], 1, "kernel.yama.ptrace_scope restricts tracing even for the same user."),
],
'pod-anti-affinity-vs-topology-spread-constraints': [
 ("Required anti-affinity on zone, 4 replicas, 3 zones. What happens?", ["All schedule", "The fourth replica stays Pending", "Two share a zone", "The deployment fails"], 1, "Required rules are hard: with no zone left, the scheduler can't place it."),
 ("What do topology spread constraints express instead?", ["Never together", "Keep the counts balanced within a maximum skew", "Always together", "Node affinity"], 1, "maxSkew limits how uneven the spread may get, without forbidding sharing."),
 ("Do these rules rebalance pods that are already running?", ["Yes, continuously", "No, they only apply at scheduling time", "Only on weekends", "Only with a PDB"], 1, "Rebalancing needs a descheduler or a rollout."),
],
'pss-psa-and-psp': [
 ("What replaced PodSecurityPolicy?", ["OPA only", "Pod Security Standards enforced by Pod Security Admission", "NetworkPolicy", "RBAC"], 1, "PSP was removed in 1.25; PSA applies the standards per namespace."),
 ("What are PSA's three modes?", ["allow, deny, log", "enforce, audit, warn", "strict, loose, off", "on, off, dry-run"], 1, "Enforce rejects, audit records, warn shows warnings to the user."),
 ("How do you see what restricted would break before enforcing?", ["Enforce and wait", "A server-side dry run of the namespace label", "Read every manifest", "Restart pods"], 1, "kubectl label --dry-run=server lists violating pods without changing anything."),
],
'ingress-vs-gateway-api': [
 ("Who owns which part in Gateway API?", ["One team owns everything", "Infra owns GatewayClass, platform owns Gateway, app teams own Routes", "Only cluster admins", "Developers own GatewayClass"], 1, "The resources map to roles, which Ingress never did."),
 ("A route shows ResolvedRefs=False BackendNotFound. What's wrong?", ["The Gateway is down", "The backend Service reference doesn't exist", "TLS expired", "DNS"], 1, "The route attached but points at a Service name that isn't there."),
 ("Why plan a migration off ingress-nginx?", ["It's slow", "The project was retired", "It doesn't support TLS", "It needs Windows"], 1, "With ingress-nginx retired, new work should target Gateway API implementations."),
],
'cilium-killed-service-meshes-and-ingress-controllers': [
 ("What made sidecar meshes expensive?", ["Licences", "A proxy in every pod: memory, CPU, latency and operational load", "DNS lookups", "Larger images"], 1, "Per-pod proxies multiply resource use and complicate upgrades."),
 ("Where does Cilium enforce most of its networking?", ["In iptables only", "In eBPF in the kernel, with Envoy for L7 where needed", "In the app", "In a central proxy"], 1, "eBPF handles L3/L4; a per-node Envoy handles L7 policy and Gateway API."),
 ("When do you still want a full service mesh?", ["Never", "When you need advanced per-request traffic control and mTLS features beyond Cilium's", "For DNS", "For storage"], 1, "Rich L7 traffic management can still justify a mesh."),
],
'cilium-in-practice': [
 ("How does Cilium identify pods for policy?", ["By IP address", "By identities derived from labels", "By node name", "By container ID"], 1, "Identities survive IP churn: a restart changes the IP, not the identity."),
 ("A pod restarts with a new IP. What changes in the policy map?", ["Every rule is rewritten", "Nothing; only the IP-to-identity cache entry changes", "The policy is deleted", "The node restarts"], 1, "Policy is keyed by identity, so only ipcache updates."),
 ("Which tool shows why a packet was dropped?", ["kubectl logs", "hubble observe --verdict DROPPED", "ping", "nslookup"], 1, "Hubble shows source and destination identities, port and the drop reason."),
],
'ckad-vs-cka': [
 ("Which exam focuses on running the cluster itself?", ["CKAD", "CKA", "KCNA", "CKS"], 1, "CKA covers installation, upgrades, etcd backup and troubleshooting nodes."),
 ("What saves the most time in both exams?", ["Writing YAML from memory", "Generating manifests with kubectl create --dry-run=client -o yaml", "Reading docs for every task", "Using a GUI"], 1, "Imperative generation gives a correct skeleton in seconds."),
 ("What format are both exams?", ["Multiple choice", "Hands-on tasks in real clusters", "Essay", "Oral"], 1, "Both are performance-based, solved in a terminal."),
],
'kcna-vs-kcsa': [
 ("What format are KCNA and KCSA?", ["Hands-on labs", "Multiple-choice exams", "Essays", "Interviews"], 1, "Both associate exams are multiple choice."),
 ("Which focuses on security?", ["KCNA", "KCSA", "CKAD", "CKA"], 1, "KCSA covers cluster, workload and supply-chain security concepts."),
 ("Why can they be harder than expected?", ["They need coding", "Broad scope: many projects and concepts, worded precisely", "They're timed at 10 minutes", "They need a cluster"], 1, "Breadth and precise wording catch people who only know their daily tools."),
],
'ping-is-usually-useless': [
 ("Why does ping to a Service ClusterIP fail even when the Service works?", ["The Service is broken", "ClusterIPs answer on their ports, not to ICMP", "DNS fails", "The pod is down"], 1, "A ClusterIP is a virtual address for TCP/UDP ports; ICMP isn't forwarded."),
 ("What's a better first test?", ["traceroute", "nc -vz to the actual port", "arp", "ifconfig"], 1, "Connecting to the real port tests what the application needs."),
 ("When is ping still useful?", ["Never", "Checking basic reachability and latency between hosts that allow ICMP", "Testing HTTP", "Testing TLS"], 1, "Between hosts that answer ICMP, it's a quick reachability and latency check."),
],
'ss-vs-lsof': [
 ("Which command lists listening TCP sockets quickly?", ["ls -l", "ss -ltn", "ps aux", "df -h"], 1, "ss reads socket state from the kernel directly."),
 ("df says the disk is full but du can't find the files. What's likely?", ["Disk corruption", "Deleted files still held open by a process", "Inode limit", "A mount bug"], 1, "lsof +L1 finds deleted-but-open files; restarting the process frees the space."),
 ("Why can ss be missing in a container?", ["It's Linux-only", "Minimal images don't include iproute2", "Containers have no sockets", "It needs root"], 1, "Bring it in with a debug container or nsenter from the node."),
],
'azure-entra-id-explained': [
 ("What's the best credential for workloads on AKS?", ["A client secret in a Secret", "Workload identity with a federated managed identity", "A user's password", "A shared key"], 1, "Federation lets the pod's ServiceAccount token be exchanged without any stored secret."),
 ("Azure RBAC vs Entra roles: which grants access to Azure resources?", ["Entra roles", "Azure RBAC role assignments", "Both equally", "Neither"], 1, "Entra roles govern the directory; Azure RBAC governs subscriptions and resources."),
 ("App registration vs enterprise application:", ["Same thing", "The app's definition vs its instance (service principal) in a tenant", "Two unrelated objects", "Both are users"], 1, "A registration defines the app; the enterprise app is its service principal."),
],
'terraform-lessons': [
 ("Why apply exactly the plan reviewed in CI?", ["It's faster", "So what runs is what was reviewed, not a fresh plan", "Terraform requires it", "To save state"], 1, "terraform apply tfplan avoids surprises between review and apply."),
 ("A plan shows -/+ on a database. What does it mean?", ["An update in place", "Destroy and recreate: a replacement", "A no-op", "A refresh"], 1, "-/+ means replacement, often forced by one attribute."),
 ("How should you refactor resource addresses?", ["terraform state mv by hand", "moved blocks in code", "Delete and recreate", "Edit the state file"], 1, "moved blocks are reviewed and reproducible."),
],
'graceful-termination': [
 ("Why do requests fail during rollouts without a preStop hook?", ["Pods start slowly", "SIGTERM arrives before every proxy has removed the pod's endpoint", "DNS caching", "Readiness probes"], 1, "Endpoint removal and SIGTERM start at the same time; the network is slower."),
 ("What does a short preStop sleep buy you?", ["Faster shutdown", "Time for the endpoint to disappear before the app stops", "More replicas", "Longer grace period"], 1, "The pod keeps serving while traffic drains away, then gets SIGTERM."),
 ("What happens when terminationGracePeriodSeconds runs out?", ["Nothing", "The kubelet sends SIGKILL", "The pod restarts", "The node drains"], 1, "After the grace period, the process is killed."),
],
'how-containers-are-created': [
 ("Which kernel feature limits a container's memory?", ["Namespaces", "cgroups", "chroot", "seccomp"], 1, "cgroups enforce limits; namespaces only change what a process sees."),
 ("Which namespaces do containers in one pod share?", ["None", "Network, IPC and UTS, held by the pause container", "Mount and PID", "All of them"], 1, "That's why containers in a pod talk over localhost."),
 ("Why pivot_root instead of chroot?", ["It's older", "It actually swaps the root and lets the old one be unmounted", "It's faster to type", "chroot needs root"], 1, "chroot is escapable; pivot_root changes the mount namespace's root."),
],
'mirror-pods': [
 ("You delete the kube-apiserver pod. What happens?", ["The API server stops", "Only the mirror object is deleted; the kubelet keeps the static pod and recreates the mirror", "The node reboots", "etcd is wiped"], 1, "Static pods are run from files by the kubelet; the API only shows a mirror."),
 ("How do you really stop a static pod?", ["kubectl delete", "Move its manifest out of the kubelet's static pod directory", "Scale it to zero", "Cordon the node"], 1, "The file is the source of truth."),
 ("Where are static pod manifests on kubeadm clusters?", ["/var/lib/etcd", "/etc/kubernetes/manifests", "/opt/cni/bin", "/var/log/pods"], 1, "The kubelet watches that directory."),
],
'kubernetes-paths-etc-vs-var-lib': [
 ("What lives under /etc/kubernetes?", ["Container logs", "Cluster configuration: kubeconfigs, PKI, static pod manifests", "Images", "etcd data"], 1, "/etc holds configuration; /var/lib holds state."),
 ("Where does etcd keep its data on kubeadm control planes?", ["/etc/etcd", "/var/lib/etcd", "/tmp/etcd", "/run/etcd"], 1, "Back it up with etcdctl snapshot save."),
 ("Container logs on a node are found under...", ["/var/log/pods and /var/log/containers", "/etc/logs", "/opt/logs", "/var/lib/kubelet/logs"], 0, "The runtime writes there; agents like Fluent Bit tail those files."),
],
'poddisruptionbudget': [
 ("What does a PDB protect against?", ["Crashes", "Voluntary disruptions through the Eviction API (drains, upgrades)", "Node failures", "OOM kills"], 1, "Crashes and deletes don't go through eviction, so PDBs don't apply."),
 ("One replica with minAvailable: 1. What happens on drain?", ["It moves instantly", "Allowed disruptions is 0, so the drain retries forever", "The PDB is ignored", "The pod is deleted"], 1, "That's the single-replica trap: upgrades stall."),
 ("What does the drain do when an eviction is refused?", ["Gives up immediately", "Retries until it succeeds or times out", "Deletes the pod", "Cordons another node"], 1, "The Eviction API returns 429 and kubectl drain retries."),
],
'localhost-is-not-127-0-0-1': [
 ("What does localhost usually resolve to first on modern systems?", ["127.0.0.1", "::1", "0.0.0.0", "The pod IP"], 1, "With IPv6 enabled, ::1 often comes first."),
 ("A server binds 127.0.0.1 and the client connects to localhost. What can fail?", ["Nothing", "The client tries ::1 first and gets connection refused", "DNS times out", "TLS fails"], 1, "Good clients fall back to IPv4; many don't."),
 ("What's the safest fix?", ["Disable IPv6 everywhere", "Use an explicit address (127.0.0.1) or bind both families", "Restart the pod", "Use a Service"], 1, "Be explicit on both sides."),
],
'disable-enableservicelinks-ephemeral-environments': [
 ("What does enableServiceLinks do?", ["Enables DNS", "Injects environment variables for every Service in the namespace", "Links pods together", "Enables NetworkPolicy"], 1, "Docker-links-style variables like REDIS_PORT=tcp://… for each Service."),
 ("Why does it hurt in busy preview namespaces?", ["It's slow DNS", "Hundreds of variables slow startup and can override app config", "It breaks probes", "It uses more CPU on nodes"], 1, "A Service named redis even sets REDIS_PORT, breaking apps that expect a number."),
 ("How do you turn it off?", ["Delete Services", "Set enableServiceLinks: false in the pod spec", "Use a ConfigMap", "Restart kubelet"], 1, "Apps should use DNS names instead."),
],
'service-vs-gateway-api': [
 ("What does a Service provide?", ["L7 routing", "A stable virtual IP and DNS name in front of a set of pods", "TLS", "Authentication"], 1, "Services are L4 load balancing to endpoints."),
 ("What is GAMMA?", ["A CNI", "Gateway API applied to east-west (service-to-service) traffic", "A monitoring tool", "A scheduler"], 1, "Routes attach to Services to split or route internal traffic."),
 ("Where do a Service's backend pod IPs live?", ["In the Service spec", "In EndpointSlices", "In ConfigMaps", "In the Ingress"], 1, "The EndpointSlice controller keeps them in sync with ready pods."),
],
'observability-in-practice': [
 ("Which recipe fits a request-serving service?", ["USE", "RED: rate, errors, duration", "CRUD", "SOLID"], 1, "RED for services; USE for resources."),
 ("Why are labels like user_id dangerous on metrics?", ["They leak data only", "Each value creates a new time series: cardinality explodes", "Prometheus rejects them", "They slow logs"], 1, "Unbounded labels multiply series and memory."),
 ("What links a metric spike to an exact slow request?", ["Logs only", "Exemplars carrying trace IDs", "Dashboards", "Alerts"], 1, "Click the exemplar dot and open the trace."),
],
'opentelemetry-from-zero-to-production': [
 ("What is OpenTelemetry not?", ["A set of SDKs", "A storage backend", "A protocol", "A collector"], 1, "It produces and moves telemetry; you still need a backend."),
 ("Which Collector processor should come first?", ["batch", "memory_limiter", "k8sattributes", "tail_sampling"], 1, "It refuses data before the Collector runs out of memory."),
 ("Why does tail sampling need the loadbalancing exporter?", ["To encrypt", "All spans of a trace must reach the same gateway replica", "To compress", "To retry"], 1, "It routes by trace ID so each replica sees complete traces."),
],
'sre-slos-error-budgets-and-incidents': [
 ("A 99.9% SLO over 30 days allows how much failure?", ["4 minutes", "About 43 minutes", "7 hours", "1 day"], 1, "0.1% of 43,200 minutes is 43.2 minutes."),
 ("Why use multi-window burn-rate alerts?", ["Fewer dashboards", "Long windows prove significance, short windows prove it's still happening", "They're cheaper", "Prometheus requires it"], 1, "They page on real budget burn and resolve quickly after a fix."),
 ("During an incident, what comes first?", ["Root cause", "Mitigation: stop the user impact", "The postmortem", "Blame"], 1, "Roll back or fail over first; understand later."),
],
'cluster-api': [
 ("Where do Cluster API controllers run?", ["In every workload cluster", "In a management cluster", "On your laptop only", "In etcd"], 1, "The management cluster holds the Cluster objects and cloud credentials."),
 ("How does Cluster API upgrade Kubernetes?", ["In place with apt", "By replacing machines: control plane first, then workers", "By restarting kubelets", "By editing etcd"], 1, "Immutable machines: new ones join, old ones drain and go."),
 ("Is clusterctl move a backup?", ["Yes", "No, it's a migration of Cluster API objects between clusters", "Only with Velero", "Only on Azure"], 1, "Back up the management cluster separately."),
],
'crossplane-v2': [
 ("What changed for XRs in Crossplane v2?", ["They were removed", "They're namespaced by default and claims are gone", "They need Terraform", "They're cluster-scoped only"], 1, "Namespaced XRs make RBAC and multi-tenancy simpler."),
 ("Someone changes a managed resource in the cloud portal. What does Crossplane do?", ["Nothing", "Reverts it on the next reconcile", "Deletes it", "Pauses"], 1, "Continuous reconciliation corrects drift."),
 ("How do you protect a database from deletion when its XR is deleted?", ["You can't", "Leave Delete out of the managed resource's management policies", "Use a ConfigMap", "Scale to zero"], 1, "Without Delete, the cloud resource is orphaned instead of destroyed."),
],
}

import hashlib, json, pathlib, re, sys

def shuffled(slug, i, options, answer):
    # Deterministic shuffle, so the right answer isn't always in the same place and rebuilds are stable.
    order = sorted(range(len(options)), key=lambda k: hashlib.sha1(f'{slug}:{i}:{k}'.encode()).hexdigest())
    return [options[k] for k in order], order.index(answer)
root = pathlib.Path(__file__).resolve().parents[2] / 'src/content/devlog'
for slug, qs in Q.items():
    p = root / f'{slug}.md'
    s = p.read_text()
    m = re.match(r'---\n(.*?)\n---\n', s, re.S)
    front = re.sub(r'^quiz:\n(?:[ ]{2,}.*\n)*', '', m.group(1) + '\n', flags=re.M).rstrip('\n')
    items = []
    for i, (q, o, a, w) in enumerate(qs):
        o2, a2 = shuffled(slug, i, o, a)
        js = lambda v: json.dumps(v, ensure_ascii=False)  # JSON strings are valid YAML double-quoted scalars
        items.append('\n'.join([f'  - q: {js(q)}', '    options:', *[f'      - {js(x)}' for x in o2], f'    answer: {a2}', f'    why: {js(w)}']))
    lines = '\n'.join(items)
    p.write_text(f'---\n{front}\nquiz:\n{lines}\n---\n' + s[m.end():])
missing = sorted(f.stem for f in root.glob('*.md') if f.stem not in Q)
print(len(Q), 'quizzes; missing:', missing)
