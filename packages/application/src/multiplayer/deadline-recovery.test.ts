import { describe, expect, it } from 'bun:test';
import { DeadlineRecovery } from './deadline-recovery.ts';

describe('DeadlineRecovery', () => {
  it('commits, resolves, and syncs once per cursor', async () => {
    const recovery = new DeadlineRecovery();
    const calls: string[] = [];
    const input = {
      cursor: 't0',
      current: () => true,
      now: () => 0,
      retryMs: 100,
      commit: () => {
        calls.push('commit');
        return Promise.resolve();
      },
      resolveTimeout: () => {
        calls.push('resolve');
        return Promise.resolve({ accepted: true });
      },
      sync: () => {
        calls.push('sync');
        return Promise.resolve();
      },
    };

    await recovery.resolve(input);
    await recovery.resolve(input);

    expect(calls).toEqual(['commit', 'resolve', 'sync']);
    expect(recovery.due('t0', 1_000)).toBe(false);
    expect(recovery.due('t1', 1_000)).toBe(true);
  });

  it('retries the same cursor after a null or failed timeout resolution', async () => {
    const recovery = new DeadlineRecovery();
    let now = 0;
    let attempt = 0;
    let syncs = 0;
    const input = {
      cursor: 't0',
      current: () => true,
      now: () => now,
      retryMs: 100,
      commit: () => Promise.resolve(),
      resolveTimeout: () => {
        attempt += 1;
        if (attempt === 1) return Promise.resolve(null);
        if (attempt === 2) return Promise.reject(new Error('offline'));
        return Promise.resolve({ accepted: true });
      },
      sync: () => {
        syncs += 1;
        return Promise.resolve();
      },
    };

    await recovery.resolve(input);
    expect(recovery.due('t0', 0)).toBe(false);
    expect(recovery.due('t0', 100)).toBe(true);
    expect(syncs).toBe(1);

    now = 100;
    await recovery.resolve(input);
    expect(recovery.due('t0', 100)).toBe(false);
    expect(recovery.due('t0', 200)).toBe(true);
    expect(syncs).toBe(1);

    now = 200;
    await recovery.resolve(input);
    expect(attempt).toBe(3);
    expect(syncs).toBe(2);
    expect(recovery.due('t0', 1_000)).toBe(false);
  });

  it('drops an in-flight recovery when the owner becomes stale', async () => {
    const recovery = new DeadlineRecovery();
    let current = true;
    let resolve!: (value: unknown) => void;
    const commit = new Promise((yes) => {
      resolve = yes;
    });
    let resolved = 0;
    let synced = 0;
    const pending = recovery.resolve({
      cursor: 't0',
      current: () => current,
      now: () => 0,
      retryMs: 100,
      commit: () => commit,
      resolveTimeout: () => {
        resolved += 1;
        return Promise.resolve({ accepted: true });
      },
      sync: () => {
        synced += 1;
        return Promise.resolve();
      },
    });

    current = false;
    resolve(undefined);
    await pending;

    expect(resolved).toBe(0);
    expect(synced).toBe(0);
    expect(recovery.due('t0', 0)).toBe(true);
  });
});
