import { interpretOperationalMessage } from './operational-message.js';
import { parseInterpretation, validateProposalSources, type InterpretationInput, type MessageInterpretation } from './message-interpretation.js';

export interface InterpretationJob { id: string; messageId: string; attempts: number }
export interface InterpretationJobRepository {
  load(messageId: string): Promise<InterpretationInput>;
  complete(jobId: string, attempts: number, result: MessageInterpretation): Promise<void>;
  retry(jobId: string, attempts: number, error: string): Promise<void>;
}

export async function processInterpretationJob(
  repository: InterpretationJobRepository,
  job: InterpretationJob,
  interpret: (input: InterpretationInput) => Promise<MessageInterpretation>,
): Promise<void> {
  try {
    const input = await repository.load(job.messageId);
    const result = parseInterpretation(await interpretOperationalMessage(input, interpret));
    const allowed = [input.message.key, ...input.context.map((item) => item.key)];
    if (result.vehicles.some((proposal) => !validateProposalSources(proposal.sourceMessageKeys, input.message.key, allowed))) {
      throw new Error('invalid_message_sources');
    }
    await repository.complete(job.id, job.attempts, result);
  } catch (error) {
    await repository.retry(job.id, job.attempts, error instanceof Error ? error.message.slice(0, 300) : 'interpretation_failed');
  }
}

/** Claim at most one job per group on each poll so neither group starves. */
export async function processInterpretationGroups(
  repository: InterpretationJobRepository & { claim(chatJid: string): Promise<InterpretationJob | null> },
  chatJids: readonly string[],
  interpret: (input: InterpretationInput) => Promise<MessageInterpretation>,
): Promise<void> {
  const errors: unknown[] = [];
  for (const chatJid of chatJids) {
    try {
      const job = await repository.claim(chatJid);
      if (job) await processInterpretationJob(repository, job, interpret);
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length) throw errors[0];
}
