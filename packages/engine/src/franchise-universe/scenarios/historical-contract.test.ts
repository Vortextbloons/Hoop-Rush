import { describe, expect, test } from 'bun:test';
import {
  OFFSEASON_CAP_LINE_DOLLARS,
  OFFSEASON_FIRST_APRON_DOLLARS,
  franchiseIdSchema,
  playerIdSchema,
  playerVersionId,
  seedFromString,
  seedSchema,
  seasonKeySchema,
} from '@hoop-rush/data-contracts';
import { buildSeasonDraftCandidate } from '@hoop-rush/test-fixtures';
import { maxSalaryDollarsForPlayer, offseasonCapRulesFor } from '../../offseason/index.ts';
import { eraFairSalaryDollarsForPlayer } from '../systems/era-fidelity.ts';
import { historicalContractFor, toUniverseHistoricalPlayer } from './roster-builder.ts';
import type { UniverseHistoricalPlayer } from './types.ts';

const RUN_SEED = seedSchema.parse(seedFromString('historical-contract-test'));

function makePlayer(input: {
  readonly name: string;
  readonly overall: number;
  readonly age?: number;
  readonly draftYear?: number | null;
  readonly draftPick?: number | null;
  readonly isRookie?: boolean;
  readonly mpg?: number;
  readonly usage?: number;
  readonly seasonKey?: string;
}): UniverseHistoricalPlayer {
  const seasonKey = input.seasonKey ?? '2021-22';
  const base = buildSeasonDraftCandidate({ franchiseId: 'lakers', eraId: '2020s', index: 0 });
  const playerId = playerIdSchema.parse(`p-contract-${input.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`);
  return {
    ...base,
    playerId,
    playerVersionId: playerVersionId(playerId, franchiseIdSchema.parse('lakers'), '2020s', seasonKeySchema.parse(seasonKey)),
    franchiseId: franchiseIdSchema.parse('lakers'),
    seasonKey: seasonKeySchema.parse(seasonKey),
    displayName: input.name,
    summaryRatings: { overallRating: input.overall, offenseRating: input.overall, defenseRating: input.overall },
    detailedRatings: { ...base.detailedRatings },
    tendencies: { ...base.tendencies, ...(input.usage === undefined ? {} : { usageRate: input.usage }) },
    anchors: {
      ...(base.anchors ?? {
        gamesPlayed: 72,
        minutesPerGame: input.mpg ?? 30,
        pointsPerGame: 15,
        reboundsPerGame: 4,
        offensiveReboundsPerGame: 1,
        defensiveReboundsPerGame: 3,
        assistsPerGame: 3,
        stealsPerGame: 1,
        blocksPerGame: 0.5,
        turnoversPerGame: 1.5,
        fieldGoalPct: 0.46,
        threePointPct: null,
        freeThrowPct: 0.75,
        threePointAttemptRate: null,
        freeThrowAttemptRate: 0.2,
        threePointPctShrunk: null,
        freeThrowPctShrunk: null,
        threePointPctPrior: null,
        freeThrowPctPrior: null,
        rateShrinkAttempts: 0,
      }),
      gamesPlayed: 72,
      minutesPerGame: input.mpg ?? 30,
      pointsPerGame: 15,
      reboundsPerGame: 4,
    },
    age: input.age ?? 27,
    draftYear: input.draftYear !== undefined ? input.draftYear : 2014,
    draftPick: input.draftPick !== undefined ? input.draftPick : 10,
    isRookie: input.isRookie ?? false,
  };
}

function estimate(player: UniverseHistoricalPlayer, seasonYear = 2021) {
  return historicalContractFor(player, { seasonYear, runSeed: RUN_SEED, specs: [] });
}

describe('historical estimated contracts', () => {
  test('estimated salaries rise with overall and respect max/min rules', () => {
    const salaries = [62, 70, 78, 85, 92, 98].map(
      (overall) => estimate(makePlayer({ name: `p${String(overall)}`, overall })).salaryDollars,
    );
    for (let index = 1; index < salaries.length; index += 1) {
      expect(salaries[index]!).toBeGreaterThan(salaries[index - 1]!);
    }
    const rules = offseasonCapRulesFor(2021, 2021);
    for (const overall of [45, 70, 90, 99]) {
      const player = makePlayer({ name: `b${String(overall)}`, overall, age: 28, draftYear: 2010 });
      const contract = estimate(player);
      const max = maxSalaryDollarsForPlayer({ age: 28, draftYear: 2010 }, 2021, 2021);
      expect(contract.contractSource).toBe('estimated');
      expect(contract.salaryDollars).toBeGreaterThanOrEqual(rules.veteranMinimumDollars);
      expect(contract.salaryDollars).toBeLessThanOrEqual(max);
      expect(contract.salaryScheduleDollars?.length).toBe(contract.yearsRemaining);
      expect(contract.salaryScheduleDollars?.[0]).toBe(contract.salaryDollars);
    }
  });

  test('rookie deals use draft pick scale and team option on multi-year terms', () => {
    const firstPick = estimate(makePlayer({ name: 'first pick', overall: 76, age: 19, draftYear: 2021, draftPick: 1, isRookie: true }));
    const latePick = estimate(makePlayer({ name: 'late pick', overall: 76, age: 19, draftYear: 2021, draftPick: 30, isRookie: true }));
    expect(firstPick.rookieScale).toBe(true);
    expect(firstPick.contractSource).toBe('estimated');
    expect(firstPick.optionType).toBe('team');
    expect(firstPick.yearsRemaining).toBe(4);
    expect(firstPick.rookieScalePick).toBe(1);
    expect(firstPick.salaryDollars).toBeGreaterThan(latePick.salaryDollars);
    expect(latePick.rookieScalePick).toBe(30);

    const oldEraRookie = estimate(
      makePlayer({ name: 'old era rookie', overall: 84, age: 20, draftYear: null, draftPick: null, isRookie: true, seasonKey: '1960-61' }),
      1960,
    );
    expect(oldEraRookie.rookieScale).toBe(true);
    expect(oldEraRookie.optionType).toBe('team');
    expect(oldEraRookie.rookieScalePick).toBeUndefined();
  });

  test('a typical 15-man roster sums near the real ~1.2x-cap payroll, below the first apron', () => {
    // Overall/age/minutes ladder of a median catalog rotation. Both salary
    // models (estimated contracts and era-fair repricing) must price this
    // roster in the real band: above the cap line, below the first apron
    // (158.4M at the normalized $125M cap). Regression guard for the
    // "every team above the apron" drift.
    const ladder: readonly (readonly [number, number, number])[] = [
      [88, 26, 34],
      [84, 29, 32],
      [81, 24, 30],
      [79, 27, 28],
      [77, 31, 26],
      [75, 25, 22],
      [73, 28, 20],
      [71, 33, 18],
      [69, 23, 15],
      [67, 30, 12],
      [65, 26, 10],
      [63, 34, 9],
      [61, 22, 8],
      [59, 29, 8],
      [57, 35, 8],
    ];
    let estimatedPayroll = 0;
    let eraFairPayroll = 0;
    for (const [index, [overall, age, mpg]] of ladder.entries()) {
      const player = makePlayer({ name: `ladder${String(index)}`, overall, age, mpg, draftYear: 2021 - (age - 19) });
      estimatedPayroll += estimate(player).salaryDollars;
      const converted = toUniverseHistoricalPlayer(player, {
        teamId: franchiseIdSchema.parse('lakers'),
        seasonYear: 2021,
        seasonKey: seasonKeySchema.parse('2021-22'),
        runSeed: RUN_SEED,
        specs: [],
      });
      eraFairPayroll += eraFairSalaryDollarsForPlayer(converted, { seasonYear: 2021, baseSeasonYear: 2021 });
    }
    expect(estimatedPayroll).toBeGreaterThan(OFFSEASON_CAP_LINE_DOLLARS);
    expect(estimatedPayroll).toBeLessThan(OFFSEASON_FIRST_APRON_DOLLARS);
    expect(eraFairPayroll).toBeGreaterThan(OFFSEASON_CAP_LINE_DOLLARS * 0.8);
    expect(eraFairPayroll).toBeLessThan(OFFSEASON_FIRST_APRON_DOLLARS);
  });

  test('veteran estimates vary term and never leave a one-year option unresolved', () => {
    const contracts = [21, 24, 28, 31, 35, 39].map((age) =>
      estimate(
        makePlayer({
          name: `vet${String(age)}`,
          overall: age >= 35 ? 82 : 78,
          age,
          draftYear: 2021 - (age - 19),
          draftPick: 12,
          mpg: age >= 35 ? 22 : 30,
        }),
      ),
    );
    expect(contracts.some((contract) => contract.yearsRemaining === 1)).toBe(true);
    expect(contracts.some((contract) => contract.yearsRemaining >= 3)).toBe(true);
    for (const contract of contracts) {
      if (contract.yearsRemaining === 1) expect(contract.optionType).toBe('none');
      expect(contract.contractSource).toBe('estimated');
    }
  });
});
