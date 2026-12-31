import { describe, expect, test } from 'bun:test';
import type { HotSeatState } from '@hoop-rush/data-contracts';
import {
  captureHotSeatSeasonDiagnostic,
  createHotSeatDiagnosticsCollector,
} from './lab-franchise-universe-diagnostics.ts';

type PlayerOverrides = {
  playerId: string;
  teamId: string;
  ovr: number;
  salaryDollars?: number;
  yearsRemaining?: number;
  signedSeasonKey?: string;
  rookieScale?: boolean;
  starPatience?: number;
  isRookie?: boolean;
  draftYear?: number | null;
};

function player(overrides: PlayerOverrides) {
  return {
    playerId: overrides.playerId,
    displayName: overrides.playerId,
    teamId: overrides.teamId,
    summaryRatings: {
      overallRating: overrides.ovr,
      offenseRating: overrides.ovr,
      defenseRating: overrides.ovr,
    },
    starPatience: overrides.starPatience ?? 80,
    isRookie: overrides.isRookie ?? false,
    draftYear: overrides.draftYear ?? null,
    contract: {
      salaryDollars: overrides.salaryDollars ?? 10_000_000,
      yearsRemaining: overrides.yearsRemaining ?? 3,
      optionType: 'none',
      rookieScale: overrides.rookieScale ?? false,
      birdRights: false,
      signedSeasonKey: overrides.signedSeasonKey ?? '2012-13',
    },
  };
}

function stateWith(players: ReturnType<typeof player>[], seasonYear = 2012): HotSeatState {
  const seasonKey = `${String(seasonYear)}-${String((seasonYear + 1) % 100).padStart(2, '0')}`;
  return {
    runSeed: '0123456789abcdef0123456789abcdef',
    userTeamId: 'thunder',
    seasonYear,
    seasonKey,
    phase: 'regular-season',
    status: 'active',
    header: {
      clockYears: 4,
      startedSeasonYear: 2012,
      tradeDeadlineSlot: 52,
      ownerMandate: {
        kind: 'win-total',
        label: 'Win 168 Games',
        description: 'Stack wins.',
        targetWins: 168,
        targetPlayoffs: null,
      },
      stretchBadge: null,
    },
    teams: [
      {
        teamId: 'thunder',
        displayName: 'Thunder',
        abbreviation: 'OKC',
        conference: 'west',
        gmPersonality: 'balanced',
      },
      {
        teamId: 'sixers',
        displayName: 'Sixers',
        abbreviation: 'PHI',
        conference: 'east',
        gmPersonality: 'balanced',
      },
    ],
    players,
    gmLedger: [],
    patienceEvents: [],
    leagueTransactions: [],
    history: [],
    season: { completedRegularSlots: 82, games: [], playerStats: [], health: {} },
  } as unknown as HotSeatState;
}

const basePlayers = (): ReturnType<typeof player>[] => [
  player({
    playerId: 'star',
    teamId: 'thunder',
    ovr: 92,
    salaryDollars: 40_000_000,
    yearsRemaining: 2,
    starPatience: 15,
  }),
  player({
    playerId: 'rookie',
    teamId: 'thunder',
    ovr: 74,
    yearsRemaining: 4,
    rookieScale: true,
    isRookie: true,
    draftYear: 2013,
    signedSeasonKey: '2013-14',
  }),
  player({ playerId: 'bench', teamId: 'sixers', ovr: 68, yearsRemaining: 1 }),
];

describe('lab hot seat diagnostics capture', () => {
  test('summarizes roster, OVR, payroll tier, stars, and rookie minutes deterministically', () => {
    const state = stateWith(basePlayers(), 2013);
    state.season.playerStats = [
      { playerId: 'rookie', teamId: 'thunder', gamesPlayed: 40, seconds: 40 * 24 * 60 },
    ] as HotSeatState['season']['playerStats'];
    const first = captureHotSeatSeasonDiagnostic(state, 'season-end');
    const second = captureHotSeatSeasonDiagnostic(state, 'season-end');
    expect(second).toEqual(first);
    expect(first.playerCount).toBe(3);
    expect(first.rosterSizes).toMatchObject({ min: 1, max: 2, teamsBelowMin: 2 });
    expect(first.ovr.mean).toBeCloseTo((92 + 74 + 68) / 3, 1);
    expect(first.ovr.ge80).toBe(1);
    expect(first.stars).toMatchObject({ count: 1, tradeDemand: 1 });
    expect(first.rookies).toMatchObject({
      count: 1,
      meanMinutesPerGame: 24,
      playedCount: 1,
      userTeamCount: 1,
    });
    expect(String(first.userTeam.teamId)).toBe('thunder');
    expect(first.userTeam.payrollTier).toBe('under-cap');
    expect(first.teams.map((team) => String(team.teamId))).toEqual(['sixers', 'thunder']);
    expect(first.anomalies).toContain('roster-below-min');
  });

  test('collector flags contract countdown anomalies and tracks rookie development', () => {
    const collector = createHotSeatDiagnosticsCollector();
    const y1 = stateWith(
      [
        player({ playerId: 'stalled', teamId: 'thunder', ovr: 80, yearsRemaining: 3 }),
        player({ playerId: 'skipped', teamId: 'thunder', ovr: 80, yearsRemaining: 4 }),
        player({ playerId: 'grown', teamId: 'thunder', ovr: 80, yearsRemaining: 2 }),
        player({
          playerId: 'rookie',
          teamId: 'thunder',
          ovr: 74,
          yearsRemaining: 4,
          rookieScale: true,
          isRookie: true,
          draftYear: 2013,
          signedSeasonKey: '2013-14',
        }),
      ],
      2013,
    );
    collector.record(y1, 'season-start');

    const y2 = stateWith(
      [
        player({ playerId: 'stalled', teamId: 'thunder', ovr: 81, yearsRemaining: 3 }),
        player({ playerId: 'skipped', teamId: 'sixers', ovr: 81, yearsRemaining: 1 }),
        player({ playerId: 'grown', teamId: 'thunder', ovr: 81, yearsRemaining: 3 }),
        player({
          playerId: 'future',
          teamId: 'sixers',
          ovr: 70,
          yearsRemaining: 5,
          rookieScale: true,
          signedSeasonKey: '2016-17',
        }),
        player({
          playerId: 'rookie',
          teamId: 'thunder',
          ovr: 79,
          yearsRemaining: 3,
          rookieScale: true,
          isRookie: false,
          draftYear: 2013,
          signedSeasonKey: '2013-14',
        }),
      ],
      2014,
    );
    y2.season.playerStats = [
      { playerId: 'rookie', teamId: 'thunder', gamesPlayed: 60, seconds: 60 * 30 * 60 },
    ] as HotSeatState['season']['playerStats'];
    collector.record(y2, 'season-start');
    collector.record(y2, 'season-end');

    const kinds = collector.contractAnomalies.map(
      (anomaly) => `${anomaly.playerId}:${anomaly.kind}`,
    );
    expect(kinds).toContain('stalled:countdown-stalled');
    expect(kinds).toContain('skipped:countdown-skipped');
    expect(kinds).toContain('grown:countdown-increased');
    expect(kinds).toContain('future:future-signed-contract');
    expect(kinds).toContain('future:rookie-scale-too-long');

    const diagnostics = collector.build(y2, {
      grade: 'B',
      score: 70,
      mandateMet: true,
      headline: 'B — Mandate Met',
      summary: 'summary',
      receipts: [],
    });
    expect(diagnostics.seasons).toHaveLength(3);
    expect(diagnostics.rookieCohorts).toHaveLength(1);
    expect(diagnostics.rookieCohorts[0]).toMatchObject({
      draftYear: 2013,
      playerCount: 1,
      meanFirstOvr: 74,
      meanLatestOvr: 79,
      meanOvrDelta: 5,
      meanLatestMinutesPerGame: 30,
    });
    expect(diagnostics.summary.contractAnomalyCount).toBe(collector.contractAnomalies.length);
    expect(diagnostics.summary.grade).toBe('B');
  });

  test('repeated capture of the same season does not double-count snapshots', () => {
    const collector = createHotSeatDiagnosticsCollector();
    const state = stateWith(basePlayers(), 2013);
    collector.record(state, 'season-start');
    collector.record(state, 'season-start');
    expect(collector.snapshots).toHaveLength(1);
  });

  test('season-end at playoff finish attributes rookies, minutes, and core before draft churn', () => {
    const collector = createHotSeatDiagnosticsCollector({ corePlayerNames: ['star'] });
    const finish = stateWith(
      [
        player({ playerId: 'star', teamId: 'thunder', ovr: 92, starPatience: 90 }),
        player({
          playerId: 'rookie',
          teamId: 'thunder',
          ovr: 74,
          yearsRemaining: 4,
          rookieScale: true,
          isRookie: true,
          draftYear: 2013,
          signedSeasonKey: '2013-14',
        }),
      ],
      2013,
    );
    finish.season.playerStats = [
      { playerId: 'rookie', teamId: 'thunder', gamesPlayed: 50, seconds: 50 * 20 * 60 },
    ] as HotSeatState['season']['playerStats'];
    const endSnapshot = collector.record(finish, 'season-end');
    expect(endSnapshot.playerCount).toBe(2);
    expect(endSnapshot.rookies.meanMinutesPerGame).toBe(20);
    expect(endSnapshot.core).toEqual({ tracked: 1, retainedOnUserTeam: 1, departedNames: [] });

    const afterDraft = stateWith(
      [
        player({ playerId: 'star', teamId: 'sixers', ovr: 92, starPatience: 90 }),
        player({
          playerId: 'rookie',
          teamId: 'thunder',
          ovr: 76,
          yearsRemaining: 3,
          rookieScale: true,
          draftYear: 2013,
          signedSeasonKey: '2013-14',
        }),
        player({
          playerId: 'newpick',
          teamId: 'thunder',
          ovr: 66,
          yearsRemaining: 4,
          rookieScale: true,
          isRookie: true,
          draftYear: 2014,
          signedSeasonKey: '2014-15',
        }),
      ],
      2014,
    );
    collector.record(afterDraft, 'season-start');

    const again = collector.record(finish, 'season-end');
    expect(again).toBe(endSnapshot);
    const diagnostics = collector.build(afterDraft, {
      grade: 'B',
      score: 70,
      mandateMet: true,
      headline: 'B — Mandate Met',
      summary: 'summary',
      receipts: [],
    });
    const end = diagnostics.seasons.find(
      (season) => season.seasonKey === '2013-14' && season.capture === 'season-end',
    );
    expect(end?.playerCount).toBe(2);
    expect(end?.rookies.meanMinutesPerGame).toBe(20);
    const cohorts = diagnostics.rookieCohorts.map((cohort) => cohort.draftYear);
    expect(cohorts).toContain(2013);
    expect(cohorts).toContain(2014);
    expect(
      String(diagnostics.rookieCohorts.find((cohort) => cohort.draftYear === 2014)?.firstSeasonKey),
    ).toBe('2014-15');
    expect(diagnostics.summary.coreRetention).toMatchObject({
      tracked: 1,
      retainedAtLastCapture: 1,
    });
    const lastStart = diagnostics.seasons.at(-1);
    expect(lastStart?.core.departedNames).toEqual(['star']);
  });

  test('accumulated demand and AI counts survive rolling retention; final season is explicitly unevaluated', () => {
    const makeEvent = (eventId: string, kind: 'trade-demand' | 'extension-refusal') => ({
      eventId,
      kind,
      playerId: 'star',
      playerName: 'star',
      teamId: 'thunder',
      teamName: 'Thunder',
      seasonYear: 2012,
      patience: 10,
      previousPatience: 40,
      band: kind === 'trade-demand' ? 'trade-demand' : 'extension-refusal',
      previousBand: 'restless',
      summary: 'event',
      facts: {},
    });
    const collector = createHotSeatDiagnosticsCollector();
    const y1Start = stateWith(basePlayers(), 2012);
    collector.record(y1Start, 'season-start');
    collector.record(stateWith(basePlayers(), 2012), 'season-end');

    const y2Start = stateWith(basePlayers(), 2013);
    y2Start.patienceEvents = [
      makeEvent('e1', 'trade-demand'),
      makeEvent('e2', 'trade-demand'),
      makeEvent('e3', 'extension-refusal'),
    ] as HotSeatState['patienceEvents'];
    y2Start.leagueTransactions = [
      { transactionId: 'tx1', seasonKey: '2012-13', kind: 'ai-trade' },
    ] as HotSeatState['leagueTransactions'];
    collector.record(y2Start, 'season-start');
    collector.record(y2Start, 'season-start');
    collector.record(stateWith(basePlayers(), 2013), 'season-end');

    const rolledOff = stateWith(basePlayers(), 2013);
    rolledOff.patienceEvents = [];
    rolledOff.leagueTransactions = [];
    (rolledOff as { status: string }).status = 'completed';
    const diagnostics = collector.build(rolledOff, {
      grade: 'B',
      score: 70,
      mandateMet: false,
      headline: 'B — Mandate Missed',
      summary: 'summary',
      receipts: [],
    });

    const firstEnd = diagnostics.seasons.find(
      (season) => season.seasonKey === '2012-13' && season.capture === 'season-end',
    );
    expect(firstEnd?.patienceEvents).toEqual({
      tradeDemandInSeason: 2,
      extensionRefusalInSeason: 1,
      tradeDemandCumulative: 2,
      evaluated: true,
    });
    expect(firstEnd?.aiTrades).toEqual({ inSeason: 1, cumulative: 1 });
    const finalEnd = diagnostics.seasons.find(
      (season) => season.seasonKey === '2013-14' && season.capture === 'season-end',
    );
    expect(finalEnd?.patienceEvents.tradeDemandInSeason).toBe(0);
    expect(finalEnd?.patienceEvents.evaluated).toBe(false);
    expect(diagnostics.summary.demandEventsTotal).toBe(2);
    expect(diagnostics.summary.aiTradesTotal).toBe(1);
    expect(diagnostics.summary.unevaluatedSeasonKeys.map(String)).toEqual(['2013-14']);
    expect(diagnostics.summary.runStatus).toBe('completed');

    const afterSummer = stateWith(basePlayers(), 2013);
    (afterSummer as { phase: string }).phase = 'next-season-setup';
    collector.record(afterSummer, 'season-end');
    const evaluated = collector.build(rolledOff, {
      grade: 'B',
      score: 70,
      mandateMet: false,
      headline: 'B — Mandate Missed',
      summary: 'summary',
      receipts: [],
    });
    expect(evaluated.summary.unevaluatedSeasonKeys).toEqual([]);
    expect(
      evaluated.seasons.find(
        (season) => season.seasonKey === '2013-14' && season.capture === 'season-end',
      )?.patienceEvents.evaluated,
    ).toBe(true);
  });

  test('terminal fired capture is retained and summary distinguishes events, bands, units, and goal', () => {
    const collector = createHotSeatDiagnosticsCollector({ corePlayerNames: ['star'] });
    const state = stateWith(basePlayers(), 2013);
    state.season.playerStats = [
      { playerId: 'rookie', teamId: 'thunder', gamesPlayed: 40, seconds: 40 * 24 * 60 },
    ] as HotSeatState['season']['playerStats'];
    state.patienceEvents = [
      {
        eventId: 'e1',
        kind: 'trade-demand',
        playerId: 'star',
        playerName: 'star',
        teamId: 'thunder',
        teamName: 'Thunder',
        seasonYear: 2013,
        patience: 10,
        previousPatience: 40,
        band: 'trade-demand',
        previousBand: 'extension-refusal',
        summary: 'demand',
        facts: {},
      },
    ] as HotSeatState['patienceEvents'];
    state.leagueTransactions = [
      { transactionId: 't1', seasonKey: '2013-14', kind: 'ai-trade' },
      { transactionId: 't2', seasonKey: '2013-14', kind: 'ai-trade' },
    ] as HotSeatState['leagueTransactions'];
    (state as { status: string }).status = 'fired';
    collector.record(state, 'season-end');
    collector.record(state, 'season-end');

    const diagnostics = collector.build(
      state,
      {
        grade: 'F',
        score: 10,
        mandateMet: false,
        headline: 'F — Mandate Missed',
        summary: 'summary',
        receipts: [],
      },
      { goalLabel: '2 championships' },
    );
    expect(diagnostics.seasons).toHaveLength(1);
    expect(diagnostics.seasons[0]?.capture).toBe('season-end');
    expect(diagnostics.summary.runStatus).toBe('fired');
    expect(diagnostics.summary.salaryUnits).toBe('simulation-dollars');
    expect(diagnostics.summary.goalLabel).toBe('2 championships');
    expect(diagnostics.summary.demandEventsTotal).toBe(1);
    expect(diagnostics.summary.aiTradesTotal).toBe(2);
    expect(diagnostics.seasons[0]?.patienceEvents.tradeDemandInSeason).toBe(1);
    expect(diagnostics.seasons[0]?.aiTrades.inSeason).toBe(2);
    // The star's snapshot patience is 15 (trade-demand band); the event count is separate evidence.
    expect(diagnostics.seasons[0]?.stars.tradeDemand).toBe(1);
    expect(diagnostics.summary.coreRetention?.tracked).toBe(1);
  });
});
