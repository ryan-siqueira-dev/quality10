import { describe, expect, it } from 'vitest';
import {
  decideIngest,
  extractWaBody,
  extractWaKind,
  extractWaQuotedId,
  makeShouldIgnoreJid,
} from '../src/wa-message.js';

const TESTEE = '120363411545082328@g.us';

describe('decideIngest', () => {
  it('ingere mensagens normais do grupo alvo', () => {
    expect(decideIngest({ fromMe: false, chatJid: TESTEE, kind: 'image' }, TESTEE)).toEqual({
      ingest: true,
      reason: 'ok',
    });
    expect(decideIngest({ fromMe: false, chatJid: TESTEE, kind: 'text' }, TESTEE)).toEqual({
      ingest: true,
      reason: 'ok',
    });
  });

  it('ingere imagens enviadas pela própria conta (fromMe) no grupo alvo', () => {
    expect(decideIngest({ fromMe: true, chatJid: TESTEE, kind: 'image' }, TESTEE)).toEqual({
      ingest: true,
      reason: 'from_me_image',
    });
  });

  it('ingere textos da própria conta quando a interpretação está ativa', () => {
    expect(decideIngest({ fromMe: true, chatJid: TESTEE, kind: 'text', allowOwnText: true }, TESTEE)).toEqual({ ingest: true, reason: 'from_me_text_ai' });
  });

  it('descarta textos fromMe (respostas "Pronto" do bot)', () => {
    expect(decideIngest({ fromMe: true, chatJid: TESTEE, kind: 'text' }, TESTEE)).toEqual({
      ingest: false,
      reason: 'from_me_text',
    });
  });

  it('descarta mensagens de outros grupos', () => {
    expect(
      decideIngest({ fromMe: false, chatJid: '120363291617130002@g.us', kind: 'image' }, TESTEE),
    ).toEqual({ ingest: false, reason: 'other_group' });
    expect(
      decideIngest({ fromMe: true, chatJid: '120363291617130002@g.us', kind: 'image' }, TESTEE),
    ).toEqual({ ingest: false, reason: 'other_group' });
  });

  it('descarta mensagens sem chatJid', () => {
    expect(decideIngest({ fromMe: false, chatJid: null, kind: 'image' }, TESTEE)).toEqual({
      ingest: false,
      reason: 'no_chat',
    });
  });

  it('sem grupo configurado, mantém o filtro original de fromMe texto', () => {
    expect(decideIngest({ fromMe: true, chatJid: 'qualquer@g.us', kind: 'text' }, null)).toEqual({
      ingest: false,
      reason: 'from_me_text',
    });
    expect(decideIngest({ fromMe: false, chatJid: 'qualquer@g.us', kind: 'image' }, null)).toEqual({
      ingest: true,
      reason: 'ok',
    });
  });
});

describe('makeShouldIgnoreJid', () => {
  it('mantém só o grupo alvo e descarta os demais', () => {
    const shouldIgnore = makeShouldIgnoreJid(TESTEE);
    expect(shouldIgnore(TESTEE)).toBe(false); // grupo alvo: não ignora
    expect(shouldIgnore('120363291617130002@g.us')).toBe(true); // outro grupo
    expect(shouldIgnore('554799210700@s.whatsapp.net')).toBe(false); // sincronização
    expect(shouldIgnore('123456@lid')).toBe(false);
  });

  it('sem grupo configurado, não ignora nada', () => {
    const shouldIgnore = makeShouldIgnoreJid(null);
    expect(shouldIgnore(TESTEE)).toBe(false);
    expect(shouldIgnore('qualquer@g.us')).toBe(false);
    expect(shouldIgnore('554799210700@s.whatsapp.net')).toBe(false);
  });
});

describe('extractWaBody', () => {
  it('lê a legenda da imagem mesmo com conversation vazia (default do proto)', () => {
    const body = extractWaBody({
      message: { conversation: '', imageMessage: { caption: 'Entrega 16 00' } },
    });
    expect(body).toBe('Entrega 16 00');
  });

  it('retorna null quando a imagem não tem legenda', () => {
    expect(
      extractWaBody({ message: { conversation: '', imageMessage: { caption: '' } } }),
    ).toBeNull();
    expect(extractWaBody({ message: { imageMessage: {} } })).toBeNull();
    expect(extractWaBody({ message: {} })).toBeNull();
    expect(extractWaBody({ message: null })).toBeNull();
    expect(extractWaBody({})).toBeNull();
  });

  it('lê texto simples e extendedTextMessage', () => {
    expect(extractWaBody({ message: { conversation: 'Opa' } })).toBe('Opa');
    expect(
      extractWaBody({
        message: { conversation: '', extendedTextMessage: { text: 'entrega 11:30' } },
      }),
    ).toBe('entrega 11:30');
  });

  it('prefere conversation quando tem conteúdo', () => {
    expect(
      extractWaBody({
        message: {
          conversation: 'texto',
          extendedTextMessage: { text: 'outro' },
          imageMessage: { caption: 'legenda' },
        },
      }),
    ).toBe('texto');
  });

  it('pula strings vazias em qualquer campo', () => {
    expect(
      extractWaBody({
        message: {
          conversation: '',
          extendedTextMessage: { text: '' },
          imageMessage: { caption: '  Entrega 15 00' },
        },
      }),
    ).toBe('  Entrega 15 00');
  });
});

describe('extractWaKind', () => {
  it('classifica imagem, texto e outros', () => {
    expect(extractWaKind({ message: { conversation: '', imageMessage: { caption: 'x' } } })).toBe(
      'image',
    );
    expect(extractWaKind({ message: { conversation: 'Opa' } })).toBe('text');
    expect(
      extractWaKind({ message: { conversation: '', extendedTextMessage: { text: 'oi' } } }),
    ).toBe('text');
    expect(extractWaKind({ message: { conversation: '' } })).toBe('other');
    expect(extractWaKind({ message: { stickerMessage: {} } } as never)).toBe('other');
    expect(extractWaKind({ message: null })).toBe('other');
  });
});

describe('mensagem citada', () => {
  it('extrai a citação de texto e de legenda de imagem', () => {
    expect(extractWaQuotedId({ message: { extendedTextMessage: { text: 'Pronto', contextInfo: { stanzaId: 'text-id' } } } })).toBe('text-id');
    expect(extractWaQuotedId({ message: { imageMessage: { caption: 'foto', contextInfo: { stanzaId: 'image-id' } } } })).toBe('image-id');
    expect(extractWaQuotedId({ message: {} })).toBeNull();
  });
});

describe('dois grupos autorizados', () => {
  it('aceita ambos os grupos e rejeita outros grupos e conversas privadas', () => {
    const groups = ['main@g.us', 'test@g.us'];
    expect(decideIngest({ fromMe: false, chatJid: 'main@g.us', kind: 'text' }, groups).ingest).toBe(true);
    expect(decideIngest({ fromMe: false, chatJid: 'test@g.us', kind: 'image' }, groups).ingest).toBe(true);
    expect(decideIngest({ fromMe: false, chatJid: 'other@g.us', kind: 'image' }, groups).ingest).toBe(false);
    expect(decideIngest({ fromMe: false, chatJid: 'private@s.whatsapp.net', kind: 'text' }, groups).ingest).toBe(false);
    const ignore = makeShouldIgnoreJid(groups);
    expect(ignore('main@g.us')).toBe(false);
    expect(ignore('test@g.us')).toBe(false);
    expect(ignore('other@g.us')).toBe(true);
    expect(ignore('private@s.whatsapp.net')).toBe(false);
  });
});
