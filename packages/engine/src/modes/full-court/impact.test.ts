import { describe, expect, it } from 'bun:test';
import { fullCourtSeasonScoreSchema, type FullCourtSeasonScore } from '@hoop-rush/data-contracts';
import { createEngineContext } from '../../sim/kernel.ts';
import type { FullCourtPlayerSeasonRow } from './awards.ts';
import { runFullCourtGame } from './game.ts';
import { fullCourtTestInput, fullCourtTestRoster } from './game-test-support.ts';
import { fitRidge } from './impact-regression.ts';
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
    homeFga: number;
    awayFga: number;
    homeFta: number;
    awayFta: number;
    homeTurnovers: number;
    awayTurnovers: number;
    homeAssists: number;
    awayAssists: number;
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
      ...zeroPairStats,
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
  it('counts a weighted observation once on each diagonal of the ridge fit', () => {
    const { coefficients } = fitRidge(
      [
        {
          columns: new Map([
            [0, 1],
            [1, -1],
          ]),
          value: 12,
          weight: 2,
        },
      ],
      [2, 2],
    );
    expect(Array.from(coefficients)).toEqual([4, -4]);
  });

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
    expect(twoWay.offense).toBeGreaterThan(0);
    expect(twoWay.defense).toBeGreaterThan(0);
    expect(result.rows.some((row) => row.index < 0)).toBe(true);
    for (const row of result.rows) {
      expect(Math.abs(row.index - row.offense - row.defense)).toBeLessThan(0.11);
      expect(row.sampleMet).toBe(true);
      expect(row.inseparable).toBe(false);
      expect(row.independentPossessions).toBeGreaterThanOrEqual(300);
      expect(row.seasonValue).toBeCloseTo((row.index * row.possessions) / 100, -1);
      expect(row.form).toHaveLength(20);
      expect(row.factors).toHaveLength(8);
      expect(row.offPossessions).toBe(800);
    }
    expect(luka.form).not.toEqual(mourning.form);
    expect(luka.onOff).toBe(54.5);
  });

  it('absorbs a uniform scoring lift into the team baseline and flags inseparable teammates', () => {
    const build = (scoringLift: number) =>
      buildFullCourtImpact({
        userTeamId: USER,
        playerRows: [],
        regularScores: [
          score(1, 201 + 2 * scoringLift, 200, true, [
            {
              ...zeroPairStats,
              homePlayerIds: ['luka', 'two-way', 'mourning', 'reaves', 'redick'],
              awayPlayerIds: opponentIds,
              homePossessions: 400,
              awayPossessions: 400,
              homePoints: 111 + scoringLift,
              awayPoints: 100,
            },
            {
              ...zeroPairStats,
              homePlayerIds: ['bench', 'filler', 'mourning', 'reaves', 'redick'],
              awayPlayerIds: opponentIds,
              homePossessions: 400,
              awayPossessions: 400,
              homePoints: 90 + scoringLift,
              awayPoints: 100,
            },
          ]),
        ],
      });
    const result = build(0);
    expect(build(40).rows.map((row) => [row.player.playerId, row.index, row.seasonValue])).toEqual(
      result.rows.map((row) => [row.player.playerId, row.index, row.seasonValue]),
    );
    expect(result.rows.find((row) => row.player.playerId === 'luka')).toMatchObject({
      possessions: 400,
      offPossessions: 400,
      independentPossessions: 0,
      sampleMet: false,
      inseparable: true,
    });
  });

  it('keeps defensive estimates anchored when a guard and rim protector rarely play apart', () => {
    const pair = (homePlayerIds: string[], possessions: number, awayPoints: number) => ({
      ...zeroPairStats,
      homePlayerIds,
      awayPlayerIds: opponentIds,
      homePossessions: possessions,
      awayPossessions: possessions,
      homePoints: possessions,
      awayPoints,
    });
    const shared = ['reaves', 'redick', 'two-way'];
    const games = Array.from({ length: 70 }, (_, index) =>
      score(index + 1, 100, 101, true, [
        pair([...shared, 'luka', 'mourning'], 50, 50),
        pair([...shared, 'bench', 'filler'], 50, 51),
      ]),
    );
    games.push(
      score(71, 100, 101, true, [
        pair([...shared, 'luka', 'bench'], 50, 25),
        pair([...shared, 'mourning', 'bench'], 50, 76),
      ]),
    );
    const result = buildFullCourtImpact({
      userTeamId: USER,
      regularScores: games,
      playerRows: rows.map((row) =>
        row.playerId === 'mourning' ? { ...row, blocks: 120, defRebounds: 300 } : row,
      ),
    });
    const guard = result.rows.find((row) => row.player.playerId === 'luka');
    const center = result.rows.find((row) => row.player.playerId === 'mourning');
    expect(guard).toMatchObject({
      independentPossessions: 100,
      sampleMet: false,
      inseparable: true,
    });
    expect(center?.defense ?? -Infinity).toBeGreaterThan(guard?.defense ?? Infinity);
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
          homeRoster: fullCourtTestRoster('impact-real-home', 8),
          awayRoster: fullCourtTestRoster('impact-real-away', 8),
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
      expect(Number.isFinite(row.index)).toBe(true);
      expect(row.form).toHaveLength(row.games);
      expect(row.games).toBeLessThanOrEqual(6);
    }
  });

  it('rewards low-usage creation over high-usage volume when the team scores better', () => {
    const rolePlayers = ['r1', 'r2', 'r3', 'r4'];
    const games: FullCourtSeasonScore[] = [];
    for (let slot = 1; slot <= 12; slot += 1) {
      games.push(
        score(slot, 355, 300, true, [
          {
            homePlayerIds: ['nash', ...rolePlayers],
            awayPlayerIds: opponentIds,
            homePossessions: 50,
            awayPossessions: 50,
            homePoints: 130,
            awayPoints: 100,
            ...zeroPairStats,
          },
          {
            homePlayerIds: ['beal', ...rolePlayers],
            awayPlayerIds: opponentIds,
            homePossessions: 50,
            awayPossessions: 50,
            homePoints: 105,
            awayPoints: 100,
            ...zeroPairStats,
          },
          {
            homePlayerIds: ['beal', 'nash', 'r1', 'r2', 'r3'],
            awayPlayerIds: opponentIds,
            homePossessions: 50,
            awayPossessions: 50,
            homePoints: 120,
            awayPoints: 100,
            ...zeroPairStats,
          },
        ]),
      );
    }
    const archetypeRows = [
      playerRow('beal', USER, { points: 2600, assists: 300, fga: 2100, tsPct: 0.54 }),
      playerRow('nash', USER, { points: 900, assists: 700, fga: 650, tsPct: 0.6 }),
      ...rolePlayers.map((id) => playerRow(id, USER)),
      ...opponentIds.map((id) => playerRow(id, OPPONENT)),
    ];
    const result = buildFullCourtImpact({
      userTeamId: USER,
      regularScores: games,
      playerRows: archetypeRows,
    });
    const beal = result.rows.find((row) => row.player.playerId === 'beal');
    const nash = result.rows.find((row) => row.player.playerId === 'nash');
    expect(beal).toBeDefined();
    expect(nash).toBeDefined();
    if (beal === undefined || nash === undefined) return;
    expect(nash.offense).toBeGreaterThan(beal.offense);
    expect(nash.index).toBeGreaterThan(beal.index);
  });

  it('accounts for creation workload when evaluating ball security', () => {
    const regularScores = season(8);
    const security = (turnovers: number) => {
      const playerRows = rows.map((row) => {
        if (row.playerId === 'luka')
          return { ...playerRow('luka', USER), assists: 1200, turnovers };
        if (row.playerId === 'bench') return playerRow('bench', USER);
        return row;
      });
      const result = buildFullCourtImpact({ userTeamId: USER, regularScores, playerRows });
      const percentile = (id: string) => {
        const player = result.rows.find((row) => row.player.playerId === id);
        const factor = player?.factors.find((factor) => factor.key === 'security');
        if (factor === undefined) throw new Error(`Missing ball security factor for ${id}`);
        return factor.percentile;
      };
      return percentile('luka') - percentile('bench');
    };
    expect(security(195)).toBeGreaterThan(0);
    expect(security(400)).toBeLessThan(0);
  });

  it('does not reward high scoring volume when it comes at a large efficiency cost', () => {
    const volumeRows = rows.map((row) => {
      if (row.playerId === 'luka') {
        return {
          ...row,
          displayName: 'volume scorer',
          games: 75,
          points: 2200,
          fga: 1900,
          fta: 600,
          assists: 250,
          turnovers: 300,
          tsPct: 0.51,
        };
      }
      if (row.playerId === 'bench') {
        return {
          ...row,
          displayName: 'reserve',
          games: 82,
          points: 300,
          fga: 280,
          fta: 60,
          assists: 40,
          turnovers: 40,
          tsPct: 0.63,
        };
      }
      return row;
    });
    const result = buildFullCourtImpact({
      userTeamId: USER,
      regularScores: season(8),
      playerRows: volumeRows,
    });
    const scorer = result.rows.find((row) => row.player.playerId === 'luka');
    const reserve = result.rows.find((row) => row.player.playerId === 'bench');
    expect(scorer).toBeDefined();
    expect(reserve).toBeDefined();
    if (scorer === undefined || reserve === undefined) return;
    expect(scorer.offense).toBeLessThan(reserve.offense);
    expect(scorer.index).toBeLessThan(reserve.index);
  });

  it('ranks a 24-point scorer above a 10-point high-efficiency reserve', () => {
    const closeRows = rows.map((row) => {
      if (row.playerId === 'luka') {
        return { ...row, points: 1900, games: 78, fga: 1500, fta: 500, assists: 320, tsPct: 0.56 };
      }
      if (row.playerId === 'bench') {
        return {
          ...row,
          points: 780,
          games: 78,
          rebounds: 120,
          offRebounds: 30,
          defRebounds: 90,
          steals: 24,
          blocks: 12,
          fouls: 48,
          fga: 580,
          fta: 100,
          assists: 220,
          tsPct: 0.63,
        };
      }
      return row;
    });
    const result = buildFullCourtImpact({
      userTeamId: USER,
      regularScores: season(8),
      playerRows: closeRows,
    });
    const scorer = result.rows.find((row) => row.player.playerId === 'luka');
    const reserve = result.rows.find((row) => row.player.playerId === 'bench');
    expect(scorer).toBeDefined();
    expect(reserve).toBeDefined();
    if (scorer === undefined || reserve === undefined) return;
    expect(scorer.index).toBeGreaterThan(reserve.index);
  });

  it('credits recorded defensive events in the box prior', () => {
    const regularScores = season(8);
    const baseRows = rows.map((row) =>
      row.playerId === 'luka' ? { ...row, steals: 60, blocks: 20, defRebounds: 200 } : row,
    );
    const boostedRows = baseRows.map((row) =>
      row.playerId === 'luka' ? { ...row, steals: 140, blocks: 140, defRebounds: 400 } : row,
    );
    const base = buildFullCourtImpact({
      userTeamId: USER,
      regularScores,
      playerRows: baseRows,
    });
    const boosted = buildFullCourtImpact({
      userTeamId: USER,
      regularScores,
      playerRows: boostedRows,
    });
    const baseDefense = base.rows.find((row) => row.player.playerId === 'luka')?.defense;
    const boostedDefense = boosted.rows.find((row) => row.player.playerId === 'luka')?.defense;
    expect(baseDefense).toBeDefined();
    expect(boostedDefense).toBeDefined();
    if (baseDefense === undefined || boostedDefense === undefined) return;
    expect(boostedDefense).toBeGreaterThan(baseDefense);
  });

  it('does not score missed games against an injured player', () => {
    const played = season(4);
    const missedGames: FullCourtSeasonScore[] = [];
    for (let slot = 5; slot <= 8; slot += 1) {
      const pairs = omissions.map(([omitted, homePoints, awayPoints]) => ({
        homePlayerIds: allUsers.filter((id) => id !== omitted && id !== 'bench').concat('filler'),
        awayPlayerIds: opponentIds,
        homePossessions: 40,
        awayPossessions: 40,
        homePoints,
        awayPoints,
        ...zeroPairStats,
      }));
      missedGames.push(
        score(
          slot,
          pairs.reduce((total, pair) => total + pair.homePoints, 0),
          pairs.reduce((total, pair) => total + pair.awayPoints, 0),
          true,
          pairs,
        ),
      );
    }
    const injuredRows = [
      ...rows.map((row) => (row.playerId === 'bench' ? { ...row, games: 4 } : row)),
      playerRow('filler', USER),
    ];
    const withMissedGames = buildFullCourtImpact({
      userTeamId: USER,
      regularScores: [...played, ...missedGames],
      playerRows: injuredRows,
    });
    const withoutMissedGames = buildFullCourtImpact({
      userTeamId: USER,
      regularScores: played,
      playerRows: injuredRows,
    });
    const benchWith = withMissedGames.rows.find((row) => row.player.playerId === 'bench');
    const benchWithout = withoutMissedGames.rows.find((row) => row.player.playerId === 'bench');
    expect(benchWith).toBeDefined();
    expect(benchWithout).toBeDefined();
    if (benchWith === undefined || benchWithout === undefined) return;
    expect(benchWith.offPossessions).toBe(160);
    expect(benchWith.offPossessions).toBe(benchWithout.offPossessions);
    expect(benchWith.form).toEqual(benchWithout.form);
    expect(benchWith.possessions).toBeGreaterThan(0);
  });

  it('averages EPM, LEBRON, and DARKO components into the headline index', () => {
    const result = buildFullCourtImpact({
      userTeamId: USER,
      regularScores: season(20),
      playerRows: rows,
    });
    expect(result.rows.length).toBeGreaterThan(0);
    for (const row of result.rows) {
      expect(row.components.map((component) => component.key)).toEqual(['epm', 'lebron', 'darko']);
      const meanOffense = row.components.reduce((sum, component) => sum + component.offense, 0) / 3;
      const meanDefense = row.components.reduce((sum, component) => sum + component.defense, 0) / 3;
      const meanIndex = row.components.reduce((sum, component) => sum + component.index, 0) / 3;
      expect(Math.abs(row.offense - meanOffense)).toBeLessThan(0.15);
      expect(Math.abs(row.defense - meanDefense)).toBeLessThan(0.15);
      expect(Math.abs(row.index - meanIndex)).toBeLessThan(0.15);
    }
  });

  it('applies LEBRON luck adjustment when shot volume is recorded in lineup pairs', () => {
    const baseScores = season(12);
    const withShootingVariance = baseScores.map((game, index) => {
      if (game.outcome.kind !== 'played' || game.outcome.lineups === undefined) return game;
      const { lineups } = game.outcome;
      const luckLift = index % 2 === 0 ? 18 : -18;
      const lukaPairs = lineups.pairs.filter((pair) => pair.homePlayerIds.includes('luka')).length;
      return fullCourtSeasonScoreSchema.parse({
        ...game,
        outcome: {
          ...game.outcome,
          homePoints: game.outcome.homePoints + lukaPairs * luckLift,
          lineups: {
            ...lineups,
            lineups: lineups.lineups.map((lineup) => ({
              ...lineup,
              pointsFor: lineup.pointsFor + lukaPairs * luckLift,
            })),
            pairs: lineups.pairs.map((pair) => ({
              ...pair,
              homePoints: pair.homePoints + (pair.homePlayerIds.includes('luka') ? luckLift : 0),
              homeFga: 36,
              awayFga: 36,
              homeFta: 10,
              awayFta: 10,
            })),
          },
        },
      });
    });
    const result = buildFullCourtImpact({
      userTeamId: USER,
      regularScores: withShootingVariance,
      playerRows: rows,
    });
    const luka = result.rows.find((row) => row.player.playerId === 'luka');
    const epm = luka?.components.find((c) => c.key === 'epm');
    const lebron = luka?.components.find((c) => c.key === 'lebron');
    expect(epm).toBeDefined();
    expect(lebron).toBeDefined();
    expect(lebron).not.toEqual(epm);
  });

  it('weights recent games more heavily in DARKO when a player improves mid-season', () => {
    const scores: FullCourtSeasonScore[] = [];
    for (let slot = 1; slot <= 24; slot += 1) {
      const recentBoost = slot > 12 ? 12 : -12;
      const pairs = allUsers.map((omitted) => ({
        homePlayerIds: allUsers.filter((id) => id !== omitted),
        awayPlayerIds: opponentIds,
        homePossessions: 40,
        awayPossessions: 40,
        homePoints: 100 + (omitted === 'luka' ? 0 : recentBoost),
        awayPoints: 100,
        ...zeroPairStats,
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
    const result = buildFullCourtImpact({
      userTeamId: USER,
      regularScores: scores,
      playerRows: [],
    });
    const luka = result.rows.find((row) => row.player.playerId === 'luka');
    const epm = luka?.components.find((c) => c.key === 'epm');
    const darko = luka?.components.find((c) => c.key === 'darko');
    expect(epm).toBeDefined();
    expect(darko).toBeDefined();
    if (epm === undefined || darko === undefined) return;
    expect(epm.offense).toBe(0);
    expect(darko.offense).toBeGreaterThan(epm.offense);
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
