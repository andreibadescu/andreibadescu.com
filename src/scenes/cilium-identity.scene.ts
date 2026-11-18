import { defineScene } from './engine';

// Cilium enforces policy by identity (derived from labels), not by IP. Times are in seconds.
export default defineScene({
  id: 'cilium-identity',
  title: 'Cilium identities: labels become identities, policies become identity pairs, IPs stop mattering',
  width: 900,
  height: 480,
  duration: 28,
  poster: 13,
  nodes: [
    { id: 'zoneA', shape: 'zone', label: 'node-a', x: 345, y: 200, w: 290, h: 330 },
    { id: 'zoneB', shape: 'zone', label: 'node-b', x: 705, y: 200, w: 290, h: 330 },
    { id: 'api', icon: 'pod', label: 'api', sub: 'app=api', x: 300, y: 105 },
    { id: 'pg', icon: 'pod', label: 'postgres', sub: 'app=postgres', x: 760, y: 130, place: 'below' },
    { id: 'fe', icon: 'pod', label: 'frontend', sub: 'app=frontend', x: 420, y: 300, opacity: 0, scale: 0.6, place: 'below' },
    { id: 'policy', shape: 'chip', label: 'CiliumNetworkPolicy', sub: 'api → postgres : TCP/5432', x: 525, y: 425, w: 330, h: 54, opacity: 0, tone: 'accent' },
    { id: 'map', shape: 'chip', label: 'eBPF policy map', sub: '(4012 → 7731, 5432) allow', x: 140, y: 330, w: 250, h: 54, opacity: 0 },
  ],
  links: [
    { id: 'ap', from: 'api', to: 'pg', via: 'x', opacity: 0.35 },
    { id: 'fp', from: 'fe', to: 'pg', via: 'x', tone: 'bad', dashed: true, opacity: 0 },
  ],
  chapters: [
    { at: 0, title: 'Labels become identities', caption: 'Every pod with the same identity-relevant labels gets the same numeric identity: api is 4012, postgres is 7731. IPs are not part of it.' },
    { at: 5, title: 'Policies become identity pairs', caption: '“api may reach postgres on 5432” compiles to an entry keyed by identities in an eBPF map on each node.' },
    { at: 10, title: 'Packets are checked by identity', caption: 'For each new connection the datapath looks up the source and destination identities in the map. api → postgres matches: allowed.' },
    { at: 15, title: 'api restarts with a new IP', caption: 'The pod gets a new IP but keeps its labels, so its identity is still 4012. Only the IP-to-identity cache changes; no policy is rewritten.' },
    { at: 21, title: 'A pod without the label', caption: 'frontend has identity 9001 and there is no entry for 9001 → 7731. Its packets are dropped, and Hubble shows exactly that.' },
  ],
  steps: [
    { at: 1.2, node: 'api', set: { tone: 'accent', sub: 'identity 4012' } },
    { at: 2.2, node: 'pg', set: { tone: 'accent', sub: 'identity 7731' } },
    { at: 5.2, node: 'policy', set: { opacity: 1 } },
    { at: 6.4, node: 'map', set: { opacity: 1 } },
    { at: 10, link: 'ap', set: { opacity: 1, tone: 'good' } },
    { at: 15, node: 'api', set: { opacity: 0.2, scale: 0.7 }, dur: 0.5 },
    { at: 15.8, node: 'api', set: { opacity: 1, scale: 1, sub: 'new IP · identity 4012' }, dur: 0.8, ease: 'spring' },
    { at: 15.8, node: 'api', set: { tone: 'warn' } },
    { at: 18.5, node: 'api', set: { tone: 'accent' } },
    { at: 21, node: 'fe', set: { opacity: 1, scale: 1 }, dur: 0.8, ease: 'spring' },
    { at: 22, node: 'fe', set: { sub: 'identity 9001' } },
    { at: 22.4, link: 'fp', set: { opacity: 1 } },
    { at: 23.6, node: 'fe', set: { tone: 'bad', sub: '9001 → 7731 DROPPED' } },
  ],
  flows: [
    { link: 'ap', from: 10.2, to: 15, every: 0.8, tone: 'good' },
    { link: 'ap', from: 16.6, to: 28, every: 0.8, tone: 'good' },
    { link: 'fp', from: 22.6, to: 28, every: 1.1, travel: 1.2, tone: 'bad' },
  ],
});
