import { truncate, type WhatsAppMode } from '@quality10/shared';
import type { WorkerDb } from './db.js';
import { errorMessage, type Logger } from './logger.js';

const DEFAULT_STALE_SENDING_MS = 120_000;
const DEFAULT_LIMIT = 10;
const MAX_ERROR_LENGTH = 500;
const SIMULATION_TARGET = 'simulation@g.us';

export interface OutboxQuote {
  remoteJid: string;
  messageId: string;
}

export interface OutboxTransport {
  readonly simulated: boolean;
  send(target: string, body: string, quote: OutboxQuote | null): Promise<void>;
}

export interface RealSendSocket {
  sendMessage(
    jid: string,
    content: { text: string },
    options?: {
      quoted?: {
        key: { remoteJid: string; id: string; fromMe: boolean };
        message: Record<string, never>;
      };
    },
  ): Promise<unknown>;
}

export function createSimulationTransport(logger: Logger): OutboxTransport {
  return {
    simulated: true,
    send(target, body, quote): Promise<void> {
      logger.info('outbox_simulated_send', {
        target,
        body,
        quoted: quote !== null,
      });
      return Promise.resolve();
    },
  };
}

export function createDisabledTransport(logger: Logger): OutboxTransport {
  return {
    simulated: false,
    send(target): Promise<void> {
      logger.warn('outbox_send_disabled', { target });
      return Promise.reject(new Error('send_disabled'));
    },
  };
}

export function createRealTransport(
  resolveSocket: () => RealSendSocket | null,
  config: { mode: WhatsAppMode; allowRealSend: boolean },
): OutboxTransport {
  if (config.mode !== 'real' || !config.allowRealSend) {
    throw new Error('real_send_not_permitted');
  }
  return {
    simulated: false,
    send(target, body, quote): Promise<void> {
      const socket = resolveSocket();
      if (!socket) {
        return Promise.reject(new Error('socket_not_ready'));
      }
      const options = quote
        ? {
            quoted: {
              key: { remoteJid: quote.remoteJid, id: quote.messageId, fromMe: false },
              message: {} as Record<string, never>,
            },
          }
        : undefined;
      return socket.sendMessage(target, { text: body }, options).then(() => undefined);
    },
  };
}

export function isQuoteRelatedError(error: unknown): boolean {
  return /quote|quoted|context|stanza|not.?found|deleted|protocol|key/i.test(errorMessage(error));
}

export function isTransientError(error: unknown): boolean {
  const message = errorMessage(error);
  return /socket_not_ready|connection|network|timeout|timed.?out|econn|eai_again|temporar|reset/i.test(
    message,
  );
}

export interface ProcessOutboxOptions {
  limit?: number;
  staleSendingMs?: number;
  now?: Date;
  groupJidFallback?: string | null;
}

export interface OutboxRunResult {
  claimed: number;
  sent: number;
  failed: number;
}

export async function processOutbox(
  db: WorkerDb,
  transport: OutboxTransport,
  logger: Logger,
  options: ProcessOutboxOptions = {},
): Promise<OutboxRunResult> {
  const now = options.now ?? new Date();
  const staleSendingMs = options.staleSendingMs ?? DEFAULT_STALE_SENDING_MS;
  const staleBefore = new Date(now.getTime() - staleSendingMs);
  const items = await db.claimNextOutbox(staleBefore, options.limit ?? DEFAULT_LIMIT);
  let sent = 0;
  let failed = 0;

  for (const item of items) {
    try {
      const settings = await db.getBusinessSettings();
      let target = settings.whatsappGroupJid ?? options.groupJidFallback ?? null;
      if (!target && transport.simulated) {
        target = SIMULATION_TARGET;
      }
      if (!target) {
        throw new Error('missing_whatsapp_group_jid');
      }
      let quote: OutboxQuote | null = null;
      if (item.quotedMessageKey) {
        const quoted = await db.getMessageByKey(item.quotedMessageKey);
        if (quoted && quoted.messageId) {
          quote = { remoteJid: target, messageId: quoted.messageId };
        }
      }
      let usedQuote = quote !== null;
      try {
        await transport.send(target, item.body, quote);
      } catch (sendError) {
        if (!quote || !isQuoteRelatedError(sendError)) throw sendError;
        usedQuote = false;
        await transport.send(target, item.body, null);
      }
      await db.markOutboxSent(item.id, new Date());
      if (item.vehicleId) {
        await db.updateVehicle(item.vehicleId, { whatsappSendStatus: 'sent' });
        await db.insertVehicleEvent(item.vehicleId, 'send_result', {
          simulated: transport.simulated,
          success: true,
          quoted: usedQuote,
        });
      }
      sent += 1;
      logger.info('outbox_sent', {
        outboxId: item.id,
        simulated: transport.simulated,
        quoted: usedQuote,
      });
    } catch (error) {
      const message = truncate(errorMessage(error), MAX_ERROR_LENGTH);
      const retryable = isTransientError(error) && item.attempts < item.maxAttempts;
      await db.markOutboxFailed(item.id, message, { retryable });
      if (item.vehicleId) {
        await db.updateVehicle(item.vehicleId, { whatsappSendStatus: 'failed' });
        await db.insertVehicleEvent(item.vehicleId, 'send_result', {
          simulated: transport.simulated,
          success: false,
          quoted: false,
          error: message,
          retryable,
        });
      }
      failed += 1;
      logger.error('outbox_failed', { outboxId: item.id, error: message, retryable });
    }
  }

  return { claimed: items.length, sent, failed };
}
