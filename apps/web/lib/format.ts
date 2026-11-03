import type {
  ConnectionStatus,
  MessageKind,
  OutboxStatus,
  PlateStatus,
  RelationKind,
  UserRole,
  VehicleStatus,
  WhatsAppMode,
} from '@quality10/shared';
import {
  DEFAULT_TZ,
  detectPlateFormat,
  formatInTz,
  formatPlate,
  minutesBetween,
  vehicleStatusSchema,
} from '@/lib/shared';

export function formatDate(date: Date | null, tz: string = DEFAULT_TZ): string {
  if (!date) return '—';
  return formatInTz(date, 'dd/MM/yyyy', tz);
}

export function formatTime(date: Date | null, tz: string = DEFAULT_TZ): string {
  if (!date) return '—';
  return formatInTz(date, 'HH:mm', tz);
}

export function formatDateTime(date: Date | null, tz: string = DEFAULT_TZ): string {
  if (!date) return '—';
  return formatInTz(date, 'dd/MM/yyyy HH:mm', tz);
}

export function formatMinutesTotal(minutes: number): string {
  const total = Math.max(0, Math.round(minutes));
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  if (hours === 0) return `${rest}min`;
  return `${hours}h ${String(rest).padStart(2, '0')}min`;
}

export function truncate(input: string, max: number): string {
  return input.length <= max ? input : `${input.slice(0, max)}…`;
}

export function waitLabel(receivedAt: Date, now: Date): string {
  return formatMinutesTotal(minutesBetween(receivedAt, now));
}

export function statusLabel(status: VehicleStatus): string {
  switch (status) {
    case 'waiting':
    case 'washing':
      return 'Aguardando';
    case 'ready':
      return 'Pronto';
    case 'processing_error':
      return 'Erro de processamento';
  }
}

export function plateStatusLabel(status: PlateStatus): string {
  switch (status) {
    case 'confirmed':
      return 'Confirmada';
    case 'ocr':
      return 'OCR';
    case 'unknown':
      return 'Desconhecida';
    case 'needs_review':
      return 'Não confirmada';
  }
}

export function plateKindLabel(plate: string | null | undefined): string {
  return detectPlateFormat(plate ?? '') === 'codigo' ? 'Código' : 'Placa';
}

export function outboxStatusLabel(status: OutboxStatus): string {
  switch (status) {
    case 'pending':
      return 'Pendente';
    case 'sending':
      return 'Enviando';
    case 'sent':
      return 'Enviado';
    case 'failed':
      return 'Falhou';
    case 'cancelled':
      return 'Cancelado';
  }
}

export function connectionStatusLabel(status: ConnectionStatus): string {
  switch (status) {
    case 'disconnected':
      return 'Desconectado';
    case 'connecting':
      return 'Conectando';
    case 'connected':
      return 'Conectado';
    case 'error':
      return 'Erro de conexão';
  }
}

export function whatsappModeLabel(mode: WhatsAppMode): string {
  return mode === 'simulation' ? 'Simulação' : 'Real';
}

export function relationLabel(relation: RelationKind): string {
  switch (relation) {
    case 'photo':
      return 'Foto';
    case 'delivery_time':
      return 'Previsão';
    case 'confirmation':
      return 'Confirmação';
    case 'related':
      return 'Relacionada';
  }
}

export function messageKindLabel(kind: MessageKind): string {
  switch (kind) {
    case 'image':
      return 'Imagem';
    case 'text':
      return 'Texto';
    case 'system':
      return 'Sistema';
    case 'other':
      return 'Outro';
  }
}

export function roleLabel(role: UserRole): string {
  return role === 'admin' ? 'Administrador' : 'Operador';
}

export type DeliveryTone = 'late' | 'soon' | 'ok' | 'none';

export function deliveryTone(
  predictedDeliveryAt: Date | null,
  status: VehicleStatus,
  now: Date,
  deliveryWarningMinutes: number,
): DeliveryTone {
  if (status === 'ready' || !predictedDeliveryAt) return 'none';
  const diff = predictedDeliveryAt.getTime() - now.getTime();
  if (diff < 0) return 'late';
  if (diff <= deliveryWarningMinutes * 60_000) return 'soon';
  return 'ok';
}

const MONTH_LABELS = [
  'jan',
  'fev',
  'mar',
  'abr',
  'mai',
  'jun',
  'jul',
  'ago',
  'set',
  'out',
  'nov',
  'dez',
];

export function formatMonthKey(month: string): string {
  const [year, mm] = month.split('-');
  const index = Number(mm) - 1;
  if (!year || Number.isNaN(index) || index < 0 || index > 11) return month;
  return `${MONTH_LABELS[index]}/${year}`;
}

export function formatDayKey(dateKey: string, tz: string = DEFAULT_TZ): string {
  const [year, month, day] = dateKey.split('-').map(Number);
  if (!year || !month || !day) return dateKey;
  const date = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  return formatInTz(date, 'dd/MM', tz);
}

function parseStatus(value: unknown): VehicleStatus | null {
  const parsed = vehicleStatusSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/** Identificador exibido para o veículo: placa, ou o sufixo do chassi (o que aparece no vidro). */
export function vehicleIdentifier(vehicle: {
  plate: string | null;
  vin: string | null;
  vinSuffix: string | null;
}): string {
  if (vehicle.plate) return formatPlate(vehicle.plate);
  const suffix = vehicle.vinSuffix ?? vehicle.vin?.slice(-8) ?? null;
  if (suffix) return `Chassi final ${suffix}`;
  return 'Sem identificação';
}

export function eventLabel(type: string, payload: Record<string, unknown>): string {
  const from = parseStatus(payload.from);
  const to = parseStatus(payload.to);
  switch (type) {
    case 'created_manual':
      return 'Cadastrado manualmente';
    case 'status_changed':
      if (from && to) return `Status alterado: ${statusLabel(from)} → ${statusLabel(to)}`;
      if (to) return `Status alterado para ${statusLabel(to)}`;
      return 'Status alterado';
    case 'plate_corrected':
      return `Placa corrigida: ${String(payload.from ?? '—')} → ${String(payload.to ?? '—')}`;
    case 'vin_corrected':
      return `Chassi corrigido: ${String(payload.from ?? '—')} → ${String(payload.to ?? '—')}`;
    case 'vehicle_list_updated':
      return 'Atualizado pela lista de entregas';
    case 'vehicle_created':
      return payload.source === 'list'
        ? 'Criado pela lista de entregas'
        : type;
    case 'send_retry_requested':
      return 'Reenvio de WhatsApp solicitado';
    default:
      return type;
  }
}
