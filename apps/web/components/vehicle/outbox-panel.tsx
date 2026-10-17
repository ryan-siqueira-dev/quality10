'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { RefreshCwIcon } from 'lucide-react';
import { toast } from 'sonner';
import type { OutboxStatus } from '@quality10/shared';
import { formatDateTime, outboxStatusLabel } from '@/lib/format';
import { createClient } from '@/lib/supabase/client';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

export interface OutboxView {
  id: string;
  status: OutboxStatus;
  attempts: number;
  maxAttempts: number;
  lastError: string | null;
  body: string;
  requestedAt: string;
  sentAt: string | null;
}

interface OutboxPanelProps {
  items: OutboxView[];
  timezone: string;
}

function variantFor(
  status: OutboxStatus,
): 'success' | 'destructive' | 'attention' | 'neutral' {
  if (status === 'sent') return 'success';
  if (status === 'failed') return 'destructive';
  if (status === 'sending') return 'attention';
  return 'neutral';
}

export function OutboxPanel({ items, timezone }: OutboxPanelProps) {
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);

  async function retry(outboxId: string) {
    setBusyId(outboxId);
    try {
      const supabase = createClient();
      const { error } = await supabase.rpc('retry_outbox', { p_outbox_id: outboxId });
      if (error) {
        toast.error(`Não foi possível reenviar: ${error.message}`);
        return;
      }
      toast.success('Reenvio solicitado.');
      router.refresh();
    } catch {
      toast.error('Não foi possível solicitar o reenvio.');
    } finally {
      setBusyId(null);
    }
  }

  if (items.length === 0) {
    return <p className="text-xs text-fg-muted">Nenhum envio de WhatsApp registrado.</p>;
  }

  return (
    <ul className="flex flex-col gap-2">
      {items.map((item) => (
        <li
          key={item.id}
          className="flex flex-col gap-2 rounded-md border border-border bg-card p-2.5 shadow-[var(--shadow-resting)]"
        >
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <Badge variant={variantFor(item.status)}>{outboxStatusLabel(item.status)}</Badge>
            <span className="text-xs text-fg-muted">
              Tentativas: {item.attempts}/{item.maxAttempts}
            </span>
          </div>
          <div className="flex flex-col text-xs text-fg-subtle">
            <span>Solicitado: {formatDateTime(new Date(item.requestedAt), timezone)}</span>
            {item.sentAt ? (
              <span>Enviado: {formatDateTime(new Date(item.sentAt), timezone)}</span>
            ) : null}
          </div>
          <p className="line-clamp-3 text-xs break-words text-fg-muted">{item.body}</p>
          {item.lastError ? (
            <div className="flex flex-col gap-1">
              <span className="text-xs font-semibold text-fg-muted">Último erro</span>
              <code className="rounded-md border border-border bg-canvas-inset px-2 py-1 font-mono text-xs break-words text-danger">
                {item.lastError}
              </code>
            </div>
          ) : null}
          {item.status === 'failed' || item.status === 'cancelled' ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="self-start"
              disabled={busyId === item.id}
              onClick={() => retry(item.id)}
            >
              <RefreshCwIcon />
              {busyId === item.id ? 'Enfileirando…' : 'Tentar novamente'}
            </Button>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
