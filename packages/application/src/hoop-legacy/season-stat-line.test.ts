import { expect, test } from 'bun:test';
import {
  HOOP_LEGACY_GAME_FACTS_SCHEMA_VERSION,
  hoopLegacyGameFactsSchema,
  seasonKeySchema,
  type HoopLegacyGameFacts,
} from '@hoop-rush/data-contracts';
import { buildHoopLegacySeasonStatLine } from './season-summary.ts';

function line(playerId: string, points: number, started = true) {
  const fgm = Math.floor(points / 2);
  const ftm = points % 2;
  return {
    playerId,
    started,
    seconds: started ? 1200 : 0,
    points,
    rebounds: 4,
    offRebounds: 1,
    defRebounds: 3,
    assists: 3,
    steals: 0,
    blocks: 0,
    turnovers: 1,
    fouls: 2,
    fgm,
    fga: fgm,
    tpm: 0,
    tpa: 0,
    ftm,
    fta: ftm,
  };
}

function game(input: {
  readonly fixtureId: string;
  readonly seasonKey: string;
  readonly dayOffset: number;
  readonly homeFranchiseId: string;
  readonly awayFranchiseId: string;
  readonly homePoints: number;
  readonly awayPoints: number;
  readonly homePlayerId: string;
  readonly awayPlayerId: string;
}): HoopLegacyGameFacts {
  const homePlayers = [
    line(input.homePlayerId, input.homePoints),
    ...[2, 3, 4, 5].map((id) => line(`${input.homeFranchiseId}-filler-${String(id)}`, 0, false)),
  ];
  const awayPlayers = [
    line(input.awayPlayerId, input.awayPoints),
    ...[2, 3, 4, 5].map((id) => line(`${input.awayFranchiseId}-filler-${String(id)}`, 0, false)),
  ];
  return hoopLegacyGameFactsSchema.parse({
    factsVersion: HOOP_LEGACY_GAME_FACTS_SCHEMA_VERSION,
    fixtureId: input.fixtureId,
    scheduleOrder: 0,
    seasonKey: seasonKeySchema.parse(input.seasonKey),
    dayOffset: input.dayOffset,
    homeFranchiseId: input.homeFranchiseId,
    awayFranchiseId: input.awayFranchiseId,
    winnerFranchiseId:
      input.homePoints > input.awayPoints ? input.homeFranchiseId : input.awayFranchiseId,
    homePoints: input.homePoints,
    awayPoints: input.awayPoints,
    overtimePeriods: 0,
    outcome: 'played',
    forfeitFranchiseIds: [],
    health: {
      home: {
        version: 'full-court-health-v1',
        teamId: input.homeFranchiseId,
        throughDay: input.dayOffset,
        players: {},
      },
      away: {
        version: 'full-court-health-v1',
        teamId: input.awayFranchiseId,
        throughDay: input.dayOffset,
        players: {},
      },
    },
    injuries: [],
    teamStats: {
      home: {
        franchiseId: input.homeFranchiseId,
        points: input.homePoints,
        possessions: 60,
        periods: [input.homePoints, 0, 0, 0],
      },
      away: {
        franchiseId: input.awayFranchiseId,
        points: input.awayPoints,
        possessions: 60,
        periods: [input.awayPoints, 0, 0, 0],
      },
    },
    playerStats: { home: homePlayers, away: awayPlayers },
  });
}

function universeWithCareer(input: {
  readonly seasonKey: string;
  readonly placementFranchiseId: string;
  readonly rosteredFranchiseId: string;
}) {
  // Only the fields the stat-line derivation reads; the season summary parses
  // the full universe elsewhere, so a narrow stand-in is enough here.
  return {
    seasonKey: input.seasonKey,
    career: {
      controlledPlayerId: 'legacy-player',
      status: 'active' as const,
      placement: { kind: 'drafted' as const, franchiseId: input.placementFranchiseId },
      role: { assignment: 'starter' as const, minutesPerGame: 32 },
    },
    pinnedRoster: { franchises: [] },
    league: {
      version: 2 as const,
      teams: [
        {
          franchiseId: input.rosteredFranchiseId,
          roster: [
            {
              player: { playerId: 'legacy-player', displayName: 'Stat Line Rookie' },
            },
          ],
        },
      ],
      freeAgents: [],
    },
  } as unknown as Parameters<typeof buildHoopLegacySeasonStatLine>[0]['universe'];
}

test('splits regular season and playoffs and keys the line by player id', () => {
  const regular = game({
    fixtureId: 'f-1',
    seasonKey: '2026-27',
    dayOffset: 0,
    homeFranchiseId: 'celtics',
    awayFranchiseId: 'nets',
    homePoints: 20,
    awayPoints: 16,
    homePlayerId: 'legacy-player',
    awayPlayerId: 'other-player',
  });
  // After a trade the controlled athlete plays the away side; the line follows
  // the player id rather than the franchise.
  const traded = game({
    fixtureId: 'f-2',
    seasonKey: '2026-27',
    dayOffset: 2,
    homeFranchiseId: 'knicks',
    awayFranchiseId: 'nets',
    homePoints: 10,
    awayPoints: 18,
    homePlayerId: 'another-player',
    awayPlayerId: 'legacy-player',
  });
  const statLine = buildHoopLegacySeasonStatLine({
    universe: universeWithCareer({
      seasonKey: '2026-27',
      // The saved placement already moved to the new team; the games above span
      // both franchises and still fold into one player line.
      placementFranchiseId: 'nets',
      rosteredFranchiseId: 'nets',
    }),
    regularSeasonGames: [regular, traded],
    playoffGames: [],
  });
  expect(statLine?.regularSeason.gamesPlayed).toBe(2);
  expect(statLine?.regularSeason.points).toBe(38);
  expect(statLine?.playoffs.gamesPlayed).toBe(0);
  expect(statLine?.totals.gamesPlayed).toBe(2);
});

test('starts the next season at zero and ignores the prior season', () => {
  const lastSeason = game({
    fixtureId: 'f-1',
    seasonKey: '2026-27',
    dayOffset: 0,
    homeFranchiseId: 'celtics',
    awayFranchiseId: 'nets',
    homePoints: 22,
    awayPoints: 16,
    homePlayerId: 'legacy-player',
    awayPlayerId: 'other-player',
  });
  const universe = universeWithCareer({
    seasonKey: '2026-27',
    placementFranchiseId: 'celtics',
    rosteredFranchiseId: 'celtics',
  });
  const current = buildHoopLegacySeasonStatLine({
    universe,
    regularSeasonGames: [],
    playoffGames: [],
  });
  expect(current?.regularSeason.gamesPlayed).toBe(0);
  expect(current?.regularSeason.points).toBe(0);

  const previous = buildHoopLegacySeasonStatLine({
    universe: { ...universe, seasonKey: seasonKeySchema.parse('2026-27') },
    regularSeasonGames: [lastSeason],
    playoffGames: [],
  });
  expect(previous?.regularSeason.points).toBe(22);
});
