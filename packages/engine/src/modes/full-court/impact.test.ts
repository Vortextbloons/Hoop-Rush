import { describe, expect, it } from 'bun:test';
import { fullCourtSeasonScoreSchema, type FullCourtSeasonScore } from '@hoop-rush/data-contracts';
import { createEngineContext } from '../../sim/kernel.ts';
import { runFullCourtGame } from './game.ts';
import { fullCourtTestInput, fullCourtTestRoster } from './game-test-support.ts';
import { buildFullCourtImpact } from './impact.ts';
import { buildFullCourtGameLineupsFromFacts } from './report.ts';

const USER = 'user';
const OPPONENT = 'opponent';
const OPPONENT_IDS = ['f', 'g', 'h', 'i', 'j'];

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

function fact(
  playerIds: readonly string[],
  input: {
    readonly seconds: number;
    readonly offensivePossessions: number;
    readonly defensivePossessions: number;
    readonly pointsFor: number;
    readonly pointsAgainst: number;
  },
) {
  const sorted = [...playerIds].sort();
  return {
    playerIds: sorted,
    players: sorted.map((playerId) => ({ playerId, displayName: playerId })),
    ...input,
  };
}

function lineups(
  side: 'home' | 'away',
  facts: readonly ReturnType<typeof fact>[],
  omittedCount = 0,
) {
  return {
    version: 2 as const,
    side,
    sampleThreshold: 100,
    pairs: [
      {
        homePlayerIds: side === 'home' ? ['a', 'b', 'c', 'd', 'e'] : OPPONENT_IDS,
        awayPlayerIds: side === 'home' ? OPPONENT_IDS : ['a', 'b', 'c', 'd', 'e'],
        homePossessions: 50,
        awayPossessions: 50,
        homePoints: 100,
        awayPoints: 90,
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
    lineups: facts,
    omitted: {
      lineups: omittedCount,
      seconds: omittedCount * 1440,
      offensivePossessions: omittedCount * 50,
      defensivePossessions: omittedCount * 50,
      pointsFor: omittedCount === 0 ? 0 : 100,
      pointsAgainst: omittedCount === 0 ? 0 : 90,
    },
  };
}

function regularPlayed(input: {
  readonly slot: number;
  readonly userHome?: boolean;
  readonly homeTeamId?: string;
  readonly awayTeamId?: string;
  readonly homePoints: number;
  readonly awayPoints: number;
  readonly lineups?: ReturnType<typeof lineups>;
}): FullCourtSeasonScore {
  return fullCourtSeasonScoreSchema.parse({
    gameId: `fc-${String(input.slot)}`,
    slot: input.slot,
    homeTeamId: input.homeTeamId ?? (input.userHome === false ? OPPONENT : USER),
    awayTeamId: input.awayTeamId ?? (input.userHome === false ? USER : OPPONENT),
    outcome: {
      kind: 'played',
      homePoints: input.homePoints,
      awayPoints: input.awayPoints,
      ...(input.lineups === undefined ? {} : { lineups: input.lineups }),
    },
  });
}

function twoLineupGame(): FullCourtSeasonScore {
  return regularPlayed({
    slot: 1,
    homePoints: 100,
    awayPoints: 90,
    lineups: lineups('home', [
      fact(['a', 'b', 'c', 'd', 'e'], {
        seconds: 1440,
        offensivePossessions: 50,
        defensivePossessions: 40,
        pointsFor: 60,
        pointsAgainst: 40,
      }),
      fact(['a', 'b', 'c', 'd', 'f'], {
        seconds: 1440,
        offensivePossessions: 50,
        defensivePossessions: 40,
        pointsFor: 40,
        pointsAgainst: 50,
      }),
    ]),
  });
}

describe('Full Court player impact', () => {
  it('returns no rows without recorded lineup facts', () => {
    expect(buildFullCourtImpact({ userTeamId: USER, regularScores: [] })).toEqual({
      sampleThreshold: 300,
      gamesExpected: 0,
      gamesRecorded: 0,
      rows: [],
    });
  });

  it('reports observed on/off minutes, possessions, plus-minus, and ratings', () => {
    const result = buildFullCourtImpact({ userTeamId: USER, regularScores: [twoLineupGame()] });
    expect(result.gamesExpected).toBe(1);
    expect(result.gamesRecorded).toBe(1);
    const find = (id: string) => result.rows.find((row) => row.player.playerId === id);

    expect(find('e')).toEqual({
      player: { playerId: 'e', displayName: 'e' },
      games: 1,
      on: {
        minutes: 24,
        possessions: 45,
        plusMinus: 20,
        offense: 120,
        defense: 100,
        net: 20,
        sampleMet: false,
      },
      off: {
        minutes: 24,
        possessions: 45,
        plusMinus: -10,
        offense: 80,
        defense: 125,
        net: -45,
        sampleMet: false,
      },
      onOff: 65,
    });

    const alwaysOn = find('a');
    expect(alwaysOn).toMatchObject({
      games: 1,
      on: {
        minutes: 48,
        possessions: 90,
        plusMinus: 10,
        offense: 100,
        defense: 112.5,
        net: -12.5,
        sampleMet: false,
      },
      off: {
        minutes: 0,
        possessions: 0,
        plusMinus: 0,
        offense: null,
        defense: null,
        net: null,
        sampleMet: false,
      },
      onOff: null,
    });
  });

  it('marks samples qualified at the possession floor and leaves missing periods null', () => {
    const qualified = buildFullCourtImpact({
      userTeamId: USER,
      regularScores: [
        regularPlayed({
          slot: 1,
          homePoints: 440,
          awayPoints: 400,
          lineups: lineups('home', [
            fact(['a', 'b', 'c', 'd', 'e'], {
              seconds: 2880,
              offensivePossessions: 400,
              defensivePossessions: 400,
              pointsFor: 440,
              pointsAgainst: 400,
            }),
          ]),
        }),
      ],
    });
    expect(qualified.rows[0]).toMatchObject({
      on: {
        possessions: 400,
        offense: 110,
        defense: 100,
        net: 10,
        sampleMet: true,
      },
    });

    const oneSided = buildFullCourtImpact({
      userTeamId: USER,
      regularScores: [
        regularPlayed({
          slot: 1,
          homePoints: 0,
          awayPoints: 100,
          lineups: lineups('home', [
            fact(['a', 'b', 'c', 'd', 'e'], {
              seconds: 1440,
              offensivePossessions: 0,
              defensivePossessions: 100,
              pointsFor: 0,
              pointsAgainst: 100,
            }),
          ]),
        }),
      ],
    });
    expect(oneSided.rows[0]?.on).toMatchObject({
      possessions: 50,
      plusMinus: -100,
      offense: null,
      defense: 100,
      net: null,
      sampleMet: false,
    });
  });

  it('skips forfeits, non-user games, games without lineups, and games with omitted lineups', () => {
    const omittedGame = regularPlayed({
      slot: 4,
      homePoints: 100,
      awayPoints: 90,
      lineups: lineups('home', [], 1),
    });
    const nonUserGame = regularPlayed({
      slot: 5,
      homeTeamId: 'other-home',
      awayTeamId: 'other-away',
      homePoints: 101,
      awayPoints: 99,
      lineups: lineups('home', [
        fact(['x', 'y', 'z', 'w', 'v'], {
          seconds: 1440,
          offensivePossessions: 50,
          defensivePossessions: 50,
          pointsFor: 101,
          pointsAgainst: 99,
        }),
      ]),
    });
    const result = buildFullCourtImpact({
      userTeamId: USER,
      regularScores: [
        twoLineupGame(),
        regularPlayed({ slot: 2, userHome: false, homePoints: 88, awayPoints: 101 }),
        {
          gameId: 'fc-3',
          slot: 3,
          homeTeamId: USER,
          awayTeamId: OPPONENT,
          outcome: { kind: 'forfeit', losingSides: ['home'] },
        },
        omittedGame,
        nonUserGame,
      ],
    });
    expect(result.gamesExpected).toBe(3);
    expect(result.gamesRecorded).toBe(1);
    expect(result.rows.map((row) => row.player.playerId)).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
    expect(result.rows.find((row) => row.player.playerId === 'e')?.on.plusMinus).toBe(20);
  });

  it('ignores player box rows and rejects lineups recorded for the wrong side', () => {
    const scores = [twoLineupGame()];
    const baseline = buildFullCourtImpact({ userTeamId: USER, regularScores: scores });
    const withBoxRows = buildFullCourtImpact({
      userTeamId: USER,
      regularScores: scores,
      playerRows: [
        {
          playerId: 'e',
          displayName: 'e',
          positions: ['G'],
          teamId: USER,
          teamName: USER,
          games: 82,
          starts: 82,
          minutes: 3000,
          mpg: 36.6,
          ppg: 40,
          rpg: 10,
          apg: 10,
          spg: 3,
          bpg: 3,
          topg: 0,
          tpmPg: 8,
          fgPct: 0.6,
          tpPct: 0.5,
          ftPct: 0.9,
          tsPct: 0.7,
          points: 3280,
          rebounds: 820,
          offRebounds: 100,
          defRebounds: 720,
          assists: 820,
          steals: 246,
          blocks: 246,
          turnovers: 0,
          fouls: 100,
          fgm: 1000,
          fga: 1800,
          tpm: 656,
          tpa: 1300,
          ftm: 624,
          fta: 700,
          gameScorePg: 30,
        },
      ],
    });
    expect(withBoxRows).toEqual(baseline);

    const wrongSide = regularPlayed({
      slot: 1,
      homePoints: 100,
      awayPoints: 90,
      lineups: lineups('away', [
        fact(['a', 'b', 'c', 'd', 'e'], {
          seconds: 2880,
          offensivePossessions: 100,
          defensivePossessions: 100,
          pointsFor: 90,
          pointsAgainst: 100,
        }),
      ]),
    });
    expect(() => buildFullCourtImpact({ userTeamId: USER, regularScores: [wrongSide] })).toThrow(
      /wrong side/,
    );
  });

  it('summarizes simulated lineup facts deterministically across reloads', () => {
    const ctx = createEngineContext();
    const scores: FullCourtSeasonScore[] = [];
    for (let slot = 1; slot <= 4; slot += 1) {
      const outcome = runFullCourtGame(
        fullCourtTestInput({
          seed: `impact-real-${String(slot)}`,
          homeRoster: fullCourtTestRoster('impact-real-home', 8),
          awayRoster: fullCourtTestRoster('impact-real-away', 8),
        }),
        ctx,
        { lineupFacts: true },
      );
      if (outcome.lineupFacts == null) throw new Error('expected lineup facts');
      const teamLineups = buildFullCourtGameLineupsFromFacts({
        kind: 'played',
        gameId: `fc-${String(slot)}`,
        userSide: 'home',
        result: outcome.result,
        facts: outcome.lineupFacts,
      });
      scores.push(
        fullCourtSeasonScoreSchema.parse({
          gameId: `fc-${String(slot)}`,
          slot,
          homeTeamId: USER,
          awayTeamId: OPPONENT,
          outcome: {
            kind: 'played',
            homePoints: outcome.result.home.box.points,
            awayPoints: outcome.result.away.box.points,
            lineups: teamLineups,
          },
        }),
      );
    }

    const first = buildFullCourtImpact({ userTeamId: USER, regularScores: scores });
    const reloaded = buildFullCourtImpact({
      userTeamId: USER,
      regularScores: scores.map((row) => fullCourtSeasonScoreSchema.parse(row)),
    });
    expect(reloaded).toEqual(first);
    expect(first.gamesRecorded).toBe(scores.length);
    expect(first.rows.length).toBeGreaterThan(0);
    for (const row of first.rows) {
      expect(Number.isFinite(row.on.minutes)).toBe(true);
      expect(row.games).toBeLessThanOrEqual(scores.length);
      expect(row.on.possessions).toBeGreaterThan(0);
    }
  });
});
