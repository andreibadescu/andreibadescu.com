import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const dir = join(process.cwd(), 'src/content/devlog');
const posts = readdirSync(dir)
  .filter((f) => /\.mdx?$/.test(f))
  .map((file) => {
    const text = readFileSync(join(dir, file), 'utf8');
    const front = text.match(/^---\n([\s\S]*?)\n---\n/)?.[1] ?? '';
    const field = (name: string) => front.match(new RegExp(`^${name}: (.*)$`, 'm'))?.[1];
    return { slug: file.replace(/\.mdx?$/, ''), text, title: field('title'), date: field('date'), series: field('series') };
  });

describe('devlog', () => {
  it('keeps raw HTML figures free of blank lines, which would end the HTML block in Markdown', () => {
    for (const p of posts) for (const fig of p.text.match(/<figure[\s\S]*?<\/figure>/g) ?? []) expect(fig, p.slug).not.toMatch(/\n[ \t]*\n/);
  });

  it('references only media files that exist', () => {
    for (const p of posts)
      for (const [, path] of p.text.matchAll(/(?:src|poster|href|data-poster|data-href)="(\/(?:media|devlog\/icons)\/[^"]+)"/g)) expect(existsSync(join(process.cwd(), 'public', path!)), `${p.slug}: ${path}`).toBe(true);
  });

  it('gives every post a quiz', () => {
    for (const p of posts) expect((p.text.match(/^  - q: /gm) ?? []).length, p.slug).toBeGreaterThanOrEqual(3);
  });

  it('writes YAML in block style, never inline mappings like { app: payments }', () => {
    const flow = /^\s*-\s*\{\s*[^}\s]|:\s+\{\s*[^}\s{]|:\s+\[\s*\{/;
    const check = (where: string, yaml: string) => yaml.split('\n').forEach((line) => expect(line, where).not.toMatch(flow));
    for (const p of posts) {
      check(`${p.slug} frontmatter`, p.text.match(/^---\n([\s\S]*?)\n---\n/)?.[1] ?? '');
      for (const [, block] of p.text.matchAll(/```ya?ml\n([\s\S]*?)```/g)) check(p.slug, block!);
    }
    const lab = join(process.cwd(), 'media/lab');
    for (const f of readdirSync(lab).filter((f) => f.endsWith('.yaml'))) check(`media/lab/${f}`, readFileSync(join(lab, f), 'utf8'));
  });

  it('prefixes every command with "$ " and shows command examples as console blocks', () => {
    const command = /^(?:sudo\s+)?(?:kubectl|kubecolor|helm|docker|curl|terraform|cilium|hubble|clusterctl|crossplane|az|aws|ss|lsof|nc|tcpdump|bpftrace|journalctl|systemctl|crictl|kubeadm|etcdctl|getent|ping|strace|openssl|unshare|nsenter)(?=\s|$)/;
    for (const p of posts)
      // Match every fence in order (so closing fences are never mistaken for openings), then look at shell-like ones.
      for (const [, lang, block] of p.text.matchAll(/^```(\w*)\n([\s\S]*?)^```/gm))
        if (['bash', 'sh', 'shell', 'text', ''].includes(lang!)) for (const line of block!.split('\n')) expect(line, `${p.slug} (${lang || 'plain'} block)`).not.toMatch(command);
  });

  it('uses URL-safe file names', () => {
    for (const p of posts) expect(p.slug).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  });

  it('gives every post a unique title and a real date', () => {
    expect(new Set(posts.map((p) => p.title)).size).toBe(posts.length);
    for (const p of posts) expect(Number.isNaN(Date.parse(p.date ?? '')), p.slug).toBe(false);
  });

  it('links only to posts that exist', () => {
    const slugs = new Set(posts.map((p) => p.slug));
    for (const p of posts) for (const [, target] of p.text.matchAll(/\]\(\/devlog\/([a-z0-9-]+)\)/g)) expect(slugs, `${p.slug} → ${target}`).toContain(target);
  });

  it('numbers each series 1, 2, 3 without gaps', () => {
    const parts = new Map<string, number[]>();
    for (const p of posts) {
      const m = p.series?.match(/name: '([^']+)', part: (\d+)/);
      if (m) parts.set(m[1]!, [...(parts.get(m[1]!) ?? []), Number(m[2])]);
    }
    for (const list of parts.values()) expect([...list].sort()).toEqual(list.map((_, i) => i + 1));
  });

  it('never uses table alignment, which renders as a style attribute the CSP blocks', () => {
    for (const p of posts) expect(p.text, p.slug).not.toMatch(/^\|(\s*:?-+:\s*\|)+\s*$/m);
  });
});
