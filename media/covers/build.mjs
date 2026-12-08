// Builds a cover for every devlog post from the post's own real material, framed with the project's logo:
// a lab screenshot, an explainer (final step) or a recorded terminal session, in that order of preference
// unless overridden below. Posts with none get a logo card. Output: src/assets/devlog/covers/<slug>.jpg (1600×900).
// Usage: node media/covers/build.mjs [slug ...]   (site served on :8792, for explainer and diagram captures)
import { readdir, readFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';
import sharp from 'sharp';
import * as si from 'simple-icons';

const posts = 'src/content/devlog';
const lucide = async (name) => JSON.parse((await readFile(`node_modules/@lucide/astro/src/icons/${name}.ts`, 'utf8')).match(/iconData: LucideIconData = (\{.*\});/)[1]).node;
const cloud = await lucide('cloud');
const brands = {
  kubernetes: ['Kubernetes', si.siKubernetes], cilium: ['Cilium', si.siCilium], argo: ['Argo Rollouts', si.siArgo], otel: ['OpenTelemetry', si.siOpentelemetry],
  prometheus: ['Prometheus', si.siPrometheus], grafana: ['Grafana', si.siGrafana], terraform: ['Terraform', si.siTerraform], rabbitmq: ['RabbitMQ', si.siRabbitmq],
  wireshark: ['Wireshark', si.siWireshark], linux: ['Linux', si.siLinux], containerd: ['containerd', si.siContainerd], cncf: ['CNCF', si.siCncf],
  entra: ['Microsoft Entra ID', { hex: '3B9BFF', lucide: cloud }], crossplane: ['Crossplane', si.siCncf], capi: ['Cluster API', si.siKubernetes],
  azure: ['Microsoft Azure', { hex: '3B9BFF', lucide: cloud }], istio: ['Istio', si.siIstio], envoy: ['Envoy', si.siEnvoyproxy],
};
const brandOf = {
  'cilium-in-practice': 'cilium', 'cilium-killed-service-meshes-and-ingress-controllers': 'cilium', 'canary-deployments-argo-rollouts-part-2': 'argo',
  'opentelemetry-from-zero-to-production': 'otel', 'observability-in-practice': 'grafana', 'sre-slos-error-budgets-and-incidents': 'prometheus',
  'terraform-lessons': 'terraform', 'rabbitmq-on-kubernetes': 'rabbitmq', 'wireshark-for-kubernetes': 'wireshark', ebpf: 'linux', 'linux-kernel-7-0': 'linux',
  'ss-vs-lsof': 'linux', 'sys-ptrace': 'linux', 'localhost-is-not-127-0-0-1': 'linux', 'tcp-hanging-keepalive-timeouts': 'linux', 'nc-vs-telnet': 'linux',
  'ping-is-usually-useless': 'linux', 'azure-linux-vs-amazon-linux': 'linux', 'how-containers-are-created': 'containerd', 'kcna-vs-kcsa': 'cncf',
  'azure-entra-id-explained': 'entra', 'crossplane-v2': 'crossplane', 'cluster-api': 'capi',
  'azure-front-door-regional-failover': 'azure', 'avs-vs-native-vms-vs-aks': 'azure', 'five-nines-on-a-four-nines-cloud': 'azure',
  'fail-over-fast-fail-back-slow': 'azure', 'default-deny-network-policies-at-scale': 'cilium', 'network-policy-vs-istio': 'istio',
  'from-alert-to-root-cause': 'envoy',
};
// Prefer a specific source where the default pick isn't the most telling one.
const prefer = { 'cluster-api': 'explainer' };

const glyph = ([, b]) => {
  const dark = (h) => { const [r, g, bl] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255); return 0.2126 * r + 0.7152 * g + 0.0722 * bl < 0.25; };
  const fill = dark(b.hex) ? '#ffffff' : `#${b.hex}`;
  return b.lucide
    ? `<svg viewBox="0 0 24 24" fill="none" stroke="${fill}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${b.lucide.map(([t, a]) => `<${t} ${Object.entries(a).map(([k, v]) => `${k}="${v}"`).join(' ')}/>`).join('')}</svg>`
    : `<svg viewBox="0 0 24 24"><path d="${b.path}" fill="${fill}"/></svg>`;
};
const esc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const html = ({ brand, tags, image, kind, term }) => `<!doctype html><html><head><style>
  * { box-sizing: border-box; margin: 0; }
  body { width: 1600px; height: 900px; overflow: hidden; font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif;
    background: radial-gradient(circle at 1px 1px, #d5dcea 1.4px, transparent 0) 0 0 / 26px 26px, linear-gradient(135deg, #f7f9fc, #e9effa); }
  .chip { position: absolute; left: 72px; top: 64px; display: flex; align-items: center; gap: 22px; }
  .tile { width: 92px; height: 92px; border-radius: 24px; background: #171d2b; display: grid; place-items: center; box-shadow: 0 10px 30px -12px rgba(23,29,43,.5); }
  .tile svg { width: 56px; height: 56px; }
  .name { font-size: 40px; font-weight: 700; color: #171d2b; letter-spacing: -0.5px; }
  .tags { margin-top: 6px; font: 20px Menlo, monospace; color: #626c7d; }
  .win { position: absolute; left: 72px; right: 72px; top: 196px; bottom: -40px; border-radius: 20px 20px 0 0; overflow: hidden;
    background: ${kind === 'terminal' ? '#0d1117' : '#ffffff'}; box-shadow: 0 30px 80px -30px rgba(23,29,43,.55), 0 0 0 1px rgba(23,29,43,.12); }
  .bar { height: 44px; display: flex; align-items: center; gap: 10px; padding: 0 20px; background: ${kind === 'terminal' ? '#161b22' : '#f1f4f9'}; border-bottom: 1px solid ${kind === 'terminal' ? '#30363d' : '#e2e6ed'}; }
  .bar i { width: 14px; height: 14px; border-radius: 50%; } .bar i:nth-child(1) { background: #ff5f57; } .bar i:nth-child(2) { background: #febc2e; } .bar i:nth-child(3) { background: #28c840; }
  .shot { width: 100%; height: calc(100% - 44px); object-fit: cover; object-position: top left; display: block; ${kind === 'explainer' || kind === 'flow' ? 'object-fit: contain; object-position: center; background: #f8fafc; padding: 24px;' : ''} }
  pre { margin: 0; padding: 28px 32px; font: 25px/1.5 Menlo, monospace; color: #e6edf3; white-space: pre-wrap; word-break: break-all; }
  pre b { color: #3fb950; font-weight: 400; } pre .c { color: #f0f6fc; }
  .card { position: absolute; inset: 0; display: grid; place-items: center; }
  .card .tile { width: 220px; height: 220px; border-radius: 56px; } .card .tile svg { width: 130px; height: 130px; }
</style></head><body>
  ${image
    ? `<div class="chip"><div class="tile">${glyph(brand)}</div><div><div class="name">${brand[0]}</div><div class="tags">${tags}</div></div></div>
       <div class="win"><div class="bar"><i></i><i></i><i></i></div>${term ? `<pre>${term}</pre>` : `<img class="shot" src="${image}">`}</div>`
    : `<div class="card"><div style="text-align:center"><div class="tile" style="margin:0 auto">${glyph(brand)}</div><div class="name" style="margin-top:36px;font-size:64px">${brand[0]}</div><div class="tags" style="font-size:26px;margin-top:12px">${tags}</div></div></div>`}
</body></html>`;

const only = process.argv.slice(2);
const browser = await chromium.launch({ channel: 'chrome' });
const site = await browser.newPage({ viewport: { width: 1280, height: 1000 }, deviceScaleFactor: 2, reducedMotion: 'reduce' });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
for (const f of (await readdir(posts)).filter((f) => /\.mdx?$/.test(f))) {
  const slug = f.replace(/\.mdx?$/, '');
  if (only.length && !only.includes(slug)) continue;
  const text = await readFile(`${posts}/${f}`, 'utf8');
  const tags = (text.match(/^tags: \[(.*)\]$/m)?.[1] ?? '').replace(/'/g, '').split(', ').slice(0, 3).join(' · ');
  // Posts with a main scene: the cover is that scene, drawn by the site itself (never terminal text).
  const sceneId = text.match(/^scene: ([\w-]+)$/m)?.[1];
  if (sceneId) {
    // the scene's poster frame, as rendered on the article (paused before it starts playing)
    await site.goto(`http://localhost:8792/devlog/${slug}`, { waitUntil: 'networkidle' });
    const shotBuf = await site.locator('figure[data-scene] .scene-stage').first().screenshot();
    const inner = await sharp(shotBuf).resize(1600, 900, { fit: 'contain', background: '#eaf0f9' }).toBuffer();
    await sharp(inner).flatten({ background: '#eaf0f9' }).jpeg({ quality: 86, mozjpeg: true }).toFile(`src/assets/devlog/covers/${slug}.jpg`);
    console.log(slug.padEnd(48), 'scene');
    continue;
  }
  const shot = text.match(/<!-- screenshot:([\w-]+) -->/)?.[1];
  const ex = text.match(/<!-- explainer:([\w-]+) -->/)?.[1];
  const rec = text.match(/<!-- terminal:([\w-]+) -->/)?.[1];
  const order = prefer[slug] === 'explainer' ? ['explainer', 'screenshot', 'terminal', 'flow'] : ['screenshot', 'explainer', 'terminal', 'flow'];
  let image, kind, term;
  for (const k of order) {
    if (k === 'screenshot' && shot) { image = await readFile(`${posts}/images/${shot}.png`); kind = k; break; }
    if (k === 'terminal' && rec) {
      // The cleaned final screen of the recording, without kubectl debug's boilerplate lines.
      const noise = /^(if it is still running$|Targeting container|Defaulting debug|All commands and output|If you don't see|mation passed|'t support this|Session ended|cfstp -c|.* -c debugger-|\s*$)/;
      const lines = (await readFile(`media/terminals/out/${rec}.final.txt`, 'utf8')).split('\n').filter((l) => !noise.test(l)).slice(0, 16);
      term = lines.map((l) => (l.startsWith('$ ') ? `<b>$</b> <span class="c">${esc(l.slice(2))}</span>` : esc(l))).join('\n');
      image = true; kind = k; break;
    }
    if ((k === 'explainer' && ex) || (k === 'flow' && text.includes('class="flow"'))) {
      await site.goto(`http://localhost:8792/devlog/${slug}`, { waitUntil: 'networkidle' });
      if (k === 'explainer') {
        const fig = site.locator('[data-explainer]').first();
        await fig.locator('.ex-steps li').last().evaluate((el) => el.click());
        await site.waitForTimeout(300);
        image = await fig.locator('.ex-stage').screenshot();
      } else {
        // Sections below the first screen render on demand (content-visibility), so let the layout settle first.
        const fig = site.locator('figure.flow').first();
        await fig.scrollIntoViewIfNeeded();
        await site.waitForTimeout(500);
        image = await fig.screenshot();
      }
      kind = k;
      break;
    }
  }
  const data = image && image !== true ? `data:image/png;base64,${(await sharp(image).png().toBuffer()).toString('base64')}` : image;
  await page.setContent(html({ brand: brands[brandOf[slug] ?? 'kubernetes'], tags, image: data, kind, term }));
  await page.waitForTimeout(100);
  await sharp(await page.screenshot()).jpeg({ quality: 84, mozjpeg: true }).toFile(`src/assets/devlog/covers/${slug}.jpg`);
  console.log(slug.padEnd(48), kind ?? 'logo');
}
await browser.close();
