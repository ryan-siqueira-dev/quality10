import { describe, expect, it, vi } from 'vitest';
import { createBaileysLogger, createReceiveDiagnostics } from '../src/receive-diagnostics.js';
import type { Logger } from '../src/logger.js';

function fixture() {
  const entries: unknown[] = [];
  const write = (event: string, fields?: Record<string, unknown>) => entries.push({ event, ...fields });
  const logger: Logger = { debug: write, info: write, warn: write, error: write };
  const groups = ['test@g.us'];
  return { entries, logger, groups, diagnostics: createReceiveDiagnostics(logger, () => groups) };
}

describe('receive diagnostics', () => {
  it('extracts only numeric pending counts from the offline handshake', () => {
    const { entries, diagnostics } = fixture();
    diagnostics.offline('preview', { content: [{ tag: 'offline_preview', attrs: { count: '494', message: '300', receipt: '194', token: 'SECRET' } }] });
    diagnostics.offline('complete', { content: [{ tag: 'offline', attrs: { count: '494', private: 'SECRET' } }] });
    expect(entries).toEqual([
      { event: 'wa_offline_preview', count: 494, message: 300, receipt: 194 },
      { event: 'wa_offline_complete', count: 494 },
    ]);
  });
  it('observes only configured group envelopes without payload or sender data', () => {
    const { entries, diagnostics } = fixture();
    diagnostics.raw({ attrs: { from: 'test@g.us', id: 'photo1', participant: 'PRIVATE' }, content: 'SECRET' });
    diagnostics.raw({ attrs: { from: 'other@g.us', id: 'PRIVATE' } });
    diagnostics.raw({ attrs: { from: 'private@s.whatsapp.net', recipient: 'test@g.us', id: 'photo2' } });
    diagnostics.raw(null);
    expect(entries).toEqual([
      { event: 'wa_socket_message', chatJid: 'test@g.us', messageId: 'photo1', offline: false },
      { event: 'wa_socket_message', chatJid: 'test@g.us', messageId: 'photo2', offline: false },
    ]);
  });

  it('records own images at upsert, rejection and successful ingestion', () => {
    const { entries, diagnostics } = fixture();
    const message = { key: { remoteJid: 'test@g.us', id: 'photo', fromMe: true }, message: { imageMessage: { caption: 'SECRET' } } };
    diagnostics.message('upsert', message, { upsertType: 'notify' });
    diagnostics.message('skipped', message, { reason: 'from_me_text' });
    diagnostics.message('ingested', message, { inserted: true });
    diagnostics.message('failed', message, { reason: 'ingest' });
    expect(entries).toEqual([
      { event: 'wa_message_upsert', chatJid: 'test@g.us', messageId: 'photo', fromMe: true, kind: 'image', upsertType: 'notify' },
      { event: 'wa_message_skipped', chatJid: 'test@g.us', messageId: 'photo', fromMe: true, kind: 'image', reason: 'from_me_text' },
      { event: 'wa_message_ingested', chatJid: 'test@g.us', messageId: 'photo', fromMe: true, kind: 'image', inserted: true },
      { event: 'wa_message_failed', chatJid: 'test@g.us', messageId: 'photo', fromMe: true, kind: 'image', reason: 'ingest' },
    ]);
    expect(JSON.stringify(entries)).not.toContain('SECRET');
  });

  it('does not expose unrelated messages or unresolved group metadata', () => {
    const { entries, groups, diagnostics } = fixture();
    diagnostics.message('upsert', { key: { remoteJid: 'PRIVATE', id: 'SECRET' } });
    groups.length = 0;
    diagnostics.message('upsert', { key: { remoteJid: 'test@g.us', id: 'SECRET' } });
    expect(entries).toEqual([{ event: 'wa_receive_groups_unresolved' }]);
  });
});

describe('Baileys diagnostics logger', () => {
  it('retains error category from the second argument without serializing secrets', () => {
    const { logger, entries } = fixture();
    const log = createBaileysLogger(logger);
    log.error({ err: new Error('SECRET'), node: 'PRIVATE', token: 'SECRET' }, 'failed to decrypt message');
    log.warn({ err: new Error('SECRET') }, 'error in handling message');
    expect(entries).toEqual([
      { event: 'baileys_receive', category: 'decrypt_failed', level: 'error' },
      { event: 'baileys_receive', category: 'message_handling_failed', level: 'warn' },
    ]);
  });

  it('logs synchronization and limits every noisy category until the next minute', () => {
    const { logger, entries } = fixture();
    const now = vi.spyOn(Date, 'now').mockReturnValue(0);
    try {
      const log = createBaileysLogger(logger);
      for (let i = 0; i < 10; i++) log.warn('Buffer timeout reached, auto-flushing');
      expect(entries).toHaveLength(6);
      expect(entries[5]).toEqual({ event: 'baileys_receive_suppressed', category: 'buffer_timeout' });
      now.mockReturnValue(60_000);
      log.warn('Buffer timeout reached, auto-flushing');
      log.info('App state sync complete, transitioning to Online state and flushing buffer');
      expect(entries).toHaveLength(8);
      expect(entries[7]).toEqual({ event: 'baileys_receive', category: 'sync_online', level: 'info' });
    } finally { now.mockRestore(); }
  });
});
