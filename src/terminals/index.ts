import type { Terminal } from './engine';

/** Every terminal stepper in src/terminals/*.term.ts, by id. */
const modules = import.meta.glob<{ default: Terminal }>('./*.term.ts', { eager: true });
export const terminals: Record<string, Terminal> = Object.fromEntries(Object.values(modules).map((m) => [m.default.id, m.default]));
