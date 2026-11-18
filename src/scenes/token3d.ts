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
    const mid = ang(i) + Math.PI / 7;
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

// ───────────────────────── Pieces: chunky 3D Kubernetes objects ─────────────────────────
// A thick heptagonal column (the Kubernetes heptagon with real height) with a bevelled cap. Pods are short and
// carry a 3D cube (the pod symbol) on top; everything else is a tall column with its symbol embossed on the cap.

export type PieceKind = 'piece' | 'tower';
/** Piece radius relative to the icon size. */
export const PIECE_R = 0.56;
export type Item = { tag: 'polygon' | 'path'; cls: string; points?: string; d?: string; transform?: string; fill: string; stroke?: string; visible: boolean };

const mix = (a: string, b: string, k: number) => {
  const pa = Number.parseInt(a.slice(1), 16);
  const pb = Number.parseInt(b.slice(1), 16);
  const c = [16, 8, 0].map((s) => Math.round(((pa >> s) & 255) * (1 - k) + ((pb >> s) & 255) * k));
  return `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
};

type Face = { verts: V3[]; normal: V3 };
/** A vertical prism with `sides` sides, circumradius R, from height y0 to y1, rotated by yaw. Faces: sides, then top. */
function prism(sides: number, R: number, y0: number, y1: number, yaw: number): Face[] {
  const ang = (i: number) => yaw - Math.PI / 2 + (i * 2 * Math.PI) / sides;
  const ring = (y: number): V3[] => Array.from({ length: sides }, (_, i) => [R * Math.cos(ang(i)), y, R * Math.sin(ang(i))]);
  const top = ring(y1);
  const bot = ring(y0);
  const faces: Face[] = [];
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    const mid = ang(i) + Math.PI / sides;
    faces.push({ verts: [top[i]!, top[j]!, bot[j]!, bot[i]!], normal: [Math.cos(mid), 0, Math.sin(mid)] });
  }
  faces.push({ verts: top, normal: [0, 1, 0] });
  return faces;
}
/** An upright cube of edge e standing at height y0, rotated by yaw. Faces: 4 sides, then top. */
function cubeFaces(e: number, y0: number, yaw: number): Face[] {
  return prism(4, e / Math.SQRT2, y0, y0 + e, yaw + Math.PI / 4);
}
const pts = (vs: V3[]) => vs.map((p) => fmt(toScreen(p))).join(' ');
const lambert = (n: V3) => Math.max(0, dot(n, LIGHT));

/** Every polygon and path of a piece at yaw `theta`, lifted by `hop`, in the colour of `tone`. Stable order and count. */
export function pieceFrame(kind: PieceKind, glyph: string | undefined, S: number, theta: number, tone: Tone, hop: number) {
  const R = S * PIECE_R;
  const H = kind === 'piece' ? R * 0.42 : R * 1.05;
  const capH = 4;
  const base = TONE[tone] ?? TONE.default;
  const items: Item[] = [];
  const push = (faces: Face[], cls: string, side: (n: V3) => string, top: string) =>
    faces.forEach((f, i) => items.push({ tag: 'polygon', cls, points: pts(f.verts), fill: i === faces.length - 1 ? top : side(f.normal), visible: dot(f.normal, VIEW) > 0.001 }));
  // body and cap
  push(prism(7, R, hop, hop + H, theta), 'pc-body', (n) => shade(base, 0.5 + 0.62 * lambert(n)), shade(base, 1.08));
  push(prism(7, R * 0.84, hop + H, hop + H + capH, theta), 'pc-cap', (n) => shade(base, 0.72 + 0.45 * lambert(n)), mix(base, '#ffffff', 0.22));
  const topY = hop + H + capH;
  if (kind === 'piece') {
    // the pod symbol as a real cube
    const e = R * 0.62;
    push(cubeFaces(e, topY, theta), 'pc-cube', (n) => shade('#f2f6ff', 0.7 + 0.32 * lambert(n)), '#ffffff');
  } else {
    // the resource symbol embossed on the cap: stacked copies give it height
    const G = R * 0.52;
    const u: V3 = [Math.cos(theta), 0, Math.sin(theta)];
    const w: V3 = [-Math.sin(theta), 0, Math.cos(theta)];
    const pu = toScreen(u);
    const pw = toScreen(w);
    const d = GLYPHS[glyph ?? ''] ?? GLYPHS.default!;
    for (let k = 0; k < 4; k++) {
      const pc = toScreen([0, topY + k * 1.3, 0]);
      items.push({
        tag: 'path',
        cls: 'pc-glyph',
        d,
        transform: `matrix(${(pu[0] * G).toFixed(3)} ${(pu[1] * G).toFixed(3)} ${(pw[0] * G).toFixed(3)} ${(pw[1] * G).toFixed(3)} ${pc[0].toFixed(1)} ${pc[1].toFixed(1)})`,
        fill: 'none',
        stroke: k === 3 ? '#ffffff' : shade(base, 0.62),
        visible: true,
      });
    }
  }
  return { items, shadow: { rx: R * 1.3 * (1 - hop / 90), ry: R * 0.75 * (1 - hop / 90), opacity: 1 - hop / 60 } };
}

/** How a piece moves at time t: a slow turn, a hop with a quick spin when its state changes, a drop-in when it appears. */
export function pieceMotion(scene: Scene, nodeId: string, t: number) {
  const phase = [...nodeId].reduce((a, ch) => a + ch.charCodeAt(0), 0) % 7;
  let theta = 0.35 * t + phase;
  let hop = 0;
  for (const st of scene.steps) {
    if (st.node !== nodeId || t < st.at) continue;
    if (st.set.tone) {
      const p = Math.min(1, (t - st.at) / 0.8);
      if (p < 1) {
        theta += (2 * Math.PI * easeInOut(p)) / 3;
        hop += 20 * Math.sin(Math.PI * p);
      }
    }
    if (st.set.opacity !== undefined && st.set.opacity >= 0.99) {
      const p = Math.min(1, (t - st.at) / Math.max(0.3, st.dur ?? 0.6));
      if (p < 1) hop += 46 * (1 - easeInOut(p));
    }
  }
  return { theta, hop };
}

// ───────────────────────── Models: the Kubernetes symbols themselves, built in 3D ─────────────────────────
// No pedestals, no heptagons. A pod is a cube (the cube of the pod icon); a Service is its icon in 3D: three
// small cubes on the floor, wired up to a raised cube. Anything else is a cube.

export type ModelKind = 'mpod' | 'msvc';

const moveFaces = (faces: Face[], dx: number, dz: number): Face[] => faces.map((f) => ({ normal: f.normal, verts: f.verts.map((v) => [v[0] + dx, v[1], v[2] + dz] as V3) }));
const rotY = (x: number, z: number, yaw: number): [number, number] => [x * Math.cos(yaw) - z * Math.sin(yaw), x * Math.sin(yaw) + z * Math.cos(yaw)];

/** Every polygon and path of a model at yaw `theta`, lifted by `hop`, in the colour of `tone`. Stable order and count. */
export function modelFrame(kind: ModelKind, S: number, theta: number, tone: Tone, hop: number) {
  const base = TONE[tone] ?? TONE.default;
  const items: Item[] = [];
  const cube = (e: number, x: number, z: number, y0: number) => {
    const [dx, dz] = rotY(x, z, theta);
    moveFaces(cubeFaces(e, y0, theta), dx, dz).forEach((f, i, all) =>
      items.push({ tag: 'polygon', cls: 'm-face', points: pts(f.verts), fill: i === all.length - 1 ? mix(base, '#ffffff', 0.28) : shade(base, 0.58 + 0.55 * lambert(f.normal)), visible: dot(f.normal, VIEW) > 0.001 }),
    );
  };
  if (kind === 'msvc') {
    // The Service icon's own shape (one box branching to three), cut out as a solid sign with real thickness.
    const unit = S * 0.55;
    const depth = S * 0.16;
    const a = Math.PI / 4 + theta;
    const n: V3 = [Math.sin(a), 0, Math.cos(a)];
    const u: V3 = [Math.cos(a), 0, -Math.sin(a)];
    const rects: [number, number, number, number][] = [
      [-0.22, 0.58, 0.22, 0.98], [-0.05, 0.32, 0.05, 0.58], [-0.75, 0.22, 0.75, 0.32],
      [-0.75, 0.05, -0.65, 0.22], [-0.05, 0.05, 0.05, 0.22], [0.65, 0.05, 0.75, 0.22],
      [-0.95, -0.4, -0.45, 0.05], [-0.25, -0.4, 0.25, 0.05], [0.45, -0.4, 0.95, 0.05],
    ];
    const at = (x: number, y: number, z: number): V3 => add(add([0, (y + 0.4) * unit + hop, 0], u, x * unit), n, z);
    const sides: Item[] = [];
    const fronts: Item[] = [];
    for (const [x0, y0, x1, y1] of rects) {
      const c = (x: number, y: number, z: number) => at(x, y, z);
      const zf = depth / 2;
      const zb = -depth / 2;
      const faces: { verts: V3[]; normal: V3; front?: boolean }[] = [
        { verts: [c(x0, y0, zf), c(x1, y0, zf), c(x1, y1, zf), c(x0, y1, zf)], normal: n, front: true },
        { verts: [c(x0, y1, zf), c(x1, y1, zf), c(x1, y1, zb), c(x0, y1, zb)], normal: [0, 1, 0] },
        { verts: [c(x0, y0, zf), c(x1, y0, zf), c(x1, y0, zb), c(x0, y0, zb)], normal: [0, -1, 0] },
        { verts: [c(x1, y0, zf), c(x1, y1, zf), c(x1, y1, zb), c(x1, y0, zb)], normal: u },
        { verts: [c(x0, y0, zf), c(x0, y1, zf), c(x0, y1, zb), c(x0, y0, zb)], normal: [-u[0], -u[1], -u[2]] },
      ];
      for (const f of faces) {
        const item: Item = { tag: 'polygon', cls: f.front ? 'm-face m-front' : 'm-face m-side', points: pts(f.verts), fill: f.front ? mix(base, '#ffffff', 0.12) : shade(base, 0.5 + 0.5 * lambert(f.normal)), visible: dot(f.normal, VIEW) > 0.001 };
        (f.front ? fronts : sides).push(item);
      }
    }
    // the sides first, then the faces: the sign is flat, so its front faces are always nearest
    items.push(...sides, ...fronts);
    return { items, shadow: { rx: unit * 1.15 * (1 - hop / 90), ry: unit * 0.36 * (1 - hop / 90), opacity: 1 - hop / 60 } };
  }
  const e = S * 0.6;
  cube(e, 0, 0, hop);
  return { items, shadow: { rx: e * 1.05 * (1 - hop / 90), ry: e * 0.6 * (1 - hop / 90), opacity: 1 - hop / 60 } };
}

/** Pods turn slowly; Services sway. Both hop when their state changes and drop in when they appear. */
export function modelMotion(scene: Scene, nodeId: string, t: number, kind: ModelKind) {
  const m = pieceMotion(scene, nodeId, t);
  if (kind === 'msvc') {
    // the sign faces the viewer and sways a little, so its depth shows without turning it edge-on
    const phase = [...nodeId].reduce((a, ch) => a + ch.charCodeAt(0), 0) % 7;
    return { theta: 0.3 * Math.sin(0.7 * t + phase), hop: m.hop };
  }
  return m;
}
