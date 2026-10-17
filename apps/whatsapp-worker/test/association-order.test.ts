import { describe, expect, it } from 'vitest';
import type { IncomingMessage } from '@quality10/shared';
import { importMessageKey } from '@quality10/shared/node';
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
  quotedMessageKey?: string | null;
}): IncomingMessage {
  return {
    messageKey: importMessageKey({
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
    quotedMessageKey: options.quotedMessageKey ?? null,
  };
}

describe('ingestão — ordens de associação entre anexo e horário', () => {
  it('horário→anexo: texto anterior vincula-se à foto que chega depois', async () => {
    const db = new MemoryDb();
    const text = buildMessage({
      senderName: 'João',
      ts: new Date('2026-10-05T13:00:00-03:00'),
      kind: 'text',
      body: 'entrega 17h',
    });
    await ingestMessage(db, text, { source: 'live' }, silentLogger);
    expect(db.vehicles.size).toBe(0);

    const photo = buildMessage({
      senderName: 'João',
      ts: new Date('2026-10-05T13:10:00-03:00'),
      kind: 'image',
      body: 'foto do carro',
      mediaName: 'IMG-1.jpg',
    });
    const outcome = await ingestMessage(db, photo, { source: 'live' }, silentLogger);

    expect(outcome.vehicleIds).toHaveLength(1);
    const vehicle = db.vehicles.get(outcome.vehicleIds[0] as string);
    expect(vehicle?.predictedDeliveryAt?.toISOString()).toBe(
      new Date('2026-10-05T17:00:00-03:00').toISOString(),
    );
    expect(vehicle?.needsReview).toBe(false);
    const relations = db.vehicleMessages
      .filter((link) => link.vehicleId === outcome.vehicleIds[0])
      .map((link) => link.relation)
      .sort();
    expect(relations).toEqual(['delivery_time', 'photo']);
  });

  it('resposta citada do texto para a foto completa o horário', async () => {
    const db = new MemoryDb();
    const photo = buildMessage({
      senderName: 'Maria',
      ts: new Date('2026-10-05T13:00:00-03:00'),
      kind: 'image',
      body: 'carro chegou',
      mediaName: 'IMG-2.jpg',
    });
    const created = await ingestMessage(db, photo, { source: 'live' }, silentLogger);
    const vehicleId = created.vehicleIds[0] as string;
    expect(db.vehicles.get(vehicleId)?.needsReview).toBe(true);

    const reply = buildMessage({
      senderName: 'Maria',
      ts: new Date('2026-10-05T13:20:00-03:00'),
      kind: 'text',
      body: 'sai às 19h',
      quotedMessageKey: photo.messageKey,
    });
    const outcome = await ingestMessage(db, reply, { source: 'live' }, silentLogger);

    expect(outcome.vehicleIds).toEqual([vehicleId]);
    expect(db.vehicles.size).toBe(1);
    expect(db.vehicles.get(vehicleId)?.predictedDeliveryAt?.toISOString()).toBe(
      new Date('2026-10-05T19:00:00-03:00').toISOString(),
    );
    expect(db.vehicles.get(vehicleId)?.needsReview).toBe(false);
  });

  it('foto citando texto com horário vincula como quoted', async () => {
    const db = new MemoryDb();
    const text = buildMessage({
      senderName: 'Pedro',
      ts: new Date('2026-10-05T13:00:00-03:00'),
      kind: 'text',
      body: 'entrega 18h',
    });
    await ingestMessage(db, text, { source: 'live' }, silentLogger);

    const photo = buildMessage({
      senderName: 'Pedro',
      ts: new Date('2026-10-05T13:30:00-03:00'),
      kind: 'image',
      body: 'foto',
      mediaName: 'IMG-3.jpg',
      quotedMessageKey: text.messageKey,
    });
    const outcome = await ingestMessage(db, photo, { source: 'live' }, silentLogger);

    const vehicle = db.vehicles.get(outcome.vehicleIds[0] as string);
    expect(vehicle?.predictedDeliveryAt?.toISOString()).toBe(
      new Date('2026-10-05T18:00:00-03:00').toISOString(),
    );
    expect(vehicle?.needsReview).toBe(false);
    const relations = db.vehicleMessages
      .filter((link) => link.vehicleId === outcome.vehicleIds[0])
      .map((link) => link.relation)
      .sort();
    expect(relations).toEqual(['delivery_time', 'photo']);
  });

  it('anexo sem horário permanece como pendente de revisão', async () => {
    const db = new MemoryDb();
    const photo = buildMessage({
      senderName: 'Ana',
      ts: new Date('2026-10-05T13:00:00-03:00'),
      kind: 'image',
      body: null,
      mediaName: 'IMG-4.jpg',
    });
    const outcome = await ingestMessage(db, photo, { source: 'live' }, silentLogger);
    const vehicle = db.vehicles.get(outcome.vehicleIds[0] as string);
    expect(vehicle?.predictedDeliveryAt).toBeNull();
    expect(vehicle?.needsReview).toBe(true);
    expect(db.vehicles.size).toBe(1);
  });
});

describe('ingestão — anexo de imagem e idempotência', () => {
  it('sobe o buffer da foto e grava o caminho derivado da chave', async () => {
    const db = new MemoryDb();
    const photo = buildMessage({
      senderName: 'João',
      ts: new Date('2026-10-05T13:02:00-03:00'),
      kind: 'image',
      body: 'entrega 16h',
      mediaName: 'IMG-5.jpg',
    });
    const bytes = Buffer.from('jpeg-bytes');
    const outcome = await ingestMessage(
      db,
      photo,
      { source: 'live', photoBuffer: bytes },
      silentLogger,
    );

    const expectedPath = `${photo.messageKey}.jpg`;
    expect(db.storage.has(`vehicle-photos/${expectedPath}`)).toBe(true);
    expect(db.storage.get(`vehicle-photos/${expectedPath}`)).toEqual(bytes);
    const vehicle = db.vehicles.get(outcome.vehicleIds[0] as string);
    expect(vehicle?.photoPath).toBe(expectedPath);
  });

  it('descarta reingestão quando a chave estável é a mesma (nome em caixa/acentos diferentes)', async () => {
    const db = new MemoryDb();
    const first = buildMessage({
      senderName: 'João',
      ts: new Date('2026-10-05T13:02:00-03:00'),
      kind: 'image',
      body: 'entrega 16h',
      mediaName: 'IMG-6.jpg',
    });
    const repeat = buildMessage({
      senderName: ' JOÃO ',
      ts: new Date('2026-10-05T13:02:00-03:00'),
      kind: 'image',
      body: 'entrega 16h',
      mediaName: 'IMG-6.jpg',
    });
    expect(repeat.messageKey).toBe(first.messageKey);

    const a = await ingestMessage(db, first, { source: 'live' }, silentLogger);
    const b = await ingestMessage(db, repeat, { source: 'live' }, silentLogger);
    expect(a.inserted).toBe(true);
    expect(b.inserted).toBe(false);
    expect(b.vehicleIds).toEqual([]);
    expect(db.messages.size).toBe(1);
    expect(db.vehicles.size).toBe(1);
  });
});
