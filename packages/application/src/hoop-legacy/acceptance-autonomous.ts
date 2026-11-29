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
  createHoopLegacyUniverse,
  openHoopLegacyLeagueHistory,
  openHoopLegacySeason,
} from './index.ts';
import { MemoryHoopLegacySeasonRepository, createSeasonSimulators } from './season-test-support.ts';

const seasons = Number(process.argv[2] ?? '10');
const roster = parseModernRoster(
  await Bun.file(
    new URL('../../../../apps/web/static/data/modern-roster.json', import.meta.url),
  ).json(),
);
const profile = eraSimulationProfileSchema.parse(
  await Bun.file(
    new URL('../../../../apps/web/static/data/era-sim/2020s.json', import.meta.url),
  ).json(),
);
const repository = new MemoryHoopLegacySeasonRepository();
const universeId = 'legacy-autonomous-acceptance';
await createHoopLegacyUniverse(
  {
    universeId,
    universeKind: 'standard',
    seed: seedSchema.parse('fedcba9876543210'.repeat(2)),
    roster,
    profile,
    createdAtIso: '2026-11-28T12:00:00.000Z',
  },
  { repository },
);
const dependencies = { repository, ...createSeasonSimulators() };
const started = Bun.nanoseconds();
let storedBytes = 0;
let regularGames = 0;
let playoffGames = 0;
for (let seasonIndex = 0; seasonIndex < seasons; seasonIndex += 1) {
  let season = await openHoopLegacySeason({ universeId }, dependencies);
  if (season === null) throw new Error('missing season');
  for (let batch = 0; batch < 40 && season.stage === 'regular-season'; batch += 1) {
    const outcome = await advanceHoopLegacySeason(
      {
        universeId,
        expectedRevision: season.universe.revision,
        expectedFixtureIndex: season.universe.nextFixtureIndex,
        commandId: `auto-${String(seasonIndex)}-regular-${String(batch)}`,
        maxFixtures: 64,
        committedAtIso: '2026-11-28T14:00:00.000Z',
      },
      dependencies,
    );
    if (outcome.kind === 'stale') throw new Error('stale regular');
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
        committedAtIso: '2026-11-28T14:00:00.000Z',
      },
      dependencies,
    );
    if (outcome.kind === 'stale') throw new Error('stale playoff');
    season = outcome;
    if (outcome.kind === 'season-complete') break;
  }
  if (season.stage !== 'complete') {
    throw new Error(`season ${String(seasonIndex)} did not complete`);
  }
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
    dependencies,
  );
  if (offseason.kind !== 'committed') throw new Error('offseason failed');
  regularGames += HOOP_LEGACY_SEASON_FIXTURE_COUNT;
  playoffGames += season.playoffGamesPlayed;
  storedBytes += JSON.stringify([...repository.editions.values()]).length;
  console.log(
    `season ${String(seasonIndex + 1)} done ${String(season.universe.seasonKey)} rev ${String(offseason.universe.revision)} league v${String(offseason.universe.league?.version)} roster ${String(offseason.universe.league?.version === 2 ? offseason.universe.league.teams.reduce((sum, team) => sum + team.roster.length, 0) : 0)}`,
  );
}
const elapsed = (Bun.nanoseconds() - started) / 1_000_000_000;
const history = await openHoopLegacyLeagueHistory({ universeId }, dependencies);
const factBytes = JSON.stringify([...repository.facts.values()]).length;
const playoffBytes = JSON.stringify([...repository.playoffGames.values()]).length;
const universeBytes = JSON.stringify(history?.universe).length;
console.log(
  JSON.stringify(
    {
      seasons,
      finalSeasonKey: history?.universe.seasonKey,
      editions: history?.editions.length,
      regularGames,
      playoffGames,
      realEngineGames: repository.facts.size + repository.playoffGames.size,
      fixtures: regularGames,
      factBytes,
      playoffBytes,
      editionBytes: storedBytes,
      universeBytes,
      elapsedSeconds: Math.round(elapsed),
    },
    null,
    2,
  ),
);
