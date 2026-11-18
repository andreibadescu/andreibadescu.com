/**
 * The 3D kit behind every asset: primitives (box, cylinder, funnel, flat panel), placement (turn around the
 * vertical axis, move, lift), lighting and the isometric camera shared with the scenes. Assets are built from
 * parts; parts are drawn far to near, and each part only shows the faces turned towards the viewer.
 */
import type { Tone } from '../engine';

export type V3 = [number, number, number];
export type Item = { tag: 'polygon' | 'path'; cls: string; points?: string; d?: string; fill: string; stroke?: string; visible: boolean; transform?: string; sw?: number };
export type Face = { verts: V3[]; normal: V3; fill?: string; cls?: string };
/** A part: faces, plus optional line markings drawn on it (always after its faces). */
export type Part = { faces: Face[]; lines?: { pts: V3[]; closed?: boolean; stroke?: string; cls?: string }[]; base?: string; top?: string };

export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const norm = (a: V3): V3 => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
/** Isometric camera (floor axes X and Z, Y up), the same as the scenes'. */
export const toScreen = (p: V3): [number, number] => [(p[0] - p[2]) * 0.866, (p[0] + p[2]) * 0.5 - p[1]];
export const VIEW = norm([1, 1, 1]);
export const LIGHT = norm([-0.35, 1, 0.75]);
export const TONE: Record<Tone, string> = { default: '#326ce5', accent: '#326ce5', good: '#1f9d63', warn: '#e09a12', bad: '#e5484d', muted: '#94a3b8' };

export const shade = (hex: string, f: number) => {
  const n = Number.parseInt(hex.slice(1), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.max(0, Math.min(255, Math.round(v * f))));
  return `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
};
export const mix = (a: string, b: string, k: number) => {
  const pa = Number.parseInt(a.slice(1), 16);
  const pb = Number.parseInt(b.slice(1), 16);
  const c = [16, 8, 0].map((s) => Math.round(((pa >> s) & 255) * (1 - k) + ((pb >> s) & 255) * k));
  return `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
};
const lambert = (n: V3) => Math.max(0, dot(n, LIGHT));
const fmt = (p: [number, number]) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`;

/** An axis-aligned box: centre (x, z) on the floor, bottom at y, sizes sx (along x), sy (height), sz (along z). */
export function box(x: number, y: number, z: number, sx: number, sy: number, sz: number): Face[] {
  const [x0, x1, y0, y1, z0, z1] = [x - sx / 2, x + sx / 2, y, y + sy, z - sz / 2, z + sz / 2];
  return [
    { verts: [[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], normal: [0, 1, 0] },
    { verts: [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]], normal: [1, 0, 0] },
    { verts: [[x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [x0, y0, z1]], normal: [-1, 0, 0] },
    { verts: [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], normal: [0, 0, 1] },
    { verts: [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]], normal: [0, 0, -1] },
  ];
}
/** A vertical cylinder or funnel (r0 at the bottom, r1 at the top), n sides plus the top cap. */
export function cylinder(x: number, z: number, r0: number, r1: number, y0: number, y1: number, n = 18): Face[] {
  const ring = (r: number, y: number): V3[] => Array.from({ length: n }, (_, i) => [x + r * Math.cos((i * 2 * Math.PI) / n), y, z + r * Math.sin((i * 2 * Math.PI) / n)]);
  const bot = ring(r0, y0);
  const top = ring(r1, y1);
  const slope = (r0 - r1) / Math.max(1e-6, y1 - y0);
  const faces: Face[] = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const a = ((i + 0.5) * 2 * Math.PI) / n;
    faces.push({ verts: [bot[i]!, bot[j]!, top[j]!, top[i]!], normal: norm([Math.cos(a), slope, Math.sin(a)]), cls: 'a-round' });
  }
  faces.push({ verts: top, normal: [0, 1, 0] });
  return faces;
}
/** Flat shapes (rectangles in the x/y plane, facing +z) given thickness: signs, documents, walls. Fronts are lighter. */
export function panel(rects: [number, number, number, number][], depth: number, lift = 0, z = 0): Face[] {
  return rects.flatMap(([x0, y0, x1, y1]) => box((x0 + x1) / 2, y0 + lift, z, x1 - x0, y1 - y0, depth).map((f) => (f.normal[2] === 1 ? { ...f, cls: 'a-front' } : f)));
}
/** Points around a horizontal circle (for markings on top faces). */
export const circle = (x: number, y: number, z: number, r: number, n = 20, from = 0, to = 2 * Math.PI): V3[] =>
  Array.from({ length: n + 1 }, (_, i) => {
    const a = from + ((to - from) * i) / n;
    return [x + r * Math.cos(a), y, z + r * Math.sin(a)] as V3;
  });

/** Turn by yaw around the vertical axis, then move by (dx, dy, dz). */
const xf = (v: V3, yaw: number, d: V3): V3 => [v[0] * Math.cos(yaw) + v[2] * Math.sin(yaw) + d[0], v[1] + d[1], -v[0] * Math.sin(yaw) + v[2] * Math.cos(yaw) + d[2]];
const xn = (n: V3, yaw: number): V3 => [n[0] * Math.cos(yaw) + n[2] * Math.sin(yaw), n[1], -n[0] * Math.sin(yaw) + n[2] * Math.cos(yaw)];

/**
 * Turn parts into drawable items: placed, sorted far to near, lit, back faces hidden.
 * Every part keeps a fixed number of items, so a runtime can update them by index every frame.
 */
export function render(parts: Part[], o: { yaw: number; lift: number; color: string; d?: V3 }): Item[] {
  const d: V3 = [o.d?.[0] ?? 0, (o.d?.[1] ?? 0) + o.lift, o.d?.[2] ?? 0];
  const placed = parts.map((p) => {
    const faces = p.faces.map((f) => ({ ...f, verts: f.verts.map((v) => xf(v, o.yaw, d)), normal: xn(f.normal, o.yaw) }));
    const all = faces.flatMap((f) => f.verts);
    const c = all.reduce((a, v) => [a[0] + v[0], a[1] + v[1], a[2] + v[2]] as V3, [0, 0, 0] as V3).map((s) => s / Math.max(1, all.length)) as V3;
    return { p, faces, depth: dot(c, VIEW), lines: (p.lines ?? []).map((l) => ({ ...l, pts: l.pts.map((v) => xf(v, o.yaw, d)) })) };
  });
  placed.sort((a, b) => a.depth - b.depth);
  const items: Item[] = [];
  for (const { p, faces, lines } of placed) {
    const base = p.base ?? o.color;
    for (const f of faces) {
      const up = f.normal[1] > 0.9;
      items.push({
        tag: 'polygon',
        cls: f.cls ?? 'a-face',
        points: f.verts.map((v) => fmt(toScreen(v))).join(' '),
        fill: f.fill ?? (f.cls === 'a-front' ? mix(base, '#ffffff', 0.14) : up ? (p.top ?? mix(base, '#ffffff', 0.26)) : shade(base, 0.56 + 0.55 * lambert(f.normal))),
        visible: dot(f.normal, VIEW) > 0.001,
      });
    }
    for (const l of lines) items.push({ tag: 'path', cls: l.cls ?? 'a-line', d: `M${l.pts.map((v) => fmt(toScreen(v))).join(' L')}${l.closed ? 'Z' : ''}`, fill: 'none', stroke: l.stroke === 'base' ? base : (l.stroke ?? '#ffffff'), visible: true });
  }
  return items;
}
