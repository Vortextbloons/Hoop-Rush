import { describe, expect, test } from 'bun:test';
import {
  HOOP_LEGACY_CAREER_RULES_VERSION,
  HOOP_LEGACY_LEAGUE_SCHEMA_VERSION,
  HOOP_LEGACY_SEASON_EDITION_SCHEMA_VERSION,
  HOOP_LEGACY_UNIVERSE_SCHEMA_VERSION,
  type HoopLegacyCareer,
  type HoopLegacySeasonEdition,
  type HoopLegacyUniverse,
} from '@hoop-rush/data-contracts';
import type {
  HoopLegacyCareerRecap,
  HoopLegacyCareerSnapshot,
  HoopLegacyLeagueHistory,
  HoopLegacySeasonHistory,
  HoopLegacySeasonSnapshot,
} from '@hoop-rush/application/hoop-legacy';
import {
  hoopLegacyCareerHistoryViewOf,
  hoopLegacyOffseasonViewOf,
} from './hoop-legacy-career-history.js';

const CONTROLLED = 'p-1';

const UNIVERSE = {
  schemaVersion: HOOP_LEGACY_UNIVERSE_SCHEMA_VERSION,
  universeId: 'universe-1',
  universeKind: 'standard',
  seasonKey: '2026-27',
  seasonNumber: 2,
  revision: 90,
  nextFixtureIndex: 82,
  seed: '0123456789abcdef'.repeat(2),
  rulesVersion: 'hoop-legacy-rules-v1',
  source: {
    provider: 'nba_api',
    seasonKey: '2025-26',
    snapshotAt: '2026-06-20T00:00:00.000Z',
    rawRosterHash: 'a'.repeat(64),
    rosterVersion: 'modern-roster-v1',
    dataVersion: 'data-v1',
    ratingsVersion: 'ratings-v1',
    positionNormalizationVersion: 'positions-v1',
  },
  pinnedProfile: { eraId: '2020s', seasons: ['2025-26', '2026-27'] },
  pinnedRoster: {
    franchises: [
      { franchiseId: 'celtics', displayName: 'Boston Celtics', teamExternalId: '2' },
      { franchiseId: 'nuggets', displayName: 'Denver Nuggets', teamExternalId: '7' },
    ],
  },
  league: {
    version: HOOP_LEGACY_LEAGUE_SCHEMA_VERSION,
    teams: [
      {
        franchiseId: 'celtics',
        roster: [
          {
            player: {
              playerId: CONTROLLED,
              displayName: 'Malachi Rivers',
              positions: ['SG'],
              heightInches: 76,
              weightLbs: 195,
              ratings: {},
              tendencies: {},
              overall: 81,
            },
            personId: 'person-1',
            age: 22,
            contract: { yearsRemaining: 1, annualSalary: 4_000_000 },
            potentialOverall: 88,
            availability: null,
            development: { bankedPoints: 4, plan: null },
          },
        ],
      },
      { franchiseId: 'nuggets', roster: [] },
    ],
    freeAgents: [],
  },
} as unknown as HoopLegacyUniverse;

const CAREER = {
  careerId: 'career-1',
  controlledPlayerId: CONTROLLED,
  controlledPersonId: 'person-1',
  controlledPlayerVersionId: 'pv-1',
  draftId: 'draft-1',
  status: 'active',
  placement: { kind: 'drafted', pick: 12, round: 1, franchiseId: 'celtics' },
  role: { assignment: 'rotation', minutesPerGame: 24 },
  pendingOffers: [],
  rulesVersion: HOOP_LEGACY_CAREER_RULES_VERSION,
  startedAtIso: '2026-06-20T00:00:00.000Z',
} as unknown as HoopLegacyCareer;

const SEASON = {
  universe: UNIVERSE,
  checkpoint: {} as HoopLegacySeasonSnapshot['checkpoint'],
  stage: 'complete',
  pendingDecision: null,
  nextFixture: null,
  regularSeasonGamesPlayed: 82,
  playoffGamesPlayed: 6,
  summaryId: 'summary-1',
  health: {},
} as HoopLegacySeasonSnapshot;

function snapshotOf(career: HoopLegacyCareer | null): HoopLegacyCareerSnapshot {
  return {
    universe: UNIVERSE,
    career,
    draft: null,
    pendingSigning: null,
    pendingFreeAgency: null,
  };
}

const EDITION = {
  schemaVersion: HOOP_LEGACY_SEASON_EDITION_SCHEMA_VERSION,
  editionId: 'edition-1',
  universeId: 'universe-1',
  seasonKey: '2025-26',
  seasonNumber: 1,
  nextSeasonKey: '2026-27',
  completedAtIso: '2026-06-28T00:00:00.000Z',
  summaryId: 'summary-1',
  championFranchiseId: 'celtics',
  runnerUpFranchiseId: 'nuggets',
  editions: [
    {
      seasonKey: '2025-26',
      franchiseId: 'celtics',
      playerId: CONTROLLED,
      personId: 'person-1',
      age: 21,
      overall: 79,
      ratings: {},
      regularSeason: {
        gamesPlayed: 82,
        gamesStarted: 12,
        seconds: 118_080,
        points: 1_476,
        rebounds: 328,
        offRebounds: 60,
        defRebounds: 268,
        assists: 402,
        steals: 72,
        blocks: 20,
        turnovers: 150,
        fouls: 160,
        fgm: 520,
        fga: 1_120,
        tpm: 160,
        tpa: 420,
        ftm: 276,
        fta: 320,
      },
      playoffs: {
        gamesPlayed: 6,
        gamesStarted: 0,
        seconds: 7_200,
        points: 96,
        rebounds: 20,
        offRebounds: 4,
        defRebounds: 16,
        assists: 30,
        steals: 5,
        blocks: 1,
        turnovers: 10,
        fouls: 12,
        fgm: 34,
        fga: 78,
        tpm: 10,
        tpa: 28,
        ftm: 18,
        fta: 22,
      },
    },
  ],
  moves: [],
  rookies: [],
  retirements: [],
  freeAgentIds: [],
} as unknown as HoopLegacySeasonEdition;

const PLAYER_EDITION = EDITION.editions[0];
if (PLAYER_EDITION === undefined) throw new Error('missing player edition');

const RECAP: HoopLegacyCareerRecap = {
  career: CAREER,
  seasons: [
    {
      edition: EDITION,
      player: PLAYER_EDITION,
    },
  ],
};

const LEAGUE_HISTORY: HoopLegacyLeagueHistory = {
  universe: UNIVERSE,
  editions: [EDITION],
};

function gameFacts(overrides: Record<string, unknown> = {}) {
  return {
    fixtureId: 'fixture-1',
    scheduleOrder: 0,
    seasonKey: '2025-26',
    homeFranchiseId: 'celtics',
    awayFranchiseId: 'nuggets',
    winnerFranchiseId: 'celtics',
    homePoints: 112,
    awayPoints: 104,
    overtimePeriods: 0,
    outcome: 'played',
    forfeitFranchiseIds: [],
    ...overrides,
  };
}

const SEASON_HISTORY = {
  seasonKey: '2025-26',
  edition: EDITION,
  summary: null,
  games: [gameFacts(), gameFacts({ fixtureId: 'fixture-2' })],
} as unknown as HoopLegacySeasonHistory;

describe('hoopLegacyOffseasonViewOf', () => {
  test('exposes training, contract, and voluntary retirement for an active career', () => {
    const view = hoopLegacyOffseasonViewOf({
      universe: UNIVERSE,
      careerSnapshot: snapshotOf(CAREER),
      season: SEASON,
      manifest: null,
      selectedFocus: 'shooting',
      upgradeFocus: 'shooting',
      upgradePoints: 3,
      plans: null,
      contractChoice: 'test-free-agency',
      voluntaryRetirement: true,
      busy: false,
      error: null,
    });
    expect(view?.training?.bankedPoints).toBe(4);
    expect(view?.training?.maxUpgradePoints).toBe(4);
    expect(view?.training?.selectedFocus).toBe('shooting');
    expect(view?.contract?.selected).toBe('test-free-agency');
    expect(view?.retirementRequested).toBe(true);
    expect(view?.actionLabel).toBe('Retire and start next season');
  });

  test('turns free agency into an explicit no-signing warning', () => {
    const freeAgent = {
      ...CAREER,
      status: 'free-agent',
      placement: null,
      role: null,
    } as HoopLegacyCareer;
    const view = hoopLegacyOffseasonViewOf({
      universe: UNIVERSE,
      careerSnapshot: snapshotOf(freeAgent),
      season: SEASON,
      manifest: null,
      selectedFocus: null,
      upgradeFocus: null,
      upgradePoints: 0,
      plans: null,
      contractChoice: null,
      voluntaryRetirement: false,
      busy: false,
      error: null,
    });
    expect(view?.status).toBe('free-agent');
    expect(view?.training).toBeNull();
    expect(view?.contract).toBeNull();
    expect(view?.actionLabel).toBe('Continue league');
    expect(view?.statusDetail).toContain('saved veteran offers');
  });
});

describe('hoopLegacyCareerHistoryViewOf', () => {
  test('renders career seasons, champions, and a selected season with a forfeit', () => {
    const view = hoopLegacyCareerHistoryViewOf({
      universe: UNIVERSE,
      careerSnapshot: snapshotOf(CAREER),
      careerRecap: RECAP,
      leagueHistory: LEAGUE_HISTORY,
      seasonHistory: {
        ...SEASON_HISTORY,
        games: [
          gameFacts(),
          gameFacts({
            fixtureId: 'fixture-2',
            outcome: 'forfeit',
            forfeitFranchiseIds: ['nuggets'],
            homePoints: 2,
            awayPoints: 0,
          }),
        ],
      } as unknown as HoopLegacySeasonHistory,
      selectedSeasonKey: '2025-26',
      manifest: null,
      busy: false,
      error: null,
    });
    expect(view?.seasons[0]?.team.label).toBe('Boston Celtics');
    expect(view?.seasons[0]?.age).toBe(21);
    expect(view?.seasons[0]?.overall).toBe(79);
    expect(view?.seasons[0]?.isChampion).toBe(true);
    expect(view?.champions[0]?.champion.label).toBe('Boston Celtics');
    expect(view?.selectedSeason?.games[1]?.isForfeit).toBe(true);
    expect(view?.selectedSeason?.games[1]?.forfeitLabel).toContain('Denver Nuggets forfeited 2–0');
    expect(view?.careerTotalsLabel).toContain('1,476 pts');
  });

  test('stays empty without saved history', () => {
    expect(
      hoopLegacyCareerHistoryViewOf({
        universe: UNIVERSE,
        careerSnapshot: snapshotOf(CAREER),
        careerRecap: null,
        leagueHistory: null,
        seasonHistory: null,
        selectedSeasonKey: null,
        manifest: null,
        busy: false,
        error: null,
      }),
    ).toBeNull();
  });
});
