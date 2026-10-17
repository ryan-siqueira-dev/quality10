'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { CheckCircle2Icon, DropletsIcon } from 'lucide-react';
import { toast } from 'sonner';
import type { VehicleStatus } from '@quality10/shared';
import { canTransition } from '@/lib/transitions';
import { createClient } from '@/lib/supabase/client';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

interface QueueActionsProps {
  vehicleId: string;
  status: VehicleStatus;
}

export function QueueActions({ vehicleId, status }: QueueActionsProps) {
  const router = useRouter();
  const [busy, setBusy] = useState<'ready' | 'washing' | null>(null);

  async function markReady() {
    setBusy('ready');
    try {
      const supabase = createClient();
      const { error } = await supabase.rpc('mark_vehicle_ready', { p_vehicle_id: vehicleId });
      if (error) {
        toast.error(`Não foi possível marcar como pronto: ${error.message}`);
        return;
      }
      toast.success('Veículo marcado como pronto.');
      router.refresh();
    } catch {
      toast.error('Não foi possível marcar como pronto.');
    } finally {
      setBusy(null);
    }
  }

  async function startWashing() {
    setBusy('washing');
    try {
      const supabase = createClient();
      const { error } = await supabase.rpc('transition_vehicle', {
        p_vehicle_id: vehicleId,
        p_to: 'washing',
        p_washing_started_at: new Date().toISOString(),
        p_completed_at: null,
      });
      if (error) {
        toast.error(`Não foi possível iniciar a lavagem: ${error.message}`);
        return;
      }
      toast.success('Lavagem iniciada.');
      router.refresh();
    } catch {
      toast.error('Não foi possível iniciar a lavagem.');
    } finally {
      setBusy(null);
    }
  }

  if (status === 'ready') {
    return (
      <Badge variant="secondary">
        <CheckCircle2Icon />
        Pronto
      </Badge>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        size="sm"
        onClick={markReady}
        disabled={busy !== null}
        aria-label="Marcar como pronto"
      >
        <CheckCircle2Icon />
        {busy === 'ready' ? 'Marcando…' : 'Marcar como pronto'}
      </Button>
      {canTransition(status, 'washing') ? (
        <Button
          size="sm"
          variant="outline"
          onClick={startWashing}
          disabled={busy !== null}
          aria-label="Iniciar lavagem"
        >
          <DropletsIcon />
          {busy === 'washing' ? 'Iniciando…' : 'Iniciar lavagem'}
        </Button>
      ) : null}
    </div>
  );
}
