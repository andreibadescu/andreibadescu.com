import type { ImageMetadata } from 'astro';
import choices from '@/data/photo-choices.json';
import credits from '@/data/photo-credits.json';

/** Openly licensed photos for devlog cards and link previews (chosen with media/photos/*.mjs). */
export type Credit = { title: string; creator: string; creatorUrl?: string; license: string; licenseVersion?: string; licenseUrl?: string; source: string; provider: string };

const files = import.meta.glob<{ default: ImageMetadata }>('/src/assets/devlog/photos/*.jpg', { eager: true });
const keyFor = (slug: string) => (choices as Record<string, string>)[slug];

export const photoFor = (slug: string) => {
  const key = keyFor(slug);
  const file = key ? files[`/src/assets/devlog/photos/${key}.jpg`] : undefined;
  return file ? { image: file.default, credit: (credits as Record<string, Credit>)[key!]! } : undefined;
};

/** Repository-relative path of a post's photo, for the link-preview renderer. */
export const photoPath = (slug: string) => (keyFor(slug) ? `src/assets/devlog/photos/${keyFor(slug)}.jpg` : undefined);

export const allCredits = () => Object.entries(credits as Record<string, Credit>);
