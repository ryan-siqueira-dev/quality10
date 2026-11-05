import { randomUUID } from 'node:crypto';
import type {
  ConnectionStatus,
  JobType,
  RelationKind,
  WhatsAppMode,
} from '@quality10/shared';
import type {
  BusinessSettingsRecord,
  ConnectionStateRecord,
  ConnectionStateUpsert,
  EmployeeRecord,
  JobRecord,
  MessageInsert,
  MessageRecord,
  OutboxRecord,
  VehicleIdentity,
  VehicleInsert,
  VehiclePatch,
  VehicleRecord,
  WorkerDb,
} from '../../src/db.js';

export interface MemoryVehicleEvent {
  id: string;
  vehicleId: string;
  type: string;
  payload: Record<string, unknown>;
}

export interface MemoryVehicleMessage {
  vehicleId: string;
  messageId: string;
  relation: RelationKind;
}

export class MemoryDb implements WorkerDb {
  settings: BusinessSettingsRecord = {
    businessName: 'Quality 10',
    timezone: 'America/Sao_Paulo',
    associationWindowMinutes: 15,
    lowOcrConfidence: 0.75,
    whatsappGroupJid: 'group@g.us',
  };

  connection: ConnectionStateRecord = {
    mode: 'simulation',
    status: 'disconnected',
    lastConnectedAt: null,
    lastError: null,
  };

  messages = new Map<string, MessageRecord>();
  vehicles = new Map<string, VehicleRecord>();
  outbox = new Map<string, OutboxRecord>();
  jobs = new Map<string, JobRecord & { lockedAt: Date | null }>();
  events: MemoryVehicleEvent[] = [];
  vehicleMessages: MemoryVehicleMessage[] = [];
  employees: EmployeeRecord[] = [];
  storage = new Map<string, Buffer>();

  getBusinessSettings(): Promise<BusinessSettingsRecord> {
    return Promise.resolve({ ...this.settings });
  }

  upsertConnectionState(state: ConnectionStateUpsert): Promise<void> {
    this.connection = {
      mode: state.mode,
      status: state.status,
      lastConnectedAt: state.lastConnectedAt,
      lastError: state.lastError,
    };
    return Promise.resolve();
  }

  getConnectionState(): Promise<ConnectionStateRecord> {
    return Promise.resolve({ ...this.connection });
  }

  insertMessage(message: MessageInsert): Promise<{ id: string; inserted: boolean }> {
    for (const existing of this.messages.values()) {
      if (existing.messageKey === message.messageKey) {
        return Promise.resolve({ id: existing.id, inserted: false });
      }
    }
    const record: MessageRecord = { ...message, id: randomUUID() };
    this.messages.set(record.id, record);
    return Promise.resolve({ id: record.id, inserted: true });
  }

  listRecentMessages(chatJid: string, limit: number): Promise<MessageRecord[]> {
    const rows = [...this.messages.values()]
      .filter((row) => row.chatJid === chatJid)
      .sort((a, b) => b.messageTs.getTime() - a.messageTs.getTime())
      .slice(0, limit);
    return Promise.resolve(rows.map((row) => ({ ...row })));
  }

  getMessageByKey(messageKey: string): Promise<MessageRecord | null> {
    for (const row of this.messages.values()) {
      if (row.messageKey === messageKey) return Promise.resolve({ ...row });
    }
    return Promise.resolve(null);
  }

  getMessageByMessageId(messageId: string): Promise<MessageRecord | null> {
    for (const row of this.messages.values()) {
      if (row.messageId === messageId) return Promise.resolve({ ...row });
    }
    return Promise.resolve(null);
  }

  getMessagesByKeys(messageKeys: string[]): Promise<MessageRecord[]> {
    const wanted = new Set(messageKeys);
    const rows = [...this.messages.values()].filter((row) => wanted.has(row.messageKey));
    return Promise.resolve(rows.map((row) => ({ ...row })));
  }

  insertVehicle(vehicle: VehicleInsert): Promise<string> {
    const id = randomUUID();
    const vin = vehicle.vin ?? null;
    this.vehicles.set(id, {
      id,
      plate: vehicle.plate,
      plateStatus: vehicle.plateStatus,
      vin,
      vinSuffix: vin ? vin.slice(-8) : (vehicle.vinSuffix ?? null),
      model: vehicle.model ?? null,
      color: vehicle.color ?? null,
      photoMessageId: vehicle.photoMessageId,
      photoPath: vehicle.photoPath,
      employeeId: vehicle.employeeId,
      employeeName: vehicle.employeeName,
      receivedAt: vehicle.receivedAt,
      predictedDeliveryAt: vehicle.predictedDeliveryAt,
      originalMessageKey: vehicle.originalMessageKey,
      ocrConfidence: vehicle.ocrConfidence,
      whatsappSendStatus: vehicle.whatsappSendStatus,
      needsReview: vehicle.needsReview,
      notes: vehicle.notes ?? null,
    });
    return Promise.resolve(id);
  }

  updateVehicle(vehicleId: string, patch: VehiclePatch): Promise<void> {
    const vehicle = this.vehicles.get(vehicleId);
    if (!vehicle) throw new Error('vehicle_not_found');
    const next: VehicleRecord = { ...vehicle };
    if (patch.plate !== undefined) next.plate = patch.plate;
    if (patch.plateStatus !== undefined) next.plateStatus = patch.plateStatus;
    if (patch.vin !== undefined) next.vin = patch.vin;
    if (patch.vinSuffix !== undefined) next.vinSuffix = patch.vinSuffix;
    if (next.vin) next.vinSuffix = next.vin.slice(-8);
    if (patch.model !== undefined) next.model = patch.model;
    if (patch.color !== undefined) next.color = patch.color;
    if (patch.notes !== undefined) next.notes = patch.notes;
    if (patch.photoMessageId !== undefined) next.photoMessageId = patch.photoMessageId;
    if (patch.photoPath !== undefined) next.photoPath = patch.photoPath;
    if (patch.originalMessageKey !== undefined) next.originalMessageKey = patch.originalMessageKey;
    if (patch.employeeId !== undefined) next.employeeId = patch.employeeId;
    if (patch.employeeName !== undefined) next.employeeName = patch.employeeName;
    if (patch.predictedDeliveryAt !== undefined) next.predictedDeliveryAt = patch.predictedDeliveryAt;
    if (patch.ocrConfidence !== undefined) next.ocrConfidence = patch.ocrConfidence;
    if (patch.whatsappSendStatus !== undefined) next.whatsappSendStatus = patch.whatsappSendStatus;
    if (patch.needsReview !== undefined) next.needsReview = patch.needsReview;
    this.vehicles.set(vehicleId, next);
    return Promise.resolve();
  }

  findVehiclesByIdentity(identity: VehicleIdentity): Promise<VehicleRecord[]> {
    const rows = [...this.vehicles.values()].filter(
      (vehicle) =>
        (identity.vin !== null && vehicle.vin === identity.vin) ||
        (identity.vinSuffix !== null && vehicle.vinSuffix === identity.vinSuffix) ||
        (identity.plate !== null && vehicle.plate === identity.plate),
    );
    return Promise.resolve(rows.map((row) => ({ ...row })));
  }

  mergeVehicles(sourceVehicleId: string, targetVehicleId: string): Promise<void> {
    const source = this.vehicles.get(sourceVehicleId);
    const target = this.vehicles.get(targetVehicleId);
    if (!source || !target) throw new Error('vehicle_not_found');
    for (const link of this.vehicleMessages.filter((item) => item.vehicleId === sourceVehicleId)) {
      const exists = this.vehicleMessages.some(
        (item) => item.vehicleId === targetVehicleId && item.messageId === link.messageId,
      );
      if (!exists) this.vehicleMessages.push({ ...link, vehicleId: targetVehicleId });
    }
    this.vehicleMessages = this.vehicleMessages.filter((item) => item.vehicleId !== sourceVehicleId);
    for (const event of this.events) {
      if (event.vehicleId === sourceVehicleId) event.vehicleId = targetVehicleId;
    }
    this.vehicles.set(targetVehicleId, {
      ...target,
      photoMessageId: target.photoMessageId ?? source.photoMessageId,
      photoPath: target.photoPath ?? source.photoPath,
      originalMessageKey: target.originalMessageKey ?? source.originalMessageKey,
      predictedDeliveryAt: target.predictedDeliveryAt ?? source.predictedDeliveryAt,
    });
    this.vehicles.delete(sourceVehicleId);
    return Promise.resolve();
  }

  setWhatsappGroupJid(jid: string): Promise<void> {
    this.settings = { ...this.settings, whatsappGroupJid: jid };
    return Promise.resolve();
  }

  findVehicleById(vehicleId: string): Promise<VehicleRecord | null> {
    return Promise.resolve(this.vehicles.get(vehicleId) ?? null);
  }

  findVehicleByPhotoMessageId(photoMessageId: string): Promise<VehicleRecord | null> {
    for (const vehicle of this.vehicles.values()) {
      if (vehicle.photoMessageId === photoMessageId) return Promise.resolve({ ...vehicle });
    }
    return Promise.resolve(null);
  }

  findVehicleByOriginalMessageKey(messageKey: string): Promise<VehicleRecord | null> {
    for (const vehicle of this.vehicles.values()) {
      if (vehicle.originalMessageKey === messageKey) return Promise.resolve({ ...vehicle });
    }
    return Promise.resolve(null);
  }

  getVehicleMessageChats(vehicleId: string): Promise<string[]> {
    return Promise.resolve(this.vehicleMessages.filter((link) => link.vehicleId === vehicleId)
      .flatMap((link) => { const message = this.messages.get(link.messageId); return message ? [message.chatJid] : []; }));
  }

  insertVehicleMessage(vehicleId: string, messageId: string, relation: RelationKind): Promise<void> {
    const exists = this.vehicleMessages.some(
      (link) => link.vehicleId === vehicleId && link.messageId === messageId,
    );
    if (!exists) {
      this.vehicleMessages.push({ vehicleId, messageId, relation });
    }
    return Promise.resolve();
  }

  insertVehicleEvent(
    vehicleId: string,
    type: string,
    payload: Record<string, unknown>,
  ): Promise<void> {
    this.events.push({ id: randomUUID(), vehicleId, type, payload });
    return Promise.resolve();
  }

  listEmployees(): Promise<EmployeeRecord[]> {
    return Promise.resolve(this.employees.map((employee) => ({ ...employee })));
  }

  insertJob(type: JobType, payload: Record<string, unknown>): Promise<string> {
    const id = randomUUID();
    this.jobs.set(id, {
      id,
      type,
      status: 'pending',
      payload,
      result: null,
      error: null,
      attempts: 0,
      lockedAt: null,
    });
    return Promise.resolve(id);
  }

  addJob(job: Partial<JobRecord> & { type: JobType }): JobRecord & { lockedAt: Date | null } {
    const record = {
      id: job.id ?? randomUUID(),
      type: job.type,
      status: job.status ?? 'pending',
      payload: job.payload ?? {},
      result: job.result ?? null,
      error: job.error ?? null,
      attempts: job.attempts ?? 0,
      lockedAt: null,
    };
    this.jobs.set(record.id, record);
    return record;
  }

  claimNextJob(): Promise<JobRecord | null> {
    const staleBefore = new Date(Date.now() - 5 * 60_000);
    const rows = [...this.jobs.values()].sort((a, b) => a.id.localeCompare(b.id));
    for (const row of rows) {
      const claimable =
        row.status === 'pending' ||
        (row.status === 'processing' && row.lockedAt !== null && row.lockedAt < staleBefore);
      if (claimable) {
        const next = { ...row, status: 'processing' as const, attempts: row.attempts + 1, lockedAt: new Date() };
        this.jobs.set(row.id, next);
        return Promise.resolve({ ...next });
      }
    }
    return Promise.resolve(null);
  }

  completeJob(jobId: string, result: Record<string, unknown>): Promise<void> {
    const job = this.jobs.get(jobId);
    if (!job) throw new Error('job_not_found');
    this.jobs.set(jobId, { ...job, status: 'done', result, error: null });
    return Promise.resolve();
  }

  failJob(jobId: string, error: string): Promise<void> {
    const job = this.jobs.get(jobId);
    if (!job) throw new Error('job_not_found');
    this.jobs.set(jobId, { ...job, status: 'failed', error });
    return Promise.resolve();
  }

  claimNextOutbox(staleBefore: Date, limit: number): Promise<OutboxRecord[]> {
    const rows = [...this.outbox.values()]
      .filter(
        (row) =>
          row.status === 'pending' || (row.status === 'sending' && row.updatedAt < staleBefore),
      )
      .sort((a, b) => a.requestedAt.getTime() - b.requestedAt.getTime())
      .slice(0, limit)
      .map((row) => {
        const claimed: OutboxRecord = {
          ...row,
          status: 'sending',
          attempts: row.attempts + 1,
          updatedAt: new Date(),
        };
        this.outbox.set(row.id, claimed);
        return { ...claimed };
      });
    return Promise.resolve(rows);
  }

  markOutboxSent(outboxId: string, sentAt: Date): Promise<void> {
    const item = this.outbox.get(outboxId);
    if (!item) throw new Error('outbox_not_found');
    this.outbox.set(outboxId, { ...item, status: 'sent', sentAt, lastError: null });
    return Promise.resolve();
  }

  markOutboxFailed(
    outboxId: string,
    error: string,
    options?: { retryable?: boolean },
  ): Promise<void> {
    const item = this.outbox.get(outboxId);
    if (!item) throw new Error('outbox_not_found');
    this.outbox.set(outboxId, {
      ...item,
      status: options?.retryable ? 'pending' : 'failed',
      lastError: error,
    });
    return Promise.resolve();
  }

  uploadStorage(bucket: string, path: string, body: Buffer): Promise<void> {
    this.storage.set(`${bucket}/${path}`, body);
    return Promise.resolve();
  }

  downloadStorage(bucket: string, path: string): Promise<Buffer> {
    const body = this.storage.get(`${bucket}/${path}`);
    if (!body) throw new Error(`storage_object_not_found:${bucket}/${path}`);
    return Promise.resolve(body);
  }

  addOutboxItem(item: Partial<OutboxRecord> & { idempotencyKey: string }): string {
    const now = new Date();
    const record: OutboxRecord = {
      id: randomUUID(),
      vehicleId: null,
      quotedMessageKey: null,
      body: 'Pronto',
      status: 'pending',
      attempts: 0,
      maxAttempts: 5,
      lastError: null,
      requestedAt: now,
      sentAt: null,
      updatedAt: now,
      ...item,
    };
    this.outbox.set(record.id, record);
    return record.id;
  }

  setConnection(status: ConnectionStatus, mode: WhatsAppMode = 'simulation'): void {
    this.connection = { mode, status, lastConnectedAt: null, lastError: null };
  }
}
