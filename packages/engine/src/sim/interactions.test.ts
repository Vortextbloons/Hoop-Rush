import { describe, expect, it } from 'bun:test';
import type { SimulationPlayer } from '@hoop-rush/data-contracts';
import { contentHashSchema, playerIdSchema, SIMULATION_RATINGS, SIMULATION_TENDENCIES } from '@hoop-rush/data-contracts';
import { buildSimulationPlayer, DEFAULT_ERA_SIM_PROFILE } from '@hoop-rush/test-fixtures';
import {
  buildInteractionBlock,
  creationBurdenExtrPressure,
  gravityBonuses,
  interactionBlockOffsets,
  interactionBlockSize,
  interiorGravityThreat,
  neutralInteractionBlock,
  shootingThreat,
} from './interactions.ts';
import { defenderWeightedTable } from './usage.ts';
import { prepareTeam, roleDisciplineLineupRamp } from './prepare.ts';
import { checkGameResult } from './invariants.ts';
import { createEngineContext } from './kernel.ts';
import { createGameBatchSimulator, simulateGame } from './game.ts';
import { simulateRecordedGame } from './tape.ts';
import { buildLegalSimulationTeam } from '@hoop-rush/test-fixtures';
import { canonicalJsonData, seedSchema, type GameResult, type GameTapeEvent } from '@hoop-rush/data-contracts';
import { gameDigest64 } from './digests.ts';

// Digest domains pinned by the regression expectations below.
const duelGameResultDigest = (result: GameResult) => gameDigest64('fixed-five-duel-result', canonicalJsonData(result));
const duelGameTapeDigest = (tape: readonly GameTapeEvent[]) => gameDigest64('fixed-five-duel-tape', canonicalJsonData(tape));
import { seedFromString } from '@hoop-rush/test-fixtures';
import { createRng, type Rng } from './rng.ts';
import { createGameState, createTripContext, resolveTrip } from './possession.ts';
import { shotVolumePenalty } from './offense.ts';
import { GameRecorder } from './recorder.ts';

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

function injectedRng(seed: string): Rng {
  const inner = createRng(seed);
  return {
    next: () => inner.next(),
    chance: (probability) => inner.chance(probability),
    nextInt: (min, max) => inner.nextInt(min, max),
    pick: (items) => inner.pick(items),
    weightedPick: (items, weights) => inner.weightedPick(items, weights),
    weightedPickTable: (items, table) => inner.weightedPickTable(items, table),
  };
}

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

describe('interior and secondary gravity', () => {
  const hubRatings = { ...SIMULATION_RATINGS, insideScoring: 95, closeShot: 92, postScoring: 95, vertical: 92, strength: 95 };
  const hubTendencies = {
    ...SIMULATION_TENDENCIES,
    postUpRate: 30,
    pickAndRollRollManRate: 35,
    cutRate: 15,
    rimFrequency: 75,
    threePointRate: 0,
    spotUpRate: 5,
  };
  const slowRatings = { ...SIMULATION_RATINGS, insideScoring: 75, closeShot: 60, postScoring: 55, vertical: 45, strength: 80 };
  const slowTendencies = {
    ...SIMULATION_TENDENCIES,
    postUpRate: 12,
    pickAndRollRollManRate: 4,
    cutRate: 4,
    rimFrequency: 40,
    threePointRate: 0,
    spotUpRate: 5,
  };
  const lobHub = player({ playerId: 'lob-hub', positions: ['C'], ratings: hubRatings, tendencies: hubTendencies });
  const slowBig = player({ playerId: 'slow-big', positions: ['C'], ratings: slowRatings, tendencies: slowTendencies });
  const wing = shooter('gravity-wing', 88, 35);
  const mates = [
    player({ playerId: 'g-pg', positions: ['PG'] }),
    player({ playerId: 'g-sg', positions: ['SG'] }),
    wing,
    player({ playerId: 'g-pf', positions: ['PF'] }),
  ];

  it('gives elite post/lob hubs extra perimeter gravity for teammates over slow non-vertical bigs', () => {
    expect(interiorGravityThreat(lobHub)).toBeGreaterThan(interiorGravityThreat(slowBig) * 1.5);
    const withHub = gravityBonuses([...mates.slice(0, 3), mates[3]!, lobHub]);
    const withSlow = gravityBonuses([...mates.slice(0, 3), mates[3]!, slowBig]);
    expect(withHub[2]![4]!).toBeGreaterThan(withSlow[2]![4]! + 0.008);
    expect(withHub[2]![3]!).toBeGreaterThan(withSlow[2]![3]! + 0.008);
    // A player's own interior threat never feeds his own gravity: changing
    // slot 0 from a lob hub to a slow big leaves slot 0's bonus identical.
    expect(gravityBonuses([lobHub, mates[0]!, mates[1]!, wing, mates[3]!])[0]![4]!).toBeCloseTo(
      gravityBonuses([slowBig, mates[0]!, mates[1]!, wing, mates[3]!])[0]![4]!,
      10,
    );
  });

  it('lets a secondary creator lift teammates beyond a single-star primary, centered so average fit cancels', () => {
    const primary = elitePasser('primary-creator');
    const connector = player({
      playerId: 'connector',
      positions: ['PF'],
      ratings: { ...SIMULATION_RATINGS, passing: 88, ballHandling: 78, offensiveIq: 84, courtVision: 88, passAccuracy: 86 },
      tendencies: { ...SIMULATION_TENDENCIES, passRate: 35, spotUpRate: 20 },
    });
    const lowPlaymaker = player({
      playerId: 'low-playmaker',
      positions: ['PF'],
      ratings: { ...SIMULATION_RATINGS, passing: 45, ballHandling: 52, offensiveIq: 62, courtVision: 42, passAccuracy: 45 },
      tendencies: { ...SIMULATION_TENDENCIES, passRate: 6, spotUpRate: 34 },
    });
    const withConnector = gravityBonuses([primary, connector, wing, player({ playerId: 'c1' }), player({ playerId: 'c2' })]);
    const withLow = gravityBonuses([primary, lowPlaymaker, wing, player({ playerId: 'c1' }), player({ playerId: 'c2' })]);
    expect(withConnector[2]![4]!).toBeGreaterThan(withLow[2]![4]! + 0.004);
    // Opt-out (legacy/challenge paths) removes the new terms while keeping
    // the original spacing/creation read intact.
    const legacy = gravityBonuses([primary, connector, wing, player({ playerId: 'c1' }), player({ playerId: 'c2' })], false);
    expect(legacy[2]![4]!).toBeLessThan(withConnector[2]![4]! - 0.005);
  });
});

describe('weak-link hunting', () => {
  it('boosts a glaring defender only in interaction-pass league preps, never balanced or opt-out teams', () => {
    const weak = player({
      playerId: 'weak',
      positions: ['PG'],
      ratings: { ...SIMULATION_RATINGS, perimeterDefense: 55, interiorDefense: 48, defensiveIq: 60 },
    });
    const elite = (id: string) =>
      player({
        playerId: id,
        ratings: { ...SIMULATION_RATINGS, perimeterDefense: 94, interiorDefense: 88, defensiveIq: 92, onBallContainment: 94 },
      });
    const defense = [weak, elite('e1'), elite('e2'), elite('e3'), player({ playerId: 'e4', positions: ['C'] })];
    const league = prepareTeam({ teamId: 'd', displayName: 'D', players: defense }, profile, { interactionPass: true });
    const optOut = prepareTeam({ teamId: 'd', displayName: 'D', players: defense }, profile, { interactionPass: false });
    expect(league.defenderBase.huntWeights).toBeDefined();
    expect(optOut.defenderBase.huntWeights).toBeUndefined();
    const hunted = defenderWeightedTable(league.defenderBase, 4, 0, 5);
    const legacy = defenderWeightedTable(optOut.defenderBase, 4, 0, 5);
    expect((hunted.weights[0] ?? 0) / hunted.total).toBeGreaterThan(0.25);
    expect((hunted.weights[0] ?? 0) / hunted.total).toBeGreaterThan((legacy.weights[0] ?? 0) / legacy.total + 0.08);
    const balanced = Array.from({ length: 5 }, (_, index) => player({ playerId: `b${String(index)}` }));
    expect(
      prepareTeam({ teamId: 'b', displayName: 'B', players: balanced }, profile, { interactionPass: true }).defenderBase.huntWeights,
    ).toBeUndefined();
  });
});

describe('foul-trouble ripple', () => {
  it('softens paint contests when the opposing rim protector is in foul trouble', () => {
    const quietProfile = { ...profile, parameters: { ...profile.parameters, foulsPerPossession: 0.000001, shootingFoulShare: 0.5 } };
    const offense = ['PG', 'SG', 'SF', 'PF', 'C'].map((position, index) =>
      player({ playerId: `foul-off-${String(index)}`, positions: [position as 'PG' | 'SG' | 'SF' | 'PF' | 'C'] }),
    );
    const rimProtector = player({
      playerId: 'foul-rim-protector',
      positions: ['C'],
      ratings: { ...SIMULATION_RATINGS, block: 98, interiorDefense: 96, defensiveIq: 92 },
    });
    const defense = [
      player({ playerId: 'foul-d0', positions: ['PG'] }),
      player({ playerId: 'foul-d1', positions: ['SG'] }),
      player({ playerId: 'foul-d2', positions: ['SF'] }),
      player({ playerId: 'foul-d3', positions: ['PF'] }),
      rimProtector,
    ];
    const teams = [
      { teamId: 'fo', displayName: 'FO', players: offense },
      { teamId: 'fd', displayName: 'FD', players: defense },
    ] as const;
    const preps = [
      prepareTeam(teams[0], quietProfile, { interactionPass: true, talentCompression: 0.45 }),
      prepareTeam(teams[1], quietProfile, { interactionPass: true, talentCompression: 0.45 }),
    ] as [ReturnType<typeof prepareTeam>, ReturnType<typeof prepareTeam>];
    const measure = (fouls: number) => {
      const rng = createRng(seedSchema.parse(seedFromString('foul-trouble-ripple-test')));
      const recorder = new GameRecorder([5, 5]);
      const state = createGameState();
      const ctx = createTripContext(rng, recorder, state, quietProfile, [teams[0], teams[1]], undefined, preps);
      for (let index = 0; index < 1600; index += 1) {
        state.periodIndex = 0;
        state.periodFouls = [0, 0];
        state.secondsRemaining = 720;
        ctx.possessionStart = 'neutral';
        ctx.personalFouls[0] = {};
        ctx.personalFouls[1] = {};
        if (fouls > 0) ctx.personalFouls[1][preps[1].keyOf(rimProtector)] = fouls;
        resolveTrip(ctx, 0);
      }
      const rim = recorder.zoneSummary(0).find((zone) => zone.zone === 'rim');
      return rim === undefined || rim.attempts === 0 ? 0 : rim.makes / rim.attempts;
    };
    expect(measure(4)).toBeGreaterThan(measure(0) + 0.01);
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
    expect(vsGobert.rimDeterrence[isolationCell]).toBeGreaterThan(0.03);
    expect(vsWeak.rimDeterrence[isolationCell]).toBeLessThan(0.02);
  });

  it('pulls the rim protector away from help against a stretch five', () => {
    const gobertLineup = [
      player({ playerId: 'g', positions: ['C'], ratings: { ...SIMULATION_RATINGS, block: 98, interiorDefense: 96, defensiveIq: 92 } }),
      player({ playerId: 'g1', positions: ['PG'] }),
      player({ playerId: 'g2', positions: ['SG'] }),
      player({ playerId: 'g3', positions: ['SF'] }),
      player({ playerId: 'g4', positions: ['PF'] }),
    ];
    const defensePrep = prepareTeam({ teamId: 'g', displayName: 'G', players: gobertLineup }, profile, { interactionPass: true });
    const makeOffense = (center: SimulationPlayer) => {
      const lineup = [
        player({ playerId: 'o1', positions: ['PG'] }),
        player({ playerId: 'o2', positions: ['SG'] }),
        player({ playerId: 'o3', positions: ['SF'] }),
        player({ playerId: 'o4', positions: ['PF'] }),
        center,
      ];
      const prep = prepareTeam({ teamId: 'o', displayName: 'O', players: lineup }, profile, { interactionPass: true });
      return buildInteractionBlock({
        offense: lineup,
        offensePrep: prep,
        defense: gobertLineup,
        defensePrep,
        turnoverBase: lineup.map(() => 0.13),
      }).tables;
    };
    const traditional = makeOffense(
      player({
        playerId: 'trad-c',
        positions: ['C'],
        ratings: { ...SIMULATION_RATINGS, threePoint: 55 },
        tendencies: { ...SIMULATION_TENDENCIES, threePointRate: 2, spotUpRate: 8 },
      }),
    );
    const stretch = makeOffense(
      player({
        playerId: 'stretch-c',
        positions: ['C'],
        ratings: { ...SIMULATION_RATINGS, threePoint: 90 },
        tendencies: { ...SIMULATION_TENDENCIES, threePointRate: 42, spotUpRate: 38 },
      }),
    );
    expect(traditional.rimAvailability).toBeGreaterThan(0.95);
    expect(stretch.rimAvailability).toBeLessThan(traditional.rimAvailability - 0.15);
    expect(stretch.rimDeterrence[0]).toBeLessThan(traditional.rimDeterrence[0]!);
    expect(traditional.defenderHelpAvailability[0]).toBeGreaterThan(0.95);
    expect(stretch.defenderHelpAvailability[0]).toBeLessThan(traditional.defenderHelpAvailability[0]! - 0.15);
    expect(stretch.defenderReboundAvailability[0]).toBeLessThan(traditional.defenderReboundAvailability[0]!);
    const availabilityAt = (tables: typeof traditional, shooter: number, defender: number, zone: number): number =>
      tables.defenderAvailability[(shooter * gobertLineup.length + defender) * 5 + zone] ?? 1;
    // Gobert's on-ball contest vs his own stretch-five matchup stays available,
    // while help defense against other shooters and interior contests drop.
    expect(availabilityAt(stretch, 4, 0, 0)).toBe(1);
    expect(availabilityAt(stretch, 0, 0, 0)).toBeLessThan(availabilityAt(traditional, 0, 0, 0) - 0.15);
    expect(availabilityAt(stretch, 0, 0, 0)).toBeLessThan(availabilityAt(stretch, 0, 0, 4));
    expect(stretch.reboundDelta[0]).toBeGreaterThan(traditional.reboundDelta[0]!);
  });

  it('gives overlapping rim protectors diminishing returns', () => {
    const base = [
      player({ playerId: 'b1', positions: ['PG'] }),
      player({ playerId: 'b2', positions: ['SG'] }),
      player({ playerId: 'b3', positions: ['SF'] }),
      player({ playerId: 'b4', positions: ['PF'] }),
      player({ playerId: 'b5', positions: ['C'] }),
    ];
    const offensePrep = prepareTeam({ teamId: 'o', displayName: 'O', players: base }, profile, { interactionPass: true });
    const buildAgainst = (defense: SimulationPlayer[]) =>
      buildInteractionBlock({
        offense: base,
        offensePrep,
        defense,
        defensePrep: prepareTeam({ teamId: 'd', displayName: 'D', players: defense }, profile, { interactionPass: true }),
        turnoverBase: base.map(() => 0.13),
      }).tables.rimDeterrence[0]!;
    const regular = (playerId: string) =>
      player({ playerId, positions: ['C'], ratings: { ...SIMULATION_RATINGS, block: 80, interiorDefense: 82, defensiveIq: 80 } });
    const star = (playerId: string) =>
      player({ playerId, positions: ['C'], ratings: { ...SIMULATION_RATINGS, block: 98, interiorDefense: 96, defensiveIq: 92 } });
    const noStar = buildAgainst(base.map((_, i) => regular(`d${String(i)}`)));
    const oneStar = buildAgainst(base.map((_, i) => (i === 0 ? star('d0') : regular(`d${String(i)}`))));
    const twoStars = buildAgainst(base.map((_, i) => (i < 2 ? star(`d${String(i)}`) : regular(`d${String(i)}`))));
    const firstGain = oneStar - noStar;
    const secondGain = twoStars - oneStar;
    expect(firstGain).toBeGreaterThan(0);
    expect(secondGain).toBeGreaterThan(0);
    expect(secondGain).toBeLessThan(firstGain * 0.2);
  });

  it('neutral block has the exact wire size with unit pace factors', () => {
    const block = neutralInteractionBlock(5);
    expect(block).toHaveLength(interactionBlockSize(5));
    const offsets = interactionBlockOffsets(5);
    expect(block[offsets.pace]).toBe(1);
    expect(block[offsets.startFactors]).toBe(1);
    expect(block[offsets.adaptation]).toBe(0);
    expect(block[offsets.interactionActive]).toBe(0);
    for (let index = offsets.foulScale; index < offsets.interactionActive; index += 1) expect(block[index]).toBe(1);
  });

  it('normalizes conditional action turnover risk to the handler budget', () => {
    const offense = [elitePasser('budget-handler'), rimRunner('r1'), rimRunner('r2'), rimRunner('r3'), rimRunner('r4')];
    const defense = offense.map((_, i) => player({ playerId: `bd${String(i)}` }));
    const offensePrep = prepareTeam({ teamId: 'o', displayName: 'O', players: offense }, profile, { interactionPass: true });
    const defensePrep = prepareTeam({ teamId: 'd', displayName: 'D', players: defense }, profile, { interactionPass: true });
    const base = 0.2;
    const { tables } = buildInteractionBlock({
      offense,
      offensePrep,
      defense,
      defensePrep,
      turnoverBase: offense.map((_, i) => (i === 0 ? base : 0)),
    });
    const key = offensePrep.keyOf(offense[0]!);
    const weights = offensePrep.actionWeights.get(key) ?? [];
    const weightTotal = weights.reduce((sum, value) => sum + value, 0);
    let conditionalRisk = 0;
    for (let action = 0; action < 7; action += 1) {
      conditionalRisk += ((weights[action] ?? 0) / weightTotal) * (tables.actionRisk[action] ?? 0);
    }
    const security = base * (tables.securityScale[0] ?? 0);
    const combined = security + (1 - security) * 0.95 * conditionalRisk;
    expect(combined).toBeCloseTo(base, 4);
  });

  it('applies rim-protection foul adjustments only to involved interior contests', () => {
    const offense = [
      player({
        playerId: 'poor-shooter',
        ratings: { ...SIMULATION_RATINGS, threePoint: 55 },
        tendencies: { ...SIMULATION_TENDENCIES, threePointRate: 5 },
      }),
      shooter('stretch-five', 88, 35),
      rimRunner('r1'),
      rimRunner('r2'),
      rimRunner('r3'),
    ];
    const gobert = player({ playerId: 'gobert', ratings: { ...SIMULATION_RATINGS, block: 98, interiorDefense: 96, defensiveIq: 92 } });
    const guard = player({ playerId: 'guard', ratings: { ...SIMULATION_RATINGS, block: 55, interiorDefense: 58, defensiveIq: 65 } });
    const defense = [guard, player({ playerId: 'd2' }), player({ playerId: 'd3' }), player({ playerId: 'd4' }), gobert];
    const offensePrep = prepareTeam({ teamId: 'o', displayName: 'O', players: offense }, profile, { interactionPass: true });
    const defensePrep = prepareTeam({ teamId: 'd', displayName: 'D', players: defense }, profile, { interactionPass: true });
    const { tables } = buildInteractionBlock({ offense, offensePrep, defense, defensePrep, turnoverBase: offense.map(() => 0.13) });
    const scale = (shooterIndex: number, defenderIndex: number, action: number, zone: number): number =>
      tables.foulScale[((shooterIndex * defense.length + defenderIndex) * 7 + action) * 5 + zone] ?? 1;
    const isolation = 0;
    const spotUp = 4;
    // Gobert contesting a rim drive is significant; the guard's is much smaller.
    expect(scale(0, 4, isolation, 0)).toBeGreaterThan(1.15);
    expect(scale(0, 0, isolation, 0)).toBeLessThan(scale(0, 4, isolation, 0));
    // Interior drives pay more than floaters; perimeter contests with a
    // non-shooting threat are completely neutral.
    expect(scale(0, 4, isolation, 0)).toBeGreaterThan(scale(0, 4, isolation, 1));
    expect(scale(0, 4, spotUp, 3)).toBe(1);
    expect(scale(0, 4, spotUp, 4)).toBe(1);
    // A rim-bound defender closing out on a stretch five is a real mismatch.
    expect(scale(1, 4, spotUp, 4)).toBeGreaterThan(1.02);
    expect(tables.defenderRim[4]!).toBeGreaterThan(tables.defenderRim[0]!);
    expect(tables.interactionActive).toBe(true);
  });
});

describe('possession correctness regressions', () => {
  it('decays adaptation heat for players sitting on the bench', () => {
    const home = {
      teamId: 'h',
      displayName: 'H',
      players: [
        player({ playerId: 'h0' }),
        player({ playerId: 'h1' }),
        player({ playerId: 'h2' }),
        player({ playerId: 'h3' }),
        player({ playerId: 'h4' }),
      ],
    };
    const away = {
      teamId: 'a',
      displayName: 'A',
      players: [
        player({ playerId: 'a0' }),
        player({ playerId: 'a1' }),
        player({ playerId: 'a2' }),
        player({ playerId: 'a3' }),
        player({ playerId: 'a4' }),
      ],
    };
    const preps: [ReturnType<typeof prepareTeam>, ReturnType<typeof prepareTeam>] = [
      prepareTeam(home, profile, { interactionPass: true }),
      prepareTeam(away, profile, { interactionPass: true }),
    ];
    const recorder = new GameRecorder();
    const state = createGameState();
    state.secondsRemaining = 600;
    const ctx = createTripContext(createRng(seedFromString('bench-heat-decay')), recorder, state, profile, [home, away], undefined, preps);
    ctx.adaptationHeat!.set('bench-player-key', 4);
    ctx.adaptationHeat!.set(preps[0].keyOf(home.players[0]!), 2);
    resolveTrip(ctx, 0);
    expect(ctx.adaptationHeat!.get('bench-player-key')!).toBeCloseTo(4 * 0.96, 6);
  });

  it('does not charge an offense for its own rim protection on the glass', () => {
    const defense = {
      teamId: 'defense',
      displayName: 'Defense',
      players: Array.from({ length: 5 }, (_, i) => player({ playerId: `def-${String(i)}` })),
    };
    const defensePrep = prepareTeam(defense, profile, { interactionPass: true });
    const offenseWithRim = (teamId: string, rim: Partial<typeof SIMULATION_RATINGS>) => {
      const team = {
        teamId,
        displayName: teamId,
        players: Array.from({ length: 5 }, (_, i) =>
          player({
            playerId: `${teamId}-${String(i)}`,
            positions: [i === 0 ? 'PG' : i === 4 ? 'C' : 'SF'],
            ratings: { ...SIMULATION_RATINGS, ...rim },
          }),
        ),
      };
      return { team, prep: prepareTeam(team, profile, { interactionPass: true }) };
    };
    const strong = offenseWithRim('strong-offense', { block: 98, interiorDefense: 96, defensiveIq: 92 });
    const weak = offenseWithRim('weak-offense', { block: 50, interiorDefense: 52, defensiveIq: 55 });
    const runTrips = (entry: ReturnType<typeof offenseWithRim>): { rebounds: number; points: number } => {
      let rebounds = 0;
      let points = 0;
      for (let trial = 0; trial < 160; trial += 1) {
        const recorder = new GameRecorder();
        const state = createGameState();
        state.secondsRemaining = 600;
        const ctx = createTripContext(
          createRng(seedFromString(`rim-reversal-${String(trial)}`)),
          recorder,
          state,
          profile,
          [entry.team, defense],
          undefined,
          [entry.prep, defensePrep],
        );
        resolveTrip(ctx, 0);
        rebounds += recorder.sides[0].offensiveRebounds;
        points += recorder.sides[0].points;
      }
      return { rebounds, points };
    };
    expect(runTrips(strong)).toEqual(runTrips(weak));
  });

  it('applies time-tiered late-game three priority and supports injected RNG', () => {
    const homePlayers = Array.from({ length: 5 }, (_, i) => player({ playerId: `late-${String(i)}` }));
    const awayPlayers = Array.from({ length: 5 }, (_, i) => player({ playerId: `late-def-${String(i)}` }));
    const home = { teamId: 'home', displayName: 'Home', players: homePlayers };
    const away = { teamId: 'away', displayName: 'Away', players: awayPlayers };
    const homePrep = prepareTeam(home, profile, { interactionPass: true });
    const awayPrep = prepareTeam(away, profile, { interactionPass: true });
    const run = (secondsRemaining: number, trials: number) => {
      let threeAttempts = 0;
      let twoAttempts = 0;
      for (let trial = 0; trial < trials; trial += 1) {
        const recorder = new GameRecorder();
        recorder.sides[0].points = 100;
        recorder.sides[1].points = 103;
        const state = createGameState();
        state.periodIndex = 3;
        state.secondsRemaining = secondsRemaining;
        const ctx = createTripContext(
          injectedRng(seedFromString(`late-tier-${String(secondsRemaining)}-${String(trial)}`)),
          recorder,
          state,
          profile,
          [home, away],
          undefined,
          [homePrep, awayPrep],
        );
        ctx.externalRng = true;
        expect(() => resolveTrip(ctx, 0)).not.toThrow();
        const zones = recorder.sides[0].zoneAttempts;
        threeAttempts += zones.cornerThree + zones.aboveBreakThree;
        twoAttempts += zones.rim + zones.shortMid + zones.longMid;
      }
      return { threeAttempts, twoAttempts, total: threeAttempts + twoAttempts };
    };
    const early = run(50, 100);
    const middle = run(38, 100);
    const late = run(28, 100);
    const final = run(12, 100);
    expect(early.total).toBeGreaterThan(40);
    expect(middle.total).toBeGreaterThan(40);
    expect(late.total).toBeGreaterThan(40);
    expect(final.total).toBeGreaterThan(40);
    expect(early.twoAttempts).toBeGreaterThan(middle.twoAttempts);
    expect(middle.twoAttempts).toBeGreaterThan(late.twoAttempts);
    expect(late.twoAttempts).toBeGreaterThan(0);
    expect(final.twoAttempts).toBe(0);
    expect(final.threeAttempts).toBeGreaterThan(0);
  });

  it('keeps opt-out late-game paths on the legacy reroll loop', () => {
    const homePlayers = Array.from({ length: 5 }, (_, i) => player({ playerId: `legacy-${String(i)}` }));
    const awayPlayers = Array.from({ length: 5 }, (_, i) => player({ playerId: `legacy-def-${String(i)}` }));
    const home = { teamId: 'home', displayName: 'Home', players: homePlayers };
    const away = { teamId: 'away', displayName: 'Away', players: awayPlayers };
    const homePrep = prepareTeam(home, profile, { interactionPass: false });
    const awayPrep = prepareTeam(away, profile, { interactionPass: false });
    let threeAttempts = 0;
    let twoAttempts = 0;
    for (let trial = 0; trial < 100; trial += 1) {
      const recorder = new GameRecorder();
      recorder.sides[0].points = 100;
      recorder.sides[1].points = 103;
      const state = createGameState();
      state.periodIndex = 3;
      state.secondsRemaining = 2;
      const ctx = createTripContext(
        createRng(seedFromString(`legacy-late-${String(trial)}`)),
        recorder,
        state,
        profile,
        [home, away],
        undefined,
        [homePrep, awayPrep],
      );
      resolveTrip(ctx, 0);
      const zones = recorder.sides[0].zoneAttempts;
      threeAttempts += zones.cornerThree + zones.aboveBreakThree;
      twoAttempts += zones.rim + zones.shortMid + zones.longMid;
    }
    expect(threeAttempts + twoAttempts).toBeGreaterThan(40);
    expect(twoAttempts).toBeGreaterThan(0);
  });
});

describe('interaction-pass accounting', () => {
  for (const skill of ['passing', 'threePoint'] as const) {
    it(`improves the other four players' eFG when only ${skill} rises against a rim protector`, () => {
      const simulate = createGameBatchSimulator(createEngineContext());
      const defense = {
        teamId: 'away',
        displayName: 'Away',
        players: [
          player({ playerId: 'a1' }),
          player({ playerId: 'a2' }),
          shooter('a3', 90, 45),
          rimRunner('a4'),
          player({ playerId: 'a5', ratings: { ...SIMULATION_RATINGS, block: 95, interiorDefense: 92 } }),
        ],
      };
      const star = skill === 'passing' ? elitePasser('h1') : shooter('h1', 97, 55);
      const teammates = [shooter('h2', 88, 40), rimRunner('h3'), rimRunner('h4'), player({ playerId: 'h5' })];
      const strong = { teamId: 'home', displayName: 'Home', players: [star, ...teammates] };
      const weak = { ...strong, players: [{ ...star, ratings: { ...star.ratings, [skill]: 50 } }, ...teammates] };
      const lifts: number[] = [];
      for (let i = 0; i < 1000; i += 1) {
        const seed = seedSchema.parse(seedFromString(`elevation-${String(i)}`));
        const atHome = i % 2 === 0;
        function teammateEfg(team: typeof strong) {
          const result = simulate({
            schemaVersion: 2,
            seed,
            gameNumber: 1,
            dataVersion: 'fixture-data-v1',
            profile,
            home: atHome ? team : defense,
            away: atHome ? defense : team,
          });
          expect(checkGameResult(result), seed).toEqual([]);
          const others = (atHome ? result.home : result.away).players.slice(1);
          const makes = others.reduce((sum, box) => sum + box.fieldGoals.made + 0.5 * box.threes.made, 0);
          return makes / others.reduce((sum, box) => sum + box.fieldGoals.attempted, 0);
        }
        lifts.push(teammateEfg(strong) - teammateEfg(weak));
      }
      const mean = lifts.reduce((sum, lift) => sum + lift, 0) / lifts.length;
      const variance = lifts.reduce((sum, lift) => sum + (lift - mean) ** 2, 0) / (lifts.length - 1);
      expect(mean).toBeGreaterThan(1.96 * Math.sqrt(variance / lifts.length));
    }, 30_000);
  }

  // Fixed-five duels opt out of the interaction pass and must keep the
  // legacy (v31) box-score accounting — including missed shooting-foul
  // FGAs — so result/tape digests stay reproducible. This pin fails if
  // duel-path accounting drifts. (Historical v31 receipts additionally
  // differ by the embedded engineVersion string, intentionally bumped.)
  it('keeps opt-out duel receipts stable with injected RNG across seeds', () => {
    const context = createEngineContext();
    const externalContext = createEngineContext({ rngFactory: injectedRng });
    for (const seedLabel of ['fixed-five-duel-early-stop-v26-0', 'injected-rng-seed-a', 'injected-rng-seed-b']) {
      const input = {
        schemaVersion: 2 as const,
        seed: seedSchema.parse(seedFromString(seedLabel)),
        gameNumber: 1,
        dataVersion: 'data-v1',
        profile,
        home: buildLegalSimulationTeam({ teamId: 'p1', displayName: 'P1' }),
        away: buildLegalSimulationTeam({ teamId: 'p2', displayName: 'P2' }),
      };
      const internal = simulateGame(input, context, undefined, { interactionPass: false });
      const external = simulateGame(input, externalContext, undefined, { interactionPass: false });
      expect(duelGameResultDigest(external)).toBe(duelGameResultDigest(internal));
    }
  });

  it('pins legacy duel-path result and tape digests', () => {
    const context = createEngineContext();
    const input = {
      schemaVersion: 2 as const,
      seed: seedSchema.parse(seedFromString('fixed-five-duel-early-stop-v26-0')),
      gameNumber: 1,
      dataVersion: 'data-v1',
      profile,
      home: buildLegalSimulationTeam({ teamId: 'p1', displayName: 'P1' }),
      away: buildLegalSimulationTeam({ teamId: 'p2', displayName: 'P2' }),
    };
    const bulk = createGameBatchSimulator(context, { interactionPass: false })(input);
    expect(duelGameResultDigest(bulk)).toBe(contentHashSchema.parse('fbddf1d9ccae140da90a0f0fd4bc678984181c9af7aecbae633691ace560c70a'));
    const recorded = simulateRecordedGame(input, context, { interactionPass: false });
    expect(duelGameResultDigest(recorded.result)).toBe(duelGameResultDigest(bulk));
    expect(duelGameTapeDigest(recorded.tape)).toBe(
      contentHashSchema.parse('dee56b965f52cd6ab2f875a8adac9b46afb1602de58798b1dc42d1031fe35d9d'),
    );
  });
});

describe('extreme volume tier', () => {
  const at = (share: number, creatorScore: number, extremeUsage = true): number =>
    shotVolumePenalty({ baselineAtt36: 26, projectedAtt36: share * 61.5, teamFgaPer36: 61.5, creatorScore, extremeUsage });

  it('leaves established workloads untouched and prices hero-ball above 40% of team FGA', () => {
    expect(at(0.35, 0.5)).toBe(0);
    expect(at(0.4, 0.5)).toBe(0);
    expect(at(0.45, 0.5)).toBeGreaterThan(0);
    expect(at(0.55, 0.5)).toBeGreaterThan(at(0.45, 0.5));
    expect(at(0.65, 0.45)).toBeGreaterThan(at(0.55, 0.45));
    expect(at(0.65, 0.45)).toBeLessThanOrEqual(0.15);
  });

  it('charges weak creators more than elite creators at the same extreme share', () => {
    expect(at(0.55, 0.9)).toBeLessThan(at(0.55, 0.45));
    expect(at(0.55, 0.9)).toBeGreaterThan(at(0.4, 0.9));
  });

  it('distinguishes good creators from elite creators', () => {
    expect(at(0.55, 0.9)).toBeLessThan(at(0.55, 0.75));
    expect(at(0.65, 0.9)).toBeLessThan(at(0.65, 0.75));
    expect(at(0.55, 0.75)).toBeLessThan(at(0.55, 0.6));
  });

  it('reproduces the legacy curve exactly when the tier is gated off', () => {
    // Legacy curve pinned numerically (baseline-relative only): excess
    // (0.55*61.5-26)/61.5*100 = 12.72 points, minus 3 deadband, x0.5 = 4.86
    // TS points = 0.0486 probability. Not a self-comparison.
    const legacy = shotVolumePenalty({ baselineAtt36: 26, projectedAtt36: 0.55 * 61.5, teamFgaPer36: 61.5 });
    expect(legacy).toBeCloseTo(0.0486, 3);
    expect(at(0.55, 0.45, false)).toBe(legacy);
    expect(at(0.55, 0.9, false)).toBe(legacy);
    expect(at(0.8, 0.45, false)).toBeCloseTo(0.09, 6);
  });

  it('loads rim deterrence and trims creation for a projected hero-ball driver', () => {
    const flat = (value: number): SimulationPlayer['ratings'] =>
      Object.fromEntries(Object.keys(SIMULATION_RATINGS).map((key) => [key, value])) as SimulationPlayer['ratings'];
    const alphaRatings = { ...flat(76), insideScoring: 88, closeShot: 84, threePoint: 70, ballHandling: 82, passing: 76, offensiveIq: 82 };
    const mates = [69, 70, 68, 69].map((rating, i) => player({ playerId: `mate${String(i)}`, ratings: flat(rating) }));
    const heroAlpha = player({
      playerId: 'alpha',
      ratings: alphaRatings,
      tendencies: { ...SIMULATION_TENDENCIES, shotRate: 80, usageRate: 42, driveRate: 40, isolationRate: 35, passRate: 12 },
    });
    const balancedAlpha = player({
      playerId: 'alpha',
      ratings: alphaRatings,
      tendencies: { ...SIMULATION_TENDENCIES, shotRate: 45, usageRate: 24, driveRate: 40, isolationRate: 15, passRate: 30 },
    });
    const heroPlayers = [heroAlpha, ...mates];
    const balancedPlayers = [balancedAlpha, ...mates];
    const heroPrep = prepareTeam({ teamId: 'h', displayName: 'H', players: heroPlayers }, profile, { interactionPass: true });
    const balancedPrep = prepareTeam({ teamId: 'b', displayName: 'B', players: balancedPlayers }, profile, { interactionPass: true });
    // Precondition: only the hero lineup crosses the workload threshold.
    expect(heroPrep.offense.shotShares[0] ?? 0).toBeGreaterThan(0.4);
    expect(balancedPrep.offense.shotShares[0] ?? 0).toBeLessThan(0.4);
    const defense = [
      player({ playerId: 'd0', ratings: { ...flat(74), ballHandling: 70, passing: 68 } }),
      player({ playerId: 'd1', ratings: { ...flat(74), ballHandling: 70, passing: 68 } }),
      player({ playerId: 'd2', ratings: { ...flat(74), ballHandling: 70, passing: 68 } }),
      player({ playerId: 'd3', ratings: { ...flat(74), ballHandling: 70, passing: 68 } }),
      player({
        playerId: 'd4',
        ratings: { ...flat(76), block: 92, interiorDefense: 90, rimProtection: 92, ballHandling: 68, passing: 66 },
      }),
    ];
    const defensePrep = prepareTeam({ teamId: 'd', displayName: 'D', players: defense }, profile, { interactionPass: true });
    const blockFor = (players: SimulationPlayer[], prep: ReturnType<typeof prepareTeam>) =>
      buildInteractionBlock({ offense: players, offensePrep: prep, defense, defensePrep, turnoverBase: players.map(() => 0.12) }).tables;
    const hero = blockFor(heroPlayers, heroPrep);
    const balanced = blockFor(balancedPlayers, balancedPrep);
    // Cell 0 = isolation at the rim for shooter 0 in both tables.
    expect(hero.rimDeterrence[0] ?? 0).toBeGreaterThan(balanced.rimDeterrence[0] ?? 0);
    expect(hero.creationSelf[0] ?? 0).toBeLessThan(balanced.creationSelf[0] ?? 0);
  });
});

describe('role-player shot discipline', () => {
  const flat = (value: number): SimulationPlayer['ratings'] =>
    Object.fromEntries(Object.keys(SIMULATION_RATINGS).map((key) => [key, value])) as SimulationPlayer['ratings'];
  const wing = (id: string, shooting: number): SimulationPlayer =>
    player({
      playerId: id,
      ratings: {
        ...flat(60),
        insideScoring: shooting + 4,
        closeShot: shooting + 2,
        midrange: shooting + 3,
        threePoint: shooting,
        catchAndShootThree: shooting,
        pullUpThree: shooting - 3,
        cornerThree: shooting + 2,
        ballHandling: 58,
        passing: 60,
        offensiveIq: 64,
        dribbleCreation: 56,
        ballSecurity: 58,
        passAccuracy: 58,
        courtVision: 58,
        shotSelection: 60,
        perimeterDefense: 88,
        defensiveIq: 84,
        speed: 80,
        onBallContainment: 86,
        perimeterContest: 86,
      },
      anchors: {
        gamesPlayed: 70,
        minutesPerGame: 30,
        pointsPerGame: 8,
        reboundsPerGame: 5,
        offensiveReboundsPerGame: 1,
        defensiveReboundsPerGame: 4,
        assistsPerGame: 2,
        stealsPerGame: 1.2,
        blocksPerGame: 0.4,
        turnoversPerGame: 1.2,
        fieldGoalPct: shooting >= 75 ? 0.47 : 0.405,
        threePointPct: shooting >= 75 ? 0.36 : 0.298,
        freeThrowPct: 0.72,
        threePointAttemptRate: 0.3,
        freeThrowAttemptRate: 0.18,
      },
    });
  const creators = (): SimulationPlayer[] => [
    player({
      playerId: 'pg',
      ratings: { ...flat(76), insideScoring: 78, midrange: 80, threePoint: 78, ballHandling: 88, passing: 88, offensiveIq: 86 },
    }),
    player({
      playerId: 'sg',
      ratings: { ...flat(76), insideScoring: 78, midrange: 80, threePoint: 78, ballHandling: 82, passing: 80, offensiveIq: 86 },
    }),
  ];
  const bigs = (): SimulationPlayer[] => [
    player({ playerId: 'pf', ratings: { ...flat(74), threePoint: 80, catchAndShootThree: 82, midrange: 76, insideScoring: 74 } }),
    player({ playerId: 'c', ratings: { ...flat(74), insideScoring: 86, closeShot: 84, threePoint: 52, midrange: 66 } }),
  ];
  const shareOfWing = (lineup: SimulationPlayer[]): number => {
    const prep = prepareTeam({ teamId: 't', displayName: 'T', players: lineup }, profile, { interactionPass: true });
    return prep.offense.shotShares[2] ?? 0;
  };

  it('defers shots from an established poor shooter when creators can absorb them', () => {
    const [pg, sg] = creators();
    const [pf, c] = bigs();
    const poorWingShare = shareOfWing([pg!, sg!, wing('wing-poor', 58), pf!, c!]);
    const goodWingShare = shareOfWing([pg!, sg!, wing('wing-good', 82), pf!, c!]);
    expect(poorWingShare).toBeLessThan(goodWingShare);
  });

  it('ramp is exactly zero for creator-less lineups and full for strong ones', () => {
    expect(roleDisciplineLineupRamp([0.6, 0.58, 0.52, 0.5, 0.5])).toBe(0);
    expect(roleDisciplineLineupRamp([0.55, 0.55, 0.5, 0.5, 0.5])).toBe(0);
    expect(roleDisciplineLineupRamp([0.9, 0.86, 0.6, 0.6, 0.6])).toBe(1);
    expect(roleDisciplineLineupRamp([0.72, 0.72, 0.6, 0.6, 0.6])).toBeCloseTo(0.5, 6);
  });

  it('does not discipline an efficient three-point specialist or rim runner', () => {
    const [pg, sg] = creators();
    const [pf, c] = bigs();
    const poorShare = shareOfWing([pg!, sg!, wing('wing-poor', 58), pf!, c!]);
    const specialist = player({
      playerId: 'specialist',
      ratings: {
        ...flat(62),
        insideScoring: 55,
        closeShot: 60,
        midrange: 65,
        threePoint: 92,
        catchAndShootThree: 93,
        pullUpThree: 80,
        cornerThree: 90,
        ballHandling: 66,
        passing: 68,
        offensiveIq: 72,
        perimeterDefense: 82,
      },
      tendencies: {
        ...SIMULATION_TENDENCIES,
        threePointRate: 55,
        aboveBreakThreeFrequency: 34,
        cornerThreeFrequency: 22,
        rimFrequency: 8,
        spotUpRate: 38,
        cutRate: 12,
      },
      anchors: {
        gamesPlayed: 70,
        minutesPerGame: 30,
        pointsPerGame: 9,
        reboundsPerGame: 4,
        offensiveReboundsPerGame: 0.6,
        defensiveReboundsPerGame: 3.4,
        assistsPerGame: 1.8,
        stealsPerGame: 0.9,
        blocksPerGame: 0.3,
        turnoversPerGame: 1.0,
        fieldGoalPct: 0.4,
        threePointPct: 0.4,
        freeThrowPct: 0.85,
        threePointAttemptRate: 0.85,
        freeThrowAttemptRate: 0.12,
      },
    });
    const specialistShare = shareOfWing([pg!, sg!, specialist, pf!, c!]);
    expect(specialistShare).toBeGreaterThan(poorShare);
    const rimRunner = player({
      playerId: 'lob',
      ratings: {
        ...flat(66),
        insideScoring: 94,
        closeShot: 90,
        midrange: 45,
        threePoint: 25,
        drivingLayup: 92,
        drivingDunk: 94,
        contactFinishing: 90,
        postScoring: 78,
        ballHandling: 58,
        passing: 56,
        offensiveIq: 66,
        perimeterDefense: 78,
      },
      tendencies: {
        ...SIMULATION_TENDENCIES,
        threePointRate: 2,
        rimFrequency: 58,
        shortMidFrequency: 14,
        longMidFrequency: 4,
        pickAndRollRollManRate: 34,
        cutRate: 26,
      },
      anchors: {
        gamesPlayed: 70,
        minutesPerGame: 28,
        pointsPerGame: 11,
        reboundsPerGame: 8,
        offensiveReboundsPerGame: 2.8,
        defensiveReboundsPerGame: 5.2,
        assistsPerGame: 1.4,
        stealsPerGame: 0.6,
        blocksPerGame: 1.8,
        turnoversPerGame: 1.3,
        fieldGoalPct: 0.62,
        threePointPct: 0.1,
        freeThrowPct: 0.62,
        threePointAttemptRate: 0.05,
        freeThrowAttemptRate: 0.3,
      },
    });
    const rimRunnerShare = shareOfWing([pg!, sg!, rimRunner, pf!, c!]);
    expect(rimRunnerShare).toBeGreaterThan(poorShare);
  });

  it('does not discipline the same wing on a creator-less roster', () => {
    const weak = [
      player({ playerId: 'pg', ratings: flat(66) }),
      player({ playerId: 'sg', ratings: flat(66) }),
      wing('wing-poor', 58),
      player({ playerId: 'pf', ratings: flat(65) }),
      player({ playerId: 'c', ratings: { ...flat(68), insideScoring: 80, threePoint: 50 } }),
    ];
    const weakShare = shareOfWing(weak);
    const [pg, sg] = creators();
    const [pf, c] = bigs();
    const creatorShare = shareOfWing([pg!, sg!, wing('wing-poor', 58), pf!, c!]);
    expect(creatorShare).toBeLessThan(weakShare);
  });
});
