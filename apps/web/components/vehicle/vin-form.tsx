'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { parseReportedChassis, parseVin } from '@/lib/shared';
import { createClient } from '@/lib/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

interface VinFormProps {
  vehicleId: string;
  currentVin: string | null;
}

const VIN_ERRORS: Record<string, string> = {
  vin_already_registered: 'Este chassi já está em outro veículo.',
  invalid_vin: 'Chassi inválido.',
};

export function VinForm({ vehicleId, currentVin }: VinFormProps) {
  const router = useRouter();
  const [vin, setVin] = useState(currentVin ?? '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const reported = parseReportedChassis(vin);
    if (!reported) {
      setError('Informe o código de chassi com 9 a 16 caracteres ou o VIN completo com 17, sem I, O ou Q.');
      return;
    }
    const fullVin = parseVin(reported);
    if (fullVin && !fullVin.checkDigitValid) {
      setError('Dígito verificador inválido: confira o chassi.');
      return;
    }
    setLoading(true);
    try {
      const supabase = createClient();
      const { error: rpcError } = await supabase.rpc('update_vehicle_vin', {
        p_vehicle_id: vehicleId,
        p_vin: reported,
      });
      if (rpcError) {
        const message = VIN_ERRORS[rpcError.message] ?? rpcError.message;
        setError(message);
        toast.error(`Não foi possível corrigir o chassi: ${message}`);
        return;
      }
      toast.success('Chassi atualizado.');
      router.refresh();
    } catch {
      setError('Erro inesperado ao corrigir o chassi.');
      toast.error('Erro inesperado ao corrigir o chassi.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-2">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="vin" className="sr-only">
          Chassi
        </Label>
        <Input
          id="vin"
          value={vin}
          onChange={(event) => setVin(event.target.value)}
          placeholder="LVUGTBHD6VD030171"
          maxLength={20}
        />
      </div>
      <Button type="submit" size="sm" variant="outline" disabled={loading} className="self-start">
        {loading ? 'Salvando…' : 'Corrigir chassi'}
      </Button>
      {error ? <p className="text-xs text-danger">{error}</p> : null}
    </form>
  );
}
