/**
 * Lighthouse, run the way the README reports it: the built site served by wrangler (Cloudflare's runtime,
 * same headers and compression as production), mobile and desktop, median of several runs.
 *
 *   pnpm build && pnpm perf            # home page, 3 runs each
 *   pnpm perf / /404                   # specific pages
 *   RUNS=5 pnpm perf
 *
 * Needs Google Chrome installed. Lighthouse is fetched with npx at a pinned version, not installed.
 */
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const LIGHTHOUSE = 'lighthouse@13.5.0';
const PORT = Number(process.env.PERF_PORT ?? 8790);
const runs = Number(process.env.RUNS ?? 3);
const paths = process.argv.slice(2).length ? process.argv.slice(2) : ['/'];
const out = mkdtempSync(join(tmpdir(), 'perf-'));

const server = spawn('pnpm', ['exec', 'wrangler', 'pages', 'dev', 'dist', '--compatibility-date=2026-10-01', `--port=${PORT}`], { stdio: ['ignore', 'pipe', 'pipe'] });
await new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('wrangler did not start in 60 s')), 60_000);
  server.stdout.on('data', (d) => String(d).includes('Ready on') && (clearTimeout(timer), resolve()));
});

const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
try {
  for (const path of paths) {
    for (const preset of ['mobile', 'desktop']) {
      const reports = [];
      for (let i = 0; i < runs; i++) {
        const file = join(out, `${preset}-${i}.json`);
        execFileSync('npx', ['-y', LIGHTHOUSE, `http://localhost:${PORT}${path}`, ...(preset === 'desktop' ? ['--preset=desktop'] : []), '--quiet', '--chrome-flags=--headless=new', '--only-categories=performance,accessibility,best-practices,seo', '--output=json', `--output-path=${file}`], { stdio: 'ignore' });
        reports.push(JSON.parse(readFileSync(file, 'utf8')));
      }
      const score = (k) => median(reports.map((r) => Math.round(r.categories[k].score * 100)));
      const metric = (k) => median(reports.map((r) => r.audits[k].numericValue));
      const bytes = median(reports.map((r) => r.audits['total-byte-weight'].numericValue));
      console.log(
        `${path.padEnd(22)} ${preset.padEnd(7)} perf ${score('performance')}  a11y ${score('accessibility')}  bp ${score('best-practices')}  seo ${score('seo')}` +
          ` | FCP ${(metric('first-contentful-paint') / 1000).toFixed(2)}s  LCP ${(metric('largest-contentful-paint') / 1000).toFixed(2)}s` +
          `  TBT ${Math.round(metric('total-blocking-time'))}ms  CLS ${metric('cumulative-layout-shift').toFixed(3)}  ${Math.round(bytes / 1024)} KB`,
      );
    }
  }
} finally {
  server.kill();
  rmSync(out, { recursive: true, force: true });
}
