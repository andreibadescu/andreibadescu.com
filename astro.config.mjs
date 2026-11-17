// @ts-check
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  site: 'https://andreibadescu.com',
  output: 'static',
  trailingSlash: 'never',
  integrations: [sitemap()],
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
