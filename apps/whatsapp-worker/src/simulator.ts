import { createServer, type IncomingMessage as ServerRequest, type ServerResponse } from 'node:http';
import { z } from 'zod';
import {
  parsePlate,
  parseVin,
  simulateMessageSchema,
  type IncomingMessage,
  type WhatsAppMode,
} from '@quality10/shared';
import { stableMessageKey, type OcrEngine } from '@quality10/shared/node';
import { PHOTO_BUCKET, type WorkerDb } from './db.js';
import { ingestMessage, photoObjectPath } from './ingest.js';
import { errorMessage, type Logger } from './logger.js';

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_BODY_BYTES = 15 * 1024 * 1024;
const SIMULATED_MEDIA_NAME = 'simulated-photo.jpg';

const simulateRequestSchema = simulateMessageSchema.extend({
  kind: z.enum(['image', 'text']).default('text'),
});

class PayloadTooLargeError extends Error {
  constructor() {
    super('payload_too_large');
    this.name = 'PayloadTooLargeError';
  }
}

class InvalidBodyError extends Error {
  constructor() {
    super('invalid_json');
    this.name = 'InvalidBodyError';
  }
}

export interface SimulatorOptions {
  db: WorkerDb;
  engine: OcrEngine;
  logger: Logger;
  mode: WhatsAppMode;
  port: number;
  groupJid: string | null;
  token?: string | null;
  deferToInterpretation?: boolean;
}

export interface SimulatorHandle {
  port: number;
  close(): Promise<void>;
}

function sendJson(response: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
  });
  response.end(body);
}

function readBody(request: ServerRequest, maxBytes: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let settled = false;
    request.on('data', (chunk: Buffer) => {
      if (settled) return;
      size += chunk.length;
      if (size > maxBytes) {
        settled = true;
        reject(new PayloadTooLargeError());
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on('end', () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks));
    });
    request.on('error', (error: Error) => {
      if (settled) return;
      settled = true;
      reject(error);
    });
  });
}

interface SimulateResult {
  messageKey: string;
  inserted: boolean;
  vehicleIds: string[];
}

export function buildSimulatedBody(input: { body?: string; plate?: string; vin?: string; deliveryTime?: string }, useAi: boolean): string | null {
  const body = input.body?.trim() ?? '';
  if (!useAi) return body || (input.deliveryTime ? `entrega ${input.deliveryTime}` : null);
  const parts = [body, input.plate ? `Placa: ${input.plate}` : '', input.vin ? `Chassi: ${input.vin}` : '', input.deliveryTime ? `Entrega: ${input.deliveryTime}` : ''].filter(Boolean);
  return parts.join('\n') || null;
}

async function handleSimulateIncoming(
  request: ServerRequest,
  options: SimulatorOptions,
): Promise<SimulateResult> {
  const raw = await readBody(request, MAX_BODY_BYTES);
  let json: unknown;
  try {
    json = JSON.parse(raw.length > 0 ? raw.toString('utf8') : '{}');
  } catch {
    throw new InvalidBodyError();
  }
  const parsed = simulateRequestSchema.parse(json);
  const imageBase64 = parsed.imageBase64;
  const hasImage = typeof imageBase64 === 'string' && imageBase64.length > 0;
  const kind = hasImage ? 'image' : parsed.kind;
  if (parsed.plate !== undefined && !parsePlate(parsed.plate)) {
    throw new Error('invalid_plate');
  }
  if (parsed.vin !== undefined && !parseVin(parsed.vin)) {
    throw new Error('invalid_vin');
  }
  const bodyText = buildSimulatedBody(parsed, Boolean(options.deferToInterpretation));

  const ts = new Date();
  const messageKey = stableMessageKey({
    senderName: parsed.senderName,
    senderId: null,
    ts,
    body: bodyText,
    mediaName: hasImage ? SIMULATED_MEDIA_NAME : null,
  });

  let mediaPath: string | null = null;
  let plateHint: string | null = parsed.plate ?? null;
  let vinHint: string | null = parsed.vin ?? null;
  let ocrConfidence: number | null = null;
  if (typeof imageBase64 === 'string' && imageBase64.length > 0) {
    const image = Buffer.from(imageBase64, 'base64');
    if (image.length > MAX_IMAGE_BYTES) {
      throw new PayloadTooLargeError();
    }
    mediaPath = photoObjectPath(messageKey);
    await options.db.uploadStorage(PHOTO_BUCKET, mediaPath, image, 'image/jpeg');
    if (!options.deferToInterpretation && (plateHint === null || vinHint === null)) {
      const result = await options.engine.recognize(image);
      if (plateHint === null) {
        plateHint = result.plate;
        ocrConfidence = result.confidence;
      }
      vinHint ??= result.vin ?? result.vinSuffix ?? null;
    }
  }

  const incoming: IncomingMessage = {
    messageKey,
    senderId: null,
    senderName: parsed.senderName,
    chatJid: options.groupJid ?? 'simulated@g.us',
    ts,
    kind,
    body: bodyText,
    mediaPath,
    quotedMessageKey: null,
    plateHint,
    vinHint,
    ocrConfidence,
  };

  const outcome = await ingestMessage(
    options.db,
    incoming,
    { messageId: null, photoBuffer: null, deferToInterpretation: options.deferToInterpretation },
    options.logger,
  );
  options.logger.info('simulated_message_ingested', {
    messageKey,
    kind,
    inserted: outcome.inserted,
    vehicleIds: outcome.vehicleIds,
  });
  return {
    messageKey,
    inserted: outcome.inserted,
    vehicleIds: outcome.vehicleIds,
  };
}

export function startSimulator(options: SimulatorOptions): Promise<SimulatorHandle> {
  if (options.mode !== 'simulation') {
    return Promise.reject(new Error('simulator_not_allowed_in_real_mode'));
  }
  const server = createServer((request, response) => {
    void (async () => {
      const url = new URL(request.url ?? '/', 'http://localhost');
      try {
        if (request.method === 'GET' && url.pathname === '/health') {
          const state = await options.db.getConnectionState();
          sendJson(response, 200, {
            status: 'ok',
            mode: options.mode,
            connection: state.status,
          });
          return;
        }
        if (url.pathname === '/simulate/incoming') {
          if (request.method !== 'POST') {
            response.setHeader('allow', 'POST');
            sendJson(response, 405, { error: 'method_not_allowed' });
            return;
          }
          if (options.token) {
            const provided = request.headers['x-simulator-token'];
            const matches = Array.isArray(provided)
              ? provided[0] === options.token
              : provided === options.token;
            if (!matches) {
              sendJson(response, 401, { error: 'unauthorized' });
              return;
            }
          }
          const result = await handleSimulateIncoming(request, options);
          sendJson(response, 200, { ok: true, ...result });
          return;
        }
        sendJson(response, 404, { error: 'not_found' });
      } catch (error) {
        if (error instanceof PayloadTooLargeError) {
          sendJson(response, 413, { error: 'payload_too_large' });
          return;
        }
        if (error instanceof InvalidBodyError) {
          sendJson(response, 400, { error: 'invalid_body' });
          return;
        }
        if (error instanceof z.ZodError) {
          sendJson(response, 400, {
            error: 'invalid_body',
            details: error.issues.map((issue) => ({
              path: issue.path.join('.'),
              message: issue.message,
            })),
          });
          return;
        }
        const message = errorMessage(error);
        if (message === 'invalid_plate') {
          sendJson(response, 400, { error: 'invalid_plate' });
          return;
        }
        options.logger.error('simulator_request_failed', { error: message });
        sendJson(response, 500, { error: 'internal_error' });
      }
    })();
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(options.port, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address !== null ? address.port : options.port;
      resolve({
        port,
        close: () =>
          new Promise<void>((closeResolve, closeReject) => {
            server.close((closeError) => {
              if (closeError) {
                closeReject(closeError);
                return;
              }
              closeResolve();
            });
          }),
      });
    });
  });
}
