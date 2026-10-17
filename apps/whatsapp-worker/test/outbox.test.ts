import { describe, expect, it } from 'vitest';
import { importMessageKey } from '@quality10/shared/node';
import {
  createSimulationTransport,
  processOutbox,
  type OutboxTransport,
} from '../src/outbox.js';
import { MemoryDb } from './helpers/memory-db.js';
import { silentLogger } from './helpers/logger.js';

function seedDb(): MemoryDb {
  const db = new MemoryDb();
  db.employees = [{ id: 'emp-1', name: 'João', whatsappSenderId: null }];
  return db;
}

function countingTransport(
  behaviour: 'ok' | 'fail' | 'fail_with_quote' = 'ok',
): OutboxTransport & { calls: number } {
  let count = 0;
  return {
    simulated: true,
    get calls(): number {
      return count;
    },
    send(_target: string, _body: string, quote: { remoteJid: string; messageId: string } | null) {
      count += 1;
      if (behaviour === 'fail') return Promise.reject(new Error('send_failed'));
      if (behaviour === 'fail_with_quote' && quote) return Promise.reject(new Error('quote_failed'));
      return Promise.resolve();
    },
  };
}

describe('outbox em modo simulação', () => {
  it('marca sent, grava evento simulado e atualiza o veículo em sucesso', async () => {
    const db = seedDb();
    const messageKey = importMessageKey({
      senderName: 'João',
      senderId: null,
      ts: new Date('2026-10-16T13:02:00-03:00'),
      body: 'entrega 16h',
      mediaName: null,
    });
    const message = await db.insertMessage({
      messageKey,
      messageId: 'WA_MSG_1',
      chatJid: 'group@g.us',
      senderId: null,
      senderName: 'João',
      messageTs: new Date('2026-10-16T13:02:00-03:00'),
      kind: 'text',
      body: 'entrega 16h',
      mediaPath: null,
      quotedMessageKey: null,
      extractedDeliveryTime: null,
      source: 'live',

    });
    const vehicleId = await db.insertVehicle({
      plate: null,
      plateRaw: null,
      plateStatus: 'unknown',
      photoMessageId: message.id,
      photoPath: null,
      employeeId: null,
      employeeName: 'João',
      receivedAt: new Date('2026-10-16T13:02:00-03:00'),
      predictedDeliveryAt: new Date('2026-10-16T16:00:00-03:00'),
      source: 'live',
      historical: false,

      originalMessageKey: messageKey,
      ocrConfidence: null,
      whatsappSendStatus: 'pending',
      needsReview: false,
    });
    const outboxId = db.addOutboxItem({
      idempotencyKey: 'ready_reply:1',
      vehicleId,
      quotedMessageKey: messageKey,
    });

    const result = await processOutbox(db, createSimulationTransport(silentLogger), silentLogger);

    expect(result).toEqual({ claimed: 1, sent: 1, failed: 0 });
    const item = db.outbox.get(outboxId);
    expect(item?.status).toBe('sent');
    expect(item?.sentAt).toBeInstanceOf(Date);
    const vehicle = db.vehicles.get(vehicleId);
    expect(vehicle?.whatsappSendStatus).toBe('sent');
    const event = db.events.find((entry) => entry.type === 'send_result');
    expect(event?.payload).toMatchObject({ simulated: true, success: true, quoted: true });
  });

  it('marca failed com last_error e evento success:false quando o envio falha', async () => {
    const db = seedDb();
    const vehicleId = await db.insertVehicle({
      plate: null,
      plateRaw: null,
      plateStatus: 'unknown',
      photoMessageId: null,
      photoPath: null,
      employeeId: null,
      employeeName: 'Maria',
      receivedAt: new Date(),
      predictedDeliveryAt: null,
      source: 'live',
      historical: false,

      originalMessageKey: null,
      ocrConfidence: null,
      whatsappSendStatus: 'pending',
      needsReview: true,
    });
    const outboxId = db.addOutboxItem({ idempotencyKey: 'ready_reply:2', vehicleId });

    const result = await processOutbox(db, countingTransport('fail'), silentLogger);

    expect(result).toEqual({ claimed: 1, sent: 0, failed: 1 });
    const item = db.outbox.get(outboxId);
    expect(item?.status).toBe('failed');
    expect(item?.lastError).toBe('send_failed');
    expect(item?.sentAt).toBeNull();
    const vehicle = db.vehicles.get(vehicleId);
    expect(vehicle?.whatsappSendStatus).toBe('failed');
    const event = db.events.find((entry) => entry.type === 'send_result');
    expect(event?.payload).toMatchObject({ success: false });
  });

  it('reprocessa envio parado em sending além da janela de 2 minutos', async () => {
    const db = seedDb();
    const outboxId = db.addOutboxItem({ idempotencyKey: 'ready_reply:3', status: 'sending' });
    const transport = countingTransport('ok');

    const fresh = await processOutbox(db, transport, silentLogger);
    expect(fresh.claimed).toBe(0);

    const item = db.outbox.get(outboxId);
    if (item) item.updatedAt = new Date(Date.now() - 3 * 60_000);
    const retry = await processOutbox(db, transport, silentLogger);
    expect(retry).toEqual({ claimed: 1, sent: 1, failed: 0 });
    expect(db.outbox.get(outboxId)?.status).toBe('sent');
  });

  it('não reenvia item já confirmado como sent', async () => {
    const db = seedDb();
    db.addOutboxItem({ idempotencyKey: 'ready_reply:4', status: 'sent', sentAt: new Date() });
    const transport = countingTransport('ok');

    const first = await processOutbox(db, transport, silentLogger);
    const second = await processOutbox(db, transport, silentLogger);

    expect(first.claimed).toBe(0);
    expect(second.claimed).toBe(0);
    expect(transport.calls).toBe(0);
  });

  it('processa o item pendente uma única vez mesmo com dois ciclos seguidos', async () => {
    const db = seedDb();
    db.addOutboxItem({ idempotencyKey: 'ready_reply:5' });
    const transport = countingTransport('ok');

    const first = await processOutbox(db, transport, silentLogger);
    const second = await processOutbox(db, transport, silentLogger);

    expect(first.sent).toBe(1);
    expect(second.claimed).toBe(0);
    expect(transport.calls).toBe(1);
  });

  it('reenvia sem citação quando a citação falha e registra quoted:false', async () => {
    const db = seedDb();
    const messageKey = importMessageKey({
      senderName: 'João',
      senderId: null,
      ts: new Date('2026-10-16T13:02:00-03:00'),
      body: 'entrega 16h',
      mediaName: null,
    });
    await db.insertMessage({
      messageKey,
      messageId: 'WA_MSG_9',
      chatJid: 'group@g.us',
      senderId: null,
      senderName: 'João',
      messageTs: new Date('2026-10-16T13:02:00-03:00'),
      kind: 'text',
      body: 'entrega 16h',
      mediaPath: null,
      quotedMessageKey: null,
      extractedDeliveryTime: null,
      source: 'live',

    });
    const outboxId = db.addOutboxItem({ idempotencyKey: 'ready_reply:6', quotedMessageKey: messageKey });

    const transport = countingTransport('fail_with_quote');
    const result = await processOutbox(db, transport, silentLogger);

    expect(result).toEqual({ claimed: 1, sent: 1, failed: 0 });
    expect(transport.calls).toBe(2);
    const item = db.outbox.get(outboxId);
    expect(item?.status).toBe('sent');
  });

  it('usa destino simulado quando não há grupo configurado em modo simulação', async () => {
    const db = seedDb();
    db.settings.whatsappGroupJid = null;
    const outboxId = db.addOutboxItem({ idempotencyKey: 'ready_reply:7' });

    const result = await processOutbox(db, createSimulationTransport(silentLogger), silentLogger);

    expect(result).toEqual({ claimed: 1, sent: 1, failed: 0 });
    const item = db.outbox.get(outboxId);
    expect(item?.status).toBe('sent');
  });

  it('marca failed quando não há grupo configurado em envio real', async () => {
    const db = seedDb();
    db.settings.whatsappGroupJid = null;
    const outboxId = db.addOutboxItem({ idempotencyKey: 'ready_reply:8' });
    const fakeReal: OutboxTransport = {
      simulated: false,
      send: () => Promise.resolve(),
    };

    const result = await processOutbox(db, fakeReal, silentLogger);

    expect(result.failed).toBe(1);
    const item = db.outbox.get(outboxId);
    expect(item?.status).toBe('failed');
    expect(item?.lastError).toBe('missing_whatsapp_group_jid');
  });
});
