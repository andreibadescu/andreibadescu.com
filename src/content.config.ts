import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

/** Devlog articles: one Markdown file per post in src/content/devlog; the file name is the URL slug. */
const devlog = defineCollection({
  loader: glob({ pattern: '*.md', base: './src/content/devlog' }),
  schema: z.object({
    title: z.string(),
    description: z.string().max(220),
    date: z.coerce.date(),
    tags: z.array(z.string()).min(1),
    series: z.object({ name: z.string(), part: z.number().int().positive() }).optional(),
  }),
});

export const collections = { devlog };
