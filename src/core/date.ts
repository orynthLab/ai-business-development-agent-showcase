import type { IsoDateString } from '../types/company';

/** Formats a `Date` as the day-granularity `YYYY-MM-DD` string every CRM date column uses. */
export function toIsoDate(date: Date): IsoDateString {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Returns a new `Date` offset by `days` (may be negative). Does not mutate `date`. */
export function addDays(date: Date, days: number): Date {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
}
