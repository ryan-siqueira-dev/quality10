import {
  associateMessages,
  extractDeliveryTime,
  normalizeSenderName,
  type IncomingMessage,
  type MessageKind,
  type MessageSource,
  type PlateStatus,
  type VehicleCandidate,
} from '@quality10/shared';
import {
  PHOTO_BUCKET,
  type MessageRecord,
  type VehiclePatch,
  type WorkerDb,
} from './db.js';
import type { Logger } from './logger.js';

const RECENT_MESSAGES_LIMIT = 50;

export function photoObjectPath(messageKey: string): string {
  return `${messageKey}.jpg`;
}

export interface IngestContext {
  source: MessageSource;
  messageId?: string | null;
  photoBuffer?: Buffer | null;
}

export interface IngestOutcome {
  messageId: string;
  inserted: boolean;
  vehicleIds: string[];
}

export interface CandidateApplyContext {
  source: MessageSource;
  historical: boolean;
  whatsappSendStatus: string | null;
}

export interface CandidateApplyResult {
  vehicleIds: string[];
  created: number;
  updated: number;
}

function toIncoming(message: MessageRecord): IncomingMessage {
  return {
    messageKey: message.messageKey,
    senderId: message.senderId,
    senderName: message.senderName,
    chatJid: message.chatJid,
    ts: message.messageTs,
    kind: message.kind,
    body: message.body,
    mediaPath: message.mediaPath,
    quotedMessageKey: message.quotedMessageKey,
  };
}

function candidatePlateStatus(candidate: VehicleCandidate): PlateStatus {
  if (!candidate.plate) return 'unknown';
  return candidate.plateConfidence !== null ? 'ocr' : 'confirmed';
}

function matchesEmployee(
  employees: { id: string; name: string }[],
  senderName: string | null,
): { id: string; name: string } | null {
  if (!senderName) return null;
  const normalized = normalizeSenderName(senderName);
  return employees.find((employee) => normalizeSenderName(employee.name) === normalized) ?? null;
}

async function loadCandidateRows(
  db: WorkerDb,
  candidates: VehicleCandidate[],
): Promise<Map<string, MessageRecord>> {
  const keys = new Set<string>();
  for (const candidate of candidates) {
    keys.add(candidate.photoMessageKey);
    if (candidate.deliveryMessageKey) keys.add(candidate.deliveryMessageKey);
    for (const key of candidate.relatedMessageKeys) keys.add(key);
  }
  const rows = await db.getMessagesByKeys([...keys]);
  return new Map(rows.map((row) => [row.messageKey, row]));
}

export async function applyCandidates(
  db: WorkerDb,
  candidates: VehicleCandidate[],
  rows: Map<string, MessageRecord>,
  ctx: CandidateApplyContext,
  logger: Logger,
): Promise<CandidateApplyResult> {
  const employees = await db.listEmployees();
  const vehicleIds: string[] = [];
  let created = 0;
  let updated = 0;

  for (const candidate of candidates) {
    const photoRow = rows.get(candidate.photoMessageKey);
    if (!photoRow) {
      logger.warn('candidate_photo_missing', { messageKey: candidate.photoMessageKey });
      continue;
    }
    const employee = matchesEmployee(employees, candidate.senderName);
    const needsReview = candidate.ambiguous || candidate.predictedDeliveryAt === null;
    const plateStatus = candidatePlateStatus(candidate);
    const existing =
      (await db.findVehicleByPhotoMessageId(photoRow.id)) ??
      (await db.findVehicleByOriginalMessageKey(candidate.photoMessageKey));

    let vehicleId: string;
    if (existing) {
      vehicleId = existing.id;
      const patch: VehiclePatch = {
        needsReview,
      };
      if (candidate.predictedDeliveryAt) {
        patch.predictedDeliveryAt = candidate.predictedDeliveryAt;
      }
      if (!existing.plate && candidate.plate) {
        patch.plate = candidate.plate;
        patch.plateRaw = candidate.plate;
        patch.plateStatus = plateStatus;
        patch.ocrConfidence = candidate.plateConfidence;
      }
      await db.updateVehicle(vehicleId, patch);
      await db.insertVehicleEvent(vehicleId, 'vehicle_updated', {
        reason: candidate.reason,
        ambiguous: candidate.ambiguous,
        predictedDeliveryAt: candidate.predictedDeliveryAt?.toISOString() ?? null,
      });
      updated += 1;
    } else {
      vehicleId = await db.insertVehicle({
        plate: candidate.plate,
        plateRaw: candidate.plate,
        plateStatus,
        photoMessageId: photoRow.id,
        photoPath: photoRow.mediaPath,
        employeeId: employee?.id ?? null,
        employeeName: employee?.name ?? candidate.senderName,
        receivedAt: candidate.receivedAt,
        predictedDeliveryAt: candidate.predictedDeliveryAt,
        source: ctx.source,
        historical: ctx.historical,
        originalMessageKey: candidate.photoMessageKey,
        ocrConfidence: candidate.plateConfidence,
        whatsappSendStatus: ctx.whatsappSendStatus,
        needsReview,
      });
      await db.insertVehicleEvent(vehicleId, 'vehicle_created', {
        reason: candidate.reason,
        ambiguous: candidate.ambiguous,
        predictedDeliveryAt: candidate.predictedDeliveryAt?.toISOString() ?? null,
      });
      if (!candidate.plate && photoRow.mediaPath) {
        await db.insertJob('ocr', { messageId: photoRow.id, mediaPath: photoRow.mediaPath });
      }
      created += 1;
    }

    vehicleIds.push(vehicleId);
    await db.insertVehicleMessage(vehicleId, photoRow.id, 'photo');
    if (candidate.deliveryMessageKey) {
      const deliveryRow = rows.get(candidate.deliveryMessageKey);
      if (deliveryRow) {
        await db.insertVehicleMessage(vehicleId, deliveryRow.id, 'delivery_time');
      }
    }
    for (const key of candidate.relatedMessageKeys) {
      const relatedRow = rows.get(key);
      if (relatedRow) {
        await db.insertVehicleMessage(vehicleId, relatedRow.id, 'related');
      }
    }
  }

  return { vehicleIds, created, updated };
}

function involvesMessage(candidate: VehicleCandidate, messageKey: string): boolean {
  return (
    candidate.photoMessageKey === messageKey ||
    candidate.deliveryMessageKey === messageKey ||
    candidate.relatedMessageKeys.includes(messageKey)
  );
}

export async function ingestMessage(
  db: WorkerDb,
  message: IncomingMessage,
  ctx: IngestContext,
  logger: Logger,
): Promise<IngestOutcome> {
  const settings = await db.getBusinessSettings();
  let mediaPath = message.mediaPath;
  if (ctx.photoBuffer) {
    mediaPath = photoObjectPath(message.messageKey);
    await db.uploadStorage(PHOTO_BUCKET, mediaPath, ctx.photoBuffer, 'image/jpeg');
  }

  const extractedDeliveryTime = message.body
    ? extractDeliveryTime(message.body, message.ts, { tz: settings.timezone })
    : null;
  const kind: MessageKind = message.kind;
  const { id: messageId, inserted } = await db.insertMessage({
    messageKey: message.messageKey,
    messageId: ctx.messageId ?? null,
    chatJid: message.chatJid,
    senderId: message.senderId,
    senderName: message.senderName,
    messageTs: message.ts,
    kind,
    body: message.body,
    mediaPath,
    quotedMessageKey: message.quotedMessageKey,
    extractedDeliveryTime,
    source: ctx.source,
  });

  if (!inserted) {
    logger.info('duplicate_message_skipped', { messageKey: message.messageKey });
    return { messageId, inserted: false, vehicleIds: [] };
  }

  const recent = await db.listRecentMessages(message.chatJid, RECENT_MESSAGES_LIMIT);
  const others = recent.filter((row) => row.messageKey !== message.messageKey).map(toIncoming);
  const enriched: IncomingMessage = { ...message, mediaPath };
  const association = associateMessages([...others, enriched], {
    windowMinutes: settings.associationWindowMinutes,
    tz: settings.timezone,
  });
  const relevant = association.candidates.filter((candidate) =>
    involvesMessage(candidate, message.messageKey),
  );
  const rows = await loadCandidateRows(db, relevant);
  rows.set(message.messageKey, {
    id: messageId,
    messageKey: message.messageKey,
    messageId: ctx.messageId ?? null,
    chatJid: message.chatJid,
    senderId: message.senderId,
    senderName: message.senderName,
    messageTs: message.ts,
    kind,
    body: message.body,
    mediaPath,
    quotedMessageKey: message.quotedMessageKey,
    extractedDeliveryTime,
    source: ctx.source,
  });

  const applied = await applyCandidates(
    db,
    relevant,
    rows,
    {
      source: ctx.source,
      historical: ctx.source === 'import',
      whatsappSendStatus: ctx.source === 'live' ? 'pending' : 'not_needed',
    },
    logger,
  );

  return { messageId, inserted: true, vehicleIds: applied.vehicleIds };
}
