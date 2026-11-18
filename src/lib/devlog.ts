import { type CollectionEntry, getCollection } from 'astro:content';
import { MONTHS } from '@/lib/dates';

export type Post = CollectionEntry<'devlog'>;

/** Newest first. */
export const getPosts = async () => (await getCollection('devlog')).sort((a, b) => b.data.date.valueOf() - a.data.date.valueOf());

export const postUrl = (p: Post) => `/devlog/${p.id}`;
export const tagSlug = (tag: string) => tag.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
export const tagUrl = (tag: string) => `/devlog/tags/${tagSlug(tag)}`;

/** About 220 words a minute, ignoring code fences' markup. */
export const readingMinutes = (body = '') => Math.max(1, Math.round(body.replace(/```/g, '').split(/\s+/).filter(Boolean).length / 220));

/** '12 Apr 2026' */
export const formatDate = (d: Date) => `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;

/** Every tag with its posts, most used first. */
export const tagsOf = (posts: Post[]) => {
  const map = new Map<string, Post[]>();
  for (const p of posts) for (const t of p.data.tags) map.set(t, [...(map.get(t) ?? []), p]);
  return [...map].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
};

export const modified = (p: Post) => p.data.updated ?? p.data.date;

/** Up to `count` posts sharing the most tags with `post` (series siblings excluded), newest first on ties. */
export const relatedPosts = (post: Post, all: Post[], count = 3) =>
  all
    .filter((p) => p.id !== post.id && (!post.data.series || p.data.series?.name !== post.data.series.name))
    .map((p) => ({ p, score: p.data.tags.filter((t) => post.data.tags.includes(t)).length }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || b.p.data.date.valueOf() - a.p.data.date.valueOf())
    .slice(0, count)
    .map((x) => x.p);
