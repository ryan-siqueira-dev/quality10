import { extractDeliveryTime, extractDeliveryTimeCandidates } from './delivery-time.js';
import { normalizePlate, parsePlate } from './plate.js';
import { normalizeSenderName } from './normalize.js';
import type { MessageKind } from './types.js';

export interface IncomingMessage {
  messageKey: string;
  senderId: string | null;
  senderName: string | null;
  chatJid: string;
  ts: Date;
  kind: MessageKind;
  body: string | null;
  mediaPath: string | null;
  quotedMessageKey: string | null;
  plateHint?: string | null;
  ocrConfidence?: number | null;
}

export type AssociationReason = 'same_message' | 'quoted' | 'sender_window' | 'plate_match';

export interface VehicleCandidate {
  photoMessageKey: string;
  deliveryMessageKey: string | null;
  relatedMessageKeys: string[];
  senderId: string | null;
  senderName: string | null;
  receivedAt: Date;
  predictedDeliveryAt: Date | null;
  plate: string | null;
  plateConfidence: number | null;
  ambiguous: boolean;
  reason: AssociationReason | null;
}

export interface AssociationResult {
  candidates: VehicleCandidate[];
  unmatchedMessageKeys: string[];
}

export interface AssociateOptions {
  windowMinutes: number;
  tz?: string;
}

function sameSender(a: IncomingMessage, b: IncomingMessage): boolean {
  if (a.senderId && b.senderId) return a.senderId === b.senderId;
  if (a.senderName && b.senderName) {
    return normalizeSenderName(a.senderName) === normalizeSenderName(b.senderName);
  }
  return false;
}

function messagePlate(msg: IncomingMessage): string | null {
  if (msg.plateHint) {
    const parsed = parsePlate(msg.plateHint);
    return parsed?.plate ?? (normalizePlate(msg.plateHint) || null);
  }
  return null;
}

function bodyPlate(msg: IncomingMessage): string | null {
  if (!msg.body) return null;
  const tokens = msg.body.toUpperCase().split(/[^A-Z0-9]+/);
  for (const token of tokens) {
    const parsed = parsePlate(token);
    if (parsed) return parsed.plate;
  }
  return null;
}

export function associateMessages(
  messages: IncomingMessage[],
  options: AssociateOptions,
): AssociationResult {
  const sorted = [...messages].sort((a, b) => a.ts.getTime() - b.ts.getTime());
  const byKey = new Map(sorted.map((m) => [m.messageKey, m]));
  const consumed = new Set<string>();
  const candidates: VehicleCandidate[] = [];

  const photos = sorted.filter((m) => m.kind === 'image');
  const texts = sorted.filter((m) => m.kind === 'text');

  for (const photo of photos) {
    if (consumed.has(photo.messageKey)) continue;

    let deliveryMessageKey: string | null = null;
    let predictedDeliveryAt: Date | null = null;
    let reason: AssociationReason | null = null;
    let ambiguous = false;

    const ownTimes = photo.body ? extractDeliveryTimeCandidates(photo.body) : [];
    const quoted = photo.quotedMessageKey ? byKey.get(photo.quotedMessageKey) : undefined;
    const quotingThis = texts.filter((t) => t.quotedMessageKey === photo.messageKey);

    if (ownTimes.length > 0) {
      predictedDeliveryAt = extractDeliveryTime(photo.body ?? '', photo.ts, {
        tz: options.tz,
      });
      deliveryMessageKey = photo.messageKey;
      reason = 'same_message';
      if (ownTimes.length > 1) ambiguous = true;
    } else if (quoted && quoted.kind === 'text') {
      const times = extractDeliveryTimeCandidates(quoted.body ?? '');
      if (times.length > 0) {
        predictedDeliveryAt = extractDeliveryTime(quoted.body ?? '', quoted.ts, { tz: options.tz });
        deliveryMessageKey = quoted.messageKey;
        reason = 'quoted';
        if (times.length > 1) ambiguous = true;
      }
    } else if (quotingThis.length > 0) {
      const quotedDelivery = quotingThis
        .map((t) => ({ msg: t, times: extractDeliveryTimeCandidates(t.body ?? '') }))
        .filter((x) => x.times.length > 0);
      if (quotedDelivery.length === 1) {
        const match = quotedDelivery[0] as { msg: IncomingMessage };
        predictedDeliveryAt = extractDeliveryTime(match.msg.body ?? '', match.msg.ts, {
          tz: options.tz,
        });
        deliveryMessageKey = match.msg.messageKey;
        reason = 'quoted';
      } else if (quotedDelivery.length > 1) {
        ambiguous = true;
      }
    }

    if (!predictedDeliveryAt) {
      const windowMs = options.windowMinutes * 60_000;
      const windowCandidates = texts
        .filter((t) => {
          if (consumed.has(t.messageKey)) return false;
          if (!sameSender(t, photo)) return false;
          const delta = Math.abs(t.ts.getTime() - photo.ts.getTime());
          return delta <= windowMs && extractDeliveryTimeCandidates(t.body ?? '').length > 0;
        })
        .sort(
          (a, b) =>
            Math.abs(a.ts.getTime() - photo.ts.getTime()) -
            Math.abs(b.ts.getTime() - photo.ts.getTime()),
        );

      const photoPlates = [messagePlate(photo), bodyPlate(photo)].filter(Boolean) as string[];
      const plateMatched = windowCandidates.find((t) => {
        const tPlate = bodyPlate(t);
        return tPlate !== null && photoPlates.includes(tPlate);
      });

      const chosen = plateMatched ?? windowCandidates[0];
      if (chosen) {
        predictedDeliveryAt = extractDeliveryTime(chosen.body ?? '', chosen.ts, { tz: options.tz });
        deliveryMessageKey = chosen.messageKey;
        reason = plateMatched ? 'plate_match' : 'sender_window';
        if (windowCandidates.length > 1) ambiguous = true;
      }
    }

    const related: string[] = [];
    if (deliveryMessageKey && deliveryMessageKey !== photo.messageKey) {
      related.push(deliveryMessageKey);
      consumed.add(deliveryMessageKey);
    }
    for (const t of quotingThis) {
      if (t.messageKey !== deliveryMessageKey && !consumed.has(t.messageKey)) {
        related.push(t.messageKey);
        consumed.add(t.messageKey);
      }
    }
    consumed.add(photo.messageKey);

    candidates.push({
      photoMessageKey: photo.messageKey,
      deliveryMessageKey,
      relatedMessageKeys: related,
      senderId: photo.senderId,
      senderName: photo.senderName,
      receivedAt: photo.ts,
      predictedDeliveryAt,
      plate: messagePlate(photo) ?? bodyPlate(photo),
      plateConfidence: photo.ocrConfidence ?? null,
      ambiguous,
      reason,
    });
  }

  const unmatchedMessageKeys = sorted
    .filter((m) => !consumed.has(m.messageKey))
    .map((m) => m.messageKey);

  return { candidates, unmatchedMessageKeys };
}
