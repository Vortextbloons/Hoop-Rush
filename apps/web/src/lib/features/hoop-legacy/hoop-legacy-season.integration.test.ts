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
import { hoopLegacyLeagueFieldOf } from '@hoop-rush/application/hoop-legacy';
import { hoopLegacyStandings } from '@hoop-rush/engine';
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
    const scoringLeaders = reloaded.season.summary?.leaders.find((group) => group.id === 'scoring');
    expect(scoringLeaders?.rows.length ?? 0).toBeGreaterThan(0);
    expect(scoringLeaders?.rows.every((row) => typeof row.playerId === 'string')).toBe(true);
    expect(scoringLeaders?.rows.some((row) => row.playerExternalId !== undefined)).toBe(true);
    const controlledFranchiseId = reloaded.universe.career?.team.id ?? null;
    const controlledPlayoffGames = (await repository.listPlayoffGames(UNIVERSE_ID)).filter(
      (game) =>
        controlledFranchiseId !== null &&
        (game.homeFranchiseId === controlledFranchiseId ||
          game.awayFranchiseId === controlledFranchiseId),
    );
    const restoredLast = reloaded.season.lastResult;
    if (restoredLast === null) throw new Error('Expected the reopened last result');
    const controlledRegularFacts = facts
      .map((row) => row.facts)
      .filter(
        (rowFacts) =>
          controlledFranchiseId !== null &&
          (rowFacts.homeFranchiseId === controlledFranchiseId ||
            rowFacts.awayFranchiseId === controlledFranchiseId),
      )
      .sort((left, right) => left.scheduleOrder - right.scheduleOrder);
    if (controlledPlayoffGames.length > 0) {
      const latest = controlledPlayoffGames.reduce((left, right) =>
        right.dayOffset >= left.dayOffset ? right : left,
      );
      expect(restoredLast.fixture.id).toBe(latest.gameId);
    } else {
      const latestRegular = controlledRegularFacts[controlledRegularFacts.length - 1];
      if (latestRegular === undefined) throw new Error('Expected a controlled regular game');
      expect(restoredLast.fixture.id).toBe(latestRegular.fixtureId);
    }

    // Season reads only after selection, in bounded pages, with one lazy box.
    let pages = 0;
    let boxReads = 0;
    const pageLimits: number[] = [];
    const listGameFacts = repository.listGameFacts.bind(repository);
    const getGameFacts = repository.getGameFacts.bind(repository);
    repository.listGameFacts = (universeId, offset, limit, seasonKey) => {
      pages += 1;
      pageLimits.push(limit ?? 50);
      return listGameFacts(universeId, offset, limit, seasonKey);
    };
    repository.getGameFacts = (universeId, fixtureId) => {
      boxReads += 1;
      return getGameFacts(universeId, fixtureId);
    };
    expect(pages).toBe(0);

    const seasonReadStarted = Bun.nanoseconds();
    await reopened.selectCareerDestination('season');
    const seasonReadMs = (Bun.nanoseconds() - seasonReadStarted) / 1_000_000;
    const seasonDestination = requireCareer(reopened.view).seasonDestination;
    if (seasonDestination === undefined || seasonDestination === null) {
      throw new Error('Expected the Season destination after reload');
    }
    expect(seasonDestination.final).toBe(true);
    expect(seasonDestination.standingsLabel).toBe('Final');
    expect(seasonDestination.standingsNote).toBe('Final standings from the saved season.');
    expect(seasonDestination.calendar.length).toBe(82);
    expect(seasonDestination.statLine).toEqual(reloaded.season.statLine);
    expect(pages).toBeGreaterThan(0);
    expect(pages).toBeLessThanOrEqual(13);
    expect(pageLimits.every((limit) => limit > 0 && limit <= 100)).toBe(true);
    expect(boxReads).toBe(0);

    // The displayed final table agrees with the canonical engine accounting.
    const canonical = hoopLegacyStandings(
      hoopLegacyLeagueFieldOf(roster),
      facts.map((row) => row.facts),
    );
    const byTeam = new Map(
      [...seasonDestination.standings.east, ...seasonDestination.standings.west].map((row) => [
        row.team.id,
        row,
      ]),
    );
    for (const row of [...canonical.east, ...canonical.west]) {
      const view = byTeam.get(row.teamId);
      expect(view?.wins).toBe(row.wins);
      expect(view?.losses).toBe(row.losses);
      expect(view?.seedLabel).toBe(`No. ${String(row.seed)}`);
      expect(view?.qualified).toBe(row.qualified);
      expect(view?.pointDifferentialLabel).toBe(
        row.pointDifferential > 0
          ? `+${String(row.pointDifferential)}`
          : String(row.pointDifferential),
      );
    }
    expect(seasonDestination.standings).toEqual(summary.standings);

    // An earlier saved box opens without replaying a tape or reading the season again.
    const earlier = controlledRegularFacts[0];
    if (earlier === undefined) throw new Error('Expected an earlier controlled game');
    await reopened.openSeasonBox(earlier.fixtureId);
    const openedBox = requireCareer(reopened.view).seasonDestination?.box;
    if (openedBox === undefined || openedBox === null) throw new Error('Expected the saved box');
    expect(openedBox.score).toEqual({
      home: earlier.homePoints,
      away: earlier.awayPoints,
      overtimePeriods: earlier.overtimePeriods,
    });
    expect(openedBox.homePlayers.length).toBe(earlier.playerStats.home.length);
    expect(openedBox.awayPlayers.length).toBe(earlier.playerStats.away.length);
    expect(openedBox.homePlayers[0]?.points).toBe(earlier.playerStats.home[0]?.points);
    expect(boxReads).toBe(1);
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
        seasonDestinationReadMs: Math.round(seasonReadMs),
        seasonFactPages: pages,
      }),
    );
  } finally {
    await db.delete();
    db.close();
  }
}, 180_000);
