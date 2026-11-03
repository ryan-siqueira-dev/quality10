import { parseVin, plateInputSchema, vehicleNotesSchema } from '@/lib/shared';
import { fromDatetimeLocal } from '@/lib/datetime';

interface ManualVehicleInput {
  plate: string;
  vin: string;
  employeeId: string | null;
  employeeName: string | null;
  predicted: string;
  notes: string;
  timezone: string;
}

export function parseManualVehicle(input: ManualVehicleInput) {
  if (!input.plate.trim() && !input.vin.trim()) return { error: 'Informe a placa ou o chassi.' };
  const plate = input.plate.trim() ? plateInputSchema.safeParse(input.plate) : null;
  if (plate && !plate.success) return { error: plate.error.issues[0]?.message ?? 'Placa inválida.' };
  const vin = input.vin.trim() ? parseVin(input.vin) : null;
  if (input.vin.trim() && (!vin || !vin.checkDigitValid)) return { error: 'Chassi inválido: confira os 17 caracteres e o dígito verificador.' };
  const predictedDeliveryAt = fromDatetimeLocal(input.predicted, input.timezone);
  if (input.predicted && !predictedDeliveryAt) return { error: 'Previsão de entrega inválida.' };
  const details = vehicleNotesSchema.safeParse({
    employeeId: input.employeeId,
    employeeName: input.employeeName,
    predictedDeliveryAt,
    notes: input.notes.trim() || undefined,
  });
  if (!details.success) return { error: 'Confira o funcionário, a previsão e as observações.' };
  return { data: { plate: plate?.data ?? null, vin: vin?.vin ?? null, ...details.data, notes: details.data.notes ?? null } };
}
