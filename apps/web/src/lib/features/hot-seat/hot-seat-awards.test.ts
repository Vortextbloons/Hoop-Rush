import { describe, expect, test } from 'bun:test';
import {
  franchiseIdSchema,
  playerIdSchema,
  seasonKeySchema,
  type HotSeatAwardWinner,
  type HotSeatSeasonArchive,
  type HotSeatState,
} from '@hoop-rush/data-contracts';
import {
  archiveHonorTeamsOf,
  archiveToAwardsView,
  awardsNightSlideHoldMs,
  awardsNightStorageKey,
  buildAwardsNightSlides,
  categorizeHotSeatAwards,
  compactStatLine,
  isAwardsNightSeen,
  markAwardsNightSeen,
  parseStatChips,
  shouldAutoOpenAwardsNight,
  splitAllStarTeams,
  type HotSeatAwardsView,
} from './hot-seat-awards.ts';

function winner(
  overrides: Omit<Partial<HotSeatAwardWinner>, 'playerId' | 'teamId'> & {
    playerId?: string | null;
    teamId?: string;
  } = {},
): HotSeatAwardWinner {
  const { playerId = 'p1', teamId = 'thunder', ...rest } = overrides;
  return {
    awardId: 'mvp',
    title: 'League MVP',
    playerId: playerId === null ? null : playerIdSchema.parse(playerId),
    displayName: 'Kevin Durant',
    teamId: franchiseIdSchema.parse(teamId),
    teamName: 'Oklahoma City Thunder',
    statLine: '29.4 PPG · 8.1 RPG · 4.6 APG',
    ...rest,
  };
}

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    dump: () => Object.fromEntries(map.entries()),
  };
}

function minimalRun(overrides: Partial<HotSeatState> = {}): HotSeatState {
  return {
    runId: 'run-1',
    seasonKey: '2012-13',
    seasonYear: 2012,
    phase: 'playoffs',
    status: 'active',
    userTeamId: 'thunder',
    season: {
      completedRegularSlots: 82,
      games: [],
      playerStats: [],
      health: {},
    },
    playoffs: {
      totalRounds: 4,
      series: [],
      championTeamId: null,
      userFinish: null,
    },
    teams: [],
    history: [],
    ...overrides,
  } as unknown as HotSeatState;
}

describe('hot-seat-awards helpers', () => {
  test('parses broadcast stat chips and compacts stat lines', () => {
    expect(parseStatChips('29.4 PPG · 8.1 RPG · 4.6 APG')).toEqual([
      { value: '29.4', label: 'PPG' },
      { value: '8.1', label: 'RPG' },
      { value: '4.6', label: 'APG' },
    ]);
    expect(parseStatChips('—')).toEqual([]);
    expect(compactStatLine('29.4 PPG · 8.1 RPG · 4.6 APG · 1.4 SPG')).toBe(
      '29.4 PPG · 8.1 RPG · 4.6 APG',
    );
  });

  test('splits All-Star starters and reserves using exact engine team IDs', () => {
    const groups = splitAllStarTeams([
      {
        id: 'all-star-east-starters',
        title: 'East All-Star Starters',
        players: [winner({ playerId: 'e1', teamId: 'heat' })],
      },
      {
        id: 'all-star-east-reserves',
        title: 'East All-Star Reserves',
        players: [winner({ playerId: 'e2', teamId: 'knicks' })],
      },
      {
        id: 'all-star-west-starters',
        title: 'West All-Star Starters',
        players: Array.from({ length: 5 }, (_, i) =>
          winner({ playerId: `ws${String(i)}`, teamId: 'thunder' }),
        ),
      },
      {
        id: 'all-star-west-reserves',
        title: 'West All-Star Reserves',
        players: Array.from({ length: 7 }, (_, i) =>
          winner({ playerId: `wr${String(i)}`, teamId: 'spurs' }),
        ),
      },
    ]);
    expect(groups).toHaveLength(2);
    expect(groups[0]?.conference).toBe('east');
    expect(groups[0]?.starters).toHaveLength(1);
    expect(groups[0]?.reserves).toHaveLength(1);
    expect(groups[1]?.conference).toBe('west');
    expect(groups[1]?.starters).toHaveLength(5);
    expect(groups[1]?.reserves).toHaveLength(7);
  });

  test('hides Finals MVP before a champion is crowned and reveals it afterward', () => {
    const view: HotSeatAwardsView = {
      races: [
        { awardId: 'mvp', title: 'League MVP', candidates: [winner()] },
        {
          awardId: 'most-improved',
          title: 'Most Improved Player',
          candidates: [
            winner({ awardId: 'most-improved', title: 'Most Improved Player', playerId: 'p2' }),
          ],
        },
        {
          awardId: 'sixth-man',
          title: 'Sixth Man of the Year',
          candidates: [
            winner({ awardId: 'sixth-man', title: 'Sixth Man of the Year', playerId: 'p3' }),
          ],
        },
      ],
      teams: [
        { id: 'all-nba-first', title: 'All-NBA First Team', players: [winner()] },
        {
          id: 'all-defense-first',
          title: 'All-Defensive First Team',
          players: [winner({ playerId: 'p2' })],
        },
        {
          id: 'all-rookie-first',
          title: 'All-Rookie First Team',
          players: [winner({ playerId: 'p3' })],
        },
      ],
      regularFinal: true,
      allStarsFinal: true,
      winners: [
        winner(),
        winner({ awardId: 'most-improved', title: 'Most Improved Player', playerId: 'p2' }),
        winner({ awardId: 'sixth-man', title: 'Sixth Man of the Year', playerId: 'p3' }),
        winner({ awardId: 'finals-mvp', title: 'Finals MVP' }),
      ],
    };

    const preChamp = categorizeHotSeatAwards(view, 'thunder', false);
    expect(preChamp.finalsMvpWinner).toBeNull();
    expect(preChamp.majorRaces.map((r) => r.awardId)).toEqual([
      'mvp',
      'most-improved',
      'sixth-man',
    ]);
    expect(preChamp.allLeagueTeams.map((t) => t.id)).toEqual([
      'all-nba-first',
      'all-defense-first',
      'all-rookie-first',
    ]);
    const preSlides = buildAwardsNightSlides({
      seasonKey: '2012-13',
      view,
      userTeamId: 'thunder',
      hasChampion: false,
      isReplay: false,
      isArchive: false,
    });
    expect(preSlides.some((s) => s.kind === 'winner' && s.isFinalsMvp)).toBe(false);
    // Ceremony builds suspense: 6MOY -> MIP -> MVP
    expect(preSlides.filter((s) => s.kind === 'winner').map((s) => s.award.awardId)).toEqual([
      'sixth-man',
      'most-improved',
      'mvp',
    ]);

    const postChamp = categorizeHotSeatAwards(view, 'thunder', true);
    expect(postChamp.finalsMvpWinner?.playerId).toBe(playerIdSchema.parse('p1'));
    const postSlides = buildAwardsNightSlides({
      seasonKey: '2012-13',
      view,
      userTeamId: 'thunder',
      hasChampion: true,
      isReplay: true,
      isArchive: true,
    });
    expect(postSlides.some((s) => s.kind === 'winner' && s.isFinalsMvp)).toBe(true);
    expect(postSlides.filter((s) => s.kind === 'winner').map((s) => s.award.awardId)).toEqual([
      'sixth-man',
      'most-improved',
      'mvp',
      'finals-mvp',
    ]);
  });

  test('paces Awards Night auto-play holds by slide weight', () => {
    const view: HotSeatAwardsView = {
      races: [],
      teams: [
        {
          id: 'all-star-east-starters',
          title: 'East All-Star Starters',
          players: [winner({ playerId: 'p1', teamId: 'thunder' })],
        },
        {
          id: 'all-nba-first',
          title: 'All-NBA First Team',
          players: [winner({ playerId: 'p1', teamId: 'thunder' })],
        },
      ],
      regularFinal: true,
      allStarsFinal: true,
      winners: [
        winner({
          awardId: 'dpoy',
          title: 'Defensive Player of the Year',
          playerId: 'p2',
          teamId: 'heat',
        }),
        winner({ awardId: 'mvp', title: 'League MVP', playerId: 'p1', teamId: 'thunder' }),
        winner({ awardId: 'finals-mvp', title: 'Finals MVP', playerId: 'p1', teamId: 'thunder' }),
      ],
    };
    const slides = buildAwardsNightSlides({
      seasonKey: '2012-13',
      view,
      userTeamId: 'thunder',
      hasChampion: true,
      isReplay: false,
      isArchive: false,
    });
    const holdFor = (predicate: (slide: (typeof slides)[number]) => boolean) => {
      const slide = slides.find(predicate);
      expect(slide).toBeDefined();
      return awardsNightSlideHoldMs(slide!);
    };

    expect(holdFor((slide) => slide.kind === 'intro')).toBe(3000);
    expect(
      holdFor((slide) => slide.kind === 'winner' && !slide.isUserTeam && !slide.isFinalsMvp),
    ).toBe(4200);
    expect(
      holdFor((slide) => slide.kind === 'winner' && slide.isUserTeam && !slide.isFinalsMvp),
    ).toBe(5000);
    expect(holdFor((slide) => slide.kind === 'winner' && slide.isFinalsMvp)).toBe(5600);
    expect(holdFor((slide) => slide.kind === 'all-stars')).toBe(5200);
    expect(holdFor((slide) => slide.kind === 'honor-teams')).toBe(5200);
    expect(holdFor((slide) => slide.kind === 'finale')).toBe(3200);
  });

  test('auto-opens Awards Night only once at playoffs start with zero games played', () => {
    const storage = memoryStorage();
    const view: HotSeatAwardsView = {
      races: [{ awardId: 'mvp', title: 'League MVP', candidates: [winner()] }],
      teams: [],
      regularFinal: true,
      allStarsFinal: true,
      winners: [winner()],
    };

    const readyRun = minimalRun();
    expect(shouldAutoOpenAwardsNight(readyRun, view, storage)).toBe(true);

    // Persisted seen flag suppresses subsequent auto-opens for that run-season only.
    markAwardsNightSeen('run-1', '2012-13', storage);
    expect(isAwardsNightSeen('run-1', '2012-13', storage)).toBe(true);
    expect(awardsNightStorageKey('run-1', '2012-13')).toContain('run-1:2012-13');
    expect(shouldAutoOpenAwardsNight(readyRun, view, storage)).toBe(false);
    expect(
      shouldAutoOpenAwardsNight(
        minimalRun({ seasonKey: seasonKeySchema.parse('2013-14') }),
        view,
        storage,
      ),
    ).toBe(true);

    // Never opens during regular season, after playoff games start, or on fired/completed runs.
    const freshStorage = memoryStorage();
    expect(
      shouldAutoOpenAwardsNight(minimalRun({ phase: 'regular-season' }), view, freshStorage),
    ).toBe(false);
    expect(
      shouldAutoOpenAwardsNight(
        minimalRun({
          playoffs: {
            totalRounds: 4,
            championTeamId: null,
            userFinish: null,
            series: [
              {
                seriesId: 'r1-w0',
                round: 1,
                seriesSlot: 0,
                highTeamId: 'thunder',
                lowTeamId: 'rockets',
                highSeed: 1,
                lowSeed: 8,
                games: [
                  {
                    gameId: 'g1',
                    gameOrdinal: 1,
                    homeTeamId: 'thunder',
                    awayTeamId: 'rockets',
                    homePoints: 108,
                    awayPoints: 99,
                    winnerTeamId: 'thunder',
                  },
                ],
              },
            ],
          } as unknown as HotSeatState['playoffs'],
        }),
        view,
        freshStorage,
      ),
    ).toBe(false);
    expect(shouldAutoOpenAwardsNight(minimalRun({ status: 'fired' }), view, freshStorage)).toBe(
      false,
    );
    expect(shouldAutoOpenAwardsNight(minimalRun({ status: 'completed' }), view, freshStorage)).toBe(
      false,
    );
    expect(
      shouldAutoOpenAwardsNight(
        readyRun,
        { races: [], teams: [], regularFinal: true, allStarsFinal: false, winners: [] },
        freshStorage,
      ),
    ).toBe(false);
  });

  test('handles legacy archives without honorTeams gracefully', () => {
    const legacyArchive = {
      seasonKey: '2012-13',
      seasonYear: 2012,
      championTeamId: 'heat',
      championTeamName: 'Miami Heat',
      userTeamId: 'thunder',
      userRegularWins: 58,
      userRegularLosses: 24,
      userPlayoffFinish: 'conference-finals',
      standings: [],
      playoffs: null,
      awards: [
        winner({
          awardId: 'mvp',
          displayName: 'LeBron James',
          teamId: 'heat',
          teamName: 'Miami Heat',
        }),
      ],
      leaders: [],
      retirements: [],
    } as unknown as HotSeatSeasonArchive;

    expect(archiveHonorTeamsOf(legacyArchive)).toEqual([]);
    const projected = archiveToAwardsView(legacyArchive);
    expect(projected.winners).toHaveLength(1);
    expect(projected.teams).toEqual([]);
    expect(projected.regularFinal).toBe(true);
    expect(projected.allStarsFinal).toBe(false);
  });
});
