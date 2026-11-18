// The playable mini-cluster: a tiny simulation of a ReplicaSet, the scheduler, the eviction API with a
// PodDisruptionBudget, node failure and kubectl delete, drawn with the same 3D pods as the scenes.
import type { Scene } from '@/scenes/engine';
import { DEFAULT_THEME, platform, project } from '@/scenes/render';
import { modelFrame } from '@/scenes/token3d';

type Phase = 'Pending' | 'Creating' | 'Running' | 'Terminating' | 'Unknown';
type Pod = { id: string; node: number | null; slot: number; phase: Phase; since: number; x: number; y: number; scale: number };
type Budget = { mode: 'none' | 'maxUnavailable' | 'minAvailable'; value: number };

const NS = 'http://www.w3.org/2000/svg';
const W = { width: 900, height: 440 } as Scene;
const NODES = [
  { name: 'node-1', x: 200, y: 200 },
  { name: 'node-2', x: 470, y: 200 },
  { name: 'node-3', x: 740, y: 200 },
];
const SLOTS = [-75, 0, 75].flatMap((dy) => [-55, 55].map((dx) => [dx, dy] as const));
const BUDGETS: Budget[] = [
  { mode: 'maxUnavailable', value: 1 },
  { mode: 'minAvailable', value: 2 },
  { mode: 'minAvailable', value: 99 },
  { mode: 'none', value: 0 },
];
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const P = (x: number, y: number) => project(DEFAULT_THEME, W, x, y);
const el = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
};

document.querySelectorAll<HTMLElement>('[data-cluster]').forEach((fig) => {
  if (fig.dataset.ready) return;
  fig.dataset.ready = '1';
  fig.classList.add('is-ready');
  const svg = fig.querySelector('svg')!;
  const status = fig.querySelector<HTMLElement>('.cluster-status')!;
  const log = fig.querySelector<HTMLOListElement>('.cluster-log')!;
  const pdbBtn = fig.querySelector<HTMLButtonElement>('[data-act="pdb"]')!;
  const failBtn = fig.querySelector<HTMLButtonElement>('[data-act="fail"]')!;

  let now = 0;
  let seq = 0;
  let pods: Pod[] = [];
  let desired = 4;
  let budgetIx = 0;
  let nodes = NODES.map(() => ({ cordoned: false, down: false, downSince: 0 }));
  let drain: { node: number; next: number } | null = null;
  let lastRefusal = -9;
  const events: { at: number; text: string; tone: string }[] = [];
  const budget = () => ({ ...BUDGETS[budgetIx]!, value: BUDGETS[budgetIx]!.value === 99 ? desired : BUDGETS[budgetIx]!.value });
  const say = (text: string, tone = '') => {
    events.unshift({ at: now, text, tone });
    events.length = Math.min(events.length, 7);
    drawLog();
  };
  const name = () => `api-${(++seq * 7919).toString(16).slice(-4).padStart(4, '0')}`;
  const reset = () => {
    now = 0;
    desired = 4;
    budgetIx = 0;
    nodes = NODES.map(() => ({ cordoned: false, down: false, downSince: 0 }));
    drain = null;
    events.length = 0;
    pods = [];
    for (let k = 0; k < desired; k++) {
      const node = k % 3;
      const slot = pods.filter((p) => p.node === node).length;
      const [x, y] = P(NODES[node]!.x + SLOTS[slot]![0], NODES[node]!.y + SLOTS[slot]![1]);
      pods.push({ id: name(), node, slot, phase: 'Running', since: 0, x, y, scale: 1 });
    }
    say('Deployment api: 4 pods running on 3 nodes. Try draining node-1.');
  };
  const healthy = () => pods.filter((p) => p.phase === 'Running').length;
  const allowed = () => {
    const b = budget();
    if (b.mode === 'none') return Infinity;
    if (b.mode === 'maxUnavailable') return Math.max(0, b.value - (desired - healthy()));
    return Math.max(0, healthy() - b.value);
  };
  const freeSlot = (n: number) => [0, 1, 2, 3, 4, 5].find((s) => !pods.some((p) => p.node === n && p.slot === s && p.phase !== 'Pending'));

  const step = (dt: number) => {
    now += dt;
    for (const p of pods) {
      if (p.phase === 'Creating' && now - p.since > 1.4) {
        p.phase = 'Running';
        p.since = now;
      }
    }
    pods = pods.filter((p) => !(p.phase === 'Terminating' && now - p.since > 1.2));
    // node lifecycle: pods on a node that stays NotReady are evicted after a while (4 s here, 5 min by default)
    nodes.forEach((n, i) => {
      if (n.down && now - n.downSince > 4)
        for (const p of pods)
          if (p.node === i && p.phase === 'Unknown') {
            p.phase = 'Terminating';
            p.since = now;
            say(`${p.id} on ${NODES[i]!.name} evicted: node not ready`, 'bad');
          }
    });
    // ReplicaSet: keep `desired` pods that are not being deleted
    const active = pods.filter((p) => p.phase !== 'Terminating');
    if (active.length < desired) {
      const p: Pod = { id: name(), node: null, slot: -1, phase: 'Pending', since: now, x: 110, y: 380, scale: 0.6 };
      pods.push(p);
      say(`ReplicaSet created ${p.id}`);
    } else if (active.length > desired) {
      const victim = [...active].sort((a, b) => (a.phase === 'Running' ? 1 : 0) - (b.phase === 'Running' ? 1 : 0) || b.since - a.since)[0]!;
      victim.phase = 'Terminating';
      victim.since = now;
      say(`ReplicaSet deleted ${victim.id} (scaled down)`);
    }
    // scheduler: pending pods go to the schedulable node with the fewest pods
    for (const p of pods.filter((q) => q.phase === 'Pending')) {
      const options = nodes
        .map((n, i) => ({ i, ok: !n.cordoned && !n.down && freeSlot(i) !== undefined, load: pods.filter((q) => q.node === i && q.phase !== 'Terminating').length }))
        .filter((o) => o.ok)
        .sort((a, b) => a.load - b.load);
      if (!options.length) {
        if (now - p.since > 1.5 && now - p.since < 1.5 + dt) say(`${p.id} Pending: 0/3 nodes are available`, 'warn');
        continue;
      }
      p.node = options[0]!.i;
      p.slot = freeSlot(p.node)!;
      p.phase = 'Creating';
      p.since = now;
      say(`Scheduled ${p.id} to ${NODES[p.node]!.name}`);
    }
    // kubectl drain: cordon, then evict one pod at a time through the eviction API
    if (drain && now >= drain.next) {
      const left = pods.filter((p) => p.node === drain!.node && p.phase !== 'Terminating');
      if (!left.length) {
        say(`${NODES[drain.node]!.name} drained`, 'good');
        drain = null;
      } else if (allowed() > 0) {
        const p = left[0]!;
        p.phase = 'Terminating';
        p.since = now;
        say(`Evicted ${p.id}: the PodDisruptionBudget allowed it`, 'warn');
        drain.next = now + 0.7;
      } else {
        if (now - lastRefusal > 2.5) {
          say(`Cannot evict ${left[0]!.id}: it would violate the PodDisruptionBudget (429), retrying`, 'bad');
          lastRefusal = now;
        }
        drain.next = now + 0.7;
      }
    }
  };

  // ── drawing ──
  const floor = el('g');
  const podLayer = el('g');
  const pendingTag = el('text', { x: 110, y: 425, 'text-anchor': 'middle', class: 'cl-pending' });
  pendingTag.textContent = 'Pending';
  svg.append(floor, podLayer, pendingTag);
  const plates = NODES.map((n) => {
    const pf = platform(DEFAULT_THEME, W, n.x, n.y, 230, 260);
    const g = el('g', { class: 'cl-node' });
    g.append(el('polygon', { points: pf.left, class: 'pf-left' }), el('polygon', { points: pf.right, class: 'pf-right' }), el('polygon', { points: pf.top, class: 'pf-top' }));
    const label = el('text', { x: pf.labelAt[0], y: pf.labelAt[1], class: 'scene-zone-label' });
    g.append(label);
    floor.append(g);
    return { g, label };
  });
  const podEls = new Map<string, SVGGElement>();
  const draw = () => {
    plates.forEach((pl, i) => {
      const n = nodes[i]!;
      pl.g.classList.toggle('tone-warn', n.cordoned && !n.down);
      pl.g.classList.toggle('tone-bad', n.down);
      pl.label.textContent = `${NODES[i]!.name}${n.down ? ' · NotReady' : n.cordoned ? ' · cordoned' : ''}`;
    });
    pendingTag.setAttribute('opacity', pods.some((p) => p.phase === 'Pending') ? '1' : '0');
    const seen = new Set<string>();
    const pendingIx = new Map(pods.filter((p) => p.phase === 'Pending').map((p, k) => [p.id, k]));
    for (const p of [...pods].sort((a, b) => a.y - b.y)) {
      seen.add(p.id);
      let g = podEls.get(p.id);
      if (!g) {
        g = el('g', { class: 'cl-pod' });
        for (let k = 0; k < 5; k++) g.append(el('polygon', { class: 'm-face' }));
        const t = el('text', { class: 'cl-pod-name', y: 26, 'text-anchor': 'middle' });
        t.textContent = p.id;
        g.append(t);
        podEls.set(p.id, g);
      }
      podLayer.append(g);
      const [tx, ty] = p.node === null ? [70 + (pendingIx.get(p.id) ?? 0) * 34, 392] : P(NODES[p.node]!.x + SLOTS[p.slot]![0], NODES[p.node]!.y + SLOTS[p.slot]![1]);
      const k = reduce ? 1 : 0.18;
      p.x += (tx - p.x) * k;
      p.y += (ty - p.y) * k;
      const target = p.phase === 'Terminating' ? Math.max(0.05, 1 - (now - p.since) / 1.2) : p.phase === 'Creating' ? 0.55 + 0.45 * Math.min(1, (now - p.since) / 1.4) : p.phase === 'Pending' ? 0.6 : 1;
      p.scale += (target - p.scale) * (reduce ? 1 : 0.25);
      g.setAttribute('transform', `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)}) scale(${p.scale.toFixed(3)})`);
      g.setAttribute('opacity', p.phase === 'Pending' ? '0.75' : '1');
      const tone = p.phase === 'Terminating' ? 'warn' : p.phase === 'Unknown' ? 'muted' : p.phase === 'Creating' ? 'accent' : 'default';
      const fr = modelFrame('mpod', 40, reduce ? 0.4 : 0.4 + now * 0.4 + (seq % 5), tone, 0);
      const polys = g.querySelectorAll('polygon');
      fr.items.forEach((it, i) => {
        const e = polys[i];
        if (!e) return;
        if (!it.visible) return void e.setAttribute('display', 'none');
        e.removeAttribute('display');
        e.setAttribute('points', it.points!);
        e.setAttribute('fill', it.fill);
      });
      g.classList.toggle('is-creating', p.phase === 'Creating');
    }
    for (const [id, g] of podEls) if (!seen.has(id)) (g.remove(), podEls.delete(id));
    const b = budget();
    const a = allowed();
    status.textContent = `Deployment api: ${desired} desired · ${healthy()} running · PDB ${b.mode === 'none' ? 'none' : `${b.mode}: ${b.value}`} · allowed disruptions: ${a === Infinity ? 'any' : a}`;
    pdbBtn.textContent = `PDB: ${b.mode === 'none' ? 'none' : `${b.mode} ${b.value}`}`;
    failBtn.textContent = nodes[1]!.down ? 'Recover node-2' : 'Fail node-2';
  };
  const drawLog = () => {
    log.replaceChildren(
      ...events.map((e) => {
        const li = document.createElement('li');
        if (e.tone) li.className = `tone-${e.tone}`;
        li.textContent = e.text;
        return li;
      }),
    );
  };

  // ── controls ──
  fig.querySelectorAll<HTMLButtonElement>('[data-act]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const act = btn.dataset.act;
      if (act === 'delete') {
        const running = pods.filter((p) => p.phase === 'Running');
        const p = running[Math.floor(Math.random() * running.length)];
        if (p) {
          p.phase = 'Terminating';
          p.since = now;
          say(`kubectl delete pod ${p.id}: deleted directly (a PodDisruptionBudget only guards evictions)`, 'warn');
        }
      } else if (act === 'drain') {
        const n = Number(btn.dataset.node);
        nodes[n]!.cordoned = true;
        drain = { node: n, next: now + 0.4 };
        say(`kubectl drain ${NODES[n]!.name}: cordoned`, 'warn');
      } else if (act === 'fail') {
        const n = Number(btn.dataset.node);
        const node = nodes[n]!;
        node.down = !node.down;
        node.downSince = now;
        for (const p of pods) if (p.node === n && p.phase !== 'Terminating') p.phase = node.down ? 'Unknown' : 'Running';
        say(node.down ? `${NODES[n]!.name} NotReady: its pods are Unknown` : `${NODES[n]!.name} is back`, node.down ? 'bad' : 'good');
      } else if (act === 'uncordon') {
        nodes.forEach((n) => (n.cordoned = false));
        drain = null;
        say('All nodes uncordoned');
      } else if (act === 'scale') {
        desired = Math.min(9, Math.max(1, desired + Number(btn.dataset.d)));
        say(`Scaled deployment api to ${desired}`);
      } else if (act === 'pdb') {
        budgetIx = (budgetIx + 1) % BUDGETS.length;
        const b = budget();
        say(b.mode === 'none' ? 'PodDisruptionBudget removed' : `PodDisruptionBudget set to ${b.mode}: ${b.value}${BUDGETS[budgetIx]!.value === 99 ? ' (every pod must stay up)' : ''}`);
      } else if (act === 'reset') reset();
      draw();
    }),
  );

  // run only while on screen
  let raf = 0;
  let last = 0;
  const loop = (ts: number) => {
    const dt = last ? Math.min(0.1, (ts - last) / 1000) : 0;
    last = ts;
    step(dt);
    draw();
    raf = requestAnimationFrame(loop);
  };
  new IntersectionObserver(([e]) => {
    if (e?.isIntersecting && !raf) (last = 0), (raf = requestAnimationFrame(loop));
    else if (!e?.isIntersecting && raf) (cancelAnimationFrame(raf), (raf = 0));
  }).observe(fig);
  reset();
  draw();
});
