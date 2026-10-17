export const VEHICLE_STATUSES = ['waiting', 'washing', 'ready', 'processing_error'] as const;
export type VehicleStatus = (typeof VEHICLE_STATUSES)[number];

export const PLATE_STATUSES = ['confirmed', 'ocr', 'unknown', 'needs_review'] as const;
export type PlateStatus = (typeof PLATE_STATUSES)[number];

export const MESSAGE_SOURCES = ['live', 'import'] as const;
export type MessageSource = (typeof MESSAGE_SOURCES)[number];

export const MESSAGE_KINDS = ['image', 'text', 'system', 'other'] as const;
export type MessageKind = (typeof MESSAGE_KINDS)[number];

export const OUTBOX_STATUSES = ['pending', 'sending', 'sent', 'failed', 'cancelled'] as const;
export type OutboxStatus = (typeof OUTBOX_STATUSES)[number];

export const OUTBOX_KINDS = ['ready_reply'] as const;
export type OutboxKind = (typeof OUTBOX_KINDS)[number];

export const JOB_TYPES = ['ocr', 'associate'] as const;
export type JobType = (typeof JOB_TYPES)[number];

export const JOB_STATUSES = ['pending', 'processing', 'done', 'failed'] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

export const USER_ROLES = ['admin', 'operator'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const CONNECTION_STATUSES = ['disconnected', 'connecting', 'connected', 'error'] as const;
export type ConnectionStatus = (typeof CONNECTION_STATUSES)[number];

export const WHATSAPP_MODES = ['simulation', 'real'] as const;
export type WhatsAppMode = (typeof WHATSAPP_MODES)[number];

export const RELATION_KINDS = ['photo', 'delivery_time', 'confirmation', 'related'] as const;
export type RelationKind = (typeof RELATION_KINDS)[number];

export const PLATE_FORMATS = ['mercosul', 'antiga'] as const;
export type PlateFormat = (typeof PLATE_FORMATS)[number];

export interface Profile {
  id: string;
  email: string;
  fullName: string | null;
  role: UserRole;
  createdAt: Date;
  updatedAt: Date;
}

export interface Employee {
  id: string;
  name: string;
  whatsappSenderId: string | null;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface BusinessSettings {
  businessName: string;
  timezone: string;
  workingDays: number[];
  workdayHours: number;
  associationWindowMinutes: number;
  deliveryWarningMinutes: number;
  lowOcrConfidence: number;
  whatsappGroupJid: string | null;
  whatsappMode: WhatsAppMode;
  updatedAt: Date | null;
}

export const DEFAULT_BUSINESS_SETTINGS: BusinessSettings = {
  businessName: 'Quality 10',
  timezone: 'America/Sao_Paulo',
  workingDays: [1, 2, 3, 4, 5, 6],
  workdayHours: 8,
  associationWindowMinutes: 15,
  deliveryWarningMinutes: 30,
  lowOcrConfidence: 0.75,
  whatsappGroupJid: null,
  whatsappMode: 'simulation',
  updatedAt: null,
};

export interface WhatsAppMessage {
  id: string;
  messageKey: string;
  messageId: string | null;
  chatJid: string;
  senderId: string | null;
  senderName: string | null;
  messageTs: Date;
  kind: MessageKind;
  body: string | null;
  mediaPath: string | null;
  quotedMessageKey: string | null;
  extractedDeliveryTime: Date | null;
  source: MessageSource;
  createdAt: Date;
}

export interface Vehicle {
  id: string;
  plate: string | null;
  plateRaw: string | null;
  plateStatus: PlateStatus;
  photoMessageId: string | null;
  photoPath: string | null;
  employeeId: string | null;
  employeeName: string | null;
  receivedAt: Date;
  predictedDeliveryAt: Date | null;
  washingStartedAt: Date | null;
  completedAt: Date | null;
  status: VehicleStatus;
  source: MessageSource;
  historical: boolean;
  originalMessageKey: string | null;
  ocrConfidence: number | null;
  whatsappSendStatus: string | null;
  needsReview: boolean;
  notes: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface VehicleEvent {
  id: string;
  vehicleId: string;
  type: string;
  payload: Record<string, unknown>;
  actorId: string | null;
  createdAt: Date;
}

export interface OutboxItem {
  id: string;
  vehicleId: string | null;
  kind: OutboxKind;
  quotedMessageKey: string | null;
  body: string;
  status: OutboxStatus;
  attempts: number;
  maxAttempts: number;
  idempotencyKey: string;
  lastError: string | null;
  requestedAt: Date;
  sentAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ProcessingJob {
  id: string;
  type: JobType;
  status: JobStatus;
  payload: Record<string, unknown>;
  result: Record<string, unknown> | null;
  error: string | null;
  attempts: number;
  lockedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ConnectionState {
  mode: WhatsAppMode;
  status: ConnectionStatus;
  lastConnectedAt: Date | null;
  lastError: string | null;
  updatedAt: Date | null;
}

export interface VehicleMessageLink {
  vehicleId: string;
  messageId: string;
  relation: RelationKind;
}
