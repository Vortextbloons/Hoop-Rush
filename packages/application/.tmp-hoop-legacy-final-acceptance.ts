import '../persistence/node_modules/fake-indexeddb/auto/index.js';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import {
  HOOP_LEGACY_SEASON_FIXTURE_COUNT,
  eraSimulationProfileSchema,
  parseModernRoster,
  seedSchema,
} from '@hoop-rush/data-contracts';
import {
  advanceHoopLegacyOffseason,
  advanceHoopLegacyPlayoffs,
  advanceHoopLegacySeason,
  createHoopLegacyUniverseInLibrary,
  exportHoopLegacyUniverse,
  openHoopLegacyLeagueHistory,
  openHoopLegacySeason,
} from './src/hoop-legacy/index.ts';
import {
  HoopRushDatabase,
  createHoopLegacyLibraryRepository,
  createHoopLegacyUniverseRepository,
} from '../persistence/src/index.ts';
import { createSeasonSimulators } from './src/hoop-legacy/season-test-support.ts';

const requestedSeasons = Number(process.argv[2] ?? '10');
assert.equal(requestedSeasons, 10, 'this acceptance must complete ten autonomous seasons');
const roster = parseModernRoster(
  await Bun.file('./apps/web/static/data/modern-roster.json').json(),
);
const profile = eraSimulationProfileSchema.parse(
  await Bun.file('./apps/web/static/data/era-sim/2020s.json').json(),
);
const universeId = 'legacy-v1-long-save-roundtrip';
const sourceDb = new HoopRushDatabase(`${universeId}-source`);
await sourceDb.open();
const source = {
  db: sourceDb,
  universe: createHoopLegacyUniverseRepository(sourceDb),
  library: createHoopLegacyLibraryRepository(sourceDb),
};
const simulators = createSeasonSimulators();
const committedAtIso = '2026-11-28T14:00:00.000Z';
const seasonDependencies = { repository: source.universe, ...simulators };
const runStarted = performance.now();
let regularGames = 0;
let playoffGames = 0;

try {
  await createHoopLegacyUniverseInLibrary(
    {
      name: 'V1 Ten Season Acceptance',
      universeId,
      universeKind: 'standard',
      seed: seedSchema.parse('fedcba9876543210'.repeat(2)),
      roster,
      profile,
      createdAtIso: '2026-11-28T12:00:00.000Z',
    },
    { universe: source.universe, library: source.library, nowIso: () => committedAtIso },
  );

  for (let seasonIndex = 0; seasonIndex < requestedSeasons; seasonIndex += 1) {
    let season = await openHoopLegacySeason({ universeId }, seasonDependencies);
    assert.ok(season, `season ${seasonIndex + 1} opens`);
    for (let batch = 0; batch < 40 && season.stage === 'regular-season'; batch += 1) {
      const outcome = await advanceHoopLegacySeason(
        {
          universeId,
          expectedRevision: season.universe.revision,
          expectedFixtureIndex: season.universe.nextFixtureIndex,
          commandId: `auto-${String(seasonIndex)}-regular-${String(batch)}`,
          maxFixtures: 64,
          committedAtIso,
        },
        seasonDependencies,
      );
      assert.notEqual(outcome.kind, 'stale', 'regular season command must not be stale');
      season = outcome;
      if (outcome.kind !== 'committed') break;
    }
    for (let batch = 0; batch < 30 && season.stage === 'postseason'; batch += 1) {
      const outcome = await advanceHoopLegacyPlayoffs(
        {
          universeId,
          expectedRevision: season.universe.revision,
          expectedPlayoffGames: season.checkpoint.playoffGamesPlayed,
          commandId: `auto-${String(seasonIndex)}-playoff-${String(batch)}`,
          maxGames: 30,
          committedAtIso,
        },
        seasonDependencies,
      );
      assert.notEqual(outcome.kind, 'stale', 'postseason command must not be stale');
      season = outcome;
      if (outcome.kind === 'season-complete') break;
    }
    assert.equal(season.stage, 'complete', `season ${seasonIndex + 1} completes`);
    regularGames += HOOP_LEGACY_SEASON_FIXTURE_COUNT;
    playoffGames += season.playoffGamesPlayed;
    const offseason = await advanceHoopLegacyOffseason(
      {
        universeId,
        expectedRevision: season.universe.revision,
        expectedSeasonKey: season.universe.seasonKey,
        commandId: `auto-${String(seasonIndex)}-offseason`,
        committedAtIso: '2026-11-28T15:00:00.000Z',
        career: null,
        trades: [],
        waivers: [],
      },
      seasonDependencies,
    );
    assert.equal(offseason.kind, 'committed', `offseason ${seasonIndex + 1} commits`);
    console.log(
      `season ${seasonIndex + 1}/10 complete ${season.universe.seasonKey}; revisions ${offseason.universe.revision}; persisted game facts ${await sourceDb.hoopLegacyGameFacts.count()}`,
    );
  }

  const sourceUniverse = await source.universe.open(universeId);
  const sourceCheckpoint = await source.universe.openSeason(universeId);
  assert.ok(sourceUniverse, 'source universe persists');
  assert.ok(sourceCheckpoint, 'source active checkpoint persists');
  assert.equal(sourceUniverse.seasonNumber, 11, 'ten offseasons started season eleven');
  assert.equal(sourceUniverse.nextFixtureIndex, 0, 'active season starts at fixture zero');
  assert.equal(sourceCheckpoint.stage, 'regular-season', 'active checkpoint is regular season');
  const history = await openHoopLegacyLeagueHistory({ universeId }, seasonDependencies);
  assert.ok(history);
  assert.equal(history.editions.length, 10, 'ten immutable editions are archived');

  const exportStarted = performance.now();
  const backup = await exportHoopLegacyUniverse(
    { universeId },
    { repository: source.library, nowIso: () => '2026-11-28T16:00:00.000Z' },
  );
  const exportMs = performance.now() - exportStarted;
  assert.equal(backup.byteLength, new TextEncoder().encode(backup.json).byteLength);
  assert.ok(backup.byteLength < 160 * 1024 * 1024, 'application backup stays within its cap');
  assert.equal(backup.bundle.universe.universeId, universeId);
  assert.equal(backup.bundle.universe.nextFixtureIndex, 0);
  assert.equal(backup.bundle.season?.seasonKey, sourceUniverse.seasonKey);
  assert.equal(backup.bundle.season?.stage, 'regular-season');
  assert.equal(backup.bundle.seasonEditions.length, 10);
  assert.equal(backup.bundle.gameFacts.length, regularGames);
  assert.equal(backup.bundle.playoffGames.length, playoffGames);
  const oldSeasonKey = history.editions[0]?.seasonKey;
  assert.ok(oldSeasonKey, 'oldest edition has a season key');
  const sourceOldFacts = await source.universe.listGameFacts(
    universeId,
    0,
    HOOP_LEGACY_SEASON_FIXTURE_COUNT,
    oldSeasonKey,
  );
  assert.equal(sourceOldFacts.length, HOOP_LEGACY_SEASON_FIXTURE_COUNT);
  const sourceOldInjuryFact = sourceOldFacts.find((facts) => facts.injuries.length > 0);
  assert.ok(sourceOldInjuryFact, 'old autonomous season produced injury facts');
  const backupOldInjuryFact = backup.bundle.gameFacts.find(
    (facts) => facts.fixtureId === sourceOldInjuryFact.fixtureId,
  );
  assert.ok(backupOldInjuryFact, 'backup carries old injury fact');
  assert.deepEqual(backupOldInjuryFact.injuries, sourceOldInjuryFact.injuries);
  assert.deepEqual(backupOldInjuryFact.playerStats, sourceOldInjuryFact.playerStats);
  assert.deepEqual(backupOldInjuryFact.teamStats, sourceOldInjuryFact.teamStats);
  assert.deepEqual(backupOldInjuryFact.health.home.players, {});
  assert.deepEqual(backupOldInjuryFact.health.away.players, {});

  const backupFile = './.tmp-hoop-legacy-final-backup.json';
  await Bun.write(backupFile, backup.json);
  assert.equal(await Bun.file(backupFile).size, backup.byteLength);
  console.log(
    JSON.stringify(
      {
        status: 'SOURCE PASS',
        seasonsCompleted: requestedSeasons,
        completedRegularSeasonGames: regularGames,
        completedPlayoffGames: playoffGames,
        archivedEditions: history.editions.length,
        persistedGameFacts: await sourceDb.hoopLegacyGameFacts.count(),
        compactCommandRows: await sourceDb.hoopLegacyCommands.count(),
        firstArchivedSeason: oldSeasonKey,
        verifiedOldBoxFact: sourceOldInjuryFact.fixtureId,
        verifiedRetainedInjuryEvents: sourceOldInjuryFact.injuries.length,
        portableArchivedPlayerLoads: 'removed; box, team and injury facts retained',
        currentSeason: sourceUniverse.seasonKey,
        currentFixtureCursor: sourceUniverse.nextFixtureIndex,
        backupFile,
        backupBytes: backup.byteLength,
        backupMiB: Number((backup.byteLength / 1024 / 1024).toFixed(2)),
        backupLimitBytes: 160 * 1024 * 1024,
        exportMs: Number(exportMs.toFixed(1)),
        totalSimulationAndExportSeconds: Number(
          ((performance.now() - runStarted) / 1000).toFixed(1),
        ),
        memoryUsage: process.memoryUsage(),
      },
      null,
      2,
    ),
  );
} finally {
  sourceDb.close();
}
