'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { SearchIcon, XIcon } from 'lucide-react';
import type { QueueFilterInput } from '@quality10/shared';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { parseQueueFilters, parseQueueSort, restoreQueueFilterQuery, type QueueSort } from '@/lib/queue';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

const STATUS_LABELS: Record<string, string> = {
  waiting: 'Aguardando',
  ready: 'Pronto',
  processing_error: 'Erro de processamento',
};

const SELECT_ITEMS: Record<string, string> = {
  all: 'Todos os status',
  ...STATUS_LABELS,
};

const STORAGE_KEY = 'quality10.queue-filters';

interface QueueFiltersProps {
  initialFilters: QueueFilterInput;
  initialSort: QueueSort;
}

export function QueueFilters({ initialFilters, initialSort }: QueueFiltersProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [isPending, startTransition] = useTransition();
  const [status, setStatus] = useState<string>(initialFilters.status === 'washing' ? 'waiting' : initialFilters.status ?? 'all');
  const [sort, setSort] = useState<QueueSort>(initialSort);
  const [plate, setPlate] = useState(initialFilters.plate ?? '');
  const [dateFrom, setDateFrom] = useState(initialFilters.dateFrom ?? '');
  const [dateTo, setDateTo] = useState(initialFilters.dateTo ?? '');
  const skipFirstPlateEffect = useRef(true);

  function applyUrl(next: {
    status: string;
    plate: string;
    dateFrom: string;
    dateTo: string;
    sort: QueueSort;
  }) {
    const params = new URLSearchParams();
    if (next.status !== 'all') params.set('status', next.status);
    if (next.plate.trim()) params.set('plate', next.plate.trim());
    if (next.dateFrom) params.set('dateFrom', next.dateFrom);
    if (next.dateTo) params.set('dateTo', next.dateTo);
    if (next.sort === 'recent') params.set('sort', 'recent');
    const query = params.toString();
    try {
      if (query) localStorage.setItem(STORAGE_KEY, query);
      else localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Filtering still works when browser storage is unavailable.
    }
    startTransition(() => {
      router.replace(query ? `${pathname}?${query}` : pathname);
    });
  }

  useEffect(() => {
    try {
      if (new URLSearchParams(window.location.search).get('clearFilters') === '1') {
        localStorage.removeItem(STORAGE_KEY);
        router.replace(pathname);
      }
      const query = restoreQueueFilterQuery(window.location.search, localStorage.getItem(STORAGE_KEY) ?? '');
      const params = new URLSearchParams(query);
      const restored = parseQueueFilters(Object.fromEntries(params));
      if (query) localStorage.setItem(STORAGE_KEY, query);
      setSort(parseQueueSort(params.get('sort') ?? undefined));
      setStatus(restored.status === 'washing' ? 'waiting' : restored.status ?? 'all');
      setPlate(restored.plate ?? '');
      setDateFrom(restored.dateFrom ?? '');
      setDateTo(restored.dateTo ?? '');
      if (query && !['status', 'plate', 'dateFrom', 'dateTo', 'sort'].some((key) => new URLSearchParams(window.location.search).has(key))) {
        router.replace(`${pathname}?${query}`);
      }
    } catch {
      // Keep the URL filters if browser storage is unavailable.
    }
  }, [pathname, router]);

  useEffect(() => {
    if (skipFirstPlateEffect.current) {
      skipFirstPlateEffect.current = false;
      return;
    }
    const timer = setTimeout(() => {
      applyUrl({ status, plate, dateFrom, dateTo, sort });
    }, 400);
    return () => clearTimeout(timer);
  }, [plate, status, dateFrom, dateTo, sort]);

  function clearFilters() {
    setSort('delivery');
    setStatus('all');
    setPlate('');
    setDateFrom('');
    setDateTo('');
    try { localStorage.removeItem(STORAGE_KEY); } catch { /* Storage is optional. */ }
    startTransition(() => {
      router.replace(pathname);
    });
  }

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-card p-2 shadow-[var(--shadow-resting)]">
      <div className="relative w-full min-w-0 sm:min-w-48 sm:flex-1">
        <SearchIcon
          className="pointer-events-none absolute start-2.5 top-1/2 size-4 -translate-y-1/2 text-fg-muted"
          aria-hidden
        />
        <Input
          aria-label="Buscar por placa ou chassi"
          placeholder="Buscar placa ou chassi…"
          className="ps-8"
          value={plate}
          onChange={(event) => setPlate(event.target.value)}
        />
      </div>
      <Select
        value={status}
        items={SELECT_ITEMS}
        onValueChange={(value) => {
          const next = value ?? 'all';
          setStatus(next);
          applyUrl({ status: next, plate, dateFrom, dateTo, sort });
        }}
      >
        <SelectTrigger id="filter-status" aria-label="Filtrar por status" className="min-h-11 w-full sm:min-h-0 sm:w-auto sm:min-w-40">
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
      <Select value={sort} items={{ delivery: 'Entrega prevista', recent: 'Mais recentes' }} onValueChange={(value) => {
        const next = parseQueueSort(value ?? undefined);
        setSort(next);
        applyUrl({ status, plate, dateFrom, dateTo, sort: next });
      }}>
        <SelectTrigger aria-label="Ordenar veículos" className="min-h-11 w-full sm:min-h-0 sm:w-auto sm:min-w-40">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="delivery">Entrega prevista</SelectItem>
          <SelectItem value="recent">Mais recentes</SelectItem>
        </SelectContent>
      </Select>
      <div className="flex w-full min-w-0 items-center gap-1.5 sm:w-auto">
        <span className="text-xs text-fg-muted">Período</span>
        <Input
          aria-label="Recebidos de"
          type="date"
          className="min-w-0 flex-1 sm:w-[9.25rem] sm:flex-none"
          value={dateFrom}
          onChange={(event) => {
            setDateFrom(event.target.value);
            applyUrl({
              status,
              plate,
              dateFrom: event.target.value,
              dateTo,
              sort,
            });
          }}
        />
        <span aria-hidden className="text-xs text-fg-subtle">
          –
        </span>
        <Input
          aria-label="Até"
          type="date"
          className="min-w-0 flex-1 sm:w-[9.25rem] sm:flex-none"
          value={dateTo}
          onChange={(event) => {
            setDateTo(event.target.value);
            applyUrl({
              status,
              plate,
              dateFrom,
              dateTo: event.target.value,
              sort,
            });
          }}
        />
      </div>
      <Button type="button" variant="ghost" size="sm" className="min-h-11 sm:min-h-0" onClick={clearFilters}>
        <XIcon />
        Limpar filtros
      </Button>
      {isPending ? <span className="text-xs text-fg-muted">Atualizando…</span> : null}
    </div>
  );
}
