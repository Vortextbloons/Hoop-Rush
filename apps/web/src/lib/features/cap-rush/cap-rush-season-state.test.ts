import { expect, test, mock } from 'bun:test';
import type { CapRushService } from '@hoop-rush/application/cap-rush';
import {
  CAP_RUSH_WORKER_WIRE_SCHEMA_VERSION,
  type CapRushLeagueResult,
  type CapRushPlayback,
  type CapRushPlayoffGamePlan,
  type CapRushStoredGame,
  type HavocGameResult,
} from '@hoop-rush/data-contracts';
import { createEngineContext, simulateCapRushPlayoffGame } from '@hoop-rush/engine';
import { CapRushSeasonController } from './cap-rush-season-state.svelte';
import type { CapRushRunner } from './cap-rush-runner';
import { lockedRun } from './cap-rush-runner-test-support';

test('broadcast ticks advance the cursor without waiting for storage', () => {
  const updatePlayback = mock(() => Promise.resolve());
  const controller = new CapRushSeasonController(
    { updatePlayback } as unknown as CapRushService,
    { destroy: () => {} } as unknown as CapRushRunner,
  );
  controller.playback = {
    game: 1,
    evidence: {
      cursor: 0,
      tape: { events: new Array(10).fill({}), scoring: [] },
    } as unknown as CapRushPlayback,
    result: {} as HavocGameResult,
  };
  controller.seekPlayback(4);
  expect(controller.playback.evidence.cursor).toBe(4);
  controller.seekPlayback(9);
  expect(controller.playback.evidence.cursor).toBe(9);
  // Storage is flushed on a coarse timer, never on the tick itself.
  expect(updatePlayback).not.toHaveBeenCalled();
  controller.destroy();
});

test('playoff batches retain accepted games without reloading the season archive', async () => {
  const locked = lockedRun();
  const draft = { draft: { locked } };
  const opponent = locked.opponents[0];
  if (opponent === undefined) throw new Error('missing opponent');
  const plan: CapRushPlayoffGamePlan = {
    seriesId: 'crs-1-0',
    round: 1,
    seriesSlot: 0,
    gameOrdinal: 1,
    homeTeamId: locked.human.teamId,
    awayTeamId: opponent.team.teamId,
    homeSeed: 1,
    awaySeed: 8,
    userSide: 'home',
    isFinals: false,
    seed: locked.runSeed,
  };
  const { game } = simulateCapRushPlayoffGame({ locked, plan, context: createEngineContext() });
  const loadActive = mock(() => Promise.resolve({ draft }));
  const acceptPlayoffGame = mock(() => Promise.resolve());
  const service = {
    loadActive,
    acceptPlayoffGame,
    getSnapshot: () => ({ draft }),
  } as unknown as CapRushService;
  const runner = {
    simulatePlayoffs: async (input: Parameters<CapRushRunner['simulatePlayoffs']>[0]) => {
      await input.handlers.onGame({
        schemaVersion: CAP_RUSH_WORKER_WIRE_SCHEMA_VERSION,
        type: 'cap-rush-playoff-game',
        requestId: input.requestId,
        game,
      });
      return { cancelled: false };
    },
  } as unknown as CapRushRunner;
  const controller = new CapRushSeasonController(service, runner);
  Object.assign(controller, { draft });
  const batch = controller as unknown as {
    simulatePlayoffBatch(games: CapRushPlayoffGamePlan[]): Promise<number | null>;
  };
  expect(await batch.simulatePlayoffBatch([plan])).toBe(1);
  expect(acceptPlayoffGame).toHaveBeenCalledWith({ summary: game.summary, stored: game });
  expect(controller.playoffGames).toEqual([game]);
  expect(loadActive).not.toHaveBeenCalled();
  expect(controller.draft).toBe(draft as unknown as typeof controller.draft);
});

test('sim series stops when the next round opens immediately', async () => {
  const locked = lockedRun();
  let round = 1;
  const draftOf = () => ({
    draft: { locked, stage: 'postseason' },
    postseason: {
      series: [{ round, highTeamId: locked.human.teamId, lowTeamId: 'opponent', games: [] }],
    },
  });
  const service = {
    postseasonStep: mock(() => ({ kind: 'games', games: [{ userSide: 'home' }] })),
  } as unknown as CapRushService;
  const controller = new CapRushSeasonController(service, null as unknown as CapRushRunner);
  const batch = mock(() => {
    round += 1;
    Object.assign(controller, { draft: draftOf() });
    return Promise.resolve(1);
  });
  Object.assign(controller, {
    draft: draftOf(),
    simulatePlayoffBatch: batch,
    load: async () => {},
  });
  expect(await controller.simSeries()).toBe(true);
  expect(batch).toHaveBeenCalledTimes(1);
});

test('schedule boxes route user games to stored games and AI games to league storage', async () => {
  const locked = lockedRun();
  const schedule = locked.leagueSchedule ?? [];
  const userEntry = schedule.find(
    (entry) => entry.homeTeamId === locked.human.teamId || entry.awayTeamId === locked.human.teamId,
  );
  const aiEntry = schedule.find(
    (entry) => entry.homeTeamId !== locked.human.teamId && entry.awayTeamId !== locked.human.teamId,
  );
  const missingEntry = schedule.find(
    (entry) =>
      entry.gameId !== userEntry?.gameId &&
      entry.gameId !== aiEntry?.gameId &&
      entry.homeTeamId !== locked.human.teamId &&
      entry.awayTeamId !== locked.human.teamId,
  );
  const missingUserEntry = schedule.find(
    (entry) =>
      entry.gameId !== userEntry?.gameId &&
      entry.slot !== userEntry?.slot &&
      (entry.homeTeamId === locked.human.teamId || entry.awayTeamId === locked.human.teamId),
  );
  if (
    userEntry === undefined ||
    aiEntry === undefined ||
    missingEntry === undefined ||
    missingUserEntry === undefined
  ) {
    throw new Error('missing schedule fixtures');
  }
  const digest = 'a'.repeat(64);
  const resultOf = (
    entry: (typeof schedule)[number],
    homePoints: number,
    awayPoints: number,
  ): CapRushLeagueResult => ({
    ...entry,
    homePoints,
    awayPoints,
    winnerTeamId: homePoints > awayPoints ? entry.homeTeamId : entry.awayTeamId,
    inputDigest: digest,
    resultDigest: digest,
  });
  const leagueBox = {
    home: {
      teamId: aiEntry.homeTeamId,
      displayName: 'AI Home',
      points: 105,
      adjustments: 0,
      teamBonusPoints: 0,
      periods: [30, 25, 25, 25],
      participants: [],
    },
    away: {
      teamId: aiEntry.awayTeamId,
      displayName: 'AI Away',
      points: 99,
      adjustments: 0,
      teamBonusPoints: 0,
      periods: [25, 25, 25, 24],
      participants: [],
    },
    overtimePeriods: 0,
  };
  const readLeagueGame = mock((_runId: string, gameId: string) =>
    Promise.resolve(
      gameId === aiEntry.gameId ? { ...resultOf(aiEntry, 105, 99), box: leagueBox } : null,
    ),
  );
  const controller = new CapRushSeasonController(
    { readLeagueGame } as unknown as CapRushService,
    { destroy: () => {} } as unknown as CapRushRunner,
  );
  Object.assign(controller, { draft: { draft: { locked, runId: locked.runId } } });
  const teamResult = (teamId: string, displayName: string, points: number) => ({
    teamId,
    displayName,
    points,
    adjustments: 0,
    teamBonusPoints: 0,
    periods: [25, 25, 25, 25],
    participants: [],
  });
  controller.games = [
    {
      gameNumber: userEntry.slot,
      result: {
        home: teamResult(userEntry.homeTeamId, 'Home', 110),
        away: teamResult(userEntry.awayTeamId, 'Away', 100),
        overtimePeriods: 0,
      },
    },
  ] as unknown as CapRushStoredGame[];

  const regularBox = controller.regularSeasonBoxOf(userEntry.slot);
  expect(regularBox?.label).toBe(`Regular season · Game ${String(userEntry.slot)}`);
  expect(regularBox?.box.home.points).toBe(110);
  expect(controller.regularSeasonBoxOf(missingUserEntry.slot)).toBeNull();

  const userBox = await controller.readLeagueBox(locked.runId, resultOf(userEntry, 110, 100));
  expect(userBox?.label).toBe(`Regular season · Game ${String(userEntry.slot)}`);
  expect(userBox?.box.home.points).toBe(110);
  expect(userBox?.box.away.points).toBe(100);
  expect(readLeagueGame).not.toHaveBeenCalled();

  const aiBox = await controller.readLeagueBox(locked.runId, resultOf(aiEntry, 105, 99));
  expect(aiBox?.label).toBe(`League game · Slot ${String(aiEntry.slot)}`);
  expect(aiBox?.box).toEqual(leagueBox);
  expect(readLeagueGame).toHaveBeenCalledWith(locked.runId, aiEntry.gameId);

  expect(await controller.readLeagueBox(locked.runId, resultOf(missingEntry, 100, 90))).toBeNull();

  expect(
    await controller.readLeagueBox(locked.runId, resultOf(missingUserEntry, 100, 90)),
  ).toBeNull();
  expect(readLeagueGame).toHaveBeenCalledWith(locked.runId, missingUserEntry.gameId);

  expect(await controller.readLeagueBox('other-run', resultOf(userEntry, 110, 100))).toBeNull();
  expect(readLeagueGame).toHaveBeenCalledWith('other-run', userEntry.gameId);
  controller.destroy();
});
