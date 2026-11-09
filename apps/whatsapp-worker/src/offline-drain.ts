import type { Logger } from './logger.js';

/** Baileys requests one offline batch at preview; large backlogs need more.
 * Request only after idle delivery, never on every stanza, and bound retries.
 * https://github.com/WhiskeySockets/Baileys/issues/2810
 */
export function createOfflineDrain(sendBatch: () => Promise<void>, logger: Logger) {
  let active = false;
  let stopped = false;
  let sending = false;
  let requests = 0;
  let received = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function cancelTimer(): void {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  }

  function schedule(): void {
    cancelTimer();
    if (!active || stopped || sending) return;
    timer = setTimeout(() => { void request(); }, 5000);
  }

  async function request(): Promise<void> {
    timer = undefined;
    if (!active || stopped || sending) return;
    if (requests >= 50) {
      active = false;
      logger.warn('wa_offline_drain_stopped', { reason: 'request_limit', requests, received });
      return;
    }
    requests += 1;
    sending = true;
    try {
      await sendBatch();
      if (active && !stopped) logger.info('wa_offline_batch_requested', { requests, received });
    } catch {
      active = false;
      logger.warn('wa_offline_drain_stopped', { reason: 'send_failed', requests, received });
    } finally {
      sending = false;
      schedule();
    }
  }

  return {
    preview(): void {
      if (stopped || active) return;
      active = true;
      schedule();
    },
    activity(): void {
      if (!active || stopped) return;
      received += 1;
      schedule();
    },
    complete(): void {
      if (!active || stopped) return;
      active = false;
      cancelTimer();
      logger.info('wa_offline_drain_complete', { requests, received });
    },
    stop(): void {
      stopped = true;
      active = false;
      cancelTimer();
    },
  };
}
