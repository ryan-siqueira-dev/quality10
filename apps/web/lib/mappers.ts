import type {
  BusinessSettings,
  ConnectionState,
  Employee,
  OutboxItem,
  ProcessingJob,
  Profile,
  Vehicle,
  VehicleEvent,
  WhatsAppMessage,
} from '@quality10/shared';
import { safeDate } from '@/lib/shared';
import type {
  BusinessSettingsRow,
  ConnectionStateRow,
  EmployeeRow,
  Numeric,
  OutboxRow,
  ProcessingJobRow,
  ProfileRow,
  VehicleEventRow,
  VehicleRow,
  WhatsAppMessageRow,
} from '@/lib/db-types';

function requiredDate(value: string): Date {
  return new Date(value);
}

function optionalDate(value: string | null): Date | null {
  return safeDate(value);
}

function optionalNumber(value: Numeric | null): number | null {
  if (value === null) return null;
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

export function mapProfile(row: ProfileRow): Profile {
  return {
    id: row.id,
    email: row.email,
    fullName: row.full_name,
    role: row.role,
    createdAt: requiredDate(row.created_at),
    updatedAt: requiredDate(row.updated_at),
  };
}

export function mapEmployee(row: EmployeeRow): Employee {
  return {
    id: row.id,
    name: row.name,
    whatsappSenderId: row.whatsapp_sender_id,
    active: row.active,
    createdAt: requiredDate(row.created_at),
    updatedAt: requiredDate(row.updated_at),
  };
}

export function mapBusinessSettings(row: BusinessSettingsRow): BusinessSettings {
  return {
    businessName: row.business_name,
    timezone: row.timezone,
    workingDays: [...row.working_days],
    workdayHours: row.workday_hours,
    associationWindowMinutes: row.association_window_minutes,
    deliveryWarningMinutes: row.delivery_warning_minutes,
    lowOcrConfidence: Number(row.low_ocr_confidence),
    whatsappGroupJid: row.whatsapp_group_jid,
    whatsappMode: row.whatsapp_mode,
    updatedAt: optionalDate(row.updated_at),
  };
}

export function mapConnectionState(row: ConnectionStateRow): ConnectionState {
  return {
    mode: row.mode,
    status: row.status,
    lastConnectedAt: optionalDate(row.last_connected_at),
    lastError: row.last_error,
    updatedAt: optionalDate(row.updated_at),
  };
}

export function mapVehicle(row: VehicleRow): Vehicle {
  return {
    id: row.id,
    plate: row.plate,
    plateRaw: row.plate_raw,
    plateStatus: row.plate_status,
    vin: row.vin,
    vinSuffix: row.vin_suffix,
    model: row.model,
    color: row.color,
    photoMessageId: row.photo_message_id,
    photoPath: row.photo_path,
    employeeId: row.employee_id,
    employeeName: row.employee_name,
    receivedAt: requiredDate(row.received_at),
    predictedDeliveryAt: optionalDate(row.predicted_delivery_at),
    washingStartedAt: optionalDate(row.washing_started_at),
    completedAt: optionalDate(row.completed_at),
    status: row.status,
    originalMessageKey: row.original_message_key,
    ocrConfidence: optionalNumber(row.ocr_confidence),
    whatsappSendStatus: row.whatsapp_send_status,
    needsReview: row.needs_review,
    notes: row.notes,
    createdAt: requiredDate(row.created_at),
    updatedAt: requiredDate(row.updated_at),
  };
}

export function mapWhatsAppMessage(row: WhatsAppMessageRow): WhatsAppMessage {
  return {
    id: row.id,
    messageKey: row.message_key,
    messageId: row.message_id,
    chatJid: row.chat_jid,
    senderId: row.sender_id,
    senderName: row.sender_name,
    messageTs: requiredDate(row.message_ts),
    kind: row.kind,
    body: row.body,
    mediaPath: row.media_path,
    quotedMessageKey: row.quoted_message_key,
    extractedDeliveryTime: optionalDate(row.extracted_delivery_time),
    createdAt: requiredDate(row.created_at),
  };
}

export function mapVehicleEvent(row: VehicleEventRow): VehicleEvent {
  return {
    id: row.id,
    vehicleId: row.vehicle_id,
    type: row.type,
    payload: row.payload ?? {},
    actorId: row.actor_id,
    createdAt: requiredDate(row.created_at),
  };
}

export function mapOutboxItem(row: OutboxRow): OutboxItem {
  return {
    id: row.id,
    vehicleId: row.vehicle_id,
    kind: row.kind,
    quotedMessageKey: row.quoted_message_key,
    body: row.body,
    status: row.status,
    attempts: row.attempts,
    maxAttempts: row.max_attempts,
    idempotencyKey: row.idempotency_key,
    lastError: row.last_error,
    requestedAt: requiredDate(row.requested_at),
    sentAt: optionalDate(row.sent_at),
    createdAt: requiredDate(row.created_at),
    updatedAt: requiredDate(row.updated_at),
  };
}

export function mapProcessingJob(row: ProcessingJobRow): ProcessingJob {
  return {
    id: row.id,
    type: row.type,
    status: row.status,
    payload: row.payload ?? {},
    result: row.result,
    error: row.error,
    attempts: row.attempts,
    lockedAt: optionalDate(row.locked_at),
    createdAt: requiredDate(row.created_at),
    updatedAt: requiredDate(row.updated_at),
  };
}
