import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { WalletQueue } from '@/modules/wallet/queue.js';

describe('WalletQueue', () => {
  let queue: WalletQueue;

  beforeEach(() => {
    vi.useFakeTimers();
    queue = new WalletQueue();
  });

  afterEach(() => {
    queue.clear();
    vi.useRealTimers();
  });

  it('enqueues and executes a job successfully', async () => {
    const handler = vi.fn().mockResolvedValue(undefined);
    queue.registerHandler('update_card_object', handler);

    const job = await queue.enqueue('update_card_object', {
      businessId: 'biz-1',
      cardId: 'card-1',
    });

    expect(job.status).toBe('pending');
    expect(job.attempts).toBe(0);

    // Fast-forward initial setTimeout
    await vi.advanceTimersByTimeAsync(10);

    expect(handler).toHaveBeenCalledWith({
      businessId: 'biz-1',
      cardId: 'card-1',
    });
    expect(job.status).toBe('completed');
    expect(job.attempts).toBe(1);
    expect(queue.getCompletedJobs()).toHaveLength(1);
  });

  it('retries failed jobs with exponential backoff up to maxAttempts', async () => {
    let callCount = 0;
    const failingHandler = vi.fn().mockImplementation(async () => {
      callCount++;
      if (callCount < 3) {
        throw new Error('Transient network error');
      }
    });

    queue.registerHandler('update_card_object', failingHandler);

    const job = await queue.enqueue(
      'update_card_object',
      { cardId: 'c-1' },
      { maxAttempts: 3, backoffMs: 100 },
    );

    // 1st attempt: runs immediately (delay 0)
    await vi.advanceTimersByTimeAsync(10);
    expect(job.attempts).toBe(1);
    expect(job.status).toBe('pending');
    expect(job.lastError).toBe('Transient network error');

    // 2nd attempt: backoff 100 * 2^0 = 100ms
    await vi.advanceTimersByTimeAsync(110);
    expect(job.attempts).toBe(2);
    expect(job.status).toBe('pending');

    // 3rd attempt: backoff 100 * 2^1 = 200ms -> succeeds
    await vi.advanceTimersByTimeAsync(210);
    expect(job.attempts).toBe(3);
    expect(job.status).toBe('completed');
  });

  it('marks job as failed when max attempts are exceeded', async () => {
    const alwaysFails = vi.fn().mockRejectedValue(new Error('Fatal API error'));
    queue.registerHandler('update_card_object', alwaysFails);

    const job = await queue.enqueue(
      'update_card_object',
      { cardId: 'c-fatal' },
      { maxAttempts: 2, backoffMs: 50 },
    );

    // 1st attempt
    await vi.advanceTimersByTimeAsync(10);
    expect(job.attempts).toBe(1);
    expect(job.status).toBe('pending');

    // 2nd attempt -> fails permanently
    await vi.advanceTimersByTimeAsync(60);
    expect(job.attempts).toBe(2);
    expect(job.status).toBe('failed');
    expect(job.lastError).toBe('Fatal API error');
    expect(queue.getFailedJobs()).toHaveLength(1);
  });

  it('fails immediately if no handler is registered for the job type', async () => {
    const job = await queue.enqueue('update_business_classes', { businessId: 'biz-1' });

    await vi.advanceTimersByTimeAsync(10);

    expect(job.status).toBe('failed');
    expect(job.lastError).toContain('No handler registered');
  });
});
