import { expect, test } from 'bun:test';
import {
  HOOP_LEGACY_SEASON_FIXTURE_COUNT,
  canonicalJson,
  commandIdSchema,
  eraSimulationProfileSchema,
  hoopLegacyGameFactsSchema,
  parseModernRoster,
  seedSchema,
  type EraSimulationProfile,
  type HoopLegacyPregameDecision,
  type ModernRoster,
} from '@hoop-rush/data-contracts';
import {
  createEngineContext,
  hoopLegacyStandardPresetBuild,
  simulateHoopLegacyFixture,
  simulateRecordedHoopLegacyFixture,
} from '@hoop-rush/engine';
import {
  advanceHoopLegacyPlayoffs,
  advanceHoopLegacySeason,
  buildHoopLegacySeasonFixtureRequest,
  createHoopLegacyUniverse,
  hoopLegacyGameFactsFromSimulation,
  openHoopLegacySeason,
  openHoopLegacySeasonSummary,
  startHoopLegacyCareer,
  submitHoopLegacyPregameChoice,
} from './index.ts';
import { MemoryHoopLegacySeasonRepository, createSeasonSimulators } from './season-test-support.ts';

const SEED = seedSchema.parse('0123456789abcdef'.repeat(2));
const CREATED_AT = '2026-11-28T12:00:00.000Z';
const STARTED_AT = '2026-11-28T13:00:00.000Z';
const COMMITTED_AT = '2026-11-28T14:00:00.000Z';
const APPROACHES = ['scoring-load', 'creation-load', 'defensive-assignment'] as const;

async function loadPackagedRoster(): Promise<ModernRoster> {
  const file = Bun.file(
    new URL('../../../../apps/web/static/data/modern-roster.json', import.meta.url),
  );
  return parseModernRoster(await file.json());
}

async function loadPackagedProfile(): Promise<EraSimulationProfile> {
  const file = Bun.file(
    new URL('../../../../apps/web/static/data/era-sim/2020s.json', import.meta.url),
  );
  return eraSimulationProfileSchema.parse(await file.json());
}

test(
  'plays a complete seeded Legacy season, postseason, and persisted recap',
  async () => {
    const [roster, profile] = await Promise.all([loadPackagedRoster(), loadPackagedProfile()]);
    const universeId = 'legacy-season-integration';
    const repository = new MemoryHoopLegacySeasonRepository();
    await createHoopLegacyUniverse(
      {
        universeId,
        universeKind: 'standard',
        seed: SEED,
        roster,
        profile,
        createdAtIso: CREATED_AT,
      },
      { repository },
    );
    const career = await startHoopLegacyCareer(
      {
        universeId,
        expectedRevision: 0,
        commandId: `${universeId}-career`,
        build: hoopLegacyStandardPresetBuild({ displayName: 'Integration Rookie' }),
        startedAtIso: STARTED_AT,
      },
      { repository },
    );
    if (career.kind !== 'committed') throw new Error('expected a committed career');
    const dependencies = { repository, ...createSeasonSimulators() };
    const started = Bun.nanoseconds();
    let season = await openHoopLegacySeason({ universeId }, dependencies);
    if (season === null) throw new Error('missing season');
    expect(season.universe.revision - season.universe.nextFixtureIndex).toBeLessThanOrEqual(1);

    let decisionIndex = 0;
    let firstDecision: HoopLegacyPregameDecision | null = null;
    let firstDecisionApproach: (typeof APPROACHES)[number] | null = null;
    let regularBatches = 0;
    let regularDecisions = 0;
    let lastSeasonCommand: {
      readonly expectedRevision: number;
      readonly expectedFixtureIndex: number;
      readonly commandId: string;
      readonly maxFixtures: number;
    } | null = null;

    for (; regularBatches < 50; regularBatches += 1) {
      const commandId = `legacy-regular-batch-${String(regularBatches)}`;
      lastSeasonCommand = {
        expectedRevision: season.universe.revision,
        expectedFixtureIndex: season.universe.nextFixtureIndex,
        commandId,
        maxFixtures: 64,
      };
      const outcome = await advanceHoopLegacySeason(
        {
          universeId,
          ...lastSeasonCommand,
          committedAtIso: COMMITTED_AT,
        },
        dependencies,
      );
      if (outcome.kind === 'stale') throw new Error('unexpected stale regular batch');
      if (outcome.kind === 'postseason-required' || outcome.kind === 'season-complete') {
        season = outcome;
        break;
      }
      season = outcome;
      const decision = outcome.pendingDecision;
      if (decision !== null) {
        regularDecisions += 1;
        const approach = APPROACHES[decisionIndex % APPROACHES.length] ?? 'scoring-load';
        decisionIndex += 1;
        if (firstDecision === null) {
          firstDecision = decision;
          firstDecisionApproach = approach;
        }
        const choice = await submitHoopLegacyPregameChoice(
          {
            universeId,
            expectedRevision: outcome.universe.revision,
            commandId: `legacy-regular-choice-${String(decisionIndex)}`,
            decisionId: decision.decisionId,
            approach,
            committedAtIso: COMMITTED_AT,
          },
          dependencies,
        );
        if (choice.kind !== 'committed') throw new Error('unexpected choice outcome');
        season = choice;
      }
      if (outcome.regularSeasonGamesPlayed >= HOOP_LEGACY_SEASON_FIXTURE_COUNT) break;
    }

    expect(season.stage).toBe('postseason');
    expect(season.regularSeasonGamesPlayed).toBe(HOOP_LEGACY_SEASON_FIXTURE_COUNT);
    expect(repository.facts.size).toBe(HOOP_LEGACY_SEASON_FIXTURE_COUNT);
    expect(regularDecisions).toBeGreaterThan(0);

    let playoffBatches = 0;
    let playoffDecisions = 0;
    const committedPlayoffCommands: {
      readonly expectedRevision: number;
      readonly expectedPlayoffGames: number;
      readonly commandId: string;
      readonly maxGames: number;
    }[] = [];
    for (; playoffBatches < 30; playoffBatches += 1) {
      const command = {
        expectedRevision: season.universe.revision,
        expectedPlayoffGames: season.checkpoint.playoffGamesPlayed,
        commandId: `legacy-playoff-batch-${String(playoffBatches)}`,
        maxGames: 30,
      };
      const outcome = await advanceHoopLegacyPlayoffs(
        {
          universeId,
          ...command,
          committedAtIso: COMMITTED_AT,
        },
        dependencies,
      );
      if (outcome.kind === 'stale') throw new Error('unexpected stale playoff batch');
      season = outcome;
      if (outcome.kind === 'season-complete') break;
      committedPlayoffCommands.push(command);
      const decision = outcome.pendingDecision;
      if (decision !== null) {
        playoffDecisions += 1;
        const approach = APPROACHES[playoffDecisions % APPROACHES.length] ?? 'scoring-load';
        const choice = await submitHoopLegacyPregameChoice(
          {
            universeId,
            expectedRevision: outcome.universe.revision,
            commandId: `legacy-playoff-choice-${String(playoffDecisions)}`,
            decisionId: decision.decisionId,
            approach,
            committedAtIso: COMMITTED_AT,
          },
          dependencies,
        );
        if (choice.kind !== 'committed') throw new Error('unexpected playoff choice outcome');
        season = choice;
      }
    }
    const elapsed = (Bun.nanoseconds() - started) / 1_000_000;

    expect(season.stage).toBe('complete');
    expect(season.regularSeasonGamesPlayed).toBe(HOOP_LEGACY_SEASON_FIXTURE_COUNT);
    expect(season.playoffGamesPlayed).toBe(repository.playoffGames.size);
    expect(season.playoffGamesPlayed).toBeGreaterThan(0);
    expect(season.summaryId).not.toBeNull();
    expect(regularBatches).toBeGreaterThan(0);
    expect(playoffBatches).toBeGreaterThan(0);

    const summary = await openHoopLegacySeasonSummary(
      { universeId, seasonKey: season.universe.seasonKey },
      dependencies,
    );
    if (summary === null) throw new Error('missing season summary');
    expect(summary.championFranchiseId).not.toBe(summary.runnerUpFranchiseId);
    expect([...summary.standings.west, ...summary.standings.east]).toHaveLength(30);
    const totalWins = [...summary.standings.west, ...summary.standings.east].reduce(
      (sum, row) => sum + row.wins,
      0,
    );
    expect(totalWins).toBe(HOOP_LEGACY_SEASON_FIXTURE_COUNT);
    expect(summary.awards.mvp).not.toBeNull();
    expect(summary.awards.finalsMvp).not.toBeNull();
    expect(summary.controlledPlayer).not.toBeNull();
    expect(summary.controlledPlayer?.seasonKey).toBe(season.universe.seasonKey);
    expect(summary.controlledPlayer?.regularSeason.gamesPlayed).toBeGreaterThan(0);
    expect(summary.controlledPlayer?.regularSeason.seconds).toBeGreaterThan(0);
    expect(summary.controlledPlayer?.career.totals.points).toBe(
      summary.controlledPlayer?.totals.points,
    );
    expect(summary.teamRecord).not.toBeNull();
    expect(summary.teamRecord?.wins).toBeGreaterThanOrEqual(0);
    expect(repository.summaries.size).toBe(1);

    if (firstDecision !== null && firstDecisionApproach !== null) {
      const fixture = season.universe.fixtures[firstDecision.scheduleOrder ?? -1];
      if (fixture === undefined) throw new Error('missing first decision fixture');
      const context = createEngineContext();
      const request = buildHoopLegacySeasonFixtureRequest({
        universe: season.universe,
        fixture,
        approach: firstDecisionApproach,
      });
      const fast = hoopLegacyGameFactsFromSimulation(
        request,
        simulateHoopLegacyFixture(request.input, context),
      );
      const recorded = hoopLegacyGameFactsFromSimulation(
        request,
        simulateRecordedHoopLegacyFixture(request.input, context),
      );
      expect(hoopLegacyGameFactsSchema.parse(recorded)).toEqual(
        hoopLegacyGameFactsSchema.parse(fast),
      );
      expect(canonicalJson(recorded)).toBe(canonicalJson(fast));
    }

    if (lastSeasonCommand !== null) {
      const replay = await advanceHoopLegacySeason(
        {
          universeId,
          ...lastSeasonCommand,
          committedAtIso: COMMITTED_AT,
        },
        dependencies,
      );
      expect(replay.kind).toBe('replayed');
      if (replay.kind === 'replayed') {
        expect(replay.receipt.commandId).toBe(commandIdSchema.parse(lastSeasonCommand.commandId));
      }
    }
    const finalPlayoffCommand = committedPlayoffCommands.at(-1);
    if (finalPlayoffCommand !== undefined) {
      const replay = await advanceHoopLegacyPlayoffs(
        {
          universeId,
          ...finalPlayoffCommand,
          committedAtIso: COMMITTED_AT,
        },
        dependencies,
      );
      expect(replay.kind).toBe('replayed');
      if (replay.kind === 'replayed') {
        expect(replay.receipt.commandId).toBe(commandIdSchema.parse(finalPlayoffCommand.commandId));
      }
    }

    const storedBytes = new TextEncoder().encode(
      JSON.stringify({
        regularFacts: [...repository.facts.values()],
        playoffFacts: [...repository.playoffGames.values()],
        summaries: [...repository.summaries.values()],
      }),
    ).length;
    const universeBytes = new TextEncoder().encode(JSON.stringify(season.universe)).length;
    console.log(
      `Legacy seeded season: ${elapsed.toFixed(0)} ms, ${String(regularBatches)} regular batches, ${String(playoffBatches)} playoff batches, ${String(regularDecisions)} regular choices, ${String(playoffDecisions)} playoff choices, ${String(season.playoffGamesPlayed)} playoff games, ${String(repository.facts.size)} regular facts, ~${String(Math.round(storedBytes / 1024))} KiB compact facts/recap, ~${String(Math.round(universeBytes / 1024))} KiB pinned universe`,
    );
  },
  { timeout: 300_000 },
);
