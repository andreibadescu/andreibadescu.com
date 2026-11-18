import { describe, expect, it } from 'vitest';
import { scenes } from '../../src/scenes';
import { checkLayout, checkTimes } from '../../src/scenes/layout-check';
import { DEFAULT_THEME, type Theme } from '../../src/scenes/render';

describe('scenes', () => {
  const all = Object.values(scenes);
  it('exist', () => expect(all.length).toBeGreaterThan(0));

  for (const s of all) {
    describe(s.id, () => {
      const nodes = new Set(s.nodes.map((n) => n.id));
      const links = new Set(s.links.map((l) => l.id));
      it('references only nodes and links that exist', () => {
        for (const l of s.links) expect([l.from, l.to].every((id) => nodes.has(id)), l.id).toBe(true);
        for (const st of s.steps) expect(st.node ? nodes.has(st.node) : st.link ? links.has(st.link) : false, JSON.stringify(st)).toBe(true);
        for (const f of s.flows) expect(links.has(f.link), f.link).toBe(true);
      });
      it('has chapters in order, inside the duration, with captions', () => {
        s.chapters.forEach((c, i) => {
          expect(c.at).toBeLessThan(s.duration);
          if (i) expect(c.at).toBeGreaterThan(s.chapters[i - 1]!.at);
          expect(c.caption.length).toBeGreaterThan(20);
        });
        expect(s.chapters[0]!.at).toBe(0);
      });
      for (const theme of [...new Set<Theme>([DEFAULT_THEME, 'day-badge', 'day-puck', 'day-float', 'day-stand'])])
        it(`has a clean layout in the ${theme} style at every chapter`, () => {
          const issues = checkTimes(s).flatMap((t) => checkLayout(s, theme, t).map((i) => `t=${t.toFixed(1)}s ${i}`));
          expect(issues).toEqual([]);
        });
    });
  }
});
