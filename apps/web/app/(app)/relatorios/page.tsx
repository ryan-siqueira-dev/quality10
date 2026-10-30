import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  DownloadIcon,
  TriangleAlertIcon,
} from 'lucide-react';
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
import { formatDayKey, formatMonthKey, formatMinutesTotal } from '@/lib/format';
import {
  DailySeriesChart,
  DelayDistributionChart,
  PunctualityLineChart,
  type DailyPointView,
  type DelayPointView,
  type PunctualityPointView,
} from '@/components/reports/report-charts';
import { PeriodTabs, type PeriodTabItem } from '@/components/reports/period-tabs';
import { PageHeader } from '@/components/page-header';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { buttonVariants } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { cn } from 'cn';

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

function Panel({
  title,
  description,
  bodyClassName,
  children,
}: {
  title: string;
  description?: string;
  bodyClassName?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="flex flex-col rounded-md border border-border bg-card shadow-[var(--shadow-resting)]">
      <header className="flex flex-col gap-0.5 border-b border-border px-4 py-2.5">
        <h2 className="text-base font-semibold text-fg-default">{title}</h2>
        {description ? <p className="text-xs text-fg-muted">{description}</p> : null}
      </header>
      <div className={cn('px-4 py-3', bodyClassName)}>{children}</div>
    </section>
  );
}

function Kpi({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-0.5 border-t border-l border-border bg-card px-4 py-3">
      <span className="text-xs text-fg-muted">{label}</span>
      <span className="text-2xl font-semibold text-fg-default">{value}</span>
    </div>
  );
}

function KpiGrid({ columns, children }: { columns: string; children: React.ReactNode }) {
  return (
    <div className={cn('-ml-px -mt-px grid grid-cols-1 overflow-hidden sm:grid-cols-3', columns)}>
      {children}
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

  const periodItems: PeriodTabItem[] = (Object.keys(PERIOD_LABELS) as ReportPeriod[]).map((key) => ({
    value: key,
    label: PERIOD_LABELS[key],
    href: periodHref(key, anchorKey),
  }));

  return (
    <>
        <PageHeader
          title="Relatórios"
          actions={
            <>
              <a
                href={`/api/export/csv?period=${period}&anchor=${anchorKey}`}
                className={buttonVariants({ variant: 'outline', size: 'sm' })}
              >
                <DownloadIcon />
                Exportar CSV
              </a>
              <a
                href={`/api/export/pdf?period=${period}&anchor=${anchorKey}`}
                className={buttonVariants({ variant: 'outline', size: 'sm' })}
              >
                <DownloadIcon />
                Exportar PDF
              </a>
            </>
          }
        />

        <PeriodTabs items={periodItems} value={period} />

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={periodHref(period, dayKey(prev, tz))}
            className={buttonVariants({ variant: 'outline', size: 'sm' })}
          >
            <ChevronLeftIcon />
            Anterior
          </Link>
          <span className="text-sm font-semibold text-fg-default">{periodTitle}</span>
          <Link
            href={periodHref(period, dayKey(next, tz))}
            className={buttonVariants({ variant: 'outline', size: 'sm' })}
          >
            Próximo
            <ChevronRightIcon />
          </Link>
          <Link
            href={periodHref(period, todayKey)}
            className={buttonVariants({ variant: 'ghost', size: 'sm' })}
          >
            Hoje
          </Link>
          {period === 'monthly' || period === 'semester' ? (
            <span className="text-xs text-fg-muted">
              {formatMonthKey(periodic ? periodic.start.slice(0, 7) : '')}
            </span>
          ) : null}
        </div>

        {warnings.length > 0 ? (
          <Alert variant="warning">
            <TriangleAlertIcon />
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
          <Panel title="Indicadores" description={periodTitle}>
            <div className="-mx-4 -my-3">
              <KpiGrid columns="lg:grid-cols-7">
                <Kpi label="Recebidos" value={String(daily.received)} />
                <Kpi label="Concluídos" value={String(daily.completed)} />
                <Kpi label="Pendentes" value={String(daily.pending)} />
                <Kpi label="Média por hora" value={daily.avgPerHour === null ? '—' : String(daily.avgPerHour)} />
                <Kpi label="No prazo" value={daily.onTime === null ? '—' : String(daily.onTime)} />
                <Kpi label="Atrasados" value={daily.late === null ? '—' : String(daily.late)} />
                <Kpi
                  label="Tempo médio de lavagem"
                  value={daily.avgWashMinutes === null ? '—' : formatMinutesTotal(daily.avgWashMinutes)}
                />
              </KpiGrid>
            </div>
          </Panel>
        ) : null}

        {periodic ? (
          <>
            <Panel title="Indicadores" description={periodTitle}>
              <div className="-mx-4 -my-3">
                <KpiGrid columns="lg:grid-cols-5">
                  <Kpi label="Recebidos" value={String(periodic.totalReceived)} />
                  <Kpi label="Concluídos" value={String(periodic.totalCompleted)} />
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
                </KpiGrid>
              </div>
            </Panel>

            {dailyPoints.length > 0 ? (
              <Panel
                title="Volume diário"
                description="Veículos recebidos e concluídos por dia do período."
              >
                <DailySeriesChart points={dailyPoints} />
              </Panel>
            ) : null}

            {punctualityPoints.length > 0 ? (
              <Panel
                title="Evolução da pontualidade"
                description="Percentual de entregas no prazo por mês."
              >
                <PunctualityLineChart points={punctualityPoints} />
              </Panel>
            ) : null}

            {delayPoints(periodic).length > 0 ? (
              <Panel
                title="Distribuição de atrasos"
                description="Faixas de atraso sobre as entregas concluídas."
              >
                <DelayDistributionChart points={delayPoints(periodic)} />
              </Panel>
            ) : null}

            {dailyPoints.length > 0 ? (
              <Panel
                title="Série diária"
                description="Detalhamento diário de recebidos e concluídos."
                bodyClassName="px-0 py-0"
              >
                <Table>
                  <TableHeader className="sr-only sm:not-sr-only">
                    <TableRow>
                      <TableHead className="px-4">Data</TableHead>
                      <TableHead className="px-4 text-right">Recebidos</TableHead>
                      <TableHead className="px-4 text-right">Concluídos</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {dailyPoints.map((point) => (
                      <TableRow key={point.date} className="block py-2 sm:table-row sm:py-0">
                        <TableCell className="flex justify-between px-4 text-fg-default sm:table-cell">
                          <span className="text-fg-muted sm:hidden">Data</span>
                          {formatDayKey(point.date)}
                        </TableCell>
                        <TableCell className="flex justify-between px-4 text-fg-default sm:table-cell sm:text-right">
                          <span className="text-fg-muted sm:hidden">Recebidos</span>
                          {point.received}
                        </TableCell>
                        <TableCell className="flex justify-between px-4 text-fg-default sm:table-cell sm:text-right">
                          <span className="text-fg-muted sm:hidden">Concluídos</span>
                          {point.completed}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </Panel>
            ) : null}

            <Panel title="Comparação com o período anterior">
              <div className="-mx-4 -my-3">
                <KpiGrid columns="lg:grid-cols-3">
                  <Kpi label="Concluídos no período" value={String(periodic.totalCompleted)} />
                  <Kpi
                    label="Concluídos no período anterior"
                    value={String(periodic.previousTotalCompleted)}
                  />
                  <Kpi
                    label="Evolução"
                    value={
                      periodic.evolutionPercent === null
                        ? '—'
                        : `${periodic.evolutionPercent.toFixed(1)}%`
                    }
                  />
                </KpiGrid>
              </div>
            </Panel>
          </>
        ) : null}
    </>
  );
}
