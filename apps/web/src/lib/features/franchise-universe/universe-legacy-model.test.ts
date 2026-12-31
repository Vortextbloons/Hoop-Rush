import { describe, expect, test } from 'bun:test';
import type { HotSeatState } from '@hoop-rush/data-contracts';
import {
  allTimeNoteOf,
  allTimeRecordOf,
  archiveResultOf,
  bestReviewOf,
  bestSeasonOf,
  draftPicksOf,
  finalsSeasonsOf,
  recordPctText,
  seasonRowOf,
  seasonRowsOf,
  stretchBadgesOf,
  titleSeasonsOf,
  userAwardWinnersOf,
  winPctText,
  worstSeasonOf,
} from './universe-legacy-model.ts';

describe('hot seat legacy model', () => {
  test('formats win percentages and archive results', () => {
    expect(winPctText(null)).toBe('—');
    expect(winPctText(0.625)).toBe('.625');
    expect(recordPctText(0, 0)).toBe('—');
    expect(recordPctText(3, 1)).toBe('.750');
    expect(archiveResultOf({ userPlayoffFinish: 'finals' } as never, true)).toBe('champion');
    expect(archiveResultOf({ userPlayoffFinish: 'finals' } as never, false)).toBe('finals');
    expect(archiveResultOf({ userPlayoffFinish: 'missed' } as never, false)).toBe('missed');
    expect(archiveResultOf({ userPlayoffFinish: 'first-round' } as never, false)).toBe('playoffs');
  });

  test('builds season rows and picks best/worst with tiebreak ordering', () => {
    expect(seasonRowOf('2025', 0, 0, true)).toBeNull();
    expect(seasonRowOf('2025', 2, 2, true)).toEqual({
      seasonKey: '2025',
      wins: 2,
      losses: 2,
      pct: 0.5,
      isCurrent: true,
    });
    const run = {
      seasonKey: '2027',
      history: [
        { seasonKey: '2025', userRegularWins: 40, userRegularLosses: 42 },
        { seasonKey: '2026', userRegularWins: 50, userRegularLosses: 32 },
      ],
    } as unknown as Pick<HotSeatState, 'history' | 'seasonKey'>;
    const current = { wins: 60, losses: 22 };
    const rows = seasonRowsOf(run, current, false);
    expect(rows.map((row) => row.seasonKey)).toEqual(['2025', '2026', '2027']);
    expect(rows[2]?.isCurrent).toBe(true);
    expect(rows[2]?.pct).toBeCloseTo(60 / 82);
    expect(seasonRowsOf(run, current, true).map((row) => row.seasonKey)).toEqual(['2025', '2026']);
    expect(bestSeasonOf(rows)?.seasonKey).toBe('2027');
    expect(worstSeasonOf(rows)?.seasonKey).toBe('2025');
    expect(bestSeasonOf([])).toBeNull();
    expect(worstSeasonOf([])).toBeNull();
  });

  test('builds title and finals rows from archives plus live runs', () => {
    const run = {
      userTeamId: 'u',
      seasonKey: '2027',
      history: [
        {
          seasonKey: '2025',
          championTeamId: 'u',
          userPlayoffFinish: 'champion',
          userRegularWins: 50,
          userRegularLosses: 32,
        },
        {
          seasonKey: '2026',
          championTeamId: 'v',
          userPlayoffFinish: 'finals',
          userRegularWins: 48,
          userRegularLosses: 34,
        },
        {
          seasonKey: '2024',
          championTeamId: 'v',
          userPlayoffFinish: 'first-round',
          userRegularWins: 30,
          userRegularLosses: 52,
        },
      ],
    } as unknown as Pick<HotSeatState, 'history' | 'seasonKey' | 'userTeamId'>;
    const current = { wins: 60, losses: 22 };
    expect(titleSeasonsOf(run, current, false)).toEqual([
      { seasonKey: '2025', wins: 50, losses: 32, isCurrent: false },
    ]);
    expect(titleSeasonsOf(run, current, true)).toEqual([
      { seasonKey: '2025', wins: 50, losses: 32, isCurrent: false },
      { seasonKey: '2027', wins: 60, losses: 22, isCurrent: true },
    ]);
    expect(finalsSeasonsOf(run as never, false, false)).toEqual([
      { seasonKey: '2025', result: 'Champion', isCurrent: false },
      { seasonKey: '2026', result: 'Finals', isCurrent: false },
    ]);
    expect(finalsSeasonsOf(run as never, true, true)).toContainEqual({
      seasonKey: '2027',
      result: 'Champion',
      isCurrent: true,
    });
  });

  test('derives all-time record and note with evicted, archived, and current pieces', () => {
    expect(allTimeRecordOf({ totalWins: 0, totalLosses: 0 })).toEqual({
      wins: 0,
      losses: 0,
      pct: null,
    });
    expect(allTimeRecordOf({ totalWins: 3, totalLosses: 1 })).toEqual({
      wins: 3,
      losses: 1,
      pct: 0.75,
    });
    const run = { seasonKey: '2027', history: [{}, {}] } as never;
    const currentRecord = { wins: 10, losses: 5 };
    const record = allTimeRecordOf({ totalWins: 20, totalLosses: 10 });
    expect(
      allTimeNoteOf({
        run,
        careerMetrics: { seasonsAssessed: 0 },
        currentRecord,
        currentSeasonArchived: false,
        evictedSeasons: 0,
        allTimeRecord: record,
      }),
    ).toBe('.667 · Current season 2027');
    expect(
      allTimeNoteOf({
        run,
        careerMetrics: { seasonsAssessed: 3 },
        currentRecord,
        currentSeasonArchived: false,
        evictedSeasons: 1,
        allTimeRecord: record,
      }),
    ).toBe('.667 · 1 earlier season + 2 archived seasons + 2027 current');
    expect(
      allTimeNoteOf({
        run: { seasonKey: '2027', history: [] } as never,
        careerMetrics: { seasonsAssessed: 1 },
        currentRecord,
        currentSeasonArchived: true,
        evictedSeasons: 0,
        allTimeRecord: record,
      }),
    ).toBe('.667 · Current season 2027');
  });

  test('selects best review by score then grade rank', () => {
    expect(bestReviewOf([])).toBeNull();
    const reviews = [
      { grade: 'B', score: 80 },
      { grade: 'A-', score: 80 },
      { grade: 'A', score: 79 },
      { grade: 'F', score: 80 },
    ] as never;
    expect(bestReviewOf(reviews)?.grade).toBe('A-');
    expect(bestReviewOf(reviews)?.score).toBe(80);
  });

  test('filters and reverses draft picks, collects user awards, and flattens stretch badges', () => {
    const ledger = [
      { kind: 'trade', id: 1 },
      { kind: 'draft-pick', id: 2 },
      { kind: 'draft-pick', id: 3 },
    ] as never;
    expect(draftPicksOf(ledger).map((pick) => (pick as unknown as { id: number }).id)).toEqual([
      3, 2,
    ]);

    const history = [
      {
        seasonKey: '2026',
        awards: [
          { awardId: 'mvp', teamId: 'u', playerId: 'p1' },
          { awardId: 'dpoy', teamId: 'v', playerId: 'p2' },
          { awardId: 'roy', teamId: 'u', displayName: 'Rookie' },
        ],
      },
    ] as never;
    const awards = userAwardWinnersOf(history, 'u');
    expect(awards.map((row) => row.key)).toEqual(['2026:mvp:p1', '2026:roy:Rookie']);
    expect(awards[0]?.seasonKey).toBe('2026');

    const badge = { id: 'b', label: 'B', detail: 'D', earnedSeasonKey: '2026' } as never;
    expect(
      stretchBadgesOf({ header: { stretchBadges: [badge], stretchBadge: null } } as never),
    ).toEqual([badge]);
    expect(
      stretchBadgesOf({ header: { stretchBadges: [], stretchBadge: badge } } as never),
    ).toEqual([badge]);
    expect(stretchBadgesOf({ header: { stretchBadges: [], stretchBadge: null } } as never)).toEqual(
      [],
    );
  });
});
