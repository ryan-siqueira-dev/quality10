import type { DailyReport, PeriodReport } from '@quality10/shared';
import { isDailyReport } from '@/lib/report-data';
import { formatMinutesTotal } from '@/lib/format';

function num(value: number | null): string {
  return value === null ? 'não calculado (amostra insuficiente)' : String(value);
}

export function buildExecutiveSummary(report: DailyReport | PeriodReport): string {
  if (isDailyReport(report)) {
    const parts = [
      `Em ${report.date}, a lavação recebeu ${report.received} veículos e concluiu ${report.completed} (${report.completedNoTimestamp} sem horário de conclusão registrado).`,
      `Permaneceram pendentes ${report.pending} veículos do dia.`,
      `Das conclusões com horário, ${num(report.onTime)} ficaram no prazo e ${num(report.late)} atrasaram.`,
    ];
    if (report.avgWashMinutes !== null) {
      parts.push(`O tempo médio de lavagem foi de ${formatMinutesTotal(report.avgWashMinutes)}.`);
    }
    if (report.avgPerHour !== null) {
      parts.push(`A média foi de ${report.avgPerHour} veículos concluídos por hora de trabalho.`);
    }
    return parts.join(' ');
  }

  const parts = [
    `No período de ${report.start} a ${report.end}, foram recebidos ${report.totalReceived} veículos e concluídos ${report.totalCompleted} (${report.completedNoTimestamp} sem horário de conclusão registrado).`,
    `A média foi de ${num(report.avgPerWorkedDay)} conclusões por dia trabalhado, considerando ${report.workedDays} dias úteis.`,
    `A pontualidade foi de ${report.punctualityRate === null ? 'não calculada (amostra insuficiente)' : `${report.punctualityRate}%`}, com ${num(report.onTime)} entregas no prazo e ${num(report.late)} atrasadas.`,
  ];
  if (report.avgWashMinutes !== null) {
    parts.push(`O tempo médio de lavagem foi de ${formatMinutesTotal(report.avgWashMinutes)}.`);
  }
  parts.push(
    `O período anterior registrou ${report.previousTotalCompleted} conclusões, resultando em variação de ${report.evolutionPercent === null ? 'não calculada' : `${report.evolutionPercent}%`}.`,
  );
  return parts.join(' ');
}
