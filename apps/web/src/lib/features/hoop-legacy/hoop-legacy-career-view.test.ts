import { describe, expect, test } from 'bun:test';
import { render } from 'svelte/server';
import { playerIdSchema, idSchema } from '@hoop-rush/data-contracts';
import HoopLegacyCareerView from './HoopLegacyCareerView.svelte';
import type {
  HoopLegacyCareerViewProps,
  HoopLegacyCareerSummaryView,
  HoopLegacyDevelopmentRecapView,
  HoopLegacyDevelopmentView,
  HoopLegacyFreeAgencyView,
  HoopLegacySeasonSummaryView,
  HoopLegacySeasonView,
} from './hoop-legacy-view.js';

const CAREER: HoopLegacyCareerSummaryView = {
  displayName: 'Malachi Rivers',
  age: 19,
  overall: 78,
  positionLabel: 'Shooting guard',
  archetypeLabel: 'Secondary creator',
  team: { id: 'celtics', label: 'Boston Celtics', abbreviation: 'BOS' },
  roleLabel: 'Rotation',
  minutesLabel: '24 min / game',
  placementLabel: 'Drafted Round 1 · Pick 12',
  seasonLabel: '2025-26',
  portrait: { src: null, alt: null, initials: 'MR' },
};

const UNIVERSE = {
  id: 'universe-modern-2025',
  name: 'Modern League',
  leagueLabel: 'Modern · 2025-26',
  seasonLabel: '2025-26',
  teamCount: 30,
  career: CAREER,
};

const FIXTURE = {
  id: 'fixture-1',
  label: 'Game 1 of 82',
  away: { id: 'den', label: 'Denver Nuggets', abbreviation: 'DEN' },
  home: { id: 'bos', label: 'Boston Celtics', abbreviation: 'BOS' },
};

const MARKERS = Array.from({ length: 82 }, (_, index) => ({
  gameNumber: index + 1,
  played: index < 1,
  meaningful: [1, 11, 21, 31, 41, 51, 61, 71, 82].includes(index + 1),
  current: index === 1,
}));

const DECISION = {
  decisionId: idSchema.parse('decision-1'),
  phaseLabel: 'Regular season',
  headline: 'Game 2 needs a plan',
  description: 'Your rotation role gives you 24 minutes against the Denver Nuggets.',
  fixture: FIXTURE,
  opponent: FIXTURE.away,
  sideLabel: 'Home',
  roleLabel: 'Rotation',
  minutesLabel: '24 min / game',
  options: [
    {
      id: 'scoring-load' as const,
      label: 'Take the scoring load',
      description: 'Play through your shot.',
    },
    {
      id: 'creation-load' as const,
      label: 'Run the offense',
      description: 'Handle more creation duty.',
    },
    {
      id: 'defensive-assignment' as const,
      label: 'Take the assignment',
      description: 'Guard the top perimeter threat.',
    },
  ],
  selectedApproach: 'scoring-load' as const,
  canSubmit: true,
  canWatch: true,
  busy: false,
};

const TRAINING: HoopLegacyDevelopmentView = {
  offerId: idSchema.parse('hl-development-view-test'),
  windowLabel: 'Your game 21 · midseason session',
  headline: 'Train one skill before tip-off',
  detail: 'Pick one skill to train with this game, or skip and keep every rating as it is.',
  roleContext: 'Your rotation role gets 24 minutes a game.',
  options: [
    {
      rating: 'threePoint',
      label: 'Three-point',
      current: 70,
      cap: 92,
      headroom: 22,
      points: 3,
      effectLabel: '70 → 73 · 19 room left to a 92 cap',
    },
  ],
  selectedRating: null,
  skipped: false,
  busy: false,
};

const TRAINING_RECAP: HoopLegacyDevelopmentRecapView = {
  skillLabel: 'Three-point',
  before: 70,
  after: 73,
  cap: 92,
  pointsLabel: '+3',
  overallBefore: 78,
  overallAfter: 78,
  overallLabel: '78 → 78',
  unchangedOverall: true,
  applied: true,
  reasonLabel: 'Skill gained',
  note: 'Three-point improved, but your rounded OVR held steady.',
};

function seasonOf(overrides: Partial<HoopLegacySeasonView> = {}): HoopLegacySeasonView {
  return {
    stage: 'regular-season',
    stageLabel: 'Regular season',
    statusLabel: '1 of 82 games',
    headline: 'The season is moving',
    description: 'Simulate your career to the next meaningful game.',
    progress: {
      controlledGamesPlayed: 1,
      controlledGamesTotal: 82,
      leagueGamesPlayed: 14,
      leagueGamesTotal: 1230,
      playoffGamesPlayed: 0,
      markers: MARKERS,
    },
    statLine: null,
    nextFixture: FIXTURE,
    decision: null,
    lastResult: null,
    summary: null,
    news: [
      {
        id: 'placement',
        tone: 'positive',
        title: 'Drafted by the Boston Celtics',
        body: 'Round 1, pick 12.',
      },
    ],
    busy: false,
    busyLabel: 'Simulating your season…',
    paused: false,
    pauseRequested: false,
    canSimulateCareer: true,
    canNextGame: true,
    canPause: false,
    error: null,
    ...overrides,
  };
}

const SUMMARY: HoopLegacySeasonSummaryView = {
  headline: 'Boston Celtics win the title',
  description: 'Boston beat Denver for the championship.',
  completedLabel: 'Completed 2026-06-20',
  champion: { id: 'bos', label: 'Boston Celtics', abbreviation: 'BOS' },
  runnerUp: { id: 'den', label: 'Denver Nuggets', abbreviation: 'DEN' },
  championIsUser: true,
  teamRecord: {
    team: { id: 'bos', label: 'Boston Celtics', abbreviation: 'BOS' },
    recordLabel: '58–24',
    seedLabel: 'No. 1 seed',
    playoffRecordLabel: '16–8 in the playoffs',
    outcomeLabel: 'Champions',
    outcomeTone: 'champion',
  },
  playerRecap: {
    displayName: 'Malachi Rivers',
    team: { id: 'bos', label: 'Boston Celtics', abbreviation: 'BOS' },
    roleLabel: 'Rotation',
    portrait: { src: null, alt: null, initials: 'MR' },
    regularSeason: {
      gamesPlayed: '82',
      minutesPerGame: '24.0',
      pointsPerGame: '14.2',
      reboundsPerGame: '4.1',
      assistsPerGame: '5.3',
      stealsPerGame: '1.0',
      blocksPerGame: '0.3',
      fieldGoalPct: '46.0%',
      threePointPct: '37.2%',
      freeThrowPct: '81.0%',
    },
    playoffs: {
      gamesPlayed: '24',
      minutesPerGame: '25.6',
      pointsPerGame: '15.8',
      reboundsPerGame: '4.5',
      assistsPerGame: '5.9',
      stealsPerGame: '1.1',
      blocksPerGame: '0.4',
      fieldGoalPct: '47.1%',
      threePointPct: '38.0%',
      freeThrowPct: '83.2%',
    },
    careerTotalsLabel: '1,164 pts · 336 reb · 434 ast in 82 career games',
  },
  awards: [
    {
      id: 'mvp',
      label: 'League MVP',
      playerId: playerIdSchema.parse('p-1'),
      playerName: 'Malachi Rivers',
      team: { id: 'bos', label: 'Boston Celtics', abbreviation: 'BOS' },
      summary: 'Best player on the best team.',
      isUser: true,
      portrait: { src: null, alt: null, initials: 'MR' },
    },
  ],
  leaders: [
    {
      id: 'scoring',
      label: 'Scoring',
      rows: [
        {
          playerId: playerIdSchema.parse('p-1'),
          playerExternalId: undefined,
          playerName: 'Malachi Rivers',
          team: { id: 'bos', label: 'Boston Celtics', abbreviation: 'BOS' },
          valueLabel: '14.2',
          isUser: true,
        },
      ],
    },
  ],
  standings: {
    east: [
      {
        team: { id: 'bos', label: 'Boston Celtics', abbreviation: 'BOS' },
        wins: 58,
        losses: 24,
        seedLabel: 'No. 1',
        qualified: true,
        pointDifferentialLabel: '+420',
        isUserTeam: true,
      },
    ],
    west: [
      {
        team: { id: 'den', label: 'Denver Nuggets', abbreviation: 'DEN' },
        wins: 55,
        losses: 27,
        seedLabel: 'No. 2',
        qualified: true,
        pointDifferentialLabel: '+310',
        isUserTeam: false,
      },
    ],
    userTeamId: 'bos',
  },
};

function renderCareer(
  overrides: Partial<HoopLegacySeasonView> = {},
  freeAgency: HoopLegacyFreeAgencyView | null = null,
): string {
  const props: HoopLegacyCareerViewProps = {
    phase: 'career',
    universe: UNIVERSE,
    season: seasonOf(overrides),
    freeAgency,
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
    onAbandonRun: () => undefined,
    onReloadUniverse: () => undefined,
    onRetry: () => undefined,
    onSelectFreeAgentOffer: () => undefined,
    onSignFreeAgent: () => undefined,
  };
  return render(HoopLegacyCareerView, { props }).body;
}

describe('HoopLegacyCareerView', () => {
  test('shows the athlete, team, role, next fixture, and season status', () => {
    const body = renderCareer();
    expect(body).toContain('Malachi Rivers');
    expect(body).toContain('Boston Celtics');
    expect(body).toContain('Drafted Round 1 · Pick 12');
    expect(body).toContain('Rotation');
    expect(body).toContain('24 min / game');
    expect(body).toContain('Denver Nuggets');
    expect(body).toContain('Game 1 of 82');
    expect(body).toContain('1 of 82 games');
    expect(body).toContain('1230');
  });

  test('puts the pending decision and both game actions first', () => {
    const body = renderCareer({ decision: DECISION });
    expect(body).toContain('Game 2 needs a plan');
    expect(body).toContain('Take the scoring load');
    expect(body).toContain('Run the offense');
    expect(body).toContain('Take the assignment');
    expect(body).toContain('Choose your approach');
    expect(body).toContain('Simulate game');
    expect(body).toContain('Watch game');
    expect(body).toContain('checked');
  });

  test('midseason training rides the decision with a pick or a skip', () => {
    const body = renderCareer({ decision: { ...DECISION, development: TRAINING } });
    expect(body).toContain('Train one skill before tip-off');
    expect(body).toContain('Your game 21 · midseason session');
    expect(body).toContain('Your rotation role gets 24 minutes a game.');
    expect(body).toContain('Three-point');
    expect(body).toContain('70 → 73 · 19 room left to a 92 cap');
    expect(body).toContain('Skip training');
    expect(body).toContain('Keep every rating and OVR as they are.');
    // The approach decision and both game paths stay intact.
    expect(body).toContain('Choose your approach');
    expect(body).toContain('Simulate game');
    expect(body).toContain('Watch game');
    expect(body).toContain('Training is optional');
  });

  test('career Home shows the saved recap even when rounded OVR holds steady', () => {
    const body = renderCareer({ developmentRecap: TRAINING_RECAP });
    expect(body).toContain('In-season training · result');
    expect(body).toContain('Three-point +3');
    expect(body).toContain('78 → 78');
    expect(body).toContain('Rounded OVR held steady');
  });

  test('simulating exposes a pause control and durable progress copy', () => {
    const body = renderCareer({ busy: true, pauseRequested: true, canPause: false });
    expect(body).toContain('Pausing…');
    expect(body).toContain('Simulating your season…');
    expect(body).not.toContain('Simulate career</button>');
  });

  test('shows the committed current-season stat line with playoff split', () => {
    const body = renderCareer({
      statLine: {
        gamesPlayed: '42',
        minutesPerGame: '28.4',
        pointsPerGame: '17.6',
        reboundsPerGame: '5.2',
        assistsPerGame: '4.8',
        playoffGamesPlayed: '9',
        playoffMinutesPerGame: '30.1',
        playoffPointsPerGame: '19.4',
        playoffReboundsPerGame: '5.9',
        playoffAssistsPerGame: '5.1',
        stealsPerGame: '1.0',
        blocksPerGame: '0.5',
        playoffStealsPerGame: '0.8',
        playoffBlocksPerGame: '0.4',
        hasPlayoffs: true,
      },
    });
    expect(body).toContain('Current-season stat line');
    expect(body).toContain('This season');
    expect(body).toContain('Regular season and playoffs');
    expect(body).toContain('Regular');
    expect(body).toContain('Playoffs');
    expect(body).toContain('42');
    expect(body).toContain('28.4');
    expect(body).toContain('17.6');
    expect(body).toContain('5.2');
    expect(body).toContain('4.8');
    expect(body).toContain('30.1');
    expect(body).toContain('19.4');
  });

  test('hides the stat line before the first committed game and without playoffs', () => {
    const empty = renderCareer();
    expect(empty).not.toContain('Current-season stat line');

    const regularOnly = renderCareer({
      statLine: {
        gamesPlayed: '0',
        minutesPerGame: '—',
        pointsPerGame: '—',
        reboundsPerGame: '—',
        assistsPerGame: '—',
        playoffGamesPlayed: '0',
        playoffMinutesPerGame: '—',
        playoffPointsPerGame: '—',
        playoffReboundsPerGame: '—',
        playoffAssistsPerGame: '—',
        stealsPerGame: '1.0',
        blocksPerGame: '0.5',
        playoffStealsPerGame: '—',
        playoffBlocksPerGame: '—',
        hasPlayoffs: false,
      },
    });
    expect(regularOnly).toContain('Current-season stat line');
    expect(regularOnly).not.toContain('Regular season and playoffs');
    expect(regularOnly).not.toContain('>Playoffs</th>');
  });

  test('complete state renders the saved summary, standings, awards, and player recap', () => {
    const body = renderCareer({
      stage: 'complete',
      stageLabel: 'Season complete',
      statusLabel: 'Saved season',
      headline: SUMMARY.headline,
      description: SUMMARY.description,
      summary: SUMMARY,
      decision: null,
      nextFixture: null,
      canSimulateCareer: false,
      canNextGame: false,
    });
    expect(body).toContain('Boston Celtics win the title');
    expect(body).toContain('League MVP');
    expect(body).toContain('Final standings');
    expect(body).toContain('Eastern Conference');
    expect(body).toContain('Western Conference');
    expect(body).toContain('Regular season');
    expect(body).toContain('Playoffs');
    expect(body).toContain('58–24');
    expect(body).toContain('Reload saved season');
  });

  test('recoverable action error keeps the dashboard and offers retry', () => {
    const body = renderCareer({
      error: { message: 'The simulation worker stopped.', recoverable: true },
    });
    expect(body).toContain('The simulation worker stopped.');
    expect(body).toContain('Try again');
    expect(body).toContain('Reload saved season');
  });

  test('a pending veteran offer replaces the season action until it is signed', () => {
    const body = renderCareer(
      {},
      {
        seasonLabel: '2026-27',
        displayName: 'Malachi Rivers',
        age: 29,
        overall: 81,
        positionLabel: 'Shooting guard',
        portrait: { src: null, alt: null, initials: 'MR' },
        headline: 'Choose your next team',
        description: 'Two clubs have a roster spot and a saved offer.',
        offers: [
          {
            offerId: 'hl-fa-offer-celtics',
            team: { id: 'celtics', label: 'Boston Celtics', abbreviation: 'BOS' },
            salaryLabel: '$3.2M',
            yearsLabel: '3 years',
            roleLabel: 'Starter',
            minutesLabel: '30 min / game',
            perkLabel: null,
            selected: false,
          },
        ],
        selectedOfferId: null,
        canSign: false,
        busy: false,
        busyLabel: 'Signing the contract…',
        error: null,
      },
    );
    expect(body).toContain('Choose your next team');
    expect(body).toContain('Boston Celtics');
    expect(body).toContain('Select an offer to sign');
    expect(body).not.toContain('Simulate career</button>');
    expect(body).not.toContain('Set the summer plan');
  });
});
