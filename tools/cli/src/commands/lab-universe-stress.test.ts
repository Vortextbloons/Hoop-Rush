import { describe, expect, test } from 'bun:test';
import type { UniverseGameSummary, UniversePlayerSeasonStats } from '@hoop-rush/data-contracts';
import { createPackagedData } from './data-loader.ts';
import {
  WILD_TEAMS,
  buildCustomLabRosterFile,
  buildWildLineupCatalog,
  gradeCustomLab,
  summarizeRegularSeason,
} from './lab-universe-stress.ts';

describe('universe-stress custom lab roster', () => {
  test('builds 30 twelve-man rosters, ten teams per archetype', () => {
    const { file, archetypeByTeam } = buildCustomLabRosterFile();
    expect(file.teams).toHaveLength(30);
    expect(archetypeByTeam.size).toBe(30);
    for (const archetype of ['solo-carry', 'big-3', 'balanced'] as const) {
      expect([...archetypeByTeam.values()].filter((a) => a === archetype)).toHaveLength(10);
    }
    const byTeam = new Map<string, number>();
    for (const player of file.players) byTeam.set(player.teamId as string, (byTeam.get(player.teamId as string) ?? 0) + 1);
    for (const count of byTeam.values()) expect(count).toBe(12);
    const soloStars = file.players.filter((p) => 'displayName' in p && p.displayName.startsWith('Lab Solo Star'));
    expect(soloStars).toHaveLength(10);
    for (const star of soloStars) {
      if ('overall' in star) expect(star.overall).toBe(96);
    }
  });
});

describe('universe-stress wild catalog', () => {
  test('resolves all eight wild teams with starters at requested peaks where catalogued', () => {
    const data = createPackagedData();
    const { catalog, resolved } = buildWildLineupCatalog(data);
    expect(catalog.seasons).toHaveLength(1);
    expect(catalog.seasons[0]!.teams).toHaveLength(WILD_TEAMS.length);
    for (const team of catalog.seasons[0]!.teams) {
      // Five named starters plus league-average bench toward the 12-man minimum.
      expect(team.roster.length).toBeGreaterThanOrEqual(10);
      expect(team.roster.length).toBeLessThanOrEqual(12);
    }
    const alpha = resolved.get('alpha-dogs')!;
    const lebron = alpha.find((s) => s.name === 'LeBron James')!;
    expect(lebron.resolvedSeason).toBe('2017-18');
    expect(lebron.substituted).toBe(false);
    const beasts = resolved.get('paint-beasts')!;
    const wilt = beasts.find((s) => s.name === 'Wilt Chamberlain')!;
    expect(wilt.resolvedSeason).toBe('1961-62');
    // The two all-offense copies resolve the same players (cloned ids keep
    // them distinct Universe players on separate teams).
    const copyA = resolved.get('all-offense-a')!;
    const copyB = resolved.get('all-offense-b')!;
    expect(copyA.map((s) => s.name)).toEqual(copyB.map((s) => s.name));
  });
});

function statRow(overrides: Partial<UniversePlayerSeasonStats>): UniversePlayerSeasonStats {
  return {
    playerId: 'p-1',
    teamId: 'cavaliers',
    gamesPlayed: 0,
    starts: 0,
    seconds: 0,
    points: 0,
    rebounds: 0,
    offRebounds: 0,
    assists: 0,
    steals: 0,
    blocks: 0,
    turnovers: 0,
    fouls: 0,
    fgm: 0,
    fga: 0,
    tpm: 0,
    tpa: 0,
    ftm: 0,
    fta: 0,
    ...overrides,
  } as UniversePlayerSeasonStats;
}

function gameRow(homeTeamId: string, awayTeamId: string, homePoints: number, awayPoints: number, slot: number): UniverseGameSummary {
  return {
    gameId: `g-${String(slot)}`,
    phase: 'regular',
    slot,
    dayOffset: slot,
    homeTeamId,
    awayTeamId,
    homePoints,
    awayPoints,
    overtimePeriods: 0,
    largestDeficit: { home: 0, away: 0 },
  } as unknown as UniverseGameSummary;
}

describe('universe-stress regular-season summary', () => {
  test('derives standings, leaderboard, and zero accounting drift from a fabricated season', () => {
    // 82 fabricated games: Cavaliers win every one (110-100 at home, 95-90 away).
    const games: UniverseGameSummary[] = [];
    for (let slot = 1; slot <= 82; slot += 1) {
      games.push(slot % 2 === 1 ? gameRow('cavaliers', 'lakers', 110, 100, slot) : gameRow('lakers', 'cavaliers', 90, 95, slot));
    }
    const cavsPoints = 41 * 110 + 41 * 95;
    const lakersPoints = 41 * 100 + 41 * 90;
    const starPoints = 36 * 82;
    const stats = [
      statRow({
        playerId: 'p-star' as UniversePlayerSeasonStats['playerId'],
        teamId: 'cavaliers' as UniversePlayerSeasonStats['teamId'],
        gamesPlayed: 82,
        starts: 82,
        seconds: 82 * 36 * 60,
        points: starPoints,
        rebounds: 820,
        assists: 656,
        fgm: 28 * 41,
        fga: 50 * 41,
        tpm: 8 * 41,
        tpa: 20 * 41,
        ftm: 8 * 41,
        fta: 10 * 41,
        turnovers: 6 * 41,
      }),
      statRow({
        playerId: 'p-side' as UniversePlayerSeasonStats['playerId'],
        teamId: 'cavaliers' as UniversePlayerSeasonStats['teamId'],
        gamesPlayed: 82,
        seconds: 82 * 30 * 60,
        points: cavsPoints - starPoints,
        rebounds: 656,
        assists: 328,
        fgm: 54 * 41,
        fga: 100 * 41,
        tpm: 10 * 41,
        tpa: 30 * 41,
        ftm: 15 * 41,
        fta: 20 * 41,
      }),
      statRow({
        playerId: 'p-opp' as UniversePlayerSeasonStats['playerId'],
        teamId: 'lakers' as UniversePlayerSeasonStats['teamId'],
        gamesPlayed: 82,
        seconds: 82 * 34 * 60,
        points: lakersPoints,
        rebounds: 1640,
        assists: 820,
        fgm: 70 * 41,
        fga: 140 * 41,
        tpm: 20 * 41,
        tpa: 50 * 41,
        ftm: 30 * 41,
        fta: 40 * 41,
      }),
    ];
    const summary = summarizeRegularSeason({
      games,
      playerStats: stats,
      players: [
        { playerId: 'p-star', displayName: 'Solo Star', teamId: 'cavaliers', overall: 96 },
        { playerId: 'p-side', displayName: 'Sidekick', teamId: 'cavaliers', overall: 80 },
        { playerId: 'p-opp', displayName: 'Opponent', teamId: 'lakers', overall: 85 },
      ],
      teams: [
        { teamId: 'cavaliers', displayName: 'Cavaliers' },
        { teamId: 'lakers', displayName: 'Lakers' },
      ],
    });
    expect(summary.games).toBe(82);
    expect(summary.standings[0]!.teamId).toBe('cavaliers');
    expect(summary.standings[0]).toMatchObject({ wins: 82, losses: 0 });
    expect(summary.accountingDriftPoints).toBe(0);
    expect(summary.topScorers[0]!.displayName).toBe('Opponent');
    expect(summary.topScorers[0]!.pointsPerGame).toBe(95);

    const grades = gradeCustomLab(summary, new Map([['cavaliers', 'solo-carry']]));
    const solo = grades.find((g) => g.archetype === 'solo-carry')!;
    // Two-game sample inflates per-game rates; the grade band check itself is
    // what this assertion exercises.
    expect(solo.teamCount).toBe(1);
    expect(solo.notes[0]).toContain('/1');
    const big3 = grades.find((g) => g.archetype === 'big-3')!;
    expect(big3.teamCount).toBe(0);
    expect(big3.winsRange).toEqual([0, 0]);
  });
});
