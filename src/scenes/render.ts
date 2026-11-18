import { along, edgeDistance, type Pt, type Scene, type SceneLink, type SceneState, trimEnds } from './engine';

export type Theme = 'iso-deep' | 'iso-dusk' | 'iso-day' | 'iso-neon' | 'isoblue' | 'flat' | 'iso' | 'sketch' | 'blueprint';
/** The isometric variations with real 3D objects (cubes on platforms); they differ only in palette. */
export const VARIANTS: Theme[] = ['iso-deep', 'iso-dusk', 'iso-day', 'iso-neon'];
export const THEMES: Theme[] = [...VARIANTS, 'isoblue', 'flat', 'iso', 'sketch', 'blueprint'];
/** The site's scene style (one of the variations, until Andrei picks). */
export const DEFAULT_THEME: Theme = 'iso-deep';

/** A theme is a projection (flat or isometric) plus a palette (light, sketch or blueprint). */
export const projectionOf = (t: Theme) => (t === 'iso' || t === 'isoblue' || VARIANTS.includes(t) ? 'iso' : 'flat');
export const paletteOf = (t: Theme) => (VARIANTS.includes(t) ? t.slice(4) : t === 'sketch' ? 'sketch' : t === 'blueprint' || t === 'isoblue' ? 'blueprint' : 'light');
/** 'cube': pods and services are isometric cubes on platforms; 'card': icons on round cards. */
export const objectsOf = (t: Theme) => (VARIANTS.includes(t) ? 'cube' : 'card');

/** Sizes that depend on the theme: cube variations are larger and use larger text. */
export const metricsOf = (t: Theme) => (objectsOf(t) === 'cube' ? { scale: 1.15, label: 17, sub: 13.5, packet: 7 } : { scale: 1, label: 15, sub: 12.5, packet: 6 });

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
  return { a, b, c: -a, d: b, e: cx - a * cx + a * cy, f: cy - b * cx - b * cy - 35 };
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
  const cubes = objectsOf(theme) === 'cube';
  return trimEnds([at(A, a), ...corner, at(B, b)], A, a.scale, B, b.scale, (n, ux, uy, scale) => {
    if (!cubes || n.shape === 'chip' || n.shape === 'zone') return edgeDistance(n, ux, uy) * scale;
    // a cube stands on the floor: the link stops at its base (a rhombus), plus a little air
    const c = cube((n.size ?? 56) * metricsOf(theme).scale * scale);
    return 6 + 1 / (Math.abs(ux) / c.rw + Math.abs(uy) / c.rh);
  });
};

/** A packet's screen position on its link's drawing. */
export const packetPoint = (w: Pt[], q: number): Pt => along(w, q);

export const polyPoints = (w: Pt[]) => w.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');

/** Label anchor for an object in a 3D style, relative to its floor point. */
export const labelSpot = (theme: Theme, size: number, place: 'right' | 'below' | 'left' = 'right') => {
  const m = metricsOf(theme);
  if (objectsOf(theme) === 'cube') {
    const c = cube(size);
    if (place === 'below') return { x: 0, y: c.rh + m.label + 8, anchor: 'middle' as const, gap: m.sub + 6 };
    if (place === 'left') return { x: -c.lx, y: c.ly, anchor: 'end' as const, gap: m.sub + 6 };
    return { x: c.lx, y: c.ly, anchor: 'start' as const, gap: m.sub + 6 };
  }
  if (place === 'below') return { x: 0, y: size * 0.77 + 12 + m.label + 6, anchor: 'middle' as const, gap: 18 };
  if (place === 'left') return { x: -(size / 2 + 26), y: -4, anchor: 'end' as const, gap: 18 };
  return { x: size / 2 + 26, y: -4, anchor: 'start' as const, gap: 18 };
};
