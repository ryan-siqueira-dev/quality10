import './load-env.js';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { type IncomingMessage, type MessageKind } from '@quality10/shared';
import { importMessageKey } from '@quality10/shared/node';
import type { WorkerConfig } from './config.js';
import { loadConfig } from './config.js';
import type { WorkerDb } from './db.js';
import { createSupabaseDb } from './db.js';
import { ingestMessage } from './ingest.js';
import { createLogger, errorMessage, type Logger } from './logger.js';
import { createOcrEngine } from './ocr.js';
import { processOcrJob } from './ocr-jobs.js';
import {
  createDisabledTransport,
  createRealTransport,
  createSimulationTransport,
  processOutbox,
  type OutboxTransport,
} from './outbox.js';
import { startSimulator, type SimulatorHandle } from './simulator.js';

type Socket = import('@whiskeysockets/baileys').WASocket;
type WaMessage = import('@whiskeysockets/baileys').WAMessage;

type BaileysApi = Awaited<ReturnType<typeof importBaileys>>;

function importBaileys() {
  return import('@whiskeysockets/baileys');
}

const MAX_BACKOFF_MS = 60_000;
const BASE_BACKOFF_MS = 1_000;

class SilentMediaLogger {
  readonly level = 'silent';
  child(): SilentMediaLogger {
    return this;
  }
  trace(): void {}
  debug(): void {}
  info(): void {}
  warn(): void {}
  error(): void {}
}

function disconnectStatusCode(error: unknown): number | null {
  if (error && typeof error === 'object' && 'output' in error) {
    const output = (error as { output?: { statusCode?: unknown } }).output;
    if (output && typeof output.statusCode === 'number') return output.statusCode;
  }
  return null;
}

function startLoop(
  name: string,
  intervalMs: number,
  fn: () => Promise<void>,
  logger: Logger,
): () => void {
  let stopped = false;
  let timer: NodeJS.Timeout | null = null;
  const tick = (): void => {
    if (stopped) return;
    void fn()
      .catch((error: unknown) => {
        logger.error('loop_error', { loop: name, error: errorMessage(error) });
      })
      .then(() => {
        if (stopped) return;
        timer = setTimeout(tick, intervalMs);
      });
  };
  timer = setTimeout(tick, intervalMs);
  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
  };
}

async function runClaimedJob(db: WorkerDb, logger: Logger, engine: ReturnType<typeof createOcrEngine>): Promise<boolean> {
  const job = await db.claimNextJob();
  if (!job) return false;
  logger.info('job_claimed', { jobId: job.id, type: job.type });
  if (job.type === 'ocr') {
    await processOcrJob(db, job, engine, logger);
  } else {
    await db.failJob(job.id, 'unsupported_job_type');
    logger.warn('job_unsupported', { jobId: job.id, type: job.type });
  }
  return true;
}

function extractWaBody(message: WaMessage): string | null {
  const content = message.message;
  if (!content) return null;
  return (
    content.conversation ??
    content.extendedTextMessage?.text ??
    content.imageMessage?.caption ??
    content.videoMessage?.caption ??
    null
  );
}

function extractWaKind(message: WaMessage): MessageKind {
  const content = message.message;
  if (!content) return 'other';
  if (content.imageMessage) return 'image';
  if (content.conversation || content.extendedTextMessage) return 'text';
  return 'other';
}

function startRealConnection(
  config: WorkerConfig,
  db: WorkerDb,
  logger: Logger,
): Promise<{ close: () => Promise<void>; socketForTransport: () => Socket | null }> {
  let socket: Socket | null = null;
  let stopped = false;
  let attempt = 0;
  let reconnectTimer: NodeJS.Timeout | null = null;
  let saveCreds: (() => Promise<void>) | null = null;

  async function handleUpsert(messages: WaMessage[]): Promise<void> {
    for (const message of messages) {
      try {
        if (message.key.fromMe) continue;
        const chatJid = message.key.remoteJid;
        if (!chatJid) continue;
        if (config.whatsappGroupJid && chatJid !== config.whatsappGroupJid) continue;
        const ts = message.messageTimestamp
          ? new Date(Number(message.messageTimestamp) * 1000)
          : new Date();
        const kind = extractWaKind(message);
        const body = extractWaBody(message);
        const senderId = message.key.participant ?? message.key.remoteJid ?? null;
        const senderName = message.pushName ?? null;
        const messageId = message.key.id ?? null;
        let quotedMessageKey: string | null = null;
        const stanzaId = message.message?.extendedTextMessage?.contextInfo?.stanzaId;
        if (stanzaId) {
          const quotedRow = await db.getMessageByMessageId(stanzaId);
          quotedMessageKey = quotedRow?.messageKey ?? null;
        }
        let photoBuffer: Buffer | null = null;
        if (kind === 'image' && message.message?.imageMessage) {
          photoBuffer = await downloadMessageMedia(message);
        }
        const incoming: IncomingMessage = {
          messageKey: messageId
            ? `wa:${messageId}`
            : importMessageKey({
                senderName,
                senderId,
                ts,
                body,
                mediaName: photoBuffer ? 'media.jpg' : null,
              }),
          senderId,
          senderName,
          chatJid,
          ts,
          kind,
          body,
          mediaPath: null,
          quotedMessageKey,
        };
        await ingestMessage(
          db,
          incoming,
          { source: 'live', messageId, photoBuffer },
          logger,
        );
      } catch (error) {
        logger.error('wa_message_failed', { error: errorMessage(error) });
      }
    }
  }

  async function downloadMessageMedia(message: WaMessage): Promise<Buffer> {
    const baileys = await importBaileys();
    const current = socket;
    if (!current) throw new Error('socket_not_ready');
    return baileys.downloadMediaMessage(
      message,
      'buffer',
      {},
      {
        logger: new SilentMediaLogger(),
        reuploadRequest: (msg) => current.updateMediaMessage(msg),
      },
    );
  }

  async function connect(baileys: BaileysApi): Promise<void> {
    if (stopped) return;
    const auth = await baileys.useMultiFileAuthState(config.whatsappAuthDir);
    saveCreds = auth.saveCreds;
    const { version } = await baileys.fetchLatestBaileysVersion();
    const sock = baileys.makeWASocket({
      version,
      auth: auth.state,
      printQRInTerminal: false,
    });
    socket = sock;
    sock.ev.on('creds.update', () => {
      void saveCreds?.().catch((error: unknown) => {
        logger.error('wa_creds_save_failed', { error: errorMessage(error) });
      });
    });
    sock.ev.on('connection.update', (update) => {
      void (async () => {
        if (update.qr) {
          logger.info('wa_qr_received', { length: update.qr.length });
          process.stdout.write(
            [
              '',
              '=== Pareamento do WhatsApp ===',
              '1. Abra o WhatsApp no celular do número que vai integrar',
              '2. Vá em Aparelhos conectados → Conectar aparelho',
              '3. Escaneie o QR abaixo (expira em alguns minutos; aguarde um novo se passar)',
              '',
            ].join('\n'),
          );
          try {
            const qrModule = await import('qrcode-terminal');
            const render = qrModule.default ?? qrModule;
            render.generate(update.qr, { small: true }, (qr: string) => {
              process.stdout.write(`${qr}\n`);
            });
          } catch {
            process.stdout.write(`${update.qr}\n`);
          }
        }
        if (update.connection === 'open') {
          attempt = 0;
          await db.upsertConnectionState({
            mode: 'real',
            status: 'connected',
            lastConnectedAt: new Date(),
            lastError: null,
          });
          logger.info('wa_connected', {});
          try {
            const groups = await sock.groupFetchAllParticipating();
            const list = Object.values(groups ?? {})
              .map((group) => ({
                jid: group.id,
                subject: group.subject ?? null,
                desc: typeof group.desc === 'string' ? group.desc : null,
                members: group.participants?.length ?? 0,
              }))
              .sort((a, b) => (a.subject ?? a.jid).localeCompare(b.subject ?? b.jid));
            if (list.length > 0) {
              logger.info('wa_groups', { count: list.length });
              const groupsFile = join(config.whatsappAuthDir, 'groups.json');
              mkdirSync(dirname(groupsFile), { recursive: true });
              writeFileSync(groupsFile, JSON.stringify(list, null, 2));
              process.stdout.write(
                `\nGrupos desta conta (${list.length}) — use o JID em business_settings.whatsapp_group_jid\nDetalhes também em ${groupsFile}\n`,
              );
              for (const group of list) {
                const desc = group.desc
                  ? ` | ${group.desc.replace(/\s+/g, ' ').slice(0, 90)}`
                  : '';
                process.stdout.write(
                  `  ${group.jid}  [${group.members}] ${group.subject ?? '(sem nome)'}${desc}\n`,
                );
              }
            }
          } catch (error) {
            logger.warn('wa_groups_failed', { error: errorMessage(error) });
          }
        }
        if (update.connection === 'close') {
          const statusCode = disconnectStatusCode(update.lastDisconnect?.error);
          const reconnectable =
            statusCode === baileys.DisconnectReason.connectionClosed ||
            statusCode === baileys.DisconnectReason.connectionLost ||
            statusCode === baileys.DisconnectReason.timedOut ||
            statusCode === baileys.DisconnectReason.restartRequired;
          if (stopped) return;
          if (reconnectable) {
            attempt += 1;
            const delay = Math.min(BASE_BACKOFF_MS * 2 ** attempt, MAX_BACKOFF_MS);
            logger.warn('wa_reconnecting', { attempt, delayMs: delay, statusCode });
            await db.upsertConnectionState({
              mode: 'real',
              status: 'connecting',
              lastConnectedAt: null,
              lastError: `disconnect_${statusCode ?? 'unknown'}`,
            });
            if (reconnectTimer) clearTimeout(reconnectTimer);
            reconnectTimer = setTimeout(() => {
              void connect(baileys).catch((error: unknown) => {
                logger.error('wa_reconnect_failed', { error: errorMessage(error) });
              });
            }, delay);
            return;
          }
          await db.upsertConnectionState({
            mode: 'real',
            status: 'error',
            lastConnectedAt: null,
            lastError: `disconnect_${statusCode ?? 'unknown'}`,
          });
          logger.error('wa_connection_stopped', { statusCode });
        }
      })();
    });
    sock.ev.on('messages.upsert', (upsert) => {
      void handleUpsert(upsert.messages);
    });
  }

  return (async () => {
    const baileys = await importBaileys();
    await connect(baileys);
    return {
      socketForTransport: () => socket,
      close: async () => {
        stopped = true;
        if (reconnectTimer) clearTimeout(reconnectTimer);
        socket?.end(undefined);
        socket = null;
      },
    };
  })();
}

async function main(): Promise<void> {
  const config = loadConfig();
  const logger = createLogger();
  logger.info('worker_starting', {
    mode: config.mode,
    simulatorEnabled: config.simulatorEnabled,
    ocrMode: config.ocrMode,
    pollIntervalMs: config.pollIntervalMs,
  });

  const db = createSupabaseDb(config.supabaseUrl, config.supabaseServiceRoleKey);
  const engine = createOcrEngine({ ocrMode: config.ocrMode, ocrServiceUrl: config.ocrServiceUrl });

  let realConnection: Awaited<ReturnType<typeof startRealConnection>> | null = null;
  if (config.mode === 'simulation') {
    await db.upsertConnectionState({
      mode: 'simulation',
      status: 'connected',
      lastConnectedAt: new Date(),
      lastError: null,
    });
    logger.info('modo simulação — sem conexão real', {});
  } else {
    await db.upsertConnectionState({
      mode: 'real',
      status: 'connecting',
      lastConnectedAt: null,
      lastError: null,
    });
    realConnection = await startRealConnection(config, db, logger);
    logger.info('wa_connecting', {});
  }

  let transport: OutboxTransport;
  if (config.mode === 'simulation') {
    transport = createSimulationTransport(logger);
  } else if (config.allowRealSend) {
    transport = createRealTransport(
      () => realConnection?.socketForTransport() ?? null,
      {
        mode: config.mode,
        allowRealSend: config.allowRealSend,
      },
    );
  } else {
    transport = createDisabledTransport(logger);
    logger.warn('outbox_send_disabled_real_send_not_allowed', {});
  }

  const stops: (() => void)[] = [];
  {
    const activeTransport = transport;
    stops.push(
      startLoop(
        'outbox',
        config.pollIntervalMs,
        () =>
          processOutbox(db, activeTransport, logger, {
            groupJidFallback: config.whatsappGroupJid,
          }).then(() => undefined),
        logger,
      ),
    );
  }
  stops.push(
    startLoop(
      'jobs',
      config.pollIntervalMs,
      async () => {
        let more = true;
        while (more) {
          more = await runClaimedJob(db, logger, engine);
        }
      },
      logger,
    ),
  );

  let simulator: SimulatorHandle | null = null;
  if (config.simulatorEnabled) {
    simulator = await startSimulator({
      db,
      engine,
      logger,
      mode: config.mode,
      port: config.simulatorPort,
      groupJid: config.whatsappGroupJid,
      token: config.simulatorToken,
    });
    logger.info('simulator_listening', { port: simulator.port });
  }

  let shuttingDown = false;
  const shutdown = async (reason: string): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info('worker_shutdown', { reason });
    for (const stop of stops) stop();
    if (simulator) await simulator.close().catch(() => undefined);
    if (realConnection) await realConnection.close();
    const previous = await db.getConnectionState().catch(() => null);
    await db
      .upsertConnectionState({
        mode: config.mode,
        status: 'disconnected',
        lastConnectedAt: previous?.lastConnectedAt ?? null,
        lastError: null,
      })
      .catch(() => undefined);
    await engine.terminate().catch(() => undefined);
    process.exit(0);
  };

  process.on('SIGINT', () => {
    void shutdown('SIGINT');
  });
  process.on('SIGTERM', () => {
    void shutdown('SIGTERM');
  });
}

void main().catch((error: unknown) => {
  console.error(JSON.stringify({ ts: new Date().toISOString(), level: 'error', msg: 'worker_boot_failed', error: errorMessage(error) }));
  process.exit(1);
});
