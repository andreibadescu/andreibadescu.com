// Captures real UI screenshots from the lab (media/lab/up.sh) into src/content/devlog/images/.
// Usage: node media/screenshots/capture.mjs [hubble] [grafana] [argocd] [rollouts]
import { execFileSync, spawn } from 'node:child_process';
import { chromium } from '@playwright/test';

const want = new Set(process.argv.slice(2).length ? process.argv.slice(2) : ['hubble', 'grafana', 'argocd', 'rollouts']);
const ctx = ['--context', 'kind-devlog'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const procs = [];
const forward = (args) => procs.push(spawn('kubectl', [...ctx, ...args], { stdio: 'ignore' }));
if (want.has('hubble')) forward(['-n', 'kube-system', 'port-forward', 'svc/hubble-ui', '12000:80']);
if (want.has('grafana')) forward(['-n', 'monitoring', 'port-forward', 'svc/monitoring-grafana', '3300:80']);
if (want.has('argocd')) forward(['-n', 'argocd', 'port-forward', 'svc/argocd-server', '8443:443']);
if (want.has('rollouts')) procs.push(spawn('kubectl', ['argo', 'rollouts', 'dashboard', '--port', '3100', ...ctx], { stdio: 'ignore' }));
await sleep(4000);

const browser = await chromium.launch({ channel: 'chrome' });
const out = 'src/content/devlog/images';
const shot = async (name, url, prepare, opts = {}) => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, ignoreHTTPSErrors: true, ...opts });
  const page = await context.newPage();
  await page.goto(url, { waitUntil: 'networkidle' }).catch(() => undefined);
  if (prepare) await prepare(page);
  await page.screenshot({ path: `${out}/${name}.png` });
  await context.close();
  console.log('saved', name);
};
try {
  if (want.has('hubble')) await shot('hubble-ui-service-map', 'http://localhost:12000/?namespace=shop', (p) => p.waitForTimeout(9000));
  if (want.has('grafana')) {
    const auth = { Authorization: `Basic ${Buffer.from('admin:devlog').toString('base64')}` };
    const res = await fetch('http://localhost:3300/api/search?query=' + encodeURIComponent('Compute Resources / Namespace (Pods)'), { headers: auth });
    const [dash] = await res.json();
    await shot('grafana-namespace-pods', `http://localhost:3300${dash.url}?var-namespace=shop&from=now-30m&to=now&kiosk`, (p) => p.waitForTimeout(6000), { extraHTTPHeaders: auth });
  }
  if (want.has('argocd')) {
    const password = Buffer.from(execFileSync('kubectl', [...ctx, '-n', 'argocd', 'get', 'secret', 'argocd-initial-admin-secret', '-o', 'jsonpath={.data.password}']).toString(), 'base64').toString();
    await shot('argocd-guestbook', 'https://localhost:8443/login', async (p) => {
      await p.fill('input[name="username"]', 'admin');
      await p.fill('input[name="password"]', password);
      await p.click('button[type="submit"]');
      await p.waitForTimeout(3000);
      await p.goto('https://localhost:8443/applications/argocd/guestbook?view=tree', { waitUntil: 'networkidle' });
      await p.waitForTimeout(5000);
    });
  }
  if (want.has('rollouts')) await shot('argo-rollouts-dashboard', 'http://localhost:3100/rollouts/rollout/rollouts-demo/shop', (p) => p.waitForTimeout(5000));
} finally {
  await browser.close();
  for (const p of procs) p.kill();
}
