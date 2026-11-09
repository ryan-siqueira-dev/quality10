'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import type { VehicleStatus } from '@quality10/shared';
import { statusLabel } from '@/lib/format';
import { availableTransitions } from '@/lib/transitions';
import { createClient } from '@/lib/supabase/client';
import { Button } from '@/components/ui/button';

interface StatusActionsProps {
  vehicleId: string;
  status: VehicleStatus;
}

export function StatusActions({ vehicleId, status }: StatusActionsProps) {
  const router = useRouter();
  const [busy, setBusy] = useState<VehicleStatus | 'silent' | null>(null);
  const transitions = availableTransitions(status);

  async function changeStatus(target: VehicleStatus) {
    const label = statusLabel(target).toLowerCase();
    if (!window.confirm(`Alterar o status para "${label}"?`)) return;
    setBusy(target);
    try {
      const supabase = createClient();
      const { error } = await supabase.rpc('transition_vehicle', {
        p_vehicle_id: vehicleId,
        p_to: target,
        p_completed_at: target === 'ready' ? new Date().toISOString() : null,
      });
      if (error) {
        toast.error(`Não foi possível alterar o status: ${error.message}`);
        return;
      }
      toast.success(`Status alterado para "${label}".`);
      router.refresh();
    } catch {
      toast.error('Não foi possível alterar o status.');
    } finally {
      setBusy(null);
    }
  }

  async function markReady(notify = true) {
    if (notify && !window.confirm('Marcar o veículo como pronto? Uma mensagem de WhatsApp será enfileirada.')) {
      return;
    }
    setBusy(notify ? 'ready' : 'silent');
    try {
      const supabase = createClient();
      const { error } = await supabase.rpc(notify ? 'mark_vehicle_ready' : 'mark_vehicle_ready_without_notification', { p_vehicle_id: vehicleId });
      if (error) {
        toast.error(`Não foi possível marcar como pronto: ${error.message}`);
        return;
      }
      toast.success(notify ? 'Veículo marcado como pronto.' : 'Veículo pronto. Envio não necessário.');
      router.refresh();
    } catch {
      toast.error('Não foi possível marcar como pronto.');
    } finally {
      setBusy(null);
    }
  }

  if (transitions.length === 0) {
    return <p className="text-xs text-fg-muted">Nenhuma transição disponível.</p>;
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {transitions.includes('ready') && status !== 'ready' ? (
        <Button type="button" size="sm" onClick={() => void markReady()} disabled={busy !== null}>
          {busy === 'ready' ? 'Marcando…' : 'Marcar como pronto'}
        </Button>
      ) : null}
      {transitions.includes('ready') && status !== 'ready' ? (
        <Button type="button" size="sm" variant="outline" onClick={() => void markReady(false)} disabled={busy !== null}>
          {busy === 'silent' ? 'Marcando…' : 'Pronto sem avisar'}
        </Button>
      ) : null}
      {transitions
        .filter((target) => target !== 'ready')
        .map((target) => (
          <Button
            key={target}
            type="button"
            size="sm"
            variant="outline"
            disabled={busy !== null}
            onClick={() => changeStatus(target)}
          >
            {busy === target
                ? 'Alterando…'
                : target === 'waiting'
                    ? 'Voltar para aguardando'
                    : target === 'processing_error'
                      ? 'Marcar erro'
                      : statusLabel(target)}
          </Button>
        ))}
    </div>
  );
}
