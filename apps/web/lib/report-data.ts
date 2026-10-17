import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  BusinessSettings,
  DailyReport,
  PeriodReport,
  ReportSettings,
  ReportVehicle,
  VehicleStatus,
} from '@quality10/shared';
import {
  DEFAULT_BUSINESS_SETTINGS,
  addDays,
  buildDailyReport,
  buildMonthlyReport,
  buildSemesterReport,
  buildWeeklyReport,
  monthlySlice,
  safeDate,
  semesterSlice,
  startOfDayTz,
  weeklySlice,
} from '@/lib/shared';
import type { BusinessSettingsRow } from '@/lib/db-types';
import { mapBusinessSettings } from '@/lib/mappers';

export type ReportPeriod = 'daily' | 'weekly' | 'monthly' | 'semester';

export interface ReportSlice {
  start: Date;
  end: Date;
  previousStart: Date;
}

export interface LoadedReport {
  period: ReportPeriod;
  anchor: Date;
  slice: ReportSlice;
  settings: BusinessSettings;
  report: DailyReport | PeriodReport;
}

export async function loadBusinessSettings(supabase: SupabaseClient): Promise<BusinessSettings> {
  const { data, error } = await supabase
    .from('business_settings')
    .select('*')
    .returns<BusinessSettingsRow[]>();
  if (error) return DEFAULT_BUSINESS_SETTINGS;
  const row = data?.[0];
  return row ? mapBusinessSettings(row) : DEFAULT_BUSINESS_SETTINGS;
}

export function reportSliceFor(
  period: ReportPeriod,
  anchor: Date,
  settings: ReportSettings,
): ReportSlice {
  if (period === 'daily') {
    const start = startOfDayTz(anchor, settings.timezone);
    return {
      start,
      end: addDays(start, 1),
      previousStart: addDays(start, -1),
    };
  }
  if (period === 'weekly') {
    const slice = weeklySlice(anchor, settings);
    return { start: slice.start, end: slice.end, previousStart: slice.previousStart };
  }
  if (period === 'monthly') {
    const slice = monthlySlice(anchor, settings);
    return { start: slice.start, end: slice.end, previousStart: slice.previousStart };
  }
  const slice = semesterSlice(anchor, settings);
  return { start: slice.start, end: slice.end, previousStart: slice.previousStart };
}

interface ReportVehicleRow {
  id: string;
  status: VehicleStatus;
  received_at: string;
  predicted_delivery_at: string | null;
  completed_at: string | null;
  washing_started_at: string | null;
  historical: boolean;
}

function mapReportVehicle(row: ReportVehicleRow): ReportVehicle {
  return {
    id: row.id,
    status: row.status,
    receivedAt: new Date(row.received_at),
    predictedDeliveryAt: safeDate(row.predicted_delivery_at),
    completedAt: safeDate(row.completed_at),
    washingStartedAt: safeDate(row.washing_started_at),
    historical: row.historical,
  };
}

async function fetchReportVehicles(
  supabase: SupabaseClient,
  slice: ReportSlice,
): Promise<ReportVehicle[]> {
  const { data, error } = await supabase
    .from('vehicles')
    .select('id,status,received_at,predicted_delivery_at,completed_at,washing_started_at,historical')
    .or(
      `and(received_at.gte."${slice.previousStart.toISOString()}",received_at.lt."${slice.end.toISOString()}"),and(completed_at.gte."${slice.previousStart.toISOString()}",completed_at.lt."${slice.end.toISOString()}")`,
    )
    .returns<ReportVehicleRow[]>();
  if (error) throw new Error(error.message);
  return (data ?? []).map(mapReportVehicle);
}

export async function loadReport(
  supabase: SupabaseClient,
  period: ReportPeriod,
  anchor: Date,
  preloadedSettings?: BusinessSettings,
): Promise<LoadedReport> {
  const settings = preloadedSettings ?? (await loadBusinessSettings(supabase));
  const reportSettings = {
    timezone: settings.timezone,
    workingDays: settings.workingDays,
    workdayHours: settings.workdayHours,
  };
  const slice = reportSliceFor(period, anchor, reportSettings);
  const vehicles = await fetchReportVehicles(supabase, slice);

  let report: DailyReport | PeriodReport;
  if (period === 'daily') {
    report = buildDailyReport(vehicles, anchor, reportSettings);
  } else if (period === 'weekly') {
    report = buildWeeklyReport(vehicles, anchor, reportSettings);
  } else if (period === 'monthly') {
    report = buildMonthlyReport(vehicles, anchor, reportSettings);
  } else {
    report = buildSemesterReport(vehicles, anchor, reportSettings);
  }

  return { period, anchor, slice, settings, report };
}

export function isDailyReport(report: DailyReport | PeriodReport): report is DailyReport {
  return 'date' in report;
}

export function parseReportPeriod(value: string | undefined): ReportPeriod {
  if (value === 'weekly' || value === 'monthly' || value === 'semester') return value;
  return 'daily';
}

export function parseAnchor(value: string | undefined, timezone: string): Date {
  if (value && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return startOfDayTz(new Date(`${value}T12:00:00.000Z`), timezone);
  }
  return new Date();
}
