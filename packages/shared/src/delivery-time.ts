import { fromZonedTime } from 'date-fns-tz';
import { DEFAULT_TZ, formatInTz } from './dates.js';

export interface DeliveryTimeDateHint {
  day: number;
  month: number;
}

export interface DeliveryTimeCandidate {
  hour: number;
  minute: number;
  matchedText: string;
  date?: DeliveryTimeDateHint;
  dayOffset?: number;
}

const PATTERNS: RegExp[] = [
  // "às 17:00", "as 16h30", "a 9h"
  /(?<![A-Za-z])(?:às|as|a)\s*(\d{1,2})\s*[h:]\s*(\d{2})?/gi,
  // "16:00", "17h30"
  /(\d{1,2})\s*[h:]\s*(\d{2})\b/gi,
  // "17h", "16hrs", "17 horas"
  /(\d{1,2})\s*h(?:s|rs|oras)?\b/gi,
  // "16.00", "16;00"
  /(\d{1,2})[.:;](\d{2})\b/g,
  // "16 00" (hora e minuto separados por espaço — padrão mais comum no grupo real)
  /(\d{1,2})\s+(\d{2})(?!\d)/g,
  // "as 17" (só hora, sem minuto — vale para a hora cheia)
  /(?<![A-Za-z])(?:às|as)\s*(\d{1,2})(?!\d)(?!\s*[/.:]|\s+\d)/gi,
];

const EXPLICIT_DATE_REGEX = /(\d{1,2})\/(\d{1,2})(?!\d)/;
const TOMORROW_REGEX = /(?<![A-Za-z])amanh[ãa](?![A-Za-z])/i;
const TODAY_REGEX = /(?<![A-Za-z])hoje(?![A-Za-z])/i;

interface DateContext {
  date?: DeliveryTimeDateHint;
  dayOffset?: number;
}

function extractDateContext(text: string): DateContext {
  const dateMatch = EXPLICIT_DATE_REGEX.exec(text);
  if (dateMatch) {
    const day = Number(dateMatch[1]);
    const month = Number(dateMatch[2]);
    if (Number.isInteger(day) && day >= 1 && day <= 31 && Number.isInteger(month) && month >= 1 && month <= 12) {
      return { date: { day, month } };
    }
  }
  if (TOMORROW_REGEX.test(text)) return { dayOffset: 1 };
  if (TODAY_REGEX.test(text)) return { dayOffset: 0 };
  return {};
}

export function extractDeliveryTimeCandidates(text: string): DeliveryTimeCandidate[] {
  const found: DeliveryTimeCandidate[] = [];
  const seen = new Set<string>();
  const context = extractDateContext(text);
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
      const candidate: DeliveryTimeCandidate = {
        hour: rawHour,
        minute: rawMinute,
        matchedText: match[0].trim(),
      };
      if (context.date) candidate.date = context.date;
      if (context.dayOffset !== undefined) candidate.dayOffset = context.dayOffset;
      found.push(candidate);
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

function shiftDateKey(dateKey: string, days: number): string {
  const [year, month, day] = dateKey.split('-').map(Number);
  const shifted = new Date(Date.UTC(year as number, (month as number) - 1, (day as number) + days));
  return shifted.toISOString().slice(0, 10);
}

export function deliveryCandidateToDate(
  candidate: DeliveryTimeCandidate,
  messageTs: Date,
  options: DeliveryTimeOptions = {},
): Date {
  const tz = options.tz ?? DEFAULT_TZ;
  const rollPastTimes = options.rollPastTimes ?? true;
  const tolerance = options.sameDayToleranceMinutes ?? 60;

  const messageDateKey = formatInTz(messageTs, 'yyyy-MM-dd', tz);
  const hh = String(candidate.hour).padStart(2, '0');
  const mm = String(candidate.minute).padStart(2, '0');

  if (candidate.date) {
    // Data explícita (dd/mm): usa o ano corrente; se a data já passou, assume o próximo ano.
    const month = String(candidate.date.month).padStart(2, '0');
    const day = String(candidate.date.day).padStart(2, '0');
    let year = Number(messageDateKey.slice(0, 4));
    let result = fromZonedTime(`${year}-${month}-${day}T${hh}:${mm}:00`, tz);
    if (formatInTz(result, 'yyyy-MM-dd', tz) < messageDateKey) {
      year += 1;
      result = fromZonedTime(`${year}-${month}-${day}T${hh}:${mm}:00`, tz);
    }
    return result;
  }

  if (candidate.dayOffset !== undefined) {
    // "hoje" fixa no dia da mensagem; "amanhã" no dia seguinte. Sem roll.
    const dateKey = shiftDateKey(messageDateKey, candidate.dayOffset);
    return fromZonedTime(`${dateKey}T${hh}:${mm}:00`, tz);
  }

  let result = fromZonedTime(`${messageDateKey}T${hh}:${mm}:00`, tz);

  if (rollPastTimes && result.getTime() < messageTs.getTime() - tolerance * 60_000) {
    const nextKey = shiftDateKey(messageDateKey, 1);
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
