import type { Session } from './engine';

/** Every session in src/sessions/*.session.ts, by id. */
const modules = import.meta.glob<{ default: Session }>('./*.session.ts', { eager: true });
export const sessions: Record<string, Session> = Object.fromEntries(Object.values(modules).map((m) => [m.default.id, m.default]));
