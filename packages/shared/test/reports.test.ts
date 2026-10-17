import { describe, expect, it } from 'vitest';
import {
  buildDailyReport,
  buildMonthlyReport,
  buildSemesterReport,
  buildWeeklyReport,
  insufficientSample,
  MIN_SAMPLE,
  reportToCsv,
  type ReportSettings,
  type ReportVehicle,
} from '../src/reports.js';

const settings: ReportSettings = {
  timezone: 'America/Sao_Paulo',
  workingDays: [1, 2, 3, 4, 5, 6],
  workdayHours: 8,
};

function vehicle(partial: Partial<ReportVehicle> & { id: string }): ReportVehicle {
  return {
    status: 'ready',
    receivedAt: new Date('2026-10-16T10:00:00-03:00'),
    predictedDeliveryAt: null,
    completedAt: null,
    washingStartedAt: null,
    historical: false,
    ...partial,
  };
}

describe('reports', () => {
  it('calcula relatório diário com pontualidade e tempo de lavagem', () => {
    const vehicles: ReportVehicle[] = [
      vehicle({
        id: '1',
        receivedAt: new Date('2026-10-16T09:00:00-03:00'),
        predictedDeliveryAt: new Date('2026-10-16T11:00:00-03:00'),
        washingStartedAt: new Date('2026-10-16T09:30:00-03:00'),
        completedAt: new Date('2026-10-16T10:30:00-03:00'),
      }),
      vehicle({
        id: '2',
        receivedAt: new Date('2026-10-16T09:10:00-03:00'),
        predictedDeliveryAt: new Date('2026-10-16T10:00:00-03:00'),
        washingStartedAt: new Date('2026-10-16T09:30:00-03:00'),
        completedAt: new Date('2026-10-16T10:30:00-03:00'),
      }),
      vehicle({ id: '3', status: 'waiting', receivedAt: new Date('2026-10-16T12:00:00-03:00') }),
    ];

    const report = buildDailyReport(vehicles, new Date('2026-10-16T12:00:00-03:00'), settings);
    expect(report.received).toBe(3);
    expect(report.completed).toBe(2);
    expect(report.pending).toBe(1);
    expect(report.onTime).toBe(1);
    expect(report.late).toBe(1);
    expect(report.avgWashMinutes).toBe(60);
    expect(report.sampleWarnings.length).toBeGreaterThan(0);
  });

  it('não conta veículos fora do dia', () => {
    const vehicles: ReportVehicle[] = [
      vehicle({
        id: '1',
        receivedAt: new Date('2026-10-15T09:00:00-03:00'),
        completedAt: new Date('2026-10-15T10:00:00-03:00'),
      }),
    ];
    const report = buildDailyReport(vehicles, new Date('2026-10-16T12:00:00-03:00'), settings);
    expect(report.received).toBe(0);
    expect(report.completed).toBe(0);
  });

  it('não calcula tempo de lavagem sem horário de início', () => {
    const vehicles: ReportVehicle[] = Array.from({ length: MIN_SAMPLE }, (_, i) =>
      vehicle({
        id: String(i),
        completedAt: new Date('2026-10-16T15:00:00-03:00'),
      }),
    );
    const report = buildDailyReport(vehicles, new Date('2026-10-16T12:00:00-03:00'), settings);
    expect(report.avgWashMinutes).toBeNull();
  });

  it('calcula média por hora somente com amostra suficiente em dia útil', () => {
    const few = [vehicle({ id: '1', completedAt: new Date('2026-10-16T15:00:00-03:00') })];
    const day = new Date('2026-10-16T12:00:00-03:00');
    expect(buildDailyReport(few, day, settings).avgPerHour).toBeNull();

    const many = Array.from({ length: MIN_SAMPLE }, (_, i) =>
      vehicle({ id: String(i), completedAt: new Date('2026-10-16T15:00:00-03:00') }),
    );
    expect(buildDailyReport(many, day, settings).avgPerHour).toBe(0.6);
  });

  it('relatório semanal compara com a semana anterior', () => {
    const vehicles: ReportVehicle[] = [
      vehicle({
        id: '1',
        receivedAt: new Date('2026-10-14T10:00:00-03:00'),
        completedAt: new Date('2026-10-14T11:00:00-03:00'),
      }),
      vehicle({
        id: '2',
        receivedAt: new Date('2026-10-07T10:00:00-03:00'),
        completedAt: new Date('2026-10-07T11:00:00-03:00'),
      }),
    ];
    const report = buildWeeklyReport(vehicles, new Date('2026-10-16T12:00:00-03:00'), settings);
    expect(report.period).toBe('weekly');
    expect(report.totalCompleted).toBe(1);
    expect(report.previousTotalCompleted).toBe(1);
    expect(report.evolutionPercent).toBe(0);
    expect(report.dailySeries).toHaveLength(7);
  });

  it('relatório mensal tem distribuição de atrasos', () => {
    const vehicles: ReportVehicle[] = Array.from({ length: 6 }, (_, i) =>
      vehicle({
        id: String(i),
        receivedAt: new Date('2026-10-05T10:00:00-03:00'),
        predictedDeliveryAt: new Date('2026-10-05T12:00:00-03:00'),
        completedAt: new Date('2026-10-05T12:45:00-03:00'),
      }),
    );
    const report = buildMonthlyReport(vehicles, new Date('2026-10-16T12:00:00-03:00'), settings);
    expect(report.period).toBe('monthly');
    expect(report.delayDistribution?.lateUpTo30).toBe(0);
    expect(report.delayDistribution?.lateUpTo60).toBe(6);
    expect(report.punctualityRate).toBe(0);
  });

  it('relatório semestral agrega evolução mensal e meses de maior movimento', () => {
    const vehicles: ReportVehicle[] = Array.from({ length: 4 }, (_, i) =>
      vehicle({
        id: String(i),
        receivedAt: new Date('2026-09-10T10:00:00-03:00'),
        completedAt: new Date('2026-09-10T11:00:00-03:00'),
      }),
    );
    const report = buildSemesterReport(vehicles, new Date('2026-10-16T12:00:00-03:00'), settings);
    expect(report.period).toBe('semester');
    expect(report.punctualityByMonth?.length).toBe(6);
    expect(report.busiestMonths?.[0]?.month).toBe('2026-09');
  });

  it('sinaliza amostra insuficiente', () => {
    expect(insufficientSample(2)).toBe(true);
    expect(insufficientSample(MIN_SAMPLE)).toBe(false);
  });

  it('gera CSV com dados reais do relatório', () => {
    const vehicles: ReportVehicle[] = [
      vehicle({
        id: '1',
        receivedAt: new Date('2026-10-16T09:00:00-03:00'),
        completedAt: new Date('2026-10-16T10:00:00-03:00'),
      }),
    ];
    const daily = buildDailyReport(vehicles, new Date('2026-10-16T12:00:00-03:00'), settings);
    const csv = reportToCsv(daily);
    expect(csv).toContain('recebidos,1');
    expect(csv).toContain('concluidos,1');

    const weekly = buildWeeklyReport(vehicles, new Date('2026-10-16T12:00:00-03:00'), settings);
    const weeklyCsv = reportToCsv(weekly);
    expect(weeklyCsv).toContain('data,recebidos,concluidos');
  });

  it('não conta veículo duas vezes no diário', () => {
    const vehicles: ReportVehicle[] = [
      vehicle({
        id: '1',
        receivedAt: new Date('2026-10-16T09:00:00-03:00'),
        completedAt: new Date('2026-10-16T10:00:00-03:00'),
      }),
    ];
    const report = buildDailyReport(vehicles, new Date('2026-10-16T12:00:00-03:00'), settings);
    expect(report.received).toBe(1);
    expect(report.completed).toBe(1);
  });
});

describe('workedDays', () => {
  it('conta dias trabalhados sem contar o dia seguinte (período exclusivo)', () => {
    const vehicles: ReportVehicle[] = [];
    const settingsSab: ReportSettings = { ...settings };
    const reportSab = buildWeeklyReport(vehicles, new Date('2026-10-08T12:00:00-03:00'), settingsSab);
    expect(reportSab.workedDays).toBe(6);

    const settingsSex: ReportSettings = { ...settings, workingDays: [1, 2, 3, 4, 5] };
    const reportSex = buildWeeklyReport(vehicles, new Date('2026-10-08T12:00:00-03:00'), settingsSex);
    expect(reportSex.workedDays).toBe(5);
  });

  it('média por dia trabalhado usa os dias corretos', () => {
    const vehicles: ReportVehicle[] = Array.from({ length: 6 }, (_, i) =>
      vehicle({
        id: String(i),
        receivedAt: new Date('2026-10-06T10:00:00-03:00'),
        completedAt: new Date('2026-10-06T11:00:00-03:00'),
      }),
    );
    const report = buildWeeklyReport(vehicles, new Date('2026-10-08T12:00:00-03:00'), settings);
    expect(report.totalCompleted).toBe(6);
    expect(report.workedDays).toBe(6);
    expect(report.avgPerWorkedDay).toBe(1);
  });
});
