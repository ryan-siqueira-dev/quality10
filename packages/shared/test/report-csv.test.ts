import { describe, expect, it } from 'vitest';
import {
  buildDailyReport,
  buildWeeklyReport,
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
    receivedAt: new Date('2026-10-05T09:00:00-03:00'),
    predictedDeliveryAt: null,
    completedAt: null,
    washingStartedAt: null,
    historical: false,
    ...partial,
  };
}

function csvLines(csv: string): string[] {
  return csv.split('\n');
}

describe('reportToCsv — exportação diária', () => {
  it('exporta indicadores calculados do relatório diário', () => {
    const vehicles: ReportVehicle[] = Array.from({ length: 5 }, (_, i) =>
      vehicle({
        id: String(i),
        receivedAt: new Date('2026-10-05T09:00:00-03:00'),
        predictedDeliveryAt: new Date('2026-10-05T12:00:00-03:00'),
        washingStartedAt: new Date('2026-10-05T11:00:00-03:00'),
        completedAt: new Date('2026-10-05T12:00:00-03:00'),
      }),
    );
    const daily = buildDailyReport(vehicles, new Date('2026-10-05T12:00:00-03:00'), settings);
    const lines = csvLines(reportToCsv(daily));
    expect(lines[0]).toBe('indicador,valor');
    expect(lines).toContain('data,2026-10-05');
    expect(lines).toContain('recebidos,5');
    expect(lines).toContain('concluidos,5');
    expect(lines).toContain('concluidos_sem_hora,0');
    expect(lines).toContain('pendentes,0');
    expect(lines).toContain('media_por_hora,0.6');
    expect(lines).toContain('no_prazo,5');
    expect(lines).toContain('atrasados,0');
    expect(lines).toContain('tempo_medio_lavagem_min,60');
  });

  it('deixa métricas não calculadas como células vazias e exporta avisos', () => {
    const vehicles: ReportVehicle[] = [
      vehicle({
        id: '1',
        receivedAt: new Date('2026-10-05T09:00:00-03:00'),
        completedAt: new Date('2026-10-05T10:00:00-03:00'),
      }),
      vehicle({ id: '2', status: 'waiting', receivedAt: new Date('2026-10-05T11:00:00-03:00') }),
    ];
    const daily = buildDailyReport(vehicles, new Date('2026-10-05T12:00:00-03:00'), settings);
    const csv = reportToCsv(daily);
    expect(csv).toContain('media_por_hora,\nno_prazo,\natrasados,\ntempo_medio_lavagem_min,');
    expect(csv).toContain('avisos,Amostra insuficiente de conclusões para médias e pontualidade.');
  });
});

describe('reportToCsv — exportação de período', () => {
  it('exporta resumo do período, comparação e série diária', () => {
    const vehicles: ReportVehicle[] = [
      vehicle({
        id: '1',
        receivedAt: new Date('2026-10-05T08:00:00-03:00'),
        predictedDeliveryAt: new Date('2026-10-05T10:00:00-03:00'),
        washingStartedAt: new Date('2026-10-05T09:30:00-03:00'),
        completedAt: new Date('2026-10-05T10:00:00-03:00'),
      }),
      vehicle({
        id: '2',
        receivedAt: new Date('2026-10-05T08:30:00-03:00'),
        predictedDeliveryAt: new Date('2026-10-05T11:00:00-03:00'),
        washingStartedAt: new Date('2026-10-05T09:30:00-03:00'),
        completedAt: new Date('2026-10-05T10:30:00-03:00'),
      }),
      vehicle({
        id: 'p1',
        receivedAt: new Date('2026-09-29T09:00:00-03:00'),
        completedAt: new Date('2026-09-29T10:00:00-03:00'),
      }),
      vehicle({
        id: 'p2',
        receivedAt: new Date('2026-09-30T09:00:00-03:00'),
        completedAt: new Date('2026-09-30T10:00:00-03:00'),
      }),
    ];
    const weekly = buildWeeklyReport(vehicles, new Date('2026-10-08T12:00:00-03:00'), settings);
    const lines = csvLines(reportToCsv(weekly));
    expect(lines[0]).toBe('indicador,valor');
    expect(lines).toContain('periodo,2026-10-05..2026-10-11');
    expect(lines).toContain('recebidos,2');
    expect(lines).toContain('concluidos,2');
    expect(lines).toContain('concluidos_sem_hora,0');
    expect(lines).toContain('media_por_dia_trabalhado,0.3');
    expect(lines).toContain('dias_trabalhados,6');
    expect(lines).toContain('no_prazo,2');
    expect(lines).toContain('atrasados,0');
    expect(lines).toContain('pontualidade_pct,100');
    expect(lines).toContain('tempo_medio_lavagem_min,45');
    expect(lines).toContain('concluidos_periodo_anterior,2');
    expect(lines).toContain('evolucao_pct,0');
    expect(lines).toContain('data,recebidos,concluidos');
    expect(lines).toContain('2026-10-05,2,2');
    expect(lines).toContain('2026-10-06,0,0');
  });

  it('exporta métricas de período não calculadas como vazias', () => {
    const vehicles: ReportVehicle[] = [
      vehicle({
        id: '1',
        completedAt: new Date('2026-10-05T10:00:00-03:00'),
      }),
    ];
    const weekly = buildWeeklyReport(vehicles, new Date('2026-10-08T12:00:00-03:00'), settings);
    const csv = reportToCsv(weekly);
    expect(csv).toContain('no_prazo,\natrasados,\npontualidade_pct,\ntempo_medio_lavagem_min,');
    expect(csv).toContain('evolucao_pct,');
    expect(csv).toContain('avisos,Amostra insuficiente de conclusões para médias e pontualidade.');
  });
});
