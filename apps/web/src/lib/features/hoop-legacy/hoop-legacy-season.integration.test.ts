import '../../../../../../packages/persistence/src/test-setup.ts';
import { afterEach, expect, test } from 'bun:test';
import type {
  EraSimulationProfile,
  HoopLegacyApproachChoice,
  ModernRoster,
} from '@hoop-rush/data-contracts';
import {
  hoopRushManifestSchema,
  parseEraSimulationProfile,
  parseModernRoster,
  seedSchema,
  startingRosterEntryFor,
} from '@hoop-rush/data-contracts';
import { HoopRushDatabase, createHoopLegacyUniverseRepository } from '@hoop-rush/persistence';
import Dexie from 'dexie';
import {
  resetIndexedDb,
  restoreIndexedDb,
  testDatabaseName,
} from '../../../../../../packages/persistence/src/testing/repo-test-support.ts';
import { HoopLegacyController } from './hoop-legacy-controller.svelte.ts';
import { createEngineHoopLegacyWorker } from './hoop-legacy-test-worker.js';
import type { HoopLegacyCareerState, HoopLegacyViewState } from './hoop-legacy-view.js';

const UNIVERSE_ID = 'legacy-season-integration';
const SEED = seedSchema.parse('0123456789abcdef'.repeat(2));
const CREATED_AT = '2026-11-28T12:00:00.000Z';
const APPROACHES: readonly HoopLegacyApproachChoice[] = [
  'scoring-load',
  'creation-load',
  'defensive-assignment',
];

const MANIFEST = hoopRushManifestSchema.parse(
  await Bun.file(new URL('../../../../static/data/manifest.json', import.meta.url)).json(),
);

afterEach(restoreIndexedDb);

function installTestEnvironment(): void {
  resetIndexedDb();
  Dexie.dependencies.indexedDB = globalThis.indexedDB;
  Dexie.dependencies.IDBKeyRange = globalThis.IDBKeyRange;
}

function requireCareer(view: HoopLegacyViewState): HoopLegacyCareerState {
  if (view.phase !== 'career') throw new Error(`Expected a career view, got ${view.phase}`);
  return view;
}

test('plays a complete saved regular season, postseason, and summary, then reopens it', async () => {
  installTestEnvironment();
  const db = new HoopRushDatabase(testDatabaseName('hoop-legacy-season-integration'));
  await db.open();
  try {
    const entry = startingRosterEntryFor(MANIFEST, '2020s');
    const profileEntry = MANIFEST.eraSimulationProfiles.find(
      (profile) => profile.eraId === '2020s',
    );
    if (entry === null || profileEntry === undefined) throw new Error('Modern data is missing');
    const roster: ModernRoster = parseModernRoster(
      await Bun.file(new URL(`../../../../static/data/${entry.url}`, import.meta.url)).json(),
    );
    const profile: EraSimulationProfile = parseEraSimulationProfile(
      await Bun.file(
        new URL(`../../../../static/data/${profileEntry.url}`, import.meta.url),
      ).json(),
    );

    const repository = createHoopLegacyUniverseRepository(db);
    let batchCommits = 0;
    let batchCommitMs = 0;
    let maxBatchCommitMs = 0;
    async function measureCommit<T>(commit: () => Promise<T>): Promise<T> {
      const started = Bun.nanoseconds();
      const result = await commit();
      const elapsed = (Bun.nanoseconds() - started) / 1_000_000;
      batchCommits += 1;
      batchCommitMs += elapsed;
      maxBatchCommitMs = Math.max(maxBatchCommitMs, elapsed);
      return result;
    }
    const commitSeasonBatch = repository.commitSeasonBatch.bind(repository);
    const commitPlayoffBatch = repository.commitPlayoffBatch.bind(repository);
    repository.commitSeasonBatch = (input) => measureCommit(() => commitSeasonBatch(input));
    repository.commitPlayoffBatch = (input) => measureCommit(() => commitPlayoffBatch(input));
    const controller = new HoopLegacyController({
      repository,
      universeId: UNIVERSE_ID,
      loadManifest: () => Promise.resolve(MANIFEST),
      loadRoster: () => Promise.resolve(roster),
      loadProfile: () => Promise.resolve(profile),
      loadPortraitLibrary: () => Promise.resolve(null),
      createWorker: () => createEngineHoopLegacyWorker(),
      createSeed: () => SEED,
      nowIso: () => CREATED_AT,
    });

    const started = Bun.nanoseconds();
    await controller.load();
    controller.selectEra('2020s');
    await controller.continueFromSetup();
    controller.setIdentity({ firstName: 'Season', lastName: 'Journey' });
    await controller.startCareer();
    await controller.continueToCareer();
    expect(requireCareer(controller.view).season.stage).toBe('regular-season');

    let decisions = 0;
    let watched = false;
    for (let guard = 0; guard < 40; guard += 1) {
      const before = requireCareer(controller.view);
      if (before.season.stage === 'complete') break;
      await controller.simulateCareer();
      const career = requireCareer(controller.view);
      if (career.season.stage === 'complete') break;
      const decision = career.season.decision;
      if (decision === null) {
        throw new Error('Simulate career stopped without a decision or a completed season');
      }
      decisions += 1;
      controller.selectApproach(APPROACHES[decisions % APPROACHES.length] ?? 'scoring-load');
      if (!watched) {
        watched = true;
        await controller.watchDecision();
        expect(controller.playback).not.toBeNull();
        controller.dismissPlayback();
      } else {
        await controller.simulateDecision();
      }
    }
    const elapsedMs = (Bun.nanoseconds() - started) / 1_000_000;

    const completed = requireCareer(controller.view);
    expect(completed.season.stage).toBe('complete');
    expect(completed.season.summary).not.toBeNull();
    const summary = completed.season.summary;
    if (summary === null) throw new Error('Expected the season summary');
    expect(summary.awards.length).toBeGreaterThan(0);
    expect(summary.standings.east.length).toBe(15);
    expect(summary.standings.west.length).toBe(15);
    expect(summary.playerRecap).not.toBeNull();
    expect(decisions).toBeGreaterThan(0);
    expect(batchCommits).toBeGreaterThan(0);

    const facts = await db.hoopLegacyGameFacts.toArray();
    const playoffFacts = await db.hoopLegacyPlayoffGames.toArray();
    const factsBytes = JSON.stringify(facts).length;
    const playoffBytes = JSON.stringify(playoffFacts).length;
    expect(facts.length).toBe(1230);
    expect(playoffFacts.length).toBeGreaterThan(0);

    controller.dispose();

    const coldStarted = Bun.nanoseconds();
    const reopened = new HoopLegacyController({
      repository,
      universeId: UNIVERSE_ID,
      loadManifest: () => Promise.resolve(MANIFEST),
      loadRoster: () => Promise.reject(new Error('should not load packaged roster')),
      loadProfile: () => Promise.reject(new Error('should not load packaged profile')),
      loadPortraitLibrary: () => Promise.resolve(null),
      createWorker: () => createEngineHoopLegacyWorker(),
    });
    await reopened.load();
    const coldLoadMs = (Bun.nanoseconds() - coldStarted) / 1_000_000;
    const reloaded = requireCareer(reopened.view);
    expect(reloaded.season.stage).toBe('complete');
    expect(reloaded.season.summary?.headline).toBe(summary.headline);
    const controlledFranchiseId = reloaded.universe.career?.team.id ?? null;
    const controlledPlayoffGames = (await repository.listPlayoffGames(UNIVERSE_ID)).filter(
      (game) =>
        controlledFranchiseId !== null &&
        (game.homeFranchiseId === controlledFranchiseId ||
          game.awayFranchiseId === controlledFranchiseId),
    );
    const restoredLast = reloaded.season.lastResult;
    if (restoredLast === null) throw new Error('Expected the reopened last result');
    if (controlledPlayoffGames.length > 0) {
      const latest = controlledPlayoffGames.reduce((left, right) =>
        right.dayOffset >= left.dayOffset ? right : left,
      );
      expect(restoredLast.fixture.id).toBe(latest.gameId);
    } else {
      const controlledRegularFacts = facts
        .map((row) => row.facts)
        .filter(
          (rowFacts) =>
            controlledFranchiseId !== null &&
            (rowFacts.homeFranchiseId === controlledFranchiseId ||
              rowFacts.awayFranchiseId === controlledFranchiseId),
        )
        .sort((left, right) => left.scheduleOrder - right.scheduleOrder);
      const latestRegular = controlledRegularFacts[controlledRegularFacts.length - 1];
      if (latestRegular === undefined) throw new Error('Expected a controlled regular game');
      expect(restoredLast.fixture.id).toBe(latestRegular.fixtureId);
    }
    reopened.dispose();

    console.log(
      JSON.stringify({
        flowMs: Math.round(elapsedMs),
        coldLoadMs: Math.round(coldLoadMs),
        decisions,
        batchCommits,
        averageBatchCommitMs: Number((batchCommitMs / Math.max(1, batchCommits)).toFixed(2)),
        maxBatchCommitMs: Number(maxBatchCommitMs.toFixed(2)),
        regularFacts: facts.length,
        playoffFacts: playoffFacts.length,
        regularFactsBytes: factsBytes,
        playoffFactsBytes: playoffBytes,
      }),
    );
  } finally {
    await db.delete();
    db.close();
  }
}, 180_000);
