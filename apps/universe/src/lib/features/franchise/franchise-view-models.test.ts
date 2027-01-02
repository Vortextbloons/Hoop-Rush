import { describe, expect, test } from 'bun:test';
import { UNIVERSE_DEFAULT_SETTINGS, type UniverseState } from '@hoop-rush/data-contracts';
import type { StoredUniverseEditionSummary } from '@hoop-rush/persistence';
import {
  captureScenarioRecord,
  mergeRebuildRushPersonalRecord,
  scenarioIdOfState,
  summaryToUniverseSaveSummary,
} from '#lib/franchise/app-repository.ts';
import {
  buildTradeProposal,
  careerRecordOf,
  createDraftPoolRequestGuard,
  earnedStarsFor,
  filterPlayersByName,
  kindMismatchNotice,
  normalizeExtensionOffer,
  normalizeFaBidTerms,
  normalizeSignAndTradeInput,
  primaryActionFor,
  proposalHasPieces,
  rebuildTrackerRows,
  recordForTeam,
  remainingRestDays,
  rosterRows,
  runKindOfState,
  scenarioCardModel,
  seededRestDays,
  selectionFromProposal,
  settingRows,
  stateMatchesExpectedKind,
  standingsRowsForTable,
  summaryMatchesExpectedKind,
  validateFantasyPicks,
  waivePreviewFor,
} from './view-models.ts';
import { REBUILD_RUSH_SCENARIOS } from '@hoop-rush/engine';

function fakePlayer(overrides: Record<string, unknown> = {}) {
  return {
    playerId: 'p-star',
    displayName: 'Star Player',
    teamId: 'celtics',
    age: 27,
    positions: { primary: 'PG', secondary: [], playable: ['PG'] },
    summaryRatings: { overallRating: 88, offenseRating: 90, defenseRating: 80 },
    contract: { salaryDollars: 20_000_000, yearsRemaining: 3, optionType: 'none', rookieScale: false, birdRights: true },
    isRookie: false,
    ...overrides,
  } as unknown as UniverseState['players'][number];
}

function fakeGame(overrides: Record<string, unknown> = {}) {
  return {
    gameId: 'g-1',
    phase: 'regular',
    slot: 1,
    round: 1,
    seriesId: null,
    gameOrdinal: 1,
    dayOffset: 0,
    homeTeamId: 'celtics',
    awayTeamId: 'lakers',
    homePoints: 110,
    awayPoints: 100,
    overtimePeriods: 0,
    ...overrides,
  } as unknown as UniverseState['season']['games'][number];
}

function fakeState(overrides: Record<string, unknown> = {}): UniverseState {
  return {
    runId: 'run-1',
    userTeamId: 'celtics',
    seasonKey: '2026-27',
    seasonYear: 2026,
    phase: 'regular-season',
    status: 'active',
    revision: 3,
    updatedAtIso: '2026-10-01T00:00:00.000Z',
    createdAtIso: '2026-10-01T00:00:00.000Z',
    header: {
      clockYears: 4,
      startedSeasonYear: 2026,
      tradeDeadlineSlot: 52,
      ownerMandate: {
        kind: 'make-playoffs',
        label: 'Make the playoffs',
        description: 'Reach the postseason.',
        targetWins: null,
        targetPlayoffs: 2,
        targetTitles: null,
      },
      stretchBadge: null,
      stretchBadges: [],
    },
    teams: [
      { teamId: 'celtics', displayName: 'Celtics', abbreviation: 'BOS', conference: 'east' },
      { teamId: 'lakers', displayName: 'Lakers', abbreviation: 'LAL', conference: 'west' },
    ],
    players: [fakePlayer()],
    draftAssets: [],
    coaching: { startingFive: ['p-star'], minuteTargets: { 'p-star': 32 } },
    season: {
      completedRegularSlots: 2,
      games: [fakeGame(), fakeGame({ gameId: 'g-2', slot: 2, homePoints: 90, awayPoints: 100 })],
      playerStats: [],
      health: {
        celtics: {
          teamId: 'celtics',
          trainingLoad: 10,
          players: {
            'p-star': {
              playerId: 'p-star',
              fatigue: 40,
              injuryGamesRemaining: 0,
              injuryLabel: null,
              gamesMissed: 0,
              totalMinutes: 100,
              gamesPlayed: 2,
            },
          },
        },
      },
    },
    playoffs: null,
    draft: null,
    offseason: null,
    progression: null,
    history: [],
    frozenOutcome: null,
    freeAgentPlayers: [],
    incomingTradeOffers: [],
    ...overrides,
  } as unknown as UniverseState;
}

function fakeResult(overrides: Record<string, unknown> = {}) {
  return {
    scenarioId: 'start-with-nothing',
    contentVersion: 1,
    grade: 'A',
    score: 84,
    gradeTitle: 'Elite Rebuild',
    completedSeasonKey: '2028-29',
    completedSeasonYear: 2028,
    seasonsTaken: 3,
    categories: [],
    bonuses: [
      { id: 'bonus-a', label: 'Bonus A', points: 5, earned: true, status: 'earned', detail: '' },
      { id: 'bonus-b', label: 'Bonus B', points: 5, earned: false, status: 'unmet', detail: '' },
    ],
    objectives: [],
    timeline: [
      { seasonKey: '2026-27', seasonYear: 2026, wins: 30, losses: 52, titles: 0 },
      { seasonKey: '2027-28', seasonYear: 2027, wins: 50, losses: 32, titles: 1 },
    ],
    highlights: [],
    ...overrides,
  } as unknown as NonNullable<UniverseState['challenge']>['frozenResult'];
}

function fakeChallenge(frozenResult: unknown = null) {
  return {
    mode: 'rebuild-rush',
    scenarioId: 'start-with-nothing',
    contentVersion: 1,
    startedSeasonYear: 2026,
    frozenResult,
  } as unknown as UniverseState['challenge'];
}

function fakeSummary(overrides: Partial<StoredUniverseEditionSummary> = {}): StoredUniverseEditionSummary {
  return {
    saveSchemaVersion: 1,
    runId: 'run-1',
    name: 'My Celtics',
    kind: 'franchise',
    presetId: 'franchise',
    createdAtIso: '2026-10-01T00:00:00.000Z',
    updatedAtIso: '2026-11-01T00:00:00.000Z',
    revision: 12,
    checkpoint: 'playoffs',
    statusLabel: 'active',
    seasonKey: '2026-27',
    userTeamId: 'celtics',
    teamDisplayName: 'Celtics',
    headline: '41-23',
    userRecord: { wins: 41, losses: 23 },
    rulesDigest: 'a'.repeat(64),
    stateDigest: 'b'.repeat(64),
    ...overrides,
  } as StoredUniverseEditionSummary;
}

describe('summaryToUniverseSaveSummary', () => {
  test('maps franchise kind, active flag, record, phase, and status', () => {
    const summary = summaryToUniverseSaveSummary(fakeSummary(), 'run-1');
    expect(summary.kind).toBe('franchise');
    expect(summary.isActive).toBe(true);
    expect(summary.wins).toBe(41);
    expect(summary.losses).toBe(23);
    expect(summary.phase).toBe('playoffs');
    expect(summary.status).toBe('active');
    expect(summary.seasonKey as string).toBe('2026-27');
  });

  test('maps rebuild-rush kind to hot-seat and drops unknown status labels', () => {
    const summary = summaryToUniverseSaveSummary(
      fakeSummary({
        kind: 'rebuild-rush',
        presetId: 'rebuild-rush',
        scenarioId: 'start-with-nothing',
        statusLabel: 'paused',
        runId: 'run-2' as never,
      }),
      'run-1',
    );
    expect(summary.kind).toBe('hot-seat');
    expect(summary.scenarioId).toBe('start-with-nothing');
    expect(summary.isActive).toBe(false);
    expect(summary.status).toBeUndefined();
  });

  test('omits phase for checkpoints with no live-phase equivalent', () => {
    const summary = summaryToUniverseSaveSummary(fakeSummary({ checkpoint: 'complete', statusLabel: 'completed' }), null);
    expect(summary.phase).toBeUndefined();
    expect(summary.status).toBe('completed');
  });
});

describe('mergeRebuildRushPersonalRecord', () => {
  test('returns null without a challenge', () => {
    expect(mergeRebuildRushPersonalRecord(undefined, fakeState())).toBeNull();
  });

  test('counts a new attempt exactly once', () => {
    const state = fakeState({ challenge: fakeChallenge() });
    const first = mergeRebuildRushPersonalRecord(undefined, state, { isNewAttempt: true });
    expect(first?.attempts).toBe(1);
    expect(first?.completions).toBe(0);
    const again = mergeRebuildRushPersonalRecord(first!, state, { isNewAttempt: true });
    expect(again).toBe(first);
  });

  test('records a frozen completion once, with best/fastest/bonuses/championships', () => {
    const state = fakeState({ challenge: fakeChallenge(fakeResult()) });
    const merged = mergeRebuildRushPersonalRecord(undefined, state);
    expect(merged?.completions).toBe(1);
    expect(merged?.bestResult?.grade).toBe('A');
    expect(merged?.fastest?.seasonsTaken).toBe(3);
    expect(merged?.earnedBonusIds).toEqual(['bonus-a']);
    expect(merged?.bestSeasonRecord).toMatchObject({ wins: 50, losses: 32, seasonKey: '2027-28' });
    expect(merged?.championships).toBe(1);

    // Re-capturing the same frozen run changes nothing.
    const again = mergeRebuildRushPersonalRecord(merged!, state);
    expect(again).toBe(merged);
  });

  test('a worse later completion does not replace the best, but still counts', () => {
    const first = mergeRebuildRushPersonalRecord(undefined, fakeState({ challenge: fakeChallenge(fakeResult()) }))!;
    const worse = mergeRebuildRushPersonalRecord(
      first,
      fakeState({
        runId: 'run-2',
        challenge: fakeChallenge(fakeResult({ score: 55, grade: 'D', seasonsTaken: 6, completedSeasonKey: '2031-32' })),
      }),
    );
    expect(worse?.completions).toBe(2);
    expect(worse?.bestResult?.score).toBe(84);
    expect(worse?.fastest?.seasonsTaken).toBe(3);
  });
});

describe('captureScenarioRecord / scenarioIdOfState', () => {
  test('plain franchise states capture nothing', () => {
    const state = fakeState();
    expect(scenarioIdOfState(state)).toBeNull();
    expect(captureScenarioRecord(null, state)).toBeNull();
  });

  test('rebuild attempt capture is changed once, then idempotent', () => {
    const state = fakeState({ challenge: fakeChallenge() });
    const first = captureScenarioRecord(null, state, { isNewAttempt: true });
    expect(first?.changed).toBe(true);
    expect(first?.record.scenarioId).toBe('start-with-nothing');
    expect(first?.record.rebuildRush?.attempts).toBe(1);
    const second = captureScenarioRecord(first!.record, state, { isNewAttempt: true });
    expect(second?.changed).toBe(false);
  });

  test('frozen rebuild result lands in the personal record', () => {
    const state = fakeState({ challenge: fakeChallenge(fakeResult()) });
    const captured = captureScenarioRecord(null, state);
    expect(captured?.changed).toBe(true);
    expect(captured?.record.rebuildRush?.completions).toBe(1);
    expect(captured?.record.rebuildRush?.bestResult?.score).toBe(84);
  });
});

describe('primaryActionFor', () => {
  test('maps each phase to its next step', () => {
    expect(primaryActionFor(fakeState({ phase: 'regular-season' })).id).toBe('sim-regular');
    expect(primaryActionFor(fakeState({ phase: 'playoffs' })).id).toBe('sim-playoffs');
    expect(primaryActionFor(fakeState({ phase: 'lottery-and-draft' })).id).toBe('goto-draft');
    expect(primaryActionFor(fakeState({ phase: 'progression-and-retirements' })).id).toBe('advance-progression');
    expect(primaryActionFor(fakeState({ phase: 'next-season-setup' })).id).toBe('advance-next-season');
  });

  test('completed runs point at the report; fired runs have no action', () => {
    expect(primaryActionFor(fakeState({ status: 'completed' })).id).toBe('view-report');
    expect(primaryActionFor(fakeState({ status: 'fired' })).id).toBe('none');
  });
});

describe('records and roster rows', () => {
  test('recordForTeam counts current-season regular games', () => {
    const state = fakeState();
    expect(recordForTeam(state.season.games, 'celtics')).toEqual({ wins: 1, losses: 1 });
  });

  test('careerRecordOf adds archives to the unarchived current season', () => {
    const state = fakeState({ history: [{ seasonKey: '2025-26', userRegularWins: 40, userRegularLosses: 42 }] });
    expect(careerRecordOf(state)).toEqual({ wins: 41, losses: 43 });
  });

  test('rosterRows marks starters, health, and minute targets', () => {
    const rows = rosterRows(fakeState());
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ playerId: 'p-star', overall: 88, isStarter: true, minuteTarget: 32, injuredGames: 0 });
  });
});

describe('standingsRowsForTable', () => {
  test('maps view rows with the user flag', () => {
    const rows = standingsRowsForTable(
      [
        {
          teamId: 'lakers',
          displayName: 'Lakers',
          abbreviation: 'LAL',
          conference: 'west',
          wins: 20,
          losses: 10,
          gamesPlayed: 30,
          winPct: 0.667,
          pointsFor: 3000,
          pointsAgainst: 2900,
          pointDifferential: 100,
          seed: 1,
          qualified: true,
          streak: 2,
        },
      ] as never,
      'celtics',
    );
    expect(rows[0]).toMatchObject({ teamId: 'lakers', isUserTeam: false, wins: 20, qualified: true });
    expect(rows[0]!.wins + rows[0]!.losses).toBe(rows[0]!.gamesPlayed);
  });
});

describe('trade proposal builder', () => {
  test('builds a two-team cycle and requires pieces on both sides', () => {
    const proposal = buildTradeProposal('celtics', {
      partnerTeamId: 'lakers',
      outgoingPlayerIds: ['p-star'],
      outgoingAssetIds: [],
      incomingPlayerIds: ['p-rival'],
      incomingAssetIds: ['asset-1'],
    });
    expect(proposal.sides).toHaveLength(2);
    expect(proposal.sides[0]).toMatchObject({ teamId: 'celtics', playerIds: ['p-star'] });
    expect(proposal.sides[1]).toMatchObject({ teamId: 'lakers', assetIds: ['asset-1'] });
    expect(
      proposalHasPieces({
        partnerTeamId: 'lakers',
        outgoingPlayerIds: [],
        outgoingAssetIds: [],
        incomingPlayerIds: ['p-rival'],
        incomingAssetIds: [],
      }),
    ).toBe(false);
  });
});

describe('settingRows', () => {
  test('creation-only settings lock; editable ones stay open', () => {
    const rows = settingRows(UNIVERSE_DEFAULT_SETTINGS);
    const drift = rows.find((row) => row.key === 'historyDrift')!;
    const injuries = rows.find((row) => row.key === 'injuryFrequency')!;
    expect(drift.locked).toBe(true);
    expect(injuries.locked).toBe(false);
    expect(injuries.stopLabel).toBe('League default');
    expect(rows).toHaveLength(9);
  });

  test('scenario locks override every setting', () => {
    const all = new Set(Object.keys(UNIVERSE_DEFAULT_SETTINGS));
    const rows = settingRows(UNIVERSE_DEFAULT_SETTINGS, { lockedKeys: all, lockReason: 'Locked.' });
    expect(rows.every((row) => row.locked)).toBe(true);
    expect(rows[0]!.lockReason).toBe('Locked.');
  });
});

describe('rebuild tracker + scenario cards', () => {
  const definition = REBUILD_RUSH_SCENARIOS.find((scenario) => scenario.id === 'start-with-nothing')!;

  test('tracker rows take labels from the definition and count progress', () => {
    const rows = rebuildTrackerRows(
      {
        seasonsTaken: 2,
        speedPoints: 40,
        speedMaxPoints: 50,
        objectives: definition.objectives
          .slice(0, 1)
          .map((objective) => ({ id: objective.id, met: true, value: 1, target: 1, detail: 'Done' })),
        bonuses: definition.bonuses
          .slice(0, 1)
          .map((bonus) => ({ id: bonus.id, earned: false, status: 'unmet', points: bonus.points, detail: 'Not yet' })),
        houseRules: [{ id: 'rule-1', label: 'Keep the captain', detail: 'Never trade him', satisfied: true, violated: false }],
      },
      definition,
    );
    expect(rows.objectivesMet).toBe(1);
    expect(rows.objectives[0]!.label).toBe(definition.objectives[0]!.label);
    expect(rows.bonusesEarned).toBe(0);
    expect(rows.houseRules[0]!.violated).toBe(false);
  });

  test('scenario card model carries definition facts and personal record', () => {
    const personal = {
      attempts: 2,
      completions: 1,
      attemptRunIds: ['run-1', 'run-2'],
      completedRunIds: ['run-1'],
      bestResult: fakeResult(),
      fastest: { seasonsTaken: 3, completedSeasonKey: '2028-29', runId: 'run-1', score: 84, grade: 'A' },
      earnedBonusIds: definition.bonuses.slice(0, 1).map((bonus) => bonus.id),
      bestSeasonRecord: null,
      championships: 1,
      updatedAtIso: '2028-01-01T00:00:00.000Z',
    } as never;
    const card = scenarioCardModel(definition, personal);
    expect(card.title).toBe(definition.title);
    expect(card.attempts).toBe(2);
    expect(card.bestGrade).toBe('A');
    expect(card.earnedStars).toBe(1);
    expect(card.objectives.length).toBe(definition.objectives.length);
    expect(earnedStarsFor(personal, definition.bonuses.length)).toBe(1);
    expect(earnedStarsFor(null, definition.bonuses.length)).toBe(0);
  });
});

describe('run-kind scoping', () => {
  test('challenge states are rebuild-rush; plain states are franchise', () => {
    expect(runKindOfState(fakeState())).toBe('franchise');
    expect(runKindOfState(fakeState({ challenge: fakeChallenge() }))).toBe('rebuild-rush');
  });

  test('expected-kind matching covers states and summaries', () => {
    const rebuild = fakeState({ challenge: fakeChallenge() });
    expect(stateMatchesExpectedKind(rebuild, 'rebuild-rush')).toBe(true);
    expect(stateMatchesExpectedKind(rebuild, 'franchise')).toBe(false);
    expect(stateMatchesExpectedKind(rebuild, undefined)).toBe(true);
    expect(summaryMatchesExpectedKind({ kind: 'rebuild-rush' }, 'rebuild-rush')).toBe(true);
    expect(summaryMatchesExpectedKind({ kind: 'hot-seat' }, 'rebuild-rush')).toBe(true);
    expect(summaryMatchesExpectedKind({ kind: 'franchise' }, 'rebuild-rush')).toBe(false);
    expect(summaryMatchesExpectedKind({ kind: 'classic' }, undefined)).toBe(true);
    expect(kindMismatchNotice('rebuild-rush', 'franchise')).toContain('Franchise Universe');
  });
});

describe('waive preview', () => {
  test('straight waive charges full guaranteed; negotiated buyout discounts 15% and prorates due-this-season', () => {
    const state = fakeState();
    const player = fakePlayer();
    const straight = waivePreviewFor(player, state, false);
    const negotiated = waivePreviewFor(player, state, true);
    // $20M × 3y flat; 2 of 82 slots played -> fraction 80/82.
    expect(straight.remainingGuaranteedDollars).toBe(60_000_000);
    expect(straight.buyoutDollars).toBe(60_000_000);
    expect(straight.dueThisSeasonDollars).toBe(Math.round(20_000_000 * (80 / 82)));
    expect(negotiated.buyoutDollars).toBe(51_000_000);
    expect(negotiated.dueThisSeasonDollars).toBe(Math.round(20_000_000 * 0.85 * (80 / 82)));
  });

  test('stored salary schedules drive the remaining-guaranteed total', () => {
    const player = fakePlayer({
      contract: {
        salaryDollars: 10_000_000,
        yearsRemaining: 2,
        optionType: 'none',
        rookieScale: false,
        birdRights: false,
        salaryScheduleDollars: [10_000_000, 12_000_000],
      },
    });
    expect(waivePreviewFor(player, fakeState(), false).remainingGuaranteedDollars).toBe(22_000_000);
  });
});

describe('rest-day seeding', () => {
  test('remainingRestDays inverts the engine restUntilDay encoding', () => {
    expect(remainingRestDays(10, 8)).toBe(3);
    expect(remainingRestDays(null, 8)).toBe(0);
    expect(remainingRestDays(7, 8)).toBe(0);
    expect(remainingRestDays(10, null)).toBe(0);
  });

  test('seededRestDays reads actual rest from health state instead of always 0', () => {
    const state = fakeState();
    const line = state.season.health.celtics!.players['p-star']!;
    (line as { restUntilDay?: number | null }).restUntilDay = 5;
    // Both fake games sit on dayOffset 0, so next-day proxy is 1: 5-1+1 = 5 days.
    expect(seededRestDays(state, 'p-star')).toBe(5);
    (line as { restUntilDay?: number | null }).restUntilDay = null;
    expect(seededRestDays(state, 'p-star')).toBe(0);
    expect(seededRestDays(state, 'p-unknown')).toBe(0);
  });
});

describe('trade selection from proposal + player filter', () => {
  test('selectionFromProposal splits sides around the user team', () => {
    const proposal = buildTradeProposal('celtics', {
      partnerTeamId: 'lakers',
      outgoingPlayerIds: ['p-star'],
      outgoingAssetIds: ['a-1'],
      incomingPlayerIds: ['p-rival'],
      incomingAssetIds: [],
    });
    expect(selectionFromProposal(proposal, 'celtics')).toEqual({
      partnerTeamId: 'lakers',
      outgoingPlayerIds: ['p-star'],
      outgoingAssetIds: ['a-1'],
      incomingPlayerIds: ['p-rival'],
      incomingAssetIds: [],
    });
    expect(selectionFromProposal(proposal, 'bulls')).toBeNull();
  });

  test('filterPlayersByName is case-insensitive and blank keeps everyone', () => {
    const players = [{ displayName: 'Star Player' }, { displayName: 'Bench Guy' }];
    expect(filterPlayersByName(players, 'star')).toEqual([{ displayName: 'Star Player' }]);
    expect(filterPlayersByName(players, '  ')).toHaveLength(2);
    expect(filterPlayersByName(players, 'nobody')).toEqual([]);
  });
});

describe('fantasy draft pool request guard', () => {
  const poolA = [{ playerId: 'a-1' }, { playerId: 'a-2' }];
  const poolB = [{ playerId: 'b-1' }, { playerId: 'b-2' }];

  /** Minimal replica of the component's guarded pool-load state machine. */
  function poolLoader(load: (seasonKey: string) => Promise<{ playerId: string }[]>) {
    const guard = createDraftPoolRequestGuard();
    const machine = {
      players: [] as { playerId: string }[],
      error: null as string | null,
      loading: false,
      seasonKey: '',
      picks: [] as string[],
      async loadPool(seasonKey: string): Promise<void> {
        const requestId = guard.begin(seasonKey);
        const isCurrent = (): boolean => guard.isCurrent(requestId, seasonKey);
        machine.loading = true;
        machine.error = null;
        machine.players = [];
        machine.seasonKey = '';
        machine.picks = [];
        try {
          const players = await load(seasonKey);
          if (!isCurrent()) return;
          machine.players = players;
          machine.seasonKey = seasonKey;
        } catch (error) {
          if (!isCurrent()) return;
          machine.error = error instanceof Error ? error.message : 'Draft pool could not be loaded.';
          machine.players = [];
          machine.seasonKey = '';
        } finally {
          if (isCurrent()) machine.loading = false;
        }
      },
      ready(required: number): boolean {
        return (
          !machine.loading &&
          machine.error === null &&
          machine.seasonKey !== '' &&
          validateFantasyPicks(machine.picks, machine.players, required)
        );
      },
    };
    return machine;
  }

  function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void; reject: (error: Error) => void } {
    let resolve!: (value: T) => void;
    let reject!: (error: Error) => void;
    const promise = new Promise<T>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  }

  test('guard supersedes stale requests and seasons', () => {
    const guard = createDraftPoolRequestGuard();
    const a = guard.begin('2026-27');
    expect(guard.isCurrent(a, '2026-27')).toBe(true);
    const b = guard.begin('2025-26');
    expect(guard.isCurrent(a, '2026-27')).toBe(false);
    expect(guard.isCurrent(b, '2025-26')).toBe(true);
    expect(guard.isCurrent(b, '2026-27')).toBe(false);
    guard.invalidate();
    expect(guard.isCurrent(b, '2025-26')).toBe(false);
  });

  test('delayed A response never overwrites B, and failed B shows no stale A picks', async () => {
    const pendingA = deferred<{ playerId: string }[]>();
    const pendingB = deferred<{ playerId: string }[]>();
    const machine = poolLoader((seasonKey) => (seasonKey === '2026-27' ? pendingA.promise : pendingB.promise));

    const loadA = machine.loadPool('2026-27');
    machine.picks = ['a-1'];
    const loadB = machine.loadPool('2025-26');
    // Starting B cleared A's picks/pool immediately.
    expect(machine.picks).toEqual([]);
    expect(machine.players).toEqual([]);
    expect(machine.ready(1)).toBe(false);

    pendingB.reject(new Error('pool B unavailable'));
    await loadB;
    expect(machine.error).toBe('pool B unavailable');
    expect(machine.players).toEqual([]);

    // A's late success must be ignored: B's error/empty pool stands.
    pendingA.resolve(poolA);
    await loadA;
    expect(machine.error).toBe('pool B unavailable');
    expect(machine.players).toEqual([]);
    expect(machine.picks).toEqual([]);
    expect(machine.ready(1)).toBe(false);
    expect(machine.loading).toBe(false);
  });

  test('current pool validates picks; stale-season and duplicate ids never validate', async () => {
    const machine = poolLoader(async () => poolB);
    await machine.loadPool('2025-26');
    machine.picks = ['b-1'];
    expect(machine.ready(1)).toBe(true);
    // Picks from season A's pool are not in B's loaded pool.
    machine.picks = ['a-1'];
    expect(machine.ready(1)).toBe(false);
    machine.picks = ['b-1', 'b-1'];
    expect(validateFantasyPicks(machine.picks, poolB, 2)).toBe(false);
    expect(validateFantasyPicks(['b-1', 'b-2'], poolB, 2)).toBe(true);
    expect(validateFantasyPicks(['b-1'], poolB, 2)).toBe(false);
  });
});

describe('offseason form normalization', () => {
  test('FA bid defaults omit every optional term', () => {
    const result = normalizeFaBidTerms({ contractType: 'cap-space', salary: 12_000_000, years: 3, option: 'none' });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).toEqual({ contractType: 'cap-space', firstYearSalaryDollars: 12_000_000, years: 3, option: 'none' });
    }
  });

  test('FA bid keeps set terms and rejects out-of-range values', () => {
    const result = normalizeFaBidTerms({
      contractType: 'bird-rights',
      salary: 20_000_000,
      years: 4,
      option: 'player',
      role: 'starter',
      minutes: '32',
      raisePercent: '5',
      noTradeClause: true,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).toMatchObject({ role: 'starter', minutes: 32, raisePercent: 5, noTradeClause: true });
    }
    expect(normalizeFaBidTerms({ contractType: 'cap-space', salary: 1, years: 3, option: 'none', minutes: '49' }).ok).toBe(false);
    expect(normalizeFaBidTerms({ contractType: 'cap-space', salary: 0, years: 3, option: 'none' }).ok).toBe(false);
    expect(normalizeFaBidTerms({ contractType: 'cap-space', salary: 1, years: 6, option: 'none' }).ok).toBe(false);
    expect(normalizeFaBidTerms({ contractType: 'cap-space', salary: 1, years: 3, option: 'none', raisePercent: '9' }).ok).toBe(false);
  });

  test('extension offer keeps blanks blank and validates ranges', () => {
    expect(normalizeExtensionOffer({})).toEqual({ ok: true, value: {} });
    expect(normalizeExtensionOffer({ salaryDollars: '', yearsRemaining: '4' })).toEqual({ ok: true, value: { yearsRemaining: 4 } });
    expect(normalizeExtensionOffer({ salaryDollars: '15000000', yearsRemaining: 2 })).toEqual({
      ok: true,
      value: { salaryDollars: 15_000_000, yearsRemaining: 2 },
    });
    expect(normalizeExtensionOffer({ yearsRemaining: '6' }).ok).toBe(false);
    expect(normalizeExtensionOffer({ salaryDollars: '-5' }).ok).toBe(false);
  });

  test('sign-and-trade requires consideration and forces a guaranteed deal', () => {
    expect(
      normalizeSignAndTradeInput({ playerId: 'p-fa', salary: 18_000_000, years: 3, outgoingPlayerIds: [], outgoingAssetIds: [] }).ok,
    ).toBe(false);
    const result = normalizeSignAndTradeInput({
      playerId: 'p-fa',
      salary: 18_000_000,
      years: 3,
      role: 'rotation',
      minutes: '24',
      outgoingPlayerIds: ['p-star'],
      outgoingAssetIds: [],
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.option).toBe('none');
      expect(result.value).toMatchObject({ role: 'rotation', minutes: 24, outgoingPlayerIds: ['p-star'] });
    }
    expect(
      normalizeSignAndTradeInput({ playerId: 'p-fa', salary: 1, years: 5, outgoingPlayerIds: ['p-star'], outgoingAssetIds: [] }).ok,
    ).toBe(false);
  });
});
