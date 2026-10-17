import type { NextRequest } from 'next/server';
import { dayKey, reportQuerySchema } from '@/lib/shared';
import { createClient } from '@/lib/supabase/server';
import { getSessionUser } from '@/lib/auth';
import {
  isDailyReport,
  loadBusinessSettings,
  loadReport,
  parseAnchor,
  parseReportPeriod,
} from '@/lib/report-data';
import { buildExecutiveSummary } from '@/lib/report-summary';
import { formatDateTime, formatMinutesTotal } from '@/lib/format';
import {
  renderReportPdf,
  type PdfBar,
  type PdfKpi,
  type PdfTableRow,
  type ReportPdfModel,
} from '@/app/api/export/pdf/document';

const PERIOD_TITLES = {
  daily: 'Diário',
  weekly: 'Semanal',
  monthly: 'Mensal',
  semester: 'Semestral',
} as const;

function unauthorized() {
  return new Response(JSON.stringify({ error: 'Não autenticado' }), {
    status: 401,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function badRequest(message: string) {
  return new Response(JSON.stringify({ error: message }), {
    status: 400,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

export async function GET(request: NextRequest) {
  const supabase = await createClient();
  const user = await getSessionUser(supabase);
  if (!user) return unauthorized();

  const query = request.nextUrl.searchParams;
  const parsed = reportQuerySchema.safeParse({
    period: query.get('period') ?? undefined,
    anchor: query.get('anchor') ?? undefined,
  });
  if (!parsed.success) return badRequest('Parâmetros de relatório inválidos');

  const settings = await loadBusinessSettings(supabase);
  const period = parseReportPeriod(parsed.data.period);
  const anchor = parseAnchor(parsed.data.anchor, settings.timezone);
  const loaded = await loadReport(supabase, period, anchor);
  const anchorKey = dayKey(loaded.anchor, loaded.settings.timezone);
  const report = loaded.report;
  const daily = isDailyReport(report) ? report : null;
  const periodic = isDailyReport(report) ? null : report;

  const kpis: PdfKpi[] = daily
    ? [
        { label: 'Recebidos', value: String(daily.received) },
        { label: 'Concluídos', value: String(daily.completed) },
        { label: 'Concluídos sem hora', value: String(daily.completedNoTimestamp) },
        { label: 'Pendentes', value: String(daily.pending) },
        {
          label: 'Média por hora',
          value: daily.avgPerHour === null ? '—' : String(daily.avgPerHour),
        },
        { label: 'No prazo', value: daily.onTime === null ? '—' : String(daily.onTime) },
        { label: 'Atrasados', value: daily.late === null ? '—' : String(daily.late) },
        {
          label: 'Tempo médio de lavagem',
          value: daily.avgWashMinutes === null ? '—' : formatMinutesTotal(daily.avgWashMinutes),
        },
      ]
    : periodic
      ? [
          { label: 'Recebidos', value: String(periodic.totalReceived) },
          { label: 'Concluídos', value: String(periodic.totalCompleted) },
          { label: 'Concluídos sem hora', value: String(periodic.completedNoTimestamp) },
          {
            label: 'Média por dia trabalhado',
            value: periodic.avgPerWorkedDay === null ? '—' : String(periodic.avgPerWorkedDay),
          },
          { label: 'Dias trabalhados', value: String(periodic.workedDays) },
          { label: 'No prazo', value: periodic.onTime === null ? '—' : String(periodic.onTime) },
          { label: 'Atrasados', value: periodic.late === null ? '—' : String(periodic.late) },
          {
            label: 'Pontualidade',
            value: periodic.punctualityRate === null ? '—' : `${periodic.punctualityRate}%`,
          },
          {
            label: 'Tempo médio de lavagem',
            value:
              periodic.avgWashMinutes === null
                ? '—'
                : formatMinutesTotal(periodic.avgWashMinutes),
          },
        ]
      : [];

  const rows: PdfTableRow[] = periodic ? periodic.dailySeries : [];
  const bars: PdfBar[] = rows.map((row) => ({ label: row.date, value: row.completed }));
  const comparisons: PdfKpi[] = periodic
    ? [
        { label: 'Concluídos no período', value: String(periodic.totalCompleted) },
        { label: 'Concluídos no anterior', value: String(periodic.previousTotalCompleted) },
        {
          label: 'Evolução',
          value:
            periodic.evolutionPercent === null ? '—' : `${periodic.evolutionPercent.toFixed(1)}%`,
        },
      ]
    : [];

  const periodTitle = isDailyReport(report)
    ? `Relatório ${PERIOD_TITLES[period]} — dia ${report.date}`
    : `Relatório ${PERIOD_TITLES[period]} — de ${report.start} a ${report.end}`;

  const model: ReportPdfModel = {
    businessName: loaded.settings.businessName,
    periodTitle,
    generatedAt: `${formatDateTime(new Date(), loaded.settings.timezone)} (${loaded.settings.timezone})`,
    summary: buildExecutiveSummary(report),
    kpis,
    rows,
    bars,
    comparisons,
    warnings: report.sampleWarnings,
  };

  const pdf = await renderReportPdf(model);
  return new Response(pdf, {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="relatorio-${period}-${anchorKey}.pdf"`,
    },
  });
}
