import { expect, test } from 'bun:test';
import { render } from 'svelte/server';
import {
  hoopRushManifestSchema,
  playerIdSchema,
  type HoopLegacyUniverse,
} from '@hoop-rush/data-contracts';
import HoopLegacyPlayoffView from './HoopLegacyPlayoffView.svelte';
import HoopLegacySeasonSummary from './HoopLegacySeasonSummary.svelte';
import HoopLegacySeasonView from './HoopLegacySeasonView.svelte';
import {
  hoopLegacySeasonDestinationViewOf,
  type HoopLegacySeasonDestinationInput,
} from './hoop-legacy-career-destinations.js';
import type {
  HoopLegacyCareerSummaryView,
  HoopLegacyChoiceResultView,
  HoopLegacyPlayoffDestinationView,
  HoopLegacySeasonDestinationView,
  HoopLegacySeasonResultFacts,
  HoopLegacySeasonSummaryView,
  HoopLegacySeasonView as HoopLegacySeasonViewState,
  HoopLegacySplitStatsView,
  HoopLegacyTeamView,
} from './hoop-legacy-view.js';

const MANIFEST = hoopRushManifestSchema.parse(
  await Bun.file(new URL('../../../../static/data/manifest.json', import.meta.url)).json(),
);

const BOS: HoopLegacyTeamView = { id: 'bos', label: 'Boston Celtics', abbreviation: 'BOS' };
const DEN: HoopLegacyTeamView = { id: 'den', label: 'Denver Nuggets', abbreviation: 'DEN' };

const SPLIT_STATS: HoopLegacySplitStatsView = {
  gamesPlayed: '4',
  minutesPerGame: '31.2',
  pointsPerGame: '18.5',
  reboundsPerGame: '5.0',
  assistsPerGame: '6.3',
  stealsPerGame: '1.7',
  blocksPerGame: '0.6',
  fieldGoalPct: '48.1',
  threePointPct: '37.5',
  freeThrowPct: '81.0',
};

const SEASON_VIEW: HoopLegacySeasonDestinationView = {
  seasonLabel: '2025-26',
  calendar: [
    {
      id: 'fixture-1',
      label: 'Game 1',
      fixture: { id: 'fixture-1', label: 'Game 1 of 82', home: BOS, away: DEN },
      status: 'played',
      dayLabel: null,
    },
    {
      id: 'fixture-2',
      label: 'Game 2',
      fixture: { id: 'fixture-2', label: 'Game 2 of 82', home: DEN, away: BOS },
      status: 'played',
      dayLabel: null,
    },
    {
      id: 'fixture-3',
      label: 'Game 3',
      fixture: { id: 'fixture-3', label: 'Game 3 of 82', home: BOS, away: DEN },
      status: 'played',
      dayLabel: null,
    },
    {
      id: 'fixture-4',
      label: 'Game 4',
      fixture: { id: 'fixture-4', label: 'Game 4 of 82', home: DEN, away: BOS },
      status: 'upcoming',
      dayLabel: null,
    },
  ],
  calendarNote: 'Games 1–4 of 82',
  standings: { east: [], west: [], userTeamId: 'bos' },
  standingsNote: 'Live standings from committed regular-season games.',
  standingsLabel: 'Live',
  results: [
    {
      id: 'home-fixture-1',
      label: 'Last game',
      fixture: { id: 'fixture-1', label: 'Game 1 of 82', home: BOS, away: DEN },
      score: { home: 112, away: 104, overtimePeriods: 0 },
      finalLabel: 'Final',
      won: true,
      outcomeLabel: 'Boston Celtics win.',
      canOpenBox: true,
    },
    {
      id: 'fixture-2',
      label: 'Game 2',
      fixture: { id: 'fixture-2', label: 'Game 2 of 82', home: DEN, away: BOS },
      score: { home: 2, away: 0, overtimePeriods: 0 },
      finalLabel: 'Forfeit',
      won: false,
      outcomeLabel: 'Saved as a forfeit.',
      canOpenBox: false,
    },
  ],
  resultsNote: 'Scores come from the same committed boxes the career hub uses.',
  statLine: {
    gamesPlayed: '1',
    minutesPerGame: '24.0',
    pointsPerGame: '14.0',
    reboundsPerGame: '4.0',
    assistsPerGame: '5.0',
    stealsPerGame: '1.4',
    blocksPerGame: '0.6',
    playoffGamesPlayed: '4',
    playoffMinutesPerGame: '31.2',
    playoffPointsPerGame: '18.5',
    playoffReboundsPerGame: '5.0',
    playoffAssistsPerGame: '6.3',
    playoffStealsPerGame: '0.9',
    playoffBlocksPerGame: '0.3',
    hasPlayoffs: true,
  },
  box: {
    fixture: { id: 'fixture-1', label: 'Game 1 of 82', home: BOS, away: DEN },
    label: 'Game 1',
    finalLabel: 'Final',
    score: { home: 112, away: 104, overtimePeriods: 0 },
    homeTeam: BOS,
    awayTeam: DEN,
    homePlayers: [
      {
        playerId: 'p-bos-1',
        displayName: 'Ledger Scorer',
        starter: true,
        minutesLabel: '34.2',
        points: 28,
        rebounds: 6,
        assists: 7,
        steals: 1,
        blocks: 0,
        fieldGoalsLabel: '11/18',
        threesLabel: '3/6',
        freeThrowsLabel: '3/4',
        isControlled: false,
      },
      {
        playerId: 'p-bos-2',
        displayName: 'Malachi Rivers',
        starter: true,
        minutesLabel: '31.0',
        points: 14,
        rebounds: 4,
        assists: 5,
        steals: 1,
        blocks: 1,
        fieldGoalsLabel: '6/12',
        threesLabel: '1/3',
        freeThrowsLabel: '1/2',
        isControlled: true,
      },
    ],
    awayPlayers: [],
    note: 'Saved box · every line comes from the committed game.',
  },
  final: false,
  loading: false,
  error: null,
};

const BOX_PLAYERS = {
  'p-bos-1': {
    playerId: playerIdSchema.parse('p-bos-1'),
    displayName: 'Ledger Scorer',
    franchiseId: 'bos',
    playerExternalId: '2544',
  },
};

test('Season view renders real box heads, stat steals/blocks, and only live Box actions', () => {
  const body = render(HoopLegacySeasonView, {
    props: {
      view: SEASON_VIEW,
      manifest: MANIFEST,
      players: BOX_PLAYERS,
      onOpenBox: () => undefined,
      onCloseBox: () => undefined,
    },
  }).body;

  expect(body).toContain('260x190/2544.png');
  expect(body).toContain('>STL</th>');
  expect(body).toContain('>BLK</th>');
  expect(body).toContain('>1.4<');
  expect(body).toContain('>0.6<');
  expect(body).toContain('>0.9<');
  expect(body).toContain('>0.3<');
  expect(body).toContain('tabindex="-1"');

  // Only Game 1 has a box link: Game 2 is a forfeit and Game 3 is unloaded.
  expect(body.match(/Open the saved box for/g)?.length).toBe(1);
  expect(body).toContain('Open the saved box for Game 1');
  expect(body).not.toContain('Open the saved box for Game 2');
  expect(body).not.toContain('Open the saved box for Game 3');
});

test('Season view keeps initials when a face or career portrait is unavailable', () => {
  const body = render(HoopLegacySeasonView, {
    props: {
      view: SEASON_VIEW,
      manifest: null,
      players: {},
      careerPortrait: { id: 'portrait_000001', initials: 'MR' },
      onOpenBox: () => undefined,
      onCloseBox: () => undefined,
    },
  }).body;
  expect(body).toContain('>LS<');
});

test('Season destination marks only played saved boxes as openable, never forfeits', () => {
  const universe = {
    seasonKey: '2025-26',
    nextFixtureIndex: 2,
    revision: 1,
    fixtures: [
      {
        fixtureId: 'fixture-1',
        scheduleOrder: 0,
        homeFranchiseId: 'bos',
        awayFranchiseId: 'den',
      },
      {
        fixtureId: 'fixture-2',
        scheduleOrder: 1,
        homeFranchiseId: 'den',
        awayFranchiseId: 'bos',
      },
    ],
    pinnedRoster: {
      franchises: [
        { franchiseId: 'bos', displayName: 'Boston Celtics', players: [] },
        { franchiseId: 'den', displayName: 'Denver Nuggets', players: [] },
      ],
    },
    pinnedProfile: { eraId: '2020s' },
    league: null,
    career: { placement: { franchiseId: 'bos' }, controlledPlayerId: 'p-1' },
  } as unknown as HoopLegacyUniverse;
  const facts: readonly HoopLegacySeasonResultFacts[] = [
    {
      fixtureId: 'fixture-1',
      scheduleOrder: 0,
      seasonKey: '2025-26',
      dayOffset: 0,
      homeFranchiseId: 'bos',
      awayFranchiseId: 'den',
      winnerFranchiseId: 'bos',
      homePoints: 112,
      awayPoints: 104,
      overtimePeriods: 0,
      outcome: 'played',
    },
    {
      fixtureId: 'fixture-2',
      scheduleOrder: 1,
      seasonKey: '2025-26',
      dayOffset: 1,
      homeFranchiseId: 'den',
      awayFranchiseId: 'bos',
      winnerFranchiseId: 'den',
      homePoints: 2,
      awayPoints: 0,
      overtimePeriods: 0,
      outcome: 'forfeit',
    },
  ];
  const baseSeason = {
    stage: 'regular-season',
    progress: {
      markers: [
        { gameNumber: 1, played: true, meaningful: true, current: false },
        { gameNumber: 2, played: true, meaningful: false, current: false },
      ],
      controlledGamesPlayed: 2,
      leagueGamesPlayed: 20,
    },
    lastResult: null,
    summary: null,
    statLine: null,
  } as unknown as HoopLegacySeasonViewState;
  const input: HoopLegacySeasonDestinationInput = {
    universe,
    seasonView: baseSeason,
    results: facts,
    standings: null,
    box: null,
    manifest: null,
    loading: false,
    error: null,
  };
  const destination = hoopLegacySeasonDestinationViewOf(input);
  const byFixture = new Map(destination.results.map((row) => [row.fixture.id, row]));
  expect(byFixture.get('fixture-1')?.canOpenBox).toBe(true);
  expect(byFixture.get('fixture-2')?.canOpenBox).toBe(false);
  expect(byFixture.get('fixture-2')?.finalLabel).toBe('Forfeit');

  const forfeitLast: HoopLegacyChoiceResultView = {
    fixture: { id: 'fixture-2', label: 'Game 2 of 82', home: DEN, away: BOS },
    score: { home: 2, away: 0, overtimePeriods: 0 },
    finalLabel: 'Forfeit',
    appliedLabel: null,
    outcomeLabel: 'Saved as a forfeit.',
    won: false,
    userSide: 'away',
    outcome: 'forfeit',
    savedBoxFixtureId: null,
  };
  const withForfeitLast = hoopLegacySeasonDestinationViewOf({
    ...input,
    seasonView: { ...baseSeason, lastResult: forfeitLast },
    results: facts.slice(0, 1),
  });
  const lastRow = withForfeitLast.results.find((row) => row.label === 'Last game');
  expect(lastRow?.canOpenBox).toBe(false);
  expect(lastRow?.finalLabel).toBe('Forfeit');

  const playedLast: HoopLegacyChoiceResultView = {
    ...forfeitLast,
    fixture: { id: 'fixture-1', label: 'Game 1 of 82', home: BOS, away: DEN },
    score: { home: 112, away: 104, overtimePeriods: 0 },
    finalLabel: 'Final',
    won: true,
    userSide: 'home',
    outcome: 'played',
    savedBoxFixtureId: 'fixture-1',
  };
  const withPlayedLast = hoopLegacySeasonDestinationViewOf({
    ...input,
    seasonView: { ...baseSeason, lastResult: playedLast },
    results: facts.slice(0, 1),
  });
  expect(withPlayedLast.results.find((row) => row.label === 'Last game')?.canOpenBox).toBe(true);
});

const SUMMARY: HoopLegacySeasonSummaryView = {
  headline: 'Boston Celtics win the title',
  description: 'Boston beat Denver for the championship.',
  completedLabel: 'Completed 2026-06-20',
  champion: BOS,
  runnerUp: DEN,
  championIsUser: false,
  teamRecord: null,
  playerRecap: {
    displayName: 'Malachi Rivers',
    team: BOS,
    roleLabel: 'Rotation',
    portrait: { id: 'portrait_000001', src: null, alt: null, initials: 'MR' },
    regularSeason: SPLIT_STATS,
    playoffs: SPLIT_STATS,
    careerTotalsLabel: '1,200 pts · 300 reb · 350 ast in 82 career games',
  },
  awards: [],
  leaders: [
    {
      id: 'scoring',
      label: 'Scoring',
      rows: [
        {
          playerId: playerIdSchema.parse('p-user'),
          playerExternalId: undefined,
          playerName: 'Malachi Rivers',
          team: BOS,
          valueLabel: '24.0',
          isUser: true,
        },
        {
          playerId: playerIdSchema.parse('p-real'),
          playerExternalId: '2544',
          playerName: 'LeBron James',
          team: DEN,
          valueLabel: '23.0',
          isUser: false,
        },
        {
          playerId: playerIdSchema.parse('p-fiction'),
          playerExternalId: undefined,
          playerName: 'Zed Zulu',
          team: BOS,
          valueLabel: '22.0',
          isUser: false,
        },
      ],
    },
  ],
  standings: { east: [], west: [], userTeamId: 'bos' },
};

test('Season summary renders stored leader headshots and initials fallback', () => {
  const body = render(HoopLegacySeasonSummary, {
    props: { summary: SUMMARY, manifest: MANIFEST },
  }).body;
  expect(body).toContain('260x190/2544.png');
  expect(body).toContain('Zed Zulu');
  expect(body).toContain('>ZZ<');
});

test('Season summary keeps narrow tables scrollable', async () => {
  const source = await Bun.file(
    new URL('./HoopLegacySeasonSummary.svelte', import.meta.url),
  ).text();
  expect(source).toContain('@media (max-width: 560px)');
  expect(source).toContain('overflow-x: auto');
});

const CAREER: HoopLegacyCareerSummaryView = {
  displayName: 'Malachi Rivers',
  age: 20,
  overall: 82,
  positionLabel: 'Shooting guard',
  archetypeLabel: 'Secondary creator',
  team: BOS,
  roleLabel: 'Starter',
  minutesLabel: '34 min / game',
  placementLabel: 'Drafted Round 1 · Pick 12',
  seasonLabel: '2025-26',
  portrait: { id: 'portrait_000001', src: null, alt: null, initials: 'ZZ' },
};

const PLAYOFF_VIEW: HoopLegacyPlayoffDestinationView = {
  seasonLabel: '2025-26',
  headline: 'Round 1 · Game 2 · BOS leads 1–0',
  description: 'Choose your approach. The result commits before Watch or Simulate shows it.',
  outcomeTone: 'live',
  outcomeLabel: 'Decision required',
  outcomeDetail: 'Watch and Simulate use the same saved game for the same decision.',
  matchup: {
    round: 1,
    roundLabel: 'Round 1',
    seriesSlot: 0,
    home: BOS,
    away: DEN,
    homeWins: 1,
    awayWins: 0,
    seriesScoreLabel: 'BOS leads 1–0',
    nextGameLabel: 'Game 2',
    nextGameOrdinal: 2,
    games: [],
    note: 'Your series · scores come from the committed playoff boxes.',
  },
  playerName: 'Malachi Rivers',
  playerRoleLabel: 'Starter',
  playerLine: SPLIT_STATS,
  playerLineNote: 'This series only · 4 committed games.',
  bracket: [],
  bracketNote: 'Only committed series appear in the bracket.',
  decision: null,
  canSimulate: true,
  canNextGame: true,
  canOpenRecap: false,
  busy: false,
  busyLabel: 'Simulating your season…',
  error: null,
};

test('Playoff view uses the athlete portrait fallback and shows steals/blocks', () => {
  const withAthlete = render(HoopLegacyPlayoffView, {
    props: {
      view: PLAYOFF_VIEW,
      manifest: null,
      athlete: CAREER,
      onSimulate: () => undefined,
      onNextGame: () => undefined,
      onOpenRecap: () => undefined,
    },
  }).body;
  expect(withAthlete).toContain('>ZZ<');
  expect(withAthlete).toContain('>STL</th>');
  expect(withAthlete).toContain('>BLK</th>');
  expect(withAthlete).toContain('>1.7<');
  expect(withAthlete).toContain('>0.6<');

  const withoutAthlete = render(HoopLegacyPlayoffView, {
    props: {
      view: PLAYOFF_VIEW,
      manifest: null,
      onSimulate: () => undefined,
      onNextGame: () => undefined,
      onOpenRecap: () => undefined,
    },
  }).body;
  expect(withoutAthlete).toContain('>MR<');
});
