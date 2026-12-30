import { afterEach, describe, expect, test } from 'bun:test';
import Dexie from 'dexie';
import {
  FULL_COURT_DEFAULT_COACHING_PLAN,
  fullCourtReportPriceDollars,
  havocInstanceSeed,
} from '@hoop-rush/data-contracts';
import { fullCourtNextUserFixture } from '@hoop-rush/application/full-court';
import { fullCourtTrainingCampSeed } from '@hoop-rush/engine';
import { createFullCourtSeasonRepository } from '@hoop-rush/persistence';
import type { Persistence } from '#lib/persistence.js';
import {
  createFullCourtTestController,
  createFullCourtTestWorker,
  repositoriesFor,
  seedCompletedDraft,
  seedPlayoffReadyDraft,
  seedPlayoffSeasonRows,
} from './full-court-controller-test-support.ts';
import {
  openTestDatabasePair,
  resetIndexedDb,
  restoreIndexedDb,
  type TestDatabasePair,
} from '../../../../../../packages/persistence/src/testing/repo-test-support.ts';

afterEach(() => {
  restoreIndexedDb();
});

function openFullCourtTestPair(name: string): TestDatabasePair {
  resetIndexedDb();
  Dexie.dependencies.indexedDB = globalThis.indexedDB;
  Dexie.dependencies.IDBKeyRange = globalThis.IDBKeyRange;
  return openTestDatabasePair(name);
}

describe('FullCourtController planning and multi-tab durability', () => {
  test('pins voluntary rest to the next user game and clears it after that committed slot', async () => {
    const { first } = openFullCourtTestPair('fc-controller-rest');
    const worker = createFullCourtTestWorker();

    try {
      const { assets } = await seedCompletedDraft(first);
      const controller = createFullCourtTestController({
        db: first,
        assets,
        worker,
      });
      await controller.load();
      const season = controller.season;
      if (season === null) throw new Error('Expected an open season');
      const fixture = fullCourtNextUserFixture(season.lock, season.checkpoint, null);
      const team = season.lock.season.teams.find(
        (entry) => entry.teamId === season.lock.season.userTeamId,
      );
      const bench = team?.roster.at(-1);
      if (fixture === null || bench === undefined) throw new Error('Missing rest fixture');

      controller.setRestingPlayers(team?.roster.slice(0, 2).map((player) => player.playerId) ?? []);
      expect(controller.restingPlayerIds).toEqual([]);
      expect(controller.error).toContain('fewer than five');

      controller.setRestingPlayers([bench.playerId]);
      expect(controller.restingForGameId).toBe(fixture.gameId);
      await controller.advance(2);

      expect(controller.season?.checkpoint.completedThroughSlot).toBe(2);
      expect(worker.simulateSlotMock.mock.calls.map((call) => call[2]?.restingPlayerIds)).toEqual([
        [bench.playerId],
        undefined,
      ]);
      expect(controller.restingPlayerIds).toEqual([]);
      expect(controller.restingForGameId).toBeNull();
      controller.dispose();
    } finally {
      first.close();
    }
  });

  test('keeps rest pending through AI-only playoff games and consumes it on the user game', async () => {
    const { first } = openFullCourtTestPair('fc-controller-rest-playoffs');
    const worker = createFullCourtTestWorker();

    try {
      const { assets } = await seedPlayoffReadyDraft(first, 'mid-seed');

      const controller = createFullCourtTestController({
        db: first,
        assets,
        worker,
      });
      await controller.load();
      await controller.startPlayoffs();
      const preview = controller.nextPlayoffPreview();
      const team = controller.season?.lock.season.teams.find(
        (entry) => entry.teamId === controller.season?.lock.season.userTeamId,
      );
      const bench = team?.roster.at(-1);
      if (preview === null || bench === undefined) throw new Error('Missing playoff rest fixture');

      controller.setRestingPlayers([bench.playerId]);
      expect(controller.restingForGameId).toBe(preview.gameId);
      const callsBefore = worker.simulateGameMock.mock.calls.length;
      await controller.advance(1);
      const playoffCalls = worker.simulateGameMock.mock.calls
        .slice(callsBefore)
        .map((call) => call[2]?.restingPlayerIds);
      expect(playoffCalls.slice(0, -1).every((resting) => resting === undefined)).toBe(true);
      expect(playoffCalls.at(-1)).toEqual([bench.playerId]);
      expect(controller.restingPlayerIds).toEqual([]);
      expect(controller.restingForGameId).toBeNull();
      controller.dispose();
    } finally {
      first.close();
    }
  });

  test('passes saved named units through simulation and reloads them', async () => {
    const { first, second } = openFullCourtTestPair('fc-controller-units');
    const worker = createFullCourtTestWorker();

    try {
      const { assets } = await seedCompletedDraft(first);
      const controller = createFullCourtTestController({
        db: first,
        assets,
        worker,
      });
      await controller.load();
      const team = controller.season?.lock.season.teams.find(
        (entry) => entry.teamId === controller.season?.lock.season.userTeamId,
      );
      if (team === undefined) throw new Error('Expected user team');
      const unit = {
        name: 'Opening Five',
        playerIds: team.roster.slice(0, 5).map((player) => player.playerId),
      };
      expect(
        await controller.saveCoaching({
          ...FULL_COURT_DEFAULT_COACHING_PLAN,
          interfaceLevel: 'mastermind',
          units: [unit],
        }),
      ).toBe(true);

      await controller.advance(1);
      expect(worker.simulateSlotMock.mock.calls[0]?.[2]?.rotation?.units).toEqual([unit]);

      controller.dispose();
      first.close();

      const reloaded = createFullCourtTestController({
        db: second,
        assets,
        worker,
      });
      await reloaded.load();
      expect(reloaded.season?.coaching.units).toEqual([unit]);
      reloaded.dispose();
    } finally {
      first.close();
      second.close();
    }
  });

  test('persists training camp and gives repeat scrimmages distinct, reproducible seeds', async () => {
    const { first, second } = openFullCourtTestPair('fc-controller-training-camp');
    const worker = createFullCourtTestWorker();

    try {
      const { assets, lock } = await seedCompletedDraft(first);
      const controller = createFullCourtTestController({
        db: first,
        assets,
        worker,
      });
      await controller.load();
      const checkpointBefore = JSON.stringify(controller.season?.checkpoint ?? null);
      expect(controller.season?.checkpoint.completedThroughSlot).toBe(0);

      await controller.purchaseReport({ kind: 'training-camp' });
      const camp = controller.draft?.reports?.find((report) => report.kind === 'training-camp');
      if (camp === undefined) throw new Error('Expected a persisted training camp purchase');
      expect(camp.priceDollars).toBe(fullCourtReportPriceDollars('training-camp'));
      expect(controller.draft?.spending.filter((entry) => entry.kind === 'scouting')).toHaveLength(
        1,
      );

      const fixture = lock.season.games.find(
        (game) =>
          game.slot === 1 &&
          (game.homeTeamId === lock.season.userTeamId ||
            game.awayTeamId === lock.season.userTeamId),
      );
      if (fixture === undefined) throw new Error('Missing the opening fixture');
      const opponentId =
        fixture.homeTeamId === lock.season.userTeamId ? fixture.awayTeamId : fixture.homeTeamId;
      const practiceSeed = (attempt: number) =>
        fullCourtTrainingCampSeed(
          lock.season.runSeed,
          [camp.reportId, opponentId, attempt].join(':'),
        );
      await controller.runPractice(opponentId);
      const report = controller.practice;
      if (report === null) throw new Error('Expected a practice report');
      expect(report.seed).toBe(practiceSeed(1));
      expect(report.seed).not.toBe(
        havocInstanceSeed(lock.season.runSeed, 'full-court-regular-game-v1', fixture.gameId),
      );
      expect(JSON.stringify(controller.season?.checkpoint ?? null)).toBe(checkpointBefore);
      expect(controller.season?.scores).toHaveLength(0);
      expect(controller.latestGame).toBeNull();
      expect(controller.playback).toBeNull();

      await controller.runPractice(opponentId);
      expect(controller.practice?.seed).toBe(practiceSeed(2));

      controller.dispose();
      first.close();

      const reloaded = createFullCourtTestController({
        db: second,
        assets,
        worker,
      });
      await reloaded.load();
      expect(
        reloaded.draft?.reports?.some(
          (entry) => entry.kind === 'training-camp' && entry.reportId === camp.reportId,
        ),
      ).toBe(true);
      expect(reloaded.draft?.spending.filter((entry) => entry.kind === 'scouting')).toHaveLength(1);
      expect(reloaded.practice).toBeNull();
      await reloaded.runPractice(opponentId);
      expect(reloaded.practice).toEqual(report);
      reloaded.dispose();
    } finally {
      first.close();
      second.close();
    }
  });

  test('restores the next-game plan, clears it after the user game, and skips AI-only playoff games ahead', async () => {
    const { first } = openFullCourtTestPair('fc-controller-next-game-plan');
    const worker = createFullCourtTestWorker();

    try {
      const { assets, lock } = await seedCompletedDraft(first);
      const controller = createFullCourtTestController({
        db: first,
        assets,
        worker,
      });
      await controller.load();

      const userTeam = lock.season.teams.find((team) => team.teamId === lock.season.userTeamId);
      const slot1Fixture = lock.season.games.find(
        (game) =>
          game.slot === 1 &&
          (game.homeTeamId === lock.season.userTeamId ||
            game.awayTeamId === lock.season.userTeamId),
      );
      if (userTeam === undefined || slot1Fixture === undefined) {
        throw new Error('Missing opening fixture');
      }
      const restingPlayer = userTeam.roster.at(-1);
      if (restingPlayer === undefined) throw new Error('Missing test bench player');
      controller.setRestingPlayers([restingPlayer.playerId]);
      await controller.load();
      expect(controller.restingPlayerIds).toEqual([restingPlayer.playerId]);
      expect(controller.restingForGameId).toBe(slot1Fixture.gameId);

      await controller.advance(2);
      const slotCalls = worker.simulateSlotMock.mock.calls.map((call) => call[2]);
      expect(slotCalls[0]?.restingPlayerIds).toEqual([restingPlayer.playerId]);
      expect(
        await repositoriesFor(first).fullCourtNextGamePlanRepository.load(lock.season.runId),
      ).toBeNull();

      const seasonRepo = createFullCourtSeasonRepository(first);
      await seedPlayoffSeasonRows(first, lock, 'mid-seed');
      await seasonRepo.load(lock.season.runId);
      await controller.load();
      await controller.startPlayoffs();

      const preview = controller.nextPlayoffPreview();
      if (preview === null) throw new Error('Missing playoff preview');
      expect(preview.priorPlayedGames).toBe(0);

      await controller.advance(1);
      controller.dispose();
    } finally {
      first.close();
    }
  });
});

test('publishes the committed slot when clearing the pinned game plan fails', async () => {
  const { first } = openFullCourtTestPair('fc-controller-plan-clear-failure');
  const base = repositoriesFor(first);
  const planRepository = base.fullCourtNextGamePlanRepository;
  const clearFailure = new Error('next-game plan clear failed');
  const failingPlanRepository = new Proxy(planRepository, {
    get(target, property, receiver) {
      if (property === 'clear') {
        return async (runId: string, gameId?: string) => {
          if (gameId !== undefined) throw clearFailure;
          await target.clear(runId, gameId);
        };
      }
      return Reflect.get(target, property, receiver) as unknown;
    },
  });
  const repositories: Persistence = {
    ...base,
    fullCourtNextGamePlanRepository: failingPlanRepository,
  };
  const worker = createFullCourtTestWorker();

  try {
    const { assets, lock } = await seedCompletedDraft(first);
    const controller = createFullCourtTestController({
      db: first,
      assets,
      repositories,
      worker,
    });
    await controller.load();
    const userTeam = lock.season.teams.find((team) => team.teamId === lock.season.userTeamId);
    const restingPlayer = userTeam?.roster.at(-1);
    if (restingPlayer === undefined) throw new Error('Missing test bench player');
    controller.setRestingPlayers([restingPlayer.playerId]);
    expect(controller.restingForGameId).not.toBeNull();

    await controller.advance(1, false, true);

    expect(controller.error).toBe(clearFailure.message);
    expect(controller.season?.checkpoint.completedThroughSlot).toBe(1);
    expect(controller.latestGame).not.toBeNull();
    expect(controller.playback?.game.result.seed).toBe(controller.latestGame?.result.seed);
    const durable = await base.fullCourtSeasonRepository.load(lock.season.runId);
    expect(durable?.completedThroughSlot).toBe(1);

    controller.closePlayback();
    await controller.advance(1, false, false);
    expect(controller.error).toBeNull();
    expect(controller.season?.checkpoint.completedThroughSlot).toBe(2);
    controller.dispose();
  } finally {
    first.close();
  }
});

test('keeps a stale tab from paying for training camp after another tab commits the opener', async () => {
  const { first, second } = openFullCourtTestPair('fc-purchase-stale-tab');
  const worker = createFullCourtTestWorker();
  try {
    const { assets, lock } = await seedCompletedDraft(first);
    const stale = createFullCourtTestController({
      db: first,
      assets,
      worker,
    });
    const live = createFullCourtTestController({
      db: second,
      assets,
      worker,
    });
    await stale.load();
    await live.load();
    expect(stale.season?.checkpoint.completedThroughSlot).toBe(0);
    const staleFilm = stale.nextFilmTarget();
    if (staleFilm === null) throw new Error('Expected the opening film target');

    const scoutId =
      stale.draft?.pool?.playerVersionIds[0] ?? assets.catalog.candidates[0]?.playerVersionId;
    if (scoutId === undefined) throw new Error('Missing draft pool candidate');
    await stale.purchaseReport({
      kind: 'player-scouting',
      playerVersionId: scoutId,
    });
    expect(stale.error).toBeNull();

    await live.advance(1);
    expect(live.season?.checkpoint.completedThroughSlot).toBe(1);

    await stale.purchaseReport({ kind: 'training-camp' });
    expect(stale.error).toBe('Training camp closes before the first regular-season game.');
    expect(stale.draft?.reports?.some((report) => report.kind === 'training-camp') ?? false).toBe(
      false,
    );

    await stale.purchaseReport(staleFilm);
    expect(stale.error).toBe('Film study is available for your next game.');

    const durable = await repositoriesFor(second).fullCourtDraftRepository.load(lock.season.runId);
    if (durable === null) throw new Error('Missing durable draft');
    expect(
      durable.spending.filter((entry) => entry.kind === 'scouting').map((entry) => entry.dollars),
    ).toEqual([fullCourtReportPriceDollars('player-scouting')]);
    expect(durable.reports?.some((report) => report.kind === 'training-camp') ?? false).toBe(false);
    expect(
      (await repositoriesFor(second).fullCourtSeasonRepository.load(lock.season.runId))
        ?.completedThroughSlot,
    ).toBe(1);

    await stale.runPractice();
    expect(stale.error).toBe('Training camp practice closes before the first regular-season game.');
    expect(stale.practice).toBeNull();

    await stale.purchaseReport({ kind: 'lineup-fit' });
    expect(stale.error).toBe('Roster fit closes before the first regular-season game.');
    expect(
      (await repositoriesFor(second).fullCourtDraftRepository.load(lock.season.runId))?.spending
        .filter((entry) => entry.kind === 'scouting')
        .map((entry) => entry.dollars),
    ).toEqual([fullCourtReportPriceDollars('player-scouting')]);
    stale.dispose();
    live.dispose();
  } finally {
    first.close();
    second.close();
  }
});

test('opens a practice report bought by another tab and refuses a new one after the opener', async () => {
  const { first, second } = openFullCourtTestPair('fc-practice-durable');
  const worker = createFullCourtTestWorker();
  try {
    const { assets, lock } = await seedCompletedDraft(first);
    const firstTab = createFullCourtTestController({
      db: first,
      assets,
      worker,
    });
    const secondTab = createFullCourtTestController({
      db: second,
      assets,
      worker,
    });
    await firstTab.load();
    await secondTab.load();
    await secondTab.purchaseReport({ kind: 'training-camp' });
    expect(secondTab.error).toBeNull();
    expect(
      firstTab.draft?.reports?.some((report) => report.kind === 'training-camp') ?? false,
    ).toBe(false);

    const opponent = lock.season.teams.find((team) => team.teamId !== lock.season.userTeamId);
    if (opponent === undefined) throw new Error('Expected a training camp opponent');
    await firstTab.runPractice(opponent.teamId);
    expect(firstTab.error).toBeNull();
    const camp = firstTab.draft?.reports?.find((report) => report.kind === 'training-camp');
    if (camp === undefined) throw new Error('Expected the durable training camp report');
    expect(firstTab.practice?.seed).toBe(
      fullCourtTrainingCampSeed(lock.season.runSeed, [camp.reportId, opponent.teamId, 1].join(':')),
    );

    await secondTab.advance(1);
    const opened = firstTab.practice;
    await firstTab.runPractice();
    expect(firstTab.error).toBe(
      'Training camp practice closes before the first regular-season game.',
    );
    expect(firstTab.practice).toEqual(opened);
    firstTab.dispose();
    secondTab.dispose();
  } finally {
    first.close();
    second.close();
  }
}, 30_000);
