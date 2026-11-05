import { describe, expect, it } from 'vitest';
import type { IncomingMessage } from '@quality10/shared';
import { stableMessageKey } from '@quality10/shared/node';
import { ingestMessage } from '../src/ingest.js';
import { MemoryDb } from './helpers/memory-db.js';
import { silentLogger } from './helpers/logger.js';

const CHAT_JID = 'group@g.us';

function buildMessage(options: {
  senderName: string;
  ts: Date;
  kind: 'image' | 'text';
  body: string | null;
  mediaName?: string | null;
}): IncomingMessage {
  return {
    messageKey: stableMessageKey({
      senderName: options.senderName,
      senderId: null,
      ts: options.ts,
      body: options.body,
      mediaName: options.mediaName ?? null,
    }),
    senderId: null,
    senderName: options.senderName,
    chatJid: CHAT_JID,
    ts: options.ts,
    kind: options.kind,
    body: options.body,
    mediaPath: options.kind === 'image' ? 'photo.jpg' : null,
    quotedMessageKey: null,
  };
}

describe('ingestão com interpretação por IA', () => {
  it('guarda a mensagem sem aplicar as regras antigas quando a IA está ativa', async () => {
    const db = new MemoryDb();
    const msg = buildMessage({ senderName: 'João', ts: new Date('2026-10-16T13:00:00Z'), kind: 'image', body: 'ABC1D23 entrega 16h' });
    const outcome = await ingestMessage(db, msg, { deferToInterpretation: true }, silentLogger);
    expect(outcome.inserted).toBe(true);
    expect(outcome.vehicleIds).toEqual([]);
    expect(db.messages.size).toBe(1);
    expect([...db.messages.values()][0]?.interpretWithAi).toBe(true);
    expect(db.vehicles.size).toBe(0);
  });
});

describe('ingestão de mensagens', () => {
  it('não duplica registro nem veículo ao reingerir a mesma mensagem', async () => {
    const db = new MemoryDb();
    const message = buildMessage({
      senderName: 'João',
      ts: new Date('2026-10-16T13:02:00-03:00'),
      kind: 'image',
      body: 'entrega 16h',
      mediaName: 'IMG-1.jpg',
    });

    const first = await ingestMessage(db, message, {}, silentLogger);
    const second = await ingestMessage(db, message, {}, silentLogger);

    expect(first.inserted).toBe(true);
    expect(second.inserted).toBe(false);
    expect(second.vehicleIds).toEqual([]);
    expect(db.messages.size).toBe(1);
    expect(db.vehicles.size).toBe(1);
  });

  it('cria vehicle com predicted_delivery_at quando foto e horário chegam juntos', async () => {
    const db = new MemoryDb();
    const message = buildMessage({
      senderName: 'João',
      ts: new Date('2026-10-16T13:02:00-03:00'),
      kind: 'image',
      body: 'entrega 16h',
      mediaName: 'IMG-1.jpg',
    });

    const outcome = await ingestMessage(db, message, {}, silentLogger);

    expect(outcome.vehicleIds).toHaveLength(1);
    const vehicle = db.vehicles.get(outcome.vehicleIds[0] as string);
    expect(vehicle?.predictedDeliveryAt?.toISOString()).toBe(
      new Date('2026-10-16T16:00:00-03:00').toISOString(),
    );
    expect(vehicle?.needsReview).toBe(false);
    expect(vehicle?.whatsappSendStatus).toBe('pending');
    expect(vehicle?.originalMessageKey).toBe(message.messageKey);
  });

  it('atualiza o vehicle quando a mensagem posterior completa o horário de entrega', async () => {
    const db = new MemoryDb();
    const photo = buildMessage({
      senderName: 'João',
      ts: new Date('2026-10-16T13:00:00-03:00'),
      kind: 'image',
      body: 'foto do carro',
      mediaName: 'IMG-2.jpg',
    });
    const photoOutcome = await ingestMessage(db, photo, {}, silentLogger);
    const vehicleId = photoOutcome.vehicleIds[0] as string;
    expect(db.vehicles.get(vehicleId)?.needsReview).toBe(true);
    expect(db.vehicles.get(vehicleId)?.predictedDeliveryAt).toBeNull();

    const text = buildMessage({
      senderName: 'João',
      ts: new Date('2026-10-16T13:10:00-03:00'),
      kind: 'text',
      body: 'entrega 17h30',
    });
    const textOutcome = await ingestMessage(db, text, {}, silentLogger);

    expect(textOutcome.vehicleIds).toEqual([vehicleId]);
    expect(db.vehicles.size).toBe(1);
    const vehicle = db.vehicles.get(vehicleId);
    expect(vehicle?.predictedDeliveryAt?.toISOString()).toBe(
      new Date('2026-10-16T17:30:00-03:00').toISOString(),
    );
    expect(vehicle?.needsReview).toBe(false);
    const relations = db.vehicleMessages.filter((link) => link.vehicleId === vehicleId);
    expect(relations.map((link) => link.relation).sort()).toEqual(['delivery_time', 'photo']);
  });

  it('marca needs_review quando a mensagem da foto tem horários ambíguos', async () => {
    const db = new MemoryDb();
    const photo = buildMessage({
      senderName: 'Maria',
      ts: new Date('2026-10-16T13:00:00-03:00'),
      kind: 'image',
      body: 'entrega 18h ou 19h',
      mediaName: 'IMG-3.jpg',
    });
    const outcome = await ingestMessage(db, photo, {}, silentLogger);

    const vehicle = db.vehicles.get(outcome.vehicleIds[0] as string);
    expect(vehicle?.predictedDeliveryAt?.toISOString()).toBe(
      new Date('2026-10-16T18:00:00-03:00').toISOString(),
    );
    expect(vehicle?.needsReview).toBe(true);
    expect(db.vehicles.size).toBe(1);
  });

  it('usa snapshot de employee_name quando não há funcionário com o mesmo nome', async () => {
    const db = new MemoryDb();
    db.employees = [{ id: 'emp-1', name: 'Carlos', whatsappSenderId: null }];
    const message = buildMessage({
      senderName: 'João',
      ts: new Date('2026-10-16T13:02:00-03:00'),
      kind: 'image',
      body: 'entrega 16h',
      mediaName: 'IMG-4.jpg',
    });

    const outcome = await ingestMessage(db, message, {}, silentLogger);
    const vehicle = db.vehicles.get(outcome.vehicleIds[0] as string);
    expect(vehicle?.employeeId).toBeNull();
    expect(vehicle?.employeeName).toBe('João');

    db.employees = [{ id: 'emp-2', name: 'joão', whatsappSenderId: null }];
    const message2 = buildMessage({
      senderName: 'João',
      ts: new Date('2026-10-16T14:02:00-03:00'),
      kind: 'image',
      body: 'entrega 16h',
      mediaName: 'IMG-5.jpg',
    });
    const outcome2 = await ingestMessage(db, message2, {}, silentLogger);
    const vehicle2 = db.vehicles.get(outcome2.vehicleIds[0] as string);
    expect(vehicle2?.employeeId).toBe('emp-2');
    expect(vehicle2?.employeeName).toBe('joão');
  });

  it('cria job de ocr para foto sem placa e não cria quando já existe placa', async () => {
    const db = new MemoryDb();
    const withoutPlate = buildMessage({
      senderName: 'João',
      ts: new Date('2026-10-16T13:02:00-03:00'),
      kind: 'image',
      body: 'entrega 16h',
      mediaName: 'IMG-6.jpg',
    });
    await ingestMessage(db, withoutPlate, {}, silentLogger);
    expect(db.jobs.size).toBe(1);
    const job = [...db.jobs.values()][0];
    expect(job?.type).toBe('ocr');
    expect(job?.payload).toHaveProperty('mediaPath', 'photo.jpg');

    const withPlate: IncomingMessage = {
      ...buildMessage({
        senderName: 'João',
        ts: new Date('2026-10-16T14:02:00-03:00'),
        kind: 'image',
        body: 'entrega 16h',
        mediaName: 'IMG-7.jpg',
      }),
      plateHint: 'ABC1D23',
      ocrConfidence: 0.9,
    };
    const outcome = await ingestMessage(db, withPlate, {}, silentLogger);
    const vehicle = db.vehicles.get(outcome.vehicleIds[0] as string);
    expect(vehicle?.plate).toBe('ABC1D23');
    expect(vehicle?.plateStatus).toBe('ocr');
    expect(db.jobs.size).toBe(1);
  });
});
