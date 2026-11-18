import type { Scene } from './engine';

/** Every scene in src/scenes/*.scene.ts, by id. */
const modules = import.meta.glob<{ default: Scene }>('./*.scene.ts', { eager: true });
export const scenes: Record<string, Scene> = Object.fromEntries(Object.values(modules).map((m) => [m.default.id, m.default]));
