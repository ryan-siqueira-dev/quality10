import { describe, expect, it } from 'vitest';
import { importMessageKey } from '../src/import-key.js';

const base = {
  senderName: 'João',
  senderId: null,
  ts: new Date('2026-10-05T13:02:00-03:00'),
  body: 'entrega 16h',
  mediaName: 'IMG-1.jpg',
};

describe('importMessageKey — idempotência por chave estável', () => {
  it('é determinística para a mesma entrada', () => {
    const a = importMessageKey(base);
    const b = importMessageKey({ ...base, ts: new Date('2026-10-05T13:02:00-03:00') });
    expect(a).toBe(b);
  });

  it('produz hash hexadecimal de 40 caracteres', () => {
    const key = importMessageKey(base);
    expect(key).toHaveLength(40);
    expect(key).toMatch(/^[0-9a-f]{40}$/);
  });

  it('muda quando o timestamp muda', () => {
    expect(importMessageKey({ ...base, ts: new Date('2026-10-05T13:02:01-03:00') })).not.toBe(
      importMessageKey(base),
    );
  });

  it('muda quando o corpo muda', () => {
    expect(importMessageKey({ ...base, body: 'entrega 17h' })).not.toBe(importMessageKey(base));
    expect(importMessageKey({ ...base, body: null })).not.toBe(importMessageKey(base));
  });

  it('muda quando a mídia muda', () => {
    expect(importMessageKey({ ...base, mediaName: 'IMG-2.jpg' })).not.toBe(importMessageKey(base));
    expect(importMessageKey({ ...base, mediaName: null })).not.toBe(importMessageKey(base));
  });

  it('estabiliza o nome do remetente com acentos, caixa e espaços', () => {
    const a = importMessageKey(base);
    const b = importMessageKey({ ...base, senderName: ' JOÃO ' });
    const c = importMessageKey({ ...base, senderName: 'joao' });
    expect(b).toBe(a);
    expect(c).toBe(a);
  });

  it('usa senderId como identidade quando presente, ignorando o nome', () => {
    const withId = { ...base, senderId: '5511999990000@s.whatsapp.net' };
    const a = importMessageKey(withId);
    const b = importMessageKey({ ...withId, senderName: 'Maria' });
    expect(b).toBe(a);
    expect(a).not.toBe(importMessageKey(base));
    expect(importMessageKey({ ...base, senderId: '5511888880000@s.whatsapp.net' })).not.toBe(a);
  });

  it('trata remetente ausente como unknown', () => {
    const anonymous = { ...base, senderName: null, senderId: null };
    const a = importMessageKey(anonymous);
    const b = importMessageKey({ ...base, senderName: 'unknown', senderId: null });
    expect(a).toBe(b);
    expect(a).not.toBe(importMessageKey(base));
  });
});
