import { describe, expect, it } from 'bun:test';
import type { SimulationPlayer } from '@hoop-rush/data-contracts';
import { playerIdSchema, SIMULATION_RATINGS, SIMULATION_TENDENCIES } from '@hoop-rush/data-contracts';
import { buildSimulationPlayer, DEFAULT_ERA_SIM_PROFILE } from '@hoop-rush/test-fixtures';
import {
  buildInteractionBlock,
  creationBurdenExtrPressure,
  gravityBonuses,
  interactionBlockSize,
  neutralInteractionBlock,
  shootingThreat,
} from './interactions.ts';
import { prepareTeam } from './prepare.ts';
import { checkGameResult } from './invariants.ts';
import { createEngineContext } from './kernel.ts';
import { simulateGame } from './game.ts';
import { seedSchema } from '@hoop-rush/data-contracts';
import { seedFromString } from '@hoop-rush/test-fixtures';

function player(patch: Omit<Partial<SimulationPlayer>, 'playerId'> & { playerId: string }): SimulationPlayer {
  return buildSimulationPlayer({
    displayName: patch.playerId,
    positions: ['SF'],
    ratings: { ...SIMULATION_RATINGS },
    tendencies: { ...SIMULATION_TENDENCIES },
    ...patch,
    playerId: playerIdSchema.parse(patch.playerId),
  });
}

function elitePasser(id: string): SimulationPlayer {
  return player({
    playerId: id,
    ratings: { ...SIMULATION_RATINGS, ballHandling: 95, passing: 98, offensiveIq: 95 },
    tendencies: { ...SIMULATION_TENDENCIES, pickAndRollBallHandlerRate: 45, passRate: 60 },
  });
}

function rimRunner(id: string): SimulationPlayer {
  return player({
    playerId: id,
    ratings: { ...SIMULATION_RATINGS, ballHandling: 52, passing: 48, offensiveIq: 62, insideScoring: 88 },
    tendencies: { ...SIMULATION_TENDENCIES, pickAndRollBallHandlerRate: 5, passRate: 12 },
  });
}

function shooter(id: string, threePoint: number, rate: number): SimulationPlayer {
  return player({
    playerId: id,
    ratings: { ...SIMULATION_RATINGS, threePoint },
    tendencies: { ...SIMULATION_TENDENCIES, threePointRate: rate, spotUpRate: 35, cutRate: 15 },
  });
}

const profile = DEFAULT_ERA_SIM_PROFILE;

describe('gravity bonuses', () => {
  it('rewards lineups with credible off-ball shooters and excludes the shooter himself', () => {
    const curryLike = shooter('curry', 97, 55);
    const lineup = [player({ playerId: 'big' }), curryLike, shooter('klay', 90, 45), shooter('wing', 82, 35), player({ playerId: 'dray' })];
    const bonuses = gravityBonuses(lineup);
    // The non-shooter big benefits most from everyone else's gravity.
    expect(bonuses[0]![0]).toBeGreaterThan(0.02);
    // Curry's own bonus excludes his own threat, so it is smaller than the big's.
    expect(bonuses[1]![0]).toBeLessThan(bonuses[0]![0]!);
    expect(shootingThreat(curryLike)).toBeGreaterThan(shootingThreat(lineup[0]!));
  });

  it('penalizes a lineup with no credible shooters at the rim', () => {
    const noShooters = gravityBonuses([
      player({
        playerId: 'a',
        ratings: { ...SIMULATION_RATINGS, threePoint: 55 },
        tendencies: { ...SIMULATION_TENDENCIES, threePointRate: 2 },
      }),
      player({
        playerId: 'b',
        ratings: { ...SIMULATION_RATINGS, threePoint: 58 },
        tendencies: { ...SIMULATION_TENDENCIES, threePointRate: 3 },
      }),
      player({
        playerId: 'c',
        ratings: { ...SIMULATION_RATINGS, threePoint: 52 },
        tendencies: { ...SIMULATION_TENDENCIES, threePointRate: 1 },
      }),
      player({
        playerId: 'd',
        ratings: { ...SIMULATION_RATINGS, threePoint: 60 },
        tendencies: { ...SIMULATION_TENDENCIES, threePointRate: 4 },
      }),
      player({
        playerId: 'e',
        ratings: { ...SIMULATION_RATINGS, threePoint: 50 },
        tendencies: { ...SIMULATION_TENDENCIES, threePointRate: 0 },
      }),
    ]);
    expect(noShooters[0]![0]).toBeLessThan(-0.01);
    // Three-point looks suffer less than rim looks from poor spacing.
    expect(noShooters[0]![3]).toBeGreaterThan(noShooters[0]![0]!);
  });
});

describe('creation burden', () => {
  it('spares a high-creation point center forced to initiate', () => {
    const lineup = [elitePasser('p'), rimRunner('r1'), rimRunner('r2'), rimRunner('r3'), rimRunner('r4')];
    const shares = [0.2, 0.2, 0.2, 0.2, 0.2];
    const burden = creationBurdenExtrPressure(lineup, shares);
    expect(burden[0]).toBeLessThan(0.02);
    expect(burden[1]!).toBeGreaterThan(0.02);
    expect(burden[1]!).toBeGreaterThan(burden[0]!);
  });

  it('penalizes every handler on a zero-creator lineup', () => {
    const lineup = [rimRunner('a'), rimRunner('b'), rimRunner('c'), rimRunner('d'), rimRunner('e')];
    const burden = creationBurdenExtrPressure(lineup, [0.2, 0.2, 0.2, 0.2, 0.2]);
    for (const value of burden) expect(value).toBeGreaterThan(0.04);
  });
});

describe('interaction block', () => {
  it('gives an elite passer a positive passed-shot creation bonus vs an average handler', () => {
    const offense = [elitePasser('nash'), rimRunner('a'), rimRunner('b'), rimRunner('c'), rimRunner('d')];
    const defense = offense.map((_, i) => player({ playerId: `def${String(i)}` }));
    const offensePrep = prepareTeam({ teamId: 'o', displayName: 'O', players: offense }, profile, { interactionPass: true });
    const defensePrep = prepareTeam({ teamId: 'd', displayName: 'D', players: defense }, profile, { interactionPass: true });
    const { tables } = buildInteractionBlock({ offense, offensePrep, defense, defensePrep, turnoverBase: offense.map(() => 0.13) });
    const rimCellNash = (0 * 7 + 1) * 5 + 0;
    const rimCellRunner = (1 * 7 + 1) * 5 + 0;
    expect(tables.creationPassed[rimCellNash]).toBeGreaterThan(0.03);
    expect(tables.creationPassed[rimCellRunner]!).toBeLessThan(0.005);
    // Action risk is normalized to a share of the handler budget.
    expect(tables.securityScale[0]).toBeGreaterThan(0.4);
    expect(tables.securityScale[0]).toBeLessThan(1);
    for (const risk of tables.actionRisk) expect(risk).toBeGreaterThanOrEqual(0);
  });

  it('deters rim attempts more against an elite rim-protection lineup', () => {
    const offense = [
      player({ playerId: 'p0' }),
      player({ playerId: 'p1' }),
      player({ playerId: 'p2' }),
      player({ playerId: 'p3' }),
      player({ playerId: 'p4' }),
    ];
    const offensePrep = prepareTeam({ teamId: 'o', displayName: 'O', players: offense }, profile, { interactionPass: true });
    const gobertLineup = [
      player({ playerId: 'g', ratings: { ...SIMULATION_RATINGS, block: 98, interiorDefense: 96, defensiveIq: 92 } }),
      player({ playerId: 'x1', ratings: { ...SIMULATION_RATINGS, block: 85, interiorDefense: 88 } }),
      player({ playerId: 'x2' }),
      player({ playerId: 'x3' }),
      player({ playerId: 'x4' }),
    ];
    const weakLineup = offense.map((_, i) =>
      player({ playerId: `w${String(i)}`, ratings: { ...SIMULATION_RATINGS, block: 55, interiorDefense: 58 } }),
    );
    const vsGobert = buildInteractionBlock({
      offense,
      offensePrep,
      defense: gobertLineup,
      defensePrep: prepareTeam({ teamId: 'g', displayName: 'G', players: gobertLineup }, profile, { interactionPass: true }),
      turnoverBase: offense.map(() => 0.13),
    }).tables;
    const vsWeak = buildInteractionBlock({
      offense,
      offensePrep,
      defense: weakLineup,
      defensePrep: prepareTeam({ teamId: 'w', displayName: 'W', players: weakLineup }, profile, { interactionPass: true }),
      turnoverBase: offense.map(() => 0.13),
    }).tables;
    const isolationCell = 0 * 7 + 0;
    expect(vsGobert.rimDeterrence[isolationCell]).toBeGreaterThan(0.08);
    expect(vsWeak.rimDeterrence[isolationCell]).toBeLessThan(0.02);
  });

  it('neutral block has the exact wire size with unit pace factors', () => {
    const block = neutralInteractionBlock(5);
    expect(block).toHaveLength(interactionBlockSize(5));
    const cells = 7 * 5;
    const paceOffset = 5 * cells * 2 + 5 * 7 * 2 + 35 + 5 + 5 * 2;
    expect(block[paceOffset]).toBe(1);
    expect(block[paceOffset + 1]).toBe(1);
    expect(block[paceOffset + 7]).toBe(0);
  });
});

describe('interaction-pass accounting', () => {
  it('keeps full game accounting invariants under the interaction pass', () => {
    const context = createEngineContext();
    const result = simulateGame(
      {
        schemaVersion: 2,
        seed: seedSchema.parse(seedFromString('interaction-accounting')),
        gameNumber: 1,
        dataVersion: 'fixture-data-v1',
        profile,
        home: {
          teamId: 'home',
          displayName: 'Home',
          players: [
            elitePasser('h1'),
            shooter('h2', 88, 40),
            rimRunner('h3'),
            player({ playerId: 'h4' }),
            player({ playerId: 'h5', ratings: { ...SIMULATION_RATINGS, block: 95, interiorDefense: 92 } }),
          ],
        },
        away: {
          teamId: 'away',
          displayName: 'Away',
          players: [
            player({ playerId: 'a1' }),
            player({ playerId: 'a2' }),
            shooter('a3', 90, 45),
            rimRunner('a4'),
            player({ playerId: 'a5' }),
          ],
        },
      },
      context,
    );
    expect(checkGameResult(result)).toEqual([]);
  });
});
