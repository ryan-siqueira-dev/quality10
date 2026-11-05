import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import type { BusinessSettings } from '@quality10/shared';
import { addDays, startOfDayTz } from '@/lib/shared';
import { createClient } from '@/lib/supabase/server';
import { getSessionUser } from '@/lib/auth';
import { parseQueueFilters, parseQueueSort, type SearchParamsRecord } from '@/lib/queue';
import { loadBusinessSettings } from '@/lib/header';
import { PageHeader } from '@/components/page-header';
import { ShowroomButton } from '@/components/showroom-button';
import { DayCards, type DayCounts } from '@/components/day-cards';
import { QueueFilters } from '@/components/queue-filters';
import { VehicleAutoRefresh } from '@/components/vehicle-auto-refresh';
import { QueueSection } from '@/components/queue-section';
import { InterpretationReviewSection } from '@/components/interpretation-review-section';
import { QueueSkeleton } from '@/components/queue-skeleton';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Suspense } from 'react';

export const metadata: Metadata = {
  title: 'Operação — Quality 10',
};

async function loadCounts(
  supabase: Awaited<ReturnType<typeof createClient>>,
  settings: BusinessSettings,
): Promise<DayCounts> {
  const now = new Date();
  const dayStart = startOfDayTz(now, settings.timezone);
  const dayEnd = addDays(dayStart, 1);
  const nearEnd = new Date(now.getTime() + settings.deliveryWarningMinutes * 60_000);

  const [receivedToday, waiting, completedToday, nearDelivery, late] = await Promise.all([
    supabase
      .from('vehicles')
      .select('id', { count: 'exact', head: true })
      .gte('received_at', dayStart.toISOString())
      .lt('received_at', dayEnd.toISOString()),
    supabase.from('vehicles').select('id', { count: 'exact', head: true }).in('status', ['waiting', 'washing']),
    supabase
      .from('vehicles')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'ready')
      .gte('completed_at', dayStart.toISOString())
      .lt('completed_at', dayEnd.toISOString()),
    supabase
      .from('vehicles')
      .select('id', { count: 'exact', head: true })
      .neq('status', 'ready')
      .not('predicted_delivery_at', 'is', null)
      .gte('predicted_delivery_at', now.toISOString())
      .lte('predicted_delivery_at', nearEnd.toISOString()),
    supabase
      .from('vehicles')
      .select('id', { count: 'exact', head: true })
      .neq('status', 'ready')
      .not('predicted_delivery_at', 'is', null)
      .lt('predicted_delivery_at', now.toISOString()),
  ]);

  return {
    receivedToday: receivedToday.count ?? 0,
    waiting: waiting.count ?? 0,
    completedToday: completedToday.count ?? 0,
    nearDelivery: nearDelivery.count ?? 0,
    late: late.count ?? 0,
  };
}

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<SearchParamsRecord>;
}) {
  const params = await searchParams;
  const supabase = await createClient();
  const user = await getSessionUser(supabase);
  if (!user) redirect('/login');

  const settings = await loadBusinessSettings();
  const [counts, showroom] = await Promise.all([
    loadCounts(supabase, settings),
    supabase.rpc('showroom_pending'),
  ]);
  const filters = parseQueueFilters(params);
  const sort = parseQueueSort(params.sort);
  const denied = params.msg === 'acesso-negado';

  return (
    <>
        <VehicleAutoRefresh realtime />
        <PageHeader
          title="Operação"
          description="Acompanhe os recebimentos, lavagens e entregas do dia."
        />
        {denied ? (
          <Alert variant="destructive">
            <AlertTitle>Acesso negado</AlertTitle>
            <AlertDescription>
              Você não tem permissão para acessar essa página. Fale com um administrador.
            </AlertDescription>
          </Alert>
        ) : null}
        {showroom.error ? (
          <Alert variant="destructive">
            <AlertTitle>Não foi possível verificar o showroom</AlertTitle>
            <AlertDescription>Atualize a página para tentar novamente.</AlertDescription>
          </Alert>
        ) : showroom.data ? <ShowroomButton /> : null}
        <section aria-label="Resumo do dia">
          <DayCards counts={counts} warningMinutes={settings.deliveryWarningMinutes} />
        </section>
        <InterpretationReviewSection timezone={settings.timezone} />
        <section className="flex flex-col gap-3" aria-labelledby="fila-veiculos">
          <h2 id="fila-veiculos" className="text-base font-semibold text-fg-default">
            Fila de veículos
          </h2>
          <QueueFilters initialFilters={filters} initialSort={sort} />
          <Suspense key={JSON.stringify([filters, sort])} fallback={<QueueSkeleton />}>
            <QueueSection filters={filters} settings={settings} sort={sort} />
          </Suspense>
        </section>
    </>
  );
}
