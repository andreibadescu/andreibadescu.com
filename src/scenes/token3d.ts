/**
 * A real 3D Kubernetes symbol: a heptagonal prism (the Kubernetes heptagon, given thickness), lit per face,
 * back faces hidden, with the resource's glyph mapped onto the front face as a decal. Rendered with the same
 * isometric camera as the scenes. Its motion is a pure function of time, so scenes stay seekable.
 */
import type { Scene, Tone } from './engine';

type V3 = [number, number, number];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const norm = (a: V3): V3 => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
/** Isometric camera: floor axes X and Z, Y up. The viewer looks along -(1,1,1). */
const toScreen = (p: V3): [number, number] => [(p[0] - p[2]) * 0.866, (p[0] + p[2]) * 0.5 - p[1]];
const VIEW = norm([1, 1, 1]);
const LIGHT = norm([-0.35, 1, 0.75]);

const TONE: Record<Tone, string> = { default: '#326ce5', accent: '#326ce5', good: '#1f9d63', warn: '#e09a12', bad: '#e5484d', muted: '#94a3b8' };
const shade = (hex: string, f: number) => {
  const n = Number.parseInt(hex.slice(1), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.max(0, Math.min(255, Math.round(v * f))));
  return `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
};

/** White glyphs per resource kind, in a ±1 box (SVG coordinates, y down). */
export const GLYPHS: Record<string, string> = {
  pod: 'M0 -0.78 L0.68 -0.39 L0.68 0.39 L0 0.78 L-0.68 0.39 L-0.68 -0.39 Z M-0.68 -0.39 L0 0 L0.68 -0.39 M0 0 V0.78',
  svc: 'M-0.18 -0.8 H0.18 V-0.46 H-0.18 Z M0 -0.46 V-0.16 M-0.62 -0.16 H0.62 M-0.62 -0.16 V0.14 M0 -0.16 V0.14 M0.62 -0.16 V0.14 M-0.8 0.14 H-0.44 V0.5 H-0.8 Z M-0.18 0.14 H0.18 V0.5 H-0.18 Z M0.44 0.14 H0.8 V0.5 H0.44 Z',
  node: 'M-0.7 -0.6 H0.7 V-0.1 H-0.7 Z M-0.7 0.1 H0.7 V0.6 H-0.7 Z M-0.5 -0.35 H-0.3 M-0.5 0.35 H-0.3',
  default: 'M-0.55 -0.55 H0.55 V0.55 H-0.55 Z',
};

export type TokenKind = 'coin' | 'turn';
export type TokenFrame = {
  faces: { points: string; fill: string; visible: boolean }[];
  glyph: { visible: boolean; transform: string };
  shadow: { rx: number; ry: number; opacity: number };
};

const fmt = (p: [number, number]) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`;

/** The symbol at yaw `theta` (radians), lifted by `hop` px, in the colour of `tone`. S is the icon size. */
export function tokenFrame(kind: TokenKind, S: number, theta: number, tone: Tone, hop: number): TokenFrame {
  const R = S * 0.56;
  const d = S * 0.24;
  // Coin: stands upright, facing the viewer at theta = 0. Turn: lies flat on the floor.
  let n: V3, u: V3, v: V3, c: V3;
  if (kind === 'coin') {
    const a = Math.PI / 4 + theta;
    n = [Math.sin(a), 0, Math.cos(a)];
    u = [Math.cos(a), 0, -Math.sin(a)];
    v = [0, 1, 0];
    c = [0, R * 0.95 + 4 + hop, 0];
  } else {
    n = [0, 1, 0];
    u = [Math.cos(theta), 0, Math.sin(theta)];
    v = [-Math.sin(theta), 0, Math.cos(theta)];
    c = [0, d / 2 + 2 + hop, 0];
  }
  const ang = (i: number) => Math.PI / 2 + (i * 2 * Math.PI) / 7;
  const ring = (side: number): V3[] => Array.from({ length: 7 }, (_, i) => add(add(add(c, n, (side * d) / 2), u, R * Math.cos(ang(i))), v, R * Math.sin(ang(i))));
  const front = ring(1);
  const back = ring(-1);
  const base = TONE[tone] ?? TONE.default;
  const lit = (nn: V3, lo: number, hi: number) => shade(base, lo + hi * Math.max(0, dot(nn, LIGHT)));
  const faces: TokenFrame['faces'] = [];
  const nb: V3 = [-n[0], -n[1], -n[2]];
  faces.push({ points: front.map((p) => fmt(toScreen(p))).join(' '), fill: lit(n, 0.92, 0.18), visible: dot(n, VIEW) > 0 });
  faces.push({ points: [...back].reverse().map((p) => fmt(toScreen(p))).join(' '), fill: lit(nb, 0.92, 0.18), visible: dot(nb, VIEW) > 0 });
  for (let i = 0; i < 7; i++) {
    const j = (i + 1) % 7;
    const mid = (ang(i) + ang(j)) / 2;
    const sn = norm(add(add([0, 0, 0], u, Math.cos(mid)), v, Math.sin(mid)));
    faces.push({ points: [front[i]!, front[j]!, back[j]!, back[i]!].map((p) => fmt(toScreen(p))).join(' '), fill: lit(sn, 0.42, 0.55), visible: dot(sn, VIEW) > 0.001 });
  }
  // The glyph lives on whichever face looks at the viewer (mirrored on the back so it always reads correctly).
  const showFront = dot(n, VIEW) > 0;
  const face = showFront ? add(c, n, d / 2 + 0.2) : add(c, n, -d / 2 - 0.2);
  const gu = showFront ? u : ([-u[0], -u[1], -u[2]] as V3);
  const G = R * 0.5;
  const pu = toScreen(gu);
  const pv = toScreen([-v[0], -v[1], -v[2]]);
  const pc = toScreen(face);
  const transform = `matrix(${(pu[0] * G).toFixed(3)} ${(pu[1] * G).toFixed(3)} ${(pv[0] * G).toFixed(3)} ${(pv[1] * G).toFixed(3)} ${pc[0].toFixed(1)} ${pc[1].toFixed(1)})`;
  const facing = Math.abs(dot(showFront ? n : nb, VIEW));
  return { faces, glyph: { visible: facing > 0.12, transform }, shadow: { rx: R * 0.95 * (1 - hop / 90), ry: R * 0.36 * (1 - hop / 90), opacity: 1 - hop / 60 } };
}

const easeInOut = (p: number) => (p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2);

/** How a node's symbol moves at time t: idle sway, a spin when it appears, a flip (or hop) when its state changes. */
export function tokenMotion(scene: Scene, nodeId: string, t: number, kind: TokenKind) {
  const phase = [...nodeId].reduce((a, ch) => a + ch.charCodeAt(0), 0) % 7;
  let theta = kind === 'coin' ? 0.32 * Math.sin(0.9 * t + phase) : 0.45 * t + phase;
  let hop = 0;
  for (const st of scene.steps) {
    if (st.node !== nodeId || t < st.at) continue;
    if (st.set.tone) {
      const p = Math.min(1, (t - st.at) / 0.9);
      if (p < 1) {
        theta += 2 * Math.PI * easeInOut(p);
        hop += (kind === 'coin' ? 10 : 22) * Math.sin(Math.PI * p);
      }
    }
    if (st.set.opacity !== undefined && st.set.opacity >= 0.99) {
      const p = Math.min(1, (t - st.at) / Math.max(0.3, st.dur ?? 0.6));
      if (p < 1) theta -= Math.PI * (1 - easeInOut(p));
    }
  }
  return { theta, hop };
}
