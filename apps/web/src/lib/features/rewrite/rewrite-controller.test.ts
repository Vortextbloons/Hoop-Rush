import { describe, expect, test } from 'bun:test';
import { seedSchema, type RewriteRunState } from '@hoop-rush/data-contracts';
import { RewriteController } from './rewrite-controller.svelte.ts';

function minimalState(overrides: Partial<RewriteRunState> = {}): RewriteRunState {
  return {
    schemaVersion: 1,
    runId: 'rewrite-run-1',
    runSeed: seedSchema.parse('0123456789abcdef'),
    scenarioId: '1995-96-bulls',
    status: 'active',
    createdAtIso: '2026-01-01T00:00:00.000Z',
    updatedAtIso: '2026-01-01T00:00:00.000Z',
    completedAtIso: null,
    coaching: {
      systemId: 'triangle',
      gameplan: { pace: 2, helpDefense: 2, crashBoards: 2, runSets: 4, defensiveAggression: 2 },
      defaultEmphasis: 'balanced',
      trainingFocus: 'conditioning',
      developmentPlayerId: null,
      tiers: {},
    },
    identityFit: 92,
    playbookMastery: 35,
    completedRegularSlots: 0,
    games: [],
    health: {},
    playoffs: { series: [], championTeamId: null, userFinish: null },
    emphasisOverride: null,
    ...overrides,
  };
}

describe('RewriteController.openRun', () => {
  test('opens the freshest stored state and reports a deleted run without switching', async () => {
    const stale = minimalState();
    const fresh = minimalState({
      updatedAtIso: '2026-01-02T00:00:00.000Z',
      completedRegularSlots: 7,
    });
    let putActivations = 0;
    const rewriteRepository = {
      loadRun: () => Promise.resolve(fresh),
      activateExistingRun: (runId: string) => Promise.resolve(runId === fresh.runId ? fresh : null),
      activateNewRun: () => {
        putActivations += 1;
        return Promise.resolve();
      },
    };
    const controller = new RewriteController({
      repositories: { rewriteRepository } as never,
    });
    try {
      controller.activeRun = stale;
      controller.activeRunId = stale.runId;

      await controller.openRun(fresh.runId);
      // The cached copy is ignored and the put-based activation is not used
      // for an existing run.
      expect(controller.activeRun).toBe(fresh);
      expect(controller.activeRunId).toBe(fresh.runId);
      expect(controller.error).toBeNull();
      expect(putActivations).toBe(0);

      await controller.openRun('deleted-run');
      expect(controller.error).toBe('That Rewrite save could not be found.');
      expect(controller.activeRunId).toBe(fresh.runId);
      expect(controller.activeRun).toBe(fresh);
      expect(putActivations).toBe(0);
    } finally {
      controller.dispose();
    }
  });
});

describe('RewriteController minutes', () => {
  test('rapid minute edits accumulate optimistically and persist coalesced', async () => {
    const fakeScenario = {
      id: '1995-96-bulls',
      teamId: 'bulls',
      nativeSystem: 'triangle',
      realPlayoffFinish: 'champion',
      realChampion: true,
      realWins: 72,
      realLosses: 10,
      realPlayoffWins: 15,
      realPlayoffPointDifferential: 100,
      fidelityMarginWins: 5,
      teams: [
        {
          teamId: 'bulls',
          roster: [{ playerId: 'p1' }, { playerId: 'p2' }],
        },
      ],
    } as never;
    const saves: RewriteRunState[] = [];
    const rewriteRepository = {
      saveRun: (state: RewriteRunState) => {
        saves.push(state);
        return new Promise<void>((resolve) => setTimeout(resolve, 30));
      },
    };
    const controller = new RewriteController({
      repositories: { rewriteRepository } as never,
    });
    try {
      const base = minimalState();
      base.coaching = { ...base.coaching, tiers: { p1: 'rotation' }, minuteTargets: { p1: 20 } };
      controller.catalog = { scenarios: [fakeScenario] } as never;
      controller.activeRun = base;
      controller.activeRunId = base.runId;

      // Fire edits without awaiting between them, like fast stepper clicks.
      void controller.setPlayerMinutes('p1', 21);
      void controller.setPlayerMinutes('p1', 22);
      void controller.setPlayerMinutes('p1', 23);
      // Optimistic: the latest value is visible immediately, none are lost.
      const targetsOf = (state: RewriteRunState | null) => state?.coaching.minuteTargets;
      expect(targetsOf(controller.activeRun)).toEqual({ p1: 23 });

      await controller.setPlayerMinutes('p1', 24);
      expect(targetsOf(controller.activeRun)).toEqual({ p1: 24 });
      await new Promise((resolve) => setTimeout(resolve, 80));
      expect(saves.at(-1)?.coaching.minuteTargets).toEqual({ p1: 24 });
      // Slow persists coalesce instead of writing every intermediate value.
      expect(saves.length).toBeLessThan(4);

      await controller.clearPlayerMinutes('p1');
      expect(targetsOf(controller.activeRun)).toBeUndefined();

      await controller.setMinuteTargets({ p1: 99, p2: -3 });
      expect(targetsOf(controller.activeRun)).toEqual({ p1: 40, p2: 0 });
      expect(controller.error).toBeNull();
    } finally {
      controller.dispose();
    }
  });
});

describe('RewriteController.simulatePlayoffSeries', () => {
  const USER = 'bulls';
  const OPPONENT = 'celtics';

  function seriesGame(winnerTeamId: string, ordinal: number) {
    const homeTeamId = USER;
    const awayTeamId = OPPONENT;
    return {
      gameId: `rw-r1-e0-g${String(ordinal)}`,
      gameOrdinal: ordinal,
      homeTeamId,
      awayTeamId,
      dayOffset: 0,
      homePoints: winnerTeamId === homeTeamId ? 110 : 100,
      awayPoints: winnerTeamId === awayTeamId ? 110 : 100,
      winnerTeamId,
    };
  }

  function userPlayoffGame(ordinal: number) {
    return {
      gameId: `rw-user-g${String(ordinal)}`,
      phase: 'playoff',
      round: 1,
      seriesId: 'r1-e0',
      slot: 0,
      homeTeamId: USER,
      awayTeamId: OPPONENT,
      homePoints: 110,
      awayPoints: 100,
    } as never;
  }

  function seriesWithWinners(round: number, winners: readonly string[]) {
    return {
      seriesId: round === 1 ? 'r1-e0' : 'r2-e0',
      round,
      seriesSlot: 0,
      highSeed: 1,
      lowSeed: 8,
      highTeamId: USER,
      lowTeamId: OPPONENT,
      games: winners.map((winner, index) => seriesGame(winner, index + 1)),
    };
  }

  function playoffState(
    series: ReturnType<typeof seriesWithWinners>[],
    games: RewriteRunState['games'] = [],
  ): RewriteRunState {
    return minimalState({
      completedRegularSlots: 82,
      games,
      playoffs: { series, championTeamId: null, userFinish: null },
    });
  }

  function controllerWithScriptedWorker(firstRoundBestOf: 5 | 7, steps: RewriteRunState[]) {
    const scenario = {
      id: '1995-96-bulls',
      teamId: USER,
      eraId: '1990s',
      nativeSystem: 'triangle',
      firstRoundBestOf,
      realPlayoffFinish: 'champion',
      realChampion: true,
      realWins: 72,
      realLosses: 10,
      realPlayoffWins: 15,
      realPlayoffLosses: 3,
      realPlayoffPointDifferential: 100,
      fidelityMarginWins: 5,
      teams: [
        { teamId: USER, displayName: 'Chicago Bulls', abbreviation: 'CHI', roster: [] },
        { teamId: OPPONENT, displayName: 'Boston Celtics', abbreviation: 'BOS', roster: [] },
      ],
    } as never;
    const progressTotals: (number | undefined)[] = [];
    let calls = 0;
    const controller = new RewriteController({
      repositories: {
        rewriteRepository: { saveRun: () => Promise.resolve() },
      } as never,
      createWorker: (() => ({
        simulatePlayoff: () => {
          progressTotals.push(controller.progress?.total);
          const next = steps[calls];
          calls += 1;
          if (next === undefined) throw new Error('unexpected extra playoff step');
          return Promise.resolve(next);
        },
        dispose: () => undefined,
      })) as never,
      loadManifest: () => Promise.resolve({ eraSimulationProfiles: [{ eraId: '1990s' }] } as never),
      loadEraProfile: () => Promise.resolve({} as never),
    });
    controller.catalog = { scenarios: [scenario] } as never;
    controller.setSimSpeed('fast');
    return { controller, calls: () => calls, progressTotals };
  }

  test('stops on the clinching win of a best-of-five first round (3 wins)', async () => {
    const clinched = playoffState(
      [seriesWithWinners(1, [USER, USER, OPPONENT, USER])],
      [userPlayoffGame(4)],
    );
    const { controller, calls, progressTotals } = controllerWithScriptedWorker(5, [clinched]);
    try {
      controller.activeRun = playoffState([seriesWithWinners(1, [USER, USER, OPPONENT])]);
      controller.activeRunId = controller.activeRun.runId;

      await controller.simulatePlayoffSeries();

      // Engine wins-needed is 3 in a bo5 opener: one worker step clinches and
      // the loop stops instead of playing toward a 4th win.
      expect(calls()).toBe(1);
      expect(progressTotals).toEqual([2]);
      expect(controller.error).toBeNull();
      expect(controller.activeRun.playoffs.series[0]?.games).toHaveLength(4);
    } finally {
      controller.dispose();
    }
  });

  test('later rounds stay best-of-seven even in a best-of-five scenario', async () => {
    const stillTiedAhead = playoffState([seriesWithWinners(2, [USER, USER, USER, OPPONENT])]);
    const clinched = playoffState(
      [seriesWithWinners(2, [USER, USER, USER, OPPONENT, USER])],
      [userPlayoffGame(5)],
    );
    const { controller, calls, progressTotals } = controllerWithScriptedWorker(5, [
      stillTiedAhead,
      clinched,
    ]);
    try {
      controller.activeRun = playoffState([seriesWithWinners(2, [USER, USER, USER, OPPONENT])]);
      controller.activeRunId = controller.activeRun.runId;

      await controller.simulatePlayoffSeries();

      // 3 wins do not close a round-2 series; the loop advances the sibling
      // step and stops only once the 4th win lands.
      expect(calls()).toBe(2);
      expect(progressTotals).toEqual([3, 3]);
      expect(controller.error).toBeNull();
    } finally {
      controller.dispose();
    }
  });

  test('stops catching up once the next round series exists', async () => {
    const nextRoundReady = playoffState([
      seriesWithWinners(1, [USER, USER, USER]),
      seriesWithWinners(2, []),
    ]);
    const { controller, calls, progressTotals } = controllerWithScriptedWorker(5, [nextRoundReady]);
    try {
      controller.activeRun = playoffState([seriesWithWinners(1, [USER, USER, USER])]);
      controller.activeRunId = controller.activeRun.runId;

      await controller.simulatePlayoffSeries();

      expect(calls()).toBe(1);
      expect(progressTotals).toEqual([7]);
      expect(controller.error).toBeNull();
      expect(controller.activeRun.playoffs.series).toHaveLength(2);
    } finally {
      controller.dispose();
    }
  });
});
