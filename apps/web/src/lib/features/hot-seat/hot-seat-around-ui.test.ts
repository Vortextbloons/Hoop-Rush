import { describe, expect, test } from 'bun:test';
import type { HotSeatState, WireFeed } from '@hoop-rush/data-contracts';
import { render } from 'svelte/server';
import HotSeatAroundLeague from './HotSeatAroundLeague.svelte';
import type { HotSeatController } from './hot-seat-controller.svelte.js';

function buildRun(): HotSeatState {
  return {
    schemaVersion: 1,
    runId: 'run-around-ui',
    runSeed: '0123456789abcdef0123456789abcdef',
    status: 'active',
    createdAtIso: '2012-01-01T00:00:00.000Z',
    updatedAtIso: '2012-01-01T00:00:00.000Z',
    seasonYear: 2012,
    seasonKey: '2012-13',
    phase: 'regular-season',
    revision: 0,
    userTeamId: 'thunder',
    header: {
      clockYears: 4,
      startedSeasonYear: 2012,
      tradeDeadlineSlot: 52,
      scenarioId: 'okc-2012',
      ownerMandate: {
        kind: 'win-titles',
        label: 'Win 2 Championships',
        description: 'Raise two banners.',
        targetWins: null,
        targetPlayoffs: null,
        targetTitles: 2,
        targetSeriesWins: null,
      },
      stretchBadge: null,
      stretchBadges: [],
    },
    teams: [
      {
        teamId: 'thunder',
        displayName: 'Oklahoma City Thunder',
        abbreviation: 'OKC',
        conference: 'west',
        gmPersonality: 'balanced',
      },
      {
        teamId: 'celtics',
        displayName: 'Boston Celtics',
        abbreviation: 'BOS',
        conference: 'east',
        gmPersonality: 'balanced',
      },
    ],
    players: [],
    draftAssets: [],
    gmLedger: [],
    coaching: {},
    season: { completedRegularSlots: 0, games: [], playerStats: [], health: {} },
    playoffs: null,
    draft: null,
    offseason: null,
    progression: null,
    history: [
      {
        seasonKey: '2011-12',
        seasonYear: 2012,
        userRegularWins: 47,
        userRegularLosses: 35,
        userPlayoffFinish: 'conference-finals',
        standings: [],
        playoffs: null,
        awards: [],
        leaders: [],
        retirements: [],
      },
    ],
    seatAssessments: [],
    frozenOutcome: null,
    patienceEvents: [],
    leagueTransactions: [],
    injuryEvents: [],
  } as unknown as HotSeatState;
}

const feed: WireFeed = {
  schemaVersion: 1,
  era: 'modern',
  source: 'template',
  model: null,
  posts: [
    {
      persona: 'insider',
      era: 'modern',
      sparkId: 'spark-1',
      playerName: 'Kevin Durant',
      teamName: 'Oklahoma City Thunder',
      headline: 'Thunder monitoring the market for wing help',
      body: 'Rival executives expect Oklahoma City to be active before the deadline.',
    },
    {
      persona: 'hot-take',
      era: 'modern',
      sparkId: 'spark-2',
      playerName: null,
      teamName: 'Boston Celtics',
      headline: 'Celtics are the team nobody wants to see in May',
      body: 'The defense is real and the bench is finally healthy. #LeagueCheck',
    },
  ],
};

describe('Around the League tab UI', () => {
  test('renders the social header, wire feed, rumor mill, and follow list', () => {
    const controller = {
      wireFeed: feed,
      queryLoading: {},
      queryErrors: {},
      ensureWire: () => Promise.resolve(),
      setWireOpen: () => undefined,
      setTab: () => undefined,
    } as unknown as HotSeatController;
    const { body } = render(HotSeatAroundLeague, {
      props: { controller, run: buildRun() },
    });
    expect(body).toContain('Around the League');
    expect(body).toContain('Scores, moves, and the loudest timeline');
    expect(body).toContain('Hoop Wire');
    expect(body).toContain('Say it for the timeline');
    expect(body).toContain('League rumors');
    expect(body).toContain('Latest scores');
    expect(body).toContain('Trending now');
    expect(body).toContain('Who to follow');
    expect(body).toContain('Front Office Wire');
    expect(body).toContain('@FrontOfficeWire');
    expect(body).toContain('hs-wa-art');
    expect(body).toContain('No games in the books yet');
  });
});
