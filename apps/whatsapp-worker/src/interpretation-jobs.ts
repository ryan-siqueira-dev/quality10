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
    const result = parseInterpretation(await interpret(input));
    const allowed = [input.message.key, ...input.context.map((item) => item.key)];
    if (result.vehicles.some((proposal) => !validateProposalSources(proposal.sourceMessageKeys, input.message.key, allowed))) {
      throw new Error('invalid_message_sources');
    }
    await repository.complete(job.id, job.attempts, result);
  } catch (error) {
    await repository.retry(job.id, job.attempts, error instanceof Error ? error.message.slice(0, 300) : 'interpretation_failed');
  }
}
