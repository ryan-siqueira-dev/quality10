import { EventEmitter } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setImmediate } from 'node:timers/promises';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { loadConfig } from '../src/config.js';
import { MemoryDb } from './helpers/memory-db.js';

const db = new MemoryDb();
const ev = new EventEmitter();
const authDir = mkdtempSync(join(tmpdir(), 'quality10-connection-'));
const groupJid = 'group@g.us';
const unrelated = { id: 'unrelated@g.us', subject: 'Grupo privado', desc: 'Descrição privada' };
const output: string[] = [];
const signals = ['SIGINT', 'SIGTERM'] as const;
const existingHandlers = new Set(signals.flatMap((signal) => process.listeners(signal)));

function ownText(id: string) {
  return { key: { id, fromMe: true, remoteJid: groupJid }, message: { conversation: 'Pronto' } };
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  vi.spyOn(process.stdout, 'write').mockImplementation((data) => { output.push(String(data)); return true; });
  vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => { output.push(args.join(' ')); });
  vi.doMock('../src/load-env.js', () => ({}));
  vi.doMock('../src/config.js', () => ({ loadConfig: () => loadConfig({
    SUPABASE_URL: 'http://localhost', SUPABASE_SECRET_KEY: 'fixture', GEMINI_API_KEY: 'fixture',
    WHATSAPP_MODE: 'real', WHATSAPP_ALLOW_REAL_SEND: 'true', WHATSAPP_GROUP_JID: groupJid,
    WHATSAPP_AUTH_DIR: authDir, MESSAGE_INTERPRETATION_ENABLED: 'true', POLL_INTERVAL_MS: '100',
  }) }));
  vi.doMock('../src/db.js', async (original) => ({ ...await original<object>(), createSupabaseDb: () => db }));
  vi.doMock('../src/health.js', () => ({ startHealthServer: async () => ({ port: 0 }) }));
  vi.doMock('../src/ocr.js', () => ({ createOcrEngine: () => ({}) }));
  vi.doMock('../src/interpretation-repository.js', () => ({ createInterpretationRepository: () => ({
    verifyReady: async () => {}, claim: async () => null,
  }) }));
  vi.doMock('@whiskeysockets/baileys', () => ({
    useMultiFileAuthState: async () => ({ state: {}, saveCreds: async () => {} }),
    fetchLatestBaileysVersion: async () => ({ version: [2, 0, 0] }),
    makeWASocket: ({ emitOwnEvents = true }) => ({
      ev, ws: new EventEmitter(), groupFetchAllParticipating: async () => ({ [unrelated.id]: unrelated }),
      async sendMessage() {
        // Baileys emits the local send as an append before it confirms the outbox item.
        if (emitOwnEvents) ev.emit('messages.upsert', { type: 'append', messages: [ownText('outbox')] });
      },
    }),
  }));
  await import('../src/index.js');
  await vi.dynamicImportSettled();
  ev.emit('connection.update', { connection: 'open' });
  await setImmediate();
});

afterAll(() => {
  for (const signal of signals) {
    for (const handler of process.listeners(signal)) {
      if (!existingHandlers.has(handler)) process.off(signal, handler);
    }
  }
  vi.useRealTimers();
  vi.restoreAllMocks();
  rmSync(authDir, { recursive: true });
});

it('ingere o Pronto do celular e exclui a confirmação enviada pelo worker', async () => {
  const outboxId = db.addOutboxItem({ idempotencyKey: 'ready:fixture' });
  ev.emit('messages.upsert', { type: 'notify', messages: [ownText('phone')] });
  await vi.advanceTimersByTimeAsync(100);
  expect(db.outbox.get(outboxId)?.status).toBe('sent');
  expect([...db.messages.values()].map((message) => message.messageId)).toEqual(['phone']);
});

it('deixa os dados dos outros grupos apenas no arquivo de descoberta', () => {
  const groups = JSON.parse(readFileSync(join(authDir, 'groups.json'), 'utf8'));
  expect(groups).toContainEqual(expect.objectContaining({ jid: unrelated.id, subject: unrelated.subject }));
  for (const value of Object.values(unrelated)) expect(output.join('')).not.toContain(value);
});
