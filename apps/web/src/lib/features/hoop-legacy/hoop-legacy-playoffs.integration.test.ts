import '../../../../../../packages/persistence/src/test-setup.ts';
import { afterEach, expect, test } from 'bun:test';
import type {
  EraSimulationProfile,
  HoopLegacyApproachChoice,
  HoopLegacyPlayoffGameFacts,
  HoopLegacyPregameDecision,
  ModernRoster,
} from '@hoop-rush/data-contracts';
import {
  hoopRushManifestSchema,
  parseEraSimulationProfile,
  parseModernRoster,
  seedSchema,
  startingRosterEntryFor,
} from '@hoop-rush/data-contracts';
import { openHoopLegacyPostseason, openHoopLegacySeason } from '@hoop-rush/application/hoop-legacy';
import { hoopLegacyStandardPresetBuild, type HoopLegacyPostseason } from '@hoop-rush/engine';
import { HoopRushDatabase, createHoopLegacyUniverseRepository } from '@hoop-rush/persistence';
import Dexie from 'dexie';
import {
  resetIndexedDb,
  restoreIndexedDb,
  testDatabaseName,
} from '../../../../../../packages/persistence/src/testing/repo-test-support.ts';
import { hoopLegacyInitialBuilderDraft } from './hoop-legacy-builder-presenter.js';
import { HoopLegacyController } from './hoop-legacy-controller.svelte.ts';
import { createEngineHoopLegacyWorker } from './hoop-legacy-test-worker.js';
import type {
  HoopLegacyCareerState,
  HoopLegacyPlayoffDestinationView,
  HoopLegacyViewState,
} from './hoop-legacy-view.js';

const UNIVERSE_ID = 'legacy-playoffs-integration';
// With the strong preset this seed places the prospect on San Antonio, the
// top-rated team in the 2026-27 snapshot, so a real sim reaches a controlled
// playoff decision instead of an AI-only bracket.
const SEED = seedSchema.parse('04'.repeat(16));
const INITIAL_BUILD = {
  ...hoopLegacyInitialBuilderDraft(),
  ratings: { ...hoopLegacyStandardPresetBuild().ratings },
  rise: null,
};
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

function requirePlayoffs(view: HoopLegacyCareerState): HoopLegacyPlayoffDestinationView {
  const playoffDestination = view.playoffDestination;
  if (playoffDestination == null) throw new Error('Expected the Playoffs destination');
  return playoffDestination;
}

function createController(
  repository: ReturnType<typeof createHoopLegacyUniverseRepository>,
  roster: ModernRoster,
  profile: EraSimulationProfile,
): HoopLegacyController {
  return new HoopLegacyController({
    repository,
    universeId: UNIVERSE_ID,
    loadManifest: () => Promise.resolve(MANIFEST),
    loadRoster: () => Promise.resolve(roster),
    loadProfile: () => Promise.resolve(profile),
    loadPortraitLibrary: () => Promise.resolve(null),
    createWorker: () => createEngineHoopLegacyWorker(),
    createSeed: () => SEED,
    nowIso: () => CREATED_AT,
    initialBuild: INITIAL_BUILD,
  });
}

/** The read path takes simulators, but a display read never calls them. */
const unusedSimulators = {
  simulateSeasonBatch: () => {
    throw new Error('the postseason read must not simulate');
  },
  simulatePlayoffFixture: () => {
    throw new Error('the postseason read must not simulate');
  },
};

function readPostseason(
  repository: ReturnType<typeof createHoopLegacyUniverseRepository>,
): Promise<HoopLegacyPostseason | null> {
  return openHoopLegacyPostseason(
    { universeId: UNIVERSE_ID },
    { repository, ...unusedSimulators },
  ).then((snapshot) => snapshot?.postseason ?? null);
}

function assertBracketMatches(
  view: HoopLegacyPlayoffDestinationView,
  postseason: HoopLegacyPostseason,
  series: HoopLegacyPostseason['series'][number],
): void {
  const highWins = series.games.filter((game) => game.winnerTeamId === series.highTeamId).length;
  const lowWins = series.games.filter((game) => game.winnerTeamId === series.lowTeamId).length;
  const bracketSeries = view.bracket
    .flatMap((round) => round.series)
    .find((entry) => entry.id === series.seriesId);
  if (bracketSeries === undefined) throw new Error('The bracket is missing the pending series');
  expect(bracketSeries.highWins).toBe(highWins);
  expect(bracketSeries.lowWins).toBe(lowWins);
  const played = view.matchup?.games.filter((game) => game.status === 'played') ?? [];
  expect(played.length).toBe(series.games.length);
  for (const row of played) {
    const fact = series.games.find((game) => game.gameId === row.id);
    if (fact === undefined) throw new Error(`The strip shows an unsaved game ${row.id}`);
    expect(row.homePoints).toBe(fact.homePoints);
    expect(row.awayPoints).toBe(fact.awayPoints);
    expect(row.finalLabel).toContain('Final');
  }
}

function assertPendingMatches(
  view: HoopLegacyPlayoffDestinationView,
  decision: HoopLegacyPregameDecision,
  postseason: HoopLegacyPostseason | null,
): void {
  expect(view.decision?.decisionId).toBe(decision.decisionId);
  expect(view.matchup?.round).toBe(decision.round ?? undefined);
  expect(view.matchup?.seriesSlot).toBe(decision.seriesSlot ?? undefined);
  expect(view.matchup?.nextGameOrdinal).toBe(decision.gameOrdinal ?? undefined);
  expect(view.matchup?.games.some((game) => game.status === 'next')).toBe(true);
  if (postseason === null) throw new Error('Expected a derived postseason read');
  const series = postseason.series.find(
    (entry) => entry.round === decision.round && entry.seriesSlot === decision.seriesSlot,
  );
  if (series === undefined) throw new Error('The pending decision has no saved series');
  assertBracketMatches(view, postseason, series);
}

function assertScoredGameMatches(
  view: HoopLegacyPlayoffDestinationView,
  facts: HoopLegacyPlayoffGameFacts,
  postseason: HoopLegacyPostseason | null,
  franchiseId: string,
): void {
  const row = view.matchup?.games.find((game) => game.id === facts.gameId);
  if (row === undefined) throw new Error('The strip is missing the committed game');
  expect(row.status).toBe('played');
  expect(row.homePoints).toBe(facts.homePoints);
  expect(row.awayPoints).toBe(facts.awayPoints);
  expect(row.won).toBe(facts.winnerFranchiseId === franchiseId);
  if (postseason === null) throw new Error('Expected a derived postseason after the commit');
  const series = postseason.series.find(
    (entry) => entry.round === facts.round && entry.seriesSlot === facts.seriesSlot,
  );
  if (series === undefined) throw new Error('The committed game has no saved series');
  assertBracketMatches(view, postseason, series);
  const lineGames = Number(view.playerLine?.gamesPlayed ?? '0');
  expect(lineGames).toBeGreaterThan(0);
  expect(lineGames).toBeLessThanOrEqual(series.games.length);
}

test('restores the exact pending decision and committed playoff games after a mid-series reload', async () => {
  installTestEnvironment();
  const db = new HoopRushDatabase(testDatabaseName('hoop-legacy-playoffs-integration'));
  await db.open();
  try {
    const entry = startingRosterEntryFor(MANIFEST, '2020s');
    const profileEntry = MANIFEST.eraSimulationProfiles.find(
      (profile) => profile.eraId === '2020s',
    );
    if (entry === null || profileEntry === undefined) throw new Error('Modern data is missing');
    const roster = parseModernRoster(
      await Bun.file(new URL(`../../../../static/data/${entry.url}`, import.meta.url)).json(),
    );
    const profile = parseEraSimulationProfile(
      await Bun.file(
        new URL(`../../../../static/data/${profileEntry.url}`, import.meta.url),
      ).json(),
    );
    const repository = createHoopLegacyUniverseRepository(db);
    const controller = createController(repository, roster, profile);
    await controller.load();
    controller.selectEra('2020s');
    await controller.continueFromSetup();
    controller.setIdentity({ firstName: 'Playoff', lastName: 'Journey' });
    await controller.startCareer();
    await controller.continueToCareer();

    let approachIndex = 0;
    let pending: HoopLegacyPregameDecision | null = null;
    for (let guard = 0; guard < 50; guard += 1) {
      const current = requireCareer(controller.view);
      if (current.season.stage === 'complete') break;
      await controller.simulateCareer();
      const after = requireCareer(controller.view);
      const checkpoint = await openHoopLegacySeason(
        { universeId: UNIVERSE_ID },
        { repository, ...unusedSimulators },
      );
      const decision = checkpoint?.checkpoint.pendingDecision ?? null;
      if (decision !== null && decision.phase === 'postseason') {
        pending = decision;
        break;
      }
      if (after.season.stage === 'complete') break;
      if (decision !== null) {
        controller.selectApproach(APPROACHES[approachIndex % APPROACHES.length] ?? 'scoring-load');
        approachIndex += 1;
        await controller.simulateDecision();
      }
    }
    if (pending === null) throw new Error('Expected a pending playoff decision');
    const franchiseId = requireCareer(controller.view).universe.career?.team.id ?? null;
    if (franchiseId === null) throw new Error('Expected a controlled franchise');

    await controller.selectCareerDestination('playoffs');
    const viewBefore = requirePlayoffs(requireCareer(controller.view));
    assertPendingMatches(viewBefore, pending, await readPostseason(repository));

    controller.dispose();
    const reopened = createController(repository, roster, profile);
    await reopened.load();
    const season = await openHoopLegacySeason(
      { universeId: UNIVERSE_ID },
      { repository, ...unusedSimulators },
    );
    const restoredDecision = season?.checkpoint.pendingDecision ?? null;
    if (restoredDecision === null) throw new Error('The reload lost the pending decision');
    expect(restoredDecision.decisionId).toBe(pending.decisionId);
    expect(restoredDecision.fixtureId).toBe(pending.fixtureId);
    await reopened.selectCareerDestination('playoffs');
    const restoredView = requirePlayoffs(requireCareer(reopened.view));
    expect(restoredView.headline).toBe(viewBefore.headline);
    expect(restoredView.bracket).toEqual(viewBefore.bracket);
    expect(restoredView.matchup?.games).toEqual(viewBefore.matchup?.games);
    assertPendingMatches(restoredView, restoredDecision, await readPostseason(repository));

    // Commit the pending game, then reload again to prove the score is exact.
    reopened.selectApproach(APPROACHES[approachIndex % APPROACHES.length] ?? 'scoring-load');
    await reopened.simulateDecision();
    const committed = requireCareer(reopened.view);
    const saved = (
      await repository.listPlayoffGames(UNIVERSE_ID, committed.universe.seasonLabel)
    ).find((game) => game.gameId === pending.fixtureId);
    if (saved === undefined) throw new Error('The committed playoff game is missing');
    const scoredView = requirePlayoffs(requireCareer(reopened.view));
    assertScoredGameMatches(scoredView, saved, await readPostseason(repository), franchiseId);

    reopened.dispose();
    const cold = createController(repository, roster, profile);
    await cold.load();
    await cold.selectCareerDestination('playoffs');
    const coldView = requirePlayoffs(requireCareer(cold.view));
    expect(coldView.matchup?.games.find((game) => game.id === pending.fixtureId)).toEqual(
      scoredView.matchup?.games.find((game) => game.id === pending.fixtureId),
    );
    expect(coldView.bracket).toEqual(scoredView.bracket);
    expect(coldView.decision?.decisionId ?? null).toBeNull();
    cold.dispose();
  } finally {
    await db.delete();
    db.close();
  }
}, 240_000);
