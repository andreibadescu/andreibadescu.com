/**
 * Banner scenes for devlog posts: a brand mark on the left and a small architecture scene on the right,
 * drawn with the official Kubernetes icons (public/devlog/icons/k8s, Apache-2.0 / CC-BY-4.0) and
 * simple-icons brand glyphs (CC0). A scene is a left-to-right list; an inner array is a vertical stack.
 */
export type Brand =
  | 'kubernetes' | 'cilium' | 'argo' | 'opentelemetry' | 'prometheus' | 'grafana' | 'linux' | 'terraform'
  | 'rabbitmq' | 'wireshark' | 'containerd' | 'cncf' | 'gnubash' | 'ebpf' | 'azure' | 'aws' | 'crossplane' | 'sre';

export type Node = { icon: string; label: string };
export type Scene = { brand: Brand; caption: string; scene: (Node | Node[])[] };

const n = (icon: string, label: string): Node => ({ icon, label });

export const banners: Record<string, Scene> = {
  'rabbitmq-on-kubernetes': { brand: 'rabbitmq', caption: 'exchanges · queues · acks', scene: [n('pod', 'producer'), n('sts', 'broker'), [n('pod', 'consumer'), n('pod', 'consumer')]] },
  'wireshark-for-kubernetes': { brand: 'wireshark', caption: 'packet capture', scene: [n('pod', 'client'), n('node', 'node'), n('pod', 'server')] },
  'remote-debugging-containers': { brand: 'kubernetes', caption: 'kubectl debug', scene: [n('user', 'you'), n('pod', 'app'), n('pod', 'debugger')] },
  'canary-deployments-part-1': { brand: 'argo', caption: 'progressive delivery', scene: [n('user', 'users'), n('ing', 'gateway'), [n('rs', 'stable 95%'), n('rs', 'canary 5%')]] },
  'canary-deployments-argo-rollouts-part-2': { brand: 'argo', caption: 'Argo Rollouts', scene: [n('ing', 'gateway'), n('svc', 'service'), [n('rs', 'stable'), n('rs', 'canary')]] },
  'isolating-traffic-to-a-single-pod': { brand: 'kubernetes', caption: 'one pod, raw bytes', scene: [n('user', 'you'), n('svc', 'service'), [n('pod', 'pod-a'), n('pod', 'pod-b')]] },
  'two-layer-load-balancer-architecture': { brand: 'kubernetes', caption: 'L4 + L7', scene: [n('user', 'clients'), n('ing', 'proxies'), n('svc', 'service'), [n('pod', 'pod'), n('pod', 'pod')]] },
  'distributing-load-by-killing-connections': { brand: 'kubernetes', caption: 'connection rebalancing', scene: [n('user', 'clients'), n('svc', 'service'), [n('pod', 'busy'), n('pod', 'busy'), n('pod', 'new')]] },
  'tcp-hanging-keepalive-timeouts': { brand: 'linux', caption: 'TCP keepalive', scene: [n('pod', 'consumer'), n('node', 'load balancer'), n('pod', 'broker')] },
  'nc-vs-telnet': { brand: 'gnubash', caption: 'nc · telnet', scene: [n('user', 'you'), n('svc', 'service'), n('pod', 'port 5432')] },
  ebpf: { brand: 'ebpf', caption: 'programs in the kernel', scene: [n('pod', 'workloads'), n('node', 'kernel hooks'), n('ds', 'agent')] },
  'linux-kernel-7-0': { brand: 'linux', caption: 'Linux 7.0', scene: [n('node', 'node'), n('pod', 'containers'), n('ds', 'drivers')] },
  'azure-linux-vs-amazon-linux': { brand: 'azure', caption: 'node operating systems', scene: [n('node', 'Azure Linux'), n('node', 'Amazon Linux')] },
  'sys-ptrace': { brand: 'linux', caption: 'ptrace', scene: [n('pod', 'debugger'), n('pod', 'target'), n('psp', 'capabilities')] },
  'pod-anti-affinity-vs-topology-spread-constraints': { brand: 'kubernetes', caption: 'scheduling', scene: [n('deploy', 'deployment'), [n('node', 'zone a'), n('node', 'zone b'), n('node', 'zone c')]] },
  'pss-psa-and-psp': { brand: 'kubernetes', caption: 'Pod Security', scene: [n('ns', 'namespace'), n('psp', 'admission'), n('pod', 'pod')] },
  'ingress-vs-gateway-api': { brand: 'kubernetes', caption: 'Gateway API', scene: [n('user', 'clients'), n('ing', 'gateway'), n('svc', 'service'), n('pod', 'pods')] },
  'cilium-killed-service-meshes-and-ingress-controllers': { brand: 'cilium', caption: 'one datapath', scene: [n('pod', 'pod'), n('netpol', 'policy'), n('pod', 'pod')] },
  'cilium-in-practice': { brand: 'cilium', caption: 'identities · Hubble', scene: [n('pod', 'api'), n('netpol', 'policy'), n('pod', 'postgres')] },
  'ckad-vs-cka': { brand: 'kubernetes', caption: 'certifications', scene: [n('deploy', 'CKAD'), n('node', 'CKA'), n('etcd', 'etcd')] },
  'kcna-vs-kcsa': { brand: 'cncf', caption: 'associate exams', scene: [n('pod', 'KCNA'), n('role', 'KCSA'), n('secret', 'secrets')] },
  'ping-is-usually-useless': { brand: 'gnubash', caption: 'ICMP is not TCP', scene: [n('user', 'you'), n('svc', 'ClusterIP'), n('pod', 'port 80')] },
  'ss-vs-lsof': { brand: 'linux', caption: 'sockets · files', scene: [n('node', 'node'), n('pod', 'process'), n('vol', 'files')] },
  'azure-entra-id-explained': { brand: 'azure', caption: 'identity', scene: [n('user', 'user'), n('sa', 'workload'), n('secret', 'Key Vault')] },
  'terraform-lessons': { brand: 'terraform', caption: 'infrastructure as code', scene: [n('crd', 'modules'), n('node', 'plan'), [n('vol', 'state'), n('sc', 'resources')]] },
  'graceful-termination': { brand: 'kubernetes', caption: 'SIGTERM · preStop', scene: [n('svc', 'service'), [n('pod', 'old'), n('pod', 'new')]] },
  'how-containers-are-created': { brand: 'containerd', caption: 'namespaces · cgroups', scene: [n('node', 'kubelet'), n('ds', 'containerd'), n('pod', 'process')] },
  'mirror-pods': { brand: 'kubernetes', caption: 'static pods', scene: [n('node', 'kubelet'), n('control-plane', 'API server'), n('pod', 'mirror')] },
  'kubernetes-paths-etc-vs-var-lib': { brand: 'linux', caption: 'node paths', scene: [n('node', 'node'), n('cm', '/etc'), n('vol', '/var/lib')] },
  poddisruptionbudget: { brand: 'kubernetes', caption: 'voluntary disruptions', scene: [n('node', 'draining'), n('quota', 'PDB'), [n('pod', 'pod'), n('pod', 'pod')]] },
  'localhost-is-not-127-0-0-1': { brand: 'linux', caption: '::1 vs 127.0.0.1', scene: [n('pod', 'client'), n('ep', 'localhost'), n('pod', 'server')] },
  'disable-enableservicelinks-ephemeral-environments': { brand: 'kubernetes', caption: 'service links', scene: [n('ns', 'preview'), [n('svc', 'svc'), n('svc', 'svc'), n('svc', 'svc')], n('pod', 'pod')] },
  'service-vs-gateway-api': { brand: 'kubernetes', caption: 'layers', scene: [n('ing', 'gateway'), n('svc', 'service'), n('ep', 'endpoints'), n('pod', 'pods')] },
  'observability-in-practice': { brand: 'grafana', caption: 'metrics · logs · traces', scene: [[n('pod', 'apps'), n('node', 'nodes')], n('ds', 'collectors'), n('sts', 'stores')] },
  'opentelemetry-from-zero-to-production': { brand: 'opentelemetry', caption: 'collector pipeline', scene: [n('pod', 'services'), n('ds', 'agent'), n('deploy', 'gateway'), n('sts', 'backends')] },
  'sre-slos-error-budgets-and-incidents': { brand: 'sre', caption: 'SLOs · error budgets', scene: [n('user', 'users'), n('svc', 'service'), n('hpa', 'budget')] },
  'cluster-api': { brand: 'kubernetes', caption: 'clusters as resources', scene: [n('control-plane', 'management'), [n('node', 'cluster a'), n('node', 'cluster b'), n('node', 'cluster c')]] },
  'crossplane-v2': { brand: 'crossplane', caption: 'your own cloud APIs', scene: [n('crd', 'XR'), n('deploy', 'composition'), [n('sc', 'database'), n('secret', 'secret')]] },
};

const fallback: Scene = { brand: 'kubernetes', caption: 'Kubernetes', scene: [n('user', 'users'), n('svc', 'service'), [n('pod', 'pod'), n('pod', 'pod')]] };
export const bannerFor = (slug: string): Scene => banners[slug] ?? fallback;
