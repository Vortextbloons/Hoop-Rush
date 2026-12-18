import { SaveLoadError } from '@hoop-rush/persistence';
import { errorMessageOf } from '#lib/errors.js';

export type HoopLegacyRetryKind =
  | 'load'
  | 'create'
  | 'career'
  | 'sign'
  | 'freeAgency'
  | 'season'
  | 'next'
  | 'decline'
  | 'unsignedRecovery'
  | 'decision'
  | 'watch'
  | 'auditionStart'
  | 'auditionReview'
  | 'position'
  | 'offseason'
  | 'capBreakers'
  | 'playstyle';

export type HoopLegacyBusyChannel =
  | 'main'
  | 'freeAgency'
  | 'offseason'
  | 'unsignedRecovery'
  | 'capBreakers'
  | 'playstyle'
  | 'history';

export type HoopLegacyErrorChannel =
  | 'setup'
  | 'builder'
  | 'draft'
  | 'audition'
  | 'position'
  | 'offseason'
  | 'freeAgency'
  | 'unsignedRecovery'
  | 'capBreakers'
  | 'playstyle'
  | 'action'
  | 'history';

export type HoopLegacyErrorPolicy = 'save-aware' | 'always-recoverable';

export interface HoopLegacyControllerError {
  readonly message: string;
  readonly recoverable: boolean;
}

export function hoopLegacyControllerErrorOf(
  error: unknown,
  policy: HoopLegacyErrorPolicy = 'save-aware',
): HoopLegacyControllerError {
  return {
    message: errorMessageOf(error),
    recoverable: policy === 'always-recoverable' || !(error instanceof SaveLoadError),
  };
}

export interface HoopLegacyTask<Result> {
  readonly isDisposed: () => boolean;
  readonly execute: () => Promise<Result>;
  readonly onResult: (result: Result) => Promise<void> | void;
  readonly onError: (error: unknown) => void;
  readonly onFinish: () => void;
}

/**
 * Runs one controller task with the shared disposal-safe success/error/finally
 * envelope. The caller owns the outcome branch and state transitions.
 */
export async function runHoopLegacyTask<Result>(task: HoopLegacyTask<Result>): Promise<void> {
  try {
    const result = await task.execute();
    if (task.isDisposed()) return;
    await task.onResult(result);
  } catch (error) {
    if (!task.isDisposed()) task.onError(error);
  } finally {
    if (!task.isDisposed()) task.onFinish();
  }
}
