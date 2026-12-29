import { describe, expect, test } from 'bun:test';
import { render } from 'svelte/server';
import {
  fullCourtSeasonScoreSchema,
  type FullCourtPlayoffScore,
  type FullCourtSeasonScore,
} from '@hoop-rush/data-contracts';
import { buildFullCourtImpact, buildFullCourtSeasonStats } from '@hoop-rush/engine';
import FullCourtLineupLab from './FullCourtLineupLab.svelte';

const USER = 'user';
const OPPONENT = 'opponent';
const PLAYOFF_OPPONENT = 'playoff-opponent';
const userIds = ['a', 'b', 'c', 'd', 'e'];
const opponentIds = ['f', 'g', 'h', 'i', 'j'];

const zeroPairStats = {
  homeFga: 0,
  awayFga: 0,
  homeFta: 0,
  awayFta: 0,
  homeTurnovers: 0,
  awayTurnovers: 0,
  homeAssists: 0,
  awayAssists: 0,
};

function lineupFacts(side: 'home' | 'away', pointsFor: number, pointsAgainst: number) {
  return {
    version: 2 as const,
    side,
    sampleThreshold: 20,
    pairs: [
      {
        homePlayerIds: side === 'home' ? userIds : opponentIds,
        awayPlayerIds: side === 'home' ? opponentIds : userIds,
        homePossessions: 50,
        awayPossessions: 50,
        homePoints: side === 'home' ? pointsFor : pointsAgainst,
        awayPoints: side === 'home' ? pointsAgainst : pointsFor,
        ...zeroPairStats,
      },
    ],
    omittedPairs: {
      pairs: 0,
      homePossessions: 0,
      awayPossessions: 0,
      homePoints: 0,
      awayPoints: 0,
      ...zeroPairStats,
    },
    lineups: [
      {
        playerIds: [...userIds],
        players: userIds.map((playerId) => ({ playerId, displayName: playerId.toUpperCase() })),
        seconds: 2400,
        offensivePossessions: 50,
        defensivePossessions: 50,
        pointsFor,
        pointsAgainst,
      },
    ],
    omitted: {
      lineups: 0,
      seconds: 0,
      offensivePossessions: 0,
      defensivePossessions: 0,
      pointsFor: 0,
      pointsAgainst: 0,
    },
  };
}

function regularPlayed(input: {
  readonly slot: number;
  readonly userHome: boolean;
  readonly userPoints: number;
  readonly opponentPoints: number;
  readonly facts: boolean;
}): FullCourtSeasonScore {
  return fullCourtSeasonScoreSchema.parse({
    gameId: `fc-${String(input.slot)}`,
    slot: input.slot,
    homeTeamId: input.userHome ? USER : OPPONENT,
    awayTeamId: input.userHome ? OPPONENT : USER,
    outcome: {
      kind: 'played',
      homePoints: input.userHome ? input.userPoints : input.opponentPoints,
      awayPoints: input.userHome ? input.opponentPoints : input.userPoints,
      ...(input.facts
        ? {
            lineups: lineupFacts(
              input.userHome ? 'home' : 'away',
              input.userPoints,
              input.opponentPoints,
            ),
          }
        : {}),
    },
  });
}

function seasonFixture() {
  const regularScores: FullCourtSeasonScore[] = [
    // Played with paired facts: counted by both impact and actual fives.
    regularPlayed({ slot: 1, userHome: true, userPoints: 100, opponentPoints: 90, facts: true }),
    // Played without lineup facts (historical save): eligible, but not recorded.
    regularPlayed({ slot: 2, userHome: false, userPoints: 101, opponentPoints: 88, facts: false }),
    fullCourtSeasonScoreSchema.parse({
      gameId: 'fc-3',
      slot: 3,
      homeTeamId: USER,
      awayTeamId: OPPONENT,
      outcome: { kind: 'forfeit', losingSides: ['home'] },
    }),
  ];
  const playoffPlayed: FullCourtPlayoffScore = {
    gameId: 'fcp-1-0-1',
    dayOffset: 173,
    homeTeamId: USER,
    awayTeamId: PLAYOFF_OPPONENT,
    winnerTeamId: USER,
    outcome: {
      kind: 'played',
      homePoints: 95,
      awayPoints: 90,
      lineups: lineupFacts('home', 95, 90),
    },
  };
  const playoffForfeit: FullCourtPlayoffScore = {
    gameId: 'fcp-1-0-2',
    dayOffset: 175,
    homeTeamId: USER,
    awayTeamId: PLAYOFF_OPPONENT,
    winnerTeamId: PLAYOFF_OPPONENT,
    outcome: { kind: 'forfeit', losingSides: ['home'] },
  };
  const seasonStats = buildFullCourtSeasonStats({
    userTeamId: USER,
    regularScores,
    series: [
      {
        seriesId: 'fcps-1-0',
        round: 1,
        highTeamId: USER,
        lowTeamId: PLAYOFF_OPPONENT,
        games: [playoffPlayed, playoffForfeit],
      },
    ],
  });
  const impact = buildFullCourtImpact({ userTeamId: USER, regularScores, playerRows: [] });
  return { seasonStats, impact };
}

function renderedText(props: {
  readonly impact: ReturnType<typeof buildFullCourtImpact>;
  readonly lineups: ReturnType<typeof buildFullCourtSeasonStats>['lineups'];
  readonly regularSeasonPlayedGames: number;
  readonly impactView: 'players' | 'fives';
}): string {
  const { body } = render(FullCourtLineupLab, { props });
  return body.replace(/\s+/g, ' ');
}

describe('FullCourtLineupLab coverage captions', () => {
  test('labels player impact as regular-season coverage and keeps fives combined', () => {
    const { seasonStats, impact } = seasonFixture();

    // Forfeits are not eligible played games in either phase; the legacy
    // played game without facts stays eligible but unrecorded.
    expect(seasonStats.regular.playedGames).toBe(2);
    expect(seasonStats.regular.forfeitGames).toBe(1);
    expect(impact.gamesRecorded).toBe(1);
    expect(seasonStats.lineups.gamesExpected).toBe(3);
    expect(seasonStats.lineups.gamesRecorded).toBe(2);
    expect(impact.rows.length).toBeGreaterThan(0);

    const players = renderedText({
      impact,
      lineups: seasonStats.lineups,
      regularSeasonPlayedGames: seasonStats.regular.playedGames,
      impactView: 'players',
    });
    expect(players).toContain('1 of 2 regular-season played games recorded');
    expect(players).not.toContain('1 of 3 regular-season played games');
    expect(players).toContain('not reconciled to team point differential');

    const fives = renderedText({
      impact,
      lineups: seasonStats.lineups,
      regularSeasonPlayedGames: seasonStats.regular.playedGames,
      impactView: 'fives',
    });
    expect(fives).toContain('2 of 3 regular-season and postseason played games with lineup facts');
    expect(fives).toContain(`* below ${String(seasonStats.lineups.sampleThreshold)} possessions`);
  });
});
