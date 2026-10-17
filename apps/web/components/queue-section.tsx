import Link from 'next/link';
import type { BusinessSettings, QueueFilterInput, Vehicle } from '@quality10/shared';
import { formatPlate } from '@/lib/shared';
import { createClient } from '@/lib/supabase/server';
import type { VehicleRow } from '@/lib/db-types';
import { mapVehicle } from '@/lib/mappers';
import {
  deliveryTone,
  formatDateTime,
  plateStatusLabel,
  statusLabel,
  waitLabel,
} from '@/lib/format';
import { dateRangeToIso, hasActiveFilters } from '@/lib/queue';
import { Badge } from '@/components/ui/badge';
import { QueueActions } from '@/components/queue-actions';
import { QueueError } from '@/components/queue-error';

interface QueueSectionProps {
  filters: QueueFilterInput;
  settings: BusinessSettings;
}

function toneClasses(tone: 'late' | 'soon' | 'ok' | 'none'): string {
  if (tone === 'late') return 'border-destructive/50 bg-destructive/10';
  if (tone === 'soon') return 'border-amber-500/50 bg-amber-500/10';
  return '';
}

function toneText(tone: 'late' | 'soon' | 'ok' | 'none'): string {
  if (tone === 'late') return 'text-destructive font-semibold';
  if (tone === 'soon') return 'text-amber-700 font-medium';
  return 'text-muted-foreground';
}

function statusVariant(status: Vehicle['status']): 'default' | 'secondary' | 'destructive' | 'outline' {
  if (status === 'ready') return 'default';
  if (status === 'processing_error') return 'destructive';
  if (status === 'washing') return 'secondary';
  return 'outline';
}

export async function QueueSection({ filters, settings }: QueueSectionProps) {
  const supabase = await createClient();
  const now = new Date();
  const range = dateRangeToIso(filters.dateFrom, filters.dateTo, settings.timezone);

  let query = supabase
    .from('vehicles')
    .select('*')
    .order('predicted_delivery_at', { ascending: true, nullsFirst: false })
    .order('received_at', { ascending: true })
    .limit(50);

  if (filters.status) query = query.eq('status', filters.status);
  if (filters.plate) query = query.ilike('plate', `%${filters.plate}%`);
  if (range.start) query = query.gte('received_at', range.start);
  if (range.end) query = query.lt('received_at', range.end);
  if (filters.needsReview === true) query = query.eq('needs_review', true);

  const { data, error } = await query.returns<VehicleRow[]>();
  if (error) return <QueueError />;

  const rows = (data ?? []).map(mapVehicle);
  if (rows.length === 0) {
    return (
      <div className="rounded-lg border bg-card p-6 text-center">
        <p className="text-muted-foreground">Nenhum veículo encontrado com os filtros atuais.</p>
        {hasActiveFilters(filters) ? (
          <Link
            href="/"
            className="mt-3 inline-flex items-center gap-1 text-sm text-primary underline-offset-4 hover:underline"
          >
            Limpar filtros
          </Link>
        ) : null}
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
    <ul className="flex flex-col gap-3">
      {rows.map((vehicle) => {
        const tone = deliveryTone(
          vehicle.predictedDeliveryAt,
          vehicle.status,
          now,
          settings.deliveryWarningMinutes,
        );
        const photoUrl = vehicle.photoPath ? signedUrls.get(vehicle.photoPath) : undefined;
        const waitMinutes = vehicle.status === 'ready'
          ? null
          : (now.getTime() - vehicle.receivedAt.getTime()) / 60_000;
        const lateMinutes =
          tone === 'late' && vehicle.predictedDeliveryAt
            ? (now.getTime() - vehicle.predictedDeliveryAt.getTime()) / 60_000
            : null;

        return (
          <li
            key={vehicle.id}
            className={`flex flex-wrap items-center gap-3 rounded-lg border bg-card p-3 ${toneClasses(tone)}`}
          >
            {photoUrl ? (
              <img
                src={photoUrl}
                alt={vehicle.plate ? `Placa ${formatPlate(vehicle.plate)}` : 'Foto do veículo'}
                className="size-14 rounded-md border object-cover"
              />
            ) : (
              <div className="flex size-14 items-center justify-center rounded-md border bg-muted text-[10px] text-muted-foreground">
                Sem foto
              </div>
            )}

            <div className="min-w-40 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold">
                  {vehicle.plate ? formatPlate(vehicle.plate) : 'Placa não identificada'}
                </span>
                <Badge variant={statusVariant(vehicle.status)}>{statusLabel(vehicle.status)}</Badge>
                {vehicle.needsReview ? (
                  <Badge variant="outline">{plateStatusLabel(vehicle.plateStatus)}</Badge>
                ) : null}
              </div>
              <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                <span>Funcionário: {vehicle.employeeName ?? '—'}</span>
                <span>Recebido: {formatDateTime(vehicle.receivedAt, settings.timezone)}</span>
                <span className={toneText(tone)}>
                  Previsão: {formatDateTime(vehicle.predictedDeliveryAt, settings.timezone)}
                </span>
                {waitMinutes !== null ? <span>Espera: {waitLabel(vehicle.receivedAt, now)}</span> : null}
                {lateMinutes !== null ? (
                  <span className="font-semibold text-destructive">
                    Atrasado {Math.round(lateMinutes)}min
                  </span>
                ) : null}
              </div>
            </div>

            <Link
              href={`/veiculos/${vehicle.id}`}
              className="text-sm text-primary underline-offset-4 hover:underline"
            >
              Detalhes
            </Link>
            <QueueActions vehicleId={vehicle.id} status={vehicle.status} />
          </li>
        );
      })}
    </ul>
  );
}
