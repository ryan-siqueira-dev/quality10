import { fromZonedTime, formatInTimeZone, toZonedTime } from 'date-fns-tz';
import { addDays, addHours, addMinutes, endOfMonth, startOfMonth, subDays } from 'date-fns';

export const DEFAULT_TZ = 'America/Sao_Paulo';

export function formatInTz(date: Date, pattern: string, tz: string = DEFAULT_TZ): string {
  return formatInTimeZone(date, tz, pattern);
}

export function dayKey(date: Date, tz: string = DEFAULT_TZ): string {
  return formatInTimeZone(date, tz, 'yyyy-MM-dd');
}

export function monthKey(date: Date, tz: string = DEFAULT_TZ): string {
  return formatInTimeZone(date, tz, 'yyyy-MM');
}

export function zonedDateParts(date: Date, tz: string = DEFAULT_TZ): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
} {
  const local = toZonedTime(date, tz);
  return {
    year: local.getFullYear(),
    month: local.getMonth() + 1,
    day: local.getDate(),
    hour: local.getHours(),
    minute: local.getMinutes(),
  };
}

export function startOfDayTz(date: Date, tz: string = DEFAULT_TZ): Date {
  const key = formatInTimeZone(date, tz, 'yyyy-MM-dd');
  return fromZonedTime(`${key}T00:00:00`, tz);
}

export function endOfDayTz(date: Date, tz: string = DEFAULT_TZ): Date {
  return addMinutes(addDays(startOfDayTz(date, tz), 1), -1);
}

export function addDaysTz(date: Date, days: number, tz: string = DEFAULT_TZ): Date {
  return addDays(startOfDayTz(date, tz), days);
}

export function wallClockToDate(
  date: Date,
  hour: number,
  minute: number,
  tz: string = DEFAULT_TZ,
): Date {
  const key = formatInTimeZone(date, tz, 'yyyy-MM-dd');
  const hh = String(hour).padStart(2, '0');
  const mm = String(minute).padStart(2, '0');
  return fromZonedTime(`${key}T${hh}:${mm}:00`, tz);
}

export function hoursBetween(a: Date, b: Date): number {
  return (b.getTime() - a.getTime()) / 3_600_000;
}

export function minutesBetween(a: Date, b: Date): number {
  return (b.getTime() - a.getTime()) / 60_000;
}

export function isSameDayTz(a: Date, b: Date, tz: string = DEFAULT_TZ): boolean {
  return dayKey(a, tz) === dayKey(b, tz);
}

export function startOfMonthTz(date: Date, tz: string = DEFAULT_TZ): Date {
  const key = formatInTimeZone(date, tz, 'yyyy-MM-01');
  return fromZonedTime(`${key}T00:00:00`, tz);
}

export function monthStartFromParts(
  year: number,
  monthIndex: number,
  tz: string = DEFAULT_TZ,
): Date {
  const shifted = Math.floor(monthIndex / 12) * 12;
  const yearAdj = year + Math.floor(monthIndex / 12);
  const m = monthIndex - shifted;
  const mm = String(m + 1).padStart(2, '0');
  return fromZonedTime(`${yearAdj}-${mm}-01T00:00:00`, tz);
}

export function endOfMonthTz(date: Date, tz: string = DEFAULT_TZ): Date {
  const year = Number(formatInTimeZone(date, tz, 'yyyy'));
  const monthIndex = Number(formatInTimeZone(date, tz, 'MM')) - 1;
  const nextMonth = monthStartFromParts(year, monthIndex + 1, tz);
  return new Date(nextMonth.getTime() - 60_000);
}

export function startOfWeekTz(date: Date, tz: string = DEFAULT_TZ): Date {
  const start = startOfDayTz(date, tz);
  const isoDow = Number(formatInTimeZone(date, tz, 'i'));
  const diff = 1 - isoDow;
  return addDays(start, diff);
}

export function dayOfWeekTz(date: Date, tz: string = DEFAULT_TZ): number {
  const isoDow = Number(formatInTimeZone(date, tz, 'i'));
  return isoDow % 7;
}

export function toIsoString(date: Date): string {
  return date.toISOString();
}

export function nowPlusHours(hours: number): Date {
  return addHours(new Date(), hours);
}

export function safeDate(value: string | number | Date | null | undefined): Date | null {
  if (value === null || value === undefined) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function daysBetweenInclusive(start: Date, end: Date): number {
  return Math.max(1, Math.round((end.getTime() - start.getTime()) / 86_400_000) + 1);
}

export { addDays, addMinutes, subDays, startOfMonth, endOfMonth };
