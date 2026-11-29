import {
  HOOP_LEGACY_SAVE_SCHEMA_VERSION,
  HOOP_LEGACY_UNIVERSE_BUNDLE_FORMAT,
  HOOP_LEGACY_UNIVERSE_BUNDLE_FORMAT_VERSION,
  eraSimulationProfileSchema,
  hoopLegacyBundleCommandSchema,
  hoopLegacyUniverseBundleSchema,
  idSchema,
  parseModernRoster,
  seedSchema,
  type HoopLegacyCareer,
  type HoopLegacySeasonCheckpoint,
  type HoopLegacyUniverse,
} from '@hoop-rush/data-contracts';
import {
  advanceHoopLegacyOffseason,
  advanceHoopLegacyPlayoffs,
  advanceHoopLegacySeason,
  buildHoopLegacySeasonFixtureRequest,
  createHoopLegacyUniverse,
  hoopLegacyGameFactsFromSimulation,
  openHoopLegacyCareer,
  openHoopLegacySeason,
  startHoopLegacyCareer,
  submitHoopLegacyPregameChoice,
} from '@hoop-rush/application/hoop-legacy';
import {
  createEngineContext,
  hoopLegacyRegularSeasonDayOffset,
  hoopLegacyStandardPresetBuild,
  simulateHoopLegacyHealthFixture,
} from '@hoop-rush/engine';
import {
  MemoryHoopLegacySeasonRepository,
  createSeasonSimulators,
} from 'file:///C:/Users/isaac/Desktop/DevProjects/Web%20Apps/Hoop%20Rush/packages/application/src/hoop-legacy/season-test-support.ts';

const repoRoot = 'C:/Users/isaac/Desktop/DevProjects/Web Apps/Hoop Rush';
const outRoot = 'C:/Users/isaac/AppData/Local/Temp/opencode';
const universeId = idSchema.parse('hoop-legacy-v1-verify');
const seed = seedSchema.parse('5eed1234abcd9876');
const createdAtIso = '2026-11-29T00:00:00.000Z';
const startedAtIso = '2026-11-29T00:10:00.000Z';
const committedAtIso = '2026-11-29T00:20:00.000Z';
const APPROACHES = ['scoring-load', 'creation-load', 'defensive-assignment'] as const;

const roster = parseModernRoster(
  await Bun.file(`${repoRoot}/apps/web/static/data/modern-roster.json`).json(),
);
const profile = eraSimulationProfileSchema.parse(
  await Bun.file(`${repoRoot}/apps/web/static/data/era-sim/2020s.json`).json(),
);

const repository = new MemoryHoopLegacySeasonRepository();
await createHoopLegacyUniverse(
  {
    universeId,
    universeKind: 'standard',
    seed,
    roster,
    profile,
    createdAtIso,
  },
  { repository },
);
const careerStart = await startHoopLegacyCareer(
  {
    universeId,
    expectedRevision: 0,
    commandId: 'v1-verify-career-command',
    build: hoopLegacyStandardPresetBuild({ displayName: 'Avery Stone' }),
    startedAtIso,
  },
  { repository },
);
if (careerStart.kind !== 'committed') throw new Error('fixture career did not commit');

const dependencies = { repository, ...createSeasonSimulators(createEngineContext()) };
const started = Date.now();

async function playToComplete(tag: string) {
  let season = await openHoopLegacySeason({ universeId }, dependencies);
  if (season === null) throw new Error('missing season');
  let choice = 0;
  for (let batch = 0; batch < 60 && season.stage === 'regular-season'; batch += 1) {
    const outcome = await advanceHoopLegacySeason(
      {
        universeId,
        expectedRevision: season.universe.revision,
        expectedFixtureIndex: season.universe.nextFixtureIndex,
        commandId: `${tag}-regular-${String(batch)}`,
        maxFixtures: 64,
        committedAtIso,
      },
      dependencies,
    );
    if (outcome.kind === 'stale') throw new Error('unexpected stale regular batch');
    season = outcome;
    if (outcome.kind !== 'committed' && outcome.kind !== 'replayed') break;
    if (outcome.pendingDecision !== null) {
      choice += 1;
      const picked = await submitHoopLegacyPregameChoice(
        {
          universeId,
          expectedRevision: outcome.universe.revision,
          commandId: `${tag}-choice-${String(choice)}`,
          decisionId: outcome.pendingDecision.decisionId,
          approach: APPROACHES[choice % APPROACHES.length] ?? 'scoring-load',
          committedAtIso,
        },
        dependencies,
      );
      if (picked.kind === 'stale') throw new Error('unexpected stale choice');
      season = picked;
    }
  }
  for (let batch = 0; batch < 30 && season.stage === 'postseason'; batch += 1) {
    const outcome = await advanceHoopLegacyPlayoffs(
      {
        universeId,
        expectedRevision: season.universe.revision,
        expectedPlayoffGames: season.checkpoint.playoffGamesPlayed,
        commandId: `${tag}-playoff-${String(batch)}`,
        maxGames: 30,
        committedAtIso,
      },
      dependencies,
    );
    if (outcome.kind === 'stale') throw new Error('unexpected stale playoff batch');
    season = outcome;
    if (outcome.kind === 'season-complete') break;
    if (outcome.pendingDecision !== null) {
      choice += 1;
      const picked = await submitHoopLegacyPregameChoice(
        {
          universeId,
          expectedRevision: outcome.universe.revision,
          commandId: `${tag}-playoff-choice-${String(choice)}`,
          decisionId: outcome.pendingDecision.decisionId,
          approach: APPROACHES[choice % APPROACHES.length] ?? 'creation-load',
          committedAtIso,
        },
        dependencies,
      );
      if (picked.kind === 'stale') throw new Error('unexpected stale playoff choice');
      season = picked;
    }
  }
  if (season.stage !== 'complete')
    throw new Error(`season ${tag} did not complete: ${season.stage}`);
  return season;
}

async function advanceToAtLeast(tag: string, games: number) {
  let season = await openHoopLegacySeason({ universeId }, dependencies);
  if (season === null) throw new Error('missing season');
  let choice = 0;
  for (let batch = 0; batch < 10 && season.regularSeasonGamesPlayed < games; batch += 1) {
    const outcome = await advanceHoopLegacySeason(
      {
        universeId,
        expectedRevision: season.universe.revision,
        expectedFixtureIndex: season.universe.nextFixtureIndex,
        commandId: `${tag}-regular-${String(batch)}`,
        maxFixtures: 20,
        committedAtIso,
      },
      dependencies,
    );
    if (outcome.kind === 'stale') throw new Error('unexpected stale regular batch');
    season = outcome;
    if (outcome.kind !== 'committed' && outcome.kind !== 'replayed') break;
    if (outcome.pendingDecision !== null) {
      choice += 1;
      const picked = await submitHoopLegacyPregameChoice(
        {
          universeId,
          expectedRevision: outcome.universe.revision,
          commandId: `${tag}-choice-${String(choice)}`,
          decisionId: outcome.pendingDecision.decisionId,
          approach: APPROACHES[choice % APPROACHES.length] ?? 'scoring-load',
          committedAtIso,
        },
        dependencies,
      );
      if (picked.kind === 'stale') throw new Error('unexpected stale choice');
      season = picked;
    }
  }
  return season;
}

function commandsOf(): ReturnType<typeof hoopLegacyBundleCommandSchema.parse>[] {
  const rows: unknown[] = [];
  for (const entry of repository.careerCommands.values()) {
    rows.push({
      commandId: entry.command.commandId,
      universeId: entry.command.universeId,
      kind: entry.kind,
      input: entry.command,
      receipt: entry.receipt,
    });
  }
  for (const entry of repository.commands.values()) {
    rows.push({
      commandId: entry.command.commandId,
      universeId: entry.command.universeId,
      kind: entry.kind,
      input: entry.command,
      receipt: entry.receipt,
    });
  }
  for (const entry of repository.offseasonCommands.values()) {
    rows.push({
      commandId: entry.command.commandId,
      universeId: entry.command.universeId,
      kind: 'offseason',
      input: entry.command,
      receipt: entry.receipt,
    });
  }
  for (const entry of repository.fixtureCommands.values()) {
    rows.push({
      commandId: entry.input.commandId,
      universeId: entry.input.universeId,
      kind: 'fixture',
      input: entry.input,
      receipt: entry.receipt,
    });
  }
  return rows.map((row) => hoopLegacyBundleCommandSchema.parse(row));
}

function bundleOf(
  name: string,
  universe: HoopLegacyUniverse,
  season: HoopLegacySeasonCheckpoint,
  draftIds: string[],
) {
  const drafts = [...repository.drafts.values()];
  const portraitIds = [
    ...new Set(
      drafts
        .flatMap((draft) => draft.prospects.map((prospect) => prospect.portraitId))
        .filter((value): value is string => typeof value === 'string' && value.length > 0),
    ),
  ].sort();
  return hoopLegacyUniverseBundleSchema.parse({
    format: HOOP_LEGACY_UNIVERSE_BUNDLE_FORMAT,
    formatVersion: HOOP_LEGACY_UNIVERSE_BUNDLE_FORMAT_VERSION,
    saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
    exportedAtIso: '2026-11-29T00:30:00.000Z',
    name,
    universe,
    season,
    drafts,
    gameFacts: [...repository.facts.values()],
    playoffGames: [...repository.playoffGames.values()],
    seasonSummaries: [...repository.summaries.values()],
    seasonEditions: [...repository.editions.values()],
    commands: commandsOf(),
    portraits: { ids: portraitIds },
  });
}

const season1 = await playToComplete('v1-s1');
console.log('season 1 complete', {
  seasonKey: season1.universe.seasonKey,
  revision: season1.universe.revision,
  games: season1.regularSeasonGamesPlayed,
  playoffGames: season1.checkpoint.playoffGamesPlayed,
  summaryId: season1.summaryId,
});

const off1 = await advanceHoopLegacyOffseason(
  {
    universeId,
    expectedRevision: season1.universe.revision,
    expectedSeasonKey: season1.universe.seasonKey,
    commandId: 'v1-verify-offseason-1',
    committedAtIso,
    career: {
      voluntaryRetirement: false,
      developmentPlan: { focus: 'shooting' },
      manualUpgrade: null,
      contractChoice: 're-sign',
    },
    trades: [],
    waivers: [],
  },
  dependencies,
);
if (off1.kind !== 'committed') throw new Error(`offseason 1 ${off1.kind}`);
if (off1.career === null || off1.career.status !== 'active') {
  throw new Error('career is not active after offseason 1');
}
console.log('offseason 1 complete', {
  seasonKey: off1.seasonKey,
  revision: off1.universe.revision,
  career: off1.career.status,
  historyEditions: repository.editions.size,
});

const mid = await advanceToAtLeast('v1-s2-mid', 22);
const career = mid.universe.career;
if (career === null || career.status !== 'active' || career.placement === null) {
  throw new Error('midseason career is not active');
}
if (mid.health === undefined) throw new Error('midseason checkpoint has no health map');
const franchiseId = career.placement.franchiseId;
const teamHealth = mid.health[franchiseId];
if (teamHealth === undefined) throw new Error('midseason health map lacks the controlled team');
const controlledRow = teamHealth.players[career.controlledPlayerId];
if (controlledRow === undefined)
  throw new Error('midseason health map lacks the controlled player');
const nextFixture = mid.nextFixture;
if (nextFixture === null) throw new Error('midseason checkpoint has no next fixture');
const nextGameDay = hoopLegacyRegularSeasonDayOffset(
  mid.universe.seasonNumber ?? 1,
  nextFixture.scheduleOrder,
);
const returnDay = nextGameDay + 10;
const injuredCheckpoint = {
  ...mid.checkpoint,
  health: {
    ...mid.health,
    [franchiseId]: {
      ...teamHealth,
      players: {
        ...teamHealth.players,
        [career.controlledPlayerId]: {
          ...controlledRow,
          availableFromDay: returnDay,
        },
      },
    },
  },
} as HoopLegacySeasonCheckpoint;
const injuredUniverse = { ...mid.universe, career } as HoopLegacyUniverse;
const midBundle = bundleOf('Hoop Legacy V1 Verification', injuredUniverse, injuredCheckpoint, []);
await Bun.write(`${outRoot}/hlv-v1-midseason.json`, JSON.stringify(midBundle));
console.log('midseason bundle', {
  seasonKey: mid.universe.seasonKey,
  revision: mid.universe.revision,
  gamesPlayed: mid.regularSeasonGamesPlayed,
  nextFixture: nextFixture.fixtureId,
  nextGameDay,
  returnDay,
  healthThroughDay: teamHealth.throughDay,
  healthAvailableFromDay: returnDay,
  pendingDecision: mid.pendingDecision?.decisionId ?? null,
  facts: repository.facts.size,
  editions: repository.editions.size,
  summaries: repository.summaries.size,
  bytes: JSON.stringify(midBundle).length,
});

// Complete season two from the same in-memory state for a fallback fixture.
const season2 = await playToComplete('v1-s2');
console.log('season 2 complete', {
  seasonKey: season2.universe.seasonKey,
  revision: season2.universe.revision,
  games: season2.regularSeasonGamesPlayed,
  playoffGames: season2.checkpoint.playoffGamesPlayed,
  summaryId: season2.summaryId,
  career: season2.universe.career?.status,
});

const completedBundle = bundleOf(
  'Hoop Legacy V1 Verification',
  season2.universe,
  season2.checkpoint,
  [],
);
await Bun.write(`${outRoot}/hlv-v1-completed.json`, JSON.stringify(completedBundle));
console.log('completed bundle', {
  seasonKey: season2.universe.seasonKey,
  revision: season2.universe.revision,
  facts: repository.facts.size,
  editions: repository.editions.size,
  summaries: repository.summaries.size,
  bytes: JSON.stringify(completedBundle).length,
});

const opened = await openHoopLegacyCareer({ universeId }, { repository });
console.log('career snapshot', {
  status: opened?.career?.status ?? null,
  seasonKey: opened?.universe?.seasonKey ?? null,
  overall: opened?.career?.status ?? null,
});

// Smoke-check the midseason bundle's injury displays through the public open path.
const client = new MemoryHoopLegacySeasonRepository();
client.universe = midBundle.universe;
client.season = midBundle.season;
for (const draft of midBundle.drafts) client.drafts.set(`${universeId}:${draft.draftId}`, draft);
const reopened = await openHoopLegacySeason(
  { universeId },
  { repository: client, ...createSeasonSimulators() },
);
console.log('reopened midseason', {
  stage: reopened?.stage ?? null,
  gamesPlayed: reopened?.regularSeasonGamesPlayed ?? null,
  nextFixture: reopened?.nextFixture?.fixtureId ?? null,
});
console.log(`fixture build ms ${String(Date.now() - started)}`);
