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

it('mantém apenas grupos resolvidos na lista de recepção', async () => {
  const { allowedGroupJids } = await import('../src/group.js');
  expect(allowedGroupJids({ jid: 'main@g.us', nameRequired: true, testJid: 'test@g.us' })).toEqual(['main@g.us', 'test@g.us']);
  expect(allowedGroupJids({ jid: null, nameRequired: true, testJid: 'test@g.us' })).toEqual(['test@g.us']);
  expect(allowedGroupJids({ jid: 'main@g.us', nameRequired: true, testJid: 'main@g.us' })).toEqual(['main@g.us']);
});

it('suspende outbox enquanto qualquer grupo configurado por nome não estiver resolvido', async () => {
  const { isOutboxBlocked } = await import('../src/group.js');
  expect(isOutboxBlocked({ jid: null, nameRequired: true, testJid: 'test@g.us', testNameRequired: true })).toBe(true);
  expect(isOutboxBlocked({ jid: 'main@g.us', nameRequired: true, testJid: null, testNameRequired: true })).toBe(true);
  expect(isOutboxBlocked({ jid: 'main@g.us', nameRequired: true, testJid: 'test@g.us', testNameRequired: true })).toBe(false);
});

it('impede associação por identidade entre grupos distintos', async () => {
  const { MemoryDb } = await import('./helpers/memory-db.js');
  const { filterIdentityCandidatesByGroup } = await import('../src/identity.js');
  const db = new MemoryDb();
  const msg = await db.insertMessage({ messageKey: 'origem', messageId: 'id', chatJid: 'main@g.us', senderId: null, senderName: null, messageTs: new Date(), kind: 'text', body: null, mediaPath: null, quotedMessageKey: null, extractedDeliveryTime: null });
  const id = await db.insertVehicle({ plate: 'ABC1D23', plateRaw: null, plateStatus: 'confirmed', photoMessageId: null, photoPath: null, employeeId: null, employeeName: null, receivedAt: new Date(), predictedDeliveryAt: null, originalMessageKey: 'origem', ocrConfidence: null, whatsappSendStatus: null, needsReview: false });
  await db.insertVehicleMessage(id, msg.id, 'related');
  const candidate = await db.findVehicleById(id);
  if (!candidate) throw new Error('missing vehicle');
  expect(await filterIdentityCandidatesByGroup(db, [candidate], 'main@g.us')).toHaveLength(1);
  expect(await filterIdentityCandidatesByGroup(db, [candidate], 'test@g.us')).toHaveLength(0);
  expect(await filterIdentityCandidatesByGroup(db, [candidate], null)).toHaveLength(0);
});
