import { describe, expect, it } from 'vitest';
import { MockOcrEngine, type OcrResult } from '@quality10/shared/node';
import type { JobRecord, MessageInsert } from '../src/db.js';
import { processOcrJob } from '../src/ocr-jobs.js';
import { MemoryDb } from './helpers/memory-db.js';
import { silentLogger } from './helpers/logger.js';

function engineWith(result: OcrResult): MockOcrEngine {
  return new MockOcrEngine(() => result);
}

async function seedVehicleWithPhoto(): Promise<{
  db: MemoryDb;
  messageId: string;
  vehicleId: string;
}> {
  const db = new MemoryDb();
  const message: MessageInsert = {
    messageKey: 'photo-key',
    messageId: null,
    chatJid: 'group@g.us',
    senderId: null,
    senderName: 'João',
    messageTs: new Date('2026-10-16T13:02:00-03:00'),
    kind: 'image',
    body: null,
    mediaPath: 'photo-key.jpg',
    quotedMessageKey: null,
    extractedDeliveryTime: null,
  };
  const { id: messageId } = await db.insertMessage(message);
  const vehicleId = await db.insertVehicle({
    plate: null,
    plateRaw: null,
    plateStatus: 'unknown',
    photoMessageId: messageId,
    photoPath: 'photo-key.jpg',
    employeeId: null,
    employeeName: 'João',
    receivedAt: new Date('2026-10-16T13:02:00-03:00'),
    predictedDeliveryAt: null,
    originalMessageKey: 'photo-key',
    ocrConfidence: null,
    whatsappSendStatus: 'pending',
    needsReview: true,
  });
  db.storage.set('vehicle-photos/photo-key.jpg', Buffer.from('fake-image'));
  return { db, messageId, vehicleId };
}

function buildJob(db: MemoryDb, messageId: string, mediaPath: string): JobRecord {
  return db.addJob({
    id: 'job-1',
    type: 'ocr',
    status: 'processing',
    payload: { messageId, mediaPath },
    attempts: 1,
  });
}

describe('jobs de OCR', () => {
  it('processa a foto enviada pelo painel sem mensagem do WhatsApp', async () => {
    const { db, vehicleId } = await seedVehicleWithPhoto();
    await db.updateVehicle(vehicleId, { photoMessageId: null });
    const job = db.addJob({ id: 'manual-job', type: 'ocr', status: 'processing', payload: { vehicleId, mediaPath: 'photo-key.jpg' }, attempts: 1 });
    await processOcrJob(db, job, engineWith({ plate: 'ABC1D23', confidence: 0.9, format: 'mercosul', rawText: '', candidates: [], engine: 'mock' }), silentLogger);
    expect(db.vehicles.get(vehicleId)).toMatchObject({ plate: 'ABC1D23', plateStatus: 'ocr', needsReview: false });
    expect(db.jobs.get('manual-job')?.status).toBe('done');
  });

  it('preenche a placa com needs_review quando a confiança é baixa', async () => {
    const { db, messageId, vehicleId } = await seedVehicleWithPhoto();
    const job = buildJob(db, messageId, 'photo-key.jpg');

    await processOcrJob(
      db,
      job,
      engineWith({
        plate: 'ABC1234',
        confidence: 0.4,
        format: 'antiga',
        rawText: 'ABC1234',
        candidates: [],
        engine: 'mock',
      }),
      silentLogger,
    );

    const vehicle = db.vehicles.get(vehicleId);
    expect(vehicle?.needsReview).toBe(true);
    expect(vehicle?.ocrConfidence).toBe(0.4);
    expect(vehicle?.plate).toBe('ABC1234');
    expect(vehicle?.plateStatus).toBe('needs_review');
    expect(db.jobs.get('job-1')?.status).toBe('done');
    expect(db.jobs.get('job-1')?.result).toMatchObject({ rawText: 'ABC1234', candidates: [] });
  });

  it('grava placa com plate_status ocr quando a confiança atende o limite', async () => {
    const { db, messageId, vehicleId } = await seedVehicleWithPhoto();
    const job = buildJob(db, messageId, 'photo-key.jpg');

    await processOcrJob(
      db,
      job,
      engineWith({
        plate: 'ABC1D23',
        confidence: 0.9,
        format: 'mercosul',
        rawText: 'ABC1D23',
        candidates: [],
        engine: 'mock',
      }),
      silentLogger,
    );

    const vehicle = db.vehicles.get(vehicleId);
    expect(vehicle?.plate).toBe('ABC1D23');
    expect(vehicle?.plateStatus).toBe('ocr');
    expect(vehicle?.ocrConfidence).toBe(0.9);
    expect(vehicle?.needsReview).toBe(false);
    expect(db.jobs.get('job-1')?.status).toBe('done');
  });

  it('não inventa placa quando o motor retorna null', async () => {
    const { db, messageId, vehicleId } = await seedVehicleWithPhoto();
    const job = buildJob(db, messageId, 'photo-key.jpg');

    await processOcrJob(
      db,
      job,
      engineWith({
        plate: null,
        confidence: 0,
        format: null,
        rawText: '',
        candidates: [],
        engine: 'mock',
      }),
      silentLogger,
    );

    const vehicle = db.vehicles.get(vehicleId);
    expect(vehicle?.plate).toBeNull();
    expect(vehicle?.needsReview).toBe(true);
    const done = db.jobs.get('job-1');
    expect(done?.status).toBe('done');
    expect(done?.result).toMatchObject({ accepted: false, plate: null });
  });

  it.each([
    ['placa confirmada', { plate: 'ABC1D23', plateStatus: 'confirmed' as const }],
    ['placa reconhecida', { plate: 'ABC1D23', plateStatus: 'ocr' as const }],
    ['chassi', { vin: '9BWZZZ377VT004251', vinSuffix: 'VT004251' }],
    ['final do chassi', { vinSuffix: 'VT004251' }],
  ])('não pede revisão por identificação ausente quando já existe %s', async (_description, identity) => {
    const { db, messageId, vehicleId } = await seedVehicleWithPhoto();
    await db.updateVehicle(vehicleId, { ...identity, needsReview: false });
    const job = buildJob(db, messageId, 'photo-key.jpg');

    await processOcrJob(db, job, engineWith({
      plate: null, confidence: 0, format: null, rawText: '', candidates: [], engine: 'mock',
    }), silentLogger);

    expect(db.vehicles.get(vehicleId)?.needsReview).toBe(false);
  });

  it('aceita apenas o final do chassi reconhecido com confiança', async () => {
    const { db, messageId, vehicleId } = await seedVehicleWithPhoto();
    const job = buildJob(db, messageId, 'photo-key.jpg');
    await processOcrJob(db, job, engineWith({
      plate: null, confidence: 0, format: null, rawText: '', candidates: [], engine: 'mock',
      vinSuffix: 'VT004251', vinConfidence: 0.95,
    }), silentLogger);
    expect(db.vehicles.get(vehicleId)).toMatchObject({ plate: null, vinSuffix: 'VT004251', needsReview: false });
  });

  it('preserva revisão existente quando o OCR não esclarece outros motivos', async () => {
    const { db, messageId, vehicleId } = await seedVehicleWithPhoto();
    await db.updateVehicle(vehicleId, { plate: 'ABC1D23', plateStatus: 'confirmed', needsReview: true });
    const job = buildJob(db, messageId, 'photo-key.jpg');
    await processOcrJob(db, job, engineWith({
      plate: null, confidence: 0, format: null, rawText: '', candidates: [], engine: 'mock',
    }), silentLogger);
    expect(db.vehicles.get(vehicleId)?.needsReview).toBe(true);
  });

  it('não perde a placa confiável quando uma nova leitura tem baixa confiança', async () => {
    const { db, messageId, vehicleId } = await seedVehicleWithPhoto();
    await db.updateVehicle(vehicleId, { plate: 'ABC1D23', plateStatus: 'ocr', ocrConfidence: 0.9, needsReview: false });
    const job = buildJob(db, messageId, 'photo-key.jpg');

    await processOcrJob(db, job, engineWith({
      plate: 'XYZ1234', confidence: 0.3, format: 'antiga', rawText: '', candidates: [], engine: 'mock',
    }), silentLogger);

    expect(db.vehicles.get(vehicleId)).toMatchObject({ plate: 'ABC1D23', plateStatus: 'ocr', needsReview: false });
  });

  it('marca o job como failed quando a imagem não existe no storage', async () => {
    const { db, messageId } = await seedVehicleWithPhoto();
    const job = buildJob(db, messageId, 'missing.jpg');

    await processOcrJob(
      db,
      job,
      engineWith({
        plate: null,
        confidence: 0,
        format: null,
        rawText: '',
        candidates: [],
        engine: 'mock',
      }),
      silentLogger,
    );

    const failed = db.jobs.get('job-1');
    expect(failed?.status).toBe('failed');
    expect(failed?.error).toContain('storage_object_not_found');
  });
});

it('não funde veículos de grupos diferentes após OCR', async () => {
  const { db, messageId, vehicleId } = await seedVehicleWithPhoto();
  const other = await db.insertMessage({ messageKey: 'other-photo', messageId: 'other-id', chatJid: 'test@g.us', senderId: null, senderName: null, messageTs: new Date(), kind: 'image', body: null, mediaPath: 'other.jpg', quotedMessageKey: null, extractedDeliveryTime: null });
  const otherVehicleId = await db.insertVehicle({ plate: 'ABC1D23', plateRaw: 'ABC1D23', plateStatus: 'confirmed', photoMessageId: other.id, photoPath: 'other.jpg', employeeId: null, employeeName: null, receivedAt: new Date(), predictedDeliveryAt: null, originalMessageKey: 'other-photo', ocrConfidence: null, whatsappSendStatus: null, needsReview: false });
  await db.insertVehicleMessage(otherVehicleId, other.id, 'photo');
  const job = buildJob(db, messageId, 'photo-key.jpg');
  await processOcrJob(db, job, engineWith({ plate: 'ABC1D23', confidence: 0.9, format: 'mercosul', rawText: '', candidates: [], engine: 'mock' }), silentLogger, { isolateGroups: true });
  expect(db.vehicles.has(vehicleId)).toBe(true);
  expect(db.vehicles.has(otherVehicleId)).toBe(true);
});
