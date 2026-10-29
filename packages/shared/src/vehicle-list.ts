import { fromZonedTime } from 'date-fns-tz';
import { deliveryCandidateToDate } from './delivery-time.js';
import { formatInTz } from './dates.js';
import { parseVin, parseVinSuffix, vinSuffixOf } from './vin.js';

export interface VehicleListEntry {
  vin: string | null;
  vinSuffix: string;
  checkDigitValid: boolean;
  date: { day: number; month: number; year: number | null } | null;
  time: { hour: number; minute: number } | null;
  weekday: number | null;
  model: string | null;
  color: string | null;
  notes: string | null;
  line: string;
}

const WEEKDAYS: Record<string, number> = {
  DOMINGO: 0,
  SEGUNDA: 1,
  TERCA: 2,
  QUARTA: 3,
  QUINTA: 4,
  SEXTA: 5,
  SABADO: 6,
};

const COLORS: Record<string, string> = {
  BRANCO: 'BRANCO',
  BRANCA: 'BRANCO',
  PRATA: 'PRATA',
  PRETO: 'PRETO',
  PRETA: 'PRETO',
  CINZA: 'CINZA',
  AZUL: 'AZUL',
  VERMELHO: 'VERMELHO',
  VERMELHA: 'VERMELHO',
  VERDE: 'VERDE',
  BEGE: 'BEGE',
  MARROM: 'MARROM',
  AMARELO: 'AMARELO',
  LARANJA: 'LARANJA',
  DOURADO: 'DOURADO',
  DOURADA: 'DOURADO',
  VINHO: 'VINHO',
  GRAFITE: 'GRAFITE',
  CHAMPAGNE: 'CHAMPAGNE',
};

const BRANDS = ['OMODA', 'JAECOO'];

function normalizeText(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
}

function weekdayOf(text: string): number | null {
  for (const word of text.split(/[^A-Z]+/)) {
    const weekday = WEEKDAYS[word];
    if (weekday !== undefined) return weekday;
  }
  return null;
}

function parseTime(text: string): { hour: number; minute: number; rest: string } | null {
  const match = /(?<!\d)(\d{1,2})\s*[:H]\s*(\d{2})(?!\d)/.exec(text);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return null;
  return { hour, minute, rest: text.replace(match[0], ' ') };
}

function parseDate(text: string): { date: VehicleListEntry['date']; rest: string } | null {
  const match = /(?<!\d)(\d{1,2})\/(\d{1,2})(?:\/(\d{4}|\d{2}))?(?!\d)/.exec(text);
  if (!match) return null;
  const day = Number(match[1]);
  const month = Number(match[2]);
  if (day < 1 || day > 31 || month < 1 || month > 12) return null;
  const rawYear = match[3];
  const year = rawYear === undefined ? null : Number(rawYear.length === 2 ? `20${rawYear}` : rawYear);
  return { date: { day, month, year }, rest: text.replace(match[0], ' ') };
}

function describe(descriptor: string): { model: string | null; color: string | null; extra: string | null } {
  const words = descriptor.split(/\s+/).filter(Boolean);
  const colorIndex = words.findIndex((word) => COLORS[word] !== undefined);
  if (colorIndex === -1) {
    return { model: descriptor.trim() || null, color: null, extra: null };
  }
  const color = COLORS[words[colorIndex] ?? ''] ?? null;
  const model = words.slice(0, colorIndex).join(' ') || null;
  const extra = words.slice(colorIndex + 1).join(' ') || null;
  return { model, color, extra };
}

/**
 * Lê uma mensagem de texto com uma lista de veículos (um chassi por linha). Linhas de
 * cabeçalho como "ENTREGA DE SEXTA" definem o dia para as linhas sem data explícita.
 * Linhas sem chassi são ignoradas.
 */
export function parseVehicleList(text: string | null | undefined): VehicleListEntry[] {
  if (!text) return [];
  const entries: VehicleListEntry[] = [];
  let sectionWeekday: number | null = null;

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const upper = normalizeText(line);
    const vinMatch = /(?<![A-Z0-9])[A-HJ-NPR-Z0-9]{17}(?![A-Z0-9])/.exec(upper);
    const parsed = vinMatch ? parseVin(vinMatch[0]) : null;
    const suffixMatch = !parsed ? /(?<![A-Z0-9])[A-HJ-NPR-Z0-9]{8}(?![A-Z0-9])/.exec(upper) : null;
    const suffix = parsed ? vinSuffixOf(parsed.vin) : suffixMatch ? parseVinSuffix(suffixMatch[0]) : null;

    if (!suffix) {
      const weekday = weekdayOf(upper);
      if (weekday !== null && upper.length <= 80) sectionWeekday = weekday;
      continue;
    }

    let rest = upper.replace(parsed?.vin ?? suffix, ' ');
    const dateResult = parseDate(rest);
    if (dateResult) rest = dateResult.rest;
    const timeResult = parseTime(rest);
    if (timeResult) rest = timeResult.rest;

    const segments = rest
      .split(/[-–—]+/)
      .map((segment) => segment.trim())
      .filter(Boolean);
    const descriptorIndex = Math.max(
      0,
      segments.findIndex((segment) =>
        segment.split(/\s+/).some((word) => COLORS[word] !== undefined || BRANDS.includes(word)),
      ),
    );
    const descriptor = segments[descriptorIndex] ?? '';
    const { model, color, extra } = describe(descriptor);
    const notes = [extra, ...segments.filter((_, index) => index !== descriptorIndex)]
      .filter((part): part is string => Boolean(part))
      .join('; ');

    entries.push({
      vin: parsed?.vin ?? null,
      vinSuffix: suffix,
      checkDigitValid: parsed?.checkDigitValid ?? true,
      date: dateResult?.date ?? null,
      time: timeResult ? { hour: timeResult.hour, minute: timeResult.minute } : null,
      weekday: dateResult ? null : sectionWeekday,
      model,
      color,
      notes: notes || null,
      line,
    });
  }

  return entries;
}

export function isVehicleList(text: string | null | undefined): boolean {
  const entries = parseVehicleList(text);
  return entries.length > 1 || (entries.length === 1 && (
    (entries[0]?.model !== null && entries[0]?.color !== null) ||
    /\bLISTA\b|\bENTREGA\s+DE\s+(?:SEGUNDA|TERCA|QUARTA|QUINTA|SEXTA|SABADO|DOMINGO)\b/i.test(normalizeText(text ?? ''))
  ));
}

function dateKeyPlusDays(dateKey: string, days: number): string {
  const [year, month, day] = dateKey.split('-').map(Number);
  const shifted = new Date(Date.UTC(year ?? 1970, (month ?? 1) - 1, (day ?? 1) + days));
  return shifted.toISOString().slice(0, 10);
}

/**
 * Data/hora de entrega de uma linha da lista. Prioridade: data explícita da linha; depois o
 * dia do cabeçalho (próxima ocorrência a partir da data da mensagem); por último só o horário,
 * com a mesma regra das mensagens comuns.
 */
export function resolveListEntryDeliveryAt(
  entry: VehicleListEntry,
  messageTs: Date,
  tz: string,
): Date | null {
  if (!entry.time) return null;
  const { hour, minute } = entry.time;
  const hh = String(hour).padStart(2, '0');
  const mm = String(minute).padStart(2, '0');
  const messageDay = formatInTz(messageTs, 'yyyy-MM-dd', tz);

  if (entry.date) {
    const month = String(entry.date.month).padStart(2, '0');
    const day = String(entry.date.day).padStart(2, '0');
    let year = entry.date.year ?? Number(messageDay.slice(0, 4));
    let dateKey = `${year}-${month}-${day}`;
    if (entry.date.year === null && dateKey < messageDay) {
      year += 1;
      dateKey = `${year}-${month}-${day}`;
    }
    return fromZonedTime(`${dateKey}T${hh}:${mm}:00`, tz);
  }

  if (entry.weekday !== null) {
    const messageWeekday = new Date(`${messageDay}T12:00:00Z`).getUTCDay();
    const offset = (entry.weekday - messageWeekday + 7) % 7;
    const dateKey = dateKeyPlusDays(messageDay, offset);
    return fromZonedTime(`${dateKey}T${hh}:${mm}:00`, tz);
  }

  return deliveryCandidateToDate({ hour, minute, matchedText: '' }, messageTs, { tz });
}
