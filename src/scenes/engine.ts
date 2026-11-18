/**
 * Scene engine: a scene is data (nodes, links, timed steps, packet flows and chapters), and stateAt(scene, t)
 * returns the exact state of everything at time t. The browser calls it every frame (so playback is fluid
 * and you can seek anywhere), and the build calls it to draw posters, banners and the no-JS fallback.
 */
export type Tone = 'default' | 'accent' | 'good' | 'warn' | 'bad' | 'muted';
export type Ease = 'linear' | 'inOut' | 'out' | 'spring';

export type SceneNode = {
  id: string;
  /** Kubernetes icon name (public/devlog/icons/k8s/<icon>.svg) for 'icon' nodes. */
  icon?: string;
  label?: string;
  sub?: string;
  x: number;
  y: number;
  /** 'icon': an icon on a card; 'zone': a labelled area (a node, a namespace); 'chip': a text badge. */
  shape?: 'icon' | 'zone' | 'chip';
  size?: number;
  w?: number;
  h?: number;
  tone?: Tone;
  opacity?: number;
  scale?: number;
  /** Where the label goes in 3D styles: beside the object (default), in front of it, or on its left. */
  place?: 'right' | 'below' | 'left';
  /** In the mixed 3D style: stand upright or lie on the floor (default: pods lie, everything else stands). */
  pose?: 'stand' | 'lie';
  /** The 3D asset to draw (src/scenes/assets/library.ts); defaults to the one matching `icon`. */
  asset?: string;
};
/** `via`: route as an elbow along the floor, x first ('x') or y first ('y'); straight when omitted. */
export type SceneLink = { id: string; from: string; to: string; via?: 'x' | 'y'; dashed?: boolean; tone?: Tone; opacity?: number };
type Props = { x: number; y: number; opacity: number; scale: number; tone: Tone; label: string; sub: string };
export type Step = { at: number; dur?: number; ease?: Ease; node?: string; link?: string; set: Partial<Props> };
/** A stream of packets along a link: one every `every` seconds between `from` and `to`, each taking `travel`. */
export type Flow = { link: string; from: number; to: number; every: number; travel?: number; tone?: Tone; reverse?: boolean };
/** `settle`: when the chapter's picture is complete (default: 2.5 s in, or just before the next chapter). */
/** `ask`: a predict-then-reveal question shown before the chapter plays (only where the scene is used with `predict`). */
export type Ask = { q: string; options: string[]; answer: number; why: string };
export type Chapter = { at: number; title: string; caption: string; settle?: number; ask?: Ask };
export type Scene = {
  id: string;
  title: string;
  width: number;
  height: number;
  duration: number;
  /** Time used for posters, banners and the no-JS picture (default: the last chapter). */
  poster?: number;
  nodes: SceneNode[];
  links: SceneLink[];
  steps: Step[];
  flows: Flow[];
  chapters: Chapter[];
};

export type NodeState = Props;
export type Pt = [number, number];
export type LinkState = { opacity: number; tone: Tone; dashed: boolean; points: Pt[] };
/** `q` is how far along its link the packet is (0..1), so renderers can place it on their own drawing of the link. */
export type PacketState = { x: number; y: number; q: number; link: string; opacity: number; tone: Tone; flow: number; slot: number };
export type SceneState = { t: number; nodes: Record<string, NodeState>; links: Record<string, LinkState>; packets: PacketState[] };

const EASE: Record<Ease, (p: number) => number> = {
  linear: (p) => p,
  inOut: (p) => (p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2),
  out: (p) => 1 - (1 - p) ** 3,
  spring: (p) => 1 - Math.cos(p * Math.PI * 2.5) * Math.exp(-5 * p),
};
const CONTINUOUS = ['x', 'y', 'opacity', 'scale'] as const;
const lerp = (a: number, b: number, p: number) => a + (b - a) * p;

export const defineScene = (s: Scene) => s;

/** Distance from a node's centre to where a link should stop, so lines meet the node's edge. */
export const radius = (n: SceneNode) => (n.shape === 'zone' ? 0 : n.shape === 'chip' ? (n.h ?? 30) / 2 : (n.size ?? 56) / 2 + 12);

/** Like radius, but along a direction (ux, uy): a badge is a rectangle, so a link leaves from its real edge. */
export const edgeDistance = (n: SceneNode, ux: number, uy: number) => {
  if (n.shape !== 'chip') return radius(n);
  const hw = (n.w ?? 120) / 2 + 6;
  const hh = (n.h ?? 30) / 2 + 6;
  return Math.min(Math.abs(ux) > 1e-6 ? hw / Math.abs(ux) : Infinity, Math.abs(uy) > 1e-6 ? hh / Math.abs(uy) : Infinity);
};

/** How many packets of a flow can be on screen at once (the size of its DOM pool). */
export const poolSize = (f: Flow) => Math.ceil((f.travel ?? 1.6) / f.every) + 1;

export function stateAt(scene: Scene, t: number): SceneState {
  const nodes: Record<string, NodeState> = {};
  for (const n of scene.nodes) {
    const s: NodeState = { x: n.x, y: n.y, opacity: n.opacity ?? 1, scale: n.scale ?? 1, tone: n.tone ?? 'default', label: n.label ?? '', sub: n.sub ?? '' };
    for (const st of scene.steps) {
      if (st.node !== n.id || t < st.at) continue;
      const dur = st.dur ?? 0.6;
      const p = dur === 0 ? 1 : Math.min(1, (t - st.at) / dur);
      const e = EASE[st.ease ?? 'inOut'](p);
      for (const k of CONTINUOUS) if (st.set[k] !== undefined) s[k] = lerp(s[k], st.set[k]!, e);
      if (st.set.tone) s.tone = st.set.tone;
      if (st.set.label !== undefined) s.label = st.set.label;
      if (st.set.sub !== undefined) s.sub = st.set.sub;
    }
    nodes[n.id] = s;
  }
  const byId = Object.fromEntries(scene.nodes.map((n) => [n.id, n]));
  const links: Record<string, LinkState> = {};
  for (const l of scene.links) {
    let opacity = l.opacity ?? 1;
    let tone = l.tone ?? 'default';
    for (const st of scene.steps) {
      if (st.link !== l.id || t < st.at) continue;
      const dur = st.dur ?? 0.6;
      const p = dur === 0 ? 1 : Math.min(1, (t - st.at) / dur);
      if (st.set.opacity !== undefined) opacity = lerp(opacity, st.set.opacity, EASE[st.ease ?? 'inOut'](p));
      if (st.set.tone) tone = st.set.tone;
    }
    const a = nodes[l.from]!;
    const b = nodes[l.to]!;
    const raw: Pt[] = [[a.x, a.y], ...(l.via === 'x' ? [[b.x, a.y] as Pt] : l.via === 'y' ? [[a.x, b.y] as Pt] : []), [b.x, b.y]];
    const points = trimEnds(raw, byId[l.from]!, a.scale, byId[l.to]!, b.scale);
    links[l.id] = { opacity: opacity * Math.min(a.opacity, b.opacity), tone, dashed: !!l.dashed, points };
  }
  const packets: PacketState[] = [];
  scene.flows.forEach((f, fi) => {
    const travel = f.travel ?? 1.6;
    const link = links[f.link];
    if (!link) return;
    const first = Math.max(0, Math.floor((t - f.from - travel) / f.every));
    for (let k = first; ; k++) {
      const e = f.from + k * f.every;
      if (e > t || e >= f.to) break;
      const p = (t - e) / travel;
      if (p >= 1) continue;
      const q = f.reverse ? 1 - p : p;
      const fade = Math.min(1, p / 0.12, (1 - p) / 0.12);
      const [px, py] = along(link.points, q);
      packets.push({ x: px, y: py, q, link: f.link, opacity: fade * link.opacity, tone: f.tone ?? 'accent', flow: fi, slot: k % poolSize(f) });
    }
  });
  return { t, nodes, links, packets };
}

/** Index of the chapter playing at time t. */
export const chapterAt = (scene: Scene, t: number) => {
  let i = 0;
  scene.chapters.forEach((c, k) => t >= c.at - 1e-6 && (i = k));
  return i;
};

/** Default poster time: shortly after the last chapter starts, when its picture is complete. */
export const posterTime = (scene: Scene) => scene.poster ?? Math.min(scene.duration, (scene.chapters.at(-1)?.at ?? 0) + 1.2);

/** Where a jump to chapter i lands when paused: the moment its picture is complete. */
export const settleAt = (scene: Scene, i: number) => {
  const c = scene.chapters[i]!;
  const next = scene.chapters[i + 1]?.at ?? scene.duration;
  return c.settle ?? Math.min(c.at + 2.5, next - 0.4);
};

/** Shorten a polyline at both ends so it meets each node's edge instead of its centre. */
export function trimEnds(raw: Pt[], from: SceneNode, fromScale: number, to: SceneNode, toScale: number, dist: (n: SceneNode, ux: number, uy: number, scale: number) => number = (n, ux, uy, scale) => edgeDistance(n, ux, uy) * scale): Pt[] {
  const pts = raw.map((p) => [...p] as Pt);
  const cut = (i: number, j: number, n: SceneNode, scale: number) => {
    const dx = pts[j]![0] - pts[i]![0];
    const dy = pts[j]![1] - pts[i]![1];
    const len = Math.hypot(dx, dy) || 1;
    const d = Math.min(len - 1, dist(n, dx / len, dy / len, scale));
    pts[i] = [pts[i]![0] + (dx / len) * d, pts[i]![1] + (dy / len) * d];
  };
  cut(0, 1, from, fromScale);
  cut(pts.length - 1, pts.length - 2, to, toScale);
  return pts;
}

/** The point a fraction q (0..1) of the way along a polyline. */
export function along(pts: Pt[], q: number): Pt {
  const seg = pts.slice(1).map((p, i) => Math.hypot(p[0] - pts[i]![0], p[1] - pts[i]![1]));
  let d = q * seg.reduce((a, b) => a + b, 0);
  for (let i = 0; i < seg.length; i++) {
    if (d <= seg[i]! || i === seg.length - 1) {
      const p = seg[i]! ? Math.min(1, d / seg[i]!) : 0;
      return [pts[i]![0] + (pts[i + 1]![0] - pts[i]![0]) * p, pts[i]![1] + (pts[i + 1]![1] - pts[i]![1]) * p];
    }
    d -= seg[i]!;
  }
  return pts.at(-1)!;
}
