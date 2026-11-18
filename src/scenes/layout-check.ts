/**
 * Layout checker for scenes: at a given time and theme, finds links that run through another node, icons that
 * overlap, and labels that collide with each other, with icons, pedestals or links. Pure geometry (text widths
 * are estimated), so it runs in unit tests for every scene, theme and chapter.
 */
import { posterTime, type Scene, settleAt, stateAt } from './engine';
import { labelSpot, metricsOf, objectsFor, platform, project, projectionOf, shape3d, solid, type Theme, wirePoints } from './render';

type Box = { l: number; t: number; r: number; b: number; what: string };
const SANS = 0.58;
const MONO = 0.6;
const textBox = (x: number, baseline: number, text: string, size: number, k: number, anchor: 'start' | 'middle' | 'end', what: string): Box => {
  const w = text.length * size * k;
  const l = anchor === 'start' ? x : anchor === 'middle' ? x - w / 2 : x - w;
  return { l, r: l + w, t: baseline - size * 0.8, b: baseline + size * 0.2, what };
};
const overlap = (a: Box, b: Box, pad = 1) => Math.min(a.r, b.r) - Math.max(a.l, b.l) > pad && Math.min(a.b, b.b) - Math.max(a.t, b.t) > pad;
const segHitsBox = (x1: number, y1: number, x2: number, y2: number, bx: Box) => {
  for (let i = 0; i <= 60; i++) {
    const x = x1 + ((x2 - x1) * i) / 60;
    const y = y1 + ((y2 - y1) * i) / 60;
    if (x > bx.l + 1 && x < bx.r - 1 && y > bx.t + 1 && y < bx.b - 1) return true;
  }
  return false;
};
const segDist = (px: number, py: number, x1: number, y1: number, x2: number, y2: number) => {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const p = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(px - (x1 + p * dx), py - (y1 + p * dy));
};

export function checkLayout(scene: Scene, theme: Theme, t: number): string[] {
  const st = stateAt(scene, t);
  const iso = projectionOf(theme) === 'iso';
  const seen = (o: number) => o >= 0.3;
  const issues: string[] = [];
  const icons: { id: string; x: number; y: number; r: number }[] = [];
  const bases: { id: string; x: number; y: number; rx: number; ry: number }[] = [];
  const labels: Box[] = [];
  const solids: Box[] = [];
  for (const n of scene.nodes) {
    const v = st.nodes[n.id]!;
    if (!seen(v.opacity)) continue;
    if (n.shape === 'zone') {
      if (!v.label) continue;
      if (solid(theme)) {
        const [x, y] = platform(theme, scene, v.x, v.y, n.w!, n.h!).labelAt;
        labels.push(textBox(x, y, v.label, 14, MONO, 'start', `${n.id} label`));
      } else if (iso) {
        const [x, y] = project(theme, scene, v.x + n.w! / 2, v.y - n.h! / 2);
        labels.push(textBox(x + 8, y + 4, v.label, 13, MONO, 'start', `${n.id} label`));
      } else labels.push(textBox(v.x - n.w! / 2 + 16, v.y - n.h! / 2 + 26, v.label, 13, MONO, 'start', `${n.id} label`));
      continue;
    }
    if (n.shape === 'chip') {
      solids.push({ l: v.x - n.w! / 2, r: v.x + n.w! / 2, t: v.y - n.h! / 2, b: v.y + n.h! / 2, what: `${n.id} badge` });
      continue;
    }
    const m = metricsOf(theme);
    const size = (n.size ?? 56) * m.scale * v.scale;
    const [x, y] = project(theme, scene, v.x, v.y);
    if (solid(theme)) {
      // a 3D object: its body as a circle around its middle, labels where the style puts them
      const o = objectsFor(theme, n);
      const g = shape3d(theme, size, o, n);
      icons.push({ id: n.id, x: x + g.body.cx, y: y + g.body.cy, r: g.body.r });
      bases.push({ id: n.id, x, y, rx: g.base.rx, ry: g.base.ry });
      const ls = labelSpot(theme, size, n.place, o, n);
      if (v.label) labels.push(textBox(x + ls.x, y + ls.y, v.label, m.label, SANS, ls.anchor, `${n.id} label`));
      if (v.sub) labels.push(textBox(x + ls.x, y + ls.y + ls.gap, v.sub, m.sub, MONO, ls.anchor, `${n.id} sub`));
      continue;
    }
    icons.push({ id: n.id, x, y, r: size / 2 + 10 });
    if (iso) {
      // the visible part of the pedestal: below the card and out to its side corners
      solids.push({ l: x - size * 0.86, r: x + size * 0.86, t: y + size * 0.29, b: y + size * 0.77 + 12, what: `${n.id} pedestal` });
      const ls = labelSpot(theme, size, n.place);
      if (v.label) labels.push(textBox(x + ls.x, y + ls.y, v.label, 15, SANS, ls.anchor, `${n.id} label`));
      if (v.sub) labels.push(textBox(x + ls.x, y + ls.y + ls.gap, v.sub, 12.5, MONO, ls.anchor, `${n.id} sub`));
    } else {
      if (v.label) labels.push(textBox(x, y + size / 2 + 30, v.label, 15, SANS, 'middle', `${n.id} label`));
      if (v.sub) labels.push(textBox(x, y + size / 2 + 50, v.sub, 12.5, MONO, 'middle', `${n.id} sub`));
    }
  }
  const iconBox = (i: (typeof icons)[number]): Box => ({ l: i.x - i.r, r: i.x + i.r, t: i.y - i.r, b: i.y + i.r, what: `${i.id} icon` });
  // icons overlapping icons
  for (let i = 0; i < icons.length; i++)
    for (let j = i + 1; j < icons.length; j++) if (Math.hypot(icons[i]!.x - icons[j]!.x, icons[i]!.y - icons[j]!.y) < icons[i]!.r + icons[j]!.r - 2) issues.push(`icons overlap: ${icons[i]!.id} / ${icons[j]!.id}`);
  // labels against labels, icons, pedestals and badges
  for (let i = 0; i < labels.length; i++) {
    for (let j = i + 1; j < labels.length; j++) if (overlap(labels[i]!, labels[j]!)) issues.push(`labels overlap: ${labels[i]!.what} / ${labels[j]!.what}`);
    for (const ic of icons) if (!labels[i]!.what.startsWith(`${ic.id} `) && overlap(labels[i]!, iconBox(ic), 3)) issues.push(`label on icon: ${labels[i]!.what} / ${ic.id}`);
    for (const s of solids) if (!labels[i]!.what.startsWith(s.what.split(' ')[0]! + ' ') && overlap(labels[i]!, s, 2)) issues.push(`label on ${s.what}: ${labels[i]!.what}`);
  }
  // links through other nodes, or through labels and badges
  for (const l of scene.links) {
    const lv = st.links[l.id]!;
    if (!seen(lv.opacity)) continue;
    const w = wirePoints(theme, scene, st, l);
    for (let k = 1; k < w.length; k++) {
      const [x1, y1] = w[k - 1]!;
      const [x2, y2] = w[k]!;
      // In 3D, a floor link passing behind an upright object is normal occlusion; it must only avoid the object's
      // footprint. Arrows from badges are flat UI on top of the scene, so they must avoid whole objects.
      const fromBadge = [l.from, l.to].some((id) => scene.nodes.find((q) => q.id === id)?.shape === 'chip');
      // big 3D pieces: a link must clear their whole body, not just the footprint, or it looks like it pierces them
      const bigPieces = scene.nodes.some((q) => ['piece', 'tower', 'mpod', 'msvc', 'asset'].includes(objectsFor(theme, q)));
      if (solid(theme) && !fromBadge && !bigPieces) {
        for (const bs of bases)
          if (bs.id !== l.from && bs.id !== l.to)
            for (let k2 = 0; k2 <= 40; k2++) {
              const px = x1 + ((x2 - x1) * k2) / 40;
              const py = y1 + ((y2 - y1) * k2) / 40;
              if (Math.hypot((px - bs.x) / (bs.rx + 8), (py - bs.y) / (bs.ry + 8)) < 1) {
                issues.push(`link ${l.id} runs into ${bs.id}`);
                break;
              }
            }
      } else for (const ic of icons) if (ic.id !== l.from && ic.id !== l.to && segDist(ic.x, ic.y, x1, y1, x2, y2) < ic.r - 4) issues.push(`link ${l.id} runs through ${ic.id}`);
      for (const b of labels) if (segHitsBox(x1, y1, x2, y2, b)) issues.push(`link ${l.id} crosses ${b.what}`);
      for (const s of solids) if (!s.what.startsWith(`${l.from} `) && !s.what.startsWith(`${l.to} `) && segHitsBox(x1, y1, x2, y2, s)) issues.push(`link ${l.id} crosses ${s.what}`);
    }
  }
  // a piece must stand fully on the platform of the zone it is in
  if (solid(theme)) {
    const inPoly = (px: number, py: number, poly: [number, number][]) => {
      let inside = false;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const [xi, yi] = poly[i]!;
        const [xj, yj] = poly[j]!;
        if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
      }
      return inside;
    };
    for (const z of scene.nodes.filter((q) => q.shape === 'zone')) {
      const zv = st.nodes[z.id]!;
      if (!seen(zv.opacity)) continue;
      const poly = platform(theme, scene, zv.x, zv.y, z.w!, z.h!).top.split(' ').map((p) => p.split(',').map(Number) as [number, number]);
      for (const bs of bases) {
        const nv = st.nodes[bs.id]!;
        if (Math.abs(nv.x - zv.x) > z.w! / 2 || Math.abs(nv.y - zv.y) > z.h! / 2) continue;
        const out = Array.from({ length: 16 }, (_, k) => [bs.x + Math.cos((k * Math.PI) / 8) * bs.rx, bs.y + Math.sin((k * Math.PI) / 8) * bs.ry]).some(([px, py]) => !inPoly(px!, py!, poly));
        if (out) issues.push(`${bs.id} hangs over the edge of ${z.id}`);
      }
    }
  }
  // everything inside the canvas
  for (const b of [...labels, ...solids]) if (b.l < 4 || b.t < 4 || b.r > scene.width - 4 || b.b > scene.height - 4) issues.push(`outside the canvas: ${b.what}`);
  // objects (their whole body, not just the label) must not be cut off by the frame
  for (const ic of icons) if (ic.x - ic.r < 2 || ic.y - ic.r < 2 || ic.x + ic.r > scene.width - 2 || ic.y + ic.r > scene.height - 2) issues.push(`outside the canvas: ${ic.id}`);
  return [...new Set(issues)];
}

/** The moments worth checking: each chapter's settled picture and the poster. */
export const checkTimes = (scene: Scene) => [...new Set([...scene.chapters.map((_, i) => settleAt(scene, i)), posterTime(scene)])];
