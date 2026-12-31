import { describe, expect, test } from 'bun:test';
import type { HotSeatGameSummary, HotSeatState } from '@hoop-rush/data-contracts';
import { hotSeatScheduleForState } from '@hoop-rush/engine';
import { buildHotSeatCalendar } from './universe-calendar.ts';

const RUN_SEED = '0123456789abcdef0123456789abcdef';

const TEAMS = [
  { teamId: 'spurs', displayName: 'San Antonio Spurs', abbreviation: 'SAS', conference: 'west' },
  { teamId: 'lakers', displayName: 'Los Angeles Lakers', abbreviation: 'LAL', conference: 'west' },
  {
    teamId: 'thunder',
    displayName: 'Oklahoma City Thunder',
    abbreviation: 'OKC',
    conference: 'west',
  },
  { teamId: 'celtics', displayName: 'Boston Celtics', abbreviation: 'BOS', conference: 'east' },
  { teamId: 'knicks', displayName: 'New York Knicks', abbreviation: 'NYK', conference: 'east' },
  { teamId: 'heat', displayName: 'Miami Heat', abbreviation: 'MIA', conference: 'east' },
] as const;

function seasonKeyFor(year: number): string {
  return `${String(year)}-${String((year + 1) % 100).padStart(2, '0')}`;
}

function makeState(
  overrides: {
    readonly seasonYear?: number;
    readonly games?: readonly HotSeatGameSummary[];
    readonly completedRegularSlots?: number;
  } = {},
): HotSeatState {
  const seasonYear = overrides.seasonYear ?? 2024;
  return {
    runSeed: RUN_SEED,
    seasonYear,
    seasonKey: seasonKeyFor(seasonYear),
    userTeamId: 'spurs',
    teams: TEAMS,
    season: {
      completedRegularSlots: overrides.completedRegularSlots ?? overrides.games?.length ?? 0,
      games: overrides.games ?? [],
    },
  } as unknown as HotSeatState;
}

function userFixtures(state: HotSeatState) {
  return hotSeatScheduleForState(state)
    .filter((game) => game.homeTeamId === state.userTeamId || game.awayTeamId === state.userTeamId)
    .sort((a, b) => a.slot - b.slot);
}

function summaryFor(
  fixture: ReturnType<typeof userFixtures>[number],
  userPoints: number,
  opponentPoints: number,
  overrides: Partial<HotSeatGameSummary> = {},
): HotSeatGameSummary {
  const userHome = fixture.homeTeamId === 'spurs';
  return {
    gameId: fixture.gameId,
    phase: 'regular',
    slot: fixture.slot,
    round: null,
    seriesId: null,
    gameOrdinal: null,
    dayOffset: fixture.dayOffset,
    homeTeamId: fixture.homeTeamId as HotSeatGameSummary['homeTeamId'],
    awayTeamId: fixture.awayTeamId as HotSeatGameSummary['awayTeamId'],
    homePoints: userHome ? userPoints : opponentPoints,
    awayPoints: userHome ? opponentPoints : userPoints,
    overtimePeriods: 0,
    ...overrides,
  };
}

function teamById(state: HotSeatState, teamId: string) {
  return state.teams.find((team) => team.teamId === teamId);
}

describe('buildHotSeatCalendar', () => {
  test('maps the seeded slot-1 fixture to its actual completed summary (W, OT, user-first score)', () => {
    const fresh = makeState();
    const fixture = userFixtures(fresh)[0];
    if (fixture === undefined) throw new Error('missing seeded fixture');

    const played = summaryFor(fixture, 112, 108, { overtimePeriods: 1 });
    const state = makeState({ games: [played], completedRegularSlots: 1 });
    const model = buildHotSeatCalendar(state);

    expect(model.games).toHaveLength(82);
    expect(model.games.map((game) => game.slot)).toEqual(
      Array.from({ length: 82 }, (_, index) => index + 1),
    );

    const first = model.games[0];
    expect(first?.key).toBe(fixture.gameId);
    expect(first?.slot).toBe(fixture.slot);
    expect(first?.slotLabel).toBe('G1');
    expect(first?.isHome).toBe(fixture.homeTeamId === 'spurs');
    expect(first?.opponentTeamId).toBe(
      fixture.homeTeamId === 'spurs' ? fixture.awayTeamId : fixture.homeTeamId,
    );
    expect(first?.opponentDisplayName).toBe(
      teamById(state, first?.opponentTeamId ?? '')?.displayName,
    );
    expect(first?.opponentTeam?.abbreviation).toBe(
      teamById(state, first?.opponentTeamId ?? '')?.abbreviation,
    );
    expect(first?.seasonKey).toBe('2024-25');
    expect(first?.playedGame).toEqual(played);
    expect(first?.result).toBe('win');
    expect(first?.scoreLabel).toBe('112–108 OT');
    expect(first?.overtimePeriods).toBe(1);
    expect(first?.isNext).toBe(false);
    expect(first?.isNextGame).toBe(false);
    expect(first?.tooltip).toContain('W 112–108');
    expect(first?.tooltip).toContain('OT');
    expect(first?.detailLabel).toMatch(/^[A-Z]{3} 0–1$/);

    expect(model.nextGame?.slot).toBe(2);
    expect(model.nextGame?.isNextGame).toBe(true);
    expect(model.nextGame?.playedGame).toBeNull();
    expect(model.nextGame?.tooltip).toContain('Next game');
    expect(model.latestGame?.slot).toBe(1);
    expect(model.latestGame?.key).toBe(fixture.gameId);
  });

  test('anchors dates on Oct 24 of the season year and rolls across month/year boundaries', () => {
    const model = buildHotSeatCalendar(makeState({ seasonYear: 2024 }));

    // Slot 1: Oct 24 + 3 days. Slot 11: +31 days. Slot 82: +246 days.
    expect(model.games[0]).toMatchObject({
      slot: 1,
      day: 27,
      dateLabel: 'Oct 27',
      monthKey: '2024-10',
    });
    expect(model.games[10]).toMatchObject({
      slot: 11,
      day: 24,
      dateLabel: 'Nov 24',
      monthKey: '2024-11',
    });
    expect(model.games[81]).toMatchObject({
      slot: 82,
      day: 27,
      dateLabel: 'Jun 27',
      monthKey: '2025-06',
    });
    expect(model.months[0]).toMatchObject({ key: '2024-10', label: 'October 2024' });
    expect(model.months.map((month) => month.key)).toContain('2025-01');
    expect(model.months.at(-1)).toMatchObject({ key: '2025-06', label: 'June 2025' });
    expect(model.nextGame?.slot).toBe(1);
    expect(model.latestGame).toBeNull();
  });

  test('ignores other teams\u2019 summaries for the user score but counts them in the opponent record', () => {
    const fresh = makeState();
    const schedule = hotSeatScheduleForState(fresh);
    const fixture = userFixtures(fresh)[0];
    if (fixture === undefined) throw new Error('missing seeded fixture');
    const otherFixture = schedule.find(
      (game) =>
        game.homeTeamId !== 'spurs' &&
        game.awayTeamId !== 'spurs' &&
        game.homeTeamId !== fixture.homeTeamId &&
        game.awayTeamId !== fixture.awayTeamId,
    );
    if (otherFixture === undefined) throw new Error('missing non-user fixture');
    const opponentId = fixture.homeTeamId === 'spurs' ? fixture.awayTeamId : fixture.homeTeamId;
    const opponent = teamById(fresh, opponentId);

    const loss = summaryFor(fixture, 90, 120, { gameId: 'legacy-summary-id' });
    const otherGame: HotSeatGameSummary = {
      gameId: otherFixture.gameId,
      phase: 'regular',
      slot: otherFixture.slot,
      round: null,
      seriesId: null,
      gameOrdinal: null,
      dayOffset: otherFixture.dayOffset,
      homeTeamId: otherFixture.homeTeamId as HotSeatGameSummary['homeTeamId'],
      awayTeamId: otherFixture.awayTeamId as HotSeatGameSummary['awayTeamId'],
      homePoints: 100,
      awayPoints: 99,
      overtimePeriods: 0,
    };
    const state = makeState({ games: [loss, otherGame], completedRegularSlots: 1 });
    const model = buildHotSeatCalendar(state);

    expect(model.games[0]?.result).toBe('loss');
    expect(model.games[0]?.scoreLabel).toBe('90–120');
    expect(model.games[0]?.playedGame?.gameId).toBe('legacy-summary-id');
    expect(model.games[0]?.detailLabel).toBe(`${opponent?.abbreviation ?? ''} 1–0`);
    expect(model.games[0]?.tooltip).toContain('L 90–120');
    expect(model.games[1]?.playedGame).toBeNull();
  });

  test('completes all 82 slots with no next game, then rolls into the next season year', () => {
    const fresh = makeState({ seasonYear: 2024 });
    const fixtures = userFixtures(fresh);
    const summaries = fixtures.map((fixture, index) =>
      summaryFor(fixture, index % 2 === 0 ? 110 : 95, 100),
    );
    const completed = buildHotSeatCalendar(
      makeState({ seasonYear: 2024, games: summaries, completedRegularSlots: 82 }),
    );
    expect(completed.games.every((game) => game.playedGame !== null)).toBe(true);
    expect(completed.nextGame).toBeNull();
    expect(completed.latestGame?.slot).toBe(82);
    expect(completed.latestGame?.result).toBe('loss');
    expect(completed.months[0]?.meta).toMatch(/–/);

    const nextSeason = buildHotSeatCalendar(makeState({ seasonYear: 2025 }));
    expect(nextSeason.games[0]).toMatchObject({
      slot: 1,
      dateLabel: 'Oct 27',
      monthKey: '2025-10',
      seasonKey: '2025-26',
    });
    expect(nextSeason.nextGame?.slot).toBe(1);
    expect(nextSeason.latestGame).toBeNull();
    expect(nextSeason.months[0]?.label).toBe('October 2025');
  });

  test('is deterministic across calls and does not mutate state', () => {
    const state = makeState();
    const before = JSON.stringify({
      games: state.season.games,
      completed: state.season.completedRegularSlots,
    });
    const first = buildHotSeatCalendar(state);
    const second = buildHotSeatCalendar(state);
    expect(second).toEqual(first);
    expect(second.games).not.toBe(first.games);
    expect(
      JSON.stringify({ games: state.season.games, completed: state.season.completedRegularSlots }),
    ).toBe(before);
  });
});
