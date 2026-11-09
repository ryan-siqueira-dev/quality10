import './load-env.js';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { type IncomingMessage } from '@quality10/shared';
import { stableMessageKey } from '@quality10/shared/node';
import type { WorkerConfig } from './config.js';
import { loadConfig } from './config.js';
import type { WorkerDb } from './db.js';
import { createSupabaseDb } from './db.js';
import {
  allowedGroupJids,
  buildGroupTarget,
  isOutboxBlocked,
  resolveGroupByName,
  type GroupCandidate,
  type GroupTarget,
} from './group.js';
import { ingestMessage } from './ingest.js';
import { createLogger, errorMessage, type Logger } from './logger.js';
import { startHealthServer } from './health.js';
import { createOcrEngine } from './ocr.js';
import { processOcrJob } from './ocr-jobs.js';
import { processInterpretationGroups } from './interpretation-jobs.js';
import { createInterpretationRepository } from './interpretation-repository.js';
import { interpretWithGemini } from './message-interpretation.js';
import {
  createDisabledTransport,
  createRealTransport,
  createSimulationTransport,
  processOutbox,
  type OutboxTransport,
} from './outbox.js';
import { startSimulator, type SimulatorHandle } from './simulator.js';
import { decideIngest, extractWaBody, extractWaKind, extractWaQuotedId, makeShouldIgnoreJid } from './wa-message.js';
import { createBaileysLogger, createReceiveDiagnostics } from './receive-diagnostics.js';
import { createOfflineDrain } from './offline-drain.js';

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

async function runClaimedJob(
  db: WorkerDb,
  logger: Logger,
  engine: ReturnType<typeof createOcrEngine>,
  isolateGroups: boolean,
): Promise<boolean> {
  const job = await db.claimNextJob();
  if (!job) return false;
  logger.info('job_claimed', { jobId: job.id, type: job.type });
  if (job.type === 'ocr') {
    await processOcrJob(db, job, engine, logger, { isolateGroups });
  } else {
    await db.failJob(job.id, 'unsupported_job_type');
    logger.warn('job_unsupported', { jobId: job.id, type: job.type });
  }
  return true;
}

function startRealConnection(
  config: WorkerConfig,
  db: WorkerDb,
  logger: Logger,
  target: GroupTarget,
): Promise<{ close: () => Promise<void>; socketForTransport: () => Socket | null }> {
  let socket: Socket | null = null;
  let stopped = false;
  let attempt = 0;
  let reconnectTimer: NodeJS.Timeout | null = null;
  let saveCreds: (() => Promise<void>) | null = null;

  const diagnostics = createReceiveDiagnostics(logger, () => allowedGroupJids(target));

  async function applyGroupName(groups: GroupCandidate[]): Promise<void> {
    if (config.whatsappTestGroupName) {
      const testResolution = resolveGroupByName(groups, config.whatsappTestGroupName);
      target.testJid = testResolution.status === 'found' ? testResolution.jid : null;
      if (testResolution.status === 'found') logger.info('wa_test_group_resolved', { name: config.whatsappTestGroupName, jid: testResolution.jid });
      else logger.error('wa_test_group_unresolved', { name: config.whatsappTestGroupName, status: testResolution.status });
    }
    if (!config.whatsappGroupName) return;
    const resolution = resolveGroupByName(groups, config.whatsappGroupName);
    if (resolution.status === 'found') {
      // Grava antes de ativar: o envio de respostas lê o JID do banco.
      await db.setWhatsappGroupJid(resolution.jid);
      target.jid = resolution.jid;
      logger.info('wa_group_resolved', { name: config.whatsappGroupName, jid: resolution.jid });
      return;
    }
    target.jid = null;
    logger.error('wa_group_unresolved', {
      name: config.whatsappGroupName,
      status: resolution.status,
      matches: resolution.status === 'ambiguous' ? resolution.jids.length : 0,
    });
  }

  async function handleUpsert(messages: WaMessage[]): Promise<void> {
    for (const message of messages) {
      let failureStage = 'ingest';
      try {
        if (allowedGroupJids(target).length === 0) continue;
        const chatJid = message.key.remoteJid ?? null;
        const kind = extractWaKind(message);
        const fromMe = message.key.fromMe === true;
        const decision = decideIngest({ fromMe, chatJid, kind, allowOwnText: config.interpretationEnabled && Boolean(config.geminiApiKey) }, allowedGroupJids(target));
        if (!decision.ingest || chatJid === null) {
          diagnostics.message('skipped', message, { reason: decision.reason });
          continue;
        }
        logger.info('wa_message_received', {
          chatJid,
          kind,
          fromMe,
          messageId: message.key.id ?? null,
        });
        const ts = message.messageTimestamp
          ? new Date(Number(message.messageTimestamp) * 1000)
          : new Date();
        const body = extractWaBody(message);
        const senderId = message.key.participant ?? message.key.remoteJid ?? null;
        const senderName = message.pushName ?? null;
        const messageId = message.key.id ?? null;
        let quotedMessageKey: string | null = null;
        const stanzaId = extractWaQuotedId(message);
        if (stanzaId) {
          const quotedRow = await db.getMessageByMessageId(stanzaId);
          quotedMessageKey = quotedRow?.messageKey ?? null;
        }
        let photoBuffer: Buffer | null = null;
        if (kind === 'image' && message.message?.imageMessage) {
          failureStage = 'media_download';
          photoBuffer = await downloadMessageMedia(message);
          failureStage = 'ingest';
        }
        const incoming: IncomingMessage = {
          messageKey: messageId
            ? `wa:${messageId}`
            : stableMessageKey({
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
        const outcome = await ingestMessage(db, incoming, { messageId, photoBuffer, deferToInterpretation: config.interpretationEnabled && Boolean(config.geminiApiKey), isolateGroups: Boolean(config.whatsappTestGroupName || config.whatsappTestGroupJid) }, logger);
        diagnostics.message('ingested', message, { inserted: outcome.inserted });
      } catch {
        diagnostics.message('failed', message, { reason: failureStage });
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
      // O Pronto do outbox já está registrado. Textos enviados pelo celular
      // continuam chegando como eventos remotos da própria conta.
      emitOwnEvents: false,
      logger: createBaileysLogger(logger),
      // Histórico completo desligado (pesado), mas é obrigatório aceitar a
      // sincronização RECENT: é ela que dispara a sincronização de app-state e
      // traz as sender keys dos grupos. Sem isso, em reconexões o socket pula a
      // app-state sync, as mensagens do grupo não são descriptografadas (Bad MAC)
      // e são perdidas. As mensagens antigas do histórico vão para
      // messaging-history.set, então não são ingeridas.
      syncFullHistory: false,
      shouldSyncHistoryMessage: () => true,
      // Eventos individuais são necessários para sincronizar a conta. A ingestão
      // continua restrita ao grupo configurado, inclusive durante a conexão.
      shouldIgnoreJid: (jid) =>
        makeShouldIgnoreJid(allowedGroupJids(target))(jid),
    });
    socket = sock;
    const offlineDrain = createOfflineDrain(async () => {
      if (stopped || socket !== sock || !sock.ws.isOpen) throw new Error('socket_not_open');
      await sock.sendNode({ tag: 'ib', attrs: {}, content: [{ tag: 'offline_batch', attrs: { count: '100' } }] });
    }, logger);
    for (const event of ['CB:message', 'CB:notification', 'CB:receipt', 'CB:call']) {
      sock.ws.on(event, () => offlineDrain.activity());
    }
    sock.ws.on('CB:message', (node: unknown) => diagnostics.raw(node));
    sock.ws.on('CB:ib,,offline_preview', (node: unknown) => {
      diagnostics.offline('preview', node);
      offlineDrain.preview();
    });
    sock.ws.on('CB:ib,,offline', (node: unknown) => {
      diagnostics.offline('complete', node);
      offlineDrain.complete();
    });
    logger.info('wa_receive_diagnostics_enabled');
    sock.ev.on('creds.update', () => {
      void saveCreds?.().catch((error: unknown) => {
        logger.error('wa_creds_save_failed', { error: errorMessage(error) });
      });
    });
    sock.ev.on('connection.update', (update) => {
      if (update.connection === 'close') offlineDrain.stop();
      if (update.connection || update.receivedPendingNotifications !== undefined) {
        logger.info('wa_receive_connection', {
          connection: update.connection ?? null,
          receivedPendingNotifications: update.receivedPendingNotifications ?? null,
        });
      }
      void (async () => {
        if (update.qr) {
          logger.info('wa_qr_received', { length: update.qr.length });
          // O logger trunca strings em 200 chars; o QR (237) vai num arquivo
          // próprio, completo, para gerar imagem de pareamento.
          try {
            writeFileSync(join(config.whatsappAuthDir, 'current-qr.txt'), update.qr);
          } catch (error) {
            logger.warn('wa_qr_write_failed', { error: errorMessage(error) });
          }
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
            await applyGroupName(list);
            if (list.length > 0) {
              const groupsFile = join(config.whatsappAuthDir, 'groups.json');
              mkdirSync(dirname(groupsFile), { recursive: true });
              writeFileSync(groupsFile, JSON.stringify(list, null, 2));
              logger.info('wa_groups', { count: list.length, file: groupsFile });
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
            statusCode === baileys.DisconnectReason.restartRequired ||
            statusCode === baileys.DisconnectReason.badSession ||
            statusCode === baileys.DisconnectReason.unavailableService;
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
      for (const message of upsert.messages) {
        diagnostics.message('upsert', message, { upsertType: upsert.type });
      }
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
  const interpretationRepository = config.interpretationEnabled
    ? createInterpretationRepository(config.supabaseUrl, config.supabaseServiceRoleKey)
    : null;
  if (interpretationRepository) await interpretationRepository.verifyReady();
  const health = await startHealthServer({ host: config.healthHost, port: config.healthPort });
  logger.info('worker_starting', {
    mode: config.mode,
    simulatorEnabled: config.simulatorEnabled,
    healthPort: health.port,
    ocrMode: config.ocrMode,
    pollIntervalMs: config.pollIntervalMs,
    whatsappGroupJid: config.whatsappGroupJid,
    whatsappGroupName: config.whatsappGroupName,
    whatsappAuthDir: config.whatsappAuthDir,
  });

  const db = createSupabaseDb(config.supabaseUrl, config.supabaseServiceRoleKey);
  const engine = createOcrEngine({
    ocrMode: config.ocrMode,
    ocrServiceUrl: config.ocrServiceUrl,
    geminiApiKey: config.geminiApiKey,
    geminiModel: config.geminiModel,
  });

  const settingsJid = config.interpretationEnabled && !config.whatsappGroupJid && !config.whatsappGroupName
    ? (await db.getBusinessSettings()).whatsappGroupJid : null;
  const groupTarget = buildGroupTarget({ mode: config.mode, groupName: config.whatsappGroupName, groupJid: config.whatsappGroupJid, settingsJid, interpretationEnabled: config.interpretationEnabled });
  groupTarget.testJid = config.whatsappTestGroupName ? null : config.whatsappTestGroupJid;
  groupTarget.testNameRequired = Boolean(config.whatsappTestGroupName);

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
    realConnection = await startRealConnection(config, db, logger, groupTarget);
    logger.info('wa_connecting', {});
  }

  let transport: OutboxTransport;
  if (config.mode === 'simulation') {
    transport = createSimulationTransport(logger);
  } else if (config.allowRealSend) {
    transport = createRealTransport(() => realConnection?.socketForTransport() ?? null, {
      mode: config.mode,
      allowRealSend: config.allowRealSend,
    });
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
        () => {
          if (config.mode === 'real' && isOutboxBlocked(groupTarget)) return Promise.resolve();
          return processOutbox(db, activeTransport, logger, {
            groupJidFallback: groupTarget.jid,
            ...(config.mode === 'real' ? { allowedGroupJids: allowedGroupJids(groupTarget) } : {}),
          }).then(() => undefined);
        },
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
          more = await runClaimedJob(db, logger, engine, Boolean(config.whatsappTestGroupName || config.whatsappTestGroupJid));
        }
      },
      logger,
    ),
  );

  if (interpretationRepository && config.geminiApiKey) {
    const repository = interpretationRepository;
    const apiKey = config.geminiApiKey;
    stops.push(startLoop('message_interpretation', config.pollIntervalMs, async () => {
      const chatJids = config.mode === 'simulation' ? [groupTarget.jid ?? 'simulated@g.us'] : allowedGroupJids(groupTarget);
      await processInterpretationGroups(repository, chatJids, async (input) => {
        const result = await interpretWithGemini({ apiKey, model: config.interpretationModel }, input);
        return result.interpretation;
      });
    }, logger));
  }

  let simulator: SimulatorHandle | null = null;
  if (config.simulatorEnabled) {
    simulator = await startSimulator({
      db,
      engine,
      logger,
      mode: config.mode,
      port: config.simulatorPort,
      groupJid: groupTarget.jid,
      token: config.simulatorToken,
      deferToInterpretation: config.interpretationEnabled && Boolean(config.geminiApiKey),
    });
    logger.info('simulator_listening', { port: simulator.port });
  }

  let shuttingDown = false;
  const shutdown = async (reason: string): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info('worker_shutdown', { reason });
    for (const stop of stops) stop();
    await health.close().catch(() => undefined);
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
  console.error(
    JSON.stringify({
      ts: new Date().toISOString(),
      level: 'error',
      msg: 'worker_boot_failed',
      error: errorMessage(error),
    }),
  );
  process.exit(1);
});
