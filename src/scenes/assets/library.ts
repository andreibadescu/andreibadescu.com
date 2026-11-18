/**
 * The 3D asset library: every Kubernetes object the devlog draws, as the object itself in 3D (no pedestals).
 * Sizes are in units of S, the object size; the floor is y = 0 and the object stands at the origin.
 */
import type { Scene, Tone } from '../engine';
import { GLYPHS } from './glyphs';
import { box, circle, cylinder, type Face, type Item, mix, panel, type Part, render, shade, TONE, toScreen, type V3 } from './kit';

export type AssetDef = {
  name: string;
  /** One line on what it is, for the gallery. */
  what: string;
  /** turn: slowly rotates; sway: faces you and sways; still: stays put (round things). */
  motion: 'turn' | 'sway' | 'still';
  /** Footprint radius and height, in units of S (used for shadows, labels, links and the layout check). */
  r: number;
  h: number;
  /** Panels and signs are built facing +z and turned to face the viewer. */
  faceViewer?: boolean;
  /** Upright 3D version of an official Kubernetes icon glyph (its file name in public/devlog/icons/k8s). */
  glyph?: string;
  parts?: (S: number, t: number) => Part[];
};

const cube = (e: number, x = 0, z = 0, y = 0): Part => ({ faces: box(x, y, z, e, e, e) });
const front = (S: number, d: number) => d * S;
const ring = (S: number, t: number, y: number, r0: number, r1: number, seg = 22, span = (5 / 3) * Math.PI): Part[] => {
  const ph = t * 1.1;
  const parts: Part[] = [];
  for (let i = 0; i < seg; i++) {
    const a0 = ph + (i * span) / seg;
    const a1 = ph + ((i + 1) * span) / seg;
    const p = (r: number, a: number): V3 => [r * Math.cos(a), y, r * Math.sin(a)];
    parts.push({ faces: [{ verts: [p(r0 * S, a0), p(r1 * S, a0), p(r1 * S, a1), p(r0 * S, a1)], normal: [0, 1, 0] }], top: '#dfe8ff' });
  }
  // the arrow head at the end of the ring
  const a = ph + span;
  const tip: V3 = [((r0 + r1) / 2) * S * Math.cos(a + 0.35), y, ((r0 + r1) / 2) * S * Math.sin(a + 0.35)];
  const o: V3 = [(r0 - 0.06) * S * Math.cos(a), y, (r0 - 0.06) * S * Math.sin(a)];
  const i2: V3 = [(r1 + 0.06) * S * Math.cos(a), y, (r1 + 0.06) * S * Math.sin(a)];
  parts.push({ faces: [{ verts: [o, i2, tip], normal: [0, 1, 0] }], top: '#dfe8ff' });
  return parts;
};
const arrowLines = (x: number, z0: number, z1: number, y: number, S: number) => [
  { pts: [[x, y, z0], [x, y, z1]] as V3[], stroke: 'base', cls: 'a-line a-thick' },
  { pts: [[x - 0.07 * S, y, z1 + 0.09 * S], [x, y, z1], [x + 0.07 * S, y, z1 + 0.09 * S]] as V3[], stroke: 'base', cls: 'a-line a-thick' },
];
const sheet = (S: number, lines: number): Part[] => {
  const w = 0.56 * S;
  const h = 0.72 * S;
  const z = 0.026 * S;
  const fold = 0.13 * S;
  const body = box(0, 0, 0, w, h, 0.05 * S).map((f) => ({ ...f, cls: f.normal[2] === 1 ? 'a-front a-sheet' : 'a-face a-sheet' }));
  const corner: Face = { verts: [[w / 2 - fold, h, z + 0.001], [w / 2, h - fold, z + 0.001], [w / 2 - fold, h - fold, z + 0.001]], normal: [0, 0, 1], cls: 'a-fold' };
  const text = Array.from({ length: lines }, (_, i) => ({ pts: [[-w / 2 + 0.08 * S, h - 0.2 * S - i * 0.11 * S, z + 0.002], [w / 2 - (i === lines - 1 ? 0.22 : 0.08) * S, h - 0.2 * S - i * 0.11 * S, z + 0.002]] as V3[], stroke: 'base', cls: 'a-line a-text' }));
  return [{ faces: [...body, corner], lines: text, base: '#f3f6fd', top: '#ffffff' }];
};

export const ASSETS: Record<string, AssetDef> = {
  pod: { name: 'Pod', what: 'The smallest thing Kubernetes runs: one or more containers sharing a network and storage.', motion: 'turn', r: 0.42, h: 0.6, parts: (S) => [cube(0.6 * S)] },
  service: {
    name: 'Service',
    what: 'A stable name and address in front of a changing set of pods.',
    motion: 'sway',
    faceViewer: true,
    r: 0.56,
    h: 0.76,
    parts: (S) => {
      const u = 0.55 * S;
      const rects: [number, number, number, number][] = [
        [-0.22, 0.58, 0.22, 0.98], [-0.05, 0.32, 0.05, 0.58], [-0.75, 0.22, 0.75, 0.32], [-0.75, 0.05, -0.65, 0.22], [-0.05, 0.05, 0.05, 0.22],
        [0.65, 0.05, 0.75, 0.22], [-0.95, -0.4, -0.45, 0.05], [-0.25, -0.4, 0.25, 0.05], [0.45, -0.4, 0.95, 0.05],
      ];
      return [{ faces: panel(rects.map(([a, b, c, d]) => [a * u, (b + 0.4) * u, c * u, (d + 0.4) * u]), 0.16 * S) }];
    },
  },
  deployment: { name: 'Deployment', what: 'Keeps a set of identical pods running and rolls out new versions; the ring is the reconcile loop.', motion: 'sway', r: 0.62, h: 0.55, parts: (S, t) => [cube(0.46 * S), ...ring(S, t, 0.22 * S, 0.48, 0.6)] },
  replicaset: { name: 'ReplicaSet', what: 'Makes sure exactly N copies of a pod exist.', motion: 'turn', r: 0.52, h: 0.36, parts: (S) => [cube(0.34 * S, -0.24 * S, 0.14 * S), cube(0.34 * S, 0.24 * S, 0.14 * S), cube(0.34 * S, 0, -0.27 * S)] },
  statefulset: { name: 'StatefulSet', what: 'Pods with stable names and their own storage, started in order.', motion: 'turn', r: 0.42, h: 0.56, parts: (S) => [{ faces: cylinder(0, 0, 0.4 * S, 0.4 * S, 0, 0.12 * S) }, cube(0.42 * S, 0, 0, 0.12 * S)] },
  daemonset: {
    name: 'DaemonSet',
    what: 'One pod on every node (or every matching node).',
    motion: 'turn',
    r: 0.5,
    h: 0.42,
    parts: (S) => [
      { ...cube(0.28 * S, -0.3 * S, -0.12 * S), base: '#9db8f2' },
      { ...cube(0.28 * S, -0.08 * S, -0.36 * S), base: '#9db8f2' },
      cube(0.42 * S, 0.12 * S, 0.12 * S),
    ],
  },
  job: { name: 'Job', what: 'Runs pods until a task completes, then stops.', motion: 'turn', r: 0.37, h: 0.52, parts: (S) => [{ ...cube(0.52 * S), lines: [{ pts: [[-0.15 * S, 0.521 * S, 0.02 * S], [-0.04 * S, 0.521 * S, 0.13 * S], [0.17 * S, 0.521 * S, -0.12 * S]], cls: 'a-line a-thick' }] }] },
  cronjob: {
    name: 'CronJob',
    what: 'Creates Jobs on a schedule.',
    motion: 'turn',
    r: 0.37,
    h: 0.52,
    parts: (S) => [
      {
        ...cube(0.52 * S),
        lines: [
          { pts: circle(0, 0.521 * S, 0, 0.18 * S, 24), closed: true, cls: 'a-line a-thick' },
          { pts: [[0, 0.521 * S, 0], [0, 0.521 * S, -0.12 * S]], cls: 'a-line a-thick' },
          { pts: [[0, 0.521 * S, 0], [0.09 * S, 0.521 * S, 0]], cls: 'a-line a-thick' },
        ],
      },
    ],
  },
  node: {
    name: 'Node',
    what: 'A machine (VM or server) that runs pods; the kubelet lives here.',
    motion: 'sway',
    faceViewer: true,
    r: 0.58,
    h: 0.42,
    parts: (S) => [
      { faces: box(0, 0, 0, 0.95 * S, 0.4 * S, 0.6 * S).map((f) => (f.normal[2] === 1 ? { ...f, cls: 'a-front' } : f)), lines: [0.1, 0.2, 0.3].map((y) => ({ pts: [[-0.38 * S, y * S, 0.301 * S], [0.12 * S, y * S, 0.301 * S]] as V3[], cls: 'a-line' })) },
      { faces: box(0.36 * S, 0.22 * S, 0.3 * S, 0.07 * S, 0.07 * S, 0.02 * S), base: '#3fb950', top: '#7ee787' },
    ],
  },
  namespace: {
    name: 'Namespace',
    what: 'A named area inside the cluster for a team or an app; names, quotas and policies live per namespace.',
    motion: 'sway',
    r: 0.62,
    h: 0.7,
    parts: (S) => [
      { faces: box(0, 0, 0, 1.0 * S, 0.06 * S, 0.8 * S), base: '#c3cfe4', top: '#ffffff' },
      { faces: box(0.36 * S, 0.06 * S, -0.26 * S, 0.04 * S, 0.62 * S, 0.04 * S), base: '#5b6577' },
      { faces: box(0.5 * S, 0.5 * S, -0.26 * S, 0.24 * S, 0.16 * S, 0.02 * S).map((f) => (f.normal[2] === 1 ? { ...f, cls: 'a-front' } : f)) },
    ],
  },
  configmap: { name: 'ConfigMap', what: 'Plain configuration (files or key/values) for pods.', motion: 'sway', faceViewer: true, r: 0.4, h: 0.76, parts: (S) => sheet(S, 4) },
  secret: {
    name: 'Secret',
    what: 'Like a ConfigMap, for passwords, tokens and keys.',
    motion: 'sway',
    faceViewer: true,
    r: 0.42,
    h: 0.76,
    parts: (S) => [
      ...sheet(S, 3),
      { faces: box(0.08 * S, 0.06 * S, 0.12 * S, 0.36 * S, 0.3 * S, 0.12 * S), lines: [{ pts: Array.from({ length: 13 }, (_, i) => [0.08 * S + 0.12 * S * Math.cos((Math.PI * i) / 12), 0.36 * S + 0.13 * S * Math.sin((Math.PI * i) / 12), 0.12 * S] as V3), stroke: 'base', cls: 'a-line a-shackle' }] },
    ],
  },
  pv: {
    name: 'PersistentVolume',
    what: 'A piece of storage in the cluster (a disk), with its own lifecycle.',
    motion: 'still',
    r: 0.38,
    h: 0.42,
    parts: (S) => [{ faces: cylinder(0, 0, 0.36 * S, 0.36 * S, 0, 0.42 * S), lines: [0.14, 0.28].map((y) => ({ pts: circle(0, y * S, 0, 0.361 * S, 14, -Math.PI / 4, (3 * Math.PI) / 4), cls: 'a-line' })) }],
  },
  pvc: {
    name: 'PersistentVolumeClaim',
    what: 'A pod’s request for storage, bound to a PersistentVolume.',
    motion: 'still',
    r: 0.45,
    h: 0.36,
    parts: (S) => [
      { faces: cylinder(0, 0, 0.3 * S, 0.3 * S, 0, 0.32 * S), lines: [{ pts: [[0.21 * S, 0.3 * S, 0.21 * S], [0.42 * S, 0.24 * S, 0.24 * S]], stroke: 'base', cls: 'a-line' }] },
      { faces: box(0.46 * S, 0.12 * S, 0.26 * S, 0.06 * S, 0.14 * S, 0.2 * S), base: '#f3f6fd', top: '#ffffff' },
    ],
  },
  etcd: {
    name: 'etcd',
    what: 'The cluster’s database: every object you create is stored here.',
    motion: 'still',
    r: 0.36,
    h: 0.42,
    parts: (S) => [0, 1, 2].map((i) => ({ faces: cylinder(0, 0, 0.34 * S, 0.34 * S, i * 0.145 * S, i * 0.145 * S + 0.11 * S) })),
  },
  controlplane: {
    name: 'Control plane',
    what: 'The API server, scheduler and controllers that run the cluster.',
    motion: 'sway',
    faceViewer: true,
    r: 0.38,
    h: 0.84,
    parts: (S) => [{ faces: box(0, 0, 0, 0.5 * S, 0.82 * S, 0.5 * S).map((f) => (f.normal[2] === 1 ? { ...f, cls: 'a-front' } : f)), lines: [0.2, 0.34, 0.48].map((y) => ({ pts: [[-0.17 * S, y * S, 0.251 * S], [0.1 * S, y * S, 0.251 * S]] as V3[], cls: 'a-line' })).concat([{ pts: circle(0, 0.821 * S, 0, 0.15 * S, 24), cls: 'a-line a-thick', closed: true } as never]) }],
  },
  ingress: {
    name: 'Ingress',
    what: 'HTTP routing from outside the cluster to Services.',
    motion: 'sway',
    faceViewer: true,
    r: 0.5,
    h: 0.76,
    parts: (S) => [
      { faces: box(-0.36 * S, 0, 0, 0.14 * S, 0.62 * S, 0.14 * S) },
      { faces: box(0.36 * S, 0, 0, 0.14 * S, 0.62 * S, 0.14 * S) },
      { faces: box(0, 0.62 * S, 0, 0.88 * S, 0.12 * S, 0.16 * S).map((f) => (f.normal[2] === 1 ? { ...f, cls: 'a-front' } : f)) },
      { faces: [], lines: arrowLines(0, front(S, 0.5), front(S, -0.32), 0.01 * S, S) },
    ],
  },
  gateway: {
    name: 'Gateway',
    what: 'Gateway API: a shared entry point that teams attach their own routes to.',
    motion: 'sway',
    faceViewer: true,
    r: 0.6,
    h: 0.78,
    parts: (S) => [
      { faces: box(-0.48 * S, 0, 0, 0.14 * S, 0.62 * S, 0.14 * S) },
      { faces: box(0.48 * S, 0, 0, 0.14 * S, 0.62 * S, 0.14 * S) },
      { faces: box(0, 0.62 * S, 0, 1.12 * S, 0.14 * S, 0.18 * S).map((f) => (f.normal[2] === 1 ? { ...f, cls: 'a-front' } : f)) },
      { faces: [], lines: [-0.24, 0, 0.24].flatMap((x) => arrowLines(x * S, front(S, 0.5), front(S, -0.3), 0.01 * S, S)) },
    ],
  },
  networkpolicy: {
    name: 'NetworkPolicy',
    what: 'A firewall for pods: which pods may talk to which, on which ports.',
    motion: 'sway',
    faceViewer: true,
    r: 0.5,
    h: 0.58,
    parts: (S) => [
      {
        faces: box(0, 0, 0, 0.9 * S, 0.56 * S, 0.1 * S).map((f) => (f.normal[2] === 1 ? { ...f, cls: 'a-front' } : f)),
        lines: [
          ...[0.19, 0.37].map((y) => ({ pts: [[-0.45 * S, y * S, 0.051 * S], [0.45 * S, y * S, 0.051 * S]] as V3[], cls: 'a-line' })),
          ...[-0.22, 0.22].map((x) => ({ pts: [[x * S, 0, 0.051 * S], [x * S, 0.19 * S, 0.051 * S]] as V3[], cls: 'a-line' })),
          ...[0, -0.42, 0.42].map((x) => ({ pts: [[x * S, 0.19 * S, 0.051 * S], [x * S, 0.37 * S, 0.051 * S]] as V3[], cls: 'a-line' })),
          ...[-0.22, 0.22].map((x) => ({ pts: [[x * S, 0.37 * S, 0.051 * S], [x * S, 0.56 * S, 0.051 * S]] as V3[], cls: 'a-line' })),
        ],
      },
    ],
  },
  hpa: {
    name: 'HorizontalPodAutoscaler',
    what: 'Adds or removes pods to follow load (CPU, memory or custom metrics).',
    motion: 'sway',
    faceViewer: true,
    r: 0.46,
    h: 0.68,
    parts: (S) => [
      { faces: box(-0.26 * S, 0, 0, 0.18 * S, 0.24 * S, 0.18 * S) },
      { faces: box(0, 0, 0, 0.18 * S, 0.4 * S, 0.18 * S) },
      { faces: box(0.26 * S, 0, 0, 0.18 * S, 0.58 * S, 0.18 * S) },
      { faces: [], lines: [{ pts: [[-0.34 * S, 0.42 * S, 0.12 * S], [0.1 * S, 0.72 * S, 0.12 * S]], stroke: 'base', cls: 'a-line a-thick' }, { pts: [[-0.02 * S, 0.72 * S, 0.12 * S], [0.1 * S, 0.72 * S, 0.12 * S], [0.06 * S, 0.6 * S, 0.12 * S]], stroke: 'base', cls: 'a-line a-thick' }] },
    ],
  },
  loadbalancer: {
    name: 'Load balancer',
    what: 'Spreads incoming connections over many backends (often a cloud load balancer in front of a Service).',
    motion: 'still',
    r: 0.44,
    h: 0.52,
    parts: (S) => [{ faces: cylinder(0, 0, 0.42 * S, 0.16 * S, 0, 0.4 * S) }, { faces: cylinder(0, 0, 0.12 * S, 0.12 * S, 0.4 * S, 0.52 * S) }],
  },
  image: {
    name: 'Container image',
    what: 'The packaged app, in read-only layers, pulled from a registry.',
    motion: 'turn',
    r: 0.48,
    h: 0.34,
    parts: (S) => [
      { faces: box(0, 0, 0, 0.7 * S, 0.1 * S, 0.5 * S), base: '#1f43b0' },
      { faces: box(0.02 * S, 0.12 * S, -0.02 * S, 0.66 * S, 0.1 * S, 0.46 * S) },
      { faces: box(0.04 * S, 0.24 * S, -0.04 * S, 0.62 * S, 0.1 * S, 0.42 * S), base: '#6d93f2' },
    ],
  },
  user: {
    name: 'User or client',
    what: 'Whoever sends the requests: a person, a browser, another service.',
    motion: 'still',
    r: 0.26,
    h: 0.64,
    parts: (S) => [{ faces: cylinder(0, 0, 0.2 * S, 0.16 * S, 0, 0.42 * S, 14), base: '#5b6b8c' }, { faces: cylinder(0, 0, 0.14 * S, 0.14 * S, 0.46 * S, 0.64 * S, 14), base: '#5b6b8c' }],
  },
};


// Objects with an official icon: its glyph, extruded into an upright 3D object facing you.
ASSETS.service = { name: 'Service', what: 'A stable name and address in front of a changing set of pods.', motion: 'sway', r: 0.42, h: 1.02, glyph: 'svc' };
ASSETS.deployment = { name: 'Deployment', what: 'Keeps a set of identical pods running and rolls out new versions.', motion: 'sway', r: 0.42, h: 1.02, glyph: 'deploy' };
ASSETS.replicaset = { name: 'ReplicaSet', what: 'Makes sure exactly N copies of a pod exist.', motion: 'sway', r: 0.42, h: 1.02, glyph: 'rs' };
ASSETS.statefulset = { name: 'StatefulSet', what: 'Pods with stable names and their own storage, started in order.', motion: 'sway', r: 0.42, h: 1.02, glyph: 'sts' };
ASSETS.daemonset = { name: 'DaemonSet', what: 'One pod on every node (or every matching node).', motion: 'sway', r: 0.42, h: 1.02, glyph: 'ds' };
ASSETS.job = { name: 'Job', what: 'Runs pods until a task completes, then stops.', motion: 'sway', r: 0.42, h: 1.02, glyph: 'job' };
ASSETS.cronjob = { name: 'CronJob', what: 'Creates Jobs on a schedule.', motion: 'sway', r: 0.42, h: 1.02, glyph: 'cronjob' };
ASSETS.node = { name: 'Node', what: 'A machine (VM or server) that runs pods; the kubelet lives here.', motion: 'sway', r: 0.42, h: 1.02, glyph: 'node' };
ASSETS.configmap = { name: 'ConfigMap', what: 'Plain configuration (files or key/values) for pods.', motion: 'sway', r: 0.42, h: 1.02, glyph: 'cm' };
ASSETS.secret = { name: 'Secret', what: 'Like a ConfigMap, for passwords, tokens and keys.', motion: 'sway', r: 0.42, h: 1.02, glyph: 'secret' };
ASSETS.pv = { name: 'PersistentVolume', what: 'A piece of storage in the cluster (a disk), with its own lifecycle.', motion: 'sway', r: 0.42, h: 1.02, glyph: 'pv' };
ASSETS.pvc = { name: 'PersistentVolumeClaim', what: 'A pod’s request for storage, bound to a PersistentVolume.', motion: 'sway', r: 0.42, h: 1.02, glyph: 'pvc' };
ASSETS.etcd = { name: 'etcd', what: 'The cluster’s database: every object you create is stored here.', motion: 'sway', r: 0.42, h: 1.02, glyph: 'etcd' };
ASSETS.controlplane = { name: 'Control plane', what: 'The API server, scheduler and controllers that run the cluster.', motion: 'sway', r: 0.42, h: 1.02, glyph: 'control-plane' };
ASSETS.ingress = { name: 'Ingress', what: 'HTTP routing from outside the cluster to Services.', motion: 'sway', r: 0.42, h: 1.02, glyph: 'ing' };
ASSETS.networkpolicy = { name: 'NetworkPolicy', what: 'A firewall for pods: which pods may talk to which, on which ports.', motion: 'sway', r: 0.42, h: 1.02, glyph: 'netpol' };
ASSETS.hpa = { name: 'HorizontalPodAutoscaler', what: 'Adds or removes pods to follow load (CPU, memory or custom metrics).', motion: 'sway', r: 0.42, h: 1.02, glyph: 'hpa' };
ASSETS.user = { name: 'User or client', what: 'Whoever sends the requests: a person, a browser, another service.', motion: 'sway', r: 0.42, h: 1.02, glyph: 'user' };

/** Which asset a Kubernetes icon name stands for. */
export const ICON_TO_ASSET: Record<string, string> = {
  pod: 'pod', svc: 'service', deploy: 'deployment', rs: 'replicaset', sts: 'statefulset', ds: 'daemonset', job: 'job', cronjob: 'cronjob', node: 'node', ns: 'namespace',
  cm: 'configmap', secret: 'secret', pv: 'pv', pvc: 'pvc', ing: 'ingress', netpol: 'networkpolicy', hpa: 'hpa', user: 'user', etcd: 'etcd', 'control-plane': 'controlplane',
};
export const assetOf = (n: { asset?: string; icon?: string }) => (n.asset && ASSETS[n.asset] ? n.asset : (ICON_TO_ASSET[n.icon ?? ''] ?? 'pod'));

/** Every polygon and line of an asset, at a yaw, lifted by hop, in a tone. Stable count and order for runtimes. */
export function drawAsset(kind: string, o: { S: number; yaw: number; tone: Tone; hop: number; t: number }): { items: Item[]; shadow: { rx: number; ry: number; opacity: number } } {
  const def = ASSETS[kind] ?? ASSETS.pod!;
  const color = TONE[o.tone] ?? TONE.default;
  const items = def.glyph ? glyphItems(def.glyph, o.S, o.yaw, color, o.hop) : render(def.parts!(o.S, o.t), { yaw: (def.faceViewer ? Math.PI / 4 : 0) + o.yaw, lift: o.hop, color });
  const k = 1 - o.hop / 90;
  return { items, shadow: { rx: def.r * o.S * 1.3 * k, ry: def.r * o.S * 0.75 * k, opacity: Math.max(0.2, 1 - o.hop / 60) } };
}

/** Body (for overlap checks), label spots and base (where links stop) of an asset of size S. */
export function assetGeo(kind: string, S: number, label: number) {
  const def = ASSETS[kind] ?? ASSETS.pod!;
  const R = def.r * S;
  const H = def.h * S;
  return { I: S, body: { cx: 0, cy: -H / 2, r: Math.max(R * 1.25, (H + R) / 2) }, right: { x: R * 1.28 + 12, y: -H * 0.6 }, below: { x: 0, y: R * 0.75 + label + 6 }, base: { rx: R * 1.22, ry: R * 0.72, rhombus: false } };
}

const ease = (p: number) => (p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2);
/** How an asset moves at time t: its idle motion, a hop when its state changes, a drop-in when it appears. */
export function assetMotion(scene: Scene, nodeId: string, t: number, kind: string) {
  const def = ASSETS[kind] ?? ASSETS.pod!;
  const phase = [...nodeId].reduce((a, ch) => a + ch.charCodeAt(0), 0) % 7;
  let yaw = def.motion === 'turn' ? 0.35 * t + phase : def.motion === 'sway' ? 0.3 * Math.sin(0.7 * t + phase) : 0;
  let hop = 0;
  for (const st of scene.steps) {
    if (st.node !== nodeId || t < st.at) continue;
    if (st.set.tone) {
      const p = Math.min(1, (t - st.at) / 0.8);
      if (p < 1) {
        hop += 20 * Math.sin(Math.PI * p);
        if (def.motion === 'turn') yaw += ((2 * Math.PI) / 3) * ease(p);
      }
    }
    if (st.set.opacity !== undefined && st.set.opacity >= 0.99) {
      const p = Math.min(1, (t - st.at) / Math.max(0.3, st.dur ?? 0.6));
      if (p < 1) hop += 46 * (1 - ease(p));
    }
  }
  return { yaw, hop };
}

/**
 * An official glyph as an upright solid: the glyph plane stands on the floor facing the viewer (turned by yaw),
 * and copies stepping back along its normal, darker, give it real thickness. Fixed count and order.
 */
function glyphItems(icon: string, S: number, yaw: number, color: string, hop: number): Item[] {
  const g = GLYPHS[icon] ?? GLYPHS.pod!;
  const [x0, y0, x1, y1] = g.box;
  const s = (S * 0.95) / Math.max(x1 - x0, y1 - y0);
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const a = Math.PI / 4 + yaw;
  const pu = toScreen([Math.cos(a), 0, -Math.sin(a)]);
  const pv = toScreen([0, -1, 0]);
  const n: V3 = [Math.sin(a), 0, Math.cos(a)];
  const centre: V3 = [0, ((y1 - y0) * s) / 2 + 4 + hop, 0];
  const K = 9;
  const depth = S * 0.17;
  const items: Item[] = [];
  for (let k = 0; k < K; k++) {
    const z = -depth / 2 + (depth * k) / (K - 1);
    const T = toScreen([centre[0] + n[0] * z, centre[1], centre[2] + n[2] * z]);
    const front = k === K - 1;
    const fill = front ? color : shade(color, 0.42 + (0.3 * k) / (K - 1));
    for (const p of g.paths)
      items.push({
        tag: 'path',
        cls: front ? 'g-front' : 'g-side',
        d: p.d,
        transform: `matrix(${(pu[0] * s).toFixed(4)} ${(pu[1] * s).toFixed(4)} ${(pv[0] * s).toFixed(4)} ${(pv[1] * s).toFixed(4)} ${T[0].toFixed(2)} ${T[1].toFixed(2)}) translate(${(-cx).toFixed(4)} ${(-cy).toFixed(4)}) matrix(${p.m.join(' ')})`,
        fill: p.fill ? fill : 'none',
        stroke: p.fill ? undefined : fill,
        sw: p.fill ? undefined : p.sw,
        visible: true,
      });
  }
  return items;
}
