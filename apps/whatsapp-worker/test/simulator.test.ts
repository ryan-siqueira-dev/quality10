import { describe, expect, it } from 'vitest';
import { formatInTz } from '@quality10/shared';
import { MockOcrEngine } from '@quality10/shared/node';
import { startSimulator } from '../src/simulator.js';
import { MemoryDb } from './helpers/memory-db.js';
import { silentLogger } from './helpers/logger.js';

const tinyJpeg = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
]);

async function withSimulator(
  db: MemoryDb,
  engine: MockOcrEngine,
  run: (base: string) => Promise<void>,
): Promise<void> {
  const handle = await startSimulator({
    db,
    engine,
    logger: silentLogger,
    mode: 'simulation',
    port: 0,
    groupJid: 'group@g.us',
  });
  try {
    await run(`http://127.0.0.1:${handle.port}`);
  } finally {
    await handle.close();
  }
}

describe('simulador HTTP', () => {
  it('responde o health com modo e conexão', async () => {
    const db = new MemoryDb();
    db.setConnection('connected');
    await withSimulator(db, new MockOcrEngine(), async (base) => {
      const response = await fetch(`${base}/health`);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ status: 'ok', mode: 'simulation', connection: 'connected' });
    });
  });

  it('ingeri imagem com OCR e cria vehicle com placa e horário', async () => {
    const db = new MemoryDb();
    const engine = new MockOcrEngine(() => ({
      plate: 'ABC1D23',
      confidence: 0.92,
      format: 'mercosul',
      rawText: 'ABC1D23',
      candidates: [],
      engine: 'mock',
    }));
    await withSimulator(db, engine, async (base) => {
      const response = await fetch(`${base}/simulate/incoming`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          senderName: 'João',
          kind: 'image',
          imageBase64: tinyJpeg.toString('base64'),
          deliveryTime: '17:30',
        }),
      });
      expect(response.status).toBe(200);
      const payload = (await response.json()) as { ok: boolean; messageKey: string; inserted: boolean; vehicleIds: string[] };
      expect(payload.ok).toBe(true);
      expect(payload.inserted).toBe(true);
      expect(payload.vehicleIds).toHaveLength(1);
      expect(db.messages.size).toBe(1);
      expect(db.storage.has(`vehicle-photos/${payload.messageKey}.jpg`)).toBe(true);
      const vehicle = db.vehicles.get(payload.vehicleIds[0] as string);
      expect(vehicle?.plate).toBe('ABC1D23');
      expect(vehicle?.plateStatus).toBe('ocr');
      expect(vehicle?.predictedDeliveryAt).not.toBeNull();
      expect(
        formatInTz(vehicle?.predictedDeliveryAt as Date, 'HH:mm', 'America/Sao_Paulo'),
      ).toBe('17:30');
      expect(vehicle?.needsReview).toBe(false);
    });
  });

  it('usa a placa explícita sem chamar OCR e não agenda job', async () => {
    const db = new MemoryDb();
    await withSimulator(db, new MockOcrEngine(), async (base) => {
      const response = await fetch(`${base}/simulate/incoming`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          senderName: 'Maria',
          kind: 'image',
          imageBase64: tinyJpeg.toString('base64'),
          plate: 'ABC1234',
          body: 'entrega 16h',
        }),
      });
      expect(response.status).toBe(200);
      const vehicle = [...db.vehicles.values()][0];
      expect(vehicle?.plate).toBe('ABC1234');
      expect(vehicle?.plateStatus).toBe('confirmed');
      expect(vehicle?.predictedDeliveryAt).not.toBeNull();
      expect(db.jobs.size).toBe(0);
    });
  });

  it('retorna 400 para corpo inválido e 404 para rota desconhecida', async () => {
    const db = new MemoryDb();
    await withSimulator(db, new MockOcrEngine(), async (base) => {
      const invalid = await fetch(`${base}/simulate/incoming`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ kind: 'text' }),
      });
      expect(invalid.status).toBe(400);

      const brokenJson = await fetch(`${base}/simulate/incoming`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{nope',
      });
      expect(brokenJson.status).toBe(400);

      const missing = await fetch(`${base}/nope`);
      expect(missing.status).toBe(404);

      const wrongMethod = await fetch(`${base}/simulate/incoming`, { method: 'GET' });
      expect(wrongMethod.status).toBe(405);
    });
  });
});
