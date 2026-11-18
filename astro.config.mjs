// @ts-check
import { readdirSync, readFileSync } from 'node:fs';
import { defineConfig } from 'astro/config';
import './src/lib/prism-console.mjs';
import mdx from '@astrojs/mdx';
import sitemap from '@astrojs/sitemap';
import tailwindcss from '@tailwindcss/vite';

const SITE = 'https://andreibadescu.com';
// Sitemap lastmod for devlog pages, from each post's `updated` or `date` frontmatter; listing pages get the newest.
const postDates = Object.fromEntries(
  readdirSync('./src/content/devlog')
    .filter((f) => /\.mdx?$/.test(f))
    .map((f) => {
      const text = readFileSync(`./src/content/devlog/${f}`, 'utf8');
      const date = (text.match(/^updated: (.+)$/m) ?? text.match(/^date: (.+)$/m))?.[1]?.trim();
      return [`${SITE}/devlog/${f.replace(/\.mdx?$/, '')}`, date];
    }),
);
const newest = Object.values(postDates).sort().at(-1);

export default defineConfig({
  site: SITE,
  output: 'static',
  trailingSlash: 'never',
  integrations: [
    mdx(),
    sitemap({
      // The style comparison page is a working page: noindex and not in the sitemap.
      filter: (page) => !['/devlog/styles', '/devlog/lab', '/devlog/assets'].some((p) => page.includes(p)),
      serialize(item) {
        const url = item.url.replace(/\/$/, '');
        const date = postDates[url] ?? (url === SITE || url.startsWith(`${SITE}/devlog`) ? newest : undefined);
        if (date) item.lastmod = new Date(date).toISOString();
        return item;
      },
    }),
  ],
  build: {
    // One page, small CSS: inline it so the first paint needs no extra request.
    inlineStylesheets: 'always',
    // /404.html rather than /404/index.html, so Cloudflare Pages serves it directly.
    format: 'file',
  },
  // Prism marks code up with classes, which the hash-only style-src allows; Shiki would write style attributes.
  markdown: { syntaxHighlight: 'prism' },
  compressHTML: true,
  devToolbar: { enabled: false },
  vite: {
    plugins: [tailwindcss()],
    build: {
      // Never inline scripts: the CSP allows only same-origin script files.
      assetsInlineLimit: 0,
    },
  },
});
