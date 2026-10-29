import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import {
  ActivityIcon,
  ArrowLeftIcon,
  ArrowRightLeftIcon,
  ImageIcon,
  MessageSquareIcon,
  PencilIcon,
  RefreshCwIcon,
  type LucideIcon,
} from 'lucide-react';
import type { RelationKind, VehicleEvent, WhatsAppMessage } from '@quality10/shared';
import { DEFAULT_BUSINESS_SETTINGS, formatPlate, minutesBetween } from '@/lib/shared';
import { createClient } from '@/lib/supabase/server';
import { getProfile, getSessionUser, isAdmin } from '@/lib/auth';
import { mapBusinessSettings, mapEmployee, mapOutboxItem, mapVehicle, mapVehicleEvent, mapWhatsAppMessage } from '@/lib/mappers';
import type {
  BusinessSettingsRow,
  EmployeeRow,
  OutboxRow,
  VehicleEventRow,
  VehicleMessageRow,
  VehicleRow,
} from '@/lib/db-types';
import {
  eventLabel,
  formatDateTime,
  formatMinutesTotal,
  messageKindLabel,
  plateKindLabel,
  plateStatusLabel,
  relationLabel,
  truncate,
  vehicleIdentifier,
} from '@/lib/format';
import { Badge } from '@/components/ui/badge';
import { PageHeader } from '@/components/page-header';
import { StatusDot } from '@/components/status-dot';
import { DeleteVehicleButton } from '@/components/vehicle/delete-vehicle-button';
import { DetailsForm } from '@/components/vehicle/details-form';
import { OutboxPanel, type OutboxView } from '@/components/vehicle/outbox-panel';
import { PlateForm } from '@/components/vehicle/plate-form';
import { VinForm } from '@/components/vehicle/vin-form';
import { StatusActions } from '@/components/vehicle/status-actions';
import { cn } from 'cn';

export const metadata: Metadata = {
  title: 'Veículo — Quality 10',
};

function sendStatusLabel(value: string | null): string {
  switch (value) {
    case 'pending':
      return 'Aguardando envio';
    case 'sent':
      return 'Enviado';
    case 'not_needed':
      return 'Envio não necessário';
    case 'failed':
      return 'Falhou';
    default:
      return value ?? '—';
  }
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

function MetaRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5 border-t border-border px-4 py-2.5 first:border-t-0">
      <dt className="text-xs font-semibold text-fg-muted">{label}</dt>
      <dd className="text-sm text-fg-default">{children}</dd>
    </div>
  );
}

const EVENT_TONE: Record<string, string> = {
  status_changed: 'bg-accent-subtle text-accent-fg',
  plate_corrected: 'bg-done-subtle text-done',
  vin_corrected: 'bg-done-subtle text-done',
  vehicle_list_updated: 'bg-accent-subtle text-accent-fg',
  send_retry_requested: 'bg-attention-subtle text-attention',
};

const EVENT_ICON: Record<string, LucideIcon> = {
  status_changed: ArrowRightLeftIcon,
  plate_corrected: PencilIcon,
  vin_corrected: PencilIcon,
  vehicle_list_updated: ArrowRightLeftIcon,
  send_retry_requested: RefreshCwIcon,
};

type MessageView = { relation: RelationKind; message: WhatsAppMessage };

type TimelineEntry =
  | { key: string; at: number; kind: 'event'; event: VehicleEvent }
  | { key: string; at: number; kind: 'message'; view: MessageView };

function buildTimeline(events: VehicleEvent[], messages: MessageView[]): TimelineEntry[] {
  const entries: TimelineEntry[] = [
    ...events.map((event) => ({
      key: `event-${event.id}`,
      at: event.createdAt.getTime(),
      kind: 'event' as const,
      event,
    })),
    ...messages.map((view) => ({
      key: `message-${view.message.id}`,
      at: view.message.messageTs.getTime(),
      kind: 'message' as const,
      view,
    })),
  ];
  return entries.sort((a, b) => a.at - b.at || a.key.localeCompare(b.key));
}

export default async function VehiclePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const supabase = await createClient();
  const user = await getSessionUser(supabase);
  if (!user) redirect('/login');
  const profile = await getProfile(supabase, user.id);

  const [vehicleResult, settingsResult] = await Promise.all([
    supabase.from('vehicles').select('*').eq('id', id).returns<VehicleRow[]>(),
    supabase.from('business_settings').select('*').returns<BusinessSettingsRow[]>(),
  ]);
  const vehicleRow = vehicleResult.data?.[0];
  if (!vehicleRow) notFound();
  const vehicle = mapVehicle(vehicleRow);
  const settings = settingsResult.data?.[0]
    ? mapBusinessSettings(settingsResult.data[0])
    : DEFAULT_BUSINESS_SETTINGS;

  const [employeesResult, outboxResult, eventsResult, messagesResult, photoResult] =
    await Promise.all([
      supabase
        .from('employees')
        .select('*')
        .eq('active', true)
        .order('name')
        .returns<EmployeeRow[]>(),
      supabase
        .from('whatsapp_outbox')
        .select('*')
        .eq('vehicle_id', id)
        .order('requested_at', { ascending: false })
        .returns<OutboxRow[]>(),
      supabase
        .from('vehicle_events')
        .select('*')
        .eq('vehicle_id', id)
        .order('created_at', { ascending: true })
        .returns<VehicleEventRow[]>(),
      supabase
        .from('vehicle_messages')
        .select('relation, whatsapp_messages(*)')
        .eq('vehicle_id', id)
        .returns<VehicleMessageRow[]>(),
      vehicle.photoPath
        ? supabase.storage.from('vehicle-photos').createSignedUrl(vehicle.photoPath, 3600)
        : Promise.resolve({ data: null, error: null }),
    ]);

  const employees = (employeesResult.data ?? []).map(mapEmployee);
  const outboxItems: OutboxView[] = (outboxResult.data ?? []).map(mapOutboxItem).map((item) => ({
    id: item.id,
    status: item.status,
    attempts: item.attempts,
    maxAttempts: item.maxAttempts,
    lastError: item.lastError,
    body: item.body,
    requestedAt: item.requestedAt.toISOString(),
    sentAt: item.sentAt ? item.sentAt.toISOString() : null,
  }));
  const events = (eventsResult.data ?? []).map(mapVehicleEvent);
  const messageViews: MessageView[] = [];
  for (const link of messagesResult.data ?? []) {
    if (!link.whatsapp_messages) continue;
    messageViews.push({
      relation: link.relation,
      message: mapWhatsAppMessage(link.whatsapp_messages),
    });
  }

  const mediaPaths = messageViews
    .map((view) => view.message.mediaPath)
    .filter((path): path is string => typeof path === 'string' && path.length > 0);
  const mediaUrls = new Map<string, string>();
  if (mediaPaths.length > 0) {
    const { data: signed } = await supabase.storage
      .from('vehicle-photos')
      .createSignedUrls(mediaPaths, 3600);
    mediaPaths.forEach((path, index) => {
      const url = signed?.[index]?.signedUrl;
      if (url) mediaUrls.set(path, url);
    });
  }

  const photoUrl = photoResult.data?.signedUrl ?? null;
  const timeline = buildTimeline(events, messageViews);
  const washMinutes =
    vehicle.washingStartedAt && vehicle.completedAt
      ? formatMinutesTotal(minutesBetween(vehicle.washingStartedAt, vehicle.completedAt))
      : null;

  return (
    <>
        <Link
          href="/"
          className="inline-flex w-fit items-center gap-1 text-xs text-accent-fg hover:underline"
        >
          <ArrowLeftIcon className="size-3.5" />
          Voltar para a operação
        </Link>

        <PageHeader
          title={vehicleIdentifier(vehicle)}
          actions={
            <>
              <StatusDot status={vehicle.status} />
              {vehicle.needsReview ? (
                <Badge variant="attention">Placa: {plateStatusLabel(vehicle.plateStatus)}</Badge>
              ) : null}
              <span className="mx-1 h-4 w-px bg-border" aria-hidden />
              <StatusActions vehicleId={vehicle.id} status={vehicle.status} />
              {isAdmin(profile) ? (
                <>
                  <span className="mx-1 h-4 w-px bg-border" aria-hidden />
                  <DeleteVehicleButton vehicleId={vehicle.id} photoPath={vehicle.photoPath} />
                </>
              ) : null}
            </>
          }
        />

        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_296px]">
          <div className="flex min-w-0 flex-col gap-4">
            <Panel title="Foto">
              {photoUrl ? (
                <img
                  src={photoUrl}
                  alt="Foto do veículo"
                  className="w-full rounded-md border border-border object-contain"
                />
              ) : (
                <div className="flex h-48 items-center justify-center rounded-md border border-border bg-canvas-inset text-sm text-fg-muted">
                  Sem foto registrada
                </div>
              )}
            </Panel>

            <Panel title="Operação" description="Responsável, previsão de entrega e observações.">
              <DetailsForm
                vehicleId={vehicle.id}
                employees={employees.map((employee) => ({ id: employee.id, name: employee.name }))}
                initialEmployeeId={vehicle.employeeId}
                initialEmployeeName={vehicle.employeeName}
                initialPredictedDeliveryAt={
                  vehicle.predictedDeliveryAt ? vehicle.predictedDeliveryAt.toISOString() : ''
                }
                initialNotes={vehicle.notes ?? ''}
                timezone={settings.timezone}
              />
            </Panel>

            <Panel
              title="Conversa"
              description="Eventos e mensagens vinculadas em ordem cronológica"
              bodyClassName="px-4 py-4"
            >
              {timeline.length === 0 ? (
                <p className="text-sm text-fg-muted">Nenhum evento registrado.</p>
              ) : (
                <ol className="relative flex flex-col">
                  {timeline.map((entry, index) => {
                    const Icon =
                      entry.kind === 'event'
                        ? (EVENT_ICON[entry.event.type] ?? ActivityIcon)
                        : entry.view.message.kind === 'image'
                          ? ImageIcon
                          : MessageSquareIcon;
                    const thumbUrl =
                      entry.kind === 'message' && entry.view.message.mediaPath
                        ? mediaUrls.get(entry.view.message.mediaPath)
                        : undefined;
                    return (
                      <li key={entry.key} className="relative flex gap-3 pb-4 last:pb-0">
                        {index < timeline.length - 1 ? (
                          <span
                            className="absolute top-7 bottom-0 left-[11px] w-px bg-border"
                            aria-hidden
                          />
                        ) : null}
                        <span
                          className={cn(
                            'relative flex size-6 shrink-0 items-center justify-center rounded-full',
                            entry.kind === 'event'
                              ? (EVENT_TONE[entry.event.type] ?? 'bg-canvas-subtle text-fg-muted')
                              : 'bg-accent-subtle text-accent-fg',
                          )}
                          aria-hidden
                        >
                          <Icon className="size-3.5" />
                        </span>
                        {entry.kind === 'event' ? (
                          <div className="min-w-0 flex-1 rounded-md border border-border bg-card px-3 py-2 shadow-[var(--shadow-resting)]">
                            <p className="text-sm text-fg-default">
                              {eventLabel(entry.event.type, entry.event.payload)}
                            </p>
                            <p className="mt-0.5 text-xs text-fg-muted">
                              {formatDateTime(entry.event.createdAt, settings.timezone)}
                            </p>
                          </div>
                        ) : (
                          <div className="min-w-0 flex-1 rounded-md border border-border bg-card px-3 py-2 shadow-[var(--shadow-resting)]">
                            <div className="flex items-start gap-2">
                              {thumbUrl ? (
                                <img
                                  src={thumbUrl}
                                  alt="Mídia da mensagem"
                                  className="size-10 shrink-0 rounded-md border border-border object-cover"
                                />
                              ) : null}
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                  <span className="text-xs font-semibold text-fg-default">
                                    {entry.view.message.senderName ??
                                      entry.view.message.senderId ??
                                      'Desconhecido'}
                                  </span>
                                  <Badge variant="neutral">
                                    {relationLabel(entry.view.relation)}
                                  </Badge>
                                  <Badge variant="neutral">
                                    {messageKindLabel(entry.view.message.kind)}
                                  </Badge>
                                  <span className="text-xs text-fg-muted">
                                    {formatDateTime(entry.view.message.messageTs, settings.timezone)}
                                  </span>
                                </div>
                                <p className="mt-1 text-sm break-words text-fg-default">
                                  {entry.view.message.body
                                    ? truncate(entry.view.message.body, 180)
                                    : '—'}
                                </p>
                              </div>
                            </div>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ol>
              )}
            </Panel>
          </div>

          <aside className="flex flex-col gap-4 lg:w-[296px]">
            <section className="rounded-md border border-border bg-card shadow-[var(--shadow-resting)]">
              <header className="border-b border-border px-4 py-2.5">
                <h2 className="text-base font-semibold text-fg-default">Metadados</h2>
              </header>
              <dl className="flex flex-col">
                <MetaRow label="Status">
                  <StatusDot status={vehicle.status} />
                </MetaRow>
                <MetaRow label={plateKindLabel(vehicle.plate)}>
                  <p>
                    {vehicle.plate ? formatPlate(vehicle.plate) : 'não identificada'}
                    {' · '}
                    {plateStatusLabel(vehicle.plateStatus)}
                  </p>
                  <div className="mt-2">
                    <PlateForm vehicleId={vehicle.id} currentPlate={vehicle.plate} />
                  </div>
                </MetaRow>
                <MetaRow label="Chassi">
                  <p>
                    {vehicle.vin ?? (vehicle.vinSuffix ? `final ${vehicle.vinSuffix}` : 'não identificado')}
                  </p>
                  <div className="mt-2">
                    <VinForm vehicleId={vehicle.id} currentVin={vehicle.vin} />
                  </div>
                </MetaRow>
                <MetaRow label="Modelo">{vehicle.model ?? '—'}</MetaRow>
                <MetaRow label="Cor">{vehicle.color ?? '—'}</MetaRow>
                <MetaRow label="Funcionário">{vehicle.employeeName ?? '—'}</MetaRow>
                <MetaRow label="Entrada">
                  {formatDateTime(vehicle.receivedAt, settings.timezone)}
                </MetaRow>
                <MetaRow label="Previsão">
                  {formatDateTime(vehicle.predictedDeliveryAt, settings.timezone)}
                </MetaRow>
                <MetaRow label="Conclusão">
                  {formatDateTime(vehicle.completedAt, settings.timezone)}
                </MetaRow>
                {washMinutes ? <MetaRow label="Tempo de lavagem">{washMinutes}</MetaRow> : null}
              </dl>
            </section>

            <Panel
              title="Envio WhatsApp"
              description={
                vehicle.photoPath
                  ? `Status do envio: ${sendStatusLabel(vehicle.whatsappSendStatus)}`
                  : 'Sem foto individual: este veículo não recebe resposta de pronto.'
              }
            >
              <OutboxPanel items={outboxItems} timezone={settings.timezone} />
            </Panel>
          </aside>
        </div>
    </>
  );
}
