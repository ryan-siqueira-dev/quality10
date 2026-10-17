import { fromZonedTime } from 'date-fns-tz';
import { DEFAULT_TZ, formatInTz } from './dates.js';

export interface DeliveryTimeCandidate {
  hour: number;
  minute: number;
  matchedText: string;
}

const PATTERNS: RegExp[] = [
  /(?<![A-Za-z])(?:às|as|a)\s*(\d{1,2})\s*[h:]\s*(\d{2})?/gi,
  /(\d{1,2})\s*[h:]\s*(\d{2})\b/gi,
  /(\d{1,2})\s*h(?:s|rs|oras)?\b/gi,
  /(\d{1,2})[.:](\d{2})\b/g,
];

export function extractDeliveryTimeCandidates(text: string): DeliveryTimeCandidate[] {
  const found: DeliveryTimeCandidate[] = [];
  const seen = new Set<string>();
  for (const pattern of PATTERNS) {
    const re = new RegExp(pattern.source, pattern.flags);
    let match: RegExpExecArray | null;
    while ((match = re.exec(text)) !== null) {
      const rawHour = Number(match[1]);
      const rawMinute = match[2] !== undefined ? Number(match[2]) : 0;
      if (!Number.isInteger(rawHour) || rawHour < 0 || rawHour > 23) continue;
      if (!Number.isInteger(rawMinute) || rawMinute < 0 || rawMinute > 59) continue;
      const key = `${rawHour}:${rawMinute}`;
      if (seen.has(key)) continue;
      seen.add(key);
      found.push({ hour: rawHour, minute: rawMinute, matchedText: match[0].trim() });
    }
  }
  return found;
}

export interface DeliveryTimeOptions {
  tz?: string;
  rollPastTimes?: boolean;
  sameDayToleranceMinutes?: number;
}

export function extractDeliveryTime(
  text: string,
  messageTs: Date,
  options: DeliveryTimeOptions = {},
): Date | null {
  const candidates = extractDeliveryTimeCandidates(text);
  const first = candidates[0];
  if (!first) return null;
  return deliveryCandidateToDate(first, messageTs, options);
}

export function deliveryCandidateToDate(
  candidate: DeliveryTimeCandidate,
  messageTs: Date,
  options: DeliveryTimeOptions = {},
): Date {
  const tz = options.tz ?? DEFAULT_TZ;
  const rollPastTimes = options.rollPastTimes ?? true;
  const tolerance = options.sameDayToleranceMinutes ?? 60;

  const dateKey = formatInTz(messageTs, 'yyyy-MM-dd', tz);
  const hh = String(candidate.hour).padStart(2, '0');
  const mm = String(candidate.minute).padStart(2, '0');
  let result = fromZonedTime(`${dateKey}T${hh}:${mm}:00`, tz);

  if (rollPastTimes && result.getTime() < messageTs.getTime() - tolerance * 60_000) {
    const nextKey = formatInTz(new Date(result.getTime() + 86_400_000), 'yyyy-MM-dd', tz);
    result = fromZonedTime(`${nextKey}T${hh}:${mm}:00`, tz);
  }
  return result;
}

export function extractAllDeliveryTimes(
  text: string,
  messageTs: Date,
  options: DeliveryTimeOptions = {},
): Date[] {
  return extractDeliveryTimeCandidates(text).map((c) => deliveryCandidateToDate(c, messageTs, options));
}
