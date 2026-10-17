'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { plateInputSchema } from '@/lib/shared';
import { createClient } from '@/lib/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

interface PlateFormProps {
  vehicleId: string;
  currentPlate: string | null;
}

export function PlateForm({ vehicleId, currentPlate }: PlateFormProps) {
  const router = useRouter();
  const [plate, setPlate] = useState(currentPlate ?? '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const parsed = plateInputSchema.safeParse(plate);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Placa inválida');
      return;
    }
    setLoading(true);
    try {
      const supabase = createClient();
      const { error: rpcError } = await supabase.rpc('update_vehicle_plate', {
        p_vehicle_id: vehicleId,
        p_plate: parsed.data,
        p_plate_status: 'confirmed',
      });
      if (rpcError) {
        setError(rpcError.message);
        toast.error(`Não foi possível corrigir a placa: ${rpcError.message}`);
        return;
      }
      toast.success('Placa corrigida.');
      router.refresh();
    } catch {
      setError('Erro inesperado ao corrigir a placa.');
      toast.error('Erro inesperado ao corrigir a placa.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-2">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="plate" className="sr-only">
          Nova placa
        </Label>
        <Input
          id="plate"
          value={plate}
          onChange={(event) => setPlate(event.target.value)}
          placeholder="ABC1D23"
        />
      </div>
      <Button type="submit" size="sm" variant="outline" disabled={loading} className="self-start">
        {loading ? 'Salvando…' : 'Corrigir placa'}
      </Button>
      {error ? <p className="text-xs text-danger">{error}</p> : null}
    </form>
  );
}
