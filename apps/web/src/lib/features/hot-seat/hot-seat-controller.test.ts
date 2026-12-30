import { describe, expect, test } from 'bun:test';
import type { HotSeatCommandDraft } from '@hoop-rush/application/hot-seat';
import type { HotSeatState } from '@hoop-rush/data-contracts';
import type { BrowserHotSeatSession } from './hot-seat-session.ts';
import { HotSeatController } from './hot-seat-controller.svelte.ts';

function makeRun(overrides: {
  phase?: HotSeatState['phase'];
  completedRegularSlots?: number;
  tradeDeadlineSlot?: number;
  revision?: number;
}): HotSeatState {
  const phase = overrides.phase ?? 'regular-season';
  const completedRegularSlots = overrides.completedRegularSlots ?? 0;
  const tradeDeadlineSlot = overrides.tradeDeadlineSlot ?? 52;
  return {
    schemaVersion: 1,
    runId: 'run-1',
    runSeed: '0123456789abcdef0123456789abcdef',
    status: 'active',
    createdAtIso: '2026-01-01T00:00:00.000Z',
    updatedAtIso: '2026-01-01T00:00:00.000Z',
    seasonYear: 2012,
    seasonKey: '2012-13',
    phase,
    revision: overrides.revision ?? 0,
    userTeamId: 'thunder',
    header: {
      clockYears: 4,
      startedSeasonYear: 2012,
      tradeDeadlineSlot,
      scenarioId: 'okc-2012',
      ownerMandate: {
        kind: 'win-titles',
        label: 'Win 2 Championships',
        description: 'Raise two banners.',
        targetWins: null,
        targetPlayoffs: null,
        targetTitles: 2,
        targetSeriesWins: null,
      },
      stretchBadge: null,
      stretchBadges: [],
    },
    teams: [
      {
        teamId: 'thunder',
        displayName: 'Oklahoma City Thunder',
        abbreviation: 'OKC',
        conference: 'west',
        gmPersonality: 'balanced',
      },
    ],
    players: [],
    draftAssets: [],
    gmLedger: [],
    coaching: { tiers: {} },
    season: {
      completedRegularSlots,
      games: [],
      playerStats: [],
      health: {},
    },
    playoffs: null,
    draft: null,
    offseason: null,
    progression: null,
    history: [],
    seatAssessments: [],
    frozenOutcome: null,
    patienceEvents: [],
    leagueTransactions: [],
  } as unknown as HotSeatState;
}

function makeFakeSession(
  initial: HotSeatState,
  options: {
    onDispatch?: (
      draft: HotSeatCommandDraft,
      current: HotSeatState,
      controllerRef: { current: HotSeatController | null },
    ) => Promise<HotSeatState> | HotSeatState;
  } = {},
) {
  let state = initial;
  const dispatched: HotSeatCommandDraft[] = [];
  const controllerRef: { current: HotSeatController | null } = { current: null };

  const browserSession = {
    session: {
      loadActive: () => Promise.resolve({ state, record: null }),
      listScenarioRecords: () => Promise.resolve([]),
      startScenario: () => Promise.resolve(state),
      dispatch: async (draft: HotSeatCommandDraft) => {
        dispatched.push(draft);
        state = options.onDispatch
          ? await options.onDispatch(draft, state, controllerRef)
          : (() => {
              if (draft.type === 'advance-hot-seat-regular') {
                return {
                  ...state,
                  revision: state.revision + 1,
                  season: {
                    ...state.season,
                    completedRegularSlots: state.season.completedRegularSlots + draft.slots,
                  },
                };
              }
              return { ...state, revision: state.revision + 1 };
            })();
        return {
          state,
          result: {
            schemaVersion: 1,
            commandId: `cmd-${String(dispatched.length)}`,
            runId: state.runId,
            commandType: draft.type,
            status: 'accepted',
            rejection: null,
            revisionBefore: state.revision - 1,
            revisionAfter: state.revision,
            phaseAfter: state.phase,
            seasonYearAfter: state.seasonYear,
            statusAfter: state.status,
            summary: 'OK',
            notes: [],
          },
        };
      },
    },
    transport: {
      capSummary: () => Promise.reject(new Error('skip')),
      seatOutlook: () => Promise.reject(new Error('skip')),
      standings: () => Promise.reject(new Error('skip')),
      patienceBoard: () => Promise.reject(new Error('skip')),
    },
    dispose: () => undefined,
  } as unknown as BrowserHotSeatSession;

  const controller = new HotSeatController(browserSession);
  controllerRef.current = controller;
  controller.run = initial;
  return { controller, dispatched, getState: () => state };
}

describe('HotSeatController game-day pacing and guards', () => {
  test('simRegularToSlot steps game by game and never bypasses the G51 trade deadline stop', async () => {
    const { controller, dispatched, getState } = makeFakeSession(
      makeRun({ completedRegularSlots: 38, tradeDeadlineSlot: 52 }),
    );
    const advanced = await controller.simRegularToSlot(82);
    expect(advanced).toBe(true);
    expect(getState().season.completedRegularSlots).toBe(51);
    expect(dispatched).toHaveLength(13);
    expect(
      dispatched.every(
        (draft) =>
          draft.type === 'advance-hot-seat-regular' && draft.slots === 1 && draft.record !== true,
      ),
    ).toBe(true);
  });

  test('simRegularToSlot refuses to advance when already at G51 last chance', async () => {
    const { controller, dispatched } = makeFakeSession(
      makeRun({ completedRegularSlots: 51, tradeDeadlineSlot: 52 }),
    );
    const advanced = await controller.simRegularToSlot(60);
    expect(advanced).toBe(false);
    expect(dispatched).toHaveLength(0);
  });

  test('requestStopSimulation cancels a stepped simulation after the current game', async () => {
    const { controller, dispatched, getState } = makeFakeSession(
      makeRun({ completedRegularSlots: 0, tradeDeadlineSlot: 52 }),
      {
        onDispatch: (draft, current, ref) => {
          ref.current?.requestStopSimulation();
          if (draft.type === 'advance-hot-seat-regular') {
            return {
              ...current,
              revision: current.revision + 1,
              season: {
                ...current.season,
                completedRegularSlots: current.season.completedRegularSlots + draft.slots,
              },
            };
          }
          return current;
        },
      },
    );
    const advanced = await controller.simToDeadline();
    expect(advanced).toBe(true);
    expect(dispatched).toEqual([{ type: 'advance-hot-seat-regular', slots: 1 }]);
    expect(getState().season.completedRegularSlots).toBe(1);
    expect(controller.batchSimulating).toBe(false);
    expect(controller.simStopRequested).toBe(false);
  });

  test('double-dispatch is blocked during an active batch simulation', async () => {
    let releaseFirst!: () => void;
    let firstStarted!: () => void;
    const started = new Promise<void>((resolve) => {
      firstStarted = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });

    const { controller, dispatched } = makeFakeSession(
      makeRun({ completedRegularSlots: 45, tradeDeadlineSlot: 52 }),
      {
        onDispatch: async (draft, current) => {
          if (dispatched.length === 1) {
            firstStarted();
            await gate;
          }
          if (draft.type === 'advance-hot-seat-regular') {
            return {
              ...current,
              revision: current.revision + 1,
              season: {
                ...current.season,
                completedRegularSlots: current.season.completedRegularSlots + draft.slots,
              },
            };
          }
          return current;
        },
      },
    );

    const firstCall = controller.simToDeadline();
    await started;
    const secondCall = await controller.advanceRegularGames(1);
    expect(secondCall).toBe(false);
    releaseFirst();
    expect(await firstCall).toBe(true);
    // Stepped one game at a time from G45 to the G51 deadline stop.
    expect(dispatched).toHaveLength(6);
    expect(
      dispatched.every(
        (draft) =>
          draft.type === 'advance-hot-seat-regular' && draft.slots === 1 && draft.record !== true,
      ),
    ).toBe(true);
  });

  test('simPlayoffGame dispatches a single recorded step', async () => {
    const { controller, dispatched } = makeFakeSession(
      makeRun({ phase: 'playoffs', completedRegularSlots: 82 }),
    );
    expect(await controller.simPlayoffGame()).toBe(true);
    expect(dispatched).toEqual([{ type: 'advance-hot-seat-playoffs', record: true }]);
  });

  test('finishPlayoffs steps one slate at a time until the phase ends, then stops', async () => {
    let playoffSteps = 0;
    const { controller, dispatched } = makeFakeSession(
      makeRun({ phase: 'playoffs', completedRegularSlots: 82 }),
      {
        onDispatch: (draft, current) => {
          if (draft.type !== 'advance-hot-seat-playoffs') return current;
          playoffSteps += 1;
          return {
            ...current,
            revision: current.revision + 1,
            phase: playoffSteps >= 2 ? 'lottery-and-draft' : current.phase,
          };
        },
      },
    );
    expect(await controller.finishPlayoffs()).toBe(true);
    expect(dispatched).toEqual([
      { type: 'advance-hot-seat-playoffs' },
      { type: 'advance-hot-seat-playoffs' },
    ]);
    expect(controller.batchSimulating).toBe(false);
  });

  test('single-game regular advances record automatically; multi-game advances step game by game', async () => {
    const run = { completedRegularSlots: 45, tradeDeadlineSlot: 52 } as const;

    const one = makeFakeSession(makeRun(run));
    expect(await one.controller.advanceRegularGames(1)).toBe(true);
    expect(one.dispatched).toEqual([{ type: 'advance-hot-seat-regular', slots: 1, record: true }]);

    const two = makeFakeSession(makeRun(run));
    expect(await two.controller.advanceRegularGames(2)).toBe(true);
    expect(two.dispatched).toEqual([
      { type: 'advance-hot-seat-regular', slots: 1 },
      { type: 'advance-hot-seat-regular', slots: 1 },
    ]);
    expect(two.getState().season.completedRegularSlots).toBe(47);
  });

  test('stepped sim pauses between games when stop is requested mid-run', async () => {
    let steps = 0;
    const { controller, dispatched, getState } = makeFakeSession(
      makeRun({ completedRegularSlots: 45, tradeDeadlineSlot: 52 }),
      {
        onDispatch: (draft, current, ref) => {
          if (draft.type !== 'advance-hot-seat-regular') return current;
          steps += 1;
          if (steps === 2) ref.current?.requestStopSimulation();
          return {
            ...current,
            revision: current.revision + 1,
            season: {
              ...current.season,
              completedRegularSlots: current.season.completedRegularSlots + draft.slots,
            },
          };
        },
      },
    );

    expect(await controller.simRegularToSlot(51)).toBe(true);
    expect(dispatched).toEqual([
      { type: 'advance-hot-seat-regular', slots: 1 },
      { type: 'advance-hot-seat-regular', slots: 1 },
    ]);
    expect(getState().season.completedRegularSlots).toBe(47);
    expect(controller.batchSimulating).toBe(false);
    expect(controller.playback).toBeNull();
  });

  test('closeDeadlineAndSim records only when it sims a single game', async () => {
    const lastChance = makeFakeSession(
      makeRun({ completedRegularSlots: 51, tradeDeadlineSlot: 52 }),
    );
    expect(await lastChance.controller.closeDeadlineAndSim()).toBe(true);
    expect(lastChance.dispatched).toEqual([
      { type: 'advance-hot-seat-regular', slots: 1, record: true },
    ]);

    const earlier = makeFakeSession(makeRun({ completedRegularSlots: 45, tradeDeadlineSlot: 52 }));
    expect(await earlier.controller.closeDeadlineAndSim()).toBe(true);
    expect(earlier.dispatched).toEqual([{ type: 'advance-hot-seat-regular', slots: 7 }]);
  });
});
