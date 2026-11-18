import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

/** Devlog articles: one Markdown file per post in src/content/devlog; the file name is the URL slug. */
const devlog = defineCollection({
  loader: glob({ pattern: '*.{md,mdx}', base: './src/content/devlog' }),
  schema: z.object({
    title: z.string(),
    description: z.string().max(220),
    date: z.coerce.date(),
    /** Set when a post is meaningfully revised; shown on the page and used for dateModified and the sitemap. */
    updated: z.coerce.date().optional(),
    /** The post's main scene (src/scenes/<id>.scene.ts): drawn as its banner, card image and link preview. */
    scene: z.string().optional(),
    /** End-of-article quiz: options, the index of the right one, and why it's right. */
    quiz: z.array(z.object({ q: z.string(), options: z.array(z.string()).min(2).max(5), answer: z.number().int().min(0), why: z.string() })).optional(),
    tags: z.array(z.string()).min(1),
    series: z.object({ name: z.string(), part: z.number().int().positive() }).optional(),
  }),
});

export const collections = { devlog };
