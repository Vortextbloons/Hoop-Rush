import '../../../../../../packages/persistence/src/test-setup.ts';
import { afterEach, expect, test } from 'bun:test';
import { render } from 'svelte/server';
import {
  hoopRushManifestSchema,
  idSchema,
  parseEraSimulationProfile,
  parseModernRoster,
  seedSchema,
  startingRosterEntryFor,
  type EraSimulationProfile,
  type ModernRoster,
} from '@hoop-rush/data-contracts';
import { hoopLegacyLeagueFieldOf } from '@hoop-rush/application/hoop-legacy';
import { hoopLegacyStandings } from '@hoop-rush/engine';
import { HoopRushDatabase, createHoopLegacyUniverseRepository } from '@hoop-rush/persistence';
import Dexie from 'dexie';
import {
  resetIndexedDb,
  restoreIndexedDb,
  testDatabaseName,
} from '../../../../../../packages/persistence/src/testing/repo-test-support.ts';
import HoopLegacyCareerView from './HoopLegacyCareerView.svelte';
import { HoopLegacyController } from './hoop-legacy-controller.svelte.ts';
import { createEngineHoopLegacyWorker } from './hoop-legacy-test-worker.js';
import type {
  HoopLegacyCareerState,
  HoopLegacyCareerViewProps,
  HoopLegacyDecisionView,
  HoopLegacyPlayoffDestinationView,
  HoopLegacyPlayerDestinationView,
  HoopLegacySeasonBoxView,
  HoopLegacySeasonDestinationView,
  HoopLegacySeasonView,
  HoopLegacySplitStatsView,
  HoopLegacyTeamView,
  HoopLegacyViewState,
} from './hoop-legacy-view.js';

const UNIVERSE_ID = 'legacy-navigation-test';
const SEED = seedSchema.parse('0123456789abcdef'.repeat(2));
const CREATED_AT = '2026-11-28T12:00:00.000Z';

const MANIFEST = hoopRushManifestSchema.parse(
  await Bun.file(new URL('../../../../static/data/manifest.json', import.meta.url)).json(),
);

async function rosterFor(eraId: string): Promise<ModernRoster> {
  const entry = startingRosterEntryFor(MANIFEST, eraId);
  if (entry === null) throw new Error(`missing starting roster ${eraId}`);
  return parseModernRoster(
    await Bun.file(new URL(`../../../../static/data/${entry.url}`, import.meta.url)).json(),
  );
}

async function profileFor(eraId: string): Promise<EraSimulationProfile> {
  const entry = MANIFEST.eraSimulationProfiles.find((profile) => profile.eraId === eraId);
  if (entry === undefined) throw new Error(`missing simulation profile ${eraId}`);
  return parseEraSimulationProfile(
    await Bun.file(new URL(`../../../../static/data/${entry.url}`, import.meta.url)).json(),
  );
}

const ROSTER = await rosterFor('2020s');
const PROFILE = await profileFor('2020s');

afterEach(restoreIndexedDb);

function installTestEnvironment(): void {
  resetIndexedDb();
  Dexie.dependencies.indexedDB = globalThis.indexedDB;
  Dexie.dependencies.IDBKeyRange = globalThis.IDBKeyRange;
}

function createController(
  repository: ReturnType<typeof createHoopLegacyUniverseRepository>,
): HoopLegacyController {
  return new HoopLegacyController({
    repository,
    universeId: UNIVERSE_ID,
    loadManifest: () => Promise.resolve(MANIFEST),
    loadRoster: () => Promise.resolve(ROSTER),
    loadProfile: () => Promise.resolve(PROFILE),
    loadPortraitLibrary: () => Promise.resolve(null),
    loadHealthProfiles: () => Promise.resolve(null),
    createWorker: () => createEngineHoopLegacyWorker(),
    createSeed: () => SEED,
    nowIso: () => CREATED_AT,
  });
}

function requireCareer(view: HoopLegacyViewState): HoopLegacyCareerState {
  if (view.phase !== 'career') throw new Error(`Expected career, got ${view.phase}`);
  return view;
}

async function reachCareer(controller: HoopLegacyController): Promise<HoopLegacyCareerState> {
  await controller.load();
  controller.selectEra('2020s');
  await controller.continueFromSetup();
  controller.setIdentity({ firstName: 'Navigation', lastName: 'Prospect' });
  await controller.startCareer();
  await controller.continueToCareer();
  return requireCareer(controller.view);
}

test('navigates Home, Player, and Season inside one saved career without reopening it', async () => {
  installTestEnvironment();
  const db = new HoopRushDatabase(testDatabaseName('hoop-legacy-navigation'));
  await db.open();
  try {
    const repository = createHoopLegacyUniverseRepository(db);
    let factPages = 0;
    let factReads = 0;
    const pageLimits: number[] = [];
    const listGameFacts = repository.listGameFacts.bind(repository);
    const getGameFacts = repository.getGameFacts.bind(repository);
    repository.listGameFacts = (universeId, offset, limit, seasonKey) => {
      factPages += 1;
      pageLimits.push(limit ?? 50);
      return listGameFacts(universeId, offset, limit, seasonKey);
    };
    repository.getGameFacts = (...args) => {
      factReads += 1;
      return getGameFacts(...args);
    };
    const controller = createController(repository);
    const initial = await reachCareer(controller);
    expect(initial.destination).toBe('home');
    expect(initial.playerDestination?.ratingGroups).toHaveLength(4);
    expect(initial.playerDestination?.historyNote).toContain('Season history is not loaded');
    expect(initial.seasonDestination?.standingsNote).toContain('Standings appear once');
    expect(initial.seasonDestination?.results).toHaveLength(0);
    const rosteredPlayer = ROSTER.franchises[0]?.players[0];
    if (rosteredPlayer === undefined) throw new Error('Expected a rostered player');
    expect(controller.gamecastPlayers[rosteredPlayer.playerId]?.playerExternalId).toBe(
      rosteredPlayer.playerExternalId,
    );
    expect(factPages).toBe(0);

    await controller.selectCareerDestination('player');
    const player = requireCareer(controller.view);
    expect(player.destination).toBe('player');
    expect(player.playerDestination?.displayName).toBe('Navigation Prospect');
    expect(player.universe.name).toBe(initial.universe.name);
    expect(factPages).toBe(0);

    await controller.selectCareerDestination('season');
    const season = requireCareer(controller.view);
    expect(season.destination).toBe('season');
    // The whole controlled calendar is shown before a single game is played.
    expect(season.seasonDestination?.calendar.length).toBe(82);
    expect(season.seasonDestination?.calendarNote).toContain('Games 1–82 of 82');
    expect(season.seasonDestination?.calendar.every((entry) => entry.status === 'upcoming')).toBe(
      true,
    );
    expect(season.seasonDestination?.standingsLabel).toBe('Live');
    expect(season.seasonDestination?.standings.east).toHaveLength(0);
    expect(season.seasonDestination?.box).toBeNull();
    expect(factPages).toBe(0);

    await controller.simulateCareer();
    const pending = requireCareer(controller.view);
    if (pending.season.decision === null) throw new Error('Expected a pending decision');
    controller.selectApproach('scoring-load');
    await controller.simulateDecision();
    const committed = requireCareer(controller.view);
    const homeResult = committed.season.lastResult;
    if (homeResult === null) throw new Error('Expected the committed Home result');

    await controller.selectCareerDestination('season');
    const seasonWithResults = requireCareer(controller.view).seasonDestination;
    if (seasonWithResults == null) throw new Error('Expected the Season destination');
    expect(seasonWithResults.results.length).toBeGreaterThan(0);
    // The newest Season row is Home's own committed result, not a re-fetch.
    expect(seasonWithResults.results[0]?.score).toEqual(homeResult.score);
    expect(seasonWithResults.results[0]?.finalLabel).toBe(homeResult.finalLabel);
    expect(seasonWithResults.statLine).toEqual(committed.season.statLine);
    expect(seasonWithResults.standingsLabel).toBe('Live');
    expect(seasonWithResults.standings.east).toHaveLength(15);
    expect(seasonWithResults.standings.west).toHaveLength(15);
    // Live rows match the engine's own end-of-season accounting on this cursor.
    const committedFacts = (await db.hoopLegacyGameFacts.toArray()).map((row) => row.facts);
    const canonical = hoopLegacyStandings(hoopLegacyLeagueFieldOf(ROSTER), committedFacts);
    const displayed = new Map(
      [...seasonWithResults.standings.east, ...seasonWithResults.standings.west].map((row) => [
        row.team.id,
        row,
      ]),
    );
    for (const row of [...canonical.east, ...canonical.west]) {
      const view = displayed.get(row.teamId);
      expect(view?.wins).toBe(row.wins);
      expect(view?.losses).toBe(row.losses);
      expect(view?.seedLabel).toBe(`No. ${String(row.seed)}`);
      expect(view?.qualified).toBe(row.qualified);
      expect(view?.pointDifferentialLabel).toBe(
        row.pointDifferential > 0
          ? `+${String(row.pointDifferential)}`
          : String(row.pointDifferential),
      );
    }
    expect(seasonWithResults.calendar.length).toBe(82);
    expect(factPages).toBeGreaterThan(0);
    expect(pageLimits.every((limit) => limit > 0 && limit <= 100)).toBe(true);

    // An earlier completed game opens its own saved box with one bounded read.
    const readsBeforeBox = factReads;
    await controller.openSeasonBox(homeResult.fixture.id);
    const withBox = requireCareer(controller.view);
    const box = withBox.seasonDestination?.box;
    if (box === undefined || box === null) throw new Error('Expected the saved box');
    expect(box.score).toEqual(homeResult.score);
    expect(box.homePlayers.length + box.awayPlayers.length).toBeGreaterThanOrEqual(10);
    expect([...box.homePlayers, ...box.awayPlayers].some((player) => player.isControlled)).toBe(
      true,
    );
    expect(withBox.season.lastResult?.score).toEqual(homeResult.score);
    expect(factReads - readsBeforeBox).toBe(1);
    controller.closeSeasonBox();
    expect(requireCareer(controller.view).seasonDestination?.box).toBeNull();

    await controller.selectCareerDestination('home');
    const backHome = requireCareer(controller.view);
    expect(backHome.destination).toBe('home');
    expect(backHome.seasonDestination?.results.map((row) => row.label)).toEqual(['Last game']);
    expect(backHome.season.lastResult?.score).toEqual(homeResult.score);
    expect(backHome.season.canSimulateCareer).toBe(true);

    const readsBeforeHomeBox = factReads;
    await controller.openSeasonBox(homeResult.fixture.id);
    const openedFromHome = requireCareer(controller.view);
    expect(openedFromHome.destination).toBe('season');
    expect(openedFromHome.seasonDestination?.box?.score).toEqual(homeResult.score);
    expect(factReads - readsBeforeHomeBox).toBe(1);
    controller.closeSeasonBox();

    await controller.selectCareerDestination('season');
    const returned = requireCareer(controller.view).seasonDestination;
    expect(returned?.results[0]?.score).toEqual(homeResult.score);
    expect(returned?.box).toBeNull();

    // A cold reload still opens Home with the committed result and actions.
    const reopened = createController(repository);
    await reopened.load();
    const reopenedView = requireCareer(reopened.view);
    expect(reopenedView.destination).toBe('home');
    expect(reopenedView.season.lastResult?.score).toEqual(homeResult.score);
    await reopened.selectCareerDestination('season');
    const reloadedSeason = requireCareer(reopened.view).seasonDestination;
    expect(reloadedSeason?.results[0]?.score).toEqual(homeResult.score);
    expect(reloadedSeason?.standings.east).toHaveLength(15);
    await reopened.openSeasonBox(homeResult.fixture.id);
    expect(requireCareer(reopened.view).seasonDestination?.box?.score).toEqual(homeResult.score);
    reopened.dispose();
    controller.dispose();
  } finally {
    await db.delete();
    db.close();
  }
}, 60_000);

test('discards a stale Season read when the saved revision moves during the read', async () => {
  installTestEnvironment();
  const db = new HoopRushDatabase(testDatabaseName('hoop-legacy-season-stale-read'));
  await db.open();
  try {
    const repository = createHoopLegacyUniverseRepository(db);
    const controller = createController(repository);
    await reachCareer(controller);
    await controller.simulateCareer();
    const decision = requireCareer(controller.view).season.decision;
    if (decision === null) throw new Error('Expected a pending decision');
    controller.selectApproach('scoring-load');
    await controller.simulateDecision();

    const open = repository.open.bind(repository);
    let openCalls = 0;
    let changeRevision = false;
    repository.open = async (universeId) => {
      const universe = await open(universeId);
      if (changeRevision && universe !== null) {
        openCalls += 1;
        // The page read uses the first open; the identity check uses the second.
        if (openCalls === 2) return { ...universe, revision: universe.revision + 1 };
      }
      return universe;
    };
    changeRevision = true;
    await controller.selectCareerDestination('season');
    changeRevision = false;
    expect(openCalls).toBeGreaterThanOrEqual(2);
    const discarded = requireCareer(controller.view).seasonDestination;
    expect(discarded?.standings.east).toHaveLength(0);
    // Only the Home result survives; no saved-box rows are published.
    expect(discarded?.results.map((row) => row.label)).toEqual(['Last game']);
    expect(discarded?.loading).toBe(false);

    await controller.selectCareerDestination('season');
    const refreshed = requireCareer(controller.view).seasonDestination;
    expect(refreshed?.standings.east).toHaveLength(15);
    expect(refreshed?.results.length).toBeGreaterThan(0);
    controller.dispose();
  } finally {
    await db.delete();
    db.close();
  }
}, 60_000);

const PLAYER_VIEW: HoopLegacyPlayerDestinationView = {
  displayName: 'Malachi Rivers',
  overall: 78,
  potentialLabel: 'Ceiling 88 OVR',
  positionLabel: 'Shooting guard',
  age: 19,
  portrait: { initials: 'MR' },
  team: { id: 'bos', label: 'Boston Celtics', abbreviation: 'BOS' },
  bankedPoints: 3,
  planLabel: null,
  planNote: 'No development plan is saved for this athlete.',
  buildNote: 'Rise path · College · started at 19 · standout Three-point',
  ratingGroups: [
    {
      id: 'scoring',
      label: 'Scoring',
      ratings: [
        { label: 'Three-point', value: 79, cap: 82, note: null },
        { label: 'Close shot', value: 82, cap: 82, note: 'At cap' },
      ],
    },
  ],
  capsNote: 'Caps are the per-attribute ceilings saved with this athlete.',
  capBreakers: null,
  history: [],
  historyNote: 'No completed seasons yet. Ratings by season appear after the first offseason.',
};

const SEASON_VIEW: HoopLegacySeasonDestinationView = {
  seasonLabel: '2025-26',
  calendar: [
    {
      id: 'fixture-1',
      label: 'Game 1',
      fixture: {
        id: 'fixture-1',
        label: 'Game 1 of 82',
        home: { id: 'bos', label: 'Boston Celtics', abbreviation: 'BOS' },
        away: { id: 'den', label: 'Denver Nuggets', abbreviation: 'DEN' },
      },
      status: 'played',
      dayLabel: null,
    },
  ],
  calendarNote: 'Games 1–1 of 1',
  standings: { east: [], west: [], userTeamId: 'bos' },
  standingsNote: 'Standings appear once the first regular-season game is committed.',
  standingsLabel: 'Live',
  results: [
    {
      id: 'home-fixture-1',
      label: 'Last game',
      fixture: {
        id: 'fixture-1',
        label: 'Game 1 of 82',
        home: { id: 'bos', label: 'Boston Celtics', abbreviation: 'BOS' },
        away: { id: 'den', label: 'Denver Nuggets', abbreviation: 'DEN' },
      },
      score: { home: 112, away: 104 },
      finalLabel: 'Final',
      won: true,
      outcomeLabel: 'Boston Celtics win.',
      canOpenBox: true,
    },
  ],
  resultsNote: 'Scores come from the same committed boxes the career hub uses.',
  statLine: {
    gamesPlayed: '1',
    minutesPerGame: '24.0',
    pointsPerGame: '14.0',
    reboundsPerGame: '4.0',
    assistsPerGame: '5.0',
    stealsPerGame: '1.0',
    blocksPerGame: '0.0',
    playoffGamesPlayed: '0',
    playoffMinutesPerGame: '—',
    playoffPointsPerGame: '—',
    playoffReboundsPerGame: '—',
    playoffAssistsPerGame: '—',
    playoffStealsPerGame: '—',
    playoffBlocksPerGame: '—',
    hasPlayoffs: false,
  },
  box: null,
  final: false,
  loading: false,
  error: null,
};

const BASE_SEASON: HoopLegacySeasonView = {
  stage: 'regular-season',
  stageLabel: 'Regular season',
  statusLabel: '0 of 82 games',
  headline: 'The season is moving',
  description: 'Simulate your career to the next meaningful game.',
  progress: {
    controlledGamesPlayed: 0,
    controlledGamesTotal: 82,
    leagueGamesPlayed: 0,
    leagueGamesTotal: 1230,
    playoffGamesPlayed: 0,
    markers: [],
  },
  statLine: null,
  nextFixture: null,
  decision: null,
  lastResult: null,
  summary: null,
  news: [],
  busy: false,
  busyLabel: 'Simulating your season…',
  paused: false,
  pauseRequested: false,
  canSimulateCareer: true,
  canNextGame: true,
  canPause: false,
  error: null,
};

function renderDestination(overrides: Partial<HoopLegacyCareerViewProps> = {}): string {
  const props: HoopLegacyCareerViewProps = {
    phase: 'career',
    universe: {
      id: 'universe-modern-2025',
      name: 'Modern League',
      leagueLabel: 'Modern · 2025-26',
      seasonLabel: '2025-26',
      teamCount: 30,
    },
    season: BASE_SEASON,
    manifest: null,
    playback: null,
    gamecastPlayers: {},
    onSimulateCareer: () => undefined,
    onNextGame: () => undefined,
    onPause: () => undefined,
    onSelectApproach: () => undefined,
    onSimulateDecision: () => undefined,
    onWatchDecision: () => undefined,
    onDismissPlayback: () => undefined,
    onReloadUniverse: () => undefined,
    onRetry: () => undefined,
    ...overrides,
  };
  return render(HoopLegacyCareerView, { props }).body;
}

test('SSR renders a navigable Player destination with ratings, caps, and honest empty states', () => {
  const body = renderDestination({
    destination: 'player',
    playerDestination: PLAYER_VIEW,
    onSelectDestination: () => undefined,
  });
  expect(body).toContain('Career sections');
  expect(body).toContain('aria-current="page"');
  expect(body).toContain('data-hl-destination="player"');
  expect(body).toContain('Malachi Rivers');
  expect(body).toContain('Three-point');
  expect(body).toContain('At cap');
  expect(body).toContain('Ceiling 88 OVR');
  expect(body).toContain('No development plan is saved for this athlete.');
  expect(body).toContain('No completed seasons yet');
});

test('SSR renders a Season destination with the Home result and committed stat line', () => {
  const body = renderDestination({
    destination: 'season',
    seasonDestination: SEASON_VIEW,
    onSelectDestination: () => undefined,
  });
  expect(body).toContain('data-hl-destination="season"');
  expect(body).toContain('Game 1');
  expect(body).toContain('Standings appear once the first regular-season game is committed.');
  expect(body).toContain('112');
  expect(body).toContain('104');
  expect(body).toContain('The same committed line shown on Home.');
});

test('default render keeps the Home actions and can switch destinations', () => {
  const home = renderDestination();
  expect(home).toContain('data-hl-destination="home"');
  expect(home).toContain('Simulate career');
  expect(home).not.toContain('data-hl-destination="player"');
});

const BOS: HoopLegacyTeamView = { id: 'bos', label: 'Boston Celtics', abbreviation: 'BOS' };
const DEN: HoopLegacyTeamView = { id: 'den', label: 'Denver Nuggets', abbreviation: 'DEN' };

const SAVED_BOX: HoopLegacySeasonBoxView = {
  fixture: {
    id: 'fixture-1',
    label: 'League game 1 of 1,230',
    home: BOS,
    away: DEN,
  },
  label: 'Game 1',
  finalLabel: 'Final',
  score: { home: 112, away: 104, overtimePeriods: 0 },
  homeTeam: BOS,
  awayTeam: DEN,
  homePlayers: [
    {
      playerId: 'p-bos-1',
      displayName: 'Box Player',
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
      isControlled: true,
    },
  ],
  awayPlayers: [],
  note: 'Saved box · every line comes from the committed game.',
};

test('SSR renders a saved box and its close action in the Season destination', () => {
  const body = renderDestination({
    destination: 'season',
    seasonDestination: { ...SEASON_VIEW, box: SAVED_BOX, standingsLabel: 'Final', final: true },
    onSelectDestination: () => undefined,
  });
  expect(body).toContain('Saved box · Game 1');
  expect(body).toContain('Close box');
  expect(body).toContain('Box Player');
  expect(body).toContain('11/18');
  expect(body).toContain('No player box was saved for this game.');
  expect(body).toContain('Open the saved box for Game 1');
});
const LAL: HoopLegacyTeamView = {
  id: 'lal',
  label: 'Los Angeles Lakers',
  abbreviation: 'LAL',
};

const PLAYOFF_LINE: HoopLegacySplitStatsView = {
  gamesPlayed: '4',
  minutesPerGame: '31.2',
  pointsPerGame: '18.5',
  reboundsPerGame: '5.0',
  assistsPerGame: '6.3',
  stealsPerGame: '1.1',
  blocksPerGame: '0.4',
  fieldGoalPct: '48.1',
  threePointPct: '37.5',
  freeThrowPct: '81.0',
};

const PLAYOFF_GAMES = [
  {
    id: 'hlpg-2025-26-1-0-1',
    label: 'Game 1',
    home: BOS,
    away: DEN,
    homePoints: 108,
    awayPoints: 101,
    overtimePeriods: 0,
    finalLabel: 'Final',
    won: true,
    status: 'played' as const,
  },
  {
    id: 'hlpg-2025-26-1-0-2',
    label: 'Game 2',
    home: BOS,
    away: DEN,
    homePoints: 98,
    awayPoints: 106,
    overtimePeriods: 0,
    finalLabel: 'Final',
    won: false,
    status: 'played' as const,
  },
  {
    id: 'hlpg-2025-26-1-0-3',
    label: 'Game 3',
    home: DEN,
    away: BOS,
    homePoints: 102,
    awayPoints: 110,
    overtimePeriods: 0,
    finalLabel: 'Final',
    won: true,
    status: 'played' as const,
  },
  {
    id: 'hlpg-2025-26-1-0-4',
    label: 'Game 4',
    home: DEN,
    away: BOS,
    homePoints: 112,
    awayPoints: 99,
    overtimePeriods: 1,
    finalLabel: 'Final / OT',
    won: false,
    status: 'played' as const,
  },
  {
    id: 'hlpg-2025-26-1-0-5',
    label: 'Game 5',
    home: BOS,
    away: DEN,
    homePoints: 0,
    awayPoints: 0,
    overtimePeriods: 0,
    finalLabel: 'Next',
    won: null,
    status: 'next' as const,
  },
  {
    id: 'hlpg-2025-26-1-0-6',
    label: 'Game 6',
    home: DEN,
    away: BOS,
    homePoints: 0,
    awayPoints: 0,
    overtimePeriods: 0,
    finalLabel: 'If needed',
    won: null,
    status: 'if-needed' as const,
  },
  {
    id: 'hlpg-2025-26-1-0-7',
    label: 'Game 7',
    home: BOS,
    away: DEN,
    homePoints: 0,
    awayPoints: 0,
    overtimePeriods: 0,
    finalLabel: 'If needed',
    won: null,
    status: 'if-needed' as const,
  },
];

const PLAYOFF_DECISION: HoopLegacyDecisionView = {
  decisionId: idSchema.parse('playoff-decision-1'),
  phaseLabel: 'Postseason',
  headline: 'Game 5 needs a plan',
  description: 'Your role gives you 34 minutes against Denver.',
  fixture: { id: 'hlpg-2025-26-1-0-5', label: 'Game 5', home: BOS, away: DEN },
  opponent: DEN,
  sideLabel: 'Home',
  roleLabel: 'Starter',
  minutesLabel: '34 min / game',
  options: [
    {
      id: 'scoring-load',
      label: 'Take the scoring load',
      description: 'Play through your shot.',
    },
    {
      id: 'creation-load',
      label: 'Run the offense',
      description: 'Handle more creation duty.',
    },
    {
      id: 'defensive-assignment',
      label: 'Take the assignment',
      description: 'Guard the top perimeter threat.',
    },
  ],
  selectedApproach: 'scoring-load',
  canSubmit: true,
  canWatch: true,
  busy: false,
};

const PLAYOFF_MATCHUP = {
  round: 1,
  roundLabel: 'Round 1',
  seriesSlot: 0,
  home: BOS,
  away: DEN,
  homeWins: 2,
  awayWins: 2,
  seriesScoreLabel: 'Series tied 2–2',
  nextGameLabel: 'Game 5',
  nextGameOrdinal: 5,
  games: PLAYOFF_GAMES,
  note: 'Your series · scores come from the committed playoff boxes.',
};

const PLAYOFF_VIEW: HoopLegacyPlayoffDestinationView = {
  seasonLabel: '2025-26',
  headline: 'Round 1 · Game 5 · Series tied 2–2',
  description: 'Choose your approach. The result commits before Watch or Simulate shows it.',
  outcomeTone: 'live',
  outcomeLabel: 'Decision required',
  outcomeDetail: 'Watch and Simulate use the same saved game for the same decision.',
  matchup: PLAYOFF_MATCHUP,
  playerName: 'Malachi Rivers',
  playerRoleLabel: 'Starter',
  playerLine: PLAYOFF_LINE,
  playerLineNote: 'This series only · 4 committed games.',
  bracket: [
    {
      label: 'Round 1',
      series: [
        {
          id: 'hlp-1-0',
          label: '#1 BOS vs #8 DEN',
          high: BOS,
          low: DEN,
          highWins: 2,
          lowWins: 2,
          scoreLabel: 'Series tied 2–2',
          status: 'active',
          isUserSeries: true,
        },
        {
          id: 'hlp-1-1',
          label: '#2 LAL vs #7 SAC',
          high: LAL,
          low: { id: 'sac', label: 'Sacramento Kings', abbreviation: 'SAC' },
          highWins: 3,
          lowWins: 1,
          scoreLabel: 'LAL leads 3–1',
          status: 'active',
          isUserSeries: false,
        },
      ],
    },
  ],
  bracketNote: 'Every series and score comes from the same saved postseason facts.',
  decision: PLAYOFF_DECISION,
  canSimulate: true,
  canNextGame: true,
  canOpenRecap: false,
  busy: false,
  busyLabel: 'Simulating your season…',
  error: null,
};

function renderPlayoffs(
  view: HoopLegacyPlayoffDestinationView,
  season: HoopLegacySeasonView = {
    ...BASE_SEASON,
    stage: 'postseason',
    stageLabel: 'Postseason',
    decision: view.decision,
  },
): string {
  return renderDestination({
    destination: 'playoffs',
    playoffDestination: view,
    season,
    onSelectDestination: () => undefined,
  });
}

test('SSR renders the live playoff destination with the series, bracket, and decision actions', () => {
  const body = renderPlayoffs(PLAYOFF_VIEW);
  expect(body).toContain('data-hl-destination="playoffs"');
  expect(body).toContain('aria-current="page"');
  expect(body).toContain('Playoffs');
  expect(body).toContain('Round 1 · Game 5 · Series tied 2–2');
  expect(body).toContain('Watch game');
  expect(body).toContain('Simulate game');
  expect(body).toContain('Game 5');
  expect(body).toContain('If needed');
  expect(body).toContain('18.5');
  expect(body).toContain('Starter');
  expect(body).toContain('#1 BOS vs #8 DEN');
  expect(body).toContain('Open league bracket');
});

test('SSR renders elimination with a series recap and a way to finish the league', () => {
  const body = renderPlayoffs({
    ...PLAYOFF_VIEW,
    headline: 'Eliminated in Round 1 · You trail 2–4',
    outcomeTone: 'eliminated',
    outcomeLabel: 'Out in Round 1',
    outcomeDetail: 'Follow the remaining series below or advance the league to the offseason.',
    decision: null,
    playerLine: null,
    canOpenRecap: false,
    matchup: {
      ...PLAYOFF_MATCHUP,
      homeWins: 2,
      awayWins: 4,
      seriesScoreLabel: 'DEN leads 4–2',
      nextGameLabel: 'Series complete',
      nextGameOrdinal: null,
    },
  });
  expect(body).toContain('Eliminated in Round 1');
  expect(body).toContain('Out in Round 1');
  expect(body).toContain('Simulate to offseason');
  expect(body).toContain('Follow the remaining series below');
  expect(body).toContain('#1 BOS vs #8 DEN');
  expect(body).not.toContain('Watch game');
});

test('SSR renders a missed postseason without inventing a player line or decision', () => {
  const body = renderPlayoffs({
    ...PLAYOFF_VIEW,
    headline: '2025-26 · Your team missed the playoffs',
    outcomeTone: 'missed',
    outcomeLabel: 'Missed the postseason',
    description: 'You can still follow the bracket or advance the league to the offseason.',
    outcomeDetail: 'No playoff games are credited to your athlete in this season.',
    decision: null,
    playerLine: null,
    playerLineNote: 'Your athlete has no playoff games in this season.',
    matchup: {
      ...PLAYOFF_MATCHUP,
      note: 'League series · your team is not in this matchup.',
    },
  });
  expect(body).toContain('missed the playoffs');
  expect(body).toContain('Missed the postseason');
  expect(body).toContain('Simulate to offseason');
  expect(body).toContain('No playoff games are credited');
  expect(body).toContain('Your athlete has no playoff games in this season.');
  expect(body).not.toContain('18.5');
  expect(body).not.toContain('Take the scoring load');
});

test('SSR renders a championship recap action and a next-round opponent reveal', () => {
  const champion = renderPlayoffs({
    ...PLAYOFF_VIEW,
    headline: 'Champions · the title is yours',
    outcomeTone: 'champion',
    outcomeLabel: 'Championship won',
    outcomeDetail: 'Open the season recap for awards, standings, and career history.',
    decision: null,
    canSimulate: false,
    canOpenRecap: true,
  });
  expect(champion).toContain('Champions · the title is yours');
  expect(champion).toContain('Championship won');
  expect(champion).toContain('Open season recap');
  expect(champion).not.toContain('Simulate next game');

  const advanced = renderPlayoffs({
    ...PLAYOFF_VIEW,
    headline: 'Round 2 · New opponent: Denver Nuggets',
    outcomeTone: 'advanced',
    outcomeLabel: 'Advanced to Round 2',
    description: 'Your team won the last round. Prepare for the next matchup.',
    decision: null,
  });
  expect(advanced).toContain('New opponent: Denver Nuggets');
  expect(advanced).toContain('Advanced to Round 2');
});

test('narrow layouts keep a wrapping nav and scrollable tables without a browser', async () => {
  const sources = await Promise.all(
    [
      'HoopLegacyCareerNav.svelte',
      'HoopLegacyPlayerView.svelte',
      'HoopLegacySeasonView.svelte',
      'HoopLegacyPlayoffView.svelte',
    ].map(async (file) => await Bun.file(new URL(`./${file}`, import.meta.url)).text()),
  );
  for (const source of sources) {
    expect(source).toContain('@media (max-width: 560px)');
  }
  expect(sources[0]).toContain('grid-template-columns: 1fr');
  expect(sources[1]).toContain('overflow-x: auto');
  expect(sources[2]).toContain('overflow-x: auto');
  expect(sources[3]).toContain('overflow-x: auto');
  expect(sources[3]).toContain('<details class="hl-bracket-mobile">');
});
