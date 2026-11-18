/**
 * Sequence diagrams: lanes (the actors) and timed messages between them, played on the shared timeline.
 * Each message draws from its sender to its receiver while it is "in flight", then stays on the page.
 */
import type { Tone } from '@/scenes/engine';

export type Lane = { id: string; label: string; sub?: string; icon?: string };
export type Msg = { at: number; from: string; to: string; label: string; tone?: Tone | 'reply'; dur?: number };
export type SeqChapter = { at: number; title: string; caption: string };
export type Sequence = { id: string; title: string; duration: number; lanes: Lane[]; messages: Msg[]; chapters: SeqChapter[] };

export const defineSequence = (s: Sequence) => s;

export const SEQ = { width: 900, top: 96, row: 36, margin: 62 };

/** Where everything is drawn: lane x positions, and each message's polyline (a loop for messages to self). */
export function layout(s: Sequence) {
  const n = s.lanes.length;
  const laneX = s.lanes.map((_, i) => SEQ.margin + (i * (SEQ.width - 2 * SEQ.margin)) / Math.max(1, n - 1));
  const index = Object.fromEntries(s.lanes.map((l, i) => [l.id, i]));
  const height = SEQ.top + s.messages.length * SEQ.row + 28;
  const msgs = s.messages.map((m, k) => {
    const y = SEQ.top + 18 + k * SEQ.row;
    const a = laneX[index[m.from]!]!;
    const b = laneX[index[m.to]!]!;
    const points: [number, number][] = a === b ? [[a, y - 6], [a + 44, y - 6], [a + 44, y + 8], [a + 6, y + 8]] : [[a + Math.sign(b - a) * 6, y], [b - Math.sign(b - a) * 8, y]];
    const labelX = a === b ? a + 52 : (a + b) / 2;
    return { ...m, y, points, labelX, anchor: a === b ? ('start' as const) : ('middle' as const), from: index[m.from]!, to: index[m.to]!, dur: m.dur ?? 0.7 };
  });
  return { laneX, height, msgs };
}
