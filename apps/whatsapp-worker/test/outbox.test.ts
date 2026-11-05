import { describe, expect, it } from 'vitest';
import { stableMessageKey } from '@quality10/shared/node';
import {
  buildQuotedMessage,
  createSimulationTransport,
  isQuoteRelatedError,
  processOutbox,
  type OutboxQuote,
  type OutboxTransport,
} from '../src/outbox.js';
import { MemoryDb } from './helpers/memory-db.js';
import { silentLogger } from './helpers/logger.js';

function seedDb(): MemoryDb {
  const db = new MemoryDb();
  db.employees = [{ id: 'emp-1', name: 'João', whatsappSenderId: null }];
  return db;
}

async function seedVehicle(db: MemoryDb, employeeName = 'yas'): Promise<string> {
  return db.insertVehicle({
    plate: null,
    plateRaw: null,
    plateStatus: 'unknown',
    photoMessageId: null,
    photoPath: null,
    employeeId: null,
    employeeName,
    receivedAt: new Date(),
    predictedDeliveryAt: null,
    originalMessageKey: null,
    ocrConfidence: null,
    whatsappSendStatus: 'pending',
    needsReview: false,
  });
}

function countingTransport(
  behaviour: 'ok' | 'fail' | 'fail_with_quote' | 'fail_not_acceptable_with_quote' = 'ok',
): OutboxTransport & { calls: number; lastQuote: OutboxQuote | null | undefined } {
  let count = 0;
  let lastQuote: OutboxQuote | null | undefined;
  return {
    simulated: true,
    get calls(): number {
      return count;
    },
    get lastQuote(): OutboxQuote | null | undefined {
      return lastQuote;
    },
    send(_target: string, _body: string, quote: OutboxQuote | null) {
      count += 1;
      lastQuote = quote;
      if (behaviour === 'fail') return Promise.reject(new Error('send_failed'));
      if (behaviour === 'fail_with_quote' && quote) return Promise.reject(new Error('quote_failed'));
      if (behaviour === 'fail_not_acceptable_with_quote' && quote) {
        return Promise.reject(new Error('not-acceptable'));
      }
      return Promise.resolve();
    },
  };
}

describe('outbox em modo simulação', () => {
  it('marca sent, grava evento simulado e atualiza o veículo em sucesso', async () => {
    const db = seedDb();
    const messageKey = stableMessageKey({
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
    const messageKey = stableMessageKey({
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

    });
    const outboxId = db.addOutboxItem({
      idempotencyKey: 'ready_reply:6',
      vehicleId: await seedVehicle(db, 'João'),
      quotedMessageKey: messageKey,
    });

    const transport = countingTransport('fail_with_quote');
    const result = await processOutbox(db, transport, silentLogger);

    expect(result).toEqual({ claimed: 1, sent: 1, failed: 0 });
    expect(transport.calls).toBe(2);
    const item = db.outbox.get(outboxId);
    expect(item?.status).toBe('sent');
    const event = db.events.find((entry) => entry.type === 'send_result');
    expect(event?.payload).toMatchObject({ success: true, quoted: false });
  });

  it('monta a citação com participant, chat de origem e mensagem reconstruída', async () => {
    const db = seedDb();
    const messageKey = stableMessageKey({
      senderName: 'yas',
      senderId: '5547999999999@s.whatsapp.net',
      ts: new Date('2026-10-17T08:29:00-03:00'),
      body: 'Entrega 16 00',
      mediaName: 'media.jpg',
    });
    await db.insertMessage({
      messageKey,
      messageId: 'WA_IMG_1',
      chatJid: '120363411545082328@g.us',
      senderId: '5547999999999@s.whatsapp.net',
      senderName: 'yas',
      messageTs: new Date('2026-10-17T08:29:00-03:00'),
      kind: 'image',
      body: 'Entrega 16 00',
      mediaPath: 'wa:IMG1.jpg',
      quotedMessageKey: null,
      extractedDeliveryTime: null,
    });
    db.addOutboxItem({
      idempotencyKey: 'ready_reply:quote-shape',
      vehicleId: await seedVehicle(db),
      quotedMessageKey: messageKey,
    });

    const transport = countingTransport('ok');
    await processOutbox(db, transport, silentLogger);

    expect(transport.lastQuote).not.toBeNull();
    expect(transport.lastQuote).toMatchObject({
      remoteJid: '120363411545082328@g.us',
      messageId: 'WA_IMG_1',
      participant: '5547999999999@s.whatsapp.net',
      message: { imageMessage: { caption: 'Entrega 16 00' } },
    });
  });

  it('reenvia sem citação quando o servidor responde not-acceptable', async () => {
    const db = seedDb();
    const messageKey = stableMessageKey({
      senderName: 'yas',
      senderId: '5547999999999@s.whatsapp.net',
      ts: new Date('2026-10-17T08:29:00-03:00'),
      body: 'Entrega 16 00',
      mediaName: 'media.jpg',
    });
    await db.insertMessage({
      messageKey,
      messageId: 'WA_IMG_2',
      chatJid: '120363411545082328@g.us',
      senderId: '5547999999999@s.whatsapp.net',
      senderName: 'yas',
      messageTs: new Date('2026-10-17T08:29:00-03:00'),
      kind: 'image',
      body: 'Entrega 16 00',
      mediaPath: 'wa:IMG2.jpg',
      quotedMessageKey: null,
      extractedDeliveryTime: null,
    });
    const outboxId = db.addOutboxItem({
      idempotencyKey: 'ready_reply:not-acceptable',
      vehicleId: await seedVehicle(db),
      quotedMessageKey: messageKey,
    });

    const transport = countingTransport('fail_not_acceptable_with_quote');
    const result = await processOutbox(db, transport, silentLogger);

    expect(result).toEqual({ claimed: 1, sent: 1, failed: 0 });
    expect(transport.calls).toBe(2);
    const item = db.outbox.get(outboxId);
    expect(item?.status).toBe('sent');
    const event = db.events.find((entry) => entry.type === 'send_result');
    expect(event?.payload).toMatchObject({ success: true, quoted: false });
  });

  it('registra quoted:true no evento quando a falha é com a citação ativa', async () => {
    const db = seedDb();
    const messageKey = stableMessageKey({
      senderName: 'yas',
      senderId: null,
      ts: new Date('2026-10-17T08:29:00-03:00'),
      body: 'Entrega 16 00',
      mediaName: 'media.jpg',
    });
    await db.insertMessage({
      messageKey,
      messageId: 'WA_IMG_3',
      chatJid: 'group@g.us',
      senderId: null,
      senderName: 'yas',
      messageTs: new Date('2026-10-17T08:29:00-03:00'),
      kind: 'image',
      body: 'Entrega 16 00',
      mediaPath: 'wa:IMG3.jpg',
      quotedMessageKey: null,
      extractedDeliveryTime: null,
    });
    db.addOutboxItem({
      idempotencyKey: 'ready_reply:fail-with-quote',
      vehicleId: await seedVehicle(db),
      quotedMessageKey: messageKey,
    });

    const calls: Array<OutboxQuote | null> = [];
    const failing: OutboxTransport = {
      simulated: false,
      send: (_t, _b, quote) => {
        calls.push(quote);
        return Promise.reject(new Error('send_failed'));
      },
    };
    const result = await processOutbox(db, failing, silentLogger);

    expect(result.failed).toBe(1);
    expect(calls).toHaveLength(1);
    expect(calls[0]).not.toBeNull();
    const event = db.events.find((entry) => entry.type === 'send_result');
    expect(event?.payload).toMatchObject({ success: false, quoted: true, error: 'send_failed' });
  });

  it('isQuoteRelatedError reconhece not-acceptable e 406', () => {
    expect(isQuoteRelatedError(new Error('not-acceptable'))).toBe(true);
    expect(isQuoteRelatedError(new Error('XMPP error 406'))).toBe(true);
    expect(isQuoteRelatedError(new Error('send_failed'))).toBe(false);
    expect(isQuoteRelatedError(new Error('socket_not_ready'))).toBe(false);
  });

  it('buildQuotedMessage reconstrói imagem com caption e texto com conversation', () => {
    expect(buildQuotedMessage('image', 'Entrega 16 00')).toEqual({
      imageMessage: { caption: 'Entrega 16 00' },
    });
    expect(buildQuotedMessage('image', null)).toEqual({ imageMessage: { caption: '' } });
    expect(buildQuotedMessage('text', 'Entrega 16 00')).toEqual({ conversation: 'Entrega 16 00' });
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

describe('destino do grupo de origem', () => {
  it.each(['image', 'text'] as const)('responde no grupo de origem para mensagem %s', async (kind) => {
    const db = seedDb();
    const message = await db.insertMessage({ messageKey: 'wa:test-original', messageId: 'msg', chatJid: 'test@g.us', senderId: null, senderName: null, messageTs: new Date(), kind, body: null, mediaPath: null, quotedMessageKey: null, extractedDeliveryTime: null });
    const vehicleId = await seedVehicle(db);
    await db.updateVehicle(vehicleId, { originalMessageKey: 'wa:test-original' });
    db.addOutboxItem({ idempotencyKey: 'outbox-group-test', vehicleId, quotedMessageKey: kind === 'image' ? 'wa:test-original' : null });
    let target = '';
    const transport: OutboxTransport = { simulated: true, async send(jid) { target = jid; } };
    await processOutbox(db, transport, silentLogger, { groupJidFallback: 'main@g.us', allowedGroupJids: ['main@g.us', 'test@g.us'] });
    expect(message.inserted).toBe(true);
    expect(target).toBe('test@g.us');
  });
});

it('não envia quando a origem do veículo é um grupo não autorizado', async () => {
  const db = seedDb();
  await db.insertMessage({ messageKey: 'wa:other', messageId: 'msg-other', chatJid: 'other@g.us', senderId: null, senderName: null, messageTs: new Date(), kind: 'text', body: null, mediaPath: null, quotedMessageKey: null, extractedDeliveryTime: null });
  const vehicleId = await seedVehicle(db);
  await db.updateVehicle(vehicleId, { originalMessageKey: 'wa:other' });
  const outboxId = db.addOutboxItem({ idempotencyKey: 'bad-origin', vehicleId, quotedMessageKey: null });
  let sent = false;
  await processOutbox(db, { simulated: true, async send() { sent = true; } }, silentLogger, { allowedGroupJids: ['main@g.us', 'test@g.us'] });
  expect(sent).toBe(false);
  expect(db.outbox.get(outboxId)?.status).toBe('failed');
});

it('usa a mensagem vinculada quando o veículo não tem mensagem original', async () => {
  const db = seedDb();
  const message = await db.insertMessage({ messageKey: 'wa:list', messageId: 'msg-list', chatJid: 'test@g.us', senderId: null, senderName: null, messageTs: new Date(), kind: 'text', body: null, mediaPath: null, quotedMessageKey: null, extractedDeliveryTime: null });
  const vehicleId = await seedVehicle(db);
  await db.insertVehicleMessage(vehicleId, message.id, 'delivery_time');
  db.addOutboxItem({ idempotencyKey: 'list-origin', vehicleId, quotedMessageKey: null });
  let target = '';
  await processOutbox(db, { simulated: true, async send(jid) { target = jid; } }, silentLogger, { allowedGroupJids: ['main@g.us', 'test@g.us'] });
  expect(target).toBe('test@g.us');
});

it('não envia quando o veículo tem vínculos com os dois grupos', async () => {
  const db = seedDb();
  const main = await db.insertMessage({ messageKey: 'main-link', messageId: 'm1', chatJid: 'main@g.us', senderId: null, senderName: null, messageTs: new Date(), kind: 'text', body: null, mediaPath: null, quotedMessageKey: null, extractedDeliveryTime: null });
  const test = await db.insertMessage({ messageKey: 'test-link', messageId: 'm2', chatJid: 'test@g.us', senderId: null, senderName: null, messageTs: new Date(), kind: 'text', body: null, mediaPath: null, quotedMessageKey: null, extractedDeliveryTime: null });
  const vehicleId = await seedVehicle(db);
  await db.updateVehicle(vehicleId, { originalMessageKey: 'main-link' });
  await db.insertVehicleMessage(vehicleId, main.id, 'related');
  await db.insertVehicleMessage(vehicleId, test.id, 'related');
  const outboxId = db.addOutboxItem({ idempotencyKey: 'ambiguous-origin', vehicleId, quotedMessageKey: null });
  let sent = false;
  await processOutbox(db, { simulated: true, async send() { sent = true; } }, silentLogger, { allowedGroupJids: ['main@g.us', 'test@g.us'] });
  expect(sent).toBe(false);
  expect(db.outbox.get(outboxId)?.status).toBe('failed');
});

it('recusa citação de grupo diferente do destino do veículo', async () => {
  const db = seedDb();
  await db.insertMessage({ messageKey: 'source-test', messageId: 'm1', chatJid: 'test@g.us', senderId: null, senderName: null, messageTs: new Date(), kind: 'text', body: null, mediaPath: null, quotedMessageKey: null, extractedDeliveryTime: null });
  await db.insertMessage({ messageKey: 'source-main', messageId: 'm2', chatJid: 'main@g.us', senderId: null, senderName: null, messageTs: new Date(), kind: 'text', body: null, mediaPath: null, quotedMessageKey: null, extractedDeliveryTime: null });
  const vehicleId = await seedVehicle(db);
  await db.updateVehicle(vehicleId, { originalMessageKey: 'source-test' });
  const id = db.addOutboxItem({ idempotencyKey: 'cross-quote', vehicleId, quotedMessageKey: 'source-main' });
  let sent = false;
  await processOutbox(db, { simulated: true, async send() { sent = true; } }, silentLogger, { allowedGroupJids: ['main@g.us', 'test@g.us'] });
  expect(sent).toBe(false);
  expect(db.outbox.get(id)?.status).toBe('failed');
});

it('usa o grupo da citação quando não há outra origem vinculada', async () => {
  const db = seedDb();
  await db.insertMessage({ messageKey: 'quote-only', messageId: 'msg', chatJid: 'test@g.us', senderId: null, senderName: null, messageTs: new Date(), kind: 'image', body: null, mediaPath: null, quotedMessageKey: null, extractedDeliveryTime: null });
  const vehicleId = await seedVehicle(db);
  db.addOutboxItem({ idempotencyKey: 'quote-only-outbox', vehicleId, quotedMessageKey: 'quote-only' });
  let target = '';
  await processOutbox(db, { simulated: true, async send(jid) { target = jid; } }, silentLogger, { allowedGroupJids: ['main@g.us', 'test@g.us'] });
  expect(target).toBe('test@g.us');
});
