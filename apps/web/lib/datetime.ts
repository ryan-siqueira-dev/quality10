import { formatInTimeZone, fromZonedTime } from 'date-fns-tz';

export function toDatetimeLocal(value: string | null, timezone: string): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return formatInTimeZone(date, timezone, "yyyy-MM-dd'T'HH:mm");
}

export function fromDatetimeLocal(value: string, timezone: string): string | null {
  if (!value) return null;
  const parsed = fromZonedTime(value, timezone);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString();
}

export function sanitizeFileName(name: string): string {
  const base = name.split(/[/\\]/).pop() ?? 'arquivo';
  const cleaned = base.replace(/[^A-Za-z0-9._-]/g, '_');
  return cleaned.length > 0 ? cleaned.slice(0, 120) : 'arquivo';
}
