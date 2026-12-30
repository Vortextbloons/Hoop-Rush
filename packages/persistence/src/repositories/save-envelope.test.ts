import { describe, expect, test } from 'bun:test';
import {
  assertExpectedRevision,
  assertOutcomeIdentity,
  assertOutcomeRevisions,
  settledAdvanceResult,
  type OutcomeReceiptShape,
} from './save-envelope.ts';

const fail = (message: string): Error => new Error(message);

const accepted: OutcomeReceiptShape = {
  commandId: 'cmd-1',
  runId: 'run-1',
  status: 'accepted',
  revisionBefore: 2,
  revisionAfter: 3,
};

const messages = {
  envelope: 'envelope mismatch',
  stateRun: 'state run mismatch',
  acceptedAdvance: 'accepted must advance',
  acceptedState: 'accepted state mismatch',
  rejected: 'rejected must not change',
  rejectedState: 'rejected state mismatch',
};

describe('assertExpectedRevision', () => {
  test('accepts a matching expectation and rejects a drifted one', () => {
    expect(() =>
      assertExpectedRevision({ expectedRevision: 2, revisionBefore: 2, fail }),
    ).not.toThrow();
    expect(() => assertExpectedRevision({ expectedRevision: 3, revisionBefore: 2, fail })).toThrow(
      'commit expected revision does not match the outcome receipt',
    );
  });
});

describe('assertOutcomeIdentity', () => {
  test('accepts a matching envelope and state run', () => {
    expect(() =>
      assertOutcomeIdentity({
        result: accepted,
        commandId: 'cmd-1',
        commandRunId: 'run-1',
        stateRunId: 'run-1',
        messages,
        fail,
      }),
    ).not.toThrow();
  });

  test('rejects a reused command id or foreign state run', () => {
    expect(() =>
      assertOutcomeIdentity({
        result: accepted,
        commandId: 'cmd-other',
        commandRunId: 'run-1',
        stateRunId: 'run-1',
        messages,
        fail,
      }),
    ).toThrow('envelope mismatch');
    expect(() =>
      assertOutcomeIdentity({
        result: accepted,
        commandId: 'cmd-1',
        commandRunId: 'run-1',
        stateRunId: 'run-2',
        messages,
        fail,
      }),
    ).toThrow('state run mismatch');
  });

  test('skips the envelope check when the commit carries no command', () => {
    expect(() =>
      assertOutcomeIdentity({
        result: accepted,
        commandId: null,
        commandRunId: null,
        stateRunId: 'run-1',
        messages,
        fail,
      }),
    ).not.toThrow();
  });
});

describe('assertOutcomeRevisions', () => {
  test('accepted receipts must advance and land the state on the new revision', () => {
    expect(assertOutcomeRevisions({ result: accepted, stateRevision: 3, messages, fail })).toBe(
      true,
    );
    expect(() =>
      assertOutcomeRevisions({
        result: { ...accepted, revisionAfter: 2 },
        stateRevision: 3,
        messages,
        fail,
      }),
    ).toThrow('accepted must advance');
    expect(() =>
      assertOutcomeRevisions({ result: accepted, stateRevision: 2, messages, fail }),
    ).toThrow('accepted state mismatch');
  });

  test('rejected receipts must not change the revision or the state', () => {
    const rejected: OutcomeReceiptShape = { ...accepted, status: 'rejected', revisionAfter: 2 };
    expect(assertOutcomeRevisions({ result: rejected, stateRevision: 2, messages, fail })).toBe(
      false,
    );
    expect(() =>
      assertOutcomeRevisions({
        result: { ...rejected, revisionAfter: 3 },
        stateRevision: 2,
        messages,
        fail,
      }),
    ).toThrow('rejected must not change');
    expect(() =>
      assertOutcomeRevisions({ result: rejected, stateRevision: 3, messages, fail }),
    ).toThrow('rejected state mismatch');
  });

  test('settledAdvanceResult replays, conflicts, and defers new/stale decisions', () => {
    const onConflict = (): Error => new Error('conflict!');
    expect(settledAdvanceResult({ kind: 'replayed', result: 'done' }, onConflict)).toBe('done');
    expect(() => settledAdvanceResult({ kind: 'conflict' }, onConflict)).toThrow('conflict!');
    expect(settledAdvanceResult({ kind: 'new' }, onConflict)).toBeNull();
    expect(
      settledAdvanceResult({ kind: 'stale', expectedHead: 1, currentHead: 2 }, onConflict),
    ).toBeNull();
  });

  test('falls back to the rejected message when no state message is supplied', () => {
    const rejected: OutcomeReceiptShape = { ...accepted, status: 'rejected', revisionAfter: 2 };
    expect(() =>
      assertOutcomeRevisions({
        result: rejected,
        stateRevision: 3,
        messages: { ...messages, rejectedState: undefined },
        fail,
      }),
    ).toThrow('rejected must not change');
  });
});
