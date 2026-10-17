import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import type { PeriodReport } from '@quality10/shared';
import {
  addDays,
  dayKey,
  monthStartFromParts,
  zonedDateParts,
} from '@/lib/shared';
import { createClient } from '@/lib/supabase/server';
import { getSessionUser } from '@/lib/auth';
import {
  isDailyReport,
  loadBusinessSettings,
  loadReport,
  parseAnchor,
  parseReportPeriod,
  type ReportPeriod,
} from '@/lib/report-data';
import type { SearchParamsRecord } from '@/lib/queue';
import { formatMonthKey, formatMinutesTotal } from '@/lib/format';
import {
  DailySeriesChart,
  DelayDistributionChart,
  PunctualityLineChart,
  type DailyPointView,
  type DelayPointView,
  type PunctualityPointView,
} from '@/components/reports/report-charts';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

export const metadata: Metadata = {
  title: 'Relatórios — Quality 10',
};

const PERIOD_LABELS: Record<ReportPeriod, string> = {
  daily: 'Diário',
  weekly: 'Semanal',
  monthly: 'Mensal',
  semester: 'Semestral',
};

function shiftAnchor(period: ReportPeriod, anchor: Date, timezone: string, direction: -1 | 1): Date {
  if (period === 'daily') return addDays(anchor, direction);
  if (period === 'weekly') return addDays(anchor, 7 * direction);
  const parts = zonedDateParts(anchor, timezone);
  const step = period === 'monthly' ? 1 : 6;
  return monthStartFromParts(parts.year, parts.month - 1 + step * direction, timezone);
}

function periodHref(period: ReportPeriod, anchorKey: string): string {
  return `/relatorios?period=${period}&anchor=${anchorKey}`;
}

function percent(value: number | null): string {
  return value === null ? '—' : `${value.toFixed(1)}%`;
}

function Kpi({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border bg-card p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-xl font-semibold">{value}</p>
    </div>
  );
}

function delayPoints(report: PeriodReport): DelayPointView[] {
  const dist = report.delayDistribution;
  if (!dist) return [];
  return [
    { label: 'Adiantado', value: dist.early },
    { label: 'No horário', value: dist.onTime },
    { label: 'Atraso até 30min', value: dist.lateUpTo30 },
    { label: 'Atraso 30–60min', value: dist.lateUpTo60 },
    { label: 'Atraso > 60min', value: dist.lateOver60 },
  ];
}

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParamsRecord>;
}) {
  const params = await searchParams;
  const supabase = await createClient();
  const user = await getSessionUser(supabase);
  if (!user) redirect('/login');

  const period = parseReportPeriod(typeof params.period === 'string' ? params.period : undefined);
  const anchorRaw = typeof params.anchor === 'string' ? params.anchor : undefined;
  const settings = await loadBusinessSettings(supabase);
  const anchor = parseAnchor(anchorRaw, settings.timezone);
  const loaded = await loadReport(supabase, period, anchor, settings);
  const tz = loaded.settings.timezone;
  const anchorKey = dayKey(loaded.anchor, tz);
  const prev = shiftAnchor(period, loaded.anchor, tz, -1);
  const next = shiftAnchor(period, loaded.anchor, tz, 1);
  const todayKey = dayKey(new Date(), tz);

  const report = loaded.report;
  const daily = isDailyReport(report) ? report : null;
  const periodic = isDailyReport(report) ? null : report;

  const periodTitle = isDailyReport(report)
    ? `Dia ${report.date}`
    : `${report.start} a ${report.end}`;

  const dailyPoints: DailyPointView[] = periodic ? periodic.dailySeries : [];
  const punctualityPoints: PunctualityPointView[] =
    periodic?.punctualityByMonth ?? [];
  const warnings = report.sampleWarnings;

  return (
    <div className="min-h-svh bg-muted">
      <header className="border-b bg-background">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h1 className="text-lg font-semibold">Relatórios</h1>
            <div className="flex flex-wrap gap-2">
              <a
                href={`/api/export/csv?period=${period}&anchor=${anchorKey}`}
                className={buttonVariants({ variant: 'outline', size: 'sm' })}
              >
                Exportar CSV
              </a>
              <a
                href={`/api/export/pdf?period=${period}&anchor=${anchorKey}`}
                className={buttonVariants({ variant: 'outline', size: 'sm' })}
              >
                Exportar PDF
              </a>
            </div>
          </div>
          <nav className="flex flex-wrap gap-1">
            {(Object.keys(PERIOD_LABELS) as ReportPeriod[]).map((key) => (
              <Link
                key={key}
                href={periodHref(key, anchorKey)}
                className={`rounded-md px-3 py-1.5 text-sm ${
                  key === period
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                }`}
              >
                {PERIOD_LABELS[key]}
              </Link>
            ))}
          </nav>
        </div>
      </header>

      <main className="mx-auto flex max-w-6xl flex-col gap-4 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={periodHref(period, dayKey(prev, tz))}
            className={buttonVariants({ variant: 'outline', size: 'sm' })}
          >
            ← Anterior
          </Link>
          <Badge variant="secondary">{periodTitle}</Badge>
          <Link
            href={periodHref(period, dayKey(next, tz))}
            className={buttonVariants({ variant: 'outline', size: 'sm' })}
          >
            Próximo →
          </Link>
          <Link
            href={periodHref(period, todayKey)}
            className={buttonVariants({ variant: 'ghost', size: 'sm' })}
          >
            Hoje
          </Link>
          {period === 'monthly' || period === 'semester' ? (
            <span className="text-xs text-muted-foreground">
              {formatMonthKey(periodic ? periodic.start.slice(0, 7) : '')}
            </span>
          ) : null}
        </div>

        {warnings.length > 0 ? (
          <Alert>
            <AlertTitle>Atenção à amostra</AlertTitle>
            <AlertDescription>
              <ul className="list-disc ps-4">
                {warnings.map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            </AlertDescription>
          </Alert>
        ) : null}

        {daily ? (
          <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-7">
            <Kpi label="Recebidos" value={String(daily.received)} />
            <Kpi label="Concluídos" value={String(daily.completed)} />
            <Kpi label="Concluídos sem hora" value={String(daily.completedNoTimestamp)} />
            <Kpi label="Pendentes" value={String(daily.pending)} />
            <Kpi label="Média por hora" value={daily.avgPerHour === null ? '—' : String(daily.avgPerHour)} />
            <Kpi label="No prazo" value={daily.onTime === null ? '—' : String(daily.onTime)} />
            <Kpi label="Atrasados" value={daily.late === null ? '—' : String(daily.late)} />
            <Kpi
              label="Tempo médio de lavagem"
              value={daily.avgWashMinutes === null ? '—' : formatMinutesTotal(daily.avgWashMinutes)}
            />
          </section>
        ) : null}

        {periodic ? (
          <>
            <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              <Kpi label="Recebidos" value={String(periodic.totalReceived)} />
              <Kpi label="Concluídos" value={String(periodic.totalCompleted)} />
              <Kpi label="Concluídos sem hora" value={String(periodic.completedNoTimestamp)} />
              <Kpi
                label="Média por dia trabalhado"
                value={periodic.avgPerWorkedDay === null ? '—' : String(periodic.avgPerWorkedDay)}
              />
              <Kpi label="Dias trabalhados" value={String(periodic.workedDays)} />
              <Kpi label="No prazo" value={periodic.onTime === null ? '—' : String(periodic.onTime)} />
              <Kpi label="Atrasados" value={periodic.late === null ? '—' : String(periodic.late)} />
              <Kpi label="Pontualidade" value={percent(periodic.punctualityRate)} />
              <Kpi
                label="Tempo médio de lavagem"
                value={periodic.avgWashMinutes === null ? '—' : formatMinutesTotal(periodic.avgWashMinutes)}
              />
              <Kpi
                label="Evolução vs anterior"
                value={periodic.evolutionPercent === null ? '—' : `${periodic.evolutionPercent.toFixed(1)}%`}
              />
            </section>

            {dailyPoints.length > 0 ? (
              <Card>
                <CardHeader>
                  <CardTitle>Volume diário</CardTitle>
                </CardHeader>
                <CardContent>
                  <DailySeriesChart points={dailyPoints} />
                </CardContent>
              </Card>
            ) : null}

            {punctualityPoints.length > 0 ? (
              <Card>
                <CardHeader>
                  <CardTitle>Evolução da pontualidade</CardTitle>
                </CardHeader>
                <CardContent>
                  <PunctualityLineChart points={punctualityPoints} />
                </CardContent>
              </Card>
            ) : null}

            {delayPoints(periodic).length > 0 ? (
              <Card>
                <CardHeader>
                  <CardTitle>Distribuição de atrasos</CardTitle>
                </CardHeader>
                <CardContent>
                  <DelayDistributionChart points={delayPoints(periodic)} />
                </CardContent>
              </Card>
            ) : null}

            <Card>
              <CardHeader>
                <CardTitle>Comparação com o período anterior</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-wrap gap-6 text-sm">
                <p>Concluídos no período: {periodic.totalCompleted}</p>
                <p>Concluídos no período anterior: {periodic.previousTotalCompleted}</p>
                <p>
                  Evolução:{' '}
                  {periodic.evolutionPercent === null
                    ? '—'
                    : `${periodic.evolutionPercent.toFixed(1)}%`}
                </p>
              </CardContent>
            </Card>
          </>
        ) : null}
      </main>
    </div>
  );
}
