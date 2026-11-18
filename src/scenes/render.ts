import { radius, type Scene, type SceneLink, type SceneState } from './engine';

export type Theme = 'flat' | 'iso' | 'sketch' | 'blueprint';
export const THEMES: Theme[] = ['flat', 'iso', 'sketch', 'blueprint'];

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
  if (theme !== 'iso') return [x, y];
  const m = isoMatrix(s);
  return [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f];
};

export const planeTransform = (theme: Theme, s: Scene) => {
  if (theme !== 'iso') return undefined;
  const m = isoMatrix(s);
  return `matrix(${[m.a, m.b, m.c, m.d, m.e, m.f].map((v) => v.toFixed(4)).join(' ')})`;
};

export const fmtTime = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

/**
 * Where a link is drawn on screen. Flat themes use the engine's points; in 'iso' both ends are projected
 * (badges stay flat) and the line is trimmed again in screen space, so it meets each node's edge.
 */
export const wirePoints = (theme: Theme, s: Scene, st: SceneState, l: SceneLink): [[number, number], [number, number]] => {
  if (theme !== 'iso') return st.links[l.id]!.points as [[number, number], [number, number]];
  const ends = [l.from, l.to].map((id) => {
    const n = s.nodes.find((x) => x.id === id)!;
    const v = st.nodes[id]!;
    const [x, y] = n.shape === 'chip' ? [v.x, v.y] : project(theme, s, v.x, v.y);
    return { x, y, r: radius(n) * v.scale };
  });
  const [a, b] = ends as [{ x: number; y: number; r: number }, { x: number; y: number; r: number }];
  const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const ux = (b.x - a.x) / len;
  const uy = (b.y - a.y) / len;
  return [
    [a.x + ux * a.r, a.y + uy * a.r],
    [b.x - ux * b.r, b.y - uy * b.r],
  ];
};

/** A packet's screen position on its link's drawing. */
export const packetPoint = (w: [[number, number], [number, number]], q: number): [number, number] => [w[0][0] + (w[1][0] - w[0][0]) * q, w[0][1] + (w[1][1] - w[0][1]) * q];
