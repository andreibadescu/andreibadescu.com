/** Dates on the page are months, written 'YYYY-MM', as on LinkedIn. */
export type YearMonth = `${number}-${number}${number}`;

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const parse = (ym: YearMonth) => {
  const [y, m] = ym.split('-').map(Number);
  if (!y || !m || m < 1 || m > 12) throw new Error(`Invalid month: ${ym}`);
  return { y, m };
};

export const toYearMonth = (d: Date): YearMonth => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}` as YearMonth;

/** 'Dec 2024' */
export const formatMonth = (ym: YearMonth) => {
  const { y, m } = parse(ym);
  return `${MONTHS[m - 1]} ${y}`;
};

/** Whole months from start to end, both included (LinkedIn counts Jun 2022 to Dec 2024 as 2 yrs 7 mos). */
export const monthsBetween = (start: YearMonth, end: YearMonth) => {
  const a = parse(start);
  const b = parse(end);
  const months = (b.y - a.y) * 12 + (b.m - a.m) + 1;
  if (months < 1) throw new Error(`${end} is before ${start}`);
  return months;
};

/** '2 yrs 7 mos', '9 mos', '1 yr' */
export const formatDuration = (months: number) => {
  const y = Math.floor(months / 12);
  const m = months % 12;
  const parts = [y && `${y} ${y === 1 ? 'yr' : 'yrs'}`, m && `${m} ${m === 1 ? 'mo' : 'mos'}`].filter(Boolean);
  return parts.join(' ');
};

/** Completed years since a month, for '5+ years' style figures. */
export const yearsSince = (start: YearMonth, now: Date = new Date()) => Math.floor((monthsBetween(start, toYearMonth(now)) - 1) / 12);
