import type { APIRoute } from 'astro';
import { profile } from '@/data/profile';
import { getPosts, modified, postUrl } from '@/lib/devlog';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const GET: APIRoute = async () => {
  const posts = await getPosts();
  const items = posts
    .map((p) => {
      const link = new URL(postUrl(p), profile.url).href;
      return `<item><title>${esc(p.data.title)}</title><link>${link}</link><guid>${link}</guid><pubDate>${p.data.date.toUTCString()}</pubDate><description>${esc(p.data.description)}</description>${p.data.tags.map((t) => `<category>${esc(t)}</category>`).join('')}</item>`;
    })
    .join('');
  const built = new Date(Math.max(...posts.map((p) => modified(p).valueOf()))).toUTCString();
  const xml = `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel><title>${esc(profile.name)} – Devlog</title><link>${profile.url}/devlog</link><atom:link href="${profile.url}/devlog/rss.xml" rel="self" type="application/rss+xml"/><description>Notes from production: Kubernetes, Linux, networking, observability, SRE and cloud.</description><language>en</language><lastBuildDate>${built}</lastBuildDate>${items}</channel></rss>`;
  return new Response(xml, { headers: { 'Content-Type': 'application/rss+xml; charset=utf-8' } });
};
