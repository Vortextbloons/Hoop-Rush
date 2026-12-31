import { describe, expect, test } from 'bun:test';
import type { HotSeatCommandDraft, MyNbaSaveSummary } from '@hoop-rush/application/hot-seat';
import {
  HOT_SEAT_DEFAULT_AUTOMATION_SETTINGS,
  franchiseIdSchema,
  idSchema,
  playerIdSchema,
  seasonKeySchema,
  type HotSeatState,
} from '@hoop-rush/data-contracts';
import type { BrowserHotSeatSession } from './hot-seat-session.ts';
import { HotSeatController } from './hot-seat-controller.svelte.ts';

function makeRun(overrides: {
  phase?: HotSeatState['phase'];
  completedRegularSlots?: number;
  tradeDeadlineSlot?: number;
  revision?: number;
  playoffs?: HotSeatState['playoffs'];
  variant?: HotSeatState['variant'];
  scenarioId?: string;
  automation?: HotSeatState['automation'];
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
    ...(overrides.variant === undefined ? {} : { variant: overrides.variant }),
    ...(overrides.automation === undefined ? {} : { automation: overrides.automation }),
    header: {
      clockYears: 4,
      startedSeasonYear: 2012,
      tradeDeadlineSlot,
      scenarioId: overrides.scenarioId ?? 'okc-2012',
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
    playoffs: overrides.playoffs ?? null,
    draft: null,
    offseason: null,
    progression: null,
    history: [],
    seatAssessments: [],
    frozenOutcome: null,
    patienceEvents: [],
    leagueTransactions: [],
    incomingTradeOffers: [],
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
    onQuery?: (key: string, queryState: HotSeatState) => Promise<unknown> | unknown;
  } = {},
) {
  let state = initial;
  const dispatched: HotSeatCommandDraft[] = [];
  const controllerRef: { current: HotSeatController | null } = { current: null };
  let mynbaCounter = 0;
  let activeSlotId: string = initial.runId;
  const slotStates = new Map<string, HotSeatState>([[initial.runId, initial]]);
  const slotNames = new Map<string, string>([[initial.runId, 'Opening Save']]);
  const slotKinds = new Map<string, MyNbaSaveSummary['kind']>([[initial.runId, 'hot-seat']]);
  const catalogCalls = { startingSeasons: 0, draftPlayers: 0 };
  const queryKeys: string[] = [];

  function summaries(): MyNbaSaveSummary[] {
    return [...slotStates.keys()].map((runId) => {
      const slotState = slotStates.get(runId) as HotSeatState;
      return {
        runId,
        name: slotNames.get(runId) ?? 'Save',
        updatedAtIso: slotState.updatedAtIso,
        seasonKey: slotState.seasonKey,
        userTeamId: slotState.userTeamId,
        ...(slotState.header.scenarioId === undefined
          ? {}
          : { scenarioId: slotState.header.scenarioId }),
        kind: slotKinds.get(runId) ?? 'franchise',
        isActive: runId === activeSlotId,
      };
    });
  }

  const browserSession = {
    session: {
      loadActive: () => Promise.resolve({ state, record: null }),
      listScenarioRecords: () => Promise.resolve([]),
      startMyNba: async (setup: Parameters<HotSeatController['startMyNba']>[0], name: string) => {
        mynbaCounter += 1;
        const runId = `run-mynba-${String(mynbaCounter)}`;
        const header = { ...initial.header };
        if (setup.kind === 'hot-seat') {
          header.scenarioId = setup.scenarioId;
        } else {
          delete header.scenarioId;
        }
        const created = {
          ...structuredClone(initial),
          runId,
          variant: setup.kind,
          revision: 0,
          header,
          ...(setup.kind === 'franchise' || setup.kind === 'fantasy-draft'
            ? { seasonKey: setup.seasonKey, userTeamId: setup.userTeamId }
            : {}),
        } as HotSeatState;
        slotStates.set(runId, created);
        slotNames.set(runId, name.trim());
        slotKinds.set(runId, setup.kind);
        activeSlotId = runId;
        state = created;
        return created;
      },
      listSlots: () => Promise.resolve(summaries()),
      selectSlot: async (runId: string) => {
        const slotState = slotStates.get(runId);
        if (slotState === undefined) throw new Error('missing slot');
        activeSlotId = runId;
        state = slotState;
        return slotState;
      },
      deleteSlot: async (runId: string) => {
        if (!slotStates.delete(runId)) throw new Error('missing slot');
        slotNames.delete(runId);
        slotKinds.delete(runId);
        if (activeSlotId === runId) activeSlotId = '';
      },
      renameSlot: async (runId: string, name: string) => {
        if (!slotStates.has(runId)) throw new Error('missing slot');
        slotNames.set(runId, name.trim());
      },
      listStartingSeasons: () => {
        catalogCalls.startingSeasons += 1;
        return Promise.resolve([
          {
            seasonKey: '2012-13',
            teams: [{ teamId: 'thunder', name: 'Oklahoma City Thunder' }],
          },
        ]);
      },
      listDraftPlayers: () => {
        catalogCalls.draftPlayers += 1;
        return Promise.resolve([
          {
            playerId: 'pool-1',
            name: 'Pool One',
            displayName: 'Pool One',
            teamId: 'thunder',
            position: 'PG',
            playable: ['PG'],
            overall: 90,
          },
        ]);
      },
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
      query: (key: string, queryState: HotSeatState) => {
        queryKeys.push(key);
        return options.onQuery
          ? Promise.resolve(options.onQuery(key, queryState))
          : Promise.reject(new Error('skip'));
      },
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
  return { controller, dispatched, catalogCalls, queryKeys, getState: () => state };
}

function makePlayoffRun(winners: readonly string[]): HotSeatState {
  return makeRun({
    phase: 'playoffs',
    completedRegularSlots: 82,
    playoffs: {
      totalRounds: 4,
      championTeamId: null,
      userFinish: null,
      series: [
        {
          seriesId: 'r1-w0',
          round: 1,
          seriesSlot: 0,
          highSeed: 1,
          lowSeed: 8,
          highTeamId: 'thunder',
          lowTeamId: 'lakers',
          games: winners.map((winnerTeamId, index) => {
            const ordinal = index + 1;
            return {
              gameId: `hs-r1-w0-g${String(ordinal)}`,
              gameOrdinal: ordinal,
              homeTeamId: 'thunder',
              awayTeamId: 'lakers',
              dayOffset: 246 + ordinal * 3,
              homePoints: winnerTeamId === 'thunder' ? 110 : 100,
              awayPoints: winnerTeamId === 'thunder' ? 100 : 110,
              winnerTeamId,
            };
          }),
        },
      ],
    },
  });
}

function withNextUserSeriesGame(current: HotSeatState, winnerTeamId: string): HotSeatState {
  const playoffs = current.playoffs;
  if (playoffs === null) return { ...current, revision: current.revision + 1 };
  return {
    ...current,
    revision: current.revision + 1,
    playoffs: {
      ...playoffs,
      series: playoffs.series.map((entry) => {
        if (entry.seriesId !== 'r1-w0') return entry;
        const ordinal = entry.games.length + 1;
        return {
          ...entry,
          games: [
            ...entry.games,
            {
              gameId: `hs-r1-w0-g${String(ordinal)}`,
              gameOrdinal: ordinal,
              homeTeamId: 'thunder',
              awayTeamId: 'lakers',
              dayOffset: 246 + ordinal * 3,
              homePoints: winnerTeamId === 'thunder' ? 110 : 100,
              awayPoints: winnerTeamId === 'thunder' ? 100 : 110,
              winnerTeamId,
            },
          ],
        };
      }),
    },
  };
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

  test('simPlayoffSeries steps unrecorded until the user wins the series, then stops', async () => {
    const { controller, dispatched, getState } = makeFakeSession(
      makePlayoffRun(['thunder', 'lakers', 'thunder']),
      {
        onDispatch: (draft, current) =>
          draft.type === 'advance-hot-seat-playoffs'
            ? withNextUserSeriesGame(current, 'thunder')
            : current,
      },
    );
    expect(await controller.simPlayoffSeries()).toBe(true);
    expect(dispatched).toEqual([
      { type: 'advance-hot-seat-playoffs' },
      { type: 'advance-hot-seat-playoffs' },
    ]);
    const series = getState().playoffs?.series[0];
    expect(series?.games).toHaveLength(5);
    expect(series?.games.filter((game) => game.winnerTeamId === 'thunder')).toHaveLength(4);
    expect(getState().phase).toBe('playoffs');
    expect(controller.batchSimulating).toBe(false);
  });

  test('simPlayoffSeries stops as soon as the user loses the series', async () => {
    const { controller, dispatched, getState } = makeFakeSession(
      makePlayoffRun(['thunder', 'lakers', 'thunder', 'lakers']),
      {
        onDispatch: (draft, current) =>
          draft.type === 'advance-hot-seat-playoffs'
            ? withNextUserSeriesGame(current, 'lakers')
            : current,
      },
    );
    expect(await controller.simPlayoffSeries()).toBe(true);
    expect(dispatched).toHaveLength(2);
    const series = getState().playoffs?.series[0];
    expect(series?.games.filter((game) => game.winnerTeamId === 'lakers')).toHaveLength(4);
    expect(getState().phase).toBe('playoffs');
    expect(controller.batchSimulating).toBe(false);
  });

  test('simPlayoffSeries refuses when there is no active user series', async () => {
    const decided = makeFakeSession(makePlayoffRun(['thunder', 'thunder', 'thunder', 'thunder']));
    expect(await decided.controller.simPlayoffSeries()).toBe(false);
    expect(decided.dispatched).toHaveLength(0);

    const missed = makeFakeSession(
      makeRun({
        phase: 'playoffs',
        completedRegularSlots: 82,
        playoffs: { totalRounds: 4, series: [], championTeamId: null, userFinish: 'missed' },
      }),
    );
    expect(await missed.controller.simPlayoffSeries()).toBe(false);
    expect(missed.dispatched).toHaveLength(0);
  });

  test('simPlayoffSeries stops after the current game when Pause is requested', async () => {
    const { controller, dispatched, getState } = makeFakeSession(
      makePlayoffRun(['thunder', 'lakers', 'thunder']),
      {
        onDispatch: (draft, current, ref) => {
          if (draft.type !== 'advance-hot-seat-playoffs') return current;
          ref.current?.requestStopSimulation();
          return withNextUserSeriesGame(current, 'thunder');
        },
      },
    );
    expect(await controller.simPlayoffSeries()).toBe(true);
    expect(dispatched).toEqual([{ type: 'advance-hot-seat-playoffs' }]);
    expect(getState().playoffs?.series[0]?.games).toHaveLength(4);
    expect(controller.batchSimulating).toBe(false);
    expect(controller.simStopRequested).toBe(false);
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

  test('quick sim chunks by ten but pauses on a fresh offer with only partial progress', async () => {
    const { controller, dispatched, getState } = makeFakeSession(
      makeRun({ completedRegularSlots: 0, tradeDeadlineSlot: 52 }),
      {
        onDispatch: (draft, current) => {
          if (draft.type !== 'advance-hot-seat-regular') return current;
          // The engine honoured pauseForNewOffers: it stopped the
          // 10-game chunk after 3 slots when a fresh offer landed.
          return {
            ...current,
            revision: current.revision + 1,
            season: {
              ...current.season,
              completedRegularSlots: current.season.completedRegularSlots + 3,
            },
            incomingTradeOffers: [
              {
                offerId: 'fresh-offer-1',
                partnerTeamName: 'Boston Celtics',
                status: 'pending',
                expiresSlot: 15,
              } as unknown as HotSeatState['incomingTradeOffers'][number],
            ],
          };
        },
      },
    );
    controller.setSimPreference('quick');
    expect(await controller.simRegularToSlot(51)).toBe(true);
    expect(dispatched).toEqual([
      { type: 'advance-hot-seat-regular', slots: 10, pauseForNewOffers: true },
    ]);
    expect(getState().season.completedRegularSlots).toBe(3);
    expect(controller.notice?.text).toContain('simulation paused');
    expect(controller.batchSimulating).toBe(false);
    expect(controller.simStopRequested).toBe(false);
  });

  test('quick sim keeps rolling through fresh offers when the live-offer pause is off', async () => {
    const freshOffer = {
      offerId: 'fresh-offer-1',
      partnerTeamName: 'Boston Celtics',
      status: 'pending',
      expiresSlot: 60,
    } as unknown as HotSeatState['incomingTradeOffers'][number];
    const { controller, dispatched, getState } = makeFakeSession(
      makeRun({
        completedRegularSlots: 0,
        tradeDeadlineSlot: 52,
        automation: { ...HOT_SEAT_DEFAULT_AUTOMATION_SETTINGS, pauseOnLiveOffer: false },
      }),
      {
        onDispatch: (draft, current) => {
          if (draft.type !== 'advance-hot-seat-regular') return current;
          return {
            ...current,
            revision: current.revision + 1,
            season: {
              ...current.season,
              completedRegularSlots: current.season.completedRegularSlots + draft.slots,
            },
            incomingTradeOffers: [freshOffer],
          };
        },
      },
    );
    controller.setSimPreference('quick');
    expect(await controller.simRegularToSlot(51)).toBe(true);
    expect(dispatched.every((draft) => !('pauseForNewOffers' in draft))).toBe(true);
    expect(getState().season.completedRegularSlots).toBe(51);
    expect(controller.notice?.text ?? '').not.toContain('simulation paused');
  });

  test('quick finishRegularSeason chunks without the offer-pause opt-in', async () => {
    const { controller, dispatched, getState } = makeFakeSession(
      makeRun({ completedRegularSlots: 45, tradeDeadlineSlot: 52 }),
    );
    controller.setSimPreference('quick');
    await controller.finishRegularSeason();
    expect(dispatched).toEqual([{ type: 'advance-hot-seat-regular', slots: 6 }]);
    expect(getState().season.completedRegularSlots).toBe(51);
    expect(controller.batchSimulating).toBe(false);
  });

  test('declineAllLiveOffers declines each live offer once and summarizes the sweep', async () => {
    const { controller, dispatched } = makeFakeSession(makeRun({}));
    expect(await controller.declineAllLiveOffers(['offer-1', 'offer-2', 'offer-3'])).toBe(3);
    expect(dispatched).toEqual([
      { type: 'respond-hot-seat-incoming-offer', offerId: 'offer-1', action: 'decline' },
      { type: 'respond-hot-seat-incoming-offer', offerId: 'offer-2', action: 'decline' },
      { type: 'respond-hot-seat-incoming-offer', offerId: 'offer-3', action: 'decline' },
    ]);
    expect(controller.notice?.text).toContain('Declined 3 live offers');
    expect(await controller.declineAllLiveOffers([])).toBe(0);
    expect(dispatched).toHaveLength(3);
  });
});

describe('HotSeatController MyNBA slots and catalogs', () => {
  test('startMyNba opens the new slot in the hub and lists it active', async () => {
    const { controller } = makeFakeSession(makeRun({}));
    const started = await controller.startMyNba(
      {
        kind: 'franchise',
        seasonKey: seasonKeySchema.parse('2012-13'),
        userTeamId: franchiseIdSchema.parse('thunder'),
      },
      'Thunder Rebuild',
    );
    expect(started).toBe(true);
    expect(controller.run?.runId).toBe(idSchema.parse('run-mynba-1'));
    expect(controller.run?.variant).toBe('franchise');
    expect(controller.viewMode).toBe('hub');
    expect(controller.notice?.text).toContain('Thunder Rebuild');
    expect(controller.error).toBeNull();

    const slots = await controller.listSlots();
    expect(slots).toHaveLength(2);
    expect(slots.find((slot) => slot.runId === 'run-mynba-1')).toMatchObject({
      name: 'Thunder Rebuild',
      kind: 'franchise',
      isActive: true,
    });
    expect(controller.slots).toHaveLength(2);
  });

  test('selectSlot switches runs and deleteSlot of the active run returns to the shelf', async () => {
    const { controller } = makeFakeSession(makeRun({}));
    await controller.startMyNba(
      {
        kind: 'franchise',
        seasonKey: seasonKeySchema.parse('2012-13'),
        userTeamId: franchiseIdSchema.parse('thunder'),
      },
      'First',
    );
    await controller.startMyNba(
      {
        kind: 'fantasy-draft',
        seasonKey: seasonKeySchema.parse('2012-13'),
        userTeamId: franchiseIdSchema.parse('thunder'),
        playerIds: [playerIdSchema.parse('pool-player-1')],
      },
      'Second',
    );
    expect(controller.run?.runId).toBe(idSchema.parse('run-mynba-2'));

    expect(await controller.selectSlot('run-mynba-1')).toBe(true);
    expect(controller.run?.runId).toBe(idSchema.parse('run-mynba-1'));
    expect(controller.run?.variant).toBe('franchise');

    expect(await controller.renameSlot('run-mynba-1', 'Renamed')).toBe(true);
    const slots = await controller.listSlots();
    expect(slots.find((slot) => slot.runId === 'run-mynba-1')?.name).toBe('Renamed');

    expect(await controller.deleteSlot('run-mynba-1')).toBe(true);
    expect(controller.run).toBeNull();
    expect(controller.viewMode).toBe('shelf');
    const remaining = await controller.listSlots();
    expect(remaining.map((slot) => slot.runId)).toEqual(['run-1', 'run-mynba-2']);
  });

  test('selectSlot failure keeps the current run and surfaces an error', async () => {
    const { controller } = makeFakeSession(makeRun({}));
    const before = controller.run;
    expect(await controller.selectSlot('run-missing')).toBe(false);
    expect(controller.run).toBe(before);
    expect(controller.error).not.toBeNull();
  });

  test('catalog lists are cached per season', async () => {
    const { controller, catalogCalls } = makeFakeSession(makeRun({}));
    const seasons = await controller.listStartingSeasons();
    expect(seasons[0]?.teams[0]?.teamId).toBe(franchiseIdSchema.parse('thunder'));
    expect(seasons[0]?.teams[0]?.name).toBe('Oklahoma City Thunder');
    expect(await controller.listStartingSeasons()).toEqual(seasons);
    expect(catalogCalls.startingSeasons).toBe(1);

    expect(await controller.listDraftPlayers('2012-13')).toHaveLength(1);
    expect(await controller.listDraftPlayers('2012-13')).toHaveLength(1);
    expect(catalogCalls.draftPlayers).toBe(1);
  });

  test('load adopts only hot-seat scenario ids, never other variants', async () => {
    const franchiseRun = makeFakeSession(
      makeRun({ variant: 'franchise', scenarioId: '1995-96-bulls' }),
    );
    expect(franchiseRun.controller.selectedScenarioId).toBe('okc-2012');
    await franchiseRun.controller.load();
    expect(franchiseRun.controller.selectedScenarioId).toBe('okc-2012');
    expect(franchiseRun.controller.viewMode).toBe('hub');
    expect(franchiseRun.controller.run?.variant).toBe('franchise');

    const hotSeatRun = makeFakeSession(makeRun({ variant: 'hot-seat', scenarioId: 'sas-2023' }));
    await hotSeatRun.controller.load();
    expect(hotSeatRun.controller.selectedScenarioId).toBe('sas-2023');

    // Legacy saves carry no variant field; a valid scenario id still adopts.
    const legacyRun = makeFakeSession(makeRun({ scenarioId: 'phi-2013' }));
    await legacyRun.controller.load();
    expect(legacyRun.controller.selectedScenarioId).toBe('phi-2013');
  });

  test('selectSlot to a non-Hot-Seat run keeps the Hot Seat shelf selection', async () => {
    const { controller } = makeFakeSession(makeRun({}));
    await controller.startMyNba({ kind: 'hot-seat', scenarioId: 'sas-2023' }, 'Champs');
    expect(controller.selectedScenarioId).toBe('sas-2023');

    await controller.startMyNba(
      {
        kind: 'fantasy-draft',
        seasonKey: seasonKeySchema.parse('2012-13'),
        userTeamId: franchiseIdSchema.parse('thunder'),
        playerIds: [playerIdSchema.parse('pool-player-1')],
      },
      'Dream Team',
    );
    expect(await controller.selectSlot('run-mynba-2')).toBe(true);
    expect(controller.run?.variant).toBe('fantasy-draft');
    expect(controller.selectedScenarioId).toBe('sas-2023');

    // Switching back to the Hot Seat slot re-adopts its scenario.
    expect(await controller.selectSlot('run-mynba-1')).toBe(true);
    expect(controller.selectedScenarioId).toBe('sas-2023');
  });
});

describe('HotSeatController query loading', () => {
  const emptyStandings = { east: [], west: [] };

  test('concurrent ensure calls share one in-flight query instead of restarting it', async () => {
    const releases: Array<(value: unknown) => void> = [];
    const { controller, queryKeys } = makeFakeSession(makeRun({}), {
      onQuery: () =>
        new Promise((resolve) => {
          releases.push(resolve);
        }),
    });

    const first = controller.ensureStandings();
    const errorsWhileLoading = controller.queryErrors;
    // The shell header's $effect re-invokes ensure while standings is null;
    // those repeats must join the running load, not abort and restart it.
    const second = controller.ensureStandings();
    const forced = controller.ensureStandings(true);

    expect(second).toBe(first);
    expect(forced).toBe(first);
    expect(queryKeys).toEqual(['standings']);
    expect(controller.queryLoading['standings']).toBe(true);
    expect(controller.queryErrors).toBe(errorsWhileLoading);

    releases[0]?.(emptyStandings);
    await first;
    expect(controller.standings).toEqual(emptyStandings);
    expect(controller.queryLoading['standings']).toBe(false);
    expect(controller.queryErrors['standings'] ?? null).toBeNull();

    // Cached for this revision: no further transport query.
    await controller.ensureStandings();
    expect(queryKeys).toEqual(['standings']);

    // A new revision starts a fresh load, but clearing the (already null)
    // error must not replace the errors record — effects reading it should
    // not be re-triggered by a no-op write.
    controller.run = { ...controller.run!, revision: controller.run!.revision + 1 };
    const errorsBeforeReload = controller.queryErrors;
    const reload = controller.ensureStandings();
    expect(controller.queryErrors).toBe(errorsBeforeReload);
    expect(controller.queryLoading['standings']).toBe(true);
    releases[1]?.(emptyStandings);
    await reload;
    expect(queryKeys).toEqual(['standings', 'standings']);
  });

  test('a failed query records the error and a later retry can still succeed', async () => {
    let attempts = 0;
    const { controller, queryKeys } = makeFakeSession(makeRun({}), {
      onQuery: () => {
        attempts += 1;
        return attempts === 1
          ? Promise.reject(new Error('standings unavailable'))
          : Promise.resolve({ east: [], west: [] });
      },
    });

    await controller.ensureStandings();
    expect(controller.queryErrors['standings']).toContain('standings unavailable');
    expect(controller.queryLoading['standings']).toBe(false);
    expect(controller.standings).toBeNull();

    await controller.ensureStandings(true);
    expect(attempts).toBe(2);
    expect(queryKeys).toEqual(['standings', 'standings']);
  });
});
