import { describe, expect, test } from 'bun:test';
import {
  FULL_COURT_HEALTH_VERSION,
  fullCourtTeamHealthSchema,
  seedSchema,
  type FullCourtPlayoffScore,
} from '@hoop-rush/data-contracts';
import {
  createFullCourtSeasonCheckpoint,
  fullCourtPlayoffView,
  fullCourtStandings,
  type FullCourtPlayoffSeries,
} from '@hoop-rush/engine';
import {
  FULL_COURT_REVIEW_SLOTS,
  fullCourtGameDayReadiness,
  fullCourtHomeActionOptions,
  fullCourtHomeControls,
  fullCourtNextReviewSlot,
  fullCourtNextUserFixture,
  fullCourtResultOf,
  fullCourtSeriesGames,
  fullCourtSimulationNotice,
  fullCourtStandingsByTeam,
  fullCourtTeamNameOf,
  fullCourtTeamsById,
} from './full-court-season-presenter';
import { fullCourtTestPlayoffLock, fullCourtTestSeasonLock } from './full-court-test-support';

const game: FullCourtPlayoffScore = {
  gameId: 'fcp-1-0-3',
  dayOffset: 180,
  homeTeamId: 'lal',
  awayTeamId: 'bos',
  winnerTeamId: 'bos',
  outcome: { kind: 'forfeit', losingSides: ['home', 'away'] },
};

test('shows a double forfeit as a loss from either regular-season perspective', () => {
  for (const teamId of [game.homeTeamId, game.awayTeamId]) {
    expect(fullCourtResultOf(game, teamId)).toMatchObject({
      won: false,
      doubleForfeit: true,
      scoreLabel: 'Double forfeit',
      userPoints: null,
      opponentPoints: null,
    });
  }
});

test('rejects a result that does not include the user team', () => {
  expect(() => fullCourtResultOf(game, 'nyg')).toThrow(
    'Full Court result does not include the user team',
  );
});

test('orients played scores and single forfeits with null forfeit points for the UI', () => {
  const played: FullCourtPlayoffScore = {
    ...game,
    winnerTeamId: game.homeTeamId,
    outcome: { kind: 'played', homePoints: 110, awayPoints: 98 },
  };
  expect(fullCourtResultOf(played, game.homeTeamId)).toMatchObject({
    won: true,
    forfeit: false,
    userPoints: 110,
    opponentPoints: 98,
    scoreLabel: '110–98',
  });
  expect(fullCourtResultOf(played, game.awayTeamId)).toMatchObject({
    won: false,
    userPoints: 98,
    opponentPoints: 110,
    scoreLabel: '98–110',
  });

  const homeForfeit: FullCourtPlayoffScore = {
    ...game,
    outcome: { kind: 'forfeit', losingSides: ['home'] },
  };
  expect(fullCourtResultOf(homeForfeit, game.homeTeamId)).toMatchObject({
    won: false,
    forfeit: true,
    doubleForfeit: false,
    userPoints: null,
    opponentPoints: null,
    scoreLabel: 'Forfeit',
    compactLabel: 'FF',
  });
  expect(fullCourtResultOf(homeForfeit, game.awayTeamId)).toMatchObject({
    won: true,
    forfeit: true,
    userPoints: null,
    opponentPoints: null,
    scoreLabel: 'Opponent forfeit',
  });
});

test('shows the recorded series winner even when the home team and away team both forfeit', () => {
  const series: FullCourtPlayoffSeries = {
    seriesId: 'fcs-1-0',
    round: 1,
    seriesSlot: 0,
    highSeed: 1,
    lowSeed: 8,
    highTeamId: game.winnerTeamId,
    lowTeamId: game.homeTeamId,
    games: [game],
  };
  expect(fullCourtSeriesGames(series, game.awayTeamId)[0]).toMatchObject({
    won: true,
    doubleForfeit: true,
    scoreLabel: 'Double forfeit',
  });
  expect(fullCourtSeriesGames(series, game.homeTeamId)[0]?.won).toBe(false);
});

const lock = fullCourtTestSeasonLock();
const userTeamId = lock.season.userTeamId;
const opened = createFullCourtSeasonCheckpoint(lock);
const teamNameOf = (teamId: string) =>
  lock.season.teams.find((team) => team.teamId === teamId)?.displayName ?? teamId;
const userFixtureOf = (slot: number) =>
  lock.season.games.find(
    (game) =>
      game.slot === slot && (game.homeTeamId === userTeamId || game.awayTeamId === userTeamId),
  );

describe('full court team and standings lookups', () => {
  test('indexes teams by id and falls back to the id for unknown names', () => {
    const teamsById = fullCourtTeamsById(lock.season.teams);
    expect(teamsById.size).toBe(lock.season.teams.length);
    expect(fullCourtTeamNameOf(teamsById, userTeamId)).toBe(teamNameOf(userTeamId));
    expect(fullCourtTeamNameOf(teamsById, 'missing-team')).toBe('missing-team');
  });

  test('indexes both conference standings by team', () => {
    const standings = fullCourtStandings(lock.season.teams, []);
    const rowByTeam = fullCourtStandingsByTeam(standings);
    expect(rowByTeam.size).toBe(lock.season.teams.length);
    expect(rowByTeam.get(userTeamId)?.teamId).toBe(userTeamId);
  });
});

describe('full court home controls', () => {
  test('offers the opening regular-season actions before any game is played', () => {
    const controls = fullCourtHomeControls({
      checkpoint: opened,
      playoff: null,
      pendingForfeit: false,
      busy: false,
    });
    expect(controls.primary).toMatchObject({ kind: 'sim', count: 1 });
    expect(controls.secondary.map((action) => action.count)).toEqual([5, 20, 82]);
    expect(controls.secondary.map((action) => action.label)).toContain('Sim to next review');
  });

  test('offers quarterly review checkpoints and withholds illegal rest plans', () => {
    expect(FULL_COURT_REVIEW_SLOTS).toEqual([20, 41, 61, 82]);
    expect(fullCourtNextReviewSlot(0)).toBe(20);
    expect(fullCourtNextReviewSlot(20)).toBe(41);
    expect(fullCourtNextReviewSlot(61)).toBe(82);
    expect(fullCourtNextReviewSlot(82)).toBeNull();

    const review = fullCourtHomeControls({
      checkpoint: { ...opened, completedThroughSlot: 61 },
      playoff: null,
      pendingForfeit: false,
      busy: false,
    });
    expect(review.secondary.map((action) => action.label)).toEqual(['Sim 5', 'Sim to next review']);
    expect(review.secondary.at(-1)?.count).toBe(21);

    const blocked = fullCourtHomeControls({
      checkpoint: opened,
      playoff: null,
      pendingForfeit: false,
      busy: false,
      restConflict: true,
    });
    expect(blocked.primary).toBeNull();
    expect(blocked.secondary).toEqual([]);
    expect(blocked.status).toContain('fewer than five');
  });

  test('withholds sim actions while a forfeit waits for confirmation', () => {
    const controls = fullCourtHomeControls({
      checkpoint: opened,
      playoff: null,
      pendingForfeit: true,
      busy: false,
    });
    expect(controls.primary).toBeNull();
    expect(controls.secondary).toEqual([]);
    expect(controls.status).toBe('');
  });

  test('offers playoff seeding once all 82 games are played', () => {
    const controls = fullCourtHomeControls({
      checkpoint: { ...opened, completedThroughSlot: 82 },
      playoff: null,
      pendingForfeit: false,
      busy: false,
    });
    expect(controls.primary).toMatchObject({ kind: 'start-playoffs', label: 'Start playoffs' });
    expect(controls.secondary).toEqual([]);
  });

  test('keeps the playoff primary action available during the bracket', () => {
    const playoffs = fullCourtTestPlayoffLock(lock);
    const view = fullCourtPlayoffView(playoffs.lock, playoffs.checkpoint);
    const controls = fullCourtHomeControls({
      checkpoint: { ...opened, completedThroughSlot: 82 },
      playoff: view,
      pendingForfeit: false,
      busy: false,
    });
    expect(controls.primary).toMatchObject({ kind: 'sim', label: 'Sim next game', count: 1 });
    expect(controls.secondary).toHaveLength(1);
    expect(controls.secondary[0]).toMatchObject({
      label: 'Sim series',
    });
    expect(controls.status).toBe('');
  });

  test('offers a remaining-bracket batch after the user is eliminated', () => {
    const playoffs = fullCourtTestPlayoffLock(lock);
    const view = fullCourtPlayoffView(playoffs.lock, playoffs.checkpoint);
    const controls = fullCourtHomeControls({
      checkpoint: { ...opened, completedThroughSlot: 82 },
      playoff: { ...view, userOutcome: { status: 'eliminated', round: 1 } },
      pendingForfeit: false,
      busy: false,
    });
    expect(controls.primary).toMatchObject({ kind: 'sim', label: 'Sim next game', count: 1 });
    expect(controls.secondary[0]).toMatchObject({
      label: 'Sim rest of bracket',
    });
    expect(controls.status).toBe('');
  });

  test('stops offering sim actions once a champion exists', () => {
    const playoffs = fullCourtTestPlayoffLock(lock);
    const view = fullCourtPlayoffView(playoffs.lock, playoffs.checkpoint);
    const controls = fullCourtHomeControls({
      checkpoint: { ...opened, completedThroughSlot: 82 },
      playoff: { ...view, championTeamId: userTeamId, nextGame: null },
      pendingForfeit: false,
      busy: false,
    });
    expect(controls.primary).toBeNull();
    expect(controls.secondary).toEqual([]);
  });
});

describe('full court matchup', () => {
  test('reads the next regular-season fixture from the locked schedule', () => {
    const matchup = fullCourtNextUserFixture(lock, opened, null);
    const fixture = userFixtureOf(1);
    expect(matchup).not.toBeNull();
    expect(matchup?.phase).toBe('regular');
    expect(matchup?.label).toBe('Game 1 of 82');
    expect([matchup?.homeTeamId, matchup?.awayTeamId]).toEqual([
      fixture?.homeTeamId,
      fixture?.awayTeamId,
    ]);
    expect(matchup?.userSide).toBe(fixture?.homeTeamId === userTeamId ? 'home' : 'away');
  });

  test('shows nothing to play once the regular season is complete', () => {
    expect(
      fullCourtNextUserFixture(lock, { ...opened, completedThroughSlot: 82 }, null),
    ).toBeNull();
  });
});

describe('full court game-day readiness', () => {
  const userTeam = lock.season.teams.find((team) => team.teamId === userTeamId);
  if (userTeam === undefined) throw new Error('Missing user team');
  const fixture = fullCourtNextUserFixture(lock, opened, null);
  if (fixture === null) throw new Error('Missing next user fixture');
  const rosterIds = userTeam.roster.map((player) => player.playerId);
  const firstId = rosterIds[0];
  const secondId = rosterIds[1];
  if (firstId === undefined || secondId === undefined) {
    throw new Error('Full Court readiness test needs two players');
  }

  test('shows saved health with a warning if the fixture predates the snapshot', () => {
    const ready = fullCourtGameDayReadiness({
      roster: userTeam.roster,
      availability: userTeam.availability,
      health: {
        version: FULL_COURT_HEALTH_VERSION,
        teamId: userTeamId,
        throughDay: fixture.dayOffset + 1,
        players: { [firstId]: { loadBasisPoints: 7000, availableFromDay: fixture.dayOffset + 3 } },
      },
      fixture,
      restingPlayerIds: [],
    });
    expect(ready.players[0]).toMatchObject({ status: 'injured', loadPercent: 70 });
    expect(ready.warnings[0]).toContain('Health preview unavailable');
  });

  test('reads availability at the next fixture day so a return-day player can play', () => {
    const health = fullCourtTeamHealthSchema.parse({
      version: FULL_COURT_HEALTH_VERSION,
      teamId: userTeamId,
      throughDay: fixture.dayOffset - 1,
      players: {
        [firstId]: {
          loadBasisPoints: 6_000,
          availableFromDay: fixture.dayOffset,
        },
      },
    });
    const ready = fullCourtGameDayReadiness({
      roster: userTeam.roster,
      availability: userTeam.availability,
      health,
      fixture,
      restingPlayerIds: [],
    });
    expect(ready.players[0]).toMatchObject({
      status: 'ready',
      statusLabel: 'Ready',
    });

    const stillOut = fullCourtGameDayReadiness({
      roster: userTeam.roster,
      availability: userTeam.availability,
      health: fullCourtTeamHealthSchema.parse({
        ...health,
        players: {
          [firstId]: {
            loadBasisPoints: 6_000,
            availableFromDay: fixture.dayOffset + 1,
          },
        },
      }),
      fixture,
      restingPlayerIds: [],
    });
    expect(stillOut.players[0]).toMatchObject({
      status: 'injured',
      statusLabel: 'Out',
    });
  });

  test('recovers workload across rest days before the next fixture', () => {
    const throughDay = Math.max(0, fixture.dayOffset - 2);
    const recoveryDays = fixture.dayOffset - throughDay;
    const health = fullCourtTeamHealthSchema.parse({
      version: FULL_COURT_HEALTH_VERSION,
      teamId: userTeamId,
      throughDay,
      players: {
        [firstId]: {
          loadBasisPoints: 3_000 + recoveryDays * 3_500,
          availableFromDay: null,
        },
      },
    });
    const readiness = fullCourtGameDayReadiness({
      roster: userTeam.roster,
      availability: userTeam.availability,
      health,
      fixture,
      restingPlayerIds: [],
    });
    expect(readiness.players[0]).toMatchObject({
      status: 'ready',
      detail: '30% carried into this game',
    });
  });

  test('projects recovery with perk bonuses and scales instead of the base rate', () => {
    const health = fullCourtTeamHealthSchema.parse({
      version: FULL_COURT_HEALTH_VERSION,
      teamId: userTeamId,
      throughDay: fixture.dayOffset - 1,
      players: {
        [firstId]: { loadBasisPoints: 10_000, availableFromDay: null },
      },
    });
    const plain = fullCourtGameDayReadiness({
      roster: userTeam.roster,
      availability: userTeam.availability,
      health,
      fixture,
      restingPlayerIds: [],
    });
    expect(plain.players[0]).toMatchObject({
      status: 'fatigued',
      statusLabel: 'Heavy load',
      detail: '65% carried into this game',
    });

    const perked = fullCourtGameDayReadiness({
      roster: userTeam.roster,
      availability: userTeam.availability,
      health,
      fixture,
      restingPlayerIds: [],
      perkHealth: {
        recoveryScale: 1.5,
        workloadScale: 1,
        recoveryDaysBonus: 1,
        injuryShield: false,
      },
    });
    expect(perked.players[0]).toMatchObject({
      status: 'ready',
      statusLabel: 'Ready',
      loadPercent: 0,
      detail: null,
    });
  });

  test('warns when injuries leave fewer than five and when rest would do the same', () => {
    const health = fullCourtTeamHealthSchema.parse({
      version: FULL_COURT_HEALTH_VERSION,
      teamId: userTeamId,
      throughDay: fixture.dayOffset - 1,
      players: {
        [firstId]: { loadBasisPoints: 0, availableFromDay: fixture.dayOffset + 5 },
        [secondId]: { loadBasisPoints: 0, availableFromDay: fixture.dayOffset + 5 },
      },
    });
    const short = fullCourtGameDayReadiness({
      roster: userTeam.roster,
      availability: userTeam.availability,
      health,
      fixture,
      restingPlayerIds: [],
    });
    expect(short.eligibleCount).toBe(rosterIds.length - 2);
    expect(short.forfeitLikely).toBe(true);
    expect(short.warnings[0]).toContain('forfeit is unavoidable');

    const oneOut = fullCourtGameDayReadiness({
      roster: userTeam.roster,
      availability: userTeam.availability,
      health: fullCourtTeamHealthSchema.parse({
        ...health,
        players: {
          [firstId]: { loadBasisPoints: 0, availableFromDay: fixture.dayOffset + 5 },
        },
      }),
      fixture,
      restingPlayerIds: [secondId],
    });
    expect(oneOut.eligibleCount).toBe(rosterIds.length - 1);
    expect(oneOut.availableCount).toBe(rosterIds.length - 2);
    expect(oneOut.restConflict).toBe(true);
    expect(oneOut.warnings[0]).toContain('leaves');
  });

  test('uses the next user playoff fixture when AI-only games are scheduled first', () => {
    const playoffs = fullCourtTestPlayoffLock(lock);
    const view = fullCourtPlayoffView(playoffs.lock, playoffs.checkpoint);
    const userSeries = view.series.find(
      (series) => series.highTeamId === userTeamId || series.lowTeamId === userTeamId,
    );
    const aiSeries = view.series.find(
      (series) => series.highTeamId !== userTeamId && series.lowTeamId !== userTeamId,
    );
    if (userSeries === undefined || aiSeries === undefined) {
      throw new Error('Missing playoff series');
    }
    const nextUser = fullCourtNextUserFixture(
      lock,
      { ...opened, completedThroughSlot: 82 },
      {
        ...view,
        nextGame: {
          seriesId: aiSeries.seriesId,
          round: aiSeries.round,
          seriesSlot: aiSeries.seriesSlot,
          gameOrdinal: 1,
          homeTeamId: aiSeries.highTeamId,
          awayTeamId: aiSeries.lowTeamId,
          homeSeed: aiSeries.highSeed,
          awaySeed: aiSeries.lowSeed,
          userSide: null,
          isFinals: false,
          seed: seedSchema.parse('a'.repeat(32)),
          gameId: `fcp-${String(aiSeries.round)}-${String(aiSeries.seriesSlot)}-1`,
          dayOffset: 250,
        },
      },
    );
    expect(nextUser).toMatchObject({
      phase: 'playoff',
      gameId: `fcp-${String(userSeries.round)}-${String(userSeries.seriesSlot)}-1`,
      userSide: userSeries.highTeamId === userTeamId ? 'home' : 'away',
      dayOffset: Math.max(...lock.season.games.map((game) => game.dayOffset)) + 3,
    });
  });
});

describe('full court simulation interruptions', () => {
  test('regular-season single games and short batches pause for reviews and injuries', () => {
    const controls = fullCourtHomeControls({
      checkpoint: opened,
      playoff: null,
      pendingForfeit: false,
      busy: false,
    });
    expect(controls.primary).toMatchObject({
      count: 1,
      stopAtInjury: true,
      stopAtReview: true,
    });
    const five = controls.secondary.find((action) => action.label === 'Sim 5');
    expect(five).toMatchObject({ stopAtInjury: true, stopAtReview: true });
    const remaining = controls.secondary.find((action) => action.label === 'Sim remaining');
    expect(remaining).toBeDefined();
    expect(remaining?.stopAtInjury).toBeUndefined();
    expect(remaining?.stopAtReview).toBeUndefined();
  });

  test('playoff sims leave series and opponent decisions to the controller', () => {
    const playoffs = fullCourtTestPlayoffLock(lock);
    const view = fullCourtPlayoffView(playoffs.lock, playoffs.checkpoint);
    const controls = fullCourtHomeControls({
      checkpoint: { ...opened, completedThroughSlot: 82 },
      playoff: view,
      pendingForfeit: false,
      busy: false,
    });
    expect(controls.primary?.stopAtInjury).toBeUndefined();
    expect(controls.secondary[0]?.label).toBe('Sim series');
    expect(controls.secondary[0]?.count).toBe(7);
  });

  test('preserves batch options when a home action becomes an advance call', () => {
    const playoffs = fullCourtTestPlayoffLock(lock);
    const view = fullCourtPlayoffView(playoffs.lock, playoffs.checkpoint);
    const controls = fullCourtHomeControls({
      checkpoint: { ...opened, completedThroughSlot: 82 },
      playoff: view,
      pendingForfeit: false,
      busy: false,
    });
    const series = controls.secondary[0];
    if (series === undefined) throw new Error('Missing series action');
    expect(fullCourtHomeActionOptions(series)).toEqual({
      stopAtInjury: undefined,
      stopAtReview: undefined,
    });
  });

  test('regular-season batches stay uninterrupted once the season is over', () => {
    const controls = fullCourtHomeControls({
      checkpoint: { ...opened, completedThroughSlot: 82 },
      playoff: null,
      pendingForfeit: false,
      busy: false,
    });
    expect(controls.primary).toMatchObject({ kind: 'start-playoffs' });
    expect(controls.secondary).toEqual([]);
  });
});

describe('full court stop notices', () => {
  const playerNameOf = (playerId: string) => `Player ${playerId}`;

  test('describes schedule reviews, injuries, series, and opponent decisions', () => {
    expect(
      fullCourtSimulationNotice({ kind: 'review', slot: 20 }, teamNameOf, playerNameOf),
    ).toMatchObject({
      tone: 'info',
      title: 'Scheduled review · 20 games played',
    });
    expect(
      fullCourtSimulationNotice(
        { kind: 'injury', slot: 4, playerIds: ['p1'], availableFromDay: 12 },
        teamNameOf,
        playerNameOf,
      ),
    ).toMatchObject({
      tone: 'warning',
      title: 'Player p1 is out',
      message: 'Out until day 12. Adjust rest or rotation before continuing.',
    });
    expect(
      fullCourtSimulationNotice(
        {
          kind: 'series-complete',
          round: 1,
          opponentTeamId: lock.season.teams[1]?.teamId ?? 'opponent',
          won: true,
          userWins: 4,
          opponentWins: 2,
        },
        teamNameOf,
        playerNameOf,
      ),
    ).toMatchObject({ tone: 'success', title: 'Series won' });
    expect(
      fullCourtSimulationNotice(
        { kind: 'opponent-change', round: 2, opponentTeamId: 'opponent', gameOrdinal: 1 },
        teamNameOf,
        playerNameOf,
      ),
    ).toMatchObject({ title: 'Next opponent: opponent' });
  });

  test('explains a finished bracket', () => {
    expect(
      fullCourtSimulationNotice(
        { kind: 'playoffs-complete', championTeamId: 'opponent', userTeamId },
        teamNameOf,
        playerNameOf,
      ),
    ).toMatchObject({ title: 'Bracket complete' });
  });
});
