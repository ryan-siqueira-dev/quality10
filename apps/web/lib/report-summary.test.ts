import { describe, expect, it } from 'vitest';
import { buildExecutiveSummary } from '@/lib/report-summary';
import type { DailyReport, PeriodReport } from '@quality10/shared';

const daily: DailyReport = {
  date: '2026-10-16',
  received: 10,
  completed: 8,
  completedNoTimestamp: 1,
  pending: 2,
  avgPerHour: 1,
  onTime: 6,
  late: 1,
  avgWashMinutes: 45.5,
  sampleWarnings: [],
};

const periodic: PeriodReport = {
  period: 'weekly',
  start: '2026-10-12',
  end: '2026-10-18',
  totalReceived: 40,
  totalCompleted: 35,
  completedNoTimestamp: 2,
  avgPerWorkedDay: 7,
  workedDays: 5,
  onTime: 30,
  late: 5,
  punctualityRate: 85.7,
  avgWashMinutes: 50,
  dailySeries: [],
  previousTotalCompleted: 30,
  evolutionPercent: 16.7,
  delayDistribution: null,
  sampleWarnings: [],
};

describe('buildExecutiveSummary', () => {
  it('descreve o relatório diário com indicadores reais', () => {
    const summary = buildExecutiveSummary(daily);
    expect(summary).toContain('Em 2026-10-16');
    expect(summary).toContain('recebeu 10 veículos');
    expect(summary).toContain('concluiu 8');
    expect(summary).toContain('6 ficaram no prazo');
    expect(summary).toContain('tempo médio de lavagem');
  });

  it('descreve o relatório de período com comparação', () => {
    const summary = buildExecutiveSummary(periodic);
    expect(summary).toContain('de 2026-10-12 a 2026-10-18');
    expect(summary).toContain('pontualidade foi de 85.7%');
    expect(summary).toContain('variação de 16.7%');
    expect(summary).toContain('30 entregas no prazo');
  });

  it('sinaliza indicadores não calculados', () => {
    const summary = buildExecutiveSummary({
      ...daily,
      onTime: null,
      late: null,
      avgWashMinutes: null,
    });
    expect(summary).toContain('não calculado (amostra insuficiente)');
    expect(summary).not.toContain('tempo médio');
  });
});
