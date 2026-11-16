import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import type { InterpretationInput, MessageInterpretation } from './message-interpretation.js';
import type { InterpretationJob, InterpretationJobRepository } from './interpretation-jobs.js';

const contextColumns = 'message_key,message_ts,body,quoted_message_key,sender_name,sender_id';
const contextRowSchema = z.object({ message_key: z.string(), message_ts: z.string(), body: z.string().nullable(), quoted_message_key: z.string().nullable(), sender_name: z.string().nullable(), sender_id: z.string().nullable() });
const rowSchema = contextRowSchema.extend({ chat_jid: z.string(), media_path: z.string().nullable(), kind: z.string() });
type MessageRow = z.infer<typeof contextRowSchema>;
export const mapInterpretationMessage = (row: MessageRow) => ({ key: row.message_key, body: row.body, quotedKey: row.quoted_message_key, timestamp: row.message_ts, senderName: row.sender_name, senderId: row.sender_id });
function check(error: { message: string } | null): void { if (error) throw new Error(error.message); }

export class SupabaseInterpretationRepository implements InterpretationJobRepository {
  constructor(private readonly db: SupabaseClient) {}
  async verifyReady(): Promise<void> {
    const { data, error } = await this.db.rpc('message_interpretation_ready');
    check(error);
    if (data !== true) throw new Error('message_interpretation_queue_unavailable');
  }
  async claim(chatJid: string): Promise<InterpretationJob | null> {
    const { data, error } = await this.db.rpc('claim_message_interpretation_job', { p_chat_jid: chatJid });
    check(error);
    const row = z.array(z.object({ id: z.string(), message_id: z.string(), attempts: z.number() })).parse(data)[0];
    return row ? { id: row.id, messageId: row.message_id, attempts: row.attempts } : null;
  }
  async load(messageId: string): Promise<InterpretationInput> {
    const { data, error } = await this.db.from('whatsapp_messages').select(`${contextColumns},chat_jid,media_path,kind`).eq('id', messageId).single();
    check(error);
    const row = rowSchema.parse(data);
    const [recentResult, settingsResult] = await Promise.all([
      this.db.from('whatsapp_messages').select(contextColumns).eq('chat_jid', row.chat_jid).lte('message_ts', row.message_ts).neq('id', messageId).order('message_ts', { ascending: false }).limit(20),
      this.db.from('business_settings').select('timezone').limit(1).single(),
    ]);
    check(recentResult.error); check(settingsResult.error);
    const context = z.array(contextRowSchema).parse(recentResult.data);
    if (row.quoted_message_key && !context.some((item) => item.message_key === row.quoted_message_key)) {
      const quote = await this.db.from('whatsapp_messages').select(contextColumns).eq('chat_jid', row.chat_jid).eq('message_key', row.quoted_message_key).maybeSingle();
      check(quote.error);
      if (quote.data) context.push(contextRowSchema.parse(quote.data));
    }
    const settings = z.object({ timezone: z.string() }).parse(settingsResult.data);
    const result: InterpretationInput = { message: mapInterpretationMessage(row), context: context.reverse().map(mapInterpretationMessage), timezone: settings.timezone };
    const path = row.media_path;
    if (row.kind === 'image' && path) {
      result.loadImage = async () => {
        const media = await this.db.storage.from('vehicle-photos').download(path);
        check(media.error);
        if (!media.data) throw new Error('image_not_found');
        return { mimeType: 'image/jpeg', data: Buffer.from(await media.data.arrayBuffer()).toString('base64') };
      };
    }
    return result;
  }
  async complete(jobId: string, attempts: number, result: MessageInterpretation): Promise<void> {
    const { error } = await this.db.rpc('finish_message_interpretation_job', { p_job_id: jobId, p_attempt: attempts, p_result: result });
    check(error);
  }
  async retry(jobId: string, attempts: number, errorText: string): Promise<void> {
    const { error } = await this.db.rpc('retry_message_interpretation_job', { p_job_id: jobId, p_attempt: attempts, p_error: errorText });
    check(error);
  }
}
export function createInterpretationRepository(url: string, key: string): SupabaseInterpretationRepository {
  return new SupabaseInterpretationRepository(createClient(url, key, { auth: { persistSession: false } }));
}
