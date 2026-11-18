import type { APIRoute, GetStaticPaths } from 'astro';
import { articleOgSvg, renderPng } from '@/lib/brand';
import { formatDate, getPosts, type Post } from '@/lib/devlog';
import { coverPath } from '@/lib/covers';

export const getStaticPaths = (async () => (await getPosts()).map((post) => ({ params: { slug: post.id }, props: { post } }))) satisfies GetStaticPaths;

export const GET: APIRoute = async ({ props }) => {
  const { post } = props as { post: Post };
  const svg = await articleOgSvg({ title: post.data.title, meta: `${formatDate(post.data.date)} · ${post.data.tags.slice(0, 3).join(' · ')}`, background: coverPath(post.id) });
  return new Response(new Uint8Array(await renderPng(svg, 1200)), { headers: { 'Content-Type': 'image/png' } });
};
