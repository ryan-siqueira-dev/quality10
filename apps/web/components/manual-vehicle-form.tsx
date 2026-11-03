'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { parseManualVehicle } from '@/lib/manual-vehicle';
import { createClient } from '@/lib/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';

interface Props { employees: { id: string; name: string }[]; timezone: string }

export function ManualVehicleForm({ employees, timezone }: Props) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [plate, setPlate] = useState('');
  const [vin, setVin] = useState('');
  const [employee, setEmployee] = useState('');
  const [employeeName, setEmployeeName] = useState('');
  const [predicted, setPredicted] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    const result = parseManualVehicle({ plate, vin, employeeId: employee && employee !== 'free' ? employee : null,
      employeeName: employee === 'free' ? employeeName.trim() || null : null, predicted, notes, timezone });
    if (!result.data) { setError(result.error ?? 'Confira os dados.'); return; }
    setLoading(true);
    try {
      const { error: rpcError } = await createClient().rpc('create_manual_vehicle', {
        p_plate: result.data.plate, p_vin: result.data.vin,
        p_employee_id: result.data.employeeId ?? null, p_employee_name: result.data.employeeName ?? null,
        p_predicted_delivery_at: result.data.predictedDeliveryAt ?? null, p_notes: result.data.notes,
      });
      if (rpcError) {
        const messages: Record<string, string> = { vin_already_registered: 'Este chassi já está em outro veículo.', employee_not_available: 'Este funcionário não está mais disponível.', invalid_plate: 'Placa inválida.', invalid_vin: 'Chassi inválido.' };
        setError(messages[rpcError.message] ?? 'Não foi possível cadastrar o veículo. Tente novamente.');
        return;
      }
      setPlate(''); setVin(''); setEmployee(''); setEmployeeName(''); setPredicted(''); setNotes(''); setOpen(false);
      toast.success('Veículo adicionado à fila.');
      router.refresh();
    } catch { setError('Não foi possível cadastrar o veículo. Tente novamente.'); }
    finally { setLoading(false); }
  }

  return <div>
    <Button type="button" variant="outline" onClick={() => setOpen(!open)} aria-expanded={open} aria-controls="manual-vehicle-form">{open ? 'Cancelar cadastro' : 'Adicionar por placa ou chassi'}</Button>
    {open ? <form id="manual-vehicle-form" onSubmit={submit} className="mt-3 flex flex-col gap-3 rounded-md border border-border bg-card p-4">
      <p className="text-sm text-fg-muted">Informe pelo menos a placa ou o chassi.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5"><Label htmlFor="manual-plate">Placa ou código</Label><Input id="manual-plate" value={plate} onChange={(e) => setPlate(e.target.value)} placeholder="ABC1D23" maxLength={32} /></div>
        <div className="flex flex-col gap-1.5"><Label htmlFor="manual-vin">Chassi</Label><Input id="manual-vin" value={vin} onChange={(e) => setVin(e.target.value)} placeholder="LVUGTBHD6VD030171" maxLength={20} /></div>
        <div className="flex flex-col gap-1.5"><Label htmlFor="manual-employee">Funcionário</Label><select id="manual-employee" value={employee} onChange={(e) => setEmployee(e.target.value)} className="h-8 rounded-md border border-input bg-card px-2.5 text-sm text-fg-default"><option value="">Sem funcionário</option>{employees.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}<option value="free">Outro (nome livre)</option></select></div>
        {employee === 'free' ? <div className="flex flex-col gap-1.5"><Label htmlFor="manual-name">Nome do funcionário</Label><Input id="manual-name" maxLength={80} value={employeeName} onChange={(e) => setEmployeeName(e.target.value)} /></div> : null}
        <div className="flex flex-col gap-1.5"><Label htmlFor="manual-predicted">Previsão de entrega</Label><Input id="manual-predicted" type="datetime-local" value={predicted} onChange={(e) => setPredicted(e.target.value)} /><p className="text-xs text-fg-muted">Fuso: {timezone}</p></div>
      </div>
      <div className="flex flex-col gap-1.5"><Label htmlFor="manual-notes">Observações</Label><Textarea id="manual-notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} maxLength={2000} /></div>
      {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
      <div><Button type="submit" disabled={loading}>{loading ? 'Salvando…' : 'Adicionar à fila'}</Button></div>
    </form> : null}
  </div>;
}
