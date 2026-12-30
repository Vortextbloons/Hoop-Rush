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
