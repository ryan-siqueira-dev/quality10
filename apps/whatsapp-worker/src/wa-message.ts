import type { MessageKind } from '@quality10/shared';

export interface WaMessageContent {
  conversation?: string | null;
  extendedTextMessage?: { text?: string | null; contextInfo?: { stanzaId?: string | null } | null } | null;
  imageMessage?: { caption?: string | null; contextInfo?: { stanzaId?: string | null } | null } | null;
  videoMessage?: { caption?: string | null } | null;
}

export interface WaMessageLike {
  message?: WaMessageContent | null;
}

function firstNonEmpty(...values: Array<string | null | undefined>): string | null {
  for (const value of values) {
    if (value !== null && value !== undefined && value !== '') return value;
  }
  return null;
}

export function extractWaBody(message: WaMessageLike): string | null {
  const content = message.message;
  if (!content) return null;
  return firstNonEmpty(
    content.conversation,
    content.extendedTextMessage?.text,
    content.imageMessage?.caption,
    content.videoMessage?.caption,
  );
}

export function extractWaQuotedId(message: WaMessageLike): string | null {
  return firstNonEmpty(message.message?.extendedTextMessage?.contextInfo?.stanzaId, message.message?.imageMessage?.contextInfo?.stanzaId);
}

export function extractWaKind(message: WaMessageLike): MessageKind {
  const content = message.message;
  if (!content) return 'other';
  if (content.imageMessage) return 'image';
  if (firstNonEmpty(content.conversation) !== null || content.extendedTextMessage) return 'text';
  return 'other';
}

export type IngestSkipReason = 'no_chat' | 'other_group' | 'from_me_text';

export type IngestDecision =
  { ingest: true; reason: 'ok' | 'from_me_image' | 'from_me_text_ai' } | { ingest: false; reason: IngestSkipReason };

export interface IngestCandidate {
  fromMe: boolean;
  chatJid: string | null;
  kind: MessageKind;
  allowOwnText?: boolean;
}

export function decideIngest(
  message: IngestCandidate,
  targetGroupJid: string | readonly string[] | null,
): IngestDecision {
  if (!message.chatJid) return { ingest: false, reason: 'no_chat' };
  if (targetGroupJid && !(typeof targetGroupJid === 'string' ? [targetGroupJid] : targetGroupJid).includes(message.chatJid)) {
    return { ingest: false, reason: 'other_group' };
  }
  // A conta do worker (próprio usuário) pode mandar fotos de teste no grupo;
  // textos fromMe são as respostas "Pronto" do próprio bot e ficam de fora.
  if (message.fromMe && message.kind === 'text' && message.allowOwnText) {
    return { ingest: true, reason: 'from_me_text_ai' };
  }
  if (message.fromMe && message.kind !== 'image') {
    return { ingest: false, reason: 'from_me_text' };
  }
  return { ingest: true, reason: message.fromMe ? 'from_me_image' : 'ok' };
}

/**
 * Predicado para o hook `shouldIgnoreJid` do Baileys: descarta, já no socket,
 * outros grupos antes de baixar mídia. Eventos individuais permitem sincronizar a conta;
 * decideIngest impede que mensagens de outros chats sejam gravadas.
 */
export function makeShouldIgnoreJid(targetGroupJid: string | readonly string[] | null): (jid: string) => boolean {
  return (jid: string): boolean => {
    if (!targetGroupJid) return false;
    return jid.endsWith('@g.us') && !(typeof targetGroupJid === 'string' ? [targetGroupJid] : targetGroupJid).includes(jid);
  };
}
