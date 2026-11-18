import { defineScene, type Flow } from '@/scenes/engine';
import { defineSession } from './engine';

// The recorded drain of a single-replica Redis: the picture changes exactly when the terminal shows it happening.
export default defineSession({
  id: 'pdb-drain',
  terminal: 'pdb-drain',
  build: (term, tl) => {
    const drain = term.steps[1]!;
    const T = tl.steps[1]!.lines;
    const when = (match: (l: string) => boolean) => drain.out.flatMap((l, i) => (match(l) ? [T[i]!] : []));
    const cordon = when((l) => l.startsWith('node/'))[0] ?? tl.steps[1]!.typeEnd + 0.4;
    const evictions = when((l) => l.startsWith('evicting pod'));
    const refusals = when((l) => l.startsWith('error when evicting') && l.includes('violate'));
    const failed = when((l) => l.startsWith('There are pending') || l.startsWith('error: unable to drain'))[0] ?? tl.duration - 1;
    const budgetShown = tl.steps[0]!.lines[1] ?? tl.steps[0]!.typeEnd;
    const flows: Flow[] = [
      ...evictions.map((at): Flow => ({ link: 'ev', from: at, to: at + 0.2, every: 0.5, travel: 0.6, tone: 'warn' })),
      ...refusals.map((at): Flow => ({ link: 'ev', from: at, to: at + 0.2, every: 0.5, travel: 0.6, tone: 'bad', reverse: true })),
    ];
    return defineScene({
      id: 'pdb-drain-session',
      title: 'The recorded drain of a single-replica Redis, drawn as it happens',
      width: 620,
      height: 560,
      duration: tl.duration,
      poster: failed + 0.4,
      nodes: [
        { id: 'zone', shape: 'zone', label: 'worker2', x: 270, y: 270, w: 300, h: 280 },
        { id: 'redis', icon: 'pod', label: 'redis', sub: '1 replica', x: 270, y: 270 },
        { id: 'pdb', shape: 'chip', label: 'PodDisruptionBudget redis', sub: 'minAvailable: 1', x: 400, y: 508, w: 300, h: 54, tone: 'accent' },
        { id: 'drain', shape: 'chip', label: 'kubectl drain', x: 130, y: 420, w: 220, h: 40, opacity: 0, tone: 'warn' },
      ],
      links: [{ id: 'ev', from: 'drain', to: 'redis', dashed: true, tone: 'warn', opacity: 0 }],
      chapters: tl.chapters.map((c) => ({ at: c.at, title: c.title, caption: c.caption })),
      steps: [
        { at: budgetShown, node: 'pdb', set: { tone: 'bad', sub: 'minAvailable: 1 · allowed: 0' } },
        { at: tl.steps[1]!.start, node: 'drain', set: { opacity: 1 } },
        { at: cordon, node: 'zone', set: { tone: 'warn', label: 'worker2 · cordoned' } },
        { at: evictions[0] ?? cordon, link: 'ev', set: { opacity: 1 } },
        ...refusals.map((at) => ({ at, node: 'redis', set: { tone: 'bad' as const, sub: 'eviction refused (429)' } })),
        { at: failed, node: 'drain', set: { tone: 'bad', label: 'drain failed: timeout' } },
      ],
      flows,
    });
  },
});
