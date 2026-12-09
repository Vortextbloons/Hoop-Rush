import { expect, test } from 'bun:test';
import {
  FULL_COURT_HEALTH_VERSION,
  eraSimulationProfileSchema,
  hoopLegacySeasonCheckpointSchema,
  parseModernRoster,
  seedSchema,
  type HoopLegacySeasonCheckpoint,
  type HoopLegacyUniverse,
  type SimulationPlayer,
} from '@hoop-rush/data-contracts';
import { hoopLegacySeasonDayBase, hoopLegacyStandardPresetBuild } from '@hoop-rush/engine';
import {
  createHoopLegacyUniverse,
  openHoopLegacyOffseasonPlans,
  startHoopLegacyCareer,
} from './index.ts';
import { MemoryHoopLegacySeasonRepository, createSeasonSimulators } from './season-test-support.ts';

const SEED = seedSchema.parse('0123456789abcdef'.repeat(2));
const CREATED_AT = '2026-11-28T12:00:00.000Z';
const STARTED_AT = '2026-11-28T13:00:00.000Z';

async function loadPackagedRoster() {
  const file = Bun.file(
    new URL('../../../../apps/web/static/data/modern-roster.json', import.meta.url),
  );
  return parseModernRoster(await file.json());
}

async function loadPackagedProfile() {
  const file = Bun.file(
    new URL('../../../../apps/web/static/data/era-sim/2020s.json', import.meta.url),
  );
  return eraSimulationProfileSchema.parse(await file.json());
}

function controlledAddition(universe: HoopLegacyUniverse): {
  readonly franchiseId: string;
  readonly player: SimulationPlayer;
} {
  const career = universe.career ?? null;
  if (career === null) throw new Error('missing career');
  const league = universe.league;
  if (league?.version === 1) {
    const addition = league.additions.find(
      (candidate) => candidate.player.playerId === career.controlledPlayerId,
    );
    if (addition !== undefined) {
      return { franchiseId: addition.franchiseId, player: addition.player };
    }
  } else if (league?.version === 2) {
    for (const team of league.teams) {
      const state = team.roster.find(
        (candidate) => candidate.player.playerId === career.controlledPlayerId,
      );
      if (state !== undefined) {
        return { franchiseId: team.franchiseId, player: state.player };
      }
    }
  }
  throw new Error('missing controlled addition');
}

function completeSeason(input: {
  readonly universe: HoopLegacyUniverse;
  readonly addition: ReturnType<typeof controlledAddition>;
  readonly injuredForDays: number;
}): HoopLegacySeasonCheckpoint {
  const [firstFranchise, secondFranchise] = input.universe.pinnedRoster.franchises;
  if (firstFranchise === undefined || secondFranchise === undefined) {
    throw new Error('missing franchises');
  }
  const opener = hoopLegacySeasonDayBase(2);
  const health =
    input.injuredForDays <= 0
      ? undefined
      : {
          [input.addition.franchiseId]: {
            version: FULL_COURT_HEALTH_VERSION,
            teamId: input.addition.franchiseId,
            throughDay: 180,
            players: {
              [input.addition.player.playerId]: {
                loadBasisPoints: 0,
                availableFromDay: opener + input.injuredForDays,
              },
            },
          },
        };
  return hoopLegacySeasonCheckpointSchema.parse({
    schemaVersion: 1,
    universeId: input.universe.universeId,
    seasonKey: input.universe.seasonKey,
    stage: 'complete',
    pendingDecision: null,
    playoffGamesPlayed: 0,
    championFranchiseId: firstFranchise.franchiseId,
    runnerUpFranchiseId: secondFranchise.franchiseId,
    summaryId: 'season-summary-plan-test',
    completedAtIso: STARTED_AT,
    updatedAtIso: STARTED_AT,
    ...(health === undefined ? {} : { health }),
  });
}

async function createdCareer() {
  const [roster, profile] = await Promise.all([loadPackagedRoster(), loadPackagedProfile()]);
  const universeId = 'plan-context-universe';
  const repository = new MemoryHoopLegacySeasonRepository();
  await createHoopLegacyUniverse(
    {
      universeId,
      universeKind: 'standard',
      seed: SEED,
      roster,
      profile,
      createdAtIso: CREATED_AT,
    },
    { repository },
  );
  const career = await startHoopLegacyCareer(
    {
      universeId,
      expectedRevision: 0,
      commandId: `${universeId}-career`,
      build: hoopLegacyStandardPresetBuild({ displayName: 'Plan Guard' }),
      startedAtIso: STARTED_AT,
    },
    { repository },
  );
  if (career.kind !== 'committed') throw new Error('expected a committed career');
  return { universeId, repository, universe: career.universe };
}

test('projection reads the saved health review and recommends recovery for an injured athlete', async () => {
  const { universeId, repository, universe } = await createdCareer();
  const addition = controlledAddition(universe);
  const injured = completeSeason({
    universe,
    addition,
    injuredForDays: 40,
  });
  repository.season = injured;
  const dependencies = { repository, ...createSeasonSimulators() };

  const plans = await openHoopLegacyOffseasonPlans({ universeId }, dependencies);
  expect(plans).not.toBeNull();
  expect(plans?.health.available).toBe(false);
  expect(plans?.health.reason).toBe('injury');
  expect(plans?.seasonKey).toBe(universe.seasonKey);
  expect(plans?.options.find((option) => option.recommended)?.planId).toBe('get-your-legs-back');
  const recovery = plans?.options.find((option) => option.planId === 'get-your-legs-back');
  expect(recovery?.roleRationale).toContain('40 more days');
  expect(plans?.options.some((option) => option.planId === 'custom')).toBe(true);

  const healthy = completeSeason({
    universe,
    addition,
    injuredForDays: 0,
  });
  repository.season = healthy;
  const healthyPlans = await openHoopLegacyOffseasonPlans({ universeId }, dependencies);
  expect(healthyPlans?.health.available).toBe(true);
  expect(
    healthyPlans?.options.find((option) => option.planId === 'get-your-legs-back')?.recommended,
  ).toBe(false);
  expect(healthyPlans?.bankedDevelopmentPoints).toBe(0);
});
