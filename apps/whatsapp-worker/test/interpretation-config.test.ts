import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';

describe('modelo de interpretação', () => {
  it('usa Flash-Lite sem alterar o modelo de OCR e permite substituição', () => {
    const env = { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SECRET_KEY: 'test' };
    expect(loadConfig(env).interpretationEnabled).toBe(false);
    expect(() => loadConfig({ ...env, MESSAGE_INTERPRETATION_ENABLED: 'true' })).toThrow();
    expect(loadConfig({ ...env, GEMINI_API_KEY: 'test', MESSAGE_INTERPRETATION_ENABLED: 'true' }).interpretationEnabled).toBe(true);
    expect(loadConfig(env).interpretationModel).toBe('gemini-3.1-flash-lite');
    expect(loadConfig(env).geminiModel).toBe('gemini-2.5-flash');
    expect(loadConfig({ ...env, GEMINI_INTERPRETATION_MODEL: 'test-model' }).interpretationModel).toBe('test-model');
  });
});

it('permite configurar o segundo grupo sem substituir o principal', () => {
  const config = loadConfig({ SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SECRET_KEY: 'test', WHATSAPP_GROUP_NAME: 'Principal', WHATSAPP_TEST_GROUP_NAME: 'Teste Quality10' });
  expect(config.whatsappGroupName).toBe('Principal');
  expect(config.whatsappTestGroupName).toBe('Teste Quality10');
  expect(loadConfig({ SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SECRET_KEY: 'test', WHATSAPP_TEST_GROUP_JID: '123-456@g.us' }).whatsappTestGroupJid).toBe('123-456@g.us');
  expect(() => loadConfig({ SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SECRET_KEY: 'test', WHATSAPP_TEST_GROUP_JID: 'person@s.whatsapp.net' })).toThrow();
});
