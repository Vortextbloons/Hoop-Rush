import { describe, expect, it } from 'bun:test';
import { fullCourtSeasonScoreSchema, type FullCourtSeasonScore } from '@hoop-rush/data-contracts';
import { createEngineContext } from '../../sim/kernel.ts';
import type { FullCourtPlayerSeasonRow } from './awards.ts';
import { runFullCourtGame } from './game.ts';
import { fullCourtTestInput, fullCourtTestRoster } from './game-test-support.ts';
import { buildFullCourtImpact } from './impact.ts';
import { buildFullCourtGameLineupsFromFacts } from './report.ts';

const USER = 'user';
const OPPONENT = 'opponent';

function playerRow(
  playerId: string,
  teamId: string,
  overrides: Partial<FullCourtPlayerSeasonRow> = {},
): FullCourtPlayerSeasonRow {
  return {
    playerId,
    displayName: playerId,
    positions: ['G'],
    teamId,
    teamName: teamId,
    games: 80,
    starts: 60,
    minutes: 2400,
    mpg: 30,
    ppg: 18,
    rpg: 5,
    apg: 5,
    spg: 1,
    bpg: 0.5,
    topg: 2,
    tpmPg: 2,
    fgPct: 0.48,
    tpPct: 0.36,
    ftPct: 0.8,
    tsPct: 0.56,
    points: 1440,
    rebounds: 400,
    offRebounds: 100,
    defRebounds: 300,
    assists: 400,
    steals: 80,
    blocks: 40,
    turnovers: 160,
    fouls: 160,
    fgm: 550,
    fga: 1150,
    tpm: 160,
    tpa: 440,
    ftm: 180,
    fta: 225,
    gameScorePg: 15,
    ...overrides,
  };
}

function score(
  slot: number,
  homePoints: number,
  awayPoints: number,
  userHome: boolean,
  pairs: {
    homePlayerIds: string[];
    awayPlayerIds: string[];
    homePossessions: number;
    awayPossessions: number;
    homePoints: number;
    awayPoints: number;
  }[],
): FullCourtSeasonScore {
  return fullCourtSeasonScoreSchema.parse({
    gameId: `fc-${String(slot)}`,
    slot,
    homeTeamId: userHome ? USER : OPPONENT,
    awayTeamId: userHome ? OPPONENT : USER,
    outcome: {
      kind: 'played',
      homePoints,
      awayPoints,
      lineups: {
        version: 2,
        side: userHome ? 'home' : 'away',
        sampleThreshold: 100,
        lineups: [
          {
            playerIds: ['bench', 'luka', 'mourning', 'reaves', 'redick', 'two-way'],
            players: ['bench', 'luka', 'mourning', 'reaves', 'redick', 'two-way'].map((id) => ({
              playerId: id,
              displayName: id,
            })),
            seconds: 2880,
            offensivePossessions: 100,
            defensivePossessions: 100,
            pointsFor: homePoints,
            pointsAgainst: awayPoints,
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
        pairs: pairs.map((pair) => ({
          ...pair,
          homePlayerIds: [...pair.homePlayerIds].sort(),
          awayPlayerIds: [...pair.awayPlayerIds].sort(),
        })),
        omittedPairs: {
          pairs: 0,
          homePossessions: 0,
          awayPossessions: 0,
          homePoints: 0,
          awayPoints: 0,
        },
      },
    },
  });
}

const opponentIds = ['o1', 'o2', 'o3', 'o4', 'o5'];

const allUsers = ['luka', 'two-way', 'mourning', 'reaves', 'redick', 'bench'];
/** Each five omits one player; the missing player's impact shows up in the delta. */
const omissions: readonly [string, number, number][] = [
  ['luka', 90, 112],
  ['two-way', 95, 114],
  ['mourning', 104, 110],
  ['reaves', 110, 102],
  ['redick', 110, 102],
  ['bench', 110, 102],
];

function season(pairCount: number): FullCourtSeasonScore[] {
  const scores: FullCourtSeasonScore[] = [];
  for (let slot = 1; slot <= pairCount; slot += 1) {
    const pairs = omissions.map(([omitted, homePoints, awayPoints]) => ({
      homePlayerIds: allUsers.filter((id) => id !== omitted),
      awayPlayerIds: opponentIds,
      homePossessions: 40,
      awayPossessions: 40,
      homePoints,
      awayPoints,
    }));
    scores.push(
      score(
        slot,
        pairs.reduce((total, pair) => total + pair.homePoints, 0),
        pairs.reduce((total, pair) => total + pair.awayPoints, 0),
        true,
        pairs,
      ),
    );
  }
  return scores;
}

const rows = [
  playerRow('luka', USER, {
    points: 2800,
    fgm: 1000,
    fga: 1900,
    tpm: 300,
    assists: 560,
    tsPct: 0.62,
  }),
  playerRow('two-way', USER, { points: 1800, assists: 440, steals: 140, blocks: 160, tsPct: 0.6 }),
  playerRow('reaves', USER),
  playerRow('redick', USER),
  playerRow('mourning', USER, {
    points: 700,
    blocks: 220,
    defRebounds: 600,
    offRebounds: 40,
    tsPct: 0.58,
  }),
  playerRow('bench', USER, { games: 40, points: 320, minutes: 800, mpg: 20 }),
  ...opponentIds.map((id) => playerRow(id, OPPONENT)),
];

describe('Full Court impact index', () => {
  it('produces no rows without paired lineup facts', () => {
    expect(buildFullCourtImpact({ userTeamId: USER, regularScores: [], playerRows: rows })).toEqual(
      {
        gamesRecorded: 0,
        pairsRecorded: 0,
        rows: [],
      },
    );
  });

  it('splits offense from defense and rewards a two-way contributor', () => {
    const result = buildFullCourtImpact({
      userTeamId: USER,
      regularScores: season(20),
      playerRows: rows,
    });
    const find = (id: string) => result.rows.find((row) => row.player.playerId === id);
    const luka = find('luka');
    const twoWay = find('two-way');
    const mourning = find('mourning');
    expect(luka).toBeDefined();
    expect(twoWay).toBeDefined();
    expect(mourning).toBeDefined();
    if (luka === undefined || twoWay === undefined || mourning === undefined) return;
    expect(luka.offense).toBeGreaterThan(luka.defense);
    expect(mourning.defense).toBeGreaterThan(mourning.offense);
    expect(twoWay.offense).toBeGreaterThan(55);
    expect(twoWay.defense).toBeGreaterThan(55);
    for (const row of result.rows) {
      expect(row.index).toBeGreaterThanOrEqual(0);
      expect(row.index).toBeLessThanOrEqual(100);
      expect(row.form).toHaveLength(20);
      expect(row.factors).toHaveLength(6);
    }
  });

  it('derives an index from real simulated lineup facts', () => {
    const ctx = createEngineContext();
    const games: FullCourtSeasonScore[] = [];
    let sample: ReturnType<typeof runFullCourtGame> | null = null;
    for (let slot = 1; slot <= 6; slot += 1) {
      const seed = `impact-real-${String(slot)}`;
      const outcome = runFullCourtGame(
        fullCourtTestInput({
          seed,
          homeRoster: fullCourtTestRoster(`${seed}-home`, 8),
          awayRoster: fullCourtTestRoster(`${seed}-away`, 8),
        }),
        ctx,
        { lineupFacts: true },
      );
      sample = outcome;
      if (outcome.lineupFacts == null) continue;
      const lineups = buildFullCourtGameLineupsFromFacts({
        kind: 'played',
        gameId: `fc-${String(slot)}`,
        userSide: 'home',
        result: outcome.result,
        facts: outcome.lineupFacts,
      });
      games.push(
        fullCourtSeasonScoreSchema.parse({
          gameId: `fc-${String(slot)}`,
          slot,
          homeTeamId: USER,
          awayTeamId: OPPONENT,
          outcome: {
            kind: 'played',
            homePoints: outcome.result.home.box.points,
            awayPoints: outcome.result.away.box.points,
            lineups,
          },
        }),
      );
    }
    expect(games.length).toBe(6);
    if (sample === null) return;
    const realRows = [
      ...sample.result.home.players.map((player) => playerRow(player.playerId, USER)),
      ...sample.result.away.players.map((player) => playerRow(player.playerId, OPPONENT)),
    ];
    const result = buildFullCourtImpact({
      userTeamId: USER,
      regularScores: games,
      playerRows: realRows,
    });
    expect(result.pairsRecorded).toBeGreaterThan(0);
    expect(result.rows.length).toBeGreaterThan(0);
    for (const row of result.rows) {
      expect(row.index).toBeGreaterThanOrEqual(0);
      expect(row.index).toBeLessThanOrEqual(100);
      expect(row.form).toHaveLength(6);
    }
  });

  it('is deterministic and reload-stable', () => {
    const scores = season(10);
    const first = buildFullCourtImpact({
      userTeamId: USER,
      regularScores: scores,
      playerRows: rows,
    });
    const second = buildFullCourtImpact({
      userTeamId: USER,
      regularScores: scores.map((scoreRow) => fullCourtSeasonScoreSchema.parse(scoreRow)),
      playerRows: rows,
    });
    expect(second).toEqual(first);
  });
});
