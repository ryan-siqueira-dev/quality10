import {
  dayKey,
  dayOfWeekTz,
  endOfMonthTz,
  formatInTz,
  monthKey,
  monthStartFromParts,
  startOfDayTz,
  startOfMonthTz,
  startOfWeekTz,
} from './dates.js';
import type { VehicleStatus } from './types.js';

export const MIN_SAMPLE = 5;

export interface ReportVehicle {
  id: string;
  status: VehicleStatus;
  receivedAt: Date;
  predictedDeliveryAt: Date | null;
  completedAt: Date | null;
  washingStartedAt: Date | null;
  historical: boolean;
}

export interface ReportSettings {
  timezone: string;
  workingDays: number[];
  workdayHours: number;
}

export interface DailyPoint {
  date: string;
  received: number;
  completed: number;
}

export interface DailyReport {
  date: string;
  received: number;
  completed: number;
  completedNoTimestamp: number;
  pending: number;
  avgPerHour: number | null;
  onTime: number | null;
  late: number | null;
  avgWashMinutes: number | null;
  sampleWarnings: string[];
}

export interface PeriodReport {
  period: 'weekly' | 'monthly' | 'semester';
  start: string;
  end: string;
  totalReceived: number;
  totalCompleted: number;
  completedNoTimestamp: number;
  avgPerWorkedDay: number | null;
  workedDays: number;
  onTime: number | null;
  late: number | null;
  punctualityRate: number | null;
  avgWashMinutes: number | null;
  dailySeries: DailyPoint[];
  previousTotalCompleted: number | null;
  evolutionPercent: number | null;
  delayDistribution: DelayDistribution | null;
  punctualityByMonth?: { month: string; punctualityRate: number | null }[];
  busiestMonths?: { month: string; completed: number }[];
  sampleWarnings: string[];
}

export interface DelayDistribution {
  early: number;
  onTime: number;
  lateUpTo30: number;
  lateUpTo60: number;
  lateOver60: number;
}

export function insufficientSample(n: number, min: number = MIN_SAMPLE): boolean {
  return n < min;
}

function inRange(date: Date | null, start: Date, end: Date): boolean {
  if (!date) return false;
  return date.getTime() >= start.getTime() && date.getTime() < end.getTime();
}

function mean(values: number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

function round1(n: number | null): number | null {
  return n === null ? null : Math.round(n * 10) / 10;
}

function isWorkingDay(date: Date, settings: ReportSettings): boolean {
  return settings.workingDays.includes(dayOfWeekTz(date, settings.timezone));
}

function punctualityOf(vehicles: ReportVehicle[]): {
  onTime: number;
  late: number;
  rate: number | null;
} {
  let onTime = 0;
  let late = 0;
  for (const v of vehicles) {
    if (!v.completedAt || !v.predictedDeliveryAt) continue;
    if (v.completedAt.getTime() <= v.predictedDeliveryAt.getTime()) onTime += 1;
    else late += 1;
  }
  const total = onTime + late;
  return { onTime, late, rate: total === 0 ? null : (onTime / total) * 100 };
}

function washMinutesOf(vehicles: ReportVehicle[]): number[] {
  const values: number[] = [];
  for (const v of vehicles) {
    if (!v.completedAt || !v.washingStartedAt) continue;
    values.push((v.completedAt.getTime() - v.washingStartedAt.getTime()) / 60_000);
  }
  return values;
}

function delayDistributionOf(vehicles: ReportVehicle[]): DelayDistribution {
  const dist: DelayDistribution = {
    early: 0,
    onTime: 0,
    lateUpTo30: 0,
    lateUpTo60: 0,
    lateOver60: 0,
  };
  for (const v of vehicles) {
    if (!v.completedAt || !v.predictedDeliveryAt) continue;
    const delta = (v.completedAt.getTime() - v.predictedDeliveryAt.getTime()) / 60_000;
    if (delta < 0) dist.early += 1;
    else if (delta === 0) dist.onTime += 1;
    else if (delta <= 30) dist.lateUpTo30 += 1;
    else if (delta <= 60) dist.lateUpTo60 += 1;
    else dist.lateOver60 += 1;
  }
  return dist;
}

export function buildDailyReport(
  vehicles: ReportVehicle[],
  date: Date,
  settings: ReportSettings,
): DailyReport {
  const tz = settings.timezone;
  const start = startOfDayTz(date, tz);
  const end = new Date(start.getTime() + 86_400_000);

  const receivedList = vehicles.filter((v) => inRange(v.receivedAt, start, end));
  const completedList = vehicles.filter((v) => v.status === 'ready' && inRange(v.completedAt, start, end));
  const completedNoTimestamp = vehicles.filter(
    (v) => v.status === 'ready' && !v.completedAt && inRange(v.receivedAt, start, end),
  );
  const pending = receivedList.filter((v) => v.status !== 'ready');

  const punctuality = punctualityOf(completedList);
  const washAvg = mean(washMinutesOf(completedList));

  const sampleWarnings: string[] = [];
  const completedCount = completedList.length + completedNoTimestamp.length;
  if (insufficientSample(completedCount)) {
    sampleWarnings.push('Amostra insuficiente de conclusões para médias e pontualidade.');
  }

  let avgPerHour: number | null = null;
  if (completedCount >= MIN_SAMPLE && isWorkingDay(date, settings)) {
    avgPerHour = round1(completedCount / settings.workdayHours);
  }

  return {
    date: dayKey(date, tz),
    received: receivedList.length,
    completed: completedList.length,
    completedNoTimestamp: completedNoTimestamp.length,
    pending: pending.length,
    avgPerHour,
    onTime: punctuality.rate === null ? null : punctuality.onTime,
    late: punctuality.rate === null ? null : punctuality.late,
    avgWashMinutes: washAvg === null ? null : round1(washAvg),
    sampleWarnings,
  };
}

function buildSeries(
  vehicles: ReportVehicle[],
  start: Date,
  end: Date,
  tz: string,
): DailyPoint[] {
  const points: DailyPoint[] = [];
  let cursor = start;
  while (cursor.getTime() < end.getTime()) {
    const next = new Date(cursor.getTime() + 86_400_000);
    const received = vehicles.filter((v) => inRange(v.receivedAt, cursor, next)).length;
    const completed = vehicles.filter(
      (v) => v.status === 'ready' && inRange(v.completedAt, cursor, next),
    ).length;
    points.push({ date: dayKey(cursor, tz), received, completed });
    cursor = next;
  }
  return points;
}

function workedDaysBetween(start: Date, end: Date, settings: ReportSettings): number {
  const todayStart = startOfDayTz(new Date(), settings.timezone);
  let count = 0;
  let cursor = start;
  while (cursor.getTime() < end.getTime() && cursor.getTime() <= todayStart.getTime()) {
    if (isWorkingDay(cursor, settings)) count += 1;
    cursor = new Date(cursor.getTime() + 86_400_000);
  }
  return count;
}

function evolution(current: number, previous: number | null): number | null {
  if (previous === null || previous === 0) return null;
  return round1(((current - previous) / previous) * 100);
}

interface PeriodSlice {
  start: Date;
  end: Date;
  previousStart: Date;
  previousEnd: Date;
  label: string;
}

export function weeklySlice(anchor: Date, settings: ReportSettings): PeriodSlice {
  const tz = settings.timezone;
  const start = startOfWeekTz(anchor, tz);
  const end = new Date(start.getTime() + 7 * 86_400_000);
  return {
    start,
    end,
    previousStart: new Date(start.getTime() - 7 * 86_400_000),
    previousEnd: start,
    label: 'weekly',
  };
}

export function monthlySlice(anchor: Date, settings: ReportSettings): PeriodSlice {
  const tz = settings.timezone;
  const start = startOfMonthTz(anchor, tz);
  const end = new Date(endOfMonthTz(anchor, tz).getTime() + 60_000);
  const previousStart = startOfMonthTz(new Date(start.getTime() - 86_400_000), tz);
  return {
    start,
    end,
    previousStart,
    previousEnd: start,
    label: 'monthly',
  };
}

export function semesterSlice(anchor: Date, settings: ReportSettings): PeriodSlice {
  const tz = settings.timezone;
  const year = Number(formatInTz(anchor, 'yyyy', tz));
  const monthIndex = Number(formatInTz(anchor, 'MM', tz)) - 1;
  const semesterStartMonth = monthIndex < 6 ? 0 : 6;
  const start = monthStartFromParts(year, semesterStartMonth, tz);
  const end = monthStartFromParts(year, semesterStartMonth + 6, tz);
  const previousStart = monthStartFromParts(year, semesterStartMonth - 6, tz);
  return {
    start,
    end,
    previousStart,
    previousEnd: start,
    label: 'semester',
  };
}

function buildPeriodReport(
  vehicles: ReportVehicle[],
  slice: PeriodSlice,
  settings: ReportSettings,
): PeriodReport {
  const tz = settings.timezone;
  const inPeriod = vehicles.filter((v) => inRange(v.receivedAt, slice.start, slice.end) || inRange(v.completedAt, slice.start, slice.end));
  const receivedList = vehicles.filter((v) => inRange(v.receivedAt, slice.start, slice.end));
  const completedList = vehicles.filter(
    (v) => v.status === 'ready' && inRange(v.completedAt, slice.start, slice.end),
  );
  const completedNoTimestamp = vehicles.filter(
    (v) => v.status === 'ready' && !v.completedAt && inRange(v.receivedAt, slice.start, slice.end),
  );
  const previousCompleted = vehicles.filter(
    (v) => v.status === 'ready' && inRange(v.completedAt, slice.previousStart, slice.previousEnd),
  );

  const workedDays = workedDaysBetween(slice.start, slice.end, settings);
  const totalCompleted = completedList.length;
  const punctuality = punctualityOf(completedList);
  const washAvg = mean(washMinutesOf(completedList));

  const sampleWarnings: string[] = [];
  if (insufficientSample(totalCompleted + completedNoTimestamp.length)) {
    sampleWarnings.push('Amostra insuficiente de conclusões para médias e pontualidade.');
  }

  return {
    period: slice.label as 'weekly' | 'monthly' | 'semester',
    start: dayKey(slice.start, tz),
    end: dayKey(new Date(slice.end.getTime() - 60_000), tz),
    totalReceived: receivedList.length,
    totalCompleted,
    completedNoTimestamp: completedNoTimestamp.length,
    avgPerWorkedDay:
      totalCompleted > 0 && workedDays > 0 ? round1(totalCompleted / workedDays) : null,
    workedDays,
    onTime: punctuality.rate === null ? null : punctuality.onTime,
    late: punctuality.rate === null ? null : punctuality.late,
    punctualityRate: punctuality.rate === null ? null : round1(punctuality.rate),
    avgWashMinutes: washAvg === null ? null : round1(washAvg),
    dailySeries: buildSeries(inPeriod, slice.start, slice.end, tz),
    previousTotalCompleted: previousCompleted.length,
    evolutionPercent: evolution(totalCompleted, previousCompleted.length),
    delayDistribution: punctuality.rate === null ? null : delayDistributionOf(completedList),
    sampleWarnings,
  };
}

export function buildWeeklyReport(
  vehicles: ReportVehicle[],
  anchor: Date,
  settings: ReportSettings,
): PeriodReport {
  return buildPeriodReport(vehicles, weeklySlice(anchor, settings), settings);
}

export function buildMonthlyReport(
  vehicles: ReportVehicle[],
  anchor: Date,
  settings: ReportSettings,
): PeriodReport {
  return buildPeriodReport(vehicles, monthlySlice(anchor, settings), settings);
}

export function buildSemesterReport(
  vehicles: ReportVehicle[],
  anchor: Date,
  settings: ReportSettings,
): PeriodReport {
  const slice = semesterSlice(anchor, settings);
  const report = buildPeriodReport(vehicles, slice, settings);

  const monthlyStats: { month: string; completed: number; punctualityRate: number | null }[] = [];
  let cursor = slice.start;
  while (cursor.getTime() < slice.end.getTime()) {
    const nextMonth = startOfMonthTz(new Date(cursor.getTime() + 32 * 86_400_000), settings.timezone);
    const end = nextMonth.getTime() < slice.end.getTime() ? nextMonth : slice.end;
    const completedList = vehicles.filter(
      (v) => v.status === 'ready' && inRange(v.completedAt, cursor, end),
    );
    const punctuality = punctualityOf(completedList);
    monthlyStats.push({
      month: monthKey(cursor, settings.timezone),
      completed: completedList.length,
      punctualityRate: punctuality.rate === null ? null : round1(punctuality.rate),
    });
    cursor = end;
  }

  const busiestMonths = [...monthlyStats]
    .sort((a, b) => b.completed - a.completed)
    .slice(0, 2)
    .map((m) => ({ month: m.month, completed: m.completed }));

  report.punctualityByMonth = monthlyStats.map((m) => ({
    month: m.month,
    punctualityRate: m.punctualityRate,
  }));
  report.busiestMonths = busiestMonths;
  return report;
}

export function reportToCsv(report: DailyReport | PeriodReport): string {
  const lines: string[] = [];
  const sampleWarnings = report.sampleWarnings.join(' | ');
  if ('date' in report) {
    lines.push('indicador,valor');
    lines.push(`data,${report.date}`);
    lines.push(`recebidos,${report.received}`);
    lines.push(`concluidos,${report.completed}`);
    lines.push(`concluidos_sem_hora,${report.completedNoTimestamp}`);
    lines.push(`pendentes,${report.pending}`);
    lines.push(`media_por_hora,${report.avgPerHour ?? ''}`);
    lines.push(`no_prazo,${report.onTime ?? ''}`);
    lines.push(`atrasados,${report.late ?? ''}`);
    lines.push(`tempo_medio_lavagem_min,${report.avgWashMinutes ?? ''}`);
    lines.push(`avisos,${sampleWarnings}`);
  } else {
    lines.push('indicador,valor');
    lines.push(`periodo,${report.start}..${report.end}`);
    lines.push(`recebidos,${report.totalReceived}`);
    lines.push(`concluidos,${report.totalCompleted}`);
    lines.push(`concluidos_sem_hora,${report.completedNoTimestamp}`);
    lines.push(`media_por_dia_trabalhado,${report.avgPerWorkedDay ?? ''}`);
    lines.push(`dias_trabalhados,${report.workedDays}`);
    lines.push(`no_prazo,${report.onTime ?? ''}`);
    lines.push(`atrasados,${report.late ?? ''}`);
    lines.push(`pontualidade_pct,${report.punctualityRate ?? ''}`);
    lines.push(`tempo_medio_lavagem_min,${report.avgWashMinutes ?? ''}`);
    lines.push(`concluidos_periodo_anterior,${report.previousTotalCompleted}`);
    lines.push(`evolucao_pct,${report.evolutionPercent ?? ''}`);
    lines.push(`avisos,${sampleWarnings}`);
    lines.push('');
    lines.push('data,recebidos,concluidos');
    for (const point of report.dailySeries) {
      lines.push(`${point.date},${point.received},${point.completed}`);
    }
  }
  return lines.join('\n');
}
