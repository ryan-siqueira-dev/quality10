import type { Logger } from './logger.js';
import { extractWaKind, type WaMessageLike } from './wa-message.js';

interface DiagnosticMessage extends WaMessageLike {
  key: { remoteJid?: string | null; id?: string | null; fromMe?: boolean | null };
}

type Stage = 'upsert' | 'skipped' | 'ingested' | 'failed';
interface Details {
  upsertType?: string;
  reason?: string;
  inserted?: boolean;
}

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' ? value as Record<string, unknown> : {};
}

/** Observe metadata only. Raw stanzas and message content must never reach logs. */
export function createReceiveDiagnostics(logger: Logger, allowedGroups: () => readonly string[]) {
  let lastUnresolved: number | undefined;
  return {
    offline(stage: 'preview' | 'complete', node: unknown): void {
      const content = record(node).content;
      const tag = stage === 'preview' ? 'offline_preview' : 'offline';
      const child = Array.isArray(content) ? content.find((item: unknown) => record(item).tag === tag) : null;
      const attrs = record(record(child).attrs);
      const counts: Record<string, number> = {};
      for (const key of ['count', 'message', 'receipt', 'notification']) {
        if (typeof attrs[key] === 'string' && /^\d+$/.test(attrs[key])) {
          const value = Number(attrs[key]);
          if (Number.isSafeInteger(value)) counts[key] = value;
        }
      }
      logger.info(`wa_offline_${stage}`, counts);
    },
    raw(node: unknown): void {
      const attrs = record(record(node).attrs);
      const groups = allowedGroups();
      const chatJid = [attrs.from, attrs.recipient].find((jid): jid is string =>
        typeof jid === 'string' && groups.includes(jid));
      if (!chatJid) return;
      logger.info('wa_socket_message', {
        chatJid,
        messageId: typeof attrs.id === 'string' ? attrs.id : null,
        offline: Boolean(attrs.offline),
      });
    },
    message(stage: Stage, message: DiagnosticMessage, details: Details = {}): void {
      const groups = allowedGroups();
      if (groups.length === 0) {
        if (lastUnresolved === undefined || Date.now() - lastUnresolved >= 60_000) {
          logger.warn('wa_receive_groups_unresolved');
          lastUnresolved = Date.now();
        }
        return;
      }
      const chatJid = message.key.remoteJid;
      if (!chatJid || !groups.includes(chatJid)) return;
      const fields = {
        chatJid,
        messageId: message.key.id ?? null,
        fromMe: message.key.fromMe === true,
        kind: extractWaKind(message),
        ...details,
      };
      if (stage === 'failed') logger.error('wa_message_failed', fields);
      else logger.info(`wa_message_${stage}`, fields);
    },
  };
}

// Only known categories are emitted: library arguments can contain encrypted
// payloads, auth keys and unrelated chat identities. Never serialize them.
function category(args: unknown[]): string {
  const description = args.filter((arg): arg is string => typeof arg === 'string').join(' ');
  if (/decrypt|bad mac|invalid prekey/i.test(description)) return 'decrypt_failed';
  if (/error in handling message/i.test(description)) return 'message_handling_failed';
  if (/buffer timeout/i.test(description)) return 'buffer_timeout';
  if (/blocked on missing key/i.test(description)) return 'sync_key_missing';
  if (/failed to sync/i.test(description)) return 'sync_failed';
  if (/awaitinginitialsync|awaiting history sync|buffering events/i.test(description)) return 'sync_waiting';
  if (/transition.*online|sync complete/i.test(description)) return 'sync_online';
  if (/app state sync|resyncing|syncing state/i.test(description)) return 'sync_running';
  if (/opened connection|offline preview|prekey validation/i.test(description)) return 'connection_progress';
  return 'other';
}

export function createBaileysLogger(logger: Logger) {
  const windows = new Map<string, { start: number; count: number }>();
  function write(level: 'debug' | 'info' | 'warn' | 'error', args: unknown[]): void {
    const name = category(args);
    if (name === 'other' && (level === 'debug' || level === 'info')) return;
    const now = Date.now();
    let window = windows.get(name);
    if (!window || now - window.start >= 60_000) {
      window = { start: now, count: 0 };
      windows.set(name, window);
    }
    window.count += 1;
    if (window.count === 6) logger.warn('baileys_receive_suppressed', { category: name });
    if (window.count > 5) return;
    logger[level]('baileys_receive', { category: name, level });
  }
  return {
    level: 'info',
    child() { return this; },
    trace() {},
    debug(...args: unknown[]) { write('debug', args); },
    info(...args: unknown[]) { write('info', args); },
    warn(...args: unknown[]) { write('warn', args); },
    error(...args: unknown[]) { write('error', args); },
  };
}
