import type { Sequence } from './engine';

/** Every sequence diagram in src/sequences/*.seq.ts, by id. */
const modules = import.meta.glob<{ default: Sequence }>('./*.seq.ts', { eager: true });
export const sequences: Record<string, Sequence> = Object.fromEntries(Object.values(modules).map((m) => [m.default.id, m.default]));
