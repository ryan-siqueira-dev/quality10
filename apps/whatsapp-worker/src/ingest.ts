import {
  associateMessages,
  extractDeliveryTime,
  isVehicleList,
  normalizeSenderName,
  parseVehicleList,
  resolveListEntryDeliveryAt,
  type IncomingMessage,
  type MessageKind,
  type PlateStatus,
  type VehicleCandidate,
  type VehicleListEntry,
} from '@quality10/shared';
import {
  PHOTO_BUCKET,
  type MessageRecord,
  type VehicleIdentity,
  type VehiclePatch,
  type WorkerDb,
} from './db.js';
import { filterIdentityCandidatesByGroup, pickIdentityMatch } from './identity.js';
import type { Logger } from './logger.js';

const RECENT_MESSAGES_LIMIT = 50;

export function photoObjectPath(messageKey: string): string {
  return `${messageKey}.jpg`;
}

export interface IngestContext {
  messageId?: string | null;
  photoBuffer?: Buffer | null;
  deferToInterpretation?: boolean;
  isolateGroups?: boolean;
}

export interface IngestOutcome {
  messageId: string;
  inserted: boolean;
  vehicleIds: string[];
}

export interface CandidateApplyContext {
  whatsappSendStatus: string | null;
  isolateGroups?: boolean;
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

function mergeNotes(current: string | null, incoming: string | null): string | null {
  if (!incoming) return current;
  if (!current) return incoming;
  if (current.includes(incoming)) return current;
  return `${current}; ${incoming}`;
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
    const identity: VehicleIdentity = {
      plate: candidate.plate,
      vin: candidate.vin,
      vinSuffix: candidate.vinSuffix,
    };

    const byPhoto =
      (await db.findVehicleByPhotoMessageId(photoRow.id)) ??
      (await db.findVehicleByOriginalMessageKey(candidate.photoMessageKey));
    const identityCandidates = byPhoto ? [] : await db.findVehiclesByIdentity(identity);
    const scopedCandidates = ctx.isolateGroups ? await filterIdentityCandidatesByGroup(db, identityCandidates, photoRow.chatJid) : identityCandidates;
    const identityMatch = byPhoto ? null : pickIdentityMatch(scopedCandidates, identity);
    const existing = byPhoto ?? (identityMatch && !identityMatch.ambiguous ? identityMatch.vehicle : null);

    let vehicleId: string;
    let ocrNeeded: boolean;
    if (existing) {
      vehicleId = existing.id;
      const becamePrimary = existing.photoMessageId === null;
      const patch: VehiclePatch = {};
      if (identityMatch) {
        // Veículo vindo de lista: o horário da lista prevalece sobre o da foto.
        patch.needsReview = existing.needsReview || candidate.ambiguous;
        if (existing.predictedDeliveryAt === null && candidate.predictedDeliveryAt) {
          patch.predictedDeliveryAt = candidate.predictedDeliveryAt;
        }
      } else {
        patch.needsReview = needsReview;
        if (candidate.predictedDeliveryAt) {
          patch.predictedDeliveryAt = candidate.predictedDeliveryAt;
        }
      }
      if (!existing.plate && candidate.plate) {
        patch.plate = candidate.plate;
        patch.plateRaw = candidate.plate;
        patch.plateStatus = plateStatus;
        patch.ocrConfidence = candidate.plateConfidence;
      }
      if (candidate.vin && !existing.vin) {
        patch.vin = candidate.vin;
      } else if (candidate.vinSuffix && !existing.vinSuffix) {
        patch.vinSuffix = candidate.vinSuffix;
      }
      if (becamePrimary) {
        patch.photoMessageId = photoRow.id;
        patch.photoPath = photoRow.mediaPath;
        if (existing.originalMessageKey === null) {
          patch.originalMessageKey = candidate.photoMessageKey;
        }
      }
      await db.updateVehicle(vehicleId, patch);
      await db.insertVehicleEvent(vehicleId, 'vehicle_updated', {
        reason: candidate.reason,
        ambiguous: candidate.ambiguous,
        predictedDeliveryAt: candidate.predictedDeliveryAt?.toISOString() ?? null,
      });
      ocrNeeded = becamePrimary && !(candidate.plate ?? existing.plate) && photoRow.mediaPath !== null;
      updated += 1;
    } else {
      const reviewIdentity = identityMatch?.ambiguous === true;
      vehicleId = await db.insertVehicle({
        plate: candidate.plate,
        plateRaw: candidate.plate,
        plateStatus,
        vin: candidate.vin,
        vinSuffix: candidate.vinSuffix,
        photoMessageId: photoRow.id,
        photoPath: photoRow.mediaPath,
        employeeId: employee?.id ?? null,
        employeeName: employee?.name ?? candidate.senderName,
        receivedAt: candidate.receivedAt,
        predictedDeliveryAt: candidate.predictedDeliveryAt,
        originalMessageKey: candidate.photoMessageKey,
        ocrConfidence: candidate.plateConfidence,
        whatsappSendStatus: ctx.whatsappSendStatus,
        needsReview: needsReview || reviewIdentity,
      });
      await db.insertVehicleEvent(vehicleId, 'vehicle_created', {
        reason: candidate.reason,
        ambiguous: candidate.ambiguous,
        predictedDeliveryAt: candidate.predictedDeliveryAt?.toISOString() ?? null,
      });
      ocrNeeded = !candidate.plate && photoRow.mediaPath !== null;
      created += 1;
    }

    if (ocrNeeded && photoRow.mediaPath) {
      await db.insertJob('ocr', { messageId: photoRow.id, mediaPath: photoRow.mediaPath });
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

/**
 * Lista de veículos (um chassi por linha) vira um veículo por linha, sem foto. Se o chassi
 * já existir (por foto anterior ou lista anterior), atualiza o veículo existente.
 */
export async function applyVehicleList(
  db: WorkerDb,
  listRow: MessageRecord,
  entries: VehicleListEntry[],
  timezone: string,
  logger: Logger,
  isolateGroups = false,
): Promise<string[]> {
  const vehicleIds: string[] = [];
  for (const entry of entries) {
    const deliveryAt = resolveListEntryDeliveryAt(entry, listRow.messageTs, timezone);
    const identity: VehicleIdentity = { plate: null, vin: entry.vin, vinSuffix: entry.vinSuffix };
    const candidates = await db.findVehiclesByIdentity(identity);
    const scopedCandidates = isolateGroups ? await filterIdentityCandidatesByGroup(db, candidates, listRow.chatJid) : candidates;
    const match = pickIdentityMatch(scopedCandidates, identity);
    const reviewFlags = !entry.checkDigitValid || deliveryAt === null;

    if (match && !match.ambiguous) {
      const existing = match.vehicle;
      const patch: VehiclePatch = {
        ...(entry.vin ? { vin: entry.vin } : {}),
        vinSuffix: identity.vinSuffix,
        notes: mergeNotes(existing.notes, entry.notes),
        needsReview:
          existing.photoMessageId === null ? reviewFlags : existing.needsReview || reviewFlags,
      };
      if (entry.model) patch.model = entry.model;
      if (entry.color) patch.color = entry.color;
      if (deliveryAt) patch.predictedDeliveryAt = deliveryAt;
      await db.updateVehicle(existing.id, patch);
      await db.insertVehicleEvent(existing.id, 'vehicle_list_updated', {
        messageKey: listRow.messageKey,
        predictedDeliveryAt: deliveryAt?.toISOString() ?? null,
        checkDigitValid: entry.checkDigitValid,
      });
      vehicleIds.push(existing.id);
      await db.insertVehicleMessage(existing.id, listRow.id, 'delivery_time');
      continue;
    }

    const vehicleId = await db.insertVehicle({
      plate: null,
      plateRaw: null,
      plateStatus: 'unknown',
      vin: entry.vin,
      vinSuffix: identity.vinSuffix,
      model: entry.model,
      color: entry.color,
      notes: entry.notes,
      photoMessageId: null,
      photoPath: null,
      employeeId: null,
      employeeName: null,
      receivedAt: listRow.messageTs,
      predictedDeliveryAt: deliveryAt,
      originalMessageKey: null,
      ocrConfidence: null,
      whatsappSendStatus: null,
      needsReview: reviewFlags || match?.ambiguous === true,
    });
    await db.insertVehicleEvent(vehicleId, 'vehicle_created', {
      source: 'list',
      messageKey: listRow.messageKey,
      predictedDeliveryAt: deliveryAt?.toISOString() ?? null,
      checkDigitValid: entry.checkDigitValid,
    });
    vehicleIds.push(vehicleId);
    await db.insertVehicleMessage(vehicleId, listRow.id, 'delivery_time');
  }

  logger.info('vehicle_list_applied', { vehicles: vehicleIds.length });
  return vehicleIds;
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
    interpretWithAi: ctx.deferToInterpretation === true,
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
  });

  if (!inserted) {
    logger.info('duplicate_message_skipped', { messageKey: message.messageKey });
    return { messageId, inserted: false, vehicleIds: [] };
  }

  if (ctx.deferToInterpretation) return { messageId, inserted: true, vehicleIds: [] };

  const row: MessageRecord = {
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
  };

  if (kind === 'text' && isVehicleList(message.body)) {
    const entries = parseVehicleList(message.body);
    if (entries.length > 0) {
      const vehicleIds = await applyVehicleList(db, row, entries, settings.timezone, logger, ctx.isolateGroups);
      return { messageId, inserted: true, vehicleIds };
    }
  }

  const recent = await db.listRecentMessages(message.chatJid, RECENT_MESSAGES_LIMIT);
  const others = recent.filter((item) => item.messageKey !== message.messageKey).map(toIncoming);
  const enriched: IncomingMessage = { ...message, mediaPath };
  const association = associateMessages([...others, enriched], {
    windowMinutes: settings.associationWindowMinutes,
    tz: settings.timezone,
  });
  const relevant = association.candidates.filter((candidate) =>
    involvesMessage(candidate, message.messageKey),
  );
  const rows = await loadCandidateRows(db, relevant);
  rows.set(message.messageKey, row);

  const applied = await applyCandidates(
    db,
    relevant,
    rows,
    { whatsappSendStatus: 'pending', isolateGroups: ctx.isolateGroups },
    logger,
  );

  return { messageId, inserted: true, vehicleIds: applied.vehicleIds };
}
