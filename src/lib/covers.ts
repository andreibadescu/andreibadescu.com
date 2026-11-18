import type { ImageMetadata } from 'astro';

/** Covers built from each post's own material (media/covers/build.mjs): src/assets/devlog/covers/<slug>.jpg. */
const files = import.meta.glob<{ default: ImageMetadata }>('/src/assets/devlog/covers/*.jpg', { eager: true });

export const coverFor = (slug: string) => files[`/src/assets/devlog/covers/${slug}.jpg`]?.default;

/** Repository-relative path, for the link-preview renderer. */
export const coverPath = (slug: string) => (files[`/src/assets/devlog/covers/${slug}.jpg`] ? `src/assets/devlog/covers/${slug}.jpg` : undefined);
