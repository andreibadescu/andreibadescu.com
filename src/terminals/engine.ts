/**
 * Terminal steppers: a recorded session as data (real commands and their real output, captured in the lab),
 * replayed as HTML on a seekable timeline: each command types out, then its output appears line by line.
 */
export type TermStep = { cmd: string; out: string[]; title: string; caption: string };
export type Terminal = { id: string; title: string; caption?: string; steps: TermStep[] };
export type StepTiming = { start: number; typeEnd: number; lines: number[]; end: number };

export const defineTerminal = (t: Terminal) => t;

/** When each command starts and finishes typing, when each output line appears, and when the step ends. */
export function timeline(term: Terminal) {
  let t = 0.4;
  const steps: StepTiming[] = term.steps.map((s) => {
    const start = t;
    const typeEnd = start + Math.min(2.2, Math.max(0.6, s.cmd.length * 0.03));
    const outStart = typeEnd + 0.35;
    const gap = s.out.length ? Math.min(0.09, 1.6 / s.out.length) : 0;
    const lines = s.out.map((_, j) => outStart + j * gap);
    const end = (lines.at(-1) ?? typeEnd) + 1.8 + Math.min(1.2, s.out.length * 0.05);
    t = end;
    return { start, typeEnd, lines, end };
  });
  const settle = (i: number) => (steps[i]!.lines.at(-1) ?? steps[i]!.typeEnd) + 0.25;
  return { steps, duration: t + 0.4, chapters: term.steps.map((s, i) => ({ at: i === 0 ? 0 : steps[i]!.start, title: s.title, caption: s.caption })), settle };
}
