import { expect, test } from 'bun:test';
import { SaveLoadError } from '@hoop-rush/persistence';
import {
  hoopLegacyControllerErrorOf,
  runHoopLegacyTask,
} from './hoop-legacy-controller-lifecycle.ts';

test('runs result, error, and finish callbacks around one task in order', async () => {
  const events: string[] = [];
  await runHoopLegacyTask({
    isDisposed: () => false,
    execute: () => Promise.resolve('ok'),
    onResult: (result) => {
      events.push(`result:${result}`);
    },
    onError: (error) => {
      events.push(`error:${String(error)}`);
    },
    onFinish: () => {
      events.push('finish');
    },
  });
  expect(events).toEqual(['result:ok', 'finish']);

  const thrown = new Error('execute failed');
  events.length = 0;
  await runHoopLegacyTask({
    isDisposed: () => false,
    execute: (): Promise<string> => Promise.reject(thrown),
    onResult: () => {
      events.push('result');
    },
    onError: (error) => {
      events.push(error === thrown ? 'same-error' : 'other-error');
    },
    onFinish: () => {
      events.push('finish');
    },
  });
  expect(events).toEqual(['same-error', 'finish']);

  const resultFailure = new Error('result failed');
  events.length = 0;
  await runHoopLegacyTask({
    isDisposed: () => false,
    execute: () => Promise.resolve('ok'),
    onResult: () => {
      events.push('result');
      throw resultFailure;
    },
    onError: (error) => {
      events.push(error === resultFailure ? 'same-error' : 'other-error');
    },
    onFinish: () => {
      events.push('finish');
    },
  });
  expect(events).toEqual(['result', 'same-error', 'finish']);
});

test('skips callbacks and finish when disposed during a task', async () => {
  const events: string[] = [];
  let disposed = false;
  await runHoopLegacyTask({
    isDisposed: () => disposed,
    execute: () => {
      disposed = true;
      return Promise.resolve('ok');
    },
    onResult: () => {
      events.push('result');
    },
    onError: () => {
      events.push('error');
    },
    onFinish: () => {
      events.push('finish');
    },
  });
  expect(events).toEqual([]);

  disposed = false;
  await runHoopLegacyTask({
    isDisposed: () => disposed,
    execute: () => Promise.resolve('ok'),
    onResult: () => {
      disposed = true;
      throw new Error('late failure');
    },
    onError: () => {
      events.push('error');
    },
    onFinish: () => {
      events.push('finish');
    },
  });
  expect(events).toEqual([]);
});

test('maps save load failures to non-recoverable errors unless forced recoverable', () => {
  const saveError = new SaveLoadError('unsupported', ['old schema']);
  expect(hoopLegacyControllerErrorOf(saveError)).toEqual({
    message: saveError.message,
    recoverable: false,
  });
  expect(hoopLegacyControllerErrorOf(saveError, 'always-recoverable')).toEqual({
    message: saveError.message,
    recoverable: true,
  });
  expect(hoopLegacyControllerErrorOf(new Error('network lost'))).toEqual({
    message: 'network lost',
    recoverable: true,
  });
});
