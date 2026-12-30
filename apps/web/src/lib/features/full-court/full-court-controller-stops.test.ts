import { afterEach, describe, expect, test } from 'bun:test';
import Dexie from 'dexie';
import {
  FULL_COURT_HEALTH_VERSION,
  FULL_COURT_SEASON_SAVE_SCHEMA_VERSION,
  type FullCourtSeasonCheckpoint,
} from '@hoop-rush/data-contracts';
import type { FullCourtInjuryEvent } from '@hoop-rush/engine';
import {
  createFullCourtTestController,
  createFullCourtTestWorker,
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

describe('FullCourtController decision-aware simulation stops', () => {
  test('pauses a regular-season batch at the next scheduled review', async () => {
    const { first } = openFullCourtTestPair('fc-controller-review-stop');
    const worker = createFullCourtTestWorker();
    try {
      const { assets, lock } = await seedCompletedDraft(first);
      const healthByTeam: FullCourtSeasonCheckpoint['healthByTeam'] = {};
      for (const fixture of lock.season.games.filter((game) => game.slot === 19)) {
        for (const teamId of [fixture.homeTeamId, fixture.awayTeamId]) {
          healthByTeam[teamId] = {
            teamId,
            version: FULL_COURT_HEALTH_VERSION,
            throughDay: fixture.dayOffset,
            players: {},
          };
        }
      }
      await first.fullCourtSeasonCheckpoints.put({
        saveSchemaVersion: FULL_COURT_SEASON_SAVE_SCHEMA_VERSION,
        runId: lock.season.runId,
        checkpoint: {
          schemaVersion: FULL_COURT_SEASON_SAVE_SCHEMA_VERSION,
          runId: lock.season.runId,
          lockDigest: lock.digest,
          completedThroughSlot: 19,
          healthByTeam,
        },
      });

      const controller = createFullCourtTestController({
        db: first,
        assets,
        worker,
      });
      await controller.load();
      expect(controller.season?.checkpoint.completedThroughSlot).toBe(19);

      await controller.advance(25, false, false, { stopAtReview: true });
      expect(controller.season?.checkpoint.completedThroughSlot).toBe(20);
      expect(controller.notice?.stop).toEqual({ kind: 'review', slot: 20 });
      expect(controller.notice?.title).toContain('Scheduled review');
      expect(controller.simTicker.length).toBe(1);
      expect(controller.simTicker[0]?.slot).toBe(20);
      expect(controller.simTicker[0]?.scoreLabel).toContain('–');
      controller.dispose();
    } finally {
      first.close();
    }
  });

  test('pauses a regular-season batch after the first actionable user injury', async () => {
    const { first } = openFullCourtTestPair('fc-controller-injury-stop');
    let injected = false;
    const worker = createFullCourtTestWorker({
      mapSlotOutcome: (outcome, lock) => {
        if (injected || outcome.kind !== 'simulated' || outcome.userGame.kind !== 'played') {
          return outcome;
        }
        const userTeamId = lock.season.userTeamId;
        const userTeam = lock.season.teams.find((team) => team.teamId === userTeamId);
        const player = userTeam?.roster[0];
        const userHealth = outcome.checkpoint.healthByTeam[userTeamId];
        if (player === undefined || userHealth === undefined) {
          throw new Error('Missing injury test inputs');
        }
        const nextFixture = lock.season.games.find(
          (game) =>
            game.slot === outcome.checkpoint.completedThroughSlot + 1 &&
            (game.homeTeamId === userTeamId || game.awayTeamId === userTeamId),
        );
        const availableFromDay = (nextFixture?.dayOffset ?? userHealth.throughDay) + 5;
        const injury: FullCourtInjuryEvent = {
          teamId: userTeamId,
          playerId: player.playerId,
          playerVersionId: player.playerVersionId ?? 'test-version',
          cohortId: 'test-cohort',
          onsetDay: userHealth.throughDay,
          gamesMissed: 3,
          availableFromDay,
          projected: false,
        };
        injected = true;
        return {
          ...outcome,
          userGame: { ...outcome.userGame, injuries: [injury] },
          checkpoint: {
            ...outcome.checkpoint,
            healthByTeam: {
              ...outcome.checkpoint.healthByTeam,
              [userTeamId]: {
                ...userHealth,
                players: {
                  ...userHealth.players,
                  [player.playerId]: { loadBasisPoints: 0, availableFromDay },
                },
              },
            },
          },
        };
      },
    });
    try {
      const { assets, lock } = await seedCompletedDraft(first);
      const controller = createFullCourtTestController({
        db: first,
        assets,
        worker,
      });
      await controller.load();
      const userTeam = lock.season.teams.find((team) => team.teamId === lock.season.userTeamId);
      const player = userTeam?.roster[0];
      if (player === undefined) throw new Error('Missing user player');

      await controller.advance(5, false, false, { stopAtInjury: true });
      expect(controller.season?.checkpoint.completedThroughSlot).toBe(1);
      expect(controller.notice?.stop).toMatchObject({
        kind: 'injury',
        slot: 1,
        playerIds: [player.playerId],
      });
      expect(controller.notice?.message).toContain('Out until day');

      await controller.advance(2);
      expect(controller.season?.checkpoint.completedThroughSlot).toBe(3);
      controller.dispose();
    } finally {
      first.close();
    }
  });

  test('playoff sims count user games and advance intervening AI games', async () => {
    const { first } = openFullCourtTestPair('fc-controller-playoff-user-games');
    const worker = createFullCourtTestWorker();
    try {
      const { assets, lock } = await seedPlayoffReadyDraft(first);
      const controller = createFullCourtTestController({
        db: first,
        assets,
        worker,
      });
      await controller.load();
      await controller.startPlayoffs();
      expect(controller.playoffs?.checkpoint.games.length).toBe(0);

      await controller.advance(2);
      const games = controller.playoffs?.checkpoint.games ?? [];
      const userGames = games.filter(
        (game) =>
          game.homeTeamId === lock.season.userTeamId || game.awayTeamId === lock.season.userTeamId,
      );
      expect(userGames).toHaveLength(2);
      expect(games.length).toBeGreaterThan(userGames.length);
      const stopKind = controller.notice?.stop.kind;
      expect(stopKind).toBe('game-limit');
      expect(controller.latestGame?.tape).toBeNull();
      controller.dispose();
    } finally {
      first.close();
    }
  });

  test('returns control at series end and resolves the next opponent before its first game', async () => {
    const { first } = openFullCourtTestPair('fc-controller-playoff-series-stop');
    const worker = createFullCourtTestWorker();
    try {
      const { assets, lock } = await seedPlayoffReadyDraft(first);
      const controller = createFullCourtTestController({
        db: first,
        assets,
        worker,
      });
      await controller.load();
      await controller.startPlayoffs();

      for (let attempt = 0; attempt < 4; attempt++) {
        await controller.advance(7);
        if (controller.notice?.stop.kind === 'series-complete') break;
      }
      const stop = controller.notice?.stop;
      expect(stop?.kind).toBe('series-complete');
      if (stop?.kind !== 'series-complete') return;

      const userTeamId = lock.season.userTeamId;
      const userGamesAfterSeries = (controller.playoffs?.checkpoint.games ?? []).filter(
        (game) => game.homeTeamId === userTeamId || game.awayTeamId === userTeamId,
      ).length;
      const gamesAfterSeries = controller.playoffs?.checkpoint.games.length ?? 0;

      await controller.advance(1);
      const gamesAfterAdvance = controller.playoffs?.checkpoint.games ?? [];
      const userGamesAfterAdvance = gamesAfterAdvance.filter(
        (game) => game.homeTeamId === userTeamId || game.awayTeamId === userTeamId,
      ).length;
      if (stop.won) {
        expect(controller.notice?.stop.kind).toBe('opponent-change');
        expect(userGamesAfterAdvance).toBe(userGamesAfterSeries);
      } else {
        expect(gamesAfterAdvance.length).toBeGreaterThan(gamesAfterSeries);
        expect(userGamesAfterAdvance).toBe(userGamesAfterSeries);
      }
      controller.dispose();
    } finally {
      first.close();
    }
  });

  test('batch-finishes AI-only bracket games after the user misses the playoffs', async () => {
    const { first } = openFullCourtTestPair('fc-controller-playoff-eliminated');
    const worker = createFullCourtTestWorker();
    try {
      const { assets, lock } = await seedPlayoffReadyDraft(first, 'miss-playoffs');
      const controller = createFullCourtTestController({
        db: first,
        assets,
        worker,
      });
      await controller.load();
      await controller.startPlayoffs();
      expect(controller.playoffs?.view.userOutcome.status).toBe('not-qualified');

      const before = controller.playoffs?.checkpoint.games.length ?? 0;
      await controller.advance(5);
      const games = controller.playoffs?.checkpoint.games ?? [];
      expect(games.length - before).toBe(5);
      expect(
        games.every(
          (game) =>
            game.homeTeamId !== lock.season.userTeamId &&
            game.awayTeamId !== lock.season.userTeamId,
        ),
      ).toBe(true);
      expect(controller.notice?.stop.kind).toBe('game-limit');
      expect(controller.latestGame).toBeNull();
      controller.dispose();
    } finally {
      first.close();
    }
  });
});
