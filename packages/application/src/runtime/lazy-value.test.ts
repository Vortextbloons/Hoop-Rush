import { describe, expect, test } from 'bun:test';
import { errorMessage } from './error-message.ts';
import { LazyAsyncValue } from './lazy-value.ts';

describe('LazyAsyncValue', () => {
  test('shares one in-flight load and caches the resolved value', async () => {
    let loads = 0;
    const pending: { resolve: ((value: string) => void) | null } = { resolve: null };
    const lazy = new LazyAsyncValue<string>(() => {
      loads += 1;
      return new Promise<string>((resolve) => {
        pending.resolve = resolve;
      });
    });

    expect(lazy.peek()).toBeNull();
    const first = lazy.get();
    const second = lazy.get();
    expect(loads).toBe(1);

    if (pending.resolve === null) throw new Error('loader did not start');
    pending.resolve('ready');
    await expect(first).resolves.toBe('ready');
    await expect(second).resolves.toBe('ready');
    expect(lazy.peek()).toBe('ready');

    await expect(lazy.get()).resolves.toBe('ready');
    expect(loads).toBe(1);
  });

  test('retries when the loader throws before returning a promise', async () => {
    let attempts = 0;
    const lazy = new LazyAsyncValue(() => {
      if (++attempts === 1) throw new Error('asset unavailable');
      return Promise.resolve('ready');
    });
    await expect(lazy.get()).rejects.toThrow('asset unavailable');
    await expect(lazy.get()).resolves.toBe('ready');
  });

  test('forgets a rejected load so the next get retries', async () => {
    let attempts = 0;
    const lazy = new LazyAsyncValue<string>(() => {
      attempts += 1;
      return attempts === 1
        ? Promise.reject(new Error('asset fetch failed'))
        : Promise.resolve('recovered');
    });

    await expect(lazy.get()).rejects.toThrow('asset fetch failed');
    expect(lazy.peek()).toBeNull();
    await expect(lazy.get()).resolves.toBe('recovered');
    expect(attempts).toBe(2);
  });
});

describe('errorMessage', () => {
  test('uses the Error message and falls back for unknown values', () => {
    expect(errorMessage(new Error('boom'), 'fallback')).toBe('boom');
    expect(errorMessage('nope', 'fallback')).toBe('fallback');
    expect(errorMessage(undefined, 'fallback')).toBe('fallback');
  });
});
