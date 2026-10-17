import { createHash } from 'node:crypto';
import { normalizeSenderName } from './normalize.js';

export function stableMessageKey(input: {
  senderName: string | null;
  senderId: string | null;
  ts: Date;
  body: string | null;
  mediaName: string | null;
}): string {
  const parts = [
    input.senderId ?? normalizeSenderName(input.senderName ?? 'unknown'),
    input.ts.toISOString(),
    input.body ?? '',
    input.mediaName ?? '',
  ];
  return createHash('sha256').update(parts.join('|')).digest('hex').slice(0, 40);
}
