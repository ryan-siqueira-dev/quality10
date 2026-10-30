import Link from 'next/link';
import { InboxIcon } from 'lucide-react';
import type { BusinessSettings, QueueFilterInput } from '@quality10/shared';
import { dayKey, formatPlate } from '@/lib/shared';
import { createClient } from '@/lib/supabase/server';
import type { VehicleRow } from '@/lib/db-types';
import { mapVehicle } from '@/lib/mappers';
import {
  deliveryTone,
  formatDateTime,
  formatTime,
  plateKindLabel,
  plateStatusLabel,
  vehicleIdentifier,
  waitLabel,
  type DeliveryTone,
} from '@/lib/format';
import { dateRangeToIso, hasActiveFilters, sortQueue } from '@/lib/queue';
import { Badge } from '@/components/ui/badge';
import { QueueActions } from '@/components/queue-actions';
import { QueueError } from '@/components/queue-error';
import { StatusDot } from '@/components/status-dot';

interface QueueSectionProps {
  filters: QueueFilterInput;
  settings: BusinessSettings;
}

function toneText(tone: DeliveryTone): string {
  if (tone === 'late') return 'text-danger font-semibold';
  if (tone === 'soon') return 'text-attention font-medium';
  return 'text-fg-muted';
}

export async function QueueSection({ filters, settings }: QueueSectionProps) {
  const todayKey = dayKey(new Date(), settings.timezone);
  const supabase = await createClient();
  const now = new Date();
  const range = dateRangeToIso(filters.dateFrom, filters.dateTo, settings.timezone);

  let query = supabase
    .from('vehicles')
    .select('*')
    .order('predicted_delivery_at', { ascending: true, nullsFirst: false })
    .order('received_at', { ascending: true })
    .limit(50);

  if (filters.status === 'waiting' || filters.status === 'washing') {
    query = query.in('status', ['waiting', 'washing']);
  } else if (filters.status) {
    query = query.eq('status', filters.status);
  }
  // O termo vai dentro de uma expressão PostgREST: remove os caracteres que quebram a sintaxe.
  const term = filters.plate?.replace(/[%_*,()"]/g, '').trim();
  if (term) {
    query = query.or(`plate.ilike.*${term}*,vin.ilike.*${term}*,vin_suffix.ilike.*${term}*`);
  }
  if (range.start) query = query.gte('received_at', range.start);
  if (range.end) query = query.lt('received_at', range.end);
  if (filters.needsReview === true) query = query.eq('needs_review', true);

  const { data, error } = await query.returns<VehicleRow[]>();
  if (error) return <QueueError />;

  const rows = sortQueue((data ?? []).map(mapVehicle));
  if (rows.length === 0) {
    return (
      <div className="rounded-md border border-border bg-card px-6 py-12 text-center shadow-[var(--shadow-resting)]">
        <InboxIcon className="mx-auto size-8 text-fg-subtle" aria-hidden />
        {hasActiveFilters(filters) ? (
          <>
            <p className="mt-3 text-sm font-semibold text-fg-default">
              Nenhum veículo encontrado com os filtros atuais.
            </p>
            <p className="mt-1 text-sm text-fg-muted">
              Ajuste ou limpe os filtros para ver mais resultados.
            </p>
            <Link
              href="/"
              className="mt-3 inline-flex items-center gap-1 text-sm text-accent-fg underline-offset-4 hover:underline"
            >
              Limpar filtros
            </Link>
          </>
        ) : (
          <>
            <p className="mt-3 text-sm font-semibold text-fg-default">Nenhum veículo na fila.</p>
            <p className="mt-1 text-sm text-fg-muted">
              Os veículos recebidos pelo WhatsApp aparecem aqui automaticamente.
            </p>
          </>
        )}
      </div>
    );
  }

  const photoPaths = rows
    .map((vehicle) => vehicle.photoPath)
    .filter((path): path is string => typeof path === 'string' && path.length > 0);
  const signedUrls = new Map<string, string>();
  if (photoPaths.length > 0) {
    const { data: signed } = await supabase.storage
      .from('vehicle-photos')
      .createSignedUrls(photoPaths, 3600);
    photoPaths.forEach((path, index) => {
      const url = signed?.[index]?.signedUrl;
      if (url) signedUrls.set(path, url);
    });
  }

  return (
    <ul className="overflow-hidden rounded-md border border-border bg-card shadow-[var(--shadow-resting)]">
      {rows.map((vehicle) => {
        const tone = deliveryTone(
          vehicle.predictedDeliveryAt,
          vehicle.status,
          now,
          settings.deliveryWarningMinutes,
        );
        const photoUrl = vehicle.photoPath ? signedUrls.get(vehicle.photoPath) : undefined;
        const waitMinutes =
          vehicle.status === 'ready' ? null : (now.getTime() - vehicle.receivedAt.getTime()) / 60_000;
        const lateMinutes =
          tone === 'late' && vehicle.predictedDeliveryAt
            ? (now.getTime() - vehicle.predictedDeliveryAt.getTime()) / 60_000
            : null;

        return (
          <li
            key={vehicle.id}
            className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border px-4 py-3 transition-colors last:border-b-0 hover:bg-canvas-subtle"
          >
            <StatusDot status={vehicle.status} />
            {photoUrl ? (
              <img
                src={photoUrl}
                alt={
                  vehicle.plate
                    ? `${plateKindLabel(vehicle.plate)} ${formatPlate(vehicle.plate)}`
                    : 'Foto do veículo'
                }
                className="size-10 shrink-0 rounded-md border border-border object-cover"
              />
            ) : null}
            <div className="flex min-w-40 flex-1 flex-col gap-1">
              <div className="flex flex-wrap items-center gap-2">
                <Link
                  href={`/veiculos/${vehicle.id}`}
                  className="text-sm font-semibold text-fg-default transition-colors hover:text-accent-fg hover:underline"
                >
                  {vehicleIdentifier(vehicle)}
                </Link>
                {vehicle.notes ? (
                  <span className="max-w-64 truncate text-sm text-fg-muted">— {vehicle.notes}</span>
                ) : null}
                {vehicle.employeeName ? (
                  <Badge variant="neutral">{vehicle.employeeName}</Badge>
                ) : null}
                {tone === 'late' ? <Badge variant="destructive">Atraso</Badge> : null}
                {vehicle.needsReview ? <Badge variant="attention">Revisão pendente</Badge> : null}
                {vehicle.photoPath ? null : <Badge variant="neutral">Sem foto</Badge>}
              </div>
              <div className="flex flex-wrap items-center text-xs text-fg-muted [&>span+span]:before:mx-2 [&>span+span]:before:text-fg-subtle [&>span+span]:before:content-['·']">
                <span>
                  Recebido{' '}
                  {dayKey(vehicle.receivedAt, settings.timezone) === todayKey
                    ? formatTime(vehicle.receivedAt, settings.timezone)
                    : formatDateTime(vehicle.receivedAt, settings.timezone)}
                </span>
                <span className={toneText(tone)}>
                  Entrega prevista{' '}
                  {vehicle.predictedDeliveryAt &&
                    dayKey(vehicle.predictedDeliveryAt, settings.timezone) === todayKey
                    ? formatTime(vehicle.predictedDeliveryAt, settings.timezone)
                    : formatDateTime(vehicle.predictedDeliveryAt, settings.timezone)}
                </span>
                {waitMinutes !== null ? (
                  <span>Espera há {waitLabel(vehicle.receivedAt, now)}</span>
                ) : null}
                {lateMinutes !== null ? (
                  <span className="font-semibold text-danger">
                    Atrasado {Math.round(lateMinutes)}min
                  </span>
                ) : null}
                {vehicle.needsReview ? (
                  <span>{plateKindLabel(vehicle.plate)}: {plateStatusLabel(vehicle.plateStatus)}</span>
                ) : null}
              </div>
            </div>
            <div className="ms-auto">
              <QueueActions vehicleId={vehicle.id} status={vehicle.status} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}
