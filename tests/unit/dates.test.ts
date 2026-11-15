import { describe, expect, it } from 'vitest';
import { formatDuration, formatMonth, monthsBetween, yearsSince } from '@/lib/dates';

describe('dates', () => {
  it('formats months the way LinkedIn does', () => {
    expect(formatMonth('2024-12')).toBe('Dec 2024');
    expect(formatMonth('2021-07')).toBe('Jul 2021');
  });

  it('counts both the first and the last month, matching the durations on LinkedIn', () => {
    expect(formatDuration(monthsBetween('2022-06', '2024-12'))).toBe('2 yrs 7 mos'); // Luxoft
    expect(formatDuration(monthsBetween('2021-10', '2022-06'))).toBe('9 mos'); // Bitdefender, junior
    expect(formatDuration(monthsBetween('2021-07', '2021-10'))).toBe('4 mos'); // Bitdefender, intern
    expect(formatDuration(monthsBetween('2021-07', '2022-06'))).toBe('1 yr'); // Bitdefender, total
  });

  it('counts completed years only', () => {
    const at = (y: number, m: number) => new Date(Date.UTC(y, m - 1, 15));
    expect(yearsSince('2021-07', at(2026, 6))).toBe(4);
    expect(yearsSince('2021-07', at(2026, 7))).toBe(5);
    expect(yearsSince('2021-07', at(2026, 11))).toBe(5);
  });

  it('rejects bad input', () => {
    expect(() => formatMonth('2024-13')).toThrow();
    expect(() => monthsBetween('2024-12', '2024-01')).toThrow();
  });
});
