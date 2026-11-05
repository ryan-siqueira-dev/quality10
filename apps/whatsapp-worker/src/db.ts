import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type {
  ConnectionStatus,
  JobType,
  MessageKind,
  OutboxStatus,
  PlateStatus,
  RelationKind,
  WhatsAppMode,
} from '@quality10/shared';

export const PHOTO_BUCKET = 'vehicle-photos';

export interface BusinessSettingsRecord {
  businessName: string;
  timezone: string;
  associationWindowMinutes: number;
  lowOcrConfidence: number;
  whatsappGroupJid: string | null;
}

export interface MessageRecord {
  interpretWithAi?: boolean;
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
}

export interface MessageInsert {
  interpretWithAi?: boolean;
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
}

export interface VehicleIdentity {
  plate: string | null;
  vin: string | null;
  vinSuffix: string | null;
}

export interface VehicleRecord {
  id: string;
  plate: string | null;
  plateStatus: PlateStatus;
  vin: string | null;
  vinSuffix: string | null;
  model: string | null;
  color: string | null;
  photoMessageId: string | null;
  photoPath: string | null;
  employeeId: string | null;
  employeeName: string | null;
  receivedAt: Date;
  predictedDeliveryAt: Date | null;
  originalMessageKey: string | null;
  ocrConfidence: number | null;
  whatsappSendStatus: string | null;
  needsReview: boolean;
  notes: string | null;
}

export interface VehicleInsert {
  plate: string | null;
  plateRaw: string | null;
  plateStatus: PlateStatus;
  vin?: string | null;
  vinSuffix?: string | null;
  model?: string | null;
  color?: string | null;
  notes?: string | null;
  photoMessageId: string | null;
  photoPath: string | null;
  employeeId: string | null;
  employeeName: string | null;
  receivedAt: Date;
  predictedDeliveryAt: Date | null;
  originalMessageKey: string | null;
  ocrConfidence: number | null;
  whatsappSendStatus: string | null;
  needsReview: boolean;
}

export interface VehiclePatch {
  plate?: string | null;
  plateRaw?: string | null;
  plateStatus?: PlateStatus;
  vin?: string | null;
  vinSuffix?: string | null;
  model?: string | null;
  color?: string | null;
  notes?: string | null;
  photoMessageId?: string | null;
  photoPath?: string | null;
  originalMessageKey?: string | null;
  employeeId?: string | null;
  employeeName?: string | null;
  predictedDeliveryAt?: Date | null;
  ocrConfidence?: number | null;
  whatsappSendStatus?: string | null;
  needsReview?: boolean;
}

export interface OutboxRecord {
  id: string;
  vehicleId: string | null;
  quotedMessageKey: string | null;
  body: string;
  status: OutboxStatus;
  attempts: number;
  maxAttempts: number;
  idempotencyKey: string;
  lastError: string | null;
  requestedAt: Date;
  sentAt: Date | null;
  updatedAt: Date;
}

export interface JobRecord {
  id: string;
  type: JobType;
  status: string;
  payload: Record<string, unknown>;
  result: Record<string, unknown> | null;
  error: string | null;
  attempts: number;
}

export interface EmployeeRecord {
  id: string;
  name: string;
  whatsappSenderId: string | null;
}

export interface ConnectionStateUpsert {
  mode: WhatsAppMode;
  status: ConnectionStatus;
  lastConnectedAt: Date | null;
  lastError: string | null;
}

export interface ConnectionStateRecord {
  mode: WhatsAppMode;
  status: ConnectionStatus;
  lastConnectedAt: Date | null;
  lastError: string | null;
}

export interface WorkerDb {
  getBusinessSettings(): Promise<BusinessSettingsRecord>;
  upsertConnectionState(state: ConnectionStateUpsert): Promise<void>;
  getConnectionState(): Promise<ConnectionStateRecord>;
  insertMessage(message: MessageInsert): Promise<{ id: string; inserted: boolean }>;
  listRecentMessages(chatJid: string, limit: number): Promise<MessageRecord[]>;
  getMessageByKey(messageKey: string): Promise<MessageRecord | null>;
  getMessageByMessageId(messageId: string): Promise<MessageRecord | null>;
  getMessagesByKeys(messageKeys: string[]): Promise<MessageRecord[]>;
  getVehicleMessageChats(vehicleId: string): Promise<string[]>;
  insertVehicle(vehicle: VehicleInsert): Promise<string>;
  updateVehicle(vehicleId: string, patch: VehiclePatch): Promise<void>;
  findVehicleById(vehicleId: string): Promise<VehicleRecord | null>;
  findVehicleByPhotoMessageId(photoMessageId: string): Promise<VehicleRecord | null>;
  findVehicleByOriginalMessageKey(messageKey: string): Promise<VehicleRecord | null>;
  findVehiclesByIdentity(identity: VehicleIdentity): Promise<VehicleRecord[]>;
  mergeVehicles(sourceVehicleId: string, targetVehicleId: string): Promise<void>;
  setWhatsappGroupJid(jid: string): Promise<void>;
  insertVehicleMessage(vehicleId: string, messageId: string, relation: RelationKind): Promise<void>;
  insertVehicleEvent(vehicleId: string, type: string, payload: Record<string, unknown>): Promise<void>;
  listEmployees(): Promise<EmployeeRecord[]>;
  insertJob(type: JobType, payload: Record<string, unknown>): Promise<string>;
  claimNextJob(): Promise<JobRecord | null>;
  completeJob(jobId: string, result: Record<string, unknown>): Promise<void>;
  failJob(jobId: string, error: string): Promise<void>;
  claimNextOutbox(staleBefore: Date, limit: number): Promise<OutboxRecord[]>;
  markOutboxSent(outboxId: string, sentAt: Date): Promise<void>;
  markOutboxFailed(outboxId: string, error: string, options?: { retryable?: boolean }): Promise<void>;
  uploadStorage(bucket: string, path: string, body: Buffer, contentType: string): Promise<void>;
  downloadStorage(bucket: string, path: string): Promise<Buffer>;
}

type RawRecord = Record<string, unknown>;

function asRecord(value: unknown): RawRecord {
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    return value as RawRecord;
  }
  return {};
}

function asRecordList(value: unknown): RawRecord[] {
  return Array.isArray(value) ? value.map(asRecord) : [];
}

function str(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function reqStr(value: unknown, field: string): string {
  const result = str(value);
  if (result === null) throw new Error(`invalid_row_${field}`);
  return result;
}

function num(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) {
    return Number(value);
  }
  return null;
}

function bool(value: unknown): boolean {
  return value === true || value === 'true';
}

function date(value: unknown): Date | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value === 'string') {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  return null;
}

function reqDate(value: unknown, field: string): Date {
  const result = date(value);
  if (result === null) throw new Error(`invalid_row_${field}`);
  return result;
}

function messageKind(value: unknown): MessageKind {
  const raw = str(value);
  if (raw === 'image' || raw === 'text' || raw === 'system' || raw === 'other') return raw;
  return 'other';
}

function plateStatus(value: unknown): PlateStatus {
  const raw = str(value);
  if (raw === 'confirmed' || raw === 'ocr' || raw === 'unknown' || raw === 'needs_review') {
    return raw;
  }
  return 'unknown';
}

function outboxStatus(value: unknown): OutboxStatus {
  const raw = str(value);
  if (
    raw === 'pending' ||
    raw === 'sending' ||
    raw === 'sent' ||
    raw === 'failed' ||
    raw === 'cancelled'
  ) {
    return raw;
  }
  return 'pending';
}

function connectionStatus(value: unknown): ConnectionStatus {
  const raw = str(value);
  if (
    raw === 'disconnected' ||
    raw === 'connecting' ||
    raw === 'connected' ||
    raw === 'error'
  ) {
    return raw;
  }
  return 'disconnected';
}

function whatsappMode(value: unknown): WhatsAppMode {
  return str(value) === 'real' ? 'real' : 'simulation';
}

function jobType(value: unknown): JobType {
  const raw = str(value);
  if (raw === 'ocr' || raw === 'associate') return raw;
  return 'associate';
}

function mapMessage(row: RawRecord): MessageRecord {
  return {
    id: reqStr(row.id, 'id'),
    messageKey: reqStr(row.message_key, 'message_key'),
    messageId: str(row.message_id),
    chatJid: reqStr(row.chat_jid, 'chat_jid'),
    senderId: str(row.sender_id),
    senderName: str(row.sender_name),
    messageTs: reqDate(row.message_ts, 'message_ts'),
    kind: messageKind(row.kind),
    body: str(row.body),
    mediaPath: str(row.media_path),
    quotedMessageKey: str(row.quoted_message_key),
    extractedDeliveryTime: date(row.extracted_delivery_time),
  };
}

function mapVehicle(row: RawRecord): VehicleRecord {
  return {
    id: reqStr(row.id, 'id'),
    plate: str(row.plate),
    plateStatus: plateStatus(row.plate_status),
    vin: str(row.vin),
    vinSuffix: str(row.vin_suffix),
    model: str(row.model),
    color: str(row.color),
    photoMessageId: str(row.photo_message_id),
    photoPath: str(row.photo_path),
    employeeId: str(row.employee_id),
    employeeName: str(row.employee_name),
    receivedAt: reqDate(row.received_at, 'received_at'),
    predictedDeliveryAt: date(row.predicted_delivery_at),
    originalMessageKey: str(row.original_message_key),
    ocrConfidence: num(row.ocr_confidence),
    whatsappSendStatus: str(row.whatsapp_send_status),
    needsReview: bool(row.needs_review),
    notes: str(row.notes),
  };
}

function mapOutbox(row: RawRecord): OutboxRecord {
  return {
    id: reqStr(row.id, 'id'),
    vehicleId: str(row.vehicle_id),
    quotedMessageKey: str(row.quoted_message_key),
    body: reqStr(row.body, 'body'),
    status: outboxStatus(row.status),
    attempts: num(row.attempts) ?? 0,
    maxAttempts: num(row.max_attempts) ?? 5,
    idempotencyKey: reqStr(row.idempotency_key, 'idempotency_key'),
    lastError: str(row.last_error),
    requestedAt: reqDate(row.requested_at, 'requested_at'),
    sentAt: date(row.sent_at),
    updatedAt: reqDate(row.updated_at, 'updated_at'),
  };
}

function mapJob(row: RawRecord): JobRecord {
  return {
    id: reqStr(row.id, 'id'),
    type: jobType(row.type),
    status: str(row.status) ?? 'pending',
    payload: asRecord(row.payload),
    result: row.result ? asRecord(row.result) : null,
    error: str(row.error),
    attempts: num(row.attempts) ?? 0,
  };
}

function mapEmployee(row: RawRecord): EmployeeRecord {
  return {
    id: reqStr(row.id, 'id'),
    name: reqStr(row.name, 'name'),
    whatsappSenderId: str(row.whatsapp_sender_id),
  };
}

function mapConnectionState(row: RawRecord): ConnectionStateRecord {
  return {
    mode: whatsappMode(row.mode),
    status: connectionStatus(row.status),
    lastConnectedAt: date(row.last_connected_at),
    lastError: str(row.last_error),
  };
}

function isoOrNull(value: Date | null | undefined): string | null {
  return value ? value.toISOString() : null;
}

function messageRowValues(message: MessageInsert): RawRecord {
  return {
    ...(message.interpretWithAi ? { interpret_with_ai: true } : {}),
    message_key: message.messageKey,
    message_id: message.messageId,
    chat_jid: message.chatJid,
    sender_id: message.senderId,
    sender_name: message.senderName,
    message_ts: message.messageTs.toISOString(),
    kind: message.kind,
    body: message.body,
    media_path: message.mediaPath,
    quoted_message_key: message.quotedMessageKey,
    extracted_delivery_time: isoOrNull(message.extractedDeliveryTime),
  };
}

function vehicleRowValues(vehicle: VehicleInsert): RawRecord {
  return {
    plate: vehicle.plate,
    plate_raw: vehicle.plateRaw,
    plate_status: vehicle.plateStatus,
    vin: vehicle.vin ?? null,
    vin_suffix: vehicle.vinSuffix ?? null,
    model: vehicle.model ?? null,
    color: vehicle.color ?? null,
    notes: vehicle.notes ?? null,
    photo_message_id: vehicle.photoMessageId,
    photo_path: vehicle.photoPath,
    employee_id: vehicle.employeeId,
    employee_name: vehicle.employeeName,
    received_at: vehicle.receivedAt.toISOString(),
    predicted_delivery_at: isoOrNull(vehicle.predictedDeliveryAt),
    original_message_key: vehicle.originalMessageKey,
    ocr_confidence: vehicle.ocrConfidence,
    whatsapp_send_status: vehicle.whatsappSendStatus,
    needs_review: vehicle.needsReview,
  };
}

function vehiclePatchValues(patch: VehiclePatch): RawRecord {
  const values: RawRecord = {};
  if (patch.plate !== undefined) values.plate = patch.plate;
  if (patch.plateRaw !== undefined) values.plate_raw = patch.plateRaw;
  if (patch.plateStatus !== undefined) values.plate_status = patch.plateStatus;
  if (patch.vin !== undefined) values.vin = patch.vin;
  if (patch.vinSuffix !== undefined) values.vin_suffix = patch.vinSuffix;
  if (patch.model !== undefined) values.model = patch.model;
  if (patch.color !== undefined) values.color = patch.color;
  if (patch.notes !== undefined) values.notes = patch.notes;
  if (patch.photoMessageId !== undefined) values.photo_message_id = patch.photoMessageId;
  if (patch.photoPath !== undefined) values.photo_path = patch.photoPath;
  if (patch.originalMessageKey !== undefined) {
    values.original_message_key = patch.originalMessageKey;
  }
  if (patch.employeeId !== undefined) values.employee_id = patch.employeeId;
  if (patch.employeeName !== undefined) values.employee_name = patch.employeeName;
  if (patch.predictedDeliveryAt !== undefined) {
    values.predicted_delivery_at = isoOrNull(patch.predictedDeliveryAt);
  }
  if (patch.ocrConfidence !== undefined) values.ocr_confidence = patch.ocrConfidence;
  if (patch.whatsappSendStatus !== undefined) {
    values.whatsapp_send_status = patch.whatsappSendStatus;
  }
  if (patch.needsReview !== undefined) values.needs_review = patch.needsReview;
  return values;
}

function fail(error: { message: string } | null): void {
  if (error) throw new Error(error.message);
}

export class SupabaseWorkerDb implements WorkerDb {
  constructor(private readonly client: SupabaseClient) {}

  async getBusinessSettings(): Promise<BusinessSettingsRecord> {
    const { data, error } = await this.client
      .from('business_settings')
      .select('*')
      .limit(1)
      .maybeSingle();
    fail(error);
    const row = asRecord(data);
    return {
      businessName: str(row.business_name) ?? 'Quality 10',
      timezone: str(row.timezone) ?? 'America/Sao_Paulo',
      associationWindowMinutes: num(row.association_window_minutes) ?? 15,
      lowOcrConfidence: num(row.low_ocr_confidence) ?? 0.75,
      whatsappGroupJid: str(row.whatsapp_group_jid),
    };
  }

  async upsertConnectionState(state: ConnectionStateUpsert): Promise<void> {
    const { error } = await this.client.from('whatsapp_connection_state').upsert(
      {
        id: true,
        mode: state.mode,
        status: state.status,
        last_connected_at: isoOrNull(state.lastConnectedAt),
        last_error: state.lastError,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'id' },
    );
    fail(error);
  }

  async getConnectionState(): Promise<ConnectionStateRecord> {
    const { data, error } = await this.client
      .from('whatsapp_connection_state')
      .select('*')
      .limit(1)
      .maybeSingle();
    fail(error);
    return mapConnectionState(asRecord(data));
  }

  async insertMessage(message: MessageInsert): Promise<{ id: string; inserted: boolean }> {
    const { data, error } = await this.client
      .from('whatsapp_messages')
      .upsert(messageRowValues(message), { onConflict: 'message_key', ignoreDuplicates: true })
      .select('id');
    fail(error);
    const insertedRow = asRecordList(data)[0];
    if (insertedRow) {
      return { id: reqStr(insertedRow.id, 'id'), inserted: true };
    }
    const { data: existing, error: existingError } = await this.client
      .from('whatsapp_messages')
      .select('id')
      .eq('message_key', message.messageKey)
      .maybeSingle();
    fail(existingError);
    return { id: reqStr(asRecord(existing).id, 'id'), inserted: false };
  }

  async listRecentMessages(chatJid: string, limit: number): Promise<MessageRecord[]> {
    const { data, error } = await this.client
      .from('whatsapp_messages')
      .select('*')
      .eq('chat_jid', chatJid)
      .order('message_ts', { ascending: false })
      .limit(limit);
    fail(error);
    return asRecordList(data).map(mapMessage);
  }

  async getMessageByKey(messageKey: string): Promise<MessageRecord | null> {
    const { data, error } = await this.client
      .from('whatsapp_messages')
      .select('*')
      .eq('message_key', messageKey)
      .maybeSingle();
    fail(error);
    const row = data ? asRecord(data) : null;
    return row ? mapMessage(row) : null;
  }

  async getMessageByMessageId(messageId: string): Promise<MessageRecord | null> {
    const { data, error } = await this.client
      .from('whatsapp_messages')
      .select('*')
      .eq('message_id', messageId)
      .maybeSingle();
    fail(error);
    const row = data ? asRecord(data) : null;
    return row ? mapMessage(row) : null;
  }

  async getVehicleMessageChats(vehicleId: string): Promise<string[]> {
    const { data, error } = await this.client.from('vehicle_messages')
      .select('whatsapp_messages!inner(chat_jid)').eq('vehicle_id', vehicleId);
    fail(error);
    return asRecordList(data).flatMap((row) => {
      const message = asRecord(row.whatsapp_messages);
      return typeof message.chat_jid === 'string' ? [message.chat_jid] : [];
    });
  }

  async getMessagesByKeys(messageKeys: string[]): Promise<MessageRecord[]> {
    if (messageKeys.length === 0) return [];
    const { data, error } = await this.client
      .from('whatsapp_messages')
      .select('*')
      .in('message_key', messageKeys);
    fail(error);
    return asRecordList(data).map(mapMessage);
  }

  async insertVehicle(vehicle: VehicleInsert): Promise<string> {
    const { data, error } = await this.client
      .from('vehicles')
      .insert(vehicleRowValues(vehicle))
      .select('id')
      .single();
    fail(error);
    return reqStr(asRecord(data).id, 'id');
  }

  async updateVehicle(vehicleId: string, patch: VehiclePatch): Promise<void> {
    const values = vehiclePatchValues(patch);
    if (Object.keys(values).length === 0) return;
    const { error } = await this.client.from('vehicles').update(values).eq('id', vehicleId);
    fail(error);
  }

  async findVehicleById(vehicleId: string): Promise<VehicleRecord | null> {
    const { data, error } = await this.client.from('vehicles').select('*').eq('id', vehicleId).maybeSingle();
    fail(error);
    return data ? mapVehicle(asRecord(data)) : null;
  }

  async findVehicleByPhotoMessageId(photoMessageId: string): Promise<VehicleRecord | null> {
    const { data, error } = await this.client
      .from('vehicles')
      .select('*')
      .eq('photo_message_id', photoMessageId)
      .limit(1)
      .maybeSingle();
    fail(error);
    const row = data ? asRecord(data) : null;
    return row ? mapVehicle(row) : null;
  }

  async findVehicleByOriginalMessageKey(messageKey: string): Promise<VehicleRecord | null> {
    const { data, error } = await this.client
      .from('vehicles')
      .select('*')
      .eq('original_message_key', messageKey)
      .limit(1)
      .maybeSingle();
    fail(error);
    const row = data ? asRecord(data) : null;
    return row ? mapVehicle(row) : null;
  }

  async findVehiclesByIdentity(identity: VehicleIdentity): Promise<VehicleRecord[]> {
    const clauses: string[] = [];
    if (identity.vin) clauses.push(`vin.eq.${identity.vin}`);
    if (identity.vinSuffix) clauses.push(`vin_suffix.eq.${identity.vinSuffix}`);
    if (identity.plate) clauses.push(`plate.eq.${identity.plate}`);
    if (clauses.length === 0) return [];
    const { data, error } = await this.client
      .from('vehicles')
      .select('*')
      .or(clauses.join(','))
      .limit(20);
    fail(error);
    return asRecordList(data).map(mapVehicle);
  }

  async mergeVehicles(sourceVehicleId: string, targetVehicleId: string): Promise<void> {
    const { error } = await this.client.rpc('merge_vehicle_into', {
      p_source: sourceVehicleId,
      p_target: targetVehicleId,
    });
    fail(error);
  }

  async setWhatsappGroupJid(jid: string): Promise<void> {
    const { error } = await this.client
      .from('business_settings')
      .update({ whatsapp_group_jid: jid })
      .eq('id', true);
    fail(error);
  }

  async insertVehicleMessage(
    vehicleId: string,
    messageId: string,
    relation: RelationKind,
  ): Promise<void> {
    const { error } = await this.client
      .from('vehicle_messages')
      .upsert(
        { vehicle_id: vehicleId, message_id: messageId, relation },
        { onConflict: 'vehicle_id,message_id', ignoreDuplicates: true },
      );
    fail(error);
  }

  async insertVehicleEvent(
    vehicleId: string,
    type: string,
    payload: Record<string, unknown>,
  ): Promise<void> {
    const { error } = await this.client
      .from('vehicle_events')
      .insert({ vehicle_id: vehicleId, type, payload });
    fail(error);
  }

  async listEmployees(): Promise<EmployeeRecord[]> {
    const { data, error } = await this.client.from('employees').select('*').eq('active', true);
    fail(error);
    return asRecordList(data).map(mapEmployee);
  }

  async insertJob(type: JobType, payload: Record<string, unknown>): Promise<string> {
    const { data, error } = await this.client
      .from('processing_jobs')
      .insert({ type, payload })
      .select('id')
      .single();
    fail(error);
    return reqStr(asRecord(data).id, 'id');
  }

  async claimNextJob(): Promise<JobRecord | null> {
    const { data, error } = await this.client.rpc('claim_next_job');
    fail(error);
    const row = asRecordList(data)[0];
    return row ? mapJob(row) : null;
  }

  async completeJob(jobId: string, result: Record<string, unknown>): Promise<void> {
    const { error } = await this.client
      .from('processing_jobs')
      .update({ status: 'done', result, error: null })
      .eq('id', jobId);
    fail(error);
  }

  async failJob(jobId: string, jobError: string): Promise<void> {
    const { error } = await this.client
      .from('processing_jobs')
      .update({ status: 'failed', error: jobError })
      .eq('id', jobId);
    fail(error);
  }

  async claimNextOutbox(staleBefore: Date, limit: number): Promise<OutboxRecord[]> {
    const { data, error } = await this.client.rpc('claim_next_outbox', {
      p_stale_before: staleBefore.toISOString(),
      p_limit: limit,
    });
    fail(error);
    return asRecordList(data).map(mapOutbox);
  }

  async markOutboxSent(outboxId: string, sentAt: Date): Promise<void> {
    const { error } = await this.client
      .from('whatsapp_outbox')
      .update({ status: 'sent', sent_at: sentAt.toISOString(), last_error: null })
      .eq('id', outboxId);
    fail(error);
  }

  async markOutboxFailed(
    outboxId: string,
    errorMessage: string,
    options?: { retryable?: boolean },
  ): Promise<void> {
    const retryable = options?.retryable ?? false;
    const { error } = await this.client
      .from('whatsapp_outbox')
      .update({ status: retryable ? 'pending' : 'failed', last_error: errorMessage })
      .eq('id', outboxId);
    fail(error);
  }

  async uploadStorage(
    bucket: string,
    path: string,
    body: Buffer,
    contentType: string,
  ): Promise<void> {
    const { error } = await this.client.storage
      .from(bucket)
      .upload(path, body, { contentType, upsert: true });
    fail(error);
  }

  async downloadStorage(bucket: string, path: string): Promise<Buffer> {
    const { data, error } = await this.client.storage.from(bucket).download(path);
    fail(error);
    if (!data) throw new Error(`storage_object_not_found:${bucket}/${path}`);
    return Buffer.from(await data.arrayBuffer());
  }
}

export function createSupabaseDb(supabaseUrl: string, serviceRoleKey: string): WorkerDb {
  return new SupabaseWorkerDb(
    createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } }),
  );
}
