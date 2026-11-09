import { afterEach, expect, it, vi } from 'vitest';
import { createOfflineDrain } from '../src/offline-drain.js';
import { silentLogger } from './helpers/logger.js';

afterEach(() => vi.useRealTimers());

it('requests subsequent offline batches after inactivity until completion', async () => {
  vi.useFakeTimers();
  const sendBatch = vi.fn(async () => {});
  const drain = createOfflineDrain(sendBatch, silentLogger);
  drain.preview();
  for (let i = 0; i < 100; i++) drain.activity();
  await vi.advanceTimersByTimeAsync(4999);
  expect(sendBatch).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(sendBatch).toHaveBeenCalledTimes(1);
  for (let i = 0; i < 100; i++) drain.activity();
  await vi.advanceTimersByTimeAsync(5000);
  expect(sendBatch).toHaveBeenCalledTimes(2);
  drain.complete();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(sendBatch).toHaveBeenCalledTimes(2);
});

it('does not request batches before preview or after disconnect', async () => {
  vi.useFakeTimers();
  const sendBatch = vi.fn(async () => {});
  const drain = createOfflineDrain(sendBatch, silentLogger);
  drain.activity();
  await vi.advanceTimersByTimeAsync(5000);
  expect(sendBatch).not.toHaveBeenCalled();
  drain.preview();
  drain.stop();
  drain.preview();
  drain.activity();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(sendBatch).not.toHaveBeenCalled();
});

it('caps requests and does not leak send errors or retry forever', async () => {
  vi.useFakeTimers();
  const warn = vi.fn();
  const logger = { ...silentLogger, warn };
  const capped = vi.fn(async () => {});
  const drain = createOfflineDrain(capped, logger);
  drain.preview();
  await vi.advanceTimersByTimeAsync(260_000);
  expect(capped).toHaveBeenCalledTimes(50);
  expect(warn).toHaveBeenCalledWith('wa_offline_drain_stopped', expect.objectContaining({ reason: 'request_limit' }));
  const failed = vi.fn(async () => { throw new Error('SECRET'); });
  const other = createOfflineDrain(failed, logger);
  other.preview();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(failed).toHaveBeenCalledTimes(1);
  expect(warn).toHaveBeenCalledWith('wa_offline_drain_stopped', expect.objectContaining({ reason: 'send_failed' }));
  expect(JSON.stringify(warn.mock.calls)).not.toContain('SECRET');
});

it('does not rearm after a pending send resolves on a closed connection', async () => {
  vi.useFakeTimers();
  let resolveSend!: () => void;
  const sendBatch = vi.fn(() => new Promise<void>(resolve => { resolveSend = resolve; }));
  const drain = createOfflineDrain(sendBatch, silentLogger);
  drain.preview();
  await vi.advanceTimersByTimeAsync(5000);
  drain.stop();
  resolveSend();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(sendBatch).toHaveBeenCalledTimes(1);
});
