import { describe, expect, it } from 'vitest';
import type { IncomingMessage } from '@quality10/shared';
import { MockOcrEngine, stableMessageKey, type OcrResult } from '@quality10/shared/node';
import { ingestMessage } from '../src/ingest.js';
import { processOcrJob } from '../src/ocr-jobs.js';
import { MemoryDb } from './helpers/memory-db.js';
import { silentLogger } from './helpers/logger.js';

const CHAT_JID = 'group@g.us';

const LIST_TEXT = `ENTREGA DE SEXTA
LVUGTBHD6VD030171 30/10/2026 09:00 - OMODA PRATA
LVUGTBHD1VD022799 - omoda preto - 17:30
ENTREGA DE SABADO
LNNBBDEE6VC015466 31/10/2026 09:00 - JAECOO CINZA`;

function build(options: {
  kind: 'image' | 'text';
  body: string | null;
  ts: Date;
  mediaName: string;
}): IncomingMessage {
  const senderName = 'Carol';
  return {
    messageKey: stableMessageKey({
      senderName,
      senderId: null,
      ts: options.ts,
      body: options.body,
      mediaName: options.mediaName,
    }),
    senderId: null,
    senderName,
    chatJid: CHAT_JID,
    ts: options.ts,
    kind: options.kind,
    body: options.body,
    mediaPath: options.kind === 'image' ? 'photo.jpg' : null,
    quotedMessageKey: null,
  };
}

function ocrResult(partial: Partial<OcrResult>): OcrResult {
  return {
    plate: null,
    confidence: 0,
    format: null,
    rawText: '',
    candidates: [],
    engine: 'mock',
    ...partial,
  };
}

const LIST_TS = new Date('2026-10-29T10:00:00-03:00');

describe('lista de veículos sem foto', () => {
  it('cria um veículo por linha, sem foto, sem OCR e sem resposta de pronto', async () => {
    const db = new MemoryDb();
    const outcome = await ingestMessage(
      db,
      build({ kind: 'text', body: LIST_TEXT, ts: LIST_TS, mediaName: 'LISTA-1' }),
      {},
      silentLogger,
    );

    expect(outcome.vehicleIds).toHaveLength(3);
    expect(db.vehicles.size).toBe(3);
    expect(db.jobs.size).toBe(0);
    const vehicles = [...db.vehicles.values()];
    for (const vehicle of vehicles) {
      expect(vehicle.photoMessageId).toBeNull();
      expect(vehicle.whatsappSendStatus).toBeNull();
      expect(vehicle.originalMessageKey).toBeNull();
    }
    const byVin = new Map(vehicles.map((vehicle) => [vehicle.vin, vehicle]));
    expect(byVin.get('LVUGTBHD6VD030171')).toMatchObject({
      vinSuffix: 'VD030171',
      notes: null,
      needsReview: false,
      predictedDeliveryAt: new Date('2026-10-30T09:00:00-03:00'),
    });
    expect(byVin.get('LVUGTBHD1VD022799')?.predictedDeliveryAt).toEqual(
      new Date('2026-10-30T17:30:00-03:00'),
    );
    expect(byVin.get('LNNBBDEE6VC015466')?.predictedDeliveryAt).toEqual(
      new Date('2026-10-31T09:00:00-03:00'),
    );
  });

  it('reenviar a mesma lista atualiza os veículos e não duplica', async () => {
    const db = new MemoryDb();
    await ingestMessage(db, build({ kind: 'text', body: LIST_TEXT, ts: LIST_TS, mediaName: 'LISTA-1' }), {}, silentLogger);
    await ingestMessage(
      db,
      build({ kind: 'text', body: LIST_TEXT, ts: new Date('2026-10-29T11:00:00-03:00'), mediaName: 'LISTA-2' }),
      {},
      silentLogger,
    );

    expect(db.vehicles.size).toBe(3);
    expect(db.events.filter((event) => event.type === 'vehicle_list_updated')).toHaveLength(3);
  });

  it('linha com dígito verificador inválido entra marcada para revisão', async () => {
    const db = new MemoryDb();
    const outcome = await ingestMessage(
      db,
      build({
        kind: 'text',
        body: 'LVUGTBHD5VD030171 30/10/2026 09:00 - OMODA PRATA',
        ts: LIST_TS,
        mediaName: 'LISTA-3',
      }),
      {},
      silentLogger,
    );
    expect(db.vehicles.get(outcome.vehicleIds[0] as string)?.needsReview).toBe(true);
  });

  it('cria veículos quando a lista informa somente o número do vidro', async () => {
    const db = new MemoryDb();
    const outcome = await ingestMessage(
      db,
      build({
        kind: 'text',
        body: 'ENTREGA DE SEXTA\nVD665965 30/10/2026 09:00 - OMODA PRATA\nVC019144 30/10/2026 10:00 - JAECOO CINZA',
        ts: LIST_TS,
        mediaName: 'LISTA-SUFIXO',
      }),
      {},
      silentLogger,
    );
    expect(outcome.vehicleIds).toHaveLength(2);
    expect([...db.vehicles.values()]).toMatchObject([
      { plate: null, vin: null, vinSuffix: 'VD665965', model: 'OMODA', color: 'PRATA' },
      { plate: null, vin: null, vinSuffix: 'VC019144', model: 'JAECOO', color: 'CINZA' },
    ]);
  });

  it('não grava a numeração do vidro no campo de placa de uma foto individual', async () => {
    const db = new MemoryDb();
    const outcome = await ingestMessage(
      db,
      build({
        kind: 'image',
        body: 'VD665965 entrega 17h30',
        ts: new Date('2026-10-29T10:02:00-03:00'),
        mediaName: 'FOTO-SUFIXO',
      }),
      {},
      silentLogger,
    );
    const vehicle = db.vehicles.get(outcome.vehicleIds[0] as string);
    expect(vehicle).toMatchObject({ plate: null, vin: null, vinSuffix: 'VD665965' });
  });

  it('foto sem identificação entra sem horário e só migra para o veículo da lista pelo OCR', async () => {
    const db = new MemoryDb();
    await ingestMessage(db, build({ kind: 'text', body: LIST_TEXT, ts: LIST_TS, mediaName: 'LISTA-4' }), {}, silentLogger);

    const photo = build({
      kind: 'image',
      body: null,
      ts: new Date('2026-10-29T10:02:00-03:00'),
      mediaName: 'FOTO-1',
    });
    const photoOutcome = await ingestMessage(db, photo, {}, silentLogger);
    expect(db.vehicles.size).toBe(4);
    const photoVehicle = db.vehicles.get(photoOutcome.vehicleIds[0] as string);
    expect(photoVehicle?.predictedDeliveryAt).toBeNull();
    expect(photoVehicle?.needsReview).toBe(true);
    expect(db.jobs.size).toBe(1);

    db.storage.set('vehicle-photos/photo.jpg', Buffer.from('fake-image'));
    const [job] = [...db.jobs.values()];
    if (!job) throw new Error('ocr job missing');
    const engine = new MockOcrEngine(() =>
      ocrResult({ vin: null, vinSuffix: 'VD022799', vinConfidence: 0.95 }),
    );
    await processOcrJob(db, { ...job, status: 'processing' }, engine, silentLogger);

    expect(db.vehicles.size).toBe(3);
    const listVehicle = [...db.vehicles.values()].find((vehicle) => vehicle.vin === 'LVUGTBHD1VD022799');
    expect(listVehicle?.photoMessageId).toBe(photoOutcome.messageId);
    expect(listVehicle?.predictedDeliveryAt).toEqual(new Date('2026-10-30T17:30:00-03:00'));
    expect(listVehicle?.needsReview).toBe(false);
    const relations = db.vehicleMessages
      .filter((link) => link.vehicleId === listVehicle?.id)
      .map((link) => link.relation)
      .sort();
    expect(relations).toEqual(['delivery_time', 'photo']);
  });

  it('chassi na legenda da foto completa o veículo quando a lista chega depois', async () => {
    const db = new MemoryDb();
    const photoOutcome = await ingestMessage(
      db,
      build({
        kind: 'image',
        body: 'Lavação de preparação - LVUGTBHD6VD030171',
        ts: new Date('2026-10-29T09:50:00-03:00'),
        mediaName: 'FOTO-2',
      }),
      {},
      silentLogger,
    );
    const vehicleId = photoOutcome.vehicleIds[0] as string;
    expect(db.vehicles.get(vehicleId)?.vin).toBe('LVUGTBHD6VD030171');

    const listOutcome = await ingestMessage(
      db,
      build({
        kind: 'text',
        body: 'LVUGTBHD6VD030171 30/10/2026 09:00 - OMODA PRATA',
        ts: LIST_TS,
        mediaName: 'LISTA-5',
      }),
      {},
      silentLogger,
    );

    expect(listOutcome.vehicleIds).toEqual([vehicleId]);
    expect(db.vehicles.size).toBe(1);
    expect(db.vehicles.get(vehicleId)).toMatchObject({
      model: 'OMODA',
      color: 'PRATA',
      predictedDeliveryAt: new Date('2026-10-30T09:00:00-03:00'),
    });
    expect(db.vehicles.get(vehicleId)?.photoMessageId).toBe(photoOutcome.messageId);
  });
});

it('não associa veículo de lista nem foto a veículo do outro grupo', async () => {
  const db = new MemoryDb();
  const list = build({ kind: 'text', body: LIST_TEXT, ts: LIST_TS, mediaName: 'duas-listas' });
  const main = await ingestMessage(db, { ...list, chatJid: 'main@g.us', messageKey: 'main-list' }, { isolateGroups: true }, silentLogger);
  const test = await ingestMessage(db, { ...list, chatJid: 'test@g.us', messageKey: 'test-list' }, { isolateGroups: true }, silentLogger);
  expect(main.vehicleIds).toHaveLength(3);
  expect(test.vehicleIds).toHaveLength(3);
  expect(db.vehicles.size).toBe(6);
  const photo = build({ kind: 'image', body: 'LVUGTBHD6VD030171', ts: LIST_TS, mediaName: 'duas-fotos' });
  const result = await ingestMessage(db, { ...photo, chatJid: 'test@g.us', messageKey: 'test-photo' }, { isolateGroups: true }, silentLogger);
  expect(test.vehicleIds).toContain(result.vehicleIds[0]);
  expect(main.vehicleIds).not.toContain(result.vehicleIds[0]);
});
