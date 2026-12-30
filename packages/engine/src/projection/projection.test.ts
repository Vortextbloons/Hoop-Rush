import { describe, expect, it } from 'bun:test';
import {
  DEFAULT_ERA_SIM_PROFILE,
  buildEraSimulationProfile,
  buildLegalSimulationTeam,
  buildSimulationPlayer,
} from '@hoop-rush/test-fixtures';
import type {
  BaseFiveProjectionInput,
  ProjectionModelArtifact,
  ProjectionReferenceFive,
  SimulationPlayer,
} from '@hoop-rush/data-contracts';
import {
  PROJECTION_MODEL_VERSION,
  PROJECTION_SLOTS,
  baseFiveProjectionSchema,
  contentHashSchema,
  eraIdSchema,
  playerIdSchema,
} from '@hoop-rush/data-contracts';
import { prepareTeam } from '../sim/prepare.ts';
import { projectBaseFive } from './base.ts';
import { projectExpectedLedger, projectExpectedScoring } from './expected-ledger.ts';
import { normalizeValue } from './normalize.ts';
import { identifyWeaknesses } from './weaknesses.ts';

type ProjectionWeaknessPolicy = ProjectionModelArtifact['weaknesses'][number];

const close = (a: number, b: number, tolerance = 1e-6): boolean => Math.abs(a - b) <= tolerance;
const sum = (values: readonly number[]): number =>
  values.reduce((total, value) => total + value, 0);

function referenceFive(
  referenceId: string,
  archetype: ProjectionReferenceFive['archetype'],
  hashByte: string,
): ProjectionReferenceFive {
  const players = buildLegalSimulationTeam().players;
  return {
    referenceId,
    archetype,
    eraId: eraIdSchema.parse('1990s'),
    referenceHash: contentHashSchema.parse(hashByte.repeat(64)),
    players: players as unknown as ProjectionReferenceFive['players'],
  };
}

const policy = (code: string, threshold: number, minSide: boolean): ProjectionWeaknessPolicy => ({
  code,
  severity: 'major',
  threshold,
  weight: 1,
  minSide,
  message: `${code} {value} vs floor {threshold}`,
});

function model(weaknesses: readonly ProjectionWeaknessPolicy[]): ProjectionModelArtifact {
  const archetypeIds = ['perimeter', 'interior', 'pressure', 'size-switch'] as const;
  return {
    schemaVersion: 1,
    modelVersion: PROJECTION_MODEL_VERSION,
    dataVersion: 'data-v1',
    ratingsVersion: 'ratings-v1',
    engineVersion: 'engine-v1',
    eraProfileVersions: { '1990s': DEFAULT_ERA_SIM_PROFILE.profileVersion },
    references: {
      '1990s': {
        neutral: referenceFive('ref-neutral', 'neutral', 'a'),
        archetypes: archetypeIds.map((archetype, index) =>
          referenceFive(`ref-${archetype}`, archetype, String(index + 1)),
        ),
      },
    },
    scales: {},
    componentWeights: {},
    weights: { basketballMean: 0.4, rotationMean: 0.35, robustnessMean: 0.25 },
    weaknesses,
    search: {},
    cohorts: {},
    monotonicGates: [
      { code: 'gate', driver: 'creation', output: 'netRating', description: 'gate' },
    ],
  } as unknown as ProjectionModelArtifact;
}

function lineupPlayers(): readonly SimulationPlayer[] {
  return PROJECTION_SLOTS.map((slot, index) =>
    buildSimulationPlayer({
      playerId: playerIdSchema.parse(`u-${slot.toLowerCase()}-${String(index)}`),
      displayName: `User ${slot}`,
      positions: [slot],
    }),
  );
}

function validInput(overrides: Partial<BaseFiveProjectionInput> = {}): BaseFiveProjectionInput {
  const players = lineupPlayers();
  return {
    lineup: PROJECTION_SLOTS.map((slot, index) => ({
      slot,
      player: players[index] as SimulationPlayer,
    })),
    eraProfile: DEFAULT_ERA_SIM_PROFILE,
    model: model([policy('creation', 35, true), policy('defense', 35, true)]),
    ...overrides,
  } as BaseFiveProjectionInput;
}

describe('projection normalization', () => {
  it('centers the baseline at 50, scales by perPoint, and clamps to bounds', () => {
    expect(normalizeValue(55, 55, 1)).toBe(50);
    expect(normalizeValue(65, 55, 2)).toBe(55);
    expect(normalizeValue(1000, 55, 1)).toBe(100);
    expect(normalizeValue(-1000, 55, 1)).toBe(0);
    expect(normalizeValue(1000, 55, 1, 10, 90)).toBe(90);
    expect(normalizeValue(-1000, 55, 1, 10, 90)).toBe(10);
    // A zero perPoint must not divide by zero: the guard saturates to the bound.
    expect(normalizeValue(56, 55, 0)).toBe(100);
    expect(Number.isFinite(normalizeValue(55, 55, 0))).toBe(true);
  });
});

describe('projection weaknesses', () => {
  const weakModel = model([
    policy('creation', 35, true),
    policy('foulExposure', 10, false),
    policy('spacing', 30, true),
  ]);

  it('flags only violated sides, treats the threshold as passing, and skips missing values', () => {
    const found = identifyWeaknesses(weakModel, { creation: 20, foulExposure: 42 });
    expect(found.map((weakness) => weakness.code)).toEqual(['creation', 'foulExposure']);
    expect(found[0]).toMatchObject({ severity: 'major', threshold: 35, value: 20 });
    expect(found[0]?.evidence[0]).toBe('creation 20.0 vs floor 35');
    expect(identifyWeaknesses(weakModel, { creation: 35, foulExposure: 10, spacing: 90 })).toEqual(
      [],
    );
    expect(identifyWeaknesses(weakModel, {})).toEqual([]);
  });
});

describe('projectBaseFive', () => {
  it('produces a schema-valid, deterministic projection with consistent ratings', () => {
    const first = projectBaseFive(validInput());
    const second = projectBaseFive(validInput());
    expect(second).toEqual(first);
    expect(first.digest).toBe(second.digest);
    expect(first.inputDigest).toBe(second.inputDigest);
    expect(() => baseFiveProjectionSchema.parse(first)).not.toThrow();
    expect(first.ratings.offensiveRating).toBe(first.offense.ledger.points);
    expect(first.ratings.defensiveRatingAllowed).toBe(first.defense.ledger.points);
    expect(first.ratings.netRating).toBe(
      first.ratings.offensiveRating - first.ratings.defensiveRatingAllowed,
    );
    expect(first.ratings.expectedPossessions).toBe(100);
    expect(first.lineup.map((entry) => entry.slot)).toEqual([...PROJECTION_SLOTS]);
  });

  it('keeps every ledger and score finite and inside its contracted bounds', () => {
    const projection = projectBaseFive(validInput());
    for (const side of [projection.offense, projection.defense]) {
      for (const value of Object.values(side.ledger)) {
        expect(Number.isFinite(value)).toBe(true);
      }
      for (const pct of [
        side.ledger.fieldGoalPct,
        side.ledger.threePointPct,
        side.ledger.turnoverRate,
        side.ledger.offensiveReboundRate,
      ]) {
        expect(pct).toBeGreaterThanOrEqual(0);
        expect(pct).toBeLessThanOrEqual(1);
      }
      for (const score of [side.spacing.score, side.creation.score, side.defense.score]) {
        expect(score).toBeGreaterThanOrEqual(0);
        expect(score).toBeLessThanOrEqual(100);
      }
      expect(side.ledger.possessions).toBe(100);
      expect(side.ledger.points).toBeGreaterThan(0);
      expect(side.ledger.fieldGoalAttempts).toBeGreaterThan(0);
    }
  });

  it('surfaces model weaknesses only when the component crosses the policy floor', () => {
    const strict = projectBaseFive(validInput({ model: model([policy('creation', 99, true)]) }));
    expect(strict.weaknesses.map((weakness) => weakness.code)).toContain('creation');
    const lenient = projectBaseFive(validInput({ model: model([policy('creation', 0, true)]) }));
    expect(lenient.weaknesses).toEqual([]);
    const archetype = projectBaseFive(validInput({ referenceId: 'ref-pressure' }));
    expect(archetype.referenceId).toBe('ref-pressure');
    expect(archetype.digest).not.toBe(strict.digest);
  });

  it('rejects missing slots, duplicate players, and illegal slot fills', () => {
    const players = lineupPlayers();
    const missing = validInput({
      lineup: [
        { slot: 'PG', player: players[0] as SimulationPlayer },
        { slot: 'PG', player: players[1] as SimulationPlayer },
        { slot: 'SF', player: players[2] as SimulationPlayer },
        { slot: 'PF', player: players[3] as SimulationPlayer },
        { slot: 'C', player: players[4] as SimulationPlayer },
      ] as unknown as BaseFiveProjectionInput['lineup'],
    });
    expect(() => projectBaseFive(missing)).toThrow(/missing slot SG/);

    const duplicatePlayer = players[0] as SimulationPlayer;
    const duplicate = validInput({
      lineup: [
        { slot: 'PG', player: duplicatePlayer },
        { slot: 'SG', player: duplicatePlayer },
        { slot: 'SF', player: players[2] as SimulationPlayer },
        { slot: 'PF', player: players[3] as SimulationPlayer },
        { slot: 'C', player: players[4] as SimulationPlayer },
      ] as unknown as BaseFiveProjectionInput['lineup'],
    });
    expect(() => projectBaseFive(duplicate)).toThrow(/duplicate player/);

    const illegal = validInput({
      lineup: [
        { slot: 'PG', player: players[4] as SimulationPlayer },
        { slot: 'SG', player: players[1] as SimulationPlayer },
        { slot: 'SF', player: players[2] as SimulationPlayer },
        { slot: 'PF', player: players[3] as SimulationPlayer },
        { slot: 'C', player: players[0] as SimulationPlayer },
      ] as unknown as BaseFiveProjectionInput['lineup'],
    });
    expect(() => projectBaseFive(illegal)).toThrow(/cannot fill PG/);
    expect(() => projectBaseFive(validInput({ referenceId: 'ref-nope' }))).toThrow(
      /unknown reference/,
    );
    expect(() =>
      projectBaseFive(
        validInput({
          eraProfile: buildEraSimulationProfile({ eraId: eraIdSchema.parse('2010s') }),
        }),
      ),
    ).toThrow(/no reference set/);
  });
});

describe('expected ledger accounting', () => {
  const projection = projectBaseFive(validInput());

  it('balances makes, attempts, points, and distributions per 100 possessions', () => {
    for (const side of [projection.offense, projection.defense]) {
      const ledger = side.ledger;
      expect(
        close(ledger.fieldGoalAttempts, ledger.twoPointAttempts + ledger.threePointAttempts),
      ).toBe(true);
      expect(close(ledger.fieldGoalMakes, ledger.twoPointMakes + ledger.threePointMakes)).toBe(
        true,
      );
      expect(
        close(
          ledger.points,
          2 * ledger.twoPointMakes + 3 * ledger.threePointMakes + ledger.freeThrowMakes,
        ),
      ).toBe(true);
      expect(
        close(
          ledger.effectiveFieldGoalPct,
          (ledger.fieldGoalMakes + 0.5 * ledger.threePointMakes) / ledger.fieldGoalAttempts,
        ),
      ).toBe(true);
      expect(close(sum(Object.values(side.actions)), 1)).toBe(true);
      expect(close(sum(Object.values(side.zones)), 1)).toBe(true);
      expect(close(sum(Object.values(side.shooters)), 1)).toBe(true);
      expect(close(sum(side.players.map((player) => player.usageShare)), 1)).toBe(true);
      expect(close(sum(Object.values(side.creation.initiatorShare)), 1)).toBe(true);
      expect(
        close(sum(side.players.map((player) => player.expectedPoints)), ledger.points, 1e-4),
      ).toBe(true);
      expect(
        close(
          sum(side.players.map((player) => player.expectedShots)),
          ledger.fieldGoalAttempts,
          1e-4,
        ),
      ).toBe(true);
      const causes = side.turnoverCauses;
      expect(close(causes.stealShare + causes.nonStealShare, 1)).toBe(true);
      expect(close(causes.expectedSteals + causes.expectedOther, ledger.turnovers)).toBe(true);
    }
  });

  it('agrees between the full ledger and the points-only fast path, with crossed steals', () => {
    const offense = {
      teamId: 'u',
      displayName: 'User',
      players: [...lineupPlayers()],
    };
    const reference = buildLegalSimulationTeam();
    const profile = DEFAULT_ERA_SIM_PROFILE;
    const matchup = {
      team: offense,
      prep: prepareTeam(offense, profile),
      opponent: reference,
      opponentPrep: prepareTeam(reference, profile),
      profile,
    };
    const full = projectExpectedLedger(matchup);
    const [scoringOffense, scoringDefense] = projectExpectedScoring(matchup);
    expect(scoringOffense.points).toBe(full.offense.ledger.points);
    expect(scoringDefense.points).toBe(full.defense.ledger.points);
    expect(full.offense.ledger.steals).toBe(full.defense.turnoverCauses.expectedSteals);
    expect(full.defense.ledger.steals).toBe(full.offense.turnoverCauses.expectedSteals);
    expect(full.offense.players).toHaveLength(5);
    expect(close(full.offense.aggregateMakePct, full.offense.ledger.fieldGoalPct)).toBe(true);
  });
});
