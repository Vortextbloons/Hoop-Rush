import { describe, expect, test } from 'bun:test';
import type {
  HotSeatGameSummary,
  HotSeatStandingRowView,
  HotSeatState,
} from '@hoop-rush/data-contracts';
import { hotSeatScheduleForState } from '@hoop-rush/engine';
import {
  buildHotSeatGameDayModel,
  hotSeatStandoutOf,
  hotSeatTeamOf,
} from './universe-game-day-model.ts';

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

function makeState(
  overrides: {
    readonly seasonYear?: number;
    readonly games?: readonly HotSeatGameSummary[];
    readonly completedRegularSlots?: number;
    readonly tradeDeadlineSlot?: number;
  } = {},
): HotSeatState {
  const seasonYear = overrides.seasonYear ?? 2024;
  return {
    runSeed: RUN_SEED,
    seasonYear,
    seasonKey: `${String(seasonYear)}-${String((seasonYear + 1) % 100).padStart(2, '0')}`,
    phase: 'regular-season',
    userTeamId: 'spurs',
    teams: TEAMS,
    header: { tradeDeadlineSlot: overrides.tradeDeadlineSlot ?? 52 },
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
  } as unknown as HotSeatGameSummary;
}

function modelFor(
  state: HotSeatState,
  overrides: {
    readonly standings?: { east: HotSeatStandingRowView[]; west: HotSeatStandingRowView[] } | null;
    readonly busy?: boolean;
    readonly selectedEntryKey?: string | null;
    readonly inspectorDismissed?: boolean;
  } = {},
) {
  return buildHotSeatGameDayModel({
    run: state,
    standings: overrides.standings ?? null,
    busy: overrides.busy ?? false,
    selectedEntryKey: overrides.selectedEntryKey ?? null,
    inspectorDismissed: overrides.inspectorDismissed ?? false,
  });
}

describe('buildHotSeatGameDayModel', () => {
  test('defaults selection to the next game before the season starts', () => {
    const state = makeState();
    const model = modelFor(state);

    expect(model.userTeam.teamId).toBe(state.userTeamId);
    expect(model.record).toEqual({ wins: 0, losses: 0 });
    expect(model.calendar.games).toHaveLength(82);
    expect(model.selectedEntry).toEqual(model.calendar.nextGame);
    expect(model.selectedSummary).toBeNull();
    expect(model.latestRegularMeta).toBeNull();
    expect(model.simLatest).toBeNull();
    expect(model.teamRecords.get('spurs')).toEqual({ wins: 0, losses: 0 });
    expect(model.calendarGames[0]?.selected).toBe(true);
    expect(model.calendarGames.some((entry) => entry.inPreview)).toBe(false);
  });

  test('derives records, latest result, and selected game from played summaries', () => {
    const fixture = userFixtures(makeState())[0];
    if (fixture === undefined) throw new Error('missing seeded fixture');
    const played = summaryFor(fixture, 112, 108, {
      overtimePeriods: 1,
      boxScore: [
        {
          gameId: fixture.gameId,
          teamId: 'spurs',
          playerId: 'p1',
          displayName: 'Spurs Star',
          points: 30,
          rebounds: 5,
          assists: 4,
          steals: 2,
          blocks: 1,
          turnovers: 1,
          seconds: 2400,
        } as unknown as NonNullable<HotSeatGameSummary['boxScore']>[number],
        {
          gameId: fixture.gameId,
          teamId: fixture.homeTeamId === 'spurs' ? fixture.awayTeamId : fixture.homeTeamId,
          playerId: 'p2',
          displayName: 'Opponent Star',
          points: 25,
          rebounds: 8,
          assists: 6,
          steals: 1,
          blocks: 0,
          turnovers: 2,
          seconds: 2300,
        } as unknown as NonNullable<HotSeatGameSummary['boxScore']>[number],
      ],
    });
    const state = makeState({ games: [played], completedRegularSlots: 1 });
    const model = modelFor(state, { selectedEntryKey: fixture.gameId });

    expect(model.teamRecords.get('spurs')).toEqual({ wins: 1, losses: 0 });
    expect(model.userRegularGames).toHaveLength(1);
    expect(model.regularSummaryByGameId.get(played.gameId)).toEqual(played);
    expect(model.latestRegular?.gameId).toBe(played.gameId);
    expect(model.latestRegularSummary?.gameId).toBe(played.gameId);
    expect(model.latestRegularMeta?.won).toBe(true);
    expect(model.latestRegularMeta?.ot).toBe('OT');
    expect(model.latestRegularMeta?.scoreLabel).toBe('112–108');
    expect(String(model.latestRegularMeta?.opponent.teamId)).toBe(
      fixture.homeTeamId === 'spurs' ? String(fixture.awayTeamId) : String(fixture.homeTeamId),
    );
    expect(model.simLatest).toEqual({
      won: true,
      label: model.latestRegularMeta?.opponent.abbreviation ?? '',
      scoreLabel: '112–108 OT',
    });

    expect(model.selectedEntry?.key).toBe(fixture.gameId);
    expect(model.selectedSummary?.gameId).toBe(played.gameId);
    expect(model.selectedUserResult?.won).toBe(true);
    expect(model.selectedUserResult?.userPts).toBe(112);
    expect(model.selectedUserResult?.oppPts).toBe(108);
    expect(model.selectedUserResult?.ot).toBe('OT');
    expect(model.selectedUserResult?.userStandout?.displayName).toBe('Spurs Star');
    expect(model.selectedUserResult?.oppStandout?.displayName).toBe('Opponent Star');
  });

  test('respects inspector dismissal and busy preview suppression', () => {
    const state = makeState();
    const calendar = modelFor(state).calendar;
    const future = calendar.games.find((entry) => entry.slot === 55);
    if (future === undefined) throw new Error('missing future game');

    const dismissed = modelFor(state, {
      selectedEntryKey: future.key,
      inspectorDismissed: true,
    });
    expect(dismissed.selectedKey).toBeNull();
    expect(dismissed.selectedEntry).toBeNull();
    expect(dismissed.selectedSummary).toBeNull();
    expect(dismissed.calendarGames.every((entry) => !entry.selected)).toBe(true);

    const preview = modelFor(state, { selectedEntryKey: future.key });
    expect(preview.previewTargetSlot).toBe(51);
    expect(preview.selectedCrossesDeadline).toBe(true);
    expect(preview.calendarGames.find((entry) => entry.slot === 2)?.inPreview).toBe(true);
    expect(preview.calendarGames.find((entry) => entry.slot === 55)?.inPreview).toBe(false);

    const busy = modelFor(state, { selectedEntryKey: future.key, busy: true });
    expect(busy.previewTargetSlot).toBeNull();
    expect(busy.calendarGames.some((entry) => entry.inPreview)).toBe(false);
  });

  test('uses standings seeds and trade-deadline eyebrow/title copy', () => {
    const state = makeState();
    const base = modelFor(state);
    const nextAway = base.nextAwayTeam;
    const nextHome = base.nextHomeTeam;
    if (nextAway === null || nextHome === null) throw new Error('missing next matchup');
    const rows = (teamId: string, seed: number) =>
      ({ teamId, seed, wins: 0, losses: 0 }) as unknown as HotSeatStandingRowView;
    const standings = {
      west: [rows(nextAway.teamId, 3)],
      east: [rows(nextHome.teamId, 1)],
    };
    const seeded = modelFor(state, { standings });
    expect(seeded.simTitle).toBe(
      `#3 ${nextAway.abbreviation} 0–0 @ #1 ${nextHome.abbreviation} 0–0`,
    );

    const deadlineState = makeState({ completedRegularSlots: 51 });
    const deadline = modelFor(deadlineState);
    expect(deadline.pacing.atLastChance).toBe(true);
    expect(deadline.simEyebrow).toBe('Trade deadline · G51/82');
    expect(deadline.selectedUserResult).toBeNull();
  });
});

describe('game day helpers', () => {
  test('team fallback preserves abbreviation and identity fallback', () => {
    const fallback = hotSeatTeamOf(new Map(), 'unknown');
    expect({
      ...fallback,
      teamId: String(fallback.teamId),
    }).toEqual({
      teamId: 'unknown',
      displayName: 'unknown',
      abbreviation: 'UNK',
      conference: 'west',
      gmPersonality: 'balanced',
    });
  });

  test('standout prefers team pool and breaks ties by points then seconds', () => {
    const lines = [
      {
        teamId: 'spurs',
        displayName: 'A',
        points: 10,
        rebounds: 0,
        assists: 0,
        steals: 0,
        blocks: 0,
        turnovers: 0,
        seconds: 2000,
      },
      {
        teamId: 'spurs',
        displayName: 'B',
        points: 10,
        rebounds: 0,
        assists: 0,
        steals: 0,
        blocks: 0,
        turnovers: 0,
        seconds: 2400,
      },
      {
        teamId: 'lakers',
        displayName: 'C',
        points: 50,
        rebounds: 10,
        assists: 10,
        steals: 2,
        blocks: 2,
        turnovers: 0,
        seconds: 2500,
      },
    ] as unknown as NonNullable<HotSeatGameSummary['boxScore']>;
    const game = { boxScore: lines } as unknown as HotSeatGameSummary;
    expect(hotSeatStandoutOf(game, 'spurs')?.displayName).toBe('B');
    expect(hotSeatStandoutOf(game, 'heat')?.displayName).toBe('C');
  });
});
