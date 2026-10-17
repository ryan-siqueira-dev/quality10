'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { XIcon } from 'lucide-react';
import type { QueueFilterInput, VehicleStatus } from '@quality10/shared';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

const STATUS_LABELS: Record<VehicleStatus, string> = {
  waiting: 'Aguardando',
  washing: 'Em lavagem',
  ready: 'Pronto',
  processing_error: 'Erro de processamento',
};

const SELECT_ITEMS: Record<string, string> = {
  all: 'Todos os status',
  ...STATUS_LABELS,
};

interface QueueFiltersProps {
  initialFilters: QueueFilterInput;
}

export function QueueFilters({ initialFilters }: QueueFiltersProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [isPending, startTransition] = useTransition();
  const [status, setStatus] = useState<string>(initialFilters.status ?? 'all');
  const [plate, setPlate] = useState(initialFilters.plate ?? '');
  const [dateFrom, setDateFrom] = useState(initialFilters.dateFrom ?? '');
  const [dateTo, setDateTo] = useState(initialFilters.dateTo ?? '');
  const [needsReview, setNeedsReview] = useState(initialFilters.needsReview === true);
  const skipFirstPlateEffect = useRef(true);

  function applyUrl(next: {
    status: string;
    plate: string;
    dateFrom: string;
    dateTo: string;
    needsReview: boolean;
  }) {
    const params = new URLSearchParams();
    if (next.status !== 'all') params.set('status', next.status);
    if (next.plate.trim()) params.set('plate', next.plate.trim());
    if (next.dateFrom) params.set('dateFrom', next.dateFrom);
    if (next.dateTo) params.set('dateTo', next.dateTo);
    if (next.needsReview) params.set('needsReview', 'true');
    const query = params.toString();
    startTransition(() => {
      router.replace(query ? `${pathname}?${query}` : pathname);
    });
  }

  useEffect(() => {
    if (skipFirstPlateEffect.current) {
      skipFirstPlateEffect.current = false;
      return;
    }
    const timer = setTimeout(() => {
      applyUrl({ status, plate, dateFrom, dateTo, needsReview });
    }, 400);
    return () => clearTimeout(timer);
  }, [plate, status, dateFrom, dateTo, needsReview]);

  function clearFilters() {
    setStatus('all');
    setPlate('');
    setDateFrom('');
    setDateTo('');
    setNeedsReview(false);
    startTransition(() => {
      router.replace(pathname);
    });
  }

  return (
    <div className="rounded-lg border bg-card p-3">
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex min-w-40 flex-1 flex-col gap-1.5">
          <Label htmlFor="filter-status">Status</Label>
          <Select
            value={status}
            items={SELECT_ITEMS}
            onValueChange={(value) => {
              const next = value ?? 'all';
              setStatus(next);
              applyUrl({ status: next, plate, dateFrom, dateTo, needsReview });
            }}
          >
            <SelectTrigger id="filter-status" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.entries(SELECT_ITEMS).map(([value, label]) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex min-w-40 flex-1 flex-col gap-1.5">
          <Label htmlFor="filter-plate">Placa</Label>
          <Input
            id="filter-plate"
            placeholder="ABC1D23"
            value={plate}
            onChange={(event) => setPlate(event.target.value)}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="filter-date-from">Recebidos de</Label>
          <Input
            id="filter-date-from"
            type="date"
            value={dateFrom}
            onChange={(event) => {
              setDateFrom(event.target.value);
              applyUrl({
                status,
                plate,
                dateFrom: event.target.value,
                dateTo,
                needsReview,
              });
            }}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="filter-date-to">Até</Label>
          <Input
            id="filter-date-to"
            type="date"
            value={dateTo}
            onChange={(event) => {
              setDateTo(event.target.value);
              applyUrl({
                status,
                plate,
                dateFrom,
                dateTo: event.target.value,
                needsReview,
              });
            }}
          />
        </div>
        <label className="flex items-center gap-2 text-sm">
          <Checkbox
            checked={needsReview}
            onCheckedChange={(checked) => {
              const next = checked === true;
              setNeedsReview(next);
              applyUrl({ status, plate, dateFrom, dateTo, needsReview: next });
            }}
          />
          Somente revisão pendente
        </label>
        <Button type="button" variant="ghost" size="sm" onClick={clearFilters}>
          <XIcon />
          Limpar filtros
        </Button>
        {isPending ? (
          <span className="text-xs text-muted-foreground">Atualizando…</span>
        ) : null}
      </div>
    </div>
  );
}
