import { z } from 'zod';
import type { WhatsAppMode } from '@quality10/shared';

const emptyToUndefined = (value: unknown): unknown =>
  value === '' || value === undefined ? undefined : value;

const envSchema = z
  .object({
    SUPABASE_URL: z.string().url(),
    SUPABASE_SECRET_KEY: z.preprocess(emptyToUndefined, z.string().trim().min(1).optional()),
    SUPABASE_SERVICE_ROLE_KEY: z.preprocess(emptyToUndefined, z.string().trim().min(1).optional()),
    WHATSAPP_MODE: z.enum(['simulation', 'real']).default('simulation'),
    WHATSAPP_ALLOW_REAL_SEND: z.enum(['true', 'false']).default('false'),
    WHATSAPP_GROUP_JID: z.preprocess(emptyToUndefined, z.string().trim().min(1).optional()),
    WHATSAPP_GROUP_NAME: z.preprocess(emptyToUndefined, z.string().trim().min(1).optional()),
    WHATSAPP_TEST_GROUP_NAME: z.preprocess(emptyToUndefined, z.string().trim().min(1).optional()),
    WHATSAPP_TEST_GROUP_JID: z.preprocess(emptyToUndefined, z.string().trim().regex(/^[0-9]+(?:-[0-9]+)?@g\.us$/).optional()),
    WHATSAPP_AUTH_DIR: z.string().trim().min(1).default('.wa-auth'),
    OCR_MODE: z.enum(['internal', 'service', 'gemini']).default('gemini'),
    OCR_SERVICE_URL: z.string().url().default('http://127.0.0.1:8787'),
    GEMINI_API_KEY: z.preprocess(emptyToUndefined, z.string().trim().min(1).optional()),
    GEMINI_MODEL: z.string().trim().min(1).default('gemini-2.5-flash'),
    GEMINI_INTERPRETATION_MODEL: z.string().trim().min(1).default('gemini-3.1-flash-lite'),
    MESSAGE_INTERPRETATION_ENABLED: z.enum(['true', 'false']).default('false'),
    SIMULATOR_ENABLED: z.enum(['true', 'false']).optional(),
    SIMULATOR_PORT: z.coerce.number().int().min(0).max(65535).default(8788),
    SIMULATOR_TOKEN: z.preprocess(emptyToUndefined, z.string().trim().min(8).optional()),
    HEALTH_HOST: z.string().trim().min(1).default('127.0.0.1'),
    HEALTH_PORT: z.coerce.number().int().min(0).max(65535).default(8789),
    POLL_INTERVAL_MS: z.coerce.number().int().min(100).default(2000),
  })
  .refine((value) => value.MESSAGE_INTERPRETATION_ENABLED !== 'true' || Boolean(value.GEMINI_API_KEY), {
    path: ['GEMINI_API_KEY'],
    message: 'GEMINI_API_KEY is required when message interpretation is enabled',
  })
  .refine((value) => Boolean(value.SUPABASE_SECRET_KEY || value.SUPABASE_SERVICE_ROLE_KEY), {
    path: ['SUPABASE_SECRET_KEY'],
    message: 'SUPABASE_SECRET_KEY or legacy SUPABASE_SERVICE_ROLE_KEY is required',
  });

export interface WorkerConfig {
  supabaseUrl: string;
  supabaseServiceRoleKey: string;
  mode: WhatsAppMode;
  allowRealSend: boolean;
  whatsappGroupJid: string | null;
  whatsappGroupName: string | null;
  whatsappTestGroupName: string | null;
  whatsappTestGroupJid: string | null;
  whatsappAuthDir: string;
  ocrMode: 'internal' | 'service' | 'gemini';
  ocrServiceUrl: string;
  geminiApiKey: string | null;
  geminiModel: string;
  interpretationModel: string;
  interpretationEnabled: boolean;
  simulatorEnabled: boolean;
  simulatorPort: number;
  simulatorToken: string | null;
  healthHost: string;
  healthPort: number;
  pollIntervalMs: number;
}

export function loadConfig(env: Record<string, string | undefined> = process.env): WorkerConfig {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    const missing = [
      ...(!env.SUPABASE_URL ? ['SUPABASE_URL'] : []),
      ...(!env.SUPABASE_SECRET_KEY && !env.SUPABASE_SERVICE_ROLE_KEY
        ? ['SUPABASE_SECRET_KEY or SUPABASE_SERVICE_ROLE_KEY']
        : []),
    ];
    const hint =
      missing.length > 0
        ? ' (variáveis ausentes: rode `npm run setup:local` com o Supabase local em execução para gerar apps/whatsapp-worker/.env)'
        : '';
    throw new Error(`config_invalid: ${details}${hint}`);
  }
  const value = parsed.data;
  const simulatorRequested =
    value.SIMULATOR_ENABLED === undefined
      ? value.WHATSAPP_MODE === 'simulation'
      : value.SIMULATOR_ENABLED === 'true';
  return {
    supabaseUrl: value.SUPABASE_URL,
    supabaseServiceRoleKey: value.SUPABASE_SECRET_KEY ?? value.SUPABASE_SERVICE_ROLE_KEY!,
    mode: value.WHATSAPP_MODE,
    allowRealSend: value.WHATSAPP_ALLOW_REAL_SEND === 'true',
    whatsappGroupJid: value.WHATSAPP_GROUP_JID ?? null,
    whatsappGroupName: value.WHATSAPP_GROUP_NAME ?? null,
    whatsappTestGroupName: value.WHATSAPP_TEST_GROUP_NAME ?? null,
    whatsappTestGroupJid: value.WHATSAPP_TEST_GROUP_JID ?? null,
    whatsappAuthDir: value.WHATSAPP_AUTH_DIR,
    ocrMode: value.OCR_MODE,
    ocrServiceUrl: value.OCR_SERVICE_URL,
    geminiApiKey: value.GEMINI_API_KEY ?? null,
    geminiModel: value.GEMINI_MODEL,
    interpretationModel: value.GEMINI_INTERPRETATION_MODEL,
    interpretationEnabled: value.MESSAGE_INTERPRETATION_ENABLED === 'true',
    simulatorEnabled: value.WHATSAPP_MODE === 'simulation' && simulatorRequested,
    simulatorPort: value.SIMULATOR_PORT,
    simulatorToken: value.SIMULATOR_TOKEN ?? null,
    healthHost: value.HEALTH_HOST,
    healthPort: value.HEALTH_PORT,
    pollIntervalMs: value.POLL_INTERVAL_MS,
  };
}
