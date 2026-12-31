import { z } from 'zod';
import {
  franchiseLabConfigLabels,
  franchiseLabEventSchema,
  franchiseLabConfigSchema,
  normalizeFranchiseLabConfig,
  seedSchema,
  type FranchiseLabConfig,
  type HotSeatState,
} from '@hoop-rush/data-contracts';
import {
  careerFactsByPlayer,
  championHistoryOf,
  computeHotSeatStandings,
  createEngineContext,
  runFranchiseLab,
  type FranchiseLabRunResult,
  type HistoricalCareerFacts,
} from '@hoop-rush/engine';
import { parseCount, UsageError } from '../args.ts';
import { makeReport, type CliReport } from '../report.ts';
import { createPackagedData, resolveEraProfile } from './data-loader.ts';
import { buildInitialHotSeatLeague, resolveHotSeatSeed } from './lab-hot-seat.ts';
import {
  HOT_SEAT_SCENARIO_IDS,
  buildHotSeatScenarioRun,
  parseHotSeatLabScenarioId,
} from './lab-hot-seat-scenarios.ts';

const LAB_NOW_ISO = '2026-01-01T00:00:00.000Z';

export interface LabFranchiseArgs {
  seed?: string;
  teams?: string;
  seasons?: string;
  team?: string;
  scenario?: string;
  scenarioCatalog?: string;
  manifest?: string;
  coaching?: boolean;
  livingAi?: boolean;
  moraleIdentity?: boolean;
  staffMarket?: boolean;
  crisisRoster?: boolean;
  eraFidelity?: boolean;
  eraEvolution?: boolean;
  all?: boolean;
  baseline?: boolean;
  compare?: boolean;
  stressDrama?: boolean;
  verbose?: boolean;
}

const franchiseLabStandingSchema = z.object({
  teamId: z.string(),
  displayName: z.string(),
  wins: z.number().int(),
  losses: z.number().int(),
  seed: z.number().int().nullable(),
  qualified: z.boolean(),
  pointDifferential: z.number(),
});

const comparisonSchema = z.object({
  baselineStatus: z.string(),
  selectedStatus: z.string(),
  baselineSeasons: z.number().int(),
  selectedSeasons: z.number().int(),
  meanAbsWinsSwing: z.number(),
  maxAbsWinsSwing: z.number(),
  superteamWinsDelta: z.number(),
  weakestTeamWinsDelta: z.number(),
  userWinsDelta: z.number(),
  changedChampions: z.number().int(),
  teamDeltas: z.array(
    z.object({
      teamId: z.string(),
      teamName: z.string(),
      deltaWins: z.number(),
      initialTalent: z.number(),
    }),
  ),
  eventCounts: z.record(z.string(), z.number().int()),
  verdict: z.enum(['ok', 'flag-eclipses-talent', 'flag-invisible']),
  note: z.string(),
  baselineChampions: z.array(z.string()),
  selectedChampions: z.array(z.string()),
});

export const labFranchisePayloadSchema = z.object({
  schemaVersion: z.literal(1),
  command: z.literal('lab franchise'),
  seed: seedSchema,
  config: franchiseLabConfigSchema,
  baselineOnly: z.boolean(),
  stressDrama: z.boolean(),
  teamCount: z.number().int().positive(),
  seasonsRequested: z.number().int().positive(),
  scenario: z.enum(HOT_SEAT_SCENARIO_IDS).nullable(),
  userTeamId: z.string(),
  status: z.string(),
  seasonsCompleted: z.number().int().nonnegative(),
  commandCount: z.number().int().nonnegative(),
  engineVersion: z.string().min(1).max(64),
  dataVersion: z.string().min(1).max(64),
  durationMs: z.number().nonnegative(),
  eventCounts: z.record(z.string(), z.number().int().nonnegative()),
  stateSummary: z.object({
    players: z.number().int().nonnegative(),
    teams: z.number().int().nonnegative(),
    gmLedgerEntries: z.number().int().nonnegative(),
    freeAgents: z.number().int().nonnegative(),
    archivedSeasons: z.number().int().nonnegative(),
  }),
  champions: z.array(
    z.object({
      seasonKey: z.string(),
      teamId: z.string(),
      teamName: z.string(),
    }),
  ),
  standings: z.array(franchiseLabStandingSchema),
  events: z.array(franchiseLabEventSchema),
  coaching: z.unknown().nullable(),
  livingAi: z.unknown().nullable(),
  moraleIdentity: z.unknown().nullable(),
  staffMarket: z.unknown().nullable(),
  crisisRoster: z.unknown().nullable(),
  eraFidelity: z.unknown().nullable(),
  comparison: comparisonSchema.nullable(),
});
export type LabFranchisePayload = z.infer<typeof labFranchisePayloadSchema>;

function parseConfig(args: LabFranchiseArgs): {
  config: FranchiseLabConfig;
  baselineOnly: boolean;
} {
  const explicit =
    args.coaching === true ||
    args.livingAi === true ||
    args.moraleIdentity === true ||
    args.staffMarket === true ||
    args.crisisRoster === true ||
    args.eraFidelity === true ||
    args.eraEvolution === true ||
    args.all === true;
  if (args.baseline === true && (explicit || args.compare === true)) {
    throw new UsageError(
      '--baseline cannot be combined with experiment flags, --all, or --compare',
    );
  }
  if (args.baseline === true) {
    return { config: normalizeFranchiseLabConfig({}), baselineOnly: true };
  }
  if (args.all === true) {
    return {
      config: normalizeFranchiseLabConfig({
        coaching: true,
        livingAi: true,
        moraleIdentity: true,
        staffMarket: true,
        crisisRoster: true,
        eraFidelity: true,
        eraEvolution: args.eraEvolution === true,
      }),
      baselineOnly: false,
    };
  }
  if (!explicit) {
    // Default proving-ground run combines all six upgrades (evolution remains opt-in).
    return {
      config: normalizeFranchiseLabConfig({
        coaching: true,
        livingAi: true,
        moraleIdentity: true,
        staffMarket: true,
        crisisRoster: true,
        eraFidelity: true,
        eraEvolution: args.eraEvolution === true,
      }),
      baselineOnly: false,
    };
  }
  return {
    config: normalizeFranchiseLabConfig({
      coaching: args.coaching === true,
      livingAi: args.livingAi === true,
      moraleIdentity: args.moraleIdentity === true,
      staffMarket: args.staffMarket === true,
      crisisRoster: args.crisisRoster === true,
      eraFidelity: args.eraFidelity === true,
      eraEvolution: args.eraEvolution === true,
    }),
    baselineOnly: false,
  };
}

function historyStandings(state: HotSeatState): Array<z.infer<typeof franchiseLabStandingSchema>> {
  const lastArchive = state.history[state.history.length - 1];
  if (lastArchive !== undefined) {
    return lastArchive.standings.map((row) => ({
      teamId: row.teamId,
      displayName: row.displayName,
      wins: row.wins,
      losses: row.losses,
      seed: typeof row.seed === 'number' ? row.seed : null,
      qualified: row.qualified === true,
      pointDifferential: row.pointsFor - row.pointsAgainst,
    }));
  }
  const standings = computeHotSeatStandings(state);
  return [...standings.east, ...standings.west].map((row) => ({
    teamId: row.teamId,
    displayName: row.displayName,
    wins: row.wins,
    losses: row.losses,
    seed: row.seed,
    qualified: row.qualified,
    pointDifferential: row.pointDifferential,
  }));
}

function initialTalentByTeam(state: HotSeatState): Map<string, number> {
  const map = new Map<string, number>();
  for (const team of state.teams) {
    const overalls = state.players
      .filter((player) => player.teamId === team.teamId)
      .map((player) => player.summaryRatings.overallRating)
      .sort((left, right) => right - left)
      .slice(0, 5);
    const mean =
      overalls.length === 0
        ? 60
        : overalls.reduce((sum, value) => sum + value, 0) / overalls.length;
    map.set(team.teamId, Math.round(mean * 10) / 10);
  }
  return map;
}

function computeComparison(input: {
  initialState: HotSeatState;
  baseline: FranchiseLabRunResult;
  selected: FranchiseLabRunResult;
}): z.infer<typeof comparisonSchema> {
  const { initialState, baseline, selected } = input;
  const talent = initialTalentByTeam(initialState);
  const teamDeltasAccum = new Map<string, number>();
  const deltas: number[] = [];
  let changedChampions = 0;
  const seasonCount = Math.min(baseline.state.history.length, selected.state.history.length);
  for (let index = 0; index < seasonCount; index += 1) {
    const baseArchive = baseline.state.history[index];
    const selectedArchive = selected.state.history[index];
    if (baseArchive === undefined || selectedArchive === undefined) continue;
    if (baseArchive.championTeamId !== selectedArchive.championTeamId) changedChampions += 1;
    for (const baseRow of baseArchive.standings) {
      const selectedRow = selectedArchive.standings.find((row) => row.teamId === baseRow.teamId);
      if (selectedRow === undefined) continue;
      const delta = selectedRow.wins - baseRow.wins;
      deltas.push(delta);
      teamDeltasAccum.set(baseRow.teamId, (teamDeltasAccum.get(baseRow.teamId) ?? 0) + delta);
    }
  }
  const teamCount = Math.max(1, seasonCount);
  const teamDeltas = [...teamDeltasAccum.entries()]
    .map(([teamId, total]) => ({
      teamId,
      teamName: initialState.teams.find((team) => team.teamId === teamId)?.displayName ?? teamId,
      deltaWins: Math.round((total / teamCount) * 10) / 10,
      initialTalent: talent.get(teamId) ?? 0,
    }))
    .sort(
      (left, right) => right.deltaWins - left.deltaWins || left.teamId.localeCompare(right.teamId),
    );
  const sortedTalent = [...talent.entries()].sort(
    (left, right) => right[1] - left[1] || left[0].localeCompare(right[0]),
  );
  const superteamId = sortedTalent[0]?.[0];
  const weakestId = sortedTalent[sortedTalent.length - 1]?.[0];
  const meanAbs =
    deltas.length === 0
      ? 0
      : Math.round((deltas.reduce((sum, value) => sum + Math.abs(value), 0) / deltas.length) * 10) /
        10;
  const maxAbs = deltas.length === 0 ? 0 : Math.max(...deltas.map((value) => Math.abs(value)));
  const userDelta =
    teamDeltas.find((row) => row.teamId === initialState.userTeamId)?.deltaWins ?? 0;
  const verdict: 'ok' | 'flag-eclipses-talent' | 'flag-invisible' =
    meanAbs >= 6 || maxAbs >= 14
      ? 'flag-eclipses-talent'
      : meanAbs < 0.75 && deltas.length > 0
        ? 'flag-invisible'
        : 'ok';
  const note =
    verdict === 'flag-eclipses-talent'
      ? 'FLAG: vibes/prototypes swing outcomes as much as roster talent — soften before shipping.'
      : verdict === 'flag-invisible'
        ? 'FLAG: outcomes barely moved from baseline — effects may be too subtle to feel.'
        : 'Vibes are noticeable but subordinate: swings stay inside the guardrail band.';
  const eventCounts: Record<string, number> = {};
  for (const event of selected.events) {
    eventCounts[event.kind] = (eventCounts[event.kind] ?? 0) + 1;
  }
  return {
    baselineStatus: baseline.status,
    selectedStatus: selected.status,
    baselineSeasons: baseline.seasonsCompleted,
    selectedSeasons: selected.seasonsCompleted,
    meanAbsWinsSwing: meanAbs,
    maxAbsWinsSwing: maxAbs,
    superteamWinsDelta: teamDeltas.find((row) => row.teamId === superteamId)?.deltaWins ?? 0,
    weakestTeamWinsDelta: teamDeltas.find((row) => row.teamId === weakestId)?.deltaWins ?? 0,
    userWinsDelta: userDelta,
    changedChampions,
    teamDeltas,
    eventCounts,
    verdict,
    note,
    baselineChampions: championHistoryOf(baseline.state).map(
      (entry) => `${entry.seasonKey} ${entry.teamName}`,
    ),
    selectedChampions: championHistoryOf(selected.state).map(
      (entry) => `${entry.seasonKey} ${entry.teamName}`,
    ),
  };
}

function formatMoney(dollars: number): string {
  return `$${(dollars / 1_000_000).toFixed(1)}M`;
}

function eventLinesMatching(
  result: FranchiseLabRunResult,
  pattern: RegExp,
  minImportance: number,
  limit: number,
): string[] {
  return result.events
    .filter(
      (event) =>
        event.importance >= minImportance && pattern.test(`${event.kind} ${event.headline}`),
    )
    .slice(-limit)
    .map(
      (event) =>
        `    [${event.seasonKey}${event.slot === null ? '' : ` slot ${String(event.slot)}`}] ${event.headline} — ${event.detail}`,
    );
}

function diverseStorylines(result: FranchiseLabRunResult, limit: number): string[] {
  const picked: typeof result.events = [];
  const perKind = new Map<string, number>();
  for (let index = result.events.length - 1; index >= 0 && picked.length < limit; index -= 1) {
    const event = result.events[index];
    if (event === undefined || event.importance < 3) continue;
    const count = perKind.get(event.kind) ?? 0;
    const cap = event.kind === 'coaching-challenge' || event.kind === 'coaching-timeout' ? 1 : 2;
    if (count >= cap) continue;
    perKind.set(event.kind, count + 1);
    picked.push(event);
  }
  return picked
    .reverse()
    .map(
      (event) =>
        `  [${event.seasonKey}${event.slot === null ? '' : ` slot ${String(event.slot)}`}] ${event.headline} — ${event.detail}`,
    );
}

export function labFranchise(args: LabFranchiseArgs = {}): CliReport {
  const started = performance.now();
  const seed = resolveHotSeatSeed(args.seed);
  const { config, baselineOnly } = parseConfig(args);
  if (args.stressDrama === true) {
    if (args.baseline === true) {
      throw new UsageError('--stress-drama cannot be combined with --baseline');
    }
    if (args.compare === true) {
      throw new UsageError(
        '--stress-drama cannot be combined with --compare (forced scenario, not a balance A/B)',
      );
    }
    if (!config.crisisRoster || !config.moraleIdentity) {
      throw new UsageError(
        '--stress-drama requires both crisisRoster and moraleIdentity (use --all or the default run)',
      );
    }
  }
  const scenarioId = args.scenario !== undefined ? parseHotSeatLabScenarioId(args.scenario) : null;
  if (scenarioId !== null) {
    if (args.teams !== undefined) {
      throw new UsageError(
        '--teams cannot be combined with --scenario (scenario league is 30 teams)',
      );
    }
    if (args.team !== undefined) {
      throw new UsageError(
        '--team cannot be combined with --scenario (scenario sets the user team)',
      );
    }
  }
  const teamCount = parseCount(args.teams, '--teams', scenarioId === null ? 6 : 30);
  if (teamCount < 6 || teamCount > 30 || teamCount % 2 !== 0) {
    throw new UsageError(`--teams must be an even number from 6 to 30 (got ${String(teamCount)})`);
  }
  const seasonsRequested = parseCount(args.seasons, '--seasons', scenarioId === null ? 2 : 2);
  if (seasonsRequested < 1 || seasonsRequested > 5) {
    throw new UsageError(`--seasons must be between 1 and 5 (got ${String(seasonsRequested)})`);
  }

  let initialState: HotSeatState;
  let profile: ReturnType<typeof resolveEraProfile>;
  let packaged: ReturnType<typeof createPackagedData>;
  let scenarioMeta: { title: string; eraId: string } | null = null;
  let protectedPlayerIds: readonly string[] = [];
  let historicalCatalog: Parameters<typeof runFranchiseLab>[0]['historicalCatalog'];
  if (scenarioId !== null) {
    const built = buildHotSeatScenarioRun({
      scenarioId,
      seed,
      nowIso: LAB_NOW_ISO,
      ...(args.scenarioCatalog === undefined ? {} : { catalogPath: args.scenarioCatalog }),
      ...(args.manifest === undefined ? {} : { manifest: args.manifest }),
    });
    initialState = built.initialState;
    profile = built.env.profile;
    packaged = built.packaged;
    protectedPlayerIds = built.protectedPlayerIds;
    historicalCatalog = built.env.historicalCatalog;
    scenarioMeta = { title: built.title, eraId: built.eraId };
  } else {
    const built = buildInitialHotSeatLeague({
      manifest: args.manifest,
      seed,
      teamCount,
      years: 4,
      ...(args.team === undefined ? {} : { userTeamId: args.team }),
    });
    initialState = built.state;
    packaged = built.packaged;
    profile = resolveEraProfile(packaged, undefined, built.eraId);
  }
  // The franchise proving ground isolates its six lab systems; shipped
  // persisted morale is exercised by `lab hot-seat` (default on).
  if (initialState.persistedMorale !== undefined) {
    const isolatedState = structuredClone(initialState);
    delete isolatedState.persistedMorale;
    initialState = isolatedState;
  }
  const context = createEngineContext();
  const historicalFactsByPlayerId: ReadonlyMap<string, HistoricalCareerFacts> = careerFactsByPlayer(
    packaged.draftCatalog(),
  );
  const runOptions = {
    seed,
    baseEraProfile: profile,
    nowIso: LAB_NOW_ISO,
    seasons: seasonsRequested,
    historicalFactsByPlayerId,
    ...(protectedPlayerIds.length > 0 ? { protectedPlayerIds } : {}),
    ...(historicalCatalog === undefined ? {} : { historicalCatalog }),
    context,
  };
  const selected = runFranchiseLab({
    initialState,
    config,
    ...runOptions,
    ...(args.stressDrama === true ? { stressDrama: true } : {}),
  });
  const baseline =
    args.compare === true && !baselineOnly
      ? runFranchiseLab({
          initialState,
          config: normalizeFranchiseLabConfig({}),
          ...runOptions,
        })
      : null;
  const comparison =
    baseline === null ? null : computeComparison({ initialState, baseline, selected });

  const champions = championHistoryOf(selected.state);
  const standings = historyStandings(selected.state);
  const eventCounts: Record<string, number> = {};
  for (const event of selected.events) {
    eventCounts[event.kind] = (eventCounts[event.kind] ?? 0) + 1;
  }
  const durationMs = Math.round((performance.now() - started) * 10) / 10;
  const payload = labFranchisePayloadSchema.parse({
    schemaVersion: 1,
    command: 'lab franchise',
    seed,
    config: baselineOnly ? normalizeFranchiseLabConfig({}) : config,
    baselineOnly,
    stressDrama: args.stressDrama === true,
    teamCount: selected.state.teams.length,
    seasonsRequested,
    scenario: scenarioId,
    userTeamId: selected.state.userTeamId,
    status: selected.status,
    seasonsCompleted: selected.seasonsCompleted,
    commandCount: selected.commandCount,
    engineVersion: context.engineVersion,
    dataVersion: packaged.manifest.dataVersion,
    durationMs,
    eventCounts,
    stateSummary: {
      players: selected.state.players.length,
      teams: selected.state.teams.length,
      gmLedgerEntries: selected.state.gmLedger.length,
      freeAgents: selected.state.freeAgentPlayers.length,
      archivedSeasons: selected.state.history.length,
    },
    champions,
    standings,
    events: selected.events,
    coaching: selected.coaching,
    livingAi: selected.livingAi,
    moraleIdentity: selected.moraleIdentity,
    staffMarket: selected.staffMarket,
    crisisRoster: selected.crisisRoster,
    eraFidelity: selected.eraFidelity,
    comparison,
  });

  const failures: string[] = [];
  if (selected.seasonsCompleted === 0) {
    failures.push('franchise lab completed zero seasons');
  }
  if (
    selected.status === 'active' &&
    selected.seasonsCompleted < Math.min(seasonsRequested, initialState.header.clockYears)
  ) {
    failures.push('franchise lab stopped early with an active run (guard exhausted)');
  }
  if (config.coaching && selected.coaching !== null && selected.coaching.stats.prepPicks === 0) {
    failures.push('coaching flag was enabled but zero pre-game preps were logged');
  }
  if (
    config.moraleIdentity &&
    selected.moraleIdentity !== null &&
    selected.moraleIdentity.profileCount === 0
  ) {
    failures.push('moraleIdentity flag was enabled but zero historical profiles were built');
  }
  if (
    config.staffMarket &&
    selected.staffMarket !== null &&
    selected.staffMarket.rows.length === 0
  ) {
    failures.push('staffMarket flag was enabled but zero staff rows were produced');
  }
  if (
    args.stressDrama === true &&
    selected.crisisRoster !== null &&
    selected.crisisRoster.totalDisabledExceptions === 0
  ) {
    failures.push('stress drama was enabled but zero Disabled Player Exceptions fired');
  }
  if (
    args.stressDrama === true &&
    selected.moraleIdentity !== null &&
    selected.moraleIdentity.stats.formalEntries === 0
  ) {
    failures.push('stress drama was enabled but zero formal trade demands fired');
  }

  const activeLabel = franchiseLabConfigLabels(payload.config);
  const eventMix = Object.entries(eventCounts)
    .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
    .map(([kind, count]) => `${kind} ${String(count)}`)
    .join(' · ');
  const details: string[] = [
    `Franchise Lab — six-system headless prototype suite · ${String(selected.state.teams.length)} teams · ${String(selected.seasonsCompleted)}/${String(seasonsRequested)} season(s) · seed ${seed} · ${selected.status}${args.stressDrama === true ? ' · STRESS DRAMA' : ''}`,
    `Systems: ${baselineOnly ? 'baseline (all off)' : activeLabel.length === 0 ? 'baseline (all off)' : activeLabel.join(', ')}${scenarioId === null || scenarioMeta === null ? '' : ` · scenario ${scenarioId} (${scenarioMeta.title}, era ${scenarioMeta.eraId})`}${args.stressDrama === true ? ' · forced DPE injury crunch + disgruntled-star trade demand injected at season start (diagnostic stress, not a balance A/B arm)' : ''}`,
    `Run: engine ${payload.engineVersion} · data ${payload.dataVersion} · ${durationMs.toFixed(1)} ms · ${String(payload.commandCount)} command(s) · state ${String(payload.stateSummary.players)} players / ${String(payload.stateSummary.gmLedgerEntries)} ledger entries / ${String(payload.stateSummary.freeAgents)} free agents`,
    `Events: ${String(selected.events.length)}${eventMix === '' ? '' : ` (${eventMix})`}`,
    ...(selected.state.teams.length < 30
      ? [
          `League size note: ${String(selected.state.teams.length)}-team lab field (${String(selected.state.teams.length / 2)} per conference) is a smoke/proving-ground size; use --teams 30 or --scenario for realistic playoff depth.`,
        ]
      : []),
    'Isolation: all six systems are opt-in; lab franchise clears the shipped persisted-morale store so its lab morale system runs alone (shipped persisted morale runs by default in `lab hot-seat`). No UI, no persistence, no shipped defaults changed.',
    'Seasons:',
    ...(selected.state.history.length === 0
      ? ['  - no archived seasons']
      : selected.state.history.map((archive) => {
          const top = [...archive.standings].sort((a, b) => b.wins - a.wins)[0];
          return `  - ${archive.seasonKey}: champion ${archive.championTeamName ?? archive.championTeamId ?? 'none'} · user ${String(archive.userRegularWins)}-${String(archive.userRegularLosses)} (${archive.userPlayoffFinish})${top === undefined ? '' : ` · best seed ${top.displayName} ${String(top.wins)}-${String(top.losses)}`}`;
        })),
  ];

  if (selected.coaching !== null) {
    details.push(
      '',
      'COACHING AGENCY & IDENTITIES',
      `  Prep ledger: ${String(selected.coaching.stats.prepPicks)} picks · ${String(selected.coaching.stats.prepHits)} counter hits (${selected.coaching.stats.prepHitRate.toFixed(1)}%) · timeouts ${String(selected.coaching.stats.timeoutsCalled)} · challenges ${String(selected.coaching.stats.challengesWon)}/${String(selected.coaching.stats.challengesAttempted)} won · closing switches ${String(selected.coaching.stats.closingSwitches)}`,
      '  Team | Scheme | Coach identity | Fit | Prep skill | Lever IQ | Closing | Exp',
      ...selected.coaching.identities.map(
        (row) =>
          `  ${row.teamName} | ${row.schemeLabel} | ${row.identityLabel} (${row.archetype}) | ${String(row.fit)} (O ${String(row.offenseFit)} / D ${String(row.defenseFit)}) | ${String(row.prepSkill)} | ${String(row.leverIq)} | ${String(row.closingTightness)} | ${row.experimentation.toFixed(2)}`,
      ),
      ...(selected.coaching.prepByTeam.length === 0
        ? []
        : [
            '  Prep mix:',
            ...selected.coaching.prepByTeam.slice(0, 6).map(
              (row) =>
                `    ${row.teamName}: ${row.hits}/${row.picks} hits (${row.hitRate.toFixed(0)}%) — ${Object.entries(
                  row.preps,
                )
                  .sort((a, b) => b[1] - a[1])
                  .map(([prep, count]) => `${prep} ${String(count)}`)
                  .join(', ')}`,
            ),
          ]),
      ...eventLinesMatching(
        selected,
        /coaching-timeout|coaching-closing|coaching-challenge|scheme-assigned/i,
        2,
        8,
      ),
    );
  }

  if (selected.livingAi !== null) {
    details.push(
      '',
      'LIVING 82-GAME LEAGUE AI',
      `  Timelines: ${Object.entries(selected.livingAi.timelines)
        .map(([timeline, count]) => `${timeline} ${String(count)}`)
        .join(' · ')}`,
      `  Star rest games ${String(selected.livingAi.totalStarRests)} · timeline pivots ${String(selected.livingAi.totalPivots)} · role-matched cover ${String(selected.livingAi.totalInjuryCover)} · deadline moves ${String(selected.livingAi.totalDeadlineMoves)} (${String(selected.livingAi.totalTrades)} real trades) · weekly focus changes ${String(selected.livingAi.weeklyFocusChanges)}`,
      '  Team | Timeline | GM | Training | Rest | Cover | Pivots | Deadline',
      ...selected.livingAi.teamRows.map(
        (row) =>
          `  ${row.teamName} | ${row.timeline} | ${row.gmPersonality} | ${row.trainingFocus} (${row.trainingIntensity}) | ${String(row.starRestGames)} | ${String(row.injuryCover)} | ${String(row.pivots)} | ${String(row.deadlineMoves)}`,
      ),
      ...eventLinesMatching(
        selected,
        /living-timeline|living-star-rest|living-injury-cover|living-deadline|living-trade|living-training/i,
        2,
        10,
      ),
    );
  }

  if (selected.moraleIdentity !== null) {
    details.push(
      '',
      'PERSISTED MORALE, CHEMISTRY & HISTORICAL IDENTITIES',
      `  Profiles ${String(selected.moraleIdentity.profileCount)} · injected schema identities ${String(selected.moraleIdentity.identitiesInjected)} · mean block mood swing ${selected.moraleIdentity.stats.meanMoodSwing.toFixed(1)} · meltdowns ${String(selected.moraleIdentity.stats.meltdowns)} · comebacks ${String(selected.moraleIdentity.stats.comebacks)} · formal demands ${String(selected.moraleIdentity.stats.formalEntries)} entries across ${String(selected.moraleIdentity.stats.formalPlayers)} player(s) · moved ${String(selected.moraleIdentity.stats.moved)} · no-taker ${String(selected.moraleIdentity.stats.noTaker)} · cooled unmoved ${String(selected.moraleIdentity.stats.cooledDown)} · still demanding ${String(selected.moraleIdentity.stats.stillDemanding)}`,
      `  Demand stages: ${Object.entries(selected.moraleIdentity.stageCounts)
        .map(([stage, count]) => `${stage} ${String(count)}`)
        .join(' · ')}`,
      '  Historical spotlight: Player | Team | OVR | Archetype (curve) | Work/Ego/Vol/Mentor/Clutch | Derivation',
      ...selected.moraleIdentity.spotlight.map(
        (row) =>
          `  ${row.displayName} | ${row.teamId} | ${String(row.overall)} | ${row.archetype} (${row.growthCurve}) | ${String(row.workEthicScore)}/${String(row.egoScore)}/${String(row.volatilityScore)}/${String(row.mentorAuraScore)}/${String(row.clutchPoiseScore)} | ${row.derivation}`,
      ),
      '  Lowest mood / demand board: Player | Team | Mood (derived) | Stage | Patience | MPG',
      ...selected.moraleIdentity.moodRows
        .slice(0, 8)
        .map(
          (row) =>
            `  ${row.displayName} | ${row.teamId} | ${String(row.mood)} (${String(row.derivedMorale)}) | ${row.stage} | ${String(row.patience)} | ${row.minutesPerGame.toFixed(1)}`,
        ),
      ...(selected.moraleIdentity.tradeEvents.length === 0
        ? []
        : [
            '  Trade-demand pipeline:',
            ...selected.moraleIdentity.tradeEvents
              .slice(-8)
              .map(
                (event) =>
                  `    ${event.displayName} (${event.fromTeamId}, ${String(event.seasonYear)}): ${event.outcome}${event.returnRatio === null ? '' : ` at ${String(Math.round(event.returnRatio * 100))}% fair value`} — ${event.note}`,
              ),
          ]),
    );
  }

  if (selected.staffMarket !== null) {
    details.push(
      '',
      'STAFF & HEAD-COACH MARKET UNDER OWNER BUDGETS',
      `  Teams ${String(selected.staffMarket.summary.teams)} · avg budget ${formatMoney(selected.staffMarket.summary.averageBudget)} · avg committed ${formatMoney(selected.staffMarket.summary.averageCommitted)} · hires ${String(selected.staffMarket.summary.totalHires)} · fires ${String(selected.staffMarket.summary.totalFires)} · user HC ${selected.staffMarket.summary.userHeadCoach ?? 'vacant'} · user training tier ${selected.staffMarket.summary.userTrainingTier}`,
      '  Team | Budget | Committed | Head Coach | Pref scheme | Personality | Perf tier | Dev skill | Crunch IQ',
      ...selected.staffMarket.rows.map(
        (row) =>
          `  ${row.teamName} | ${formatMoney(row.budgetDollars)} | ${formatMoney(row.committedDollars)} | ${row.headCoach} | ${row.preferredScheme ?? '—'} | ${row.personality ?? '—'} | ${row.performanceTier} | ${String(row.developmentSkill)} | ${String(row.crunchIq)}`,
      ),
      ...(selected.staffMarket.hireLog.length === 0
        ? []
        : [
            '  Staff carousel moves:',
            ...selected.staffMarket.hireLog
              .slice(-8)
              .map(
                (entry) =>
                  `    ${String(entry.seasonYear)} ${entry.kind.toUpperCase()} ${entry.teamId} ${entry.role}: ${entry.displayName} (${formatMoney(entry.salaryDollars)})`,
              ),
          ]),
    );
  }

  if (selected.crisisRoster !== null) {
    details.push(
      '',
      'CRISIS ROSTER & HARDSHIP MANAGEMENT',
      `  Active crises ${String(selected.crisisRoster.activeCrises)} · crisis episodes ${String(selected.crisisRoster.totalCrisisEpisodes)} · hardship signings ${String(selected.crisisRoster.totalHardshipSignings)} · disabled player exceptions ${String(selected.crisisRoster.totalDisabledExceptions)} · load-managed games ${String(selected.crisisRoster.totalLoadManagedGames)}`,
      ...selected.crisisRoster.rows
        .filter(
          (row) =>
            row.level !== 'stable' ||
            row.hardshipSignings > 0 ||
            row.disabledException ||
            row.loadManagedGames > 0,
        )
        .map(
          (row) =>
            `  ${row.teamName}: ${row.level} · injured ${String(row.injuredCount)} (${String(row.rotationInjured)} rotation) · healthy ${String(row.availableHealthy)} · hardship ${String(row.hardshipSignings)} · DPE ${row.disabledException ? 'yes' : 'no'} · load caps ${String(row.loadManagedGames)} · crisis games ${String(row.crisisGames)}`,
        ),
      ...eventLinesMatching(
        selected,
        /crisis-level|crisis-hardship|crisis-disabled|crisis-load/i,
        2,
        8,
      ),
    );
  }

  if (selected.eraFidelity !== null) {
    details.push(
      '',
      'ERA FIDELITY & EVOLUTION',
      `  Contract reprice: ${String(selected.eraFidelity.repricedPlayers)} players · league payroll delta ${formatMoney(selected.eraFidelity.payrollDeltaDollars)} · profile ${selected.eraFidelity.profileVersion}`,
      '  Season | Cap actual / sim | Growth | Max salary | Pace | 3P rate | FTr | Assist | OREB | Evolved',
      ...selected.eraFidelity.snapshots.map(
        (snap) =>
          `  ${String(snap.seasonYear)} | ${formatMoney(snap.salaryCapDollars)} / ${formatMoney(snap.capLineSimulationDollars)} | x${String(snap.capGrowthFactorFromOpening)} | ${formatMoney(snap.maxSalaryDollars)} | ${snap.pace.toFixed(1)} | ${(snap.threePointRate * 100).toFixed(1)}% | ${snap.freeThrowAttemptRate.toFixed(3)} | ${(snap.assistRate * 100).toFixed(1)}% | ${(snap.offensiveReboundRate * 100).toFixed(1)}% | ${snap.evolved ? 'yes' : 'no'}`,
      ),
    );
  }

  if (comparison !== null) {
    details.push(
      '',
      'BASELINE vs EXPERIMENT COMPARISON',
      `  Mean |wins swing| per team-season ${comparison.meanAbsWinsSwing.toFixed(1)} · max ${String(comparison.maxAbsWinsSwing)} · superteam delta ${comparison.superteamWinsDelta >= 0 ? '+' : ''}${comparison.superteamWinsDelta.toFixed(1)} · weakest team delta ${comparison.weakestTeamWinsDelta >= 0 ? '+' : ''}${comparison.weakestTeamWinsDelta.toFixed(1)} · user delta ${comparison.userWinsDelta >= 0 ? '+' : ''}${comparison.userWinsDelta.toFixed(1)} · changed champions ${String(comparison.changedChampions)}`,
      `  Guardrail verdict: ${comparison.verdict} — ${comparison.note}`,
      `  Baseline champions: ${comparison.baselineChampions.join(', ') || 'none'}`,
      `  Selected champions: ${comparison.selectedChampions.join(', ') || 'none'}`,
      '  Team win deltas:',
      ...comparison.teamDeltas
        .slice(0, 12)
        .map(
          (row) =>
            `    ${row.teamName}: ${row.deltaWins >= 0 ? '+' : ''}${row.deltaWins.toFixed(1)} wins (initial talent ${row.initialTalent.toFixed(1)})`,
        ),
    );
  }

  const storylines = diverseStorylines(selected, 18);
  if (storylines.length > 0) {
    details.push('', 'STORYLINES (highest-priority events, deduped by kind)', ...storylines);
  }
  if (args.verbose === true && selected.events.length > 0) {
    details.push('', `FULL EVENT TIMELINE (${String(selected.events.length)} events)`);
    for (const event of selected.events) {
      details.push(
        `  [${event.seasonKey}${event.slot === null ? '' : ` slot ${String(event.slot)}`}] ${event.kind} · importance ${String(event.importance)} · ${event.headline} — ${event.detail}`,
      );
    }
  }
  details.push(
    '',
    `Events logged: ${String(selected.events.length)} · commands: ${String(selected.commandCount)} · guardrail: all-off baseline untouched.`,
  );

  return makeReport(
    'lab franchise',
    {
      seed,
      teams: selected.state.teams.length,
      seasons: seasonsRequested,
      systems: baselineOnly ? ['baseline'] : activeLabel,
      ...(scenarioId === null ? {} : { scenario: scenarioId }),
      ...(args.compare === true ? { compare: true } : {}),
      ...(args.verbose === true ? { verbose: true } : {}),
    },
    { details, payload, failures },
  );
}
