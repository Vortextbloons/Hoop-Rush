import { afterEach, describe, expect, test } from 'bun:test';
import Dexie from 'dexie';
import {
  FULL_COURT_DRAFT_SCHEMA_VERSION,
  FULL_COURT_PLAYOFFS_VERSION,
  FULL_COURT_SANDBOX_MAX_ROSTER_SIZE,
  FULL_COURT_SANDBOX_PERK_ALLOWANCE_DOLLARS,
  seedSchema,
} from '@hoop-rush/data-contracts';
import { createEngineContext, simulateFullCourtSeasonSlot } from '@hoop-rush/engine';
import { buildCapRushTestCatalog, capRushTestCatalogSource } from '@hoop-rush/test-fixtures';
import {
  createFullCourtTestController,
  createFullCourtTestWorker,
  repositoriesFor,
  seedCompletedDraft,
  seedPlayoffReadyDraft,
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

describe('FullCourtController single-game broadcast', () => {
  test('opens a completed draft read-only and starts the season only on request', async () => {
    const { first } = openFullCourtTestPair('fc-controller-read-only-open');
    try {
      const { runId, assets } = await seedCompletedDraft(first);
      const draftRow = await first.fullCourtDrafts.get(runId);
      expect(draftRow?.saveSchemaVersion).toBe(FULL_COURT_DRAFT_SCHEMA_VERSION);
      await first.fullCourtSeasonCheckpoints.delete(runId);
      await first.fullCourtSeasonScores.where('runId').equals(runId).delete();

      const controller = createFullCourtTestController({
        db: first,
        assets,
      });
      await controller.load();
      expect(controller.error).toBeNull();
      expect(controller.draft?.runId).toBe(runId);
      expect(controller.season).toBeNull();
      expect(await first.fullCourtSeasonCheckpoints.get(runId)).toBeUndefined();
      expect(await first.fullCourtPlayoffs.get(runId)).toBeUndefined();

      await controller.startSeason();
      expect(controller.error).toBeNull();
      expect(controller.season?.checkpoint.completedThroughSlot).toBe(0);
      expect(await first.fullCourtSeasonCheckpoints.get(runId)).toBeDefined();
      expect(await first.fullCourtPlayoffs.get(runId)).toBeUndefined();
      controller.dispose();
    } finally {
      first.close();
    }
  });

  test('opens playback for a watched regular-season game and reopens the hub after closing it', async () => {
    const { first, second } = openFullCourtTestPair('fc-controller-reload');
    const worker = createFullCourtTestWorker();
    const { simulateSlotMock, simulateGameMock } = worker;

    try {
      const { runId, assets } = await seedCompletedDraft(first);
      const controller = createFullCourtTestController({
        db: first,
        assets,
        worker,
      });
      await controller.load();
      expect(controller.error).toBeNull();
      expect(controller.playback).toBeNull();
      expect(controller.latestGame).toBeNull();

      await controller.advance(1, false, true);
      expect(controller.season?.checkpoint.completedThroughSlot).toBe(1);
      expect(controller.latestGame?.tape?.length).toBeGreaterThan(0);
      const broadcast = controller.playback;
      if (broadcast === null) throw new Error('Expected playback after watching game 1');
      const latest = controller.latestGame;
      if (latest === null) throw new Error('Expected a published game after watching game 1');
      expect(broadcast.game.result.seed).toBe(latest.result.seed);
      expect(broadcast.label).toContain('Game 1');
      expect(simulateSlotMock).toHaveBeenCalledTimes(1);

      await controller.advance(1, false, false);
      expect(controller.season?.checkpoint.completedThroughSlot).toBe(1);
      expect(controller.playback).toBe(broadcast);
      expect(simulateSlotMock).toHaveBeenCalledTimes(1);

      controller.closePlayback();
      expect(controller.playback).toBeNull();
      const watchedGameOne = broadcast.game;

      await controller.advance(1, false, false);
      expect(controller.season?.checkpoint.completedThroughSlot).toBe(2);
      expect(controller.playback).toBeNull();
      expect(controller.latestGame?.tape).toBeNull();
      expect(controller.latestGame?.result.seed).not.toBe(watchedGameOne.result.seed);

      const prevCalls = simulateSlotMock.mock.calls.length;
      simulateSlotMock.mockImplementationOnce((lock, checkpoint) => {
        const normal = simulateFullCourtSeasonSlot(lock, checkpoint, createEngineContext(), {
          record: false,
        });
        if (normal.kind !== 'simulated') throw new Error('Expected simulated slot');
        return Promise.resolve({
          ...normal,
          scores: normal.scores.map((score) =>
            score.homeTeamId === lock.season.userTeamId ||
            score.awayTeamId === lock.season.userTeamId
              ? { ...score, outcome: { kind: 'forfeit', losingSides: ['home'] } }
              : score,
          ),
          userGame: {
            kind: 'forfeit',
            sides: ['home'],
            winner: 'away',
            health: normal.userGame.health,
          },
        });
      });
      await controller.advance(1, true, true);
      expect(controller.season?.checkpoint.completedThroughSlot).toBe(3);
      expect(controller.latestGame).toBeNull();
      expect(controller.playback).toBeNull();
      expect(simulateSlotMock).toHaveBeenCalledTimes(prevCalls + 1);

      const callsBeforeRefresh = simulateSlotMock.mock.calls.length;
      controller.dispose();
      first.close();

      const reloaded = createFullCourtTestController({
        db: second,
        assets,
        worker,
      });
      await reloaded.load();
      expect(reloaded.season?.checkpoint.completedThroughSlot).toBe(3);
      expect(reloaded.latestGame).toBeNull();
      expect(reloaded.playback).toBeNull();
      expect(simulateSlotMock).toHaveBeenCalledTimes(callsBeforeRefresh);
      expect(simulateGameMock).toHaveBeenCalledTimes(0);

      expect(reloaded.season?.lock.season.runId).toBe(runId);
      reloaded.dispose();
    } finally {
      first.close();
      second.close();
    }
  });

  test('opens the broadcast for a watched playoff game and does not re-simulate on refresh', async () => {
    const { first, second } = openFullCourtTestPair('fc-controller-playoffs-reload');
    const worker = createFullCourtTestWorker();
    const { simulateGameMock } = worker;

    try {
      const { assets, lock } = await seedPlayoffReadyDraft(first, 'user-away-loses');

      const controller = createFullCourtTestController({
        db: first,
        assets,
        worker,
      });
      await controller.load();
      await controller.startPlayoffs();
      expect(controller.playoffs).not.toBeNull();
      expect((await first.fullCourtPlayoffs.get(lock.season.runId))?.saveSchemaVersion).toBe(
        FULL_COURT_PLAYOFFS_VERSION,
      );

      const gamesBeforeWatch = controller.playoffs?.checkpoint.games.length ?? 0;
      await controller.advance(1, false, true);
      expect(controller.playoffs?.checkpoint.games.length).toBeGreaterThan(gamesBeforeWatch);
      const broadcast = controller.playback;
      if (broadcast === null) throw new Error('Expected playback after watching a playoff game');
      expect(broadcast.game.tape?.length).toBeGreaterThan(0);
      expect(broadcast.label).toContain('First round');
      expect(broadcast.note).toContain('Playoffs');
      const gameCalls = simulateGameMock.mock.calls.length;

      controller.closePlayback();
      expect(controller.playback).toBeNull();

      controller.dispose();
      first.close();

      const reloaded = createFullCourtTestController({
        db: second,
        assets,
        worker,
      });
      await reloaded.load();
      expect(reloaded.playoffs?.checkpoint.games.length).toBe(
        controller.playoffs?.checkpoint.games.length,
      );
      expect(reloaded.playback).toBeNull();
      expect(simulateGameMock).toHaveBeenCalledTimes(gameCalls);
      reloaded.dispose();
    } finally {
      first.close();
      second.close();
    }
  });

  test('targets and persists postseason opponent film for the user series even when AI games sit ahead in the bracket', async () => {
    const { first, second } = openFullCourtTestPair('fc-controller-playoff-film');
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
      const target = controller.nextFilmTarget();
      if (preview === null || target === null) {
        throw new Error('Expected active playoff preview and film target');
      }
      expect(target).toEqual({
        kind: 'opponent-film',
        gameId: preview.gameId,
        opponentTeamId: preview.opponentTeamId,
      });

      await controller.purchaseReport(target);
      expect(
        controller.draft?.reports?.some(
          (report) =>
            report.target.kind === 'opponent-film' &&
            report.target.gameId === target.gameId &&
            report.target.opponentTeamId === target.opponentTeamId,
        ),
      ).toBe(true);

      controller.dispose();
      first.close();

      const reloaded = createFullCourtTestController({
        db: second,
        assets,
        worker,
      });
      await reloaded.load();
      expect(reloaded.nextFilmTarget()).toEqual(target);
      expect(
        reloaded.draft?.reports?.some(
          (report) =>
            report.target.kind === 'opponent-film' &&
            report.target.gameId === target.gameId &&
            report.target.opponentTeamId === target.opponentTeamId,
        ),
      ).toBe(true);
      reloaded.dispose();
    } finally {
      first.close();
      second.close();
    }
  });
});

describe('FullCourtController abandoned runs', () => {
  test('abandonRun clears the active save and returns to draft setup', async () => {
    const { first, second } = openFullCourtTestPair('fc-controller-abandon-run');
    const worker = createFullCourtTestWorker();
    try {
      const { runId, assets } = await seedCompletedDraft(first);
      const controller = createFullCourtTestController({
        db: first,
        assets,
        worker,
      });
      await controller.load();
      await controller.advance(1);
      expect(controller.error).toBeNull();
      expect(controller.season?.checkpoint.completedThroughSlot).toBe(1);
      expect(await repositoriesFor(first).fullCourtDraftRepository.loadActiveRunId()).toBe(runId);

      await controller.abandonRun();
      expect(controller.error).toBeNull();
      expect(controller.draft).toBeNull();
      expect(controller.season).toBeNull();
      expect(controller.playoffs).toBeNull();
      expect(controller.latestGame).toBeNull();
      expect(await repositoriesFor(first).fullCourtDraftRepository.loadActiveRunId()).toBeNull();
      controller.dispose();

      const reloaded = createFullCourtTestController({
        db: second,
        assets,
        worker,
      });
      await reloaded.load();
      expect(reloaded.draft).toBeNull();
      expect(reloaded.season).toBeNull();
      reloaded.dispose();
    } finally {
      first.close();
      second.close();
    }
  });
});

describe('FullCourtController run perks', () => {
  test('creates a seeded offer, buys a perk, and rerolls it', async () => {
    const { first, second } = openFullCourtTestPair('fc-controller-perks');
    const worker = createFullCourtTestWorker();
    try {
      const { assets } = await seedCompletedDraft(first);
      const repositories = repositoriesFor(first);
      const controller = createFullCourtTestController({
        db: first,
        assets,
        repositories,
        worker,
      });
      await controller.load();
      await controller.abandonRun();
      await controller.startDraft('standard', seedSchema.parse('3333333333333333'));
      expect(controller.error).toBeNull();
      const offers = controller.draft?.perkOffers ?? [];
      expect(offers).toHaveLength(4);
      expect(offers).toContain('second-opinion');
      await controller.purchasePerk('second-opinion');
      expect(controller.draft?.reports?.some((report) => report.kind === 'second-opinion')).toBe(
        true,
      );
      const before = controller.draft?.perkOffers;
      await controller.rerollPerks();
      expect(controller.draft?.perkRerollsUsed).toBe(1);
      expect(controller.draft?.perkOffers).not.toEqual(before);
      const boardBefore = controller.draft?.offer;
      await controller.rerollDraftOffer();
      expect(controller.draft?.boardRerollsUsed).toBe(1);
      expect(controller.draft?.offer).not.toEqual(boardBefore);
      controller.dispose();
    } finally {
      first.close();
      second.close();
    }
  });
});

describe('FullCourtController sandbox runs', () => {
  test('starts a six-player Sandbox run, finishes it, and resumes the season', async () => {
    const { first, second } = openFullCourtTestPair('fc-controller-sandbox-six');
    try {
      const { assets } = await seedCompletedDraft(first);
      const controller = createFullCourtTestController({ db: first, assets });
      await controller.load();
      await controller.abandonRun();
      await controller.startDraft('sandbox', seedSchema.parse('5555555555555555'));
      expect(controller.error).toBeNull();
      expect(controller.draft?.variant).toBe('sandbox');
      expect(controller.draft?.pool).toBeUndefined();
      expect(controller.draft?.offer).toBeUndefined();
      expect(controller.draft?.perkOffers).toHaveLength(4);

      for (const player of assets.catalog.candidates.slice(0, 6)) {
        await controller.editDraft('pick-full-court-player', player.playerVersionId);
      }
      expect(controller.error).toBeNull();
      expect(controller.draft?.picks).toHaveLength(6);
      await controller.editDraft('finish-full-court-draft');
      expect(controller.error).toBeNull();
      expect(controller.season?.checkpoint.completedThroughSlot).toBe(0);

      controller.dispose();
      first.close();
      const reloaded = createFullCourtTestController({ db: second, assets });
      await reloaded.load();
      expect(reloaded.error).toBeNull();
      expect(reloaded.draft?.variant).toBe('sandbox');
      expect(reloaded.draft?.picks).toHaveLength(6);
      expect(reloaded.season?.checkpoint.completedThroughSlot).toBe(0);
      reloaded.dispose();
    } finally {
      first.close();
      second.close();
    }
  });

  test('resumes a ten-player Sandbox draft before the season starts', async () => {
    const { first, second } = openFullCourtTestPair('fc-controller-sandbox-ten');
    try {
      const seeded = await seedCompletedDraft(first);
      const catalog = buildCapRushTestCatalog();
      const assets = {
        ...seeded.assets,
        catalog,
        catalogSource: capRushTestCatalogSource(catalog),
      };
      const controller = createFullCourtTestController({ db: first, assets });
      await controller.load();
      await controller.abandonRun();
      await controller.startDraft('sandbox', seedSchema.parse('6666666666666666'));
      for (const player of catalog.candidates.slice(0, FULL_COURT_SANDBOX_MAX_ROSTER_SIZE)) {
        await controller.editDraft('pick-full-court-player', player.playerVersionId);
      }
      expect(controller.error).toBeNull();
      expect(controller.draft?.picks).toHaveLength(FULL_COURT_SANDBOX_MAX_ROSTER_SIZE);
      expect(controller.draft?.money.startingWarChestDollars).toBe(
        FULL_COURT_SANDBOX_PERK_ALLOWANCE_DOLLARS,
      );

      controller.dispose();
      first.close();
      const reloaded = createFullCourtTestController({ db: second, assets });
      await reloaded.load();
      expect(reloaded.error).toBeNull();
      expect(reloaded.draft?.variant).toBe('sandbox');
      expect(reloaded.draft?.picks).toHaveLength(FULL_COURT_SANDBOX_MAX_ROSTER_SIZE);
      expect(reloaded.draft?.stage).toBe('drafting');
      expect(reloaded.season).toBeNull();
      reloaded.dispose();
    } finally {
      first.close();
      second.close();
    }
  });
});
