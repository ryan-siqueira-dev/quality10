import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { ArrowLeftIcon } from 'lucide-react';
import type { RelationKind, Vehicle, WhatsAppMessage } from '@quality10/shared';
import { DEFAULT_BUSINESS_SETTINGS, formatPlate } from '@/lib/shared';
import { createClient } from '@/lib/supabase/server';
import { getProfile, getSessionUser } from '@/lib/auth';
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
  messageKindLabel,
  plateStatusLabel,
  relationLabel,
  statusLabel,
  truncate,
} from '@/lib/format';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { DetailsForm } from '@/components/vehicle/details-form';
import { OutboxPanel, type OutboxView } from '@/components/vehicle/outbox-panel';
import { PlateForm } from '@/components/vehicle/plate-form';
import { StatusActions } from '@/components/vehicle/status-actions';

export const metadata: Metadata = {
  title: 'Veículo — Quality 10',
};

function statusVariant(status: Vehicle['status']): 'default' | 'secondary' | 'destructive' | 'outline' {
  if (status === 'ready') return 'default';
  if (status === 'processing_error') return 'destructive';
  if (status === 'washing') return 'secondary';
  return 'outline';
}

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
  const messageViews: { relation: RelationKind; message: WhatsAppMessage }[] = [];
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

  return (
    <div className="min-h-svh bg-muted">
      <header className="border-b bg-background">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-3">
          <Link
            href="/"
            className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
          >
            <ArrowLeftIcon />
            Voltar para a operação
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-lg font-semibold">
              {vehicle.plate ? formatPlate(vehicle.plate) : 'Veículo sem placa'}
            </h1>
            <Badge variant={statusVariant(vehicle.status)}>{statusLabel(vehicle.status)}</Badge>
            {vehicle.needsReview ? (
              <Badge variant="outline">Placa: {plateStatusLabel(vehicle.plateStatus)}</Badge>
            ) : null}
          </div>
        </div>
      </header>

      <main className="mx-auto flex max-w-6xl flex-col gap-4 p-4">
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Foto</CardTitle>
            </CardHeader>
            <CardContent>
              {photoUrl ? (
                <img
                  src={photoUrl}
                  alt="Foto do veículo"
                  className="w-full rounded-md border object-contain"
                />
              ) : (
                <div className="flex h-48 items-center justify-center rounded-md border bg-background text-sm text-muted-foreground">
                  Sem foto registrada
                </div>
              )}
            </CardContent>
          </Card>

          <div className="flex flex-col gap-4">
            <Card>
              <CardHeader>
                <CardTitle>Correção de placa</CardTitle>
                <CardDescription>
                  Placa atual: {vehicle.plate ? formatPlate(vehicle.plate) : 'não identificada'}
                  {' · '}
                  {plateStatusLabel(vehicle.plateStatus)}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <PlateForm vehicleId={vehicle.id} currentPlate={vehicle.plate} />
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Operação</CardTitle>
                <CardDescription>
                  Recebido em {formatDateTime(vehicle.receivedAt, settings.timezone)}
                </CardDescription>
              </CardHeader>
              <CardContent>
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
              </CardContent>
            </Card>
          </div>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Status</CardTitle>
            <CardDescription>
              Transições respeitam as regras do fluxo. Marcar como pronto enfileira a mensagem de
              WhatsApp.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <StatusActions vehicleId={vehicle.id} status={vehicle.status} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Envio de WhatsApp</CardTitle>
            <CardDescription>
              Status do envio: {sendStatusLabel(vehicle.whatsappSendStatus)}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <OutboxPanel items={outboxItems} timezone={settings.timezone} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Mensagens vinculadas</CardTitle>
            <CardDescription>Mensagens do WhatsApp associadas a este veículo</CardDescription>
          </CardHeader>
          <CardContent>
            {messageViews.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nenhuma mensagem vinculada.</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {messageViews.map((view) => {
                  const message = view.message;
                  const thumbUrl = message.mediaPath
                    ? mediaUrls.get(message.mediaPath)
                    : undefined;
                  return (
                    <li key={message.id} className="flex gap-3 rounded-md border p-3">
                      {thumbUrl ? (
                        <img
                          src={thumbUrl}
                          alt="Mídia da mensagem"
                          className="size-12 rounded-md border object-cover"
                        />
                      ) : null}
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                          <span className="font-medium text-foreground">
                            {message.senderName ?? message.senderId ?? 'Desconhecido'}
                          </span>
                          <span>{formatDateTime(message.messageTs, settings.timezone)}</span>
                          <Badge variant="outline">{relationLabel(view.relation)}</Badge>
                          <Badge variant="outline">{messageKindLabel(message.kind)}</Badge>
                        </div>
                        <p className="mt-1 text-sm">
                          {message.body ? truncate(message.body, 180) : '—'}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Histórico de eventos</CardTitle>
            <CardDescription>Eventos registrados em ordem cronológica</CardDescription>
          </CardHeader>
          <CardContent>
            {events.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nenhum evento registrado.</p>
            ) : (
              <ol className="flex flex-col gap-2 border-s ps-4">
                {events.map((event) => (
                  <li key={event.id} className="relative">
                    <span className="absolute -start-[21px] top-1.5 size-2 rounded-full bg-primary" />
                    <p className="text-sm">{eventLabel(event.type, event.payload)}</p>
                    <p className="text-xs text-muted-foreground">
                      {formatDateTime(event.createdAt, settings.timezone)}
                    </p>
                  </li>
                ))}
              </ol>
            )}
          </CardContent>
        </Card>
      </main>
    </div>
  );
}
