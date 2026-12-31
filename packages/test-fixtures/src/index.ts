import { LINEUP_STRUCTURE, POSITION_SLOTS, SIMULATION_RATINGS, SIMULATION_TENDENCIES, bracketOpponentSchema, eraSimulationProfileSchema, opponentBracketSchema, playerIdSchema, seedFromString, simulationPlayerSchema, simulationTeamSchema } from '@hoop-rush/data-contracts';
import type { BracketOpponent, BracketScheduleEntry, DifficultyProfile, EraSimulationProfile, OpponentBracket, SimulationPlayer, SimulationRatings, SimulationTeam } from '@hoop-rush/data-contracts';
export { seedFromString };
const DEFAULT_DIFFICULTY: DifficultyProfile = {
  profileVersion: 'm3-single-v1',
  name: 'medium',
  leagueMedianPercentileBand: [0.3, 0.42],
  teamPercentileBand: [0.2, 0.5],
};
const ALL_FRANCHISE_SLOTS: ReadonlyArray<{
  franchiseId: string;
  displayName: string;
  teamExternalId: string;
}> = [
  { franchiseId: 'hawks', displayName: 'Atlanta Hawks', teamExternalId: '1610612737' },
  { franchiseId: 'celtics', displayName: 'Boston Celtics', teamExternalId: '1610612738' },
  { franchiseId: 'nets', displayName: 'Brooklyn Nets', teamExternalId: '1610612751' },
  { franchiseId: 'hornets', displayName: 'Charlotte Hornets', teamExternalId: '1610612766' },
  { franchiseId: 'bulls', displayName: 'Chicago Bulls', teamExternalId: '1610612741' },
  { franchiseId: 'cavaliers', displayName: 'Cleveland Cavaliers', teamExternalId: '1610612739' },
  { franchiseId: 'mavericks', displayName: 'Dallas Mavericks', teamExternalId: '1610612742' },
  { franchiseId: 'nuggets', displayName: 'Denver Nuggets', teamExternalId: '1610612743' },
  { franchiseId: 'pistons', displayName: 'Detroit Pistons', teamExternalId: '1610612765' },
  { franchiseId: 'warriors', displayName: 'Golden State Warriors', teamExternalId: '1610612744' },
  { franchiseId: 'rockets', displayName: 'Houston Rockets', teamExternalId: '1610612745' },
  { franchiseId: 'pacers', displayName: 'Indiana Pacers', teamExternalId: '1610612754' },
  { franchiseId: 'clippers', displayName: 'Los Angeles Clippers', teamExternalId: '1610612746' },
  { franchiseId: 'lakers', displayName: 'Los Angeles Lakers', teamExternalId: '1610612747' },
  { franchiseId: 'grizzlies', displayName: 'Memphis Grizzlies', teamExternalId: '1610612763' },
  { franchiseId: 'heat', displayName: 'Miami Heat', teamExternalId: '1610612748' },
  { franchiseId: 'bucks', displayName: 'Milwaukee Bucks', teamExternalId: '1610612749' },
  {
    franchiseId: 'timberwolves',
    displayName: 'Minnesota Timberwolves',
    teamExternalId: '1610612750',
  },
  { franchiseId: 'pelicans', displayName: 'New Orleans Pelicans', teamExternalId: '1610612740' },
  { franchiseId: 'knicks', displayName: 'New York Knicks', teamExternalId: '1610612752' },
  { franchiseId: 'thunder', displayName: 'Oklahoma City Thunder', teamExternalId: '1610612760' },
  { franchiseId: 'magic', displayName: 'Orlando Magic', teamExternalId: '1610612753' },
  { franchiseId: 'sixers', displayName: 'Philadelphia 76ers', teamExternalId: '1610612755' },
  { franchiseId: 'suns', displayName: 'Phoenix Suns', teamExternalId: '1610612756' },
  { franchiseId: 'blazers', displayName: 'Portland Trail Blazers', teamExternalId: '1610612757' },
  { franchiseId: 'kings', displayName: 'Sacramento Kings', teamExternalId: '1610612758' },
  { franchiseId: 'spurs', displayName: 'San Antonio Spurs', teamExternalId: '1610612759' },
  { franchiseId: 'raptors', displayName: 'Toronto Raptors', teamExternalId: '1610612761' },
  { franchiseId: 'jazz', displayName: 'Utah Jazz', teamExternalId: '1610612762' },
  { franchiseId: 'wizards', displayName: 'Washington Wizards', teamExternalId: '1610612764' },
];function buildBracketOpponent(
  franchiseId: string,
  opponentId: string,
  index: number,
  overrides: Partial<BracketOpponent> = {},
): BracketOpponent {
  const positions: SimulationPlayer['positions'][] = POSITION_SLOTS.map((position) => [position]);
  const players = positions.map((position, slot) =>
    buildSimulationPlayer({
      playerId: playerIdSchema.parse(`p-opp-${String(index)}-${String(slot)}`),
      displayName: `Opponent ${String(index)} ${String(slot)}`,
      positions: position,
    }),
  );
  return bracketOpponentSchema.parse({
    schemaVersion: 2,
    opponentId,
    bracketVersion: 'bracket-v1',
    difficultyBand: 'medium',
    teamId: franchiseId,
    displayName: `Fixture ${franchiseId}`,
    seasonKey: '1995-96',
    lineup: {
      structure: LINEUP_STRUCTURE,
      assignments: players.map((player, slotIndex) => ({
        slotIndex: slotIndex as 0 | 1 | 2 | 3 | 4,
        playerId: player.playerId,
        positions: player.positions,
      })),
    },
    players,
    strength: {
      evaluationVersion: 'test-v1',
      benchmarkVersion: 'benchmark-v1',
      sampleCount: 1,
      winRate: 0.5,
      percentile: 0.5,
    },
    ...overrides,
  });
}
function buildFixtureSchedule(opponentIds: readonly string[]): BracketScheduleEntry[] {
  if (opponentIds.length !== 30) {
    throw new Error(`fixture schedule needs 30 opponents (got ${String(opponentIds.length)})`);
  }
  const twice = opponentIds.slice(0, 8);
  const thrice = opponentIds.slice(8);
  const first = opponentIds[0];
  if (first === undefined) {
    throw new Error('fixture schedule needs at least one opponent');
  }
  const round1 = [first, ...thrice, ...twice.slice(1)];
  const round2 = [...twice, ...thrice];
  const round3 = [...thrice];
  const order = [...round1, ...round2, ...round3];
  return order.map((opponentId, gameNumber) => ({ gameNumber: gameNumber + 1, opponentId }));
}
export function buildFixtureBracket(overrides: Partial<OpponentBracket> = {}): OpponentBracket {
  const opponents = ALL_FRANCHISE_SLOTS.map((slot, index) =>
    buildBracketOpponent(
      slot.franchiseId,
      index === 0 ? 'lakers-1990s-opening' : `bracket-${slot.franchiseId}`,
      index,
    ),
  );
  const opponentIds = opponents.map((o) => o.opponentId);
  const bracket: OpponentBracket = opponentBracketSchema.parse({
    schemaVersion: 1,
    bracketVersion: 'bracket-v1',
    scheduleVersion: 'schedule-v1',
    difficulty: DEFAULT_DIFFICULTY,
    generation: {
      seed: 'abc123abc123abc123abc123abc123ab',
      generationVersion: 'fixture-v1',
      dataVersion: 'data-v1',
      targetBands: {
        teamPercentileBand: [0.2, 0.5],
        leagueMedianPercentileBand: [0.3, 0.42],
      },
    },
    opponents,
    schedule: buildFixtureSchedule(opponentIds),
    ...overrides,
  });
  return bracket;
}
const DEFAULT_SIM_RATINGS: SimulationRatings = { ...SIMULATION_RATINGS };
const DEFAULT_SIM_TENDENCIES = { ...SIMULATION_TENDENCIES };
export function buildSimulationPlayer(overrides: Partial<SimulationPlayer> = {}): SimulationPlayer {
  return simulationPlayerSchema.parse({
    playerId: 'p-1',
    displayName: 'Test Player',
    positions: ['SG'],
    heightInches: 76,
    weightLbs: 200,
    ratings: { ...DEFAULT_SIM_RATINGS },
    tendencies: { ...DEFAULT_SIM_TENDENCIES },
    ...overrides,
  });
}
function legalFive(prefix: string, centerInteriorDefense?: number): SimulationPlayer[] {
  const positions: SimulationPlayer['positions'][] = POSITION_SLOTS.map((position) => [position]);
  return positions.map((position, i) =>
    buildSimulationPlayer({
      playerId: playerIdSchema.parse(`${prefix}${String(i + 1)}`),
      displayName: `Fixture ${String(i + 1)}`,
      positions: position,
      ...(centerInteriorDefense !== undefined
        ? {
            ratings: {
              ...DEFAULT_SIM_RATINGS,
              interiorDefense: position[0] === 'C' ? centerInteriorDefense : 62,
            },
          }
        : {}),
    }),
  );
}
export function buildLegalSimulationTeam(overrides: Partial<SimulationTeam> = {}): SimulationTeam {
  return simulationTeamSchema.parse({
    teamId: 'fixture-home',
    displayName: 'Fixture Home',
    players: legalFive('p-fixture-', 75),
    ...overrides,
  });
}
export function buildRolesTeam(overrides: Partial<SimulationTeam> = {}): SimulationTeam {
  const players: SimulationPlayer[] = [
    buildSimulationPlayer({
      playerId: playerIdSchema.parse('p-roles-creator'),
      displayName: 'Primary Creator',
      positions: ['PG'],
      ratings: {
        ...DEFAULT_SIM_RATINGS,
        ballHandling: 88,
        passing: 86,
        offensiveIq: 84,
        threePoint: 70,
      },
      tendencies: {
        ...DEFAULT_SIM_TENDENCIES,
        usageRate: 32,
        passRate: 45,
        shotRate: 30,
        isolationRate: 20,
        pickAndRollBallHandlerRate: 40,
        threePointRate: 20,
        freeThrowRate: 24,
      },
    }),
    buildSimulationPlayer({
      playerId: playerIdSchema.parse('p-roles-spacer'),
      displayName: 'Floor Spacer',
      positions: ['SG'],
      ratings: { ...DEFAULT_SIM_RATINGS, threePoint: 84 },
      tendencies: {
        ...DEFAULT_SIM_TENDENCIES,
        usageRate: 16,
        passRate: 28,
        shotRate: 24,
        spotUpRate: 38,
        threePointRate: 42,
        cornerThreeFrequency: 15,
        aboveBreakThreeFrequency: 30,
      },
    }),
    buildSimulationPlayer({
      playerId: playerIdSchema.parse('p-roles-secondary'),
      displayName: 'Secondary Creator',
      positions: ['SF'],
      ratings: {
        ...DEFAULT_SIM_RATINGS,
        ballHandling: 74,
        passing: 74,
        offensiveIq: 72,
        threePoint: 74,
      },
      tendencies: {
        ...DEFAULT_SIM_TENDENCIES,
        usageRate: 24,
        passRate: 36,
        shotRate: 28,
        pickAndRollBallHandlerRate: 30,
        threePointRate: 28,
      },
    }),
    buildSimulationPlayer({
      playerId: playerIdSchema.parse('p-roles-post'),
      displayName: 'Post Presence',
      positions: ['PF'],
      ratings: { ...DEFAULT_SIM_RATINGS, insideScoring: 82, closeShot: 74, offensiveRebound: 78 },
      tendencies: {
        ...DEFAULT_SIM_TENDENCIES,
        usageRate: 18,
        shotRate: 24,
        postUpRate: 24,
        rimFrequency: 40,
        threePointRate: 8,
        crashOffensiveGlassRate: 22,
      },
    }),
    buildSimulationPlayer({
      playerId: playerIdSchema.parse('p-roles-rim'),
      displayName: 'Rim Runner',
      positions: ['C'],
      ratings: {
        ...DEFAULT_SIM_RATINGS,
        insideScoring: 86,
        closeShot: 78,
        offensiveRebound: 82,
        defensiveRebound: 80,
        vertical: 78,
      },
      tendencies: {
        ...DEFAULT_SIM_TENDENCIES,
        usageRate: 15,
        passRate: 20,
        shotRate: 22,
        rimFrequency: 50,
        shortMidFrequency: 25,
        pickAndRollRollManRate: 32,
        cutRate: 24,
        threePointRate: 4,
        freeThrowRate: 18,
        crashOffensiveGlassRate: 20,
      },
    }),
  ];
  return {
    teamId: 'roles',
    displayName: 'Roles Lineup',
    players,
    ...overrides,
  };
}
function fixtureScale(targetCenter: number) {
  return (_element: unknown, index: number): SimulationPlayer => {
    const base = buildSimulationPlayer({
      playerId: playerIdSchema.parse(`p-fx-${String(index + 1)}`),
      displayName: `Fixture ${String(index + 1)}`,
    });
    const shifted: SimulationRatings = Object.fromEntries(
      Object.entries(base.ratings).map(([key, value]) => {
        const scaled = Math.max(30, Math.min(95, Math.round(value + (targetCenter - 65))));
        return [key, scaled];
      }),
    ) as SimulationRatings;
    const positions: SimulationPlayer['positions'][] = POSITION_SLOTS.map((position) => [position]);
    const position = positions[index];
    if (position === undefined) {
      throw new Error(`fixture positions missing at index ${String(index)}`);
    }
    return { ...base, positions: position, ratings: shifted };
  };
}
export function buildEqualFixture(): {
  home: SimulationTeam;
  away: SimulationTeam;
} {
  return {
    home: buildLegalSimulationTeam({ teamId: 'fixture-a', displayName: 'Fixture A' }),
    away: buildLegalSimulationTeam({ teamId: 'fixture-b', displayName: 'Fixture B' }),
  };
}
function strengthPair(
  secondCenter: number,
  secondTeamId: string,
  secondDisplayName: string,
): {
  strong: SimulationTeam;
  second: SimulationTeam;
} {
  return {
    strong: buildLegalSimulationTeam({
      teamId: 'fixture-strong',
      displayName: 'Fixture Strong',
      players: Array.from({ length: 5 }, fixtureScale(85)),
    }),
    second: buildLegalSimulationTeam({
      teamId: secondTeamId,
      displayName: secondDisplayName,
      players: Array.from({ length: 5 }, fixtureScale(secondCenter)),
    }),
  };
}
export function buildStrongWeakFixture(): {
  strong: SimulationTeam;
  weak: SimulationTeam;
} {
  const { strong, second } = strengthPair(48, 'fixture-weak', 'Fixture Weak');
  return { strong, weak: second };
}
export function buildStrongMediumFixture(): {
  strong: SimulationTeam;
  medium: SimulationTeam;
} {
  const { strong, second } = strengthPair(65, 'fixture-medium', 'Fixture Medium');
  return { strong, medium: second };
}
function fixtureTargets(): EraSimulationProfile['targets'] {
  const t = (value: number, tolerance: number, minimumSample = 0) => ({
    value,
    tolerance,
    minimumSample,
  });
  return {
    possessionsPerGame: t(95, 4, 1000),
    pointsPerGame: t(101, 6, 1000),
    offensiveRating: t(106, 6, 1000),
    fieldGoalPct: t(0.47, 0.02, 1000),
    efgPct: t(0.5, 0.02, 1000),
    tsPct: t(0.53, 0.02, 1000),
    threePointRate: t(0.14, 0.02, 1000),
    threePointPct: t(0.34, 0.02, 1000),
    freeThrowsAttemptedPerGame: t(27, 3, 1000),
    freeThrowPct: t(0.74, 0.02, 1000),
    turnoversPerGame: t(14.5, 1.5, 1000),
    turnoversPerPossession: t(0.15, 0.01, 1000),
    offensiveReboundsPerGame: t(12, 1.5, 1000),
    offensiveReboundRate: t(0.315, 0.02, 1000),
    assistsPerGame: t(24, 2.5, 1000),
    assistRate: t(0.62, 0.03, 1000),
    personalFoulsPerGame: t(21, 2.5, 1000),
    zoneMix: {
      rim: t(0.3, 0.02, 1000),
      shortMid: t(0.25, 0.02, 1000),
      longMid: t(0.19, 0.02, 1000),
      cornerThree: t(0.06, 0.015, 1000),
      aboveBreakThree: t(0.2, 0.02, 1000),
    },
    closeGameRate: t(0.18, 0.04, 1000),
    blowoutRate: t(0.12, 0.04, 1000),
    overtimeRate: t(0.06, 0.02, 1000),
    strongVsWeakWinRate: t(0.85, 0.08, 1000),
    equalLineupHomeWinRate: t(0.5, 0.05, 1000),
    playerRoles: [
      { key: 'usageShare.0', target: t(0.27, 0.035, 200) },
      { key: 'usageShare.1', target: t(0.173, 0.035, 200) },
      { key: 'usageShare.2', target: t(0.225, 0.035, 200) },
      { key: 'usageShare.3', target: t(0.176, 0.035, 200) },
      { key: 'usageShare.4', target: t(0.156, 0.035, 200) },
      { key: 'threePointRate.0', target: t(0.16, 0.05, 200) },
      { key: 'threePointRate.1', target: t(0.233, 0.05, 200) },
      { key: 'threePointRate.4', target: t(0.105, 0.05, 200) },
      { key: 'assistConversion.0', target: t(0.953, 0.08, 200) },
      { key: 'assistConversion.4', target: t(0.817, 0.1, 200) },
      { key: 'offensiveReboundPct.3', target: t(0.061, 0.02, 200) },
      { key: 'offensiveReboundPct.4', target: t(0.067, 0.02, 200) },
      { key: 'defensiveReboundPct.4', target: t(0.137, 0.03, 200) },
    ],
  };
}
export const DEFAULT_ERA_SIM_PROFILE: EraSimulationProfile = eraSimulationProfileSchema.parse({
  schemaVersion: 1,
  eraId: '1990s',
  profileVersion: 'm2-1990s-fixture-v1',
  dataVersion: 'data-v1',
  seasons: [
    '1990-91',
    '1991-92',
    '1992-93',
    '1993-94',
    '1994-95',
    '1995-96',
    '1996-97',
    '1997-98',
    '1998-99',
    '1999-00',
  ],
  baselineReport: 'fixture',
  parameters: {
    pace: 95,
    league3PARate: 0.14,
    leagueTsPct: 0.51,
    leagueFtaPerFga: 0.28,
    leagueFtPct: 0.74,
    turnoverPerPossession: 0.15,
    stealShareOfTurnovers: 0.3,
    offensiveReboundRate: 0.315,
    assistRate: 0.62,
    foulsPerPossession: 0.21,
    shootingFoulShare: 0.42,
    freeThrowAnchorRating: 74,
    assistAnchorRating: 70,
    zoneMix: {
      rim: 0.3,
      shortMid: 0.25,
      longMid: 0.19,
      cornerThree: 0.06,
      aboveBreakThree: 0.2,
    },
    source: 'fixture',
  },
  targets: fixtureTargets(),
});export * from './season-draft.ts';
export * from './cap-rush.ts';
export * from './havoc.ts';
ssistRate: 0.62,
    foulsPerPossession: 0.21,
    shootingFoulShare: 0.42,
    freeThrowAnchorRating: 74,
    assistAnchorRating: 70,
    zoneMix: {
      rim: 0.3,
      shortMid: 0.25,
      longMid: 0.19,
      cornerThree: 0.06,
      aboveBreakThree: 0.2,
    },
    source: 'fixture',
  },
  targets: fixtureTargets(),
});export * from './season-draft.ts';
export * from './cap-rush.ts';
export * from './havoc.ts';
