import { describe, expect, test } from 'bun:test';
import type { UniverseCareerStatLine, UniverseScoutReport } from '@hoop-rush/data-contracts';
import { buildTestLeague } from './universe-test-league.ts';
import { normalizeSearchText, searchUniversePlayers, searchUniverseTeams } from './universe-search.ts';
import { filterLeagueDirectory, leagueDirectoryRows } from './universe-league-players.ts';
import { buildFranchiseLegends, buildRecordChases, buildUniverseCareerLeaders } from './universe-record-watch.ts';
import { buildUniverseRecordBookView } from './universe-record-book.ts';
import { contextualScoutLinesOf } from './universe-draft-presenter.ts';
import { controllerTabForShellTab, offseasonSectionLabelForPhase, shellTabForControllerTab } from './entry/universe-shell.ts';
import { loadLocalWirePosts, saveLocalWirePosts } from './universe-wire-interactions.ts';

function blankLine(overrides: Partial<UniverseCareerStatLine> = {}): UniverseCareerStatLine {
  return {
    gamesPlayed: 0,
    starts: 0,
    seconds: 0,
    points: 0,
    rebounds: 0,
    offRebounds: 0,
    assists: 0,
    steals: 0,
    blocks: 0,
    turnovers: 0,
    fouls: 0,
    fgm: 0,
    fga: 0,
    tpm: 0,
    tpa: 0,
    ftm: 0,
    fta: 0,
    ...overrides,
  };
}

describe('league search', () => {
  test('accent-insensitive partial names find players', () => {
    const run = buildTestLeague();
    const target = run.players[0]!;
    target.displayName = 'Nikola Jokić';
    expect(normalizeSearchText('Jokić')).toBe('jokic');
    const hits = searchUniversePlayers(run, 'jokic');
    expect(hits[0]?.kind).toBe('player');
    expect(hits.some((hit) => hit.kind === 'player' && hit.player.playerId === target.playerId)).toBe(true);
  });

  test('team abbreviations resolve to teams and their players', () => {
    const run = buildTestLeague();
    const teams = searchUniverseTeams(run, 'T1');
    expect(String(teams[0]?.team.teamId)).toBe('team-01');
    const hits = searchUniversePlayers(run, 'T1');
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.every((hit) => hit.kind !== 'player' || hit.player.teamId === 'team-01')).toBe(true);
  });

  test('blank queries return nothing', () => {
    const run = buildTestLeague();
    expect(searchUniversePlayers(run, '   ')).toEqual([]);
    expect(searchUniverseTeams(run, '')).toEqual([]);
  });
});

describe('league directory', () => {
  test('former-player preset uses folded seasons and career events', () => {
    const run = buildTestLeague();
    const former = run.players.find((player) => player.teamId === 'team-01')!;
    former.careerTotals = {
      regular: blankLine({ gamesPlayed: 82, points: 1200 }),
      playoffs: blankLine(),
      championships: 0,
      seasons: [
        { seasonKey: '2025-26', teamId: run.userTeamId, regular: blankLine({ gamesPlayed: 82, points: 1200 }), playoffs: blankLine() },
      ],
      honors: [],
      lastFoldedSeasonKey: '2025-26',
    };
    const rows = leagueDirectoryRows(run);
    expect(rows.find((row) => row.player.playerId === former.playerId)?.formerUserTeam).toBe(true);
    const filtered = filterLeagueDirectory(rows, {
      query: '',
      teamId: null,
      position: null,
      freeAgentsOnly: false,
      rookiesOnly: false,
      injuredOnly: false,
      preset: 'former-players',
    });
    expect(filtered.map((row) => row.player.playerId)).toEqual([former.playerId]);
  });

  test('trade-block preset follows open rumors', () => {
    const run = buildTestLeague();
    const target = run.players.find((player) => player.teamId === 'team-02')!;
    run.tradeRumors = [
      {
        rumorId: 'rumor-1',
        playerId: target.playerId,
        playerName: target.displayName,
        teamId: target.teamId,
        teamName: 'Team 2',
        partnerTeamId: null,
        partnerTeamName: null,
        thirdTeamId: null,
        thirdTeamName: null,
        headline: 'Teams calling',
        detail: 'Calls are being made.',
        confidence: 70,
        kind: 'quiet-feeler',
        proposal: null,
        marketWindow: 'quiet-early',
        status: 'open',
        slot: 10,
        resolveSlot: null,
        seasonKey: run.seasonKey,
      },
    ];
    const rows = leagueDirectoryRows(run);
    expect(rows.find((row) => row.player.playerId === target.playerId)?.onTradeBlock).toBe(true);
  });
});

describe('career leaders and record chases', () => {
  test('retired players stay on the board; user chases carry a games estimate', () => {
    const run = buildTestLeague();
    const leader = run.players.find((player) => player.teamId === 'team-01')!;
    const chaser = run.players.find((player) => player.teamId === run.userTeamId)!;
    leader.careerTotals = {
      regular: blankLine({ gamesPlayed: 900, points: 20000 }),
      playoffs: blankLine(),
      championships: 2,
      seasons: [],
      honors: [],
      lastFoldedSeasonKey: run.seasonKey,
    };
    chaser.careerTotals = {
      regular: blankLine({ gamesPlayed: 800, points: 19400 }),
      playoffs: blankLine(),
      championships: 0,
      seasons: [],
      honors: [],
      lastFoldedSeasonKey: '2025-26',
    };
    // Current-season scoring at 20 PPG feeds the estimate without folding.
    run.season.playerStats = [
      {
        playerId: chaser.playerId,
        teamId: chaser.teamId,
        gamesPlayed: 25,
        starts: 25,
        seconds: 25 * 30 * 60,
        points: 500,
        rebounds: 100,
        offRebounds: 20,
        assists: 100,
        steals: 25,
        blocks: 10,
        turnovers: 50,
        fouls: 50,
        fgm: 180,
        fga: 360,
        tpm: 40,
        tpa: 100,
        ftm: 100,
        fta: 120,
      },
    ];
    run.retiredPlayers = [
      {
        playerId: leader.playerId,
        displayName: 'Retired Legend',
        teamId: 'team-03',
        overall: 97,
        age: 41,
        positionLabel: 'SF',
        retiredSeasonKey: '2025-26',
        careerTotals: {
          regular: blankLine({ gamesPlayed: 1000, points: 21000 }),
          playoffs: blankLine(),
          championships: 3,
          seasons: [],
          honors: [],
        },
      } as never,
    ];

    const leaders = buildUniverseCareerLeaders(run);
    expect(leaders.points[0]?.displayName).toBe('Retired Legend');
    expect(leaders.points[0]?.isRetired).toBe(true);

    const chases = buildRecordChases(run, leaders);
    const userChase = chases.find((chase) => chase.playerId === chaser.playerId);
    expect(userChase).toBeDefined();
    // 21000 - (19400 + 500 current) = 100 points at 20 PPG ≈ 5 games.
    expect(userChase?.gap).toBe(100);
    expect(userChase?.gamesEstimate).toBe(5);
    expect(userChase?.isUserPlayer).toBe(true);
  });
});

describe('shell mapping', () => {
  test('legacy tabs land on new destinations', () => {
    expect(shellTabForControllerTab('team')).toBe('roster');
    expect(shellTabForControllerTab('office')).toBe('front-office');
    expect(shellTabForControllerTab('awards')).toBe('history');
    expect(shellTabForControllerTab('around')).toBe('league');
    expect(shellTabForControllerTab('wire')).toBe('wire');
    expect(controllerTabForShellTab('stats')).toBe('stats');
    expect(controllerTabForShellTab('trades')).toBe('trades');
    expect(controllerTabForShellTab('wire')).toBe('wire');
  });

  test('contextual offseason labels name the activity', () => {
    expect(offseasonSectionLabelForPhase('lottery-and-draft')).toBe('Draft');
    expect(offseasonSectionLabelForPhase('options-extensions-fa')).toBe('Free agency');
    expect(offseasonSectionLabelForPhase('regular-season')).toBe('Offseason');
  });
});

describe('contextual scouting lines', () => {
  test('strength/weakness combos read as basketball sentences; unscouted stays broad', () => {
    const base = {
      prospectId: 'prospect-1',
      archetypeDetail: 'Wing',
      originLabel: 'College',
      bodyType: 'balanced',
      wingspanInches: 80,
      combine: {
        verticalInches: null,
        laneAgilitySeconds: null,
        threeQuarterSprintSeconds: null,
        benchPressReps: null,
        wingspanInches: null,
        standingReachInches: null,
      },
      combineConfidence: 'reported',
      workEthicTier: 'steady',
      workEthicScore: 70,
      characterTier: 'professional',
      characterScore: 70,
      coachabilityScore: 70,
      competitivenessScore: 70,
      injuryHistoryTier: 'clean',
      injuryHistoryNote: 'Clean',
      injuryGamesMissed: 0,
      traits: [],
    } as unknown as UniverseScoutReport;
    const advanced: UniverseScoutReport = {
      ...base,
      scoutingLevel: 'full-workout',
      strengths: ['Speed in transition'],
      weaknesses: ['Finishing at the rim'],
      swingSkill: 'Finishing at the rim',
    };
    const lines = contextualScoutLinesOf(advanced);
    expect(lines.comboLine).toBe('Gets downhill easily, struggles to complete the play.');
    expect(lines.strengths[0]).not.toBe('Speed in transition');

    const unscouted: UniverseScoutReport = {
      ...advanced,
      scoutingLevel: 'unscouted',
      workEthicTier: 'unknown',
      workEthicScore: null,
      characterTier: 'unknown',
      characterScore: null,
      coachabilityScore: null,
      competitivenessScore: null,
      injuryHistoryTier: 'unknown',
      injuryGamesMissed: null,
    };
    const broad = contextualScoutLinesOf(unscouted);
    expect(broad.strengths).toEqual(['Speed in transition']);
    expect(broad.comboLine).toBeNull();
  });
});

describe('franchise legends and chase integrity', () => {
  test('production scored for another franchise never becomes a franchise record', () => {
    const run = buildTestLeague();
    const outsider = run.players.find((player) => player.teamId === 'team-01')!;
    outsider.careerTotals = {
      regular: blankLine({ gamesPlayed: 800, points: 10000 }),
      playoffs: blankLine(),
      championships: 0,
      seasons: [
        {
          seasonKey: '2025-26',
          teamId: outsider.teamId,
          regular: blankLine({ gamesPlayed: 800, points: 10000 }),
          playoffs: blankLine(),
          stints: [{ teamId: outsider.teamId, regular: blankLine({ gamesPlayed: 800, points: 10000 }), playoffs: blankLine() }],
        },
      ],
      honors: [],
      lastFoldedSeasonKey: '2025-26',
    };
    const local = run.players.find((player) => player.teamId === run.userTeamId)!;
    local.careerTotals = {
      regular: blankLine({ gamesPlayed: 200, points: 500 }),
      playoffs: blankLine(),
      championships: 0,
      seasons: [
        {
          seasonKey: '2025-26',
          teamId: run.userTeamId,
          regular: blankLine({ gamesPlayed: 200, points: 500 }),
          playoffs: blankLine(),
          stints: [{ teamId: run.userTeamId, regular: blankLine({ gamesPlayed: 200, points: 500 }), playoffs: blankLine() }],
        },
      ],
      honors: [],
      lastFoldedSeasonKey: '2025-26',
    };
    const legends = buildFranchiseLegends(run);
    const scorer = legends.find((legend) => legend.title === 'All-time leading scorer');
    expect(scorer?.playerName).toBe(local.displayName);
    expect(scorer?.detail).toContain('500');
  });

  test('retired players are targets, never active chasers', () => {
    const run = buildTestLeague();
    const leader = run.players.find((player) => player.teamId === 'team-01')!;
    leader.careerTotals = {
      regular: blankLine({ gamesPlayed: 900, points: 20000 }),
      playoffs: blankLine(),
      championships: 0,
      seasons: [],
      honors: [],
      lastFoldedSeasonKey: run.seasonKey,
    };
    const chaser = run.players.find((player) => player.teamId === run.userTeamId)!;
    chaser.careerTotals = {
      regular: blankLine({ gamesPlayed: 800, points: 19500 }),
      playoffs: blankLine(),
      championships: 0,
      seasons: [],
      honors: [],
      lastFoldedSeasonKey: run.seasonKey,
    };
    run.retiredPlayers = [
      {
        playerId: leader.playerId,
        displayName: 'Retired Challenger',
        teamId: 'team-02',
        overall: 95,
        age: 44,
        retiredSeasonKey: '2025-26',
        careerTotals: {
          regular: blankLine({ gamesPlayed: 850, points: 19800 }),
          playoffs: blankLine(),
          championships: 0,
          seasons: [],
          honors: [],
        },
      } as never,
    ];
    const chases = buildRecordChases(run, buildUniverseCareerLeaders(run), 10);
    expect(chases.some((chase) => chase.playerName === 'Retired Challenger')).toBe(false);
    expect(chases.some((chase) => chase.playerId === chaser.playerId)).toBe(true);
  });

  test('no passing estimate while an active leader is extending the gap', () => {
    const run = buildTestLeague();
    const leader = run.players.find((player) => player.teamId === 'team-01')!;
    const chaser = run.players.find((player) => player.teamId === run.userTeamId)!;
    leader.careerTotals = {
      regular: blankLine({ gamesPlayed: 900, points: 20000 }),
      playoffs: blankLine(),
      championships: 0,
      seasons: [],
      honors: [],
      lastFoldedSeasonKey: run.seasonKey,
    };
    chaser.careerTotals = {
      regular: blankLine({ gamesPlayed: 800, points: 19000 }),
      playoffs: blankLine(),
      championships: 0,
      seasons: [],
      honors: [],
      lastFoldedSeasonKey: '2025-26',
    };
    const seasonRow = (player: typeof leader, pointsPerGame: number) => ({
      playerId: player.playerId,
      teamId: player.teamId,
      gamesPlayed: 25,
      starts: 25,
      seconds: 25 * 30 * 60,
      points: pointsPerGame * 25,
      rebounds: 100,
      offRebounds: 20,
      assists: 100,
      steals: 25,
      blocks: 10,
      turnovers: 50,
      fouls: 50,
      fgm: 180,
      fga: 360,
      tpm: 40,
      tpa: 100,
      ftm: 100,
      fta: 120,
    });
    run.season.playerStats = [seasonRow(leader, 30), seasonRow(chaser, 25)];
    const chases = buildRecordChases(run, buildUniverseCareerLeaders(run), 10);
    const chase = chases.find((entry) => entry.playerId === chaser.playerId);
    expect(chase).toBeDefined();
    // 19000 + 625 current = 19625, gap 375 — but the leader scores 30/game
    // to the chaser's 25, so no honest passing estimate exists.
    expect(chase?.gamesEstimate).toBeNull();
  });

  test('playoff marks survive the top-ten limit applied per competition', () => {
    const run = buildTestLeague();
    const star = run.players[0]!;
    const record = (value: number, phase: 'regular' | 'playoff', gameId: string) => ({
      category: 'points' as const,
      value,
      gameId,
      playerId: star.playerId,
      displayName: star.displayName,
      teamId: star.teamId,
      opponentTeamId: run.userTeamId,
      opponentAbbreviation: 'T0',
      phase,
      dayOffset: 1,
      slot: 1,
    });
    run.leagueGameHighs = [
      ...Array.from({ length: 10 }, (_, i) => record(90 - i, 'regular' as const, `g-${String(i)}`)),
      record(50, 'playoff' as const, 'g-po'),
    ];
    run.season.games = [
      {
        gameId: 'g-0',
        phase: 'regular',
        slot: 1,
        round: null,
        seriesId: null,
        gameOrdinal: null,
        dayOffset: 1,
        homeTeamId: run.userTeamId,
        awayTeamId: star.teamId,
        homePoints: 100,
        awayPoints: 90,
        overtimePeriods: 0,
      },
    ];
    const view = buildUniverseRecordBookView(run);
    const playoffEntries = view.leagueGameHighs.points.filter((entry) => entry.record.phase === 'playoff');
    expect(playoffEntries).toHaveLength(1);
    expect(playoffEntries[0]?.value).toBe(50);
  });
});

describe('wire local posts persistence', () => {
  test('own posts round-trip through storage', () => {
    const store = new Map<string, string>();
    const stub = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
      removeItem: (key: string) => void store.delete(key),
      clear: () => store.clear(),
      key: () => null,
      length: 0,
    };
    (globalThis as { localStorage?: unknown }).localStorage = stub;
    try {
      saveLocalWirePosts('run-1', [
        {
          persona: 'petty-fan',
          era: 'modern',
          sparkId: 'local-run-1-1',
          playerName: null,
          teamName: 'Team 0',
          headline: '',
          body: 'my take',
        },
      ]);
      const loaded = loadLocalWirePosts('run-1');
      expect(loaded).toHaveLength(1);
      expect(loaded[0]?.body).toBe('my take');
      expect(loadLocalWirePosts('other-run')).toEqual([]);
    } finally {
      delete (globalThis as { localStorage?: unknown }).localStorage;
    }
  });
});
