import type { Metadata } from 'next';
import Link from 'next/link';
import { CarFrontIcon, LogInIcon } from 'lucide-react';
import type { VehicleStatus } from '@quality10/shared';
import { formatPlate, safeDate } from '@/lib/shared';
import { formatDateTime } from '@/lib/format';
import { createClient } from '@/lib/supabase/server';
import { PageHeader } from '@/components/page-header';
import { ThemeToggle } from '@/components/theme-toggle';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';

export const metadata: Metadata = {
  title: 'Visualização — Quality 10',
};

interface PublicVehicleRow {
  id: string;
  plate: string | null;
  vin_suffix: string | null;
  status: VehicleStatus;
  photo_path: string | null;
  received_at: string;
  predicted_delivery_at: string | null;
  completed_at: string | null;
}

const STATUS_LABEL: Record<VehicleStatus, string> = {
  waiting: 'Aguardando',
  washing: 'Em lavagem',
  ready: 'Pronto',
  processing_error: 'Em análise',
};

const STATUS_VARIANT: Record<VehicleStatus, 'neutral' | 'attention' | 'success'> = {
  waiting: 'neutral',
  washing: 'attention',
  ready: 'success',
  processing_error: 'attention',
};

export default async function PublicViewerPage() {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('list_public_vehicles');
  const vehicles = Array.isArray(data) ? (data as PublicVehicleRow[]) : [];

  const photoPaths = vehicles
    .map((vehicle) => vehicle.photo_path)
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
    <div className="min-h-svh bg-background">
      <header className="sticky top-0 z-40 border-b border-border bg-header">
        <div className="mx-auto flex h-16 max-w-[1280px] items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-2">
            <span className="flex size-8 items-center justify-center rounded-md bg-success-emphasis text-white">
              <CarFrontIcon className="size-5" aria-hidden />
            </span>
            <span className="text-base font-semibold text-fg-default">Quality 10</span>
            <Badge variant="neutral" className="hidden sm:inline-flex">
              Visualização
            </Badge>
          </div>
          <div className="ml-auto flex shrink-0 items-center gap-2">
            <ThemeToggle className="size-11 sm:size-10" />
            <Link
              href="/login"
              aria-label="Acesso da equipe"
              title="Acesso da equipe"
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center gap-1.5 rounded-md border border-border px-2 text-sm font-medium text-fg-default transition-colors hover:bg-canvas-subtle sm:h-10 sm:w-auto sm:px-3"
            >
              <LogInIcon className="size-4" aria-hidden />
              <span className="sr-only sm:not-sr-only">Acesso da equipe</span>
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-[1280px] flex-col gap-6 px-4 py-6 sm:px-6">
        <PageHeader
          title="Acompanhamento de veículos"
          description="Veículos em operação e concluídos nas últimas 24 horas."
        />

        <p className="text-sm text-fg-muted">Visualização pública somente leitura.</p>

        {error ? (
          <Alert variant="destructive">
            <AlertTitle>Não foi possível carregar os veículos</AlertTitle>
            <AlertDescription>Tente atualizar a página em alguns instantes.</AlertDescription>
          </Alert>
        ) : vehicles.length === 0 ? (
          <div className="rounded-md border border-border bg-card px-6 py-12 text-center shadow-[var(--shadow-resting)]">
            <CarFrontIcon className="mx-auto size-8 text-fg-subtle" aria-hidden />
            <p className="mt-3 text-sm font-semibold text-fg-default">
              Nenhum veículo para exibir no momento.
            </p>
          </div>
        ) : (
          <ul aria-label="Veículos" className="flex flex-col gap-3">
            {vehicles.map((vehicle) => {
              const isReady = vehicle.status === 'ready';
              const photoUrl = vehicle.photo_path ? signedUrls.get(vehicle.photo_path) : undefined;
              const relevantTime = isReady
                ? safeDate(vehicle.completed_at)
                : safeDate(vehicle.predicted_delivery_at);

              return (
                <li
                  key={vehicle.id}
                  className="rounded-md border border-border bg-card px-4 py-3 shadow-[var(--shadow-resting)]"
                >
                  <div className="flex flex-wrap items-center gap-3">
                    {photoUrl ? (
                      <img
                        src={photoUrl}
                        alt={
                          vehicle.plate
                            ? `Foto do veículo ${formatPlate(vehicle.plate)}`
                            : 'Foto do veículo'
                        }
                        className="size-10 shrink-0 rounded-md border border-border object-cover"
                      />
                    ) : (
                      <div className="flex size-10 shrink-0 items-center justify-center rounded-md border border-border bg-canvas-subtle">
                        <CarFrontIcon className="size-5 text-fg-subtle" aria-hidden />
                      </div>
                    )}
                    <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-2">
                      <h2 className="text-sm font-semibold text-fg-default">
                        {vehicle.plate
                          ? formatPlate(vehicle.plate)
                          : vehicle.vin_suffix
                            ? `Chassi final ${vehicle.vin_suffix}`
                            : 'Sem identificação'}
                      </h2>
                      <Badge variant={STATUS_VARIANT[vehicle.status]}>
                        {STATUS_LABEL[vehicle.status]}
                      </Badge>
                    </div>
                  </div>
                  <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
                    <div>
                      <dt className="text-xs font-medium text-fg-muted">Recebido</dt>
                      <dd className="mt-0.5 text-fg-default">
                        {formatDateTime(safeDate(vehicle.received_at))}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs font-medium text-fg-muted">
                        {isReady ? 'Concluído' : 'Previsão de entrega'}
                      </dt>
                      <dd className="mt-0.5 text-fg-default">{formatDateTime(relevantTime)}</dd>
                    </div>
                  </dl>
                </li>
              );
            })}
          </ul>
        )}
      </main>
    </div>
  );
}
