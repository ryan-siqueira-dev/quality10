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

function variantFor(status: OutboxStatus): 'default' | 'secondary' | 'destructive' | 'outline' {
  if (status === 'sent') return 'default';
  if (status === 'failed') return 'destructive';
  return 'secondary';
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
    return <p className="text-sm text-muted-foreground">Nenhum envio de WhatsApp registrado.</p>;
  }

  return (
    <ul className="flex flex-col gap-2">
      {items.map((item) => (
        <li key={item.id} className="rounded-md border p-3">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={variantFor(item.status)}>{outboxStatusLabel(item.status)}</Badge>
            <span className="text-xs text-muted-foreground">
              Tentativas: {item.attempts}/{item.maxAttempts}
            </span>
            <span className="text-xs text-muted-foreground">
              Solicitado: {formatDateTime(new Date(item.requestedAt), timezone)}
            </span>
            {item.sentAt ? (
              <span className="text-xs text-muted-foreground">
                Enviado: {formatDateTime(new Date(item.sentAt), timezone)}
              </span>
            ) : null}
          </div>
          <p className="mt-2 text-sm">{item.body}</p>
          {item.lastError ? (
            <p className="mt-1 text-xs text-destructive">Último erro: {item.lastError}</p>
          ) : null}
          {item.status === 'failed' || item.status === 'cancelled' ? (
            <Button
              size="sm"
              variant="outline"
              className="mt-2"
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
