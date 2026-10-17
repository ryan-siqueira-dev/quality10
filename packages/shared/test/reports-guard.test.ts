import { describe, expect, it } from 'vitest';
import {
  buildDailyReport,
  buildMonthlyReport,
  buildWeeklyReport,
  MIN_SAMPLE,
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
    receivedAt: new Date('2026-10-05T09:00:00-03:00'),
    predictedDeliveryAt: null,
    completedAt: null,
    washingStartedAt: null,
    historical: false,
    ...partial,
  };
}

// Semana de 2026-10-05 (segunda) a 2026-10-12 (exclusive)
const ANCHOR_WEEK = new Date('2026-10-08T12:00:00-03:00');

describe('reports-guard — pontualidade e distribuição de atrasos', () => {
  it('classifica limites dos buckets de atraso e concluído no prazo quando iguala o previsto', () => {
    const at = (hh: number, mm: number) =>
      new Date(`2026-10-05T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00-03:00`);
    const predicted = at(12, 0);
    const vehicles: ReportVehicle[] = [
      vehicle({ id: 'early', predictedDeliveryAt: predicted, completedAt: at(11, 30) }),
      vehicle({ id: 'equal', predictedDeliveryAt: predicted, completedAt: at(12, 0) }),
      vehicle({ id: 'late30', predictedDeliveryAt: predicted, completedAt: at(12, 30) }),
      vehicle({ id: 'late60', predictedDeliveryAt: predicted, completedAt: at(13, 0) }),
      vehicle({ id: 'late61', predictedDeliveryAt: predicted, completedAt: at(13, 1) }),
    ];

    const report = buildWeeklyReport(vehicles, ANCHOR_WEEK, settings);
    expect(report.totalCompleted).toBe(5);
    // igual ao previsto conta como no prazo (<=)
    expect(report.onTime).toBe(2);
    expect(report.late).toBe(3);
    expect(report.punctualityRate).toBe(40);
    expect(report.delayDistribution).toEqual({
      early: 1,
      onTime: 1,
      lateUpTo30: 1,
      lateUpTo60: 1,
      lateOver60: 1,
    });
    expect(report.sampleWarnings).toEqual([]);
  });

  it('arredonda pontualidade e tempo médio de lavagem para 1 casa decimal', () => {
    const vehicles: ReportVehicle[] = [
      vehicle({
        id: '1',
        predictedDeliveryAt: new Date('2026-10-05T12:00:00-03:00'),
        washingStartedAt: new Date('2026-10-05T11:00:00-03:00'),
        completedAt: new Date('2026-10-05T12:00:00-03:00'),
      }),
      vehicle({
        id: '2',
        predictedDeliveryAt: new Date('2026-10-05T12:00:00-03:00'),
        washingStartedAt: new Date('2026-10-05T11:00:00-03:00'),
        completedAt: new Date('2026-10-05T12:00:00-03:00'),
      }),
      vehicle({
        id: '3',
        predictedDeliveryAt: new Date('2026-10-05T11:00:00-03:00'),
        washingStartedAt: new Date('2026-10-05T10:52:00-03:00'),
        completedAt: new Date('2026-10-05T11:30:00-03:00'),
      }),
    ];
    // lavagens: 60, 60 e 38 min → média 52.666… → 52.7
    const report = buildWeeklyReport(vehicles, ANCHOR_WEEK, settings);
    expect(report.avgWashMinutes).toBe(52.7);
    // 2 de 3 no prazo → 66.666… → 66.7
    expect(report.punctualityRate).toBe(66.7);
    // 3 conclusões / 6 dias trabalhados → 0.5
    expect(report.avgPerWorkedDay).toBe(0.5);
  });

  it('não calcula pontualidade nem distribuição sem horário previsto', () => {
    const vehicles: ReportVehicle[] = Array.from({ length: MIN_SAMPLE }, (_, i) =>
      vehicle({
        id: String(i),
        completedAt: new Date('2026-10-05T12:00:00-03:00'),
      }),
    );
    const report = buildWeeklyReport(vehicles, ANCHOR_WEEK, settings);
    expect(report.onTime).toBeNull();
    expect(report.late).toBeNull();
    expect(report.punctualityRate).toBeNull();
    expect(report.delayDistribution).toBeNull();
    expect(report.sampleWarnings).toEqual([]);
  });
});

describe('reports-guard — comparação entre períodos', () => {
  it('calcula evolução percentual positiva, negativa e nula', () => {
    const completedAt = (day: string) => new Date(`${day}T10:00:00-03:00`);
    const week = (ids: string[], days: string[]) =>
      ids.map((id, i) => vehicle({ id, completedAt: completedAt(days[i] as string) }));

    // semana 10-05..10-12: 4 conclusões; semana anterior (09-28..10-05): 2
    const up = buildWeeklyReport(
      [
        ...week(['a', 'b', 'c', 'd'], ['2026-10-05', '2026-10-06', '2026-10-07', '2026-10-08']),
        ...week(['p1', 'p2'], ['2026-09-29', '2026-09-30']),
      ],
      ANCHOR_WEEK,
      settings,
    );
    expect(up.totalCompleted).toBe(4);
    expect(up.previousTotalCompleted).toBe(2);
    expect(up.evolutionPercent).toBe(100);

    // 1 vs 2 → -50%
    const down = buildWeeklyReport(
      [...week(['a'], ['2026-10-05']), ...week(['p1', 'p2'], ['2026-09-29', '2026-09-30'])],
      ANCHOR_WEEK,
      settings,
    );
    expect(down.evolutionPercent).toBe(-50);

    // sem base anterior → null
    const flat = buildWeeklyReport(week(['a'], ['2026-10-05']), ANCHOR_WEEK, settings);
    expect(flat.previousTotalCompleted).toBe(0);
    expect(flat.evolutionPercent).toBeNull();
  });

  it('monta a série diária do período com recebidos e concluídos por dia', () => {
    const vehicles: ReportVehicle[] = [
      vehicle({
        id: '1',
        receivedAt: new Date('2026-10-05T08:00:00-03:00'),
        completedAt: new Date('2026-10-05T10:00:00-03:00'),
      }),
      vehicle({
        id: '2',
        receivedAt: new Date('2026-10-07T08:00:00-03:00'),
        completedAt: new Date('2026-10-08T10:00:00-03:00'),
      }),
    ];
    const report = buildWeeklyReport(vehicles, ANCHOR_WEEK, settings);
    expect(report.dailySeries).toHaveLength(7);
    expect(report.dailySeries[0]).toEqual({ date: '2026-10-05', received: 1, completed: 1 });
    expect(report.dailySeries[2]).toEqual({ date: '2026-10-07', received: 1, completed: 0 });
    expect(report.dailySeries[3]).toEqual({ date: '2026-10-08', received: 0, completed: 1 });
  });
});

describe('reports-guard — workedDays e período exclusivo no fim', () => {
  it('não conta o dia final do período (exclusive end)', () => {
    // semana 10-05..10-12: se o fim fosse inclusivo, segunda 10-12 entraria na conta
    const onlyMondays: ReportSettings = { ...settings, workingDays: [1] };
    const report = buildWeeklyReport([], ANCHOR_WEEK, onlyMondays);
    expect(report.workedDays).toBe(1);

    const weekend: ReportSettings = { ...settings, workingDays: [0, 6] };
    const weekendReport = buildWeeklyReport([], ANCHOR_WEEK, weekend);
    // domingos 10-11 e sábados 10-10 → 2; dom 10-12 é o fim exclusivo
    expect(weekendReport.workedDays).toBe(2);
  });

  it('exclui do período dados exatamente no instante final', () => {
    const endInstant = new Date('2026-10-12T00:00:00-03:00');
    const vehicles: ReportVehicle[] = [
      vehicle({
        id: 'inside',
        receivedAt: new Date('2026-10-11T23:00:00-03:00'),
        completedAt: new Date('2026-10-11T23:59:59-03:00'),
      }),
      vehicle({ id: 'atEnd', receivedAt: endInstant, completedAt: endInstant }),
    ];
    const report = buildWeeklyReport(vehicles, ANCHOR_WEEK, settings);
    expect(report.totalReceived).toBe(1);
    expect(report.totalCompleted).toBe(1);
  });

  it('conta todos os dias úteis de um mês passado e respeita os workingDays', () => {
    const anchorSeptember = new Date('2026-09-15T12:00:00-03:00');
    // setembro/2026: 30 dias, 4 domingos → 26 dias úteis seg–sáb
    const report = buildMonthlyReport([], anchorSeptember, settings);
    expect(report.period).toBe('monthly');
    expect(report.workedDays).toBe(26);
    expect(report.start).toBe('2026-09-01');
    expect(report.end).toBe('2026-09-30');

    const onlySundays: ReportSettings = { ...settings, workingDays: [0] };
    expect(buildMonthlyReport([], anchorSeptember, onlySundays).workedDays).toBe(4);
  });

  it('média por dia trabalhado é nula sem conclusões', () => {
    const report = buildWeeklyReport([], ANCHOR_WEEK, settings);
    expect(report.avgPerWorkedDay).toBeNull();
    expect(report.workedDays).toBeGreaterThan(0);
  });
});

describe('reports-guard — amostra insuficiente', () => {
  it('sinaliza período com menos conclusões que o mínimo', () => {
    const few = Array.from({ length: MIN_SAMPLE - 1 }, (_, i) =>
      vehicle({ id: String(i), completedAt: new Date('2026-10-05T12:00:00-03:00') }),
    );
    expect(buildWeeklyReport(few, ANCHOR_WEEK, settings).sampleWarnings).toHaveLength(1);

    const enough = Array.from({ length: MIN_SAMPLE }, (_, i) =>
      vehicle({ id: String(i), completedAt: new Date('2026-10-05T12:00:00-03:00') }),
    );
    expect(buildWeeklyReport(enough, ANCHOR_WEEK, settings).sampleWarnings).toEqual([]);
  });

  it('conta conclusões sem horário na amostra, mas não nas médias', () => {
    const day = new Date('2026-10-05T12:00:00-03:00');
    const noTimestamp = Array.from({ length: MIN_SAMPLE }, (_, i) =>
      vehicle({ id: String(i), status: 'ready', receivedAt: new Date('2026-10-05T09:00:00-03:00') }),
    );
    const daily = buildDailyReport(noTimestamp, day, settings);
    expect(daily.completedNoTimestamp).toBe(MIN_SAMPLE);
    expect(daily.completed).toBe(0);
    expect(daily.sampleWarnings).toEqual([]);
    expect(daily.onTime).toBeNull();
    expect(daily.avgWashMinutes).toBeNull();
    // amostra completa (5) em dia útil → média por hora calculada
    expect(daily.avgPerHour).toBe(0.6);

    const four = noTimestamp.slice(0, MIN_SAMPLE - 1);
    expect(buildDailyReport(four, day, settings).sampleWarnings).toHaveLength(1);

    // no período, a amostra também soma sem horário de conclusão
    const periodMix = [
      ...Array.from({ length: MIN_SAMPLE - 1 }, (_, i) =>
        vehicle({ id: `c${i}`, completedAt: new Date('2026-10-05T12:00:00-03:00') }),
      ),
      vehicle({ id: 'n1', receivedAt: new Date('2026-10-05T09:00:00-03:00') }),
    ];
    expect(buildWeeklyReport(periodMix, ANCHOR_WEEK, settings).sampleWarnings).toEqual([]);
    expect(buildWeeklyReport(periodMix.slice(0, MIN_SAMPLE - 1), ANCHOR_WEEK, settings).sampleWarnings).toHaveLength(1);
  });
});
