import { z } from 'zod';
import type { WhatsAppMode } from '@quality10/shared';

const emptyToUndefined = (value: unknown): unknown =>
  value === '' || value === undefined ? undefined : value;

const envSchema = z.object({
  SUPABASE_URL: z.string().url(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),
  WHATSAPP_MODE: z.enum(['simulation', 'real']).default('simulation'),
  WHATSAPP_ALLOW_REAL_SEND: z.enum(['true', 'false']).default('false'),
  WHATSAPP_GROUP_JID: z.preprocess(emptyToUndefined, z.string().trim().min(1).optional()),
  WHATSAPP_AUTH_DIR: z.string().trim().min(1).default('.wa-auth'),
  OCR_MODE: z.enum(['internal', 'service']).default('internal'),
  OCR_SERVICE_URL: z.string().url().default('http://127.0.0.1:8787'),
  SIMULATOR_ENABLED: z.enum(['true', 'false']).optional(),
  SIMULATOR_PORT: z.coerce.number().int().min(0).max(65535).default(8788),
  SIMULATOR_TOKEN: z.preprocess(emptyToUndefined, z.string().trim().min(8).optional()),
  POLL_INTERVAL_MS: z.coerce.number().int().min(100).default(2000),
});

export interface WorkerConfig {
  supabaseUrl: string;
  supabaseServiceRoleKey: string;
  mode: WhatsAppMode;
  allowRealSend: boolean;
  whatsappGroupJid: string | null;
  whatsappAuthDir: string;
  ocrMode: 'internal' | 'service';
  ocrServiceUrl: string;
  simulatorEnabled: boolean;
  simulatorPort: number;
  simulatorToken: string | null;
  pollIntervalMs: number;
}

export function loadConfig(env: Record<string, string | undefined> = process.env): WorkerConfig {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    const missing = ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'].filter((key) => !env[key]);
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
    supabaseServiceRoleKey: value.SUPABASE_SERVICE_ROLE_KEY,
    mode: value.WHATSAPP_MODE,
    allowRealSend: value.WHATSAPP_ALLOW_REAL_SEND === 'true',
    whatsappGroupJid: value.WHATSAPP_GROUP_JID ?? null,
    whatsappAuthDir: value.WHATSAPP_AUTH_DIR,
    ocrMode: value.OCR_MODE,
    ocrServiceUrl: value.OCR_SERVICE_URL,
    simulatorEnabled: value.WHATSAPP_MODE === 'simulation' && simulatorRequested,
    simulatorPort: value.SIMULATOR_PORT,
    simulatorToken: value.SIMULATOR_TOKEN ?? null,
    pollIntervalMs: value.POLL_INTERVAL_MS,
  };
}
