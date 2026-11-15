/**
 * Post-build: hash every inline <script> and <style> Astro emitted and write the hashes into the CSP in
 * dist/_headers, so the policy needs neither 'unsafe-inline' for scripts nor for styles. Run after `astro build`.
 * Fails the build on inline style="" attributes, which a hash-based style-src would block.
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dist = new URL('../dist/', import.meta.url).pathname;
const htmlFiles = [];
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (name.endsWith('.html')) htmlFiles.push(p);
  }
};
walk(dist);

const sha = (body) => `'sha256-${createHash('sha256').update(body, 'utf8').digest('base64')}'`;
const scripts = new Set();
const styles = new Set();
const problems = [];
for (const file of htmlFiles) {
  const html = readFileSync(file, 'utf8');
  for (const [, attrs, body] of html.matchAll(/<script(?![^>]*\bsrc=)([^>]*)>([\s\S]*?)<\/script>/gi)) {
    if (/type\s*=\s*["']?application\/ld\+json/i.test(attrs)) continue; // data, not executed
    scripts.add(sha(body));
  }
  for (const [, body] of html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)) styles.add(sha(body));
  // Strip <style> and <script> contents first so CSS like [style="x"] in them does not count as an attribute.
  const markup = html.replace(/<(style|script)[^>]*>[\s\S]*?<\/\1>/gi, '');
  if (/<[^>]+\sstyle\s*=/i.test(markup)) problems.push(`${file.replace(dist, 'dist/')}: inline style="" attribute`);
}

if (problems.length) {
  console.error(`csp: ${problems.join('\n')}\nUse a class instead: the style-src policy has no 'unsafe-inline'.`);
  process.exit(1);
}

const headersPath = join(dist, '_headers');
let headers = readFileSync(headersPath, 'utf8');
for (const [token, set] of [
  ['__INLINE_SCRIPT_HASHES__', scripts],
  ['__INLINE_STYLE_HASHES__', styles],
]) {
  if (!headers.includes(token)) {
    console.error(`csp: ${token} not found in dist/_headers`);
    process.exit(1);
  }
  headers = headers.replace(token, [...set].join(' '));
}
writeFileSync(headersPath, headers.replace(/(\S) {2,}/g, '$1 '));
console.log(`csp: ${scripts.size} script and ${styles.size} style hash(es) from ${htmlFiles.length} page(s) written to dist/_headers`);
