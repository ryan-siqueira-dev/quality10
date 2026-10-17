import { describe, expect, it } from 'vitest';
import {
  businessSettingsInputSchema,
  importMetaSchema,
  plateInputSchema,
  simulateMessageSchema,
} from '../src/schemas.js';

const validSettings = {
  businessName: 'Quality 10',
  timezone: 'America/Sao_Paulo',
  workingDays: [1, 2, 3, 4, 5, 6],
  workdayHours: 8,
  associationWindowMinutes: 15,
  deliveryWarningMinutes: 30,
  lowOcrConfidence: 0.75,
  whatsappGroupJid: null,
  whatsappMode: 'simulation',
};

describe('plateInputSchema', () => {
  it('aceita e normaliza placas válidas', () => {
    expect(plateInputSchema.parse('abc1d23')).toBe('ABC1D23');
    expect(plateInputSchema.parse('ABC-1234')).toBe('ABC1234');
  });

  it('rejeita formatos inválidos com mensagem de erro', () => {
    const result = plateInputSchema.safeParse('AB1234');
    expect(result.success).toBe(false);
    expect(plateInputSchema.safeParse('ABC12345').success).toBe(false);
  });
});

describe('businessSettingsInputSchema', () => {
  it('aceita configuração completa válida', () => {
    const parsed = businessSettingsInputSchema.parse(validSettings);
    expect(parsed.businessName).toBe('Quality 10');
    expect(parsed.whatsappGroupJid).toBeNull();
  });

  it('aceita whatsappGroupJid preenchido e whatsappMode real', () => {
    const parsed = businessSettingsInputSchema.parse({
      ...validSettings,
      whatsappGroupJid: 'group@g.us',
      whatsappMode: 'real',
    });
    expect(parsed.whatsappGroupJid).toBe('group@g.us');
  });

  it('rejeita workingDays fora do intervalo ou vazio', () => {
    expect(businessSettingsInputSchema.safeParse({ ...validSettings, workingDays: [] }).success).toBe(false);
    expect(businessSettingsInputSchema.safeParse({ ...validSettings, workingDays: [7] }).success).toBe(false);
    expect(businessSettingsInputSchema.safeParse({ ...validSettings, workingDays: [0, 6] }).success).toBe(true);
  });

  it('rejeita limites numéricos inválidos', () => {
    expect(businessSettingsInputSchema.safeParse({ ...validSettings, workdayHours: 0 }).success).toBe(false);
    expect(businessSettingsInputSchema.safeParse({ ...validSettings, workdayHours: 25 }).success).toBe(false);
    expect(businessSettingsInputSchema.safeParse({ ...validSettings, workdayHours: '8' }).success).toBe(false);
    expect(
      businessSettingsInputSchema.safeParse({ ...validSettings, associationWindowMinutes: 0 }).success,
    ).toBe(false);
    expect(
      businessSettingsInputSchema.safeParse({ ...validSettings, associationWindowMinutes: 241 }).success,
    ).toBe(false);
    expect(
      businessSettingsInputSchema.safeParse({ ...validSettings, deliveryWarningMinutes: 721 }).success,
    ).toBe(false);
    expect(businessSettingsInputSchema.safeParse({ ...validSettings, lowOcrConfidence: 1.5 }).success).toBe(false);
    expect(businessSettingsInputSchema.safeParse({ ...validSettings, lowOcrConfidence: -0.1 }).success).toBe(false);
  });

  it('rejeita nomes, fuso, modo e grupo inválidos', () => {
    expect(businessSettingsInputSchema.safeParse({ ...validSettings, businessName: '' }).success).toBe(false);
    expect(businessSettingsInputSchema.safeParse({ ...validSettings, businessName: 'x'.repeat(121) }).success).toBe(false);
    expect(businessSettingsInputSchema.safeParse({ ...validSettings, timezone: '' }).success).toBe(false);
    expect(businessSettingsInputSchema.safeParse({ ...validSettings, whatsappMode: 'fax' }).success).toBe(false);
    expect(
      businessSettingsInputSchema.safeParse({ ...validSettings, whatsappGroupJid: 'x'.repeat(121) }).success,
    ).toBe(false);
  });

  it('rejeita objeto sem campos obrigatórios', () => {
    expect(businessSettingsInputSchema.safeParse({ businessName: 'Quality 10' }).success).toBe(false);
    expect(businessSettingsInputSchema.safeParse({}).success).toBe(false);
  });
});

describe('simulateMessageSchema', () => {
  it('aplica kind padrão text e aceita campos opcionais', () => {
    const parsed = simulateMessageSchema.parse({ senderName: 'João' });
    expect(parsed.kind).toBe('text');
    expect(parsed.body).toBeUndefined();

    const full = simulateMessageSchema.parse({
      senderName: 'Maria',
      body: 'entrega 16h',
      kind: 'image',
      deliveryTime: '16:30',
      plate: 'ABC1D23',
      imageBase64: 'aW1n',
    });
    expect(full.kind).toBe('image');
  });

  it('valida deliveryTime como HH:MM', () => {
    expect(simulateMessageSchema.safeParse({ senderName: 'A', deliveryTime: '9:05' }).success).toBe(true);
    expect(simulateMessageSchema.safeParse({ senderName: 'A', deliveryTime: '23:59' }).success).toBe(true);
    expect(simulateMessageSchema.safeParse({ senderName: 'A', deliveryTime: '24:00' }).success).toBe(false);
    expect(simulateMessageSchema.safeParse({ senderName: 'A', deliveryTime: '23:60' }).success).toBe(false);
    expect(simulateMessageSchema.safeParse({ senderName: 'A', deliveryTime: '9:5' }).success).toBe(false);
  });

  it('valida limites de senderName, body, kind e plate', () => {
    expect(simulateMessageSchema.safeParse({ senderName: '' }).success).toBe(false);
    expect(simulateMessageSchema.safeParse({ senderName: 'x'.repeat(81) }).success).toBe(false);
    expect(simulateMessageSchema.safeParse({ senderName: 'A', body: 'x'.repeat(1001) }).success).toBe(false);
    expect(simulateMessageSchema.safeParse({ senderName: 'A', kind: 'video' }).success).toBe(false);
    expect(simulateMessageSchema.safeParse({ senderName: 'A', plate: 'ABC123456' }).success).toBe(false);
    expect(simulateMessageSchema.safeParse({ senderName: 'A', imageBase64: 'x'.repeat(14_000_001) }).success).toBe(false);
  });
});
