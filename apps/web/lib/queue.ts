import { addDays } from 'date-fns';
import { fromZonedTime } from 'date-fns-tz';
import type { QueueFilterInput, Vehicle } from '@quality10/shared';
import { DEFAULT_TZ, queueFilterSchema } from '@/lib/shared';

export type SearchParamsRecord = Record<string, string | string[] | undefined>;

function first(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

export function parseQueueFilters(searchParams: SearchParamsRecord): QueueFilterInput {
  const raw = {
    status: first(searchParams.status) || undefined,
    plate: first(searchParams.plate) || undefined,
    dateFrom: first(searchParams.dateFrom) || undefined,
    dateTo: first(searchParams.dateTo) || undefined,
  };
  const parsed = queueFilterSchema.safeParse(raw);
  return parsed.success ? parsed.data : {};
}

const FILTER_KEYS = ['status', 'plate', 'dateFrom', 'dateTo', 'sort'] as const;

export function restoreQueueFilterQuery(current: string, stored: string): string {
  const currentParams = new URLSearchParams(current);
  if (currentParams.get('clearFilters') === '1') return '';
  const hasExplicitFilters = FILTER_KEYS.some((key) => currentParams.has(key));
  const source = hasExplicitFilters ? currentParams : new URLSearchParams(stored);
  const selected = new URLSearchParams();
  for (const key of FILTER_KEYS) {
    const value = source.get(key);
    if (value) selected.set(key, value);
  }
  return selected.toString();
}

export function hasActiveFilters(filters: QueueFilterInput): boolean {
  return (
    filters.status !== undefined ||
    (filters.plate !== undefined && filters.plate.length > 0) ||
    filters.dateFrom !== undefined ||
    filters.dateTo !== undefined
  );
}

export type QueueSort = 'delivery' | 'recent';

export function parseQueueSort(value: string | string[] | undefined): QueueSort {
  return first(value) === 'recent' ? 'recent' : 'delivery';
}

export function sortQueue(rows: readonly Vehicle[], order: QueueSort = 'delivery'): Vehicle[] {
  return [...rows].sort((a, b) => {
    if (order === 'recent') return b.receivedAt.getTime() - a.receivedAt.getTime();
    const aDelivery = a.predictedDeliveryAt?.getTime() ?? Number.POSITIVE_INFINITY;
    const bDelivery = b.predictedDeliveryAt?.getTime() ?? Number.POSITIVE_INFINITY;
    if (aDelivery !== bDelivery) return aDelivery - bDelivery;
    return a.receivedAt.getTime() - b.receivedAt.getTime();
  });
}

export function dateRangeToIso(
  dateFrom: string | undefined,
  dateTo: string | undefined,
  tz: string = DEFAULT_TZ,
): { start?: string; end?: string } {
  const start = dateFrom
    ? fromZonedTime(`${dateFrom}T00:00:00`, tz).toISOString()
    : undefined;
  const end = dateTo
    ? addDays(fromZonedTime(`${dateTo}T00:00:00`, tz), 1).toISOString()
    : undefined;
  return { start, end };
}
