import { describe, expect, test } from 'bun:test';
import type {
  UniverseGameResult,
  UniverseLeaguePlayerStats,
  UniverseLeagueStandingRow,
  UniversePlayoffSeries,
  UniverseRegularGamePlan,
} from '@hoop-rush/data-contracts';
import {
  buildLeaders,
  clampProgress,
  conferenceLeaders,
  findNextGame,
  formatCategoryValue,
  formatCompactDate,
  formatCompactDateTime,
  formatGamesBehind,
  formatPercent,
  formatPhaseLabel,
  formatPlayoffFinish,
  formatRecord,
  formatSigned,
  formatWinPct,
  gamesBehind,
  groupBracketByRound,
  groupScheduleByRound,
  ordinal,
  overtimeLabel,
  perGameValue,
  playoffRoundLabel,
  revealedResultForGame,
  scheduleWindow,
  sortPlayerStats,
  teamAccentColor,
  teamHue,
} from '../../format.ts';

function standing(over: Record<string, unknown> = {}): UniverseLeagueStandingRow {
  return {
    teamId: 'celtics',
    displayName: 'Boston Celtics',
    abbreviation: 'BOS',
    conference: 'east',
    isUserTeam: false,
    seed: 1,
    gamesPlayed: 10,
    wins: 8,
    losses: 2,
    winPct: 0.8,
    conferenceWins: 5,
    conferenceLosses: 1,
    pointsFor: 1100,
    pointsAgainst: 1000,
    pointDifferential: 100,
    qualified: true,
    ...over,
  } as UniverseLeagueStandingRow;
}

function player(over: Record<string, unknown> = {}): UniverseLeaguePlayerStats {
  return {
    participantId: 'up-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    sourcePlayerId: 'p1',
    playerVersionId: 'pv1',
    franchiseId: 'celtics',
    eraId: 'e1',
    seasonKey: '2025-26',
    displayName: 'Player One',
    teamId: 'celtics',
    teamDisplayName: 'Boston Celtics',
    gamesPlayed: 10,
    minutes: 320,
    points: 270,
    fieldGoals: { made: 100, attempted: 200 },
    threes: { made: 30, attempted: 80 },
    freeThrows: { made: 40, attempted: 50 },
    rebounds: { total: 80, offensive: 20, defensive: 60 },
    assists: 55,
    steals: 11,
    blocks: 9,
    turnovers: 20,
    fouls: 18,
    ...over,
  } as UniverseLeaguePlayerStats;
}

function game(over: Record<string, unknown> = {}): UniverseRegularGamePlan {
  return {
    phase: 'regular',
    gameId: 'ug-1-celtics-lakers',
    round: 1,
    slot: 1,
    homeTeamId: 'celtics',
    awayTeamId: 'lakers',
    dayOffset: 0,
    isUserGame: true,
    seed: 's1',
    ...over,
  } as UniverseRegularGamePlan;
}

describe('ordinal / seed labels', () => {
  test('regular and irregular ordinals', () => {
    expect([1, 2, 3, 4, 8, 11, 12, 13, 21, 22, 23, 30].map(ordinal)).toEqual([
      '1st',
      '2nd',
      '3rd',
      '4th',
      '8th',
      '11th',
      '12th',
      '13th',
      '21st',
      '22nd',
      '23rd',
      '30th',
    ]);
  });
});

describe('record, percent, signed, GB formatting', () => {
  test('win pct uses three decimals and guards empty schedules', () => {
    expect(formatWinPct(0.65, 82)).toBe('0.650');
    expect(formatWinPct(1, 82)).toBe('1.000');
    expect(formatWinPct(0, 82)).toBe('0.000');
    expect(formatWinPct(0.5, 0)).toBe('—');
    expect(formatWinPct(Number.NaN, 82)).toBe('—');
  });

  test('percent handles fractions and percents', () => {
    expect(formatPercent(0.452)).toBe('45.2%');
    expect(formatPercent(45.2)).toBe('45.2%');
    expect(formatPercent(0, 0)).toBe('0%');
  });

  test('record and signed differential', () => {
    expect(formatRecord(50, 32)).toBe('50-32');
    expect(formatSigned(12)).toBe('+12');
    expect(formatSigned(-3)).toBe('-3');
    expect(formatSigned(0)).toBe('0');
  });

  test('games behind math', () => {
    const leader = standing({ wins: 8, losses: 2 });
    expect(formatGamesBehind(gamesBehind(standing({ wins: 7, losses: 3 }), leader))).toBe('1');
    expect(formatGamesBehind(gamesBehind(standing({ wins: 6, losses: 3 }), leader))).toBe('1.5');
    expect(formatGamesBehind(gamesBehind(leader, leader))).toBe('—');
    const leaders = conferenceLeaders([standing({ seed: 3, teamId: 'knicks' }), leader]);
    expect(leaders.get('east')?.wins).toBe(8);
  });
});

describe('per-game formatting', () => {
  test('rounds to one decimal and guards zero games', () => {
    expect(perGameValue(270, 10)).toBe(27);
    expect(perGameValue(271, 10)).toBe(27.1);
    expect(formatCategoryValue(player({ points: 271 }), 'points', 'perGame')).toBe('27.1');
    expect(formatCategoryValue(player({ points: 271 }), 'points', 'totals')).toBe('271');
    expect(formatCategoryValue(player({ gamesPlayed: 0 }), 'points', 'perGame')).toBe('—');
  });
});

describe('phase / finish / round labels', () => {
  test('known labels and title-case fallback', () => {
    expect(formatPhaseLabel('regular-season')).toBe('Regular season');
    expect(formatPhaseLabel('draft')).toBe('Draft');
    expect(formatPhaseLabel('trade-deadline')).toBe('Trade Deadline');
    expect(formatPlayoffFinish('champion')).toBe('Champion');
    expect(formatPlayoffFinish('in-progress')).toBe('Season in progress');
    expect(formatPlayoffFinish('missed')).toBe('Missed playoffs');
    expect(formatPlayoffFinish('first-round')).toBe('First round');
    expect(formatPlayoffFinish('semifinals')).toBe('Semifinals');
    expect(formatPlayoffFinish('finals')).toBe('Finals');
    expect(formatPlayoffFinish('conference-finals')).toBe('Conference finals');
    expect(playoffRoundLabel(1)).toBe('First round');
    expect(playoffRoundLabel(4)).toBe('Finals');
    expect(playoffRoundLabel(9)).toBe('Round 9');
  });
});

describe('compact dates (UTC, locale-neutral)', () => {
  test('ISO stamps render month/day/year', () => {
    expect(formatCompactDate('2026-01-05T23:30:00.000Z')).toBe('Jan 5, 2026');
    expect(formatCompactDateTime('2026-01-05T14:05:00.000Z')).toBe('Jan 5, 2026, 14:05');
    expect(formatCompactDate('not-a-date')).toBe('—');
    expect(formatCompactDate(null)).toBe('—');
  });
});

describe('player sorting and leaders', () => {
  const a = player({ displayName: 'Alpha', participantId: 'up-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', points: 300, assists: 10 });
  const b = player({ displayName: 'Beta', participantId: 'up-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', points: 200, assists: 90 });
  const c = player({
    displayName: 'Gamma',
    participantId: 'up-cccccccccccccccccccccccccccccccc',
    points: 200,
    assists: 90,
    teamId: 'lakers',
  });

  test('per-game point sort with deterministic ties', () => {
    const sorted = sortPlayerStats([b, a, c], { category: 'points', mode: 'perGame' });
    expect(sorted.map((row) => row.displayName)).toEqual(['Alpha', 'Beta', 'Gamma']);
  });

  test('category sort differs from points sort', () => {
    const sorted = sortPlayerStats([a, b], { category: 'assists', mode: 'totals' });
    expect(sorted[0]?.displayName).toBe('Beta');
  });

  test('search and team filters', () => {
    expect(sortPlayerStats([a, b], { query: 'alp' }).map((row) => row.displayName)).toEqual(['Alpha']);
    expect(sortPlayerStats([a, c], { teamId: 'lakers' }).map((row) => row.displayName)).toEqual(['Gamma']);
    expect(sortPlayerStats([a, b], { query: 'celtics' })).toHaveLength(2);
  });

  test('buildLeaders ranks and formats values', () => {
    const leaders = buildLeaders([b, a], 'points', 'totals', 1);
    expect(leaders).toEqual([expect.objectContaining({ rank: 1, displayName: 'Alpha', total: 300, value: 300 })]);
    expect(buildLeaders([a, b], 'points', 'perGame')[0]?.value).toBe(30);
  });
});

describe('schedule reveal rules', () => {
  const result = { gameId: 'ug-2-celtics-lakers' } as UniverseGameResult;
  const g1 = game({ round: 1, slot: 1, gameId: 'ug-1-celtics-lakers' });
  const g2 = game({ round: 2, slot: 2, gameId: 'ug-2-celtics-lakers' });

  test('future rounds never reveal their score, even when present in the map', () => {
    const results = new Map([[result.gameId, result]]);
    expect(revealedResultForGame(g2, results, 1)).toBeUndefined();
    expect(revealedResultForGame(g2, results, 2)).toBe(result);
  });

  test('array results normalize, missing results stay hidden', () => {
    expect(revealedResultForGame(g1, [result], 5)).toBeUndefined();
    expect(revealedResultForGame(g2, [result], 2)).toBe(result);
  });

  test('grouping, next game, and window slicing', () => {
    const g3 = game({ round: 3, slot: 3, gameId: 'ug-3-lakers-celtics', homeTeamId: 'lakers', awayTeamId: 'celtics', isUserGame: false });
    const grouped = groupScheduleByRound([g3, g2, g1]);
    expect(grouped.map((entry) => entry.round)).toEqual([1, 2, 3]);
    expect(findNextGame([g1, g2, g3], 1)?.gameId).toBe(g2.gameId);
    expect(findNextGame([g1, g2, g3], 1, 'celtics')?.gameId).toBe(g2.gameId);
    expect(scheduleWindow([g1, g2, g3], 2, 1).map((entry) => entry.round)).toEqual([2]);
  });
});

describe('bracket grouping', () => {
  test('groups rounds 1-4 sorted by series slot', () => {
    const series = [
      { seriesId: 's2', round: 1, seriesSlot: 2, games: [] },
      { seriesId: 's1', round: 1, seriesSlot: 0, games: [] },
      { seriesId: 'f', round: 4, seriesSlot: 0, games: [] },
    ] as unknown as UniversePlayoffSeries[];
    const grouped = groupBracketByRound(series);
    expect(grouped.map((entry) => entry.round)).toEqual([1, 2, 3, 4]);
    expect(grouped[0]?.series.map((entry) => entry.seriesId)).toEqual(['s1', 's2']);
    expect(grouped[2]?.series).toEqual([]);
  });
});

describe('misc helpers', () => {
  test('team hue is deterministic and in range', () => {
    expect(teamHue('celtics')).toBe(teamHue('celtics'));
    expect(teamHue('celtics')).toBeGreaterThanOrEqual(0);
    expect(teamHue('celtics')).toBeLessThan(360);
    expect(teamAccentColor('celtics')).toMatch(/^hsl\(\d+ 65% 55%\)$/);
  });

  test('progress clamps fractions and percents', () => {
    expect(clampProgress(0.5)).toBe(0.5);
    expect(clampProgress(50)).toBe(0.5);
    expect(clampProgress(2)).toBe(0.02);
    expect(clampProgress(-1)).toBe(0);
    expect(clampProgress(1.5)).toBe(0.015);
  });

  test('overtime label', () => {
    expect(overtimeLabel(0)).toBe('');
    expect(overtimeLabel(1)).toBe('OT');
    expect(overtimeLabel(3)).toBe('3OT');
  });
});
