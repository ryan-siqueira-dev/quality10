import { addDays } from 'date-fns';
import { fromZonedTime } from 'date-fns-tz';
import type { QueueFilterInput } from '@quality10/shared';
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
    needsReview: first(searchParams.needsReview) === 'true' ? true : undefined,
  };
  const parsed = queueFilterSchema.safeParse(raw);
  return parsed.success ? parsed.data : {};
}

export function hasActiveFilters(filters: QueueFilterInput): boolean {
  return (
    filters.status !== undefined ||
    (filters.plate !== undefined && filters.plate.length > 0) ||
    filters.dateFrom !== undefined ||
    filters.dateTo !== undefined ||
    filters.needsReview === true
  );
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
