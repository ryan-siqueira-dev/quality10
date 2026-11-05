export interface GroupCandidate {
  jid: string;
  subject: string | null;
}

export type GroupResolution =
  | { status: 'found'; jid: string }
  | { status: 'not_found' }
  | { status: 'ambiguous'; jids: string[] };

/** Compara nomes de grupo ignorando acentos, pontuação, emojis e caixa. */
export function normalizeGroupName(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

/**
 * Localiza o grupo pelo nome. Só aceita correspondência única: nome ausente ou repetido
 * devolve erro para o worker não ingerir de um grupo errado.
 */
export function resolveGroupByName(groups: GroupCandidate[], name: string): GroupResolution {
  const wanted = normalizeGroupName(name);
  if (wanted.length === 0) return { status: 'not_found' };
  const matches = groups.filter(
    (group) => group.subject !== null && normalizeGroupName(group.subject) === wanted,
  );
  const [only] = matches;
  if (matches.length === 1 && only) return { status: 'found', jid: only.jid };
  if (matches.length === 0) return { status: 'not_found' };
  return { status: 'ambiguous', jids: matches.map((match) => match.jid) };
}

export interface GroupTarget {
  jid: string | null;
  /** Com nome configurado, o JID vem sempre da resolução na conexão; nunca de um valor antigo. */
  nameRequired: boolean;
}

/** Sem grupo resolvido não se ingere nem se envia nada. */
export function isGroupBlocked(target: GroupTarget): boolean {
  return target.nameRequired && target.jid === null;
}

/** Never send private chats to the interpretation service. */
export function buildGroupTarget(options: {
  mode: 'real' | 'simulation';
  groupName: string | null;
  groupJid: string | null;
  settingsJid: string | null;
  interpretationEnabled: boolean;
}): GroupTarget {
  const requiresName = options.mode === 'real' && options.groupName !== null;
  let jid = requiresName ? null : options.groupJid ?? options.settingsJid;
  if (options.mode === 'real' && options.interpretationEnabled && jid && !jid.endsWith('@g.us')) jid = null;
  return { jid, nameRequired: requiresName || (options.mode === 'real' && options.interpretationEnabled) };
}
