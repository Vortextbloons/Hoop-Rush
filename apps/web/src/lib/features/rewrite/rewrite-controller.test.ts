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
