import { EventEmitter } from 'node:events';
import { setImmediate } from 'node:timers/promises';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { loadConfig } from '../src/config.js';
import { MemoryDb } from './helpers/memory-db.js';

const db = new MemoryDb();
const ev = new EventEmitter();
const ws = Object.assign(new EventEmitter(), { isOpen: true });
const sendNode = vi.fn(async () => {});
const output: Array<Record<string, unknown>> = [];
const groupJid = 'test@g.us';
const signals = ['SIGINT', 'SIGTERM'] as const;
const handlers = new Set(signals.flatMap((signal) => process.listeners(signal)));
const media = vi.fn(async () => Buffer.from('photo'));

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const capture = (line: string) => output.push(JSON.parse(line));
  vi.spyOn(console, 'log').mockImplementation(capture);
  vi.spyOn(console, 'warn').mockImplementation(capture);
  vi.spyOn(console, 'error').mockImplementation(capture);
  vi.doMock('../src/load-env.js', () => ({}));
  vi.doMock('../src/config.js', () => ({ loadConfig: () => loadConfig({
    SUPABASE_URL: 'http://localhost', SUPABASE_SECRET_KEY: 'fixture', GEMINI_API_KEY: 'fixture',
    WHATSAPP_MODE: 'real', WHATSAPP_GROUP_JID: groupJid,
    MESSAGE_INTERPRETATION_ENABLED: 'true', POLL_INTERVAL_MS: '600000',
  }) }));
  vi.doMock('../src/db.js', async (original) => ({ ...await original<object>(), createSupabaseDb: () => db }));
  vi.doMock('../src/health.js', () => ({ startHealthServer: async () => ({ port: 0 }) }));
  vi.doMock('../src/ocr.js', () => ({ createOcrEngine: () => ({}) }));
  vi.doMock('../src/interpretation-repository.js', () => ({ createInterpretationRepository: () => ({ verifyReady: async () => {} }) }));
  vi.doMock('@whiskeysockets/baileys', () => ({
    useMultiFileAuthState: async () => ({ state: {}, saveCreds: async () => {} }),
    fetchLatestBaileysVersion: async () => ({ version: [2, 0, 0] }),
    makeWASocket: () => ({ ev, ws, sendNode }), downloadMediaMessage: media,
  }));
  await import('../src/index.js');
  await vi.dynamicImportSettled();
});

afterAll(() => {
  for (const signal of signals) {
    for (const handler of process.listeners(signal)) {
      if (!handlers.has(handler)) process.off(signal, handler);
    }
  }
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it('traces an own-account photo from raw socket to insert and duplicate result', async () => {
  const message = { key: { remoteJid: groupJid, id: 'own-photo', fromMe: true }, message: { imageMessage: { caption: 'PRIVATE' } } };
  ws.emit('CB:message', { attrs: { from: groupJid, id: 'own-photo' }, content: 'SECRET' });
  ev.emit('messages.upsert', { type: 'notify', messages: [message] });
  await setImmediate();
  expect([...db.messages.values()].map((row) => row.messageId)).toEqual(['own-photo']);
  expect(output).toEqual(expect.arrayContaining([
    expect.objectContaining({ msg: 'wa_socket_message', messageId: 'own-photo' }),
    expect.objectContaining({ msg: 'wa_message_upsert', messageId: 'own-photo', fromMe: true }),
    expect.objectContaining({ msg: 'wa_message_ingested', messageId: 'own-photo', inserted: true }),
  ]));
  ev.emit('messages.upsert', { type: 'append', messages: [message] });
  await setImmediate();
  expect(db.messages.size).toBe(1);
  expect(output).toContainEqual(expect.objectContaining({ msg: 'wa_message_ingested', inserted: false }));
  expect(JSON.stringify(output)).not.toMatch(/PRIVATE|SECRET/);
});

it('reports media failure with message identity and no private error text', async () => {
  media.mockRejectedValueOnce(new Error('SECRET'));
  ev.emit('messages.upsert', { type: 'notify', messages: [{
    key: { remoteJid: groupJid, id: 'bad-media', fromMe: true }, message: { imageMessage: {} },
  }] });
  await setImmediate();
  expect(output).toContainEqual(expect.objectContaining({ msg: 'wa_message_failed', messageId: 'bad-media', reason: 'media_download' }));
  expect(JSON.stringify(output)).not.toContain('SECRET');
});

it('continues the offline batch handshake through the socket and stops on completion', async () => {
  ws.emit('CB:ib,,offline_preview', { content: [{ tag: 'offline_preview', attrs: { count: '2263' } }] });
  for (let i = 0; i < 100; i++) ws.emit('CB:receipt', { attrs: { from: 'PRIVATE' } });
  await vi.advanceTimersByTimeAsync(5000);
  expect(sendNode).toHaveBeenCalledWith({ tag: 'ib', attrs: {}, content: [{ tag: 'offline_batch', attrs: { count: '100' } }] });
  ws.emit('CB:ib,,offline', { content: [{ tag: 'offline', attrs: { count: '2263' } }] });
  await vi.advanceTimersByTimeAsync(60_000);
  expect(sendNode).toHaveBeenCalledTimes(1);
  expect(output).toContainEqual(expect.objectContaining({ msg: 'wa_offline_drain_complete', received: 100 }));
});
