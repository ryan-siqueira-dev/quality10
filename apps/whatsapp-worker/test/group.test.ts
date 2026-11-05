import { describe, expect, it } from 'vitest';
import { buildGroupTarget, isGroupBlocked, normalizeGroupName, resolveGroupByName } from '../src/group.js';

const GROUPS = [
  { jid: '111@g.us', subject: 'Lava-Car Centro' },
  { jid: '222@g.us', subject: 'OMODA LAVAÇÃO 🚗' },
  { jid: '333@g.us', subject: null },
];

describe('resolução do grupo pelo nome', () => {
  it('exige grupo resolvido para interpretação de mensagens', () => {
    expect(isGroupBlocked(buildGroupTarget({ mode: 'real', groupName: null, groupJid: null, settingsJid: null, interpretationEnabled: true }))).toBe(true);
    expect(buildGroupTarget({ mode: 'real', groupName: null, groupJid: null, settingsJid: '222@g.us', interpretationEnabled: true }).jid).toBe('222@g.us');
    expect(isGroupBlocked(buildGroupTarget({ mode: 'real', groupName: null, groupJid: 'private@s.whatsapp.net', settingsJid: null, interpretationEnabled: true }))).toBe(true);
  });
  it('ignora acentos, emojis, pontuação e caixa ao comparar nomes', () => {
    expect(normalizeGroupName('OMODA LAVAÇÃO 🚗')).toBe('OMODA LAVACAO');
    expect(normalizeGroupName('  omoda   lavacao! ')).toBe('OMODA LAVACAO');
  });

  it('encontra o grupo quando há exatamente uma correspondência', () => {
    expect(resolveGroupByName(GROUPS, 'OMODA LAVACAO')).toEqual({ status: 'found', jid: '222@g.us' });
  });

  it('não chuta quando o nome não existe ou se repete', () => {
    expect(resolveGroupByName(GROUPS, 'Outro grupo')).toEqual({ status: 'not_found' });
    expect(resolveGroupByName(GROUPS, '   ')).toEqual({ status: 'not_found' });
    const repeated = [...GROUPS, { jid: '444@g.us', subject: 'OMODA LAVACAO' }];
    expect(resolveGroupByName(repeated, 'OMODA LAVACAO')).toEqual({
      status: 'ambiguous',
      jids: ['222@g.us', '444@g.us'],
    });
  });

  it('bloqueia ingestão e envio enquanto o grupo configurado não foi resolvido', () => {
    expect(isGroupBlocked({ jid: null, nameRequired: true })).toBe(true);
    expect(isGroupBlocked({ jid: '222@g.us', nameRequired: true })).toBe(false);
    expect(isGroupBlocked({ jid: null, nameRequired: false })).toBe(false);
  });
});
