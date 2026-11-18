import { along, type Pt, type Scene, type SceneLink, type SceneState, trimEnds } from './engine';

export type Theme = 'isoblue' | 'flat' | 'iso' | 'sketch' | 'blueprint';
export const THEMES: Theme[] = ['isoblue', 'flat', 'iso', 'sketch', 'blueprint'];
/** The site's scene style: isometric 3D in the dark blueprint palette, without the grid. */
export const DEFAULT_THEME: Theme = 'isoblue';

/** A theme is a projection (flat or isometric) plus a palette (light, sketch or blueprint). */
export const projectionOf = (t: Theme) => (t === 'iso' || t === 'isoblue' ? 'iso' : 'flat');
export const paletteOf = (t: Theme) => (t === 'sketch' ? 'sketch' : t === 'blueprint' || t === 'isoblue' ? 'blueprint' : 'light');
const isIso = (t: Theme) => projectionOf(t) === 'iso';

/**
 * Isometric projection for the 'iso' theme: the plane (zones, links, packets) is drawn through this matrix,
 * and nodes stay upright at the projected point. Other themes draw the plane as is.
 */
export const isoMatrix = (s: Scene) => {
  const k = 0.72;
  const cx = s.width / 2;
  const cy = s.height / 2;
  const a = 0.866 * k;
  const b = 0.5 * k;
  // The floor is lifted so badges along the bottom (drawn flat, in screen space) stay clear of it.
  return { a, b, c: -a, d: b, e: cx - a * cx + a * cy, f: cy - b * cx - b * cy - 45 };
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
  return trimEnds([at(A, a), ...corner, at(B, b)], A, a.scale, B, b.scale);
};

/** A packet's screen position on its link's drawing. */
export const packetPoint = (w: Pt[], q: number): Pt => along(w, q);

export const polyPoints = (w: Pt[]) => w.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
