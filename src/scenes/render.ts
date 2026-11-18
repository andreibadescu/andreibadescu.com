import { along, edgeDistance, type Pt, type Scene, type SceneLink, type SceneState, trimEnds } from './engine';
import { PIECE_R } from './token3d';
import { assetGeo, assetOf } from './assets/library';

export type Theme = 'day-mix' | 'day-coin' | 'day-turn' | 'day-badge' | 'day-puck' | 'day-float' | 'day-stand' | 'iso-deep' | 'iso-dusk' | 'iso-day' | 'iso-neon' | 'isoblue' | 'flat' | 'iso' | 'sketch' | 'blueprint';
/** The isometric variations with real 3D objects (cubes on platforms); they differ only in palette. */
export const VARIANTS: Theme[] = ['iso-deep', 'iso-dusk', 'iso-day', 'iso-neon'];
/** Daylight variations where the Kubernetes symbols themselves are 3D objects. */
export const BADGES: Theme[] = ['day-mix', 'day-coin', 'day-turn', 'day-badge', 'day-puck', 'day-float', 'day-stand'];
export const THEMES: Theme[] = [...BADGES, ...VARIANTS, 'isoblue', 'flat', 'iso', 'sketch', 'blueprint'];
/** The site's scene style (one of the variations, until Andrei picks). */
export const DEFAULT_THEME: Theme = 'day-mix';

/** A theme is a projection (flat or isometric) plus a palette (light, sketch or blueprint). */
export const projectionOf = (t: Theme) => (t === 'iso' || t === 'isoblue' || VARIANTS.includes(t) || BADGES.includes(t) ? 'iso' : 'flat');
export const paletteOf = (t: Theme) => (BADGES.includes(t) ? 'day' : VARIANTS.includes(t) ? t.slice(4) : t === 'sketch' ? 'sketch' : t === 'blueprint' || t === 'isoblue' ? 'blueprint' : 'light');
export type Objects = 'card' | 'cube' | 'badge' | 'puck' | 'float' | 'stand' | 'coin' | 'turn' | 'mix' | 'piece' | 'tower' | 'mpod' | 'msvc' | 'asset';
/** How pods and services are drawn: round cards, cubes, or the Kubernetes symbol itself as a 3D object. */
export const objectsOf = (t: Theme): Objects => (BADGES.includes(t) ? (t.slice(4) as Objects) : VARIANTS.includes(t) ? 'cube' : 'card');
export const solid = (t: Theme) => objectsOf(t) !== 'card';

/** The object kind for one node: in the mixed style pods lie on the floor and everything else stands. */
export const objectsFor = (t: Theme, n: { icon?: string; pose?: 'stand' | 'lie' }): Objects => {
  const o = objectsOf(t);
  if (o !== 'mix') return o;
  // the object itself in 3D, from the asset library (src/scenes/assets)
  return 'asset';
};

/** Sizes that depend on the theme: cube variations are larger and use larger text. */
export const metricsOf = (t: Theme) => (solid(t) ? { scale: 1.15, label: 17, sub: 13.5, packet: 7 } : { scale: 1, label: 15, sub: 12.5, packet: 6 });

/** Isometric cube geometry for an object of icon size S, standing on the floor at (0, 0). */
export const cube = (S: number) => {
  const e = S * 0.72;
  const rw = e * 0.866;
  const rh = e * 0.5;
  const H = e * 0.9;
  return {
    rw,
    rh,
    H,
    icon: S * 0.7,
    top: `M0 ${(-H - rh).toFixed(1)} L${rw.toFixed(1)} ${(-H).toFixed(1)} L0 ${(-H + rh).toFixed(1)} L${(-rw).toFixed(1)} ${(-H).toFixed(1)}Z`,
    left: `M${(-rw).toFixed(1)} ${(-H).toFixed(1)} L0 ${(-H + rh).toFixed(1)} L0 ${rh.toFixed(1)} L${(-rw).toFixed(1)} 0Z`,
    right: `M${rw.toFixed(1)} ${(-H).toFixed(1)} L0 ${(-H + rh).toFixed(1)} L0 ${rh.toFixed(1)} L${rw.toFixed(1)} 0Z`,
    /** where the label and sub go, beside the cube */
    lx: rw + 14,
    ly: -H * 0.55,
  };
};

/** A zone as an isometric platform: the top face and its two visible sides, in screen space. */
export const platform = (theme: Theme, s: Scene, x: number, y: number, w: number, h: number, thick = 16) => {
  const P = (px: number, py: number) => project(theme, s, px, py);
  const [t, r, b, l] = [P(x - w / 2, y - h / 2), P(x + w / 2, y - h / 2), P(x + w / 2, y + h / 2), P(x - w / 2, y + h / 2)];
  const pts = (ps: Pt[]) => ps.map(([px, py]) => `${px.toFixed(1)},${py.toFixed(1)}`).join(' ');
  const down = ([px, py]: Pt): Pt => [px, py + thick];
  return { top: pts([t, r, b, l]), left: pts([l, b, down(b), down(l)]), right: pts([b, r, down(r), down(b)]), labelAt: [r[0] + 8, r[1] + 4] as Pt };
};
const isIso = (t: Theme) => projectionOf(t) === 'iso';

/**
 * Isometric projection for the 'iso' theme: the plane (zones, links, packets) is drawn through this matrix,
 * and nodes stay upright at the projected point. Other themes draw the plane as is.
 */
export const isoMatrix = (s: Scene) => {
  const k = 0.64;
  const cx = s.width / 2;
  const cy = s.height / 2;
  const a = 0.866 * k;
  const b = 0.5 * k;
  // Sized and placed so tall objects at the back fit, and badges along the bottom (flat, in screen space) stay clear.
  return { a, b, c: -a, d: b, e: cx - a * cx + a * cy, f: cy - b * cx - b * cy - 25 };
};

export const project = (theme: Theme, s: Scene, x: number, y: number): [number, number] => {
  if (!isIso(theme)) return [x, y];
  const m = isoMatrix(s);
  return [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f];
};

export const planeTransform = (theme: Theme, s: Scene) => {
  if (!isIso(theme)) return undefined;
  const m = isoMatrix(s);
  return `matrix(${[m.a, m.b, m.c, m.d, m.e, m.f].map((v) => v.toFixed(4)).join(' ')})`;
};

export const fmtTime = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

/**
 * Where a link is drawn on screen, as a polyline. Flat themes use the engine's points; in 'iso' every point is
 * projected (badges stay flat) and the ends are trimmed again in screen space, so lines meet each node's edge.
 */
export const wirePoints = (theme: Theme, s: Scene, st: SceneState, l: SceneLink): Pt[] => {
  if (!isIso(theme)) return st.links[l.id]!.points;
  const A = s.nodes.find((x) => x.id === l.from)!;
  const B = s.nodes.find((x) => x.id === l.to)!;
  const a = st.nodes[A.id]!;
  const b = st.nodes[B.id]!;
  const at = (n: typeof A, v: typeof a): Pt => (n.shape === 'chip' ? [v.x, v.y] : project(theme, s, v.x, v.y));
  const corner: Pt[] = l.via === 'x' ? [project(theme, s, b.x, a.y)] : l.via === 'y' ? [project(theme, s, a.x, b.y)] : [];
  const solids = solid(theme);
  return trimEnds([at(A, a), ...corner, at(B, b)], A, a.scale, B, b.scale, (n, ux, uy, scale) => {
    if (!solids || n.shape === 'chip' || n.shape === 'zone') return edgeDistance(n, ux, uy) * scale;
    // a 3D object stands on the floor: the link stops at its base (a rhombus or an ellipse), plus a little air
    const { base } = shape3d(theme, (n.size ?? 56) * metricsOf(theme).scale * scale, objectsFor(theme, n), n);
    return 6 + (base.rhombus ? 1 / (Math.abs(ux) / base.rx + Math.abs(uy) / base.ry) : 1 / Math.hypot(ux / base.rx, uy / base.ry));
  });
};

/** A packet's screen position on its link's drawing. */
export const packetPoint = (w: Pt[], q: number): Pt => along(w, q);

export const polyPoints = (w: Pt[]) => w.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');

/** Label anchor for an object in a 3D style, relative to its floor point. */
export const labelSpot = (theme: Theme, size: number, place: 'right' | 'below' | 'left' = 'right', o: Objects = objectsOf(theme), n?: { asset?: string; icon?: string }) => {
  const m = metricsOf(theme);
  if (solid(theme)) {
    const g = shape3d(theme, size, o, n);
    if (place === 'below') return { x: g.below.x, y: g.below.y, anchor: 'middle' as const, gap: m.sub + 6 };
    if (place === 'left') return { x: -g.right.x, y: g.right.y, anchor: 'end' as const, gap: m.sub + 6 };
    return { x: g.right.x, y: g.right.y, anchor: 'start' as const, gap: m.sub + 6 };
  }
  if (place === 'below') return { x: 0, y: size * 0.77 + 12 + m.label + 6, anchor: 'middle' as const, gap: 18 };
  if (place === 'left') return { x: -(size / 2 + 26), y: -4, anchor: 'end' as const, gap: 18 };
  return { x: size / 2 + 26, y: -4, anchor: 'start' as const, gap: 18 };
};

/** How large a symbol lying on the floor is drawn, relative to its icon size. */
export const PUCK = 0.85;

/** Geometry of a 3D object of icon size S, relative to its floor point: body (for overlap checks), label spots, base (where links stop). */
export const shape3d = (t: Theme, S: number, o: Objects = objectsOf(t), n?: { asset?: string; icon?: string }) => {
  const m = metricsOf(t);
  if (o === 'asset') return assetGeo(assetOf(n ?? {}), S, m.label);
  if (o === 'cube') {
    const c = cube(S);
    return { I: c.icon, body: { cx: 0, cy: -c.H / 2, r: Math.max(c.rw, (c.H + 2 * c.rh) / 2) }, right: { x: c.lx, y: c.ly }, below: { x: 0, y: c.rh + m.label + 8 }, base: { rx: c.rw, ry: c.rh, rhombus: true } };
  }
  if (o === 'mpod') {
    const e = S * 0.6;
    return { I: S, body: { cx: 0, cy: -e * 0.62, r: e * 0.98 }, right: { x: e * 0.95 + 12, y: -e * 0.72 }, below: { x: 0, y: e * 0.62 + m.label + 6 }, base: { rx: e * 0.95, ry: e * 0.55, rhombus: false } };
  }
  if (o === 'msvc') {
    return { I: S, body: { cx: 0, cy: -S * 0.4, r: S * 0.6 }, right: { x: S * 0.62 + 14, y: -S * 0.6 }, below: { x: 0, y: S * 0.26 + m.label + 6 }, base: { rx: S * 0.6, ry: S * 0.22, rhombus: false } };
  }
  if (o === 'piece' || o === 'tower') {
    // chunky 3D columns (src/scenes/token3d.ts pieceFrame); the floor footprint is the heptagon seen in isometric
    const R = S * PIECE_R;
    const H = o === 'piece' ? R * 0.42 + 4 + R * 0.62 : R * 1.05 + 4 + 5;
    return { I: S, body: { cx: 0, cy: -H / 2, r: Math.max(1.22 * R, (H + 1.4 * R) / 2) }, right: { x: 1.22 * R + 12, y: -H * 0.55 }, below: { x: 0, y: 0.72 * R + m.label + 6 }, base: { rx: 1.18 * R, ry: 0.68 * R, rhombus: false } };
  }
  if (o === 'coin') {
    // a real 3D symbol standing upright (src/scenes/token3d.ts)
    const R = S * 0.56;
    const cy = -(R * 0.95 + 4);
    return { I: S, body: { cx: 0, cy, r: R + 8 }, right: { x: R + 18, y: cy - 4 }, below: { x: 0, y: R * 0.36 + m.label + 10 }, base: { rx: R * 0.95, ry: R * 0.36, rhombus: false } };
  }
  if (o === 'turn') {
    // a real 3D symbol lying on the floor, turning slowly
    const R = S * 0.56;
    const d = S * 0.24;
    return { I: S, body: { cx: 0, cy: -d / 2, r: 1.225 * R }, right: { x: 1.225 * R + 12, y: -d - 2 }, below: { x: 0, y: 0.707 * R + d + m.label }, base: { rx: 1.1 * R, ry: 0.64 * R, rhombus: false } };
  }
  if (o === 'puck') {
    const L = S * 1.05;
    // the symbol is drawn at PUCK of its size, then laid flat (projected): half-width and half-height on screen
    const rw = 0.866 * PUCK * L;
    const rh = 0.5 * PUCK * L;
    const T = 12;
    return { I: L, T, rw, rh, body: { cx: 0, cy: -T / 2, r: Math.max(rw, rh + T / 2) }, right: { x: rw + 12, y: -T - 2 }, below: { x: 0, y: rh + T + m.label }, base: { rx: rw * 0.9, ry: rh * 0.9, rhombus: false } };
  }
  if (o === 'stand') {
    const I = S * 0.95;
    const P = S * 0.62;
    const ry = P * 0.5;
    const T = 10;
    return { I, P, ry, T, body: { cx: 3, cy: -T - I / 2, r: I / 2 + 6 }, right: { x: Math.max(P, I / 2 + 8) + 14, y: -T - I * 0.55 }, below: { x: 0, y: ry + m.label + 6 }, base: { rx: P, ry, rhombus: false } };
  }
  if (o === 'float') {
    const I = S;
    const H = 22;
    return { I, H, body: { cx: 2, cy: -H - I / 2, r: I / 2 + 8 }, right: { x: I / 2 + 20, y: -H - I * 0.55 }, below: { x: 0, y: 12 + m.label }, base: { rx: I * 0.48, ry: I * 0.17, rhombus: false } };
  }
  // badge: the symbol standing upright, thick, with its shadow on the floor
  const I = S * 1.05;
  return { I, body: { cx: 4, cy: -I / 2 - 2, r: I / 2 + 6 }, right: { x: I / 2 + 23, y: -I * 0.55 }, below: { x: 0, y: 8 + m.label + 6 }, base: { rx: I * 0.42, ry: I * 0.15, rhombus: false } };
};
