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
  hoopLegacyOverallOf,
  hoopLegacyStandardPresetBuild,
  simulateHoopLegacyHealthFixture,
  simulateRecordedHoopLegacyHealthFixture,
} from '@hoop-rush/engine';
import {
  advanceHoopLegacyOffseason,
  advanceHoopLegacyPlayoffs,
  advanceHoopLegacySeason,
  buildHoopLegacySeasonFixtureRequest,
  createHoopLegacyUniverse,
  hoopLegacyGameFactsFromSimulation,
  openHoopLegacyCareerRecap,
  openHoopLegacyLeagueHistory,
  openHoopLegacySeason,
  openHoopLegacySeasonHistory,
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
  'turns over two saved seasons, keeps history, and retires with a recap',
  async () => {
    const [roster, profile] = await Promise.all([loadPackagedRoster(), loadPackagedProfile()]);
    const universeId = 'legacy-multiseason-integration';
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
        build: hoopLegacyStandardPresetBuild({ displayName: 'Multi Season Rookie' }),
        startedAtIso: STARTED_AT,
      },
      { repository },
    );
    if (career.kind !== 'committed') throw new Error('expected a committed career');
    const dependencies = { repository, ...createSeasonSimulators() };
    const playSeason = async (tag: string) => {
      let season = await openHoopLegacySeason({ universeId }, dependencies);
      if (season === null) throw new Error('missing season');
      for (let batch = 0; batch < 50 && season.stage === 'regular-season'; batch += 1) {
        const outcome = await advanceHoopLegacySeason(
          {
            universeId,
            expectedRevision: season.universe.revision,
            expectedFixtureIndex: season.universe.nextFixtureIndex,
            commandId: `${tag}-regular-${String(batch)}`,
            maxFixtures: 64,
            committedAtIso: COMMITTED_AT,
          },
          dependencies,
        );
        if (outcome.kind === 'stale') throw new Error('unexpected stale regular batch');
        season = outcome;
        if (outcome.kind !== 'committed' && outcome.kind !== 'replayed') break;
        if (outcome.kind === 'replayed') continue;
        if (outcome.pendingDecision !== null) {
          const choice = await submitHoopLegacyPregameChoice(
            {
              universeId,
              expectedRevision: outcome.universe.revision,
              commandId: `${tag}-choice-${String(batch)}`,
              decisionId: outcome.pendingDecision.decisionId,
              approach: 'scoring-load',
              committedAtIso: COMMITTED_AT,
            },
            dependencies,
          );
          if (choice.kind === 'stale') throw new Error('unexpected stale choice');
          season = choice;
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
            committedAtIso: COMMITTED_AT,
          },
          dependencies,
        );
        if (outcome.kind === 'stale') throw new Error('unexpected stale playoff batch');
        season = outcome;
        if (outcome.kind === 'season-complete') break;
        if (outcome.pendingDecision !== null) {
          const choice = await submitHoopLegacyPregameChoice(
            {
              universeId,
              expectedRevision: outcome.universe.revision,
              commandId: `${tag}-playoff-choice-${String(batch)}`,
              decisionId: outcome.pendingDecision.decisionId,
              approach: 'creation-load',
              committedAtIso: COMMITTED_AT,
            },
            dependencies,
          );
          if (choice.kind === 'stale') throw new Error('unexpected stale playoff choice');
          season = choice;
        }
      }
      expect(season.stage).toBe('complete');
      return season;
    };

    const first = await playSeason('multi-season-1');
    const firstFixtureId = first.universe.fixtures[0]?.fixtureId;
    const firstGame = repository.facts.get(firstFixtureId ?? '');
    expect(firstGame).toBeDefined();
    const controlledId = first.universe.career?.controlledPlayerId;
    if (controlledId === undefined) throw new Error('missing controlled player');

    const firstOffseason = await advanceHoopLegacyOffseason(
      {
        universeId,
        expectedRevision: first.universe.revision,
        expectedSeasonKey: first.universe.seasonKey,
        commandId: 'multi-season-offseason-1',
        committedAtIso: COMMITTED_AT,
        career: {
          voluntaryRetirement: false,
          developmentPlan: { focus: 'shooting' },
          plan: { planId: 'run-the-second-unit' },
          manualUpgrade: { focus: 'threePoint', points: 2 },
          contractChoice: 're-sign',
        },
        trades: [],
        waivers: [],
      },
      dependencies,
    );
    expect(firstOffseason.kind).toBe('committed');
    if (firstOffseason.kind !== 'committed') throw new Error('expected a committed offseason');
    expect(firstOffseason.universe.seasonKey).not.toBe(first.universe.seasonKey);
    expect(firstOffseason.seasonNumber).toBe(2);
    expect(firstOffseason.universe.league?.version).toBe(2);
    expect(firstOffseason.universe.fixtures[0]?.fixtureId).not.toBe(firstFixtureId);

    const historyAfterFirst = await openHoopLegacyLeagueHistory({ universeId }, dependencies);
    expect(historyAfterFirst?.editions).toHaveLength(1);
    expect(historyAfterFirst?.editions[0]?.seasonKey).toBe(first.universe.seasonKey);
    const controlledEdition = historyAfterFirst?.editions[0]?.editions.find(
      (edition) => edition.playerId === controlledId,
    );
    expect(controlledEdition).toBeDefined();
    expect(controlledEdition?.regularSeason.gamesPlayed).toBeGreaterThan(0);
    expect(controlledEdition?.playoffs).toBeDefined();
    const savedCamp = historyAfterFirst?.editions[0]?.trainingCamp ?? null;
    expect(savedCamp).not.toBeNull();
    expect(savedCamp?.plan.planId).toBe('run-the-second-unit');
    expect(savedCamp?.targetedSkills.map((skill) => skill.rating)).toEqual([
      'ballHandling',
      'passing',
      'offensiveIq',
    ]);
    expect(savedCamp?.overallAfter).toBeGreaterThanOrEqual(0);
    expect(savedCamp?.overallAfter).toBeLessThanOrEqual(100);
    expect(savedCamp?.healthBefore.playerId).toBe(controlledId);
    expect(savedCamp?.healthAfter.playerId).toBe(controlledId);
    expect(savedCamp?.team.franchiseId).toBe(firstOffseason.career?.placement?.franchiseId);
    expect(firstOffseason.trainingCamp).toEqual(savedCamp);
    const seasonTwoUniverse = firstOffseason.universe;
    const controlledState =
      seasonTwoUniverse.league?.version === 2
        ? seasonTwoUniverse.league.teams
            .flatMap((team) => team.roster)
            .find((state) => state.player.playerId === controlledId)
        : undefined;
    expect(controlledState).toBeDefined();
    expect(controlledState?.age).toBeGreaterThan(19);
    expect(controlledState?.contract.yearsRemaining).toBeGreaterThan(0);
    expect(controlledState?.development.plan?.focus).toBe('shooting');
    if (controlledState !== undefined) {
      expect(savedCamp?.overallAfter).toBe(controlledState.player.overall);
      expect(controlledState.player.overall).toBe(
        hoopLegacyOverallOf(controlledState.player.ratings, controlledState.player.positions),
      );
    }

    const replayed = await advanceHoopLegacyOffseason(
      {
        universeId,
        expectedRevision: first.universe.revision,
        expectedSeasonKey: first.universe.seasonKey,
        commandId: 'multi-season-offseason-1',
        committedAtIso: COMMITTED_AT,
        career: {
          voluntaryRetirement: false,
          developmentPlan: { focus: 'shooting' },
          plan: { planId: 'run-the-second-unit' },
          manualUpgrade: { focus: 'threePoint', points: 2 },
          contractChoice: 're-sign',
        },
        trades: [],
        waivers: [],
      },
      dependencies,
    );
    expect(replayed.kind).toBe('replayed');
    expect(replayed.kind === 'replayed' ? replayed.trainingCamp : null).toEqual(savedCamp);
    const stale = await advanceHoopLegacyOffseason(
      {
        universeId,
        expectedRevision: first.universe.revision,
        expectedSeasonKey: first.universe.seasonKey,
        commandId: 'multi-season-offseason-stale',
        committedAtIso: COMMITTED_AT,
        career: null,
        trades: [],
        waivers: [],
      },
      dependencies,
    );
    expect(stale.kind).toBe('stale');

    const second = await playSeason('multi-season-2');
    expect(second.universe.seasonKey).not.toBe(first.universe.seasonKey);
    expect(repository.facts.get(firstFixtureId ?? '')).toEqual(firstGame);
    const oldSummary = await openHoopLegacySeasonSummary(
      { universeId, seasonKey: first.universe.seasonKey },
      dependencies,
    );
    expect(String(oldSummary?.summaryId)).toBe(String(first.summaryId));
    const oldSeason = await openHoopLegacySeasonHistory(
      { universeId, seasonKey: first.universe.seasonKey },
      dependencies,
    );
    expect(oldSeason?.edition?.seasonKey).toBe(first.universe.seasonKey);
    expect(oldSeason?.summary?.summaryId ?? null).toBe(oldSummary?.summaryId ?? null);

    const retirement = await advanceHoopLegacyOffseason(
      {
        universeId,
        expectedRevision: second.universe.revision,
        expectedSeasonKey: second.universe.seasonKey,
        commandId: 'multi-season-offseason-2',
        committedAtIso: COMMITTED_AT,
        career: {
          voluntaryRetirement: true,
          developmentPlan: null,
          manualUpgrade: null,
          contractChoice: null,
        },
        trades: [],
        waivers: [],
      },
      dependencies,
    );
    expect(retirement.kind).toBe('committed');
    if (retirement.kind !== 'committed') throw new Error('expected a committed retirement');
    expect(retirement.career?.status).toBe('retired');
    expect(retirement.career?.retirement?.reason).toBe('voluntary');
    expect(retirement.career?.retirement?.seasonKey).toBe(second.universe.seasonKey);

    const recap = await openHoopLegacyCareerRecap({ universeId }, dependencies);
    expect(recap?.seasons).toHaveLength(2);
    expect(recap?.career.status).toBe('retired');
    expect(recap?.seasons.every((entry) => entry.player.playerId === controlledId)).toBe(true);
    const history = await openHoopLegacyLeagueHistory({ universeId }, dependencies);
    expect(history?.editions).toHaveLength(2);
    expect(
      history?.editions.find((entry) => entry.seasonKey === second.universe.seasonKey)
        ?.trainingCamp ?? null,
    ).toBeNull();
    expect(history?.universe.seasonNumber).toBe(3);
    expect(history?.universe.career?.status).toBe('retired');

    const reopened = await openHoopLegacySeason({ universeId }, dependencies);
    expect(reopened?.universe.seasonKey).toBe(history?.universe.seasonKey);
    expect(reopened?.universe.pinnedRoster.source.rawRosterHash).toBe(roster.source.rawRosterHash);
  },
  { timeout: 600_000 },
);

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
        simulateHoopLegacyHealthFixture(request.input, context, { dayOffset: request.dayOffset }),
      );
      const recorded = hoopLegacyGameFactsFromSimulation(
        request,
        simulateRecordedHoopLegacyHealthFixture(request.input, context, {
          dayOffset: request.dayOffset,
        }),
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
