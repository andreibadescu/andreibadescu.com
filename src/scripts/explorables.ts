// Live numbers ("explorable explanations"): inline steppers change values, results and pictures update at once,
// and YAML lines light up what they control.
import { modelFrame } from '@/scenes/token3d';

const fmtDur = (min: number) => {
  if (min < 1) return `${Math.round(min * 60)} s`;
  if (min < 60) return `${Math.floor(min)} min${min % 1 >= 0.05 ? ` ${Math.round((min % 1) * 60)} s` : ''}`;
  if (min < 48 * 60) return `${(min / 60).toFixed(min < 600 ? 1 : 0).replace(/\.0$/, '')} hours`;
  return `${(min / 1440).toFixed(min < 14400 ? 1 : 0).replace(/\.0$/, '')} days`;
};

document.querySelectorAll<HTMLElement>('[data-explorable]').forEach((fig) => {
  if (fig.dataset.ready) return;
  fig.dataset.ready = '1';
  fig.classList.add('is-ready');
  const vals: Record<string, number | string> = {};
  const nums = [...fig.querySelectorAll<HTMLElement>('[data-num]')];
  for (const n of nums) vals[n.dataset.num!] = Number(n.dataset.value);
  for (const tg of fig.querySelectorAll<HTMLButtonElement>('[data-toggle]')) vals[tg.dataset.toggle!] = tg.textContent!.trim();
  const out = (name: string, v: string) => fig.querySelectorAll(`[data-out="${name}"]`).forEach((el) => (el.textContent = v));

  const update = () => {
    for (const n of nums) n.querySelector('output')!.textContent = `${vals[n.dataset.num!]}${n.dataset.suffix ?? ''}`;
    if (fig.dataset.explorable === 'pdb') pdb();
    if (fig.dataset.explorable === 'budget') budget();
  };

  const pdb = () => {
    const replicas = vals.replicas as number;
    const b = vals.budget as number;
    const mode = vals.mode as string;
    const onNode = Math.min(vals.onNode as number, replicas);
    const allowed = mode === 'maxUnavailable' ? Math.min(b, replicas) : Math.max(0, replicas - b);
    out('allowed', String(allowed));
    let text: string;
    if (onNode === 0) text = 'Nothing to evict: the drain finishes at once.';
    else if (allowed === 0)
      text =
        mode === 'minAvailable' && b >= replicas
          ? `It never finishes. minAvailable: ${b} with ${replicas} replica${replicas > 1 ? 's' : ''} allows no disruption at all, so every eviction gets HTTP 429 and kubectl drain retries until it times out${replicas === 1 ? ' (the single-replica trap)' : ''}.`
          : 'It never finishes: maxUnavailable: 0 allows no disruption, so every eviction is refused and kubectl drain retries until it times out.';
    else {
      const rounds = Math.ceil(onNode / allowed);
      text = `It finishes in ${rounds} round${rounds > 1 ? 's' : ''}: up to ${allowed} pod${allowed > 1 ? 's' : ''} at a time, each round waiting for the replacements to be Ready.`;
    }
    out('drain', text);
    fig.classList.toggle('is-blocked', onNode > 0 && allowed === 0);
    // picture: the pods on the node being drained (left) and elsewhere (right), as 3D cubes
    const svg = fig.querySelector<SVGSVGElement>('.explore-pic')!;
    const NS = 'http://www.w3.org/2000/svg';
    svg.replaceChildren();
    const plate = (x: number, label: string, cls: string) => {
      const g = document.createElementNS(NS, 'g');
      g.setAttribute('class', `ex-plate ${cls}`);
      g.setAttribute('data-link', cls === 'is-drained' ? 'drain' : 'pods');
      const p = document.createElementNS(NS, 'polygon');
      p.setAttribute('points', `${x},150 ${x + 95},95 ${x + 190},150 ${x + 95},205`);
      const t = document.createElementNS(NS, 'text');
      t.setAttribute('x', String(x + 95));
      t.setAttribute('y', '236');
      t.setAttribute('text-anchor', 'middle');
      t.textContent = label;
      g.append(p, t);
      svg.append(g);
    };
    plate(20, 'node being drained', 'is-drained');
    plate(230, 'other nodes', 'is-other');
    const cube = (cx: number, cy: number, tone: 'default' | 'warn' | 'bad') => {
      const g = document.createElementNS(NS, 'g');
      g.setAttribute('transform', `translate(${cx} ${cy})`);
      g.setAttribute('data-link', 'pods');
      for (const it of modelFrame('mpod', 34, 0.35, tone, 0).items) {
        if (!it.visible || it.tag !== 'polygon') continue;
        const p = document.createElementNS(NS, 'polygon');
        p.setAttribute('points', it.points!);
        p.setAttribute('fill', it.fill);
        p.setAttribute('class', 'm-face');
        g.append(p);
      }
      svg.append(g);
    };
    const slots = (x0: number) => [0, 1, 2, 3, 4, 5, 6, 7].map((k) => [x0 + 95 + ((k % 3) - 1) * 44 + (Math.floor(k / 3) % 2) * 10, 150 + (Math.floor(k / 3) - 1) * 26] as const);
    const left = slots(20);
    const right = slots(230);
    for (let k = 0; k < onNode; k++) cube(left[k]![0], left[k]![1], allowed === 0 ? 'bad' : k < allowed ? 'warn' : 'default');
    for (let k = 0; k < replicas - onNode; k++) cube(right[k]![0], right[k]![1], 'default');
  };

  const budget = () => {
    const slo = vals.slo as number;
    const days = vals.days as number;
    const burn = vals.burn as number;
    const minutes = days * 1440 * (1 - slo / 100);
    out('budget', fmtDur(minutes));
    const lastsMin = (days * 1440) / burn;
    out('lasts', fmtDur(lastsMin));
    fig.querySelector<HTMLElement>('[data-out-bar]')?.style.setProperty('--w', String(Math.min(1, 1 / burn)));
  };

  for (const n of nums) {
    const opts = n.dataset.options ? n.dataset.options.split(',').map(Number) : null;
    n.querySelectorAll<HTMLButtonElement>('button[data-d]').forEach((btn) =>
      btn.addEventListener('click', () => {
        const d = Number(btn.dataset.d);
        const cur = vals[n.dataset.num!] as number;
        if (opts) vals[n.dataset.num!] = opts[Math.min(opts.length - 1, Math.max(0, opts.indexOf(cur) + d))]!;
        else vals[n.dataset.num!] = Math.min(Number(n.dataset.max), Math.max(Number(n.dataset.min), cur + d));
        n.classList.remove('is-bump');
        void n.offsetWidth;
        n.classList.add('is-bump');
        update();
      }),
    );
  }
  for (const tg of fig.querySelectorAll<HTMLButtonElement>('[data-toggle]')) {
    tg.addEventListener('click', () => {
      const values = tg.dataset.values!.split(',');
      const next = values[(values.indexOf(vals[tg.dataset.toggle!] as string) + 1) % values.length]!;
      vals[tg.dataset.toggle!] = next;
      tg.textContent = next;
      update();
    });
  }
  // YAML lines and the parts of the picture they control light up together
  const link = (name: string | undefined, on: boolean) => {
    if (!name) return;
    fig.querySelectorAll(`[data-link="${name}"]`).forEach((el) => el.classList.toggle('is-linked', on));
  };
  fig.addEventListener('pointerover', (e) => link((e.target as Element).closest<HTMLElement>('[data-link]')?.dataset.link, true));
  fig.addEventListener('pointerout', (e) => link((e.target as Element).closest<HTMLElement>('[data-link]')?.dataset.link, false));
  fig.addEventListener('focusin', (e) => link((e.target as Element).closest<HTMLElement>('[data-link]')?.dataset.link, true));
  fig.addEventListener('focusout', (e) => link((e.target as Element).closest<HTMLElement>('[data-link]')?.dataset.link, false));
  update();
});
