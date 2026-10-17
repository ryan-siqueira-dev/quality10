import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import type { BusinessSettings, ConnectionStatus, UserRole, WhatsAppMode } from '@quality10/shared';
import { DEFAULT_BUSINESS_SETTINGS, addDays, startOfDayTz } from '@/lib/shared';
import { createClient } from '@/lib/supabase/server';
import { getProfile, getSessionUser } from '@/lib/auth';
import { mapBusinessSettings, mapConnectionState } from '@/lib/mappers';
import type { BusinessSettingsRow, ConnectionStateRow } from '@/lib/db-types';
import { parseQueueFilters, type SearchParamsRecord } from '@/lib/queue';
import { AppHeader } from '@/components/app-header';
import { DayCards, type DayCounts } from '@/components/day-cards';
import { QueueFilters } from '@/components/queue-filters';
import { QueueSection } from '@/components/queue-section';
import { QueueSkeleton } from '@/components/queue-skeleton';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Suspense } from 'react';

export const metadata: Metadata = {
  title: 'Operação — Quality 10',
};

interface HeaderData {
  businessName: string;
  userEmail: string;
  userRole: UserRole;
  connectionStatus: ConnectionStatus;
  whatsappMode: WhatsAppMode;
  settings: BusinessSettings;
}

async function loadHeader(supabase: Awaited<ReturnType<typeof createClient>>, userId: string): Promise<HeaderData> {
  const [profileResult, settingsResult, connectionResult] = await Promise.all([
    getProfile(supabase, userId),
    supabase.from('business_settings').select('*').returns<BusinessSettingsRow[]>(),
    supabase.from('whatsapp_connection_state').select('*').returns<ConnectionStateRow[]>(),
  ]);
  const settings = settingsResult.data?.[0]
    ? mapBusinessSettings(settingsResult.data[0])
    : DEFAULT_BUSINESS_SETTINGS;
  const connection = connectionResult.data?.[0]
    ? mapConnectionState(connectionResult.data[0])
    : null;

  return {
    businessName: settings.businessName,
    userEmail: profileResult?.email ?? '',
    userRole: profileResult?.role ?? 'operator',
    connectionStatus: connection?.status ?? 'disconnected',
    whatsappMode: connection?.mode ?? settings.whatsappMode,
    settings,
  };
}

async function loadCounts(
  supabase: Awaited<ReturnType<typeof createClient>>,
  settings: BusinessSettings,
): Promise<DayCounts> {
  const now = new Date();
  const dayStart = startOfDayTz(now, settings.timezone);
  const dayEnd = addDays(dayStart, 1);
  const nearEnd = new Date(now.getTime() + settings.deliveryWarningMinutes * 60_000);

  const [receivedToday, waiting, washing, completedToday, nearDelivery, late] = await Promise.all([
    supabase
      .from('vehicles')
      .select('id', { count: 'exact', head: true })
      .gte('received_at', dayStart.toISOString())
      .lt('received_at', dayEnd.toISOString()),
    supabase.from('vehicles').select('id', { count: 'exact', head: true }).eq('status', 'waiting'),
    supabase.from('vehicles').select('id', { count: 'exact', head: true }).eq('status', 'washing'),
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
    washing: washing.count ?? 0,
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

  const header = await loadHeader(supabase, user.id);
  const counts = await loadCounts(supabase, header.settings);
  const filters = parseQueueFilters(params);
  const denied = params.msg === 'acesso-negado';

  return (
    <div className="min-h-svh bg-muted">
      <AppHeader
        businessName={header.businessName}
        userEmail={header.userEmail}
        userRole={header.userRole}
        connectionStatus={header.connectionStatus}
        whatsappMode={header.whatsappMode}
      />
      <main className="mx-auto flex max-w-6xl flex-col gap-4 p-4">
        {denied ? (
          <Alert variant="destructive">
            <AlertTitle>Acesso negado</AlertTitle>
            <AlertDescription>
              Você não tem permissão para acessar essa página. Fale com um administrador.
            </AlertDescription>
          </Alert>
        ) : null}

        <section className="flex flex-col gap-2">
          <h2 className="text-base font-semibold">Operação do dia</h2>
          <DayCards counts={counts} warningMinutes={header.settings.deliveryWarningMinutes} />
        </section>

        <section className="flex flex-col gap-3">
          <h2 className="text-base font-semibold">Fila de veículos</h2>
          <QueueFilters initialFilters={filters} />
          <Suspense key={JSON.stringify(filters)} fallback={<QueueSkeleton />}>
            <QueueSection filters={filters} settings={header.settings} />
          </Suspense>
        </section>
      </main>
    </div>
  );
}
