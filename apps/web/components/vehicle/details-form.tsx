'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { vehicleNotesSchema } from '@/lib/shared';
import { fromDatetimeLocal, toDatetimeLocal } from '@/lib/datetime';
import { createClient } from '@/lib/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';

const FREE_EMPLOYEE = 'free';
const NO_EMPLOYEE = 'none';

export interface EmployeeOption {
  id: string;
  name: string;
}

interface DetailsFormProps {
  vehicleId: string;
  employees: EmployeeOption[];
  initialEmployeeId: string | null;
  initialEmployeeName: string | null;
  initialPredictedDeliveryAt: string;
  initialNotes: string;
  timezone: string;
}

export function DetailsForm({
  vehicleId,
  employees,
  initialEmployeeId,
  initialEmployeeName,
  initialPredictedDeliveryAt,
  initialNotes,
  timezone,
}: DetailsFormProps) {
  const router = useRouter();
  const initialMode = initialEmployeeId
    ? initialEmployeeId
    : initialEmployeeName
      ? FREE_EMPLOYEE
      : NO_EMPLOYEE;
  const [employeeMode, setEmployeeMode] = useState(initialMode);
  const [freeName, setFreeName] = useState(initialEmployeeName ?? '');
  const [predicted, setPredicted] = useState(toDatetimeLocal(initialPredictedDeliveryAt, timezone));
  const [notes, setNotes] = useState(initialNotes);
  const [loading, setLoading] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrors([]);
    const selectedEmployee = employees.find((employee) => employee.id === employeeMode);
    const employeeId = selectedEmployee ? selectedEmployee.id : null;
    const employeeName = selectedEmployee
      ? selectedEmployee.name
      : employeeMode === FREE_EMPLOYEE
        ? freeName.trim() || null
        : null;
    const predictedDeliveryAt = fromDatetimeLocal(predicted, timezone);

    const parsed = vehicleNotesSchema.safeParse({
      notes: notes.trim() || undefined,
      employeeId,
      employeeName,
      predictedDeliveryAt,
    });
    if (!parsed.success) {
      setErrors(parsed.error.issues.map((issue) => issue.message));
      return;
    }

    setLoading(true);
    try {
      const supabase = createClient();
      const { error: updateError } = await supabase.rpc('update_vehicle_details', {
        p_vehicle_id: vehicleId,
        p_employee_id: parsed.data.employeeId ?? null,
        p_employee_name: parsed.data.employeeName ?? null,
        p_predicted_delivery_at: parsed.data.predictedDeliveryAt ?? null,
        p_notes: parsed.data.notes ?? null,
      });
      if (updateError) {
        setErrors([updateError.message]);
        toast.error(`Não foi possível salvar: ${updateError.message}`);
        return;
      }
      toast.success('Dados do veículo atualizados.');
      router.refresh();
    } catch {
      setErrors(['Erro inesperado ao salvar.']);
      toast.error('Erro inesperado ao salvar.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="employee-mode" className="text-xs font-semibold text-fg-default">
            Funcionário
          </Label>
          <select
            id="employee-mode"
            value={employeeMode}
            onChange={(event) => setEmployeeMode(event.target.value)}
            className="h-8 rounded-md border border-input bg-card px-2.5 text-sm text-fg-default outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <option value={NO_EMPLOYEE}>Sem funcionário</option>
            {employees.map((employee) => (
              <option key={employee.id} value={employee.id}>
                {employee.name}
              </option>
            ))}
            <option value={FREE_EMPLOYEE}>Outro (nome livre)</option>
          </select>
        </div>
        {employeeMode === FREE_EMPLOYEE ? (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="employee-name" className="text-xs font-semibold text-fg-default">
              Nome do funcionário
            </Label>
            <Input
              id="employee-name"
              value={freeName}
              onChange={(event) => setFreeName(event.target.value)}
              placeholder="Nome"
            />
          </div>
        ) : null}
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="predicted" className="text-xs font-semibold text-fg-default">
            Previsão de entrega
          </Label>
          <Input
            id="predicted"
            type="datetime-local"
            value={predicted}
            onChange={(event) => setPredicted(event.target.value)}
          />
          <p className="text-xs text-fg-muted">Fuso: {timezone}</p>
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="notes" className="text-xs font-semibold text-fg-default">
          Notas
        </Label>
        <Textarea
          id="notes"
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
          placeholder="Observações sobre o veículo ou o cliente"
          rows={3}
        />
      </div>
      {errors.length > 0 ? (
        <ul className="text-xs text-danger">
          {errors.map((message) => (
            <li key={message}>{message}</li>
          ))}
        </ul>
      ) : null}
      <div>
        <Button type="submit" size="sm" disabled={loading}>
          {loading ? 'Salvando…' : 'Salvar alterações'}
        </Button>
      </div>
    </form>
  );
}
