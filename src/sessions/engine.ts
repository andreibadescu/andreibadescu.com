import type { Scene } from '@/scenes/engine';
import type { Terminal, timeline } from '@/terminals/engine';

/** A real terminal session and the picture it drives: the scene is built from the session's own timing. */
export type Session = { id: string; terminal: string; build: (term: Terminal, tl: ReturnType<typeof timeline>) => Scene };
export const defineSession = (s: Session) => s;
