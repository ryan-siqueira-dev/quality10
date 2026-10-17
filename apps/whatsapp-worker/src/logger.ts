import { truncate } from '@quality10/shared';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface Logger {
  debug(message: string, fields?: Record<string, unknown>): void;
  info(message: string, fields?: Record<string, unknown>): void;
  warn(message: string, fields?: Record<string, unknown>): void;
  error(message: string, fields?: Record<string, unknown>): void;
}

const SECRET_KEY_PATTERN = /(secret|token|password|credential|api[_-]?key|service[_-]?role|authorization)/i;
const MAX_STRING_LENGTH = 200;
const MAX_DEPTH = 4;
const MAX_ARRAY_ITEMS = 20;

function sanitizeValue(value: unknown, depth: number): unknown {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') return truncate(value, MAX_STRING_LENGTH);
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (typeof value === 'bigint') return value.toString();
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Error) return truncate(value.message, MAX_STRING_LENGTH);
  if (depth >= MAX_DEPTH) return '[depth]';
  if (Array.isArray(value)) {
    return value.slice(0, MAX_ARRAY_ITEMS).map((item) => sanitizeValue(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      out[key] = SECRET_KEY_PATTERN.test(key) ? '[redacted]' : sanitizeValue(item, depth + 1);
    }
    return out;
  }
  return truncate(String(value), MAX_STRING_LENGTH);
}

function write(level: LogLevel, message: string, fields?: Record<string, unknown>): void {
  const entry: Record<string, unknown> = {
    ts: new Date().toISOString(),
    level,
    msg: truncate(message, MAX_STRING_LENGTH),
  };
  if (fields) {
    const sanitized = sanitizeValue(fields, 0);
    if (sanitized && typeof sanitized === 'object' && !Array.isArray(sanitized)) {
      Object.assign(entry, sanitized as Record<string, unknown>);
    }
  }
  const line = JSON.stringify(entry);
  if (level === 'error') {
    console.error(line);
  } else if (level === 'warn') {
    console.warn(line);
  } else {
    console.log(line);
  }
}

export function createLogger(): Logger {
  return {
    debug: (message, fields) => write('debug', message, fields),
    info: (message, fields) => write('info', message, fields),
    warn: (message, fields) => write('warn', message, fields),
    error: (message, fields) => write('error', message, fields),
  };
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}
