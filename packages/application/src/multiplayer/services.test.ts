import { describe, expect, it, vi } from 'bun:test';
import { RoomLifecycle } from './room-lifecycle.ts';
import { SeriesCoordinator } from './series-coordinator.ts';
import { CommandRecovery, executeMultiplayerCommand } from './command-execution.ts';
import { CoalescedTask } from '../runtime/index.ts';

const roomId = '00000000-0000-4000-8000-000000000002';
const room2 = '00000000-0000-4000-8000-000000000003';
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
async function flush() {
  for (let i = 0; i < 12; i++) await Promise.resolve();
}
describe('room attachment lifecycle', () => {
  it('invalidates delayed work, cleans old subscriptions, and refuses work after disposal', () => {
    const lifecycle = new RoomLifecycle();
    const first = lifecycle.begin(roomId);
    const stop = vi.fn();
    lifecycle.track(first, stop);
    const second = lifecycle.begin(room2);
    expect(first.current()).toBe(false);
    expect(stop).toHaveBeenCalledTimes(1);
    const late = vi.fn();
    lifecycle.track(first, late);
    expect(late).toHaveBeenCalledTimes(1);
    lifecycle.connected(second);
    expect(lifecycle.getConnection()).toBe('connected');
    lifecycle.dispose();
    expect(second.current()).toBe(false);
    expect(lifecycle.begin(roomId).current()).toBe(false);
  });
  it('waits for queued refreshes and rejects without an unhandled trailing request', async () => {
    const pending = deferred<undefined>();
    const task = vi.fn().mockReturnValueOnce(pending.promise).mockResolvedValue(undefined);
    const coalesced = new CoalescedTask(task);
    const first = coalesced.request();
    const second = coalesced.request();
    await flush();
    expect(task).toHaveBeenCalledTimes(1);
    pending.resolve(undefined);
    await Promise.all([first, second]);
    expect(task).toHaveBeenCalledTimes(2);
  });
});

describe('series coordination', () => {
  it('preserves readiness timers, auto-start retries, and broadcast progress', () => {
    let now = 10_000;
    const series = new SeriesCoordinator(() => now, 5000);
    series.observe('preparing-game', null);
    expect(series.readyCountdown(false, 60_000)).toBe(60_000);
    now += 60_000;
    expect(series.shouldAutoStart(false, false, 60_000)).toBe(true);
    expect(series.shouldAutoStart(false, false, 60_000)).toBe(false);
    series.observe('broadcasting', 1);
    series.playback.begin(now, now, 1000);
    expect(series.playback.advance(1000, 1000, now).completed).toBe(true);
    expect(series.memberReady([{ participantId: 'p1', nextGameReady: 1 }], 'p1', 1)).toBe(true);
  });
  it('deduplicates jobs and discards simulation output after disposal', async () => {
    const series = new SeriesCoordinator(() => 0, 5000);
    let active = true;
    const pending = deferred<number>();
    const accept = vi.fn();
    const run = vi.fn(() => pending.promise);
    const first = series.runGame(1, () => active, run, accept);
    await series.runGame(1, () => active, run, accept);
    active = false;
    pending.resolve(42);
    await first;
    expect(run).toHaveBeenCalledTimes(1);
    expect(accept).not.toHaveBeenCalled();
  });
  it('deduplicates proposals and confirmations, verifies recorded peer facts, and retries only after the delay', async () => {
    let now = 10_000;
    const series = new SeriesCoordinator(() => now, 5000);
    const propose = vi.fn().mockResolvedValueOnce(false).mockResolvedValue(true);
    const confirm = vi.fn(() => Promise.resolve(true));
    const verification = vi.fn();
    const input = {
      gameNumber: 1,
      localDigest: 'a',
      ownProposal: 'a',
      peerProposal: 'a',
      current: () => true,
      propose,
      confirm,
      verification,
    };
    series.coordinate(input);
    await flush();
    series.coordinate(input);
    expect(propose).toHaveBeenCalledTimes(1);
    now += 5000;
    series.coordinate(input);
    await flush();
    series.coordinate(input);
    series.coordinate(input);
    await flush();
    expect(verification).toHaveBeenCalledWith(true, 'a');
    expect(confirm).not.toHaveBeenCalled();
    series.approve(1);
    series.coordinate(input);
    await flush();
    series.coordinate(input);
    await flush();
    expect(confirm).toHaveBeenCalledTimes(1);
  });
  it('proposes during broadcast, verifies matching results before playback, and confirms after approval', async () => {
    const now = 10_000;
    const series = new SeriesCoordinator(() => now, 5000);
    const propose = vi.fn(() => Promise.resolve(true));
    const confirm = vi.fn(
      (output: { gameNumber: number; resultDigest: string }, verified: boolean) => {
        void output;
        void verified;
        return Promise.resolve(true);
      },
    );
    const verification = vi.fn();
    const output = { gameNumber: 1, resultDigest: 'a' };
    series.coordinateGame({
      phase: 'broadcasting',
      busy: false,
      selfId: 'p1',
      output,
      proposals: {},
      current: () => true,
      propose,
      confirm,
      verification: (_output, verified, peerDigest) => {
        verification(verified, peerDigest);
      },
    });
    await flush();
    expect(propose).toHaveBeenCalledTimes(1);
    series.coordinate({
      gameNumber: 1,
      localDigest: 'a',
      ownProposal: 'a',
      peerProposal: 'a',
      current: () => true,
      propose: () => Promise.resolve(true),
      confirm: () => confirm(output, true),
      verification: (_verified, peerDigest) => {
        verification(true, peerDigest);
      },
    });
    await flush();
    expect(verification).toHaveBeenCalledWith(true, 'a');
    expect(confirm).not.toHaveBeenCalled();
    expect(series.awaitingContinue({ phase: 'game-results', gameNumber: 1 })).toBe(true);
    series.approve(1);
    expect(series.awaitingContinue({ phase: 'game-results', gameNumber: 1 })).toBe(false);
    series.coordinate({
      gameNumber: 1,
      localDigest: 'a',
      ownProposal: 'a',
      peerProposal: 'a',
      current: () => true,
      propose: () => Promise.resolve(true),
      confirm: () => confirm(output, true),
      verification: (_verified, peerDigest) => {
        verification(true, peerDigest);
      },
    });
    await flush();
    expect(confirm).toHaveBeenCalledTimes(1);
  });
  it('reports a mismatch immediately without waiting for playback or a result hold', async () => {
    const series = new SeriesCoordinator(() => 10_000, 5000);
    series.proposals.add(1);
    const confirm = vi.fn(() => Promise.resolve(true));
    const mismatch = vi.fn();
    const verification = vi.fn();
    series.coordinate({
      gameNumber: 1,
      localDigest: 'a',
      ownProposal: 'a',
      peerProposal: 'b',
      current: () => true,
      propose: () => Promise.resolve(true),
      confirm,
      mismatch,
      verification,
    });
    expect(verification).toHaveBeenCalledWith(false, 'b');
    await flush();
    expect(confirm).toHaveBeenCalledWith(false);
    expect(mismatch).toHaveBeenCalledTimes(1);
    expect(series.awaitingContinue({ phase: 'game-results', gameNumber: 1 })).toBe(false);
  });
});

describe('command execution', () => {
  it('uses one attempt by default and preserves the ID when recovering an uncertain response', async () => {
    const recovery = new CommandRecovery();
    const create = vi.fn().mockReturnValueOnce('command-1').mockReturnValueOnce('command-2');
    const payload = { kind: 'ready' };
    const submit = vi
      .fn<(command: { commandId: string }) => Promise<{ accepted: boolean }>>()
      .mockRejectedValueOnce(new Error('lost response'))
      .mockResolvedValueOnce({ accepted: true });
    const attempt = { submit, classify: () => 'accepted' as const };
    await expect(
      executeMultiplayerCommand({ commandId: recovery.id(payload, create) }, attempt),
    ).rejects.toThrow('lost response');
    await executeMultiplayerCommand({ commandId: recovery.id(payload, create) }, attempt);
    recovery.settled(payload);
    expect(submit.mock.calls.map(([c]) => c.commandId)).toEqual(['command-1', 'command-1']);
    expect(recovery.id(payload, create)).toBe('command-2');
  });
  it('rejects a retry policy that replaces a command ID', async () => {
    await expect(
      executeMultiplayerCommand<{ commandId: string }, string>(
        { commandId: 'first' },
        {
          submit: () => Promise.resolve('stale'),
          classify: () => 'stale',
          revise: () => ({ commandId: 'replacement' }),
        },
        {
          intent: 'multiplayer-command',
          conflict: 'resync-retry',
          maxAttempts: 2,
        },
      ),
    ).rejects.toThrow('retain its command ID');
  });
});
