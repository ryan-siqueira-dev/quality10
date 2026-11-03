import { deliveryCandidateToDate } from '@quality10/shared';

export function photoDeliveryTime(value: string, now: Date, timezone: string): string | null {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return null;
  return deliveryCandidateToDate({ hour, minute, matchedText: value }, now, { tz: timezone }).toISOString();
}
