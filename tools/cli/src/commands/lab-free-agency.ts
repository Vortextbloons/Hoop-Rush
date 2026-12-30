import {
  buildStarPatienceStressTest,
  buildTradeLeagueSnapshot,
  expectedMarketSalaryDollars,
  formatOffseasonMoneyCompact,
  OFFSEASON_CONTRACT_TYPE_LABELS,
  OFFSEASON_MOTIVATION_LABELS,
  OFFSEASON_WAVE_LABELS,
  runOffseasonFreeAgency,
  STAR_PATIENCE_BAND_LABELS,
  tradeProspectsFromDraftCatalog,
  tradeSeasonKey,
} from '@hoop-rush/engine';
import {
  franchiseAbbreviation,
  franchiseIdSchema,
  OFFSEASON_CAP_LINE_DOLLARS,
  OFFSEASON_FIRST_APRON_DOLLARS,
  OFFSEASON_MOTIVATION_TAGS,
  OFFSEASON_SECOND_APRON_DOLLARS,
  offseasonContractTypeSchema,
  offseasonExtensionSchema,
  offseasonHardCapSchema,
  offseasonMotivationSchema,
  offseasonOptionDecisionSchema,
  offseasonPayrollTierSchema,
  offseasonSigningSchema,
  offseasonSigningToolSchema,
  offseasonWaveSummarySchema,
  playerIdSchema,
  seedFromString,
  seedSchema,
  starPatienceCheckSchema,
  starPatienceEventSchema,
  starPatienceTimelineSchema,
  type OffseasonCapSheet,
  type OffseasonSigning,
  type SeasonDraftCatalog,
  type Seed,
  type StarPatienceTimeline,
  type TradeLeagueSnapshot,
} from '@hoop-rush/data-contracts';
import { z } from 'zod';
import { UsageError } from '../args.ts';
import { makeReport, type CliReport } from '../report.ts';
import { createPackagedData, type PackagedData } from './data-loader.ts';

export function parseFreeAgencyLabSeed(raw: string | undefined): Seed {
  if (raw === undefined || raw.trim() === '') {
    return seedSchema.parse(seedFromString('hoop-free-agency-lab-seed:1'));
  }
  const trimmed = raw.trim();
  const direct = seedSchema.safeParse(trimmed);
  if (direct.success) return direct.data;
  if (/^\d+$/.test(trimmed)) {
    return seedSchema.parse(seedFromString(`hoop-free-agency-lab-seed:${trimmed}`));
  }
  throw new UsageError(
    `--seed must be a nonnegative integer or a 16-64 char hex seed (got "${raw}")`,
  );
}

export function latestFreeAgencyLabSeason(catalog: SeasonDraftCatalog): number {
  let latest = 1960;
  for (const candidate of catalog.candidates) {
    const year = Number(candidate.seasonKey.slice(0, 4));
    if (Number.isInteger(year) && year > latest) latest = year;
  }
  return latest;
}

export function parseFreeAgencyLabSeason(
  raw: string | undefined,
  catalog: SeasonDraftCatalog,
): number {
  if (raw === undefined || raw.trim() === '') {
    return latestFreeAgencyLabSeason(catalog);
  }
  const trimmed = raw.trim();
  if (!/^\d{4}$/.test(trimmed)) {
    throw new UsageError(`--season must be a four-digit starting year (got "${raw}")`);
  }
  const year = Number(trimmed);
  const latest = latestFreeAgencyLabSeason(catalog);
  if (year < 2002 || year > latest) {
    throw new UsageError(`--season must be between 2002 and ${String(latest)} (got "${raw}")`);
  }
  return year;
}

export interface FreeAgencyLabState {
  readonly packaged: PackagedData;
  readonly catalog: SeasonDraftCatalog;
  readonly seasonYear: number;
  readonly seasonKey: string;
  readonly seed: Seed;
  readonly snapshot: TradeLeagueSnapshot;
  readonly result: ReturnType<typeof runOffseasonFreeAgency>;
  readonly stressTest: ReturnType<typeof buildStarPatienceStressTest>;
}

function compareStrings(left: string, right: string): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

export function buildFreeAgencyLabState(args: {
  season?: string;
  seed?: string;
}): FreeAgencyLabState {
  const packaged = createPackagedData();
  const catalog = packaged.draftCatalog();
  const seasonYear = parseFreeAgencyLabSeason(args.season, catalog);
  const seed = parseFreeAgencyLabSeed(args.seed);
  const teams = packaged.manifest.modernFranchiseSlots.map((slot) => ({
    teamId: slot.franchiseId,
    displayName: slot.displayName,
  }));
  const snapshot = buildTradeLeagueSnapshot({
    seasonYear,
    seed,
    teams,
    prospects: tradeProspectsFromDraftCatalog(catalog),
  });
  const result = runOffseasonFreeAgency(snapshot, { seed, seasonYear });
  const subjectPlayer = [...snapshot.players].sort((left, right) => {
    if (right.overall !== left.overall) return right.overall - left.overall;
    return compareStrings(left.playerId, right.playerId);
  })[0];
  if (subjectPlayer === undefined) {
    throw new UsageError('free agency lab: the snapshot has no players');
  }
  const subjectTeam = snapshot.teams.find((team) => team.teamId === subjectPlayer.teamId);
  const stressSubject = {
    playerId: subjectPlayer.playerId,
    displayName: subjectPlayer.displayName,
    overall: subjectPlayer.overall,
    age: subjectPlayer.age,
    salaryDollars: expectedMarketSalaryDollars(subjectPlayer, seasonYear),
    teamId: subjectPlayer.teamId,
    teamName: subjectTeam?.displayName ?? subjectPlayer.teamId,
  };
  const stressTest = buildStarPatienceStressTest({
    subject: stressSubject,
    seasonYear,
  });
  return {
    packaged,
    catalog,
    seasonYear,
    seasonKey: tradeSeasonKey(seasonYear),
    seed,
    snapshot,
    result,
    stressTest,
  };
}

const capTeamSnapshotSchema = z.object({
  teamId: franchiseIdSchema,
  displayName: z.string().min(1).max(96),
  abbreviation: z.string().min(1).max(8),
  wins: z.number().int().min(0).max(82),
  losses: z.number().int().min(0).max(82),
  payrollDollars: z.number().int().nonnegative(),
  capSpaceDollars: z.number().int().nonnegative(),
  tier: offseasonPayrollTierSchema,
  hardCappedAt: offseasonHardCapSchema,
  statusLabel: z.string().min(1).max(120),
  availableTools: z.array(offseasonContractTypeSchema),
  tools: z.array(offseasonSigningToolSchema),
  birdRightsFreeAgentIds: z.array(playerIdSchema),
});

const labFreeAgencyPayloadSchema = z.object({
  schemaVersion: z.literal(1),
  command: z.literal('lab free-agency'),
  seasonYear: z.number().int(),
  seasonKey: z.string().min(1).max(16),
  seed: z.string().min(1).max(64),
  dataVersion: z.string().min(1).max(64),
  teamCount: z.number().int(),
  playerCount: z.number().int(),
  offseasonSummary: z.object({
    expiredCount: z.number().int().nonnegative(),
    freeAgentCount: z.number().int().nonnegative(),
    optionDecisionCount: z.number().int().nonnegative(),
    optionsExercised: z.number().int().nonnegative(),
    optionsDeclined: z.number().int().nonnegative(),
    extensionOfferedCount: z.number().int().nonnegative(),
    extensionsAccepted: z.number().int().nonnegative(),
    extensionsRefused: z.number().int().nonnegative(),
    signingCount: z.number().int().nonnegative(),
    unsignedCount: z.number().int().nonnegative(),
    motivationCounts: z
      .array(
        z.object({
          motivation: offseasonMotivationSchema,
          count: z.number().int().nonnegative(),
        }),
      )
      .length(4),
    waveSummaries: z.array(offseasonWaveSummarySchema),
    leagueStarPatience: z.object({
      tracked: z.number().int().nonnegative(),
      content: z.number().int().nonnegative(),
      restless: z.number().int().nonnegative(),
      extensionRefusal: z.number().int().nonnegative(),
      tradeDemand: z.number().int().nonnegative(),
      events: z.array(starPatienceEventSchema),
      checks: z.array(starPatienceCheckSchema),
    }),
  }),
  capSnapshot: z.object({
    thresholds: z.object({
      capLineDollars: z.number().int().nonnegative(),
      firstApronDollars: z.number().int().nonnegative(),
      secondApronDollars: z.number().int().nonnegative(),
    }),
    teams: z.array(capTeamSnapshotSchema),
    groups: z.object({
      maxCapSpace: z.array(franchiseIdSchema),
      cappedOut: z.array(franchiseIdSchema),
      hardCappedFirstApron: z.array(franchiseIdSchema),
      hardCappedSecondApron: z.array(franchiseIdSchema),
    }),
    maxCapSpaceDollars: z.number().int().nonnegative(),
  }),
  optionDecisions: z.array(offseasonOptionDecisionSchema),
  extensions: z.array(offseasonExtensionSchema),
  topSignings: z.array(offseasonSigningSchema),
  starPatienceStressTest: z.object({
    subject: z.object({
      playerId: playerIdSchema,
      displayName: z.string().min(1).max(96),
      overall: z.number().int().min(40).max(100),
      age: z.number().int().min(18).max(45),
      teamId: franchiseIdSchema,
      teamName: z.string().min(1).max(96),
    }),
    stuck: starPatienceTimelineSchema,
    contender: starPatienceTimelineSchema,
  }),
});

export type LabFreeAgencyPayload = z.infer<typeof labFreeAgencyPayloadSchema>;

const CONTRACT_TYPE_SHORT_LABELS: Readonly<Record<string, string>> = {
  'cap-space': 'Cap Space',
  'bird-rights': 'Bird Rights',
  'room-exception': 'Room Exc',
  'full-mle': 'Full MLE',
  'taxpayer-mle': 'Taxpayer MLE',
  'veteran-minimum': 'Vet Min',
  'rookie-scale': 'Rookie Scale',
};

function statusLabelForCapSheet(capSheet: OffseasonCapSheet): string {
  if (capSheet.tier === 'under-cap') {
    return capSheet.capSpaceDollars > 0
      ? `Under cap — ${formatOffseasonMoneyCompact(capSheet.capSpaceDollars)} cap space`
      : 'Under cap — no cap space (Room Exception)';
  }
  if (capSheet.tier === 'over-cap-below-first-apron') {
    return 'Capped out — Full MLE only';
  }
  if (capSheet.tier === 'between-aprons') {
    return 'Hard-capped at 1st apron — Taxpayer MLE only';
  }
  return 'Hard-capped at 2nd apron — Vet Min + Bird Rights only';
}

function teamSnapshotFor(
  state: FreeAgencyLabState,
  capSheet: OffseasonCapSheet,
): z.infer<typeof capTeamSnapshotSchema> {
  const team = state.snapshot.teams.find((entry) => entry.teamId === capSheet.teamId);
  const availableTools = capSheet.tools.filter((tool) => tool.available).map((tool) => tool.tool);
  return capTeamSnapshotSchema.parse({
    teamId: capSheet.teamId,
    displayName: team?.displayName ?? capSheet.teamId,
    abbreviation: franchiseAbbreviation(capSheet.teamId),
    wins: team?.wins ?? 0,
    losses: team?.losses ?? 0,
    payrollDollars: capSheet.payrollDollars,
    capSpaceDollars: capSheet.capSpaceDollars,
    tier: capSheet.tier,
    hardCappedAt: capSheet.hardCappedAt,
    statusLabel: statusLabelForCapSheet(capSheet),
    availableTools,
    tools: capSheet.tools,
    birdRightsFreeAgentIds: capSheet.birdRightsFreeAgentIds,
  });
}

function isDiscountSigning(signing: OffseasonSigning): boolean {
  return (
    signing.runnerUpContract !== null &&
    signing.runnerUpContract.guaranteedDollars > signing.contract.guaranteedDollars
  );
}

export function selectTopSignings(signings: readonly OffseasonSigning[]): OffseasonSigning[] {
  const sorted = [...signings].sort((left, right) => {
    if (right.overall !== left.overall) return right.overall - left.overall;
    if (right.contract.guaranteedDollars !== left.contract.guaranteedDollars) {
      return right.contract.guaranteedDollars - left.contract.guaranteedDollars;
    }
    return compareStrings(left.playerId, right.playerId);
  });
  const selected: OffseasonSigning[] = [];
  const selectedIds = new Set<string>();
  const add = (signing: OffseasonSigning): void => {
    if (selectedIds.has(signing.playerId)) return;
    selectedIds.add(signing.playerId);
    selected.push(signing);
  };
  for (const signing of sorted.slice(0, 8)) add(signing);
  const ringStory = sorted.find(
    (signing) => signing.motivation === 'ring-chaser' && isDiscountSigning(signing),
  );
  if (ringStory !== undefined) add(ringStory);
  const loyalStory = sorted.find(
    (signing) =>
      signing.motivation === 'loyalist' &&
      signing.teamId === signing.incumbentTeamId &&
      isDiscountSigning(signing),
  );
  if (loyalStory !== undefined) add(loyalStory);
  const spotlightStory = sorted.find(
    (signing) => signing.motivation === 'spotlight-seeker' && isDiscountSigning(signing),
  );
  if (spotlightStory !== undefined) add(spotlightStory);
  return [...selected]
    .sort((left, right) => {
      if (right.overall !== left.overall) return right.overall - left.overall;
      if (right.contract.guaranteedDollars !== left.contract.guaranteedDollars) {
        return right.contract.guaranteedDollars - left.contract.guaranteedDollars;
      }
      return compareStrings(left.playerId, right.playerId);
    })
    .slice(0, 12);
}

function formatContract(contract: OffseasonSigning['contract']): string {
  const average = contract.firstYearSalaryDollars;
  const optionSuffix = contract.option === 'none' ? '' : `, ${contract.option} option`;
  return `${String(contract.years)}y ${formatOffseasonMoneyCompact(contract.totalDollars)} (${formatOffseasonMoneyCompact(average)}/yr, ${OFFSEASON_CONTRACT_TYPE_LABELS[contract.contractType]}${optionSuffix}; guaranteed ${formatOffseasonMoneyCompact(contract.guaranteedDollars)})`;
}

function formatTimelineLines(timeline: StarPatienceTimeline): string[] {
  const lines: string[] = [];
  const headline = `${timeline.scenarioLabel}: ${String(timeline.initialPatience)} -> ${String(timeline.finalPatience)} · ${STAR_PATIENCE_BAND_LABELS[timeline.finalBand]} · extension refused: ${timeline.extensionRefused ? 'yes' : 'no'} · extension accepted: ${timeline.extensionAccepted ? 'yes' : 'no'} · trade demand: ${timeline.tradeDemanded ? 'yes' : 'no'}`;
  lines.push(`    ${headline}`);
  for (const row of timeline.rows) {
    const extensionNote =
      row.extensionOutcome === 'none'
        ? ''
        : ` · extension ${row.extensionOutcome}${row.extensionReason === null ? '' : ` (${row.extensionReason})`}`;
    lines.push(
      `      ${String(row.seasonYear)}: ${String(row.teamWins)}-${String(row.teamLosses)}, ${row.playoffResult} -> patience ${String(row.previousPatience)}->${String(row.patience)} (${STAR_PATIENCE_BAND_LABELS[row.band]}) [win ${row.winDelta.toFixed(1)}, playoffs ${row.playoffDelta.toFixed(1)}, role ${row.roleDelta.toFixed(1)}, contract ${row.contractDelta.toFixed(1)}]${extensionNote}`,
    );
  }
  if (timeline.events.length === 0) {
    lines.push('      events: none');
  } else {
    for (const event of timeline.events) {
      lines.push(
        `      event [${event.kind}] ${String(event.seasonYear)} (patience ${String(event.patience)}): ${event.summary}`,
      );
    }
  }
  return lines;
}

export function formatLabFreeAgencyLines(
  state: FreeAgencyLabState,
  payload: LabFreeAgencyPayload,
): string[] {
  const lines: string[] = [];
  const { result } = state;
  lines.push(
    `Free Agency Lab: ${state.seasonKey} · seed ${state.seed} · data ${state.packaged.manifest.dataVersion} · ${String(state.snapshot.teams.length)} teams · ${String(state.snapshot.players.length)} players`,
  );
  const optionsExercised = result.optionDecisions.filter((decision) => decision.exercised).length;
  const optionsDeclined = result.optionDecisions.length - optionsExercised;
  const extensionsAccepted = result.extensions.filter((extension) => extension.accepted).length;
  const extensionsRefused = result.extensions.length - extensionsAccepted;
  lines.push(
    `Offseason: ${String(result.expiredPlayerIds.length)} expired contracts (${String(result.initialFreeAgents.length)} FAs) · ${String(result.optionDecisions.length)} option decisions (${String(optionsExercised)} exercised, ${String(optionsDeclined)} declined) · ${String(result.extensions.length)} early extensions (${String(extensionsAccepted)} accepted, ${String(extensionsRefused)} refused)`,
  );
  lines.push(
    `Waves: ${result.waves
      .map(
        (wave) =>
          `${OFFSEASON_WAVE_LABELS[wave.wave]} ${String(wave.signingCount)}/${String(wave.freeAgentCount)} signed (${String(wave.offerCount)} offers, ${formatOffseasonMoneyCompact(wave.totalGuaranteedDollars)} guaranteed)`,
      )
      .join(' · ')}`,
  );

  lines.push('');
  lines.push('CAP & APRON SNAPSHOT (pre-free-agency)');
  lines.push(
    `  cap line ${formatOffseasonMoneyCompact(payload.capSnapshot.thresholds.capLineDollars)} · 1st apron ${formatOffseasonMoneyCompact(payload.capSnapshot.thresholds.firstApronDollars)} · 2nd apron ${formatOffseasonMoneyCompact(payload.capSnapshot.thresholds.secondApronDollars)}`,
  );
  const teamSnapshotById = new Map<string, LabFreeAgencyPayload['capSnapshot']['teams'][number]>(
    payload.capSnapshot.teams.map((team) => [team.teamId, team]),
  );
  const printGroup = (label: string, teamIds: readonly string[], note?: string): void => {
    lines.push(`  ${label} (${String(teamIds.length)})${note === undefined ? '' : ` — ${note}`}`);
    if (teamIds.length === 0) {
      lines.push('    (none)');
      return;
    }
    for (const teamId of teamIds) {
      const team = teamSnapshotById.get(teamId);
      if (team === undefined) continue;
      const toolLabels = team.availableTools
        .map((tool) => CONTRACT_TYPE_SHORT_LABELS[tool] ?? tool)
        .join(', ');
      const birdRightsCount = team.birdRightsFreeAgentIds.length;
      lines.push(
        `    ${team.abbreviation} ${team.displayName} (${String(team.wins)}-${String(team.losses)}): payroll ${formatOffseasonMoneyCompact(team.payrollDollars)} · cap space ${formatOffseasonMoneyCompact(team.capSpaceDollars)} · ${team.statusLabel} · tools: ${toolLabels}${birdRightsCount > 0 ? ` · Bird Rights FAs: ${String(birdRightsCount)}` : ''}`,
      );
    }
  };
  const maxCapLeader = payload.capSnapshot.groups.maxCapSpace[0];
  const leaderTeam = maxCapLeader === undefined ? undefined : teamSnapshotById.get(maxCapLeader);
  printGroup(
    'Holding max cap space (under cap)',
    payload.capSnapshot.groups.maxCapSpace,
    leaderTeam === undefined
      ? undefined
      : `max ${leaderTeam.abbreviation} ${formatOffseasonMoneyCompact(payload.capSnapshot.maxCapSpaceDollars)}`,
  );
  printGroup('Capped out (over cap, below 1st apron)', payload.capSnapshot.groups.cappedOut);
  printGroup(
    'Hard-capped at 1st apron (taxpayer MLE, max 2 years)',
    payload.capSnapshot.groups.hardCappedFirstApron,
  );
  printGroup(
    'Hard-capped at 2nd apron (vet minimum + Bird Rights only)',
    payload.capSnapshot.groups.hardCappedSecondApron,
  );

  lines.push('');
  lines.push('OPTION DECISIONS & EARLY EXTENSIONS');
  const declinedOptions = result.optionDecisions
    .filter((decision) => !decision.exercised)
    .slice(0, 5);
  lines.push(
    `  options: ${String(result.optionDecisions.length)} total · ${String(optionsExercised)} exercised · ${String(optionsDeclined)} declined`,
  );
  for (const decision of declinedOptions) {
    lines.push(
      `    declined: ${decision.displayName} (${decision.teamName}, ${decision.optionType} option, ${formatOffseasonMoneyCompact(decision.salaryDollars)})`,
    );
  }
  lines.push(
    `  early extensions: ${String(result.extensions.length)} offered · ${String(extensionsAccepted)} accepted · ${String(extensionsRefused)} refused`,
  );
  for (const extension of [...result.extensions]
    .sort(
      (left, right) =>
        right.overall - left.overall || compareStrings(left.playerId, right.playerId),
    )
    .slice(0, 5)) {
    lines.push(
      `    ${extension.accepted ? 'accepted' : 'refused'}: ${extension.displayName} (${extension.teamName}, ${String(extension.overall)} OVR) — ${extension.reason}`,
    );
  }

  lines.push('');
  lines.push('TOP SIGNINGS & SNUBS');
  lines.push('  Player | Motivation | Winning Team & Contract | Runner-Up Offer Turned Down | Why');
  for (const signing of payload.topSignings) {
    const playerLabel = `${signing.displayName} (${String(signing.overall)} OVR, age ${String(signing.age)}, ${signing.positions.join('/')})`;
    const winnerLabel = `${signing.teamName} — ${formatContract(signing.contract)}`;
    const runnerLabel =
      signing.runnerUpTeamName !== null && signing.runnerUpContract !== null
        ? `${signing.runnerUpTeamName} — ${formatContract(signing.runnerUpContract)}`
        : 'none';
    lines.push(
      `  ${playerLabel} | ${OFFSEASON_MOTIVATION_LABELS[signing.motivation]} | ${winnerLabel} | ${runnerLabel} | ${signing.reason}`,
    );
  }

  lines.push('');
  lines.push('STAR PATIENCE STRESS TEST');
  lines.push(
    `  subject: ${payload.starPatienceStressTest.subject.displayName} (${payload.starPatienceStressTest.subject.teamName}, ${String(payload.starPatienceStressTest.subject.overall)} OVR, age ${String(payload.starPatienceStressTest.subject.age)})`,
  );
  lines.push(
    '  thresholds: Content >= 65 · Restless 45-64 (leaks/rumors) · Extension Refusal 25-44 · Formal Trade Demand < 25',
  );
  lines.push(...formatTimelineLines(payload.starPatienceStressTest.stuck));
  lines.push(...formatTimelineLines(payload.starPatienceStressTest.contender));
  lines.push(
    `  league star patience check: ${String(payload.offseasonSummary.leagueStarPatience.tracked)} tracked · Content ${String(payload.offseasonSummary.leagueStarPatience.content)} · Restless ${String(payload.offseasonSummary.leagueStarPatience.restless)} · Extension Refusal ${String(payload.offseasonSummary.leagueStarPatience.extensionRefusal)} · Trade Demand ${String(payload.offseasonSummary.leagueStarPatience.tradeDemand)}`,
  );
  return lines;
}

export function labFreeAgency(args: { season?: string; seed?: string }): CliReport {
  const state = buildFreeAgencyLabState(args);
  const { result, stressTest } = state;
  const capTeams = [...result.capSheets]
    .sort((left, right) => compareStrings(left.teamId, right.teamId))
    .map((capSheet) => teamSnapshotFor(state, capSheet));
  const underCap = capTeams
    .filter((team) => team.tier === 'under-cap')
    .sort(
      (left, right) =>
        right.capSpaceDollars - left.capSpaceDollars || compareStrings(left.teamId, right.teamId),
    );
  const cappedOut = capTeams
    .filter((team) => team.tier === 'over-cap-below-first-apron')
    .sort(
      (left, right) =>
        right.payrollDollars - left.payrollDollars || compareStrings(left.teamId, right.teamId),
    );
  const hardCappedFirst = capTeams
    .filter((team) => team.tier === 'between-aprons')
    .sort(
      (left, right) =>
        right.payrollDollars - left.payrollDollars || compareStrings(left.teamId, right.teamId),
    );
  const hardCappedSecond = capTeams
    .filter((team) => team.tier === 'above-second-apron')
    .sort(
      (left, right) =>
        right.payrollDollars - left.payrollDollars || compareStrings(left.teamId, right.teamId),
    );
  const optionsExercised = result.optionDecisions.filter((decision) => decision.exercised).length;
  const optionsDeclined = result.optionDecisions.length - optionsExercised;
  const extensionsAccepted = result.extensions.filter((extension) => extension.accepted).length;
  const extensionsRefused = result.extensions.length - extensionsAccepted;
  const motivationCounts = OFFSEASON_MOTIVATION_TAGS.map((motivation) => ({
    motivation,
    count: result.initialFreeAgents.filter((fa) => fa.motivation === motivation).length,
  }));
  const leagueEvents = result.leagueStarPatience.flatMap((check) => check.events);
  const bandCounts = {
    content: result.leagueStarPatience.filter((check) => check.band === 'content').length,
    restless: result.leagueStarPatience.filter((check) => check.band === 'restless').length,
    extensionRefusal: result.leagueStarPatience.filter(
      (check) => check.band === 'extension-refusal',
    ).length,
    tradeDemand: result.leagueStarPatience.filter((check) => check.band === 'trade-demand').length,
  };
  const topSignings = selectTopSignings(result.signings);

  const payload = labFreeAgencyPayloadSchema.parse({
    schemaVersion: 1,
    command: 'lab free-agency',
    seasonYear: state.seasonYear,
    seasonKey: state.seasonKey,
    seed: state.seed,
    dataVersion: state.packaged.manifest.dataVersion,
    teamCount: state.snapshot.teams.length,
    playerCount: state.snapshot.players.length,
    offseasonSummary: {
      expiredCount: result.expiredPlayerIds.length,
      freeAgentCount: result.initialFreeAgents.length,
      optionDecisionCount: result.optionDecisions.length,
      optionsExercised,
      optionsDeclined,
      extensionOfferedCount: result.extensions.length,
      extensionsAccepted,
      extensionsRefused,
      signingCount: result.signings.length,
      unsignedCount: result.unsignedPlayerIds.length,
      motivationCounts,
      waveSummaries: [...result.waves],
      leagueStarPatience: {
        tracked: result.leagueStarPatience.length,
        content: bandCounts.content,
        restless: bandCounts.restless,
        extensionRefusal: bandCounts.extensionRefusal,
        tradeDemand: bandCounts.tradeDemand,
        events: leagueEvents,
        checks: [...result.leagueStarPatience],
      },
    },
    capSnapshot: {
      thresholds: {
        capLineDollars: OFFSEASON_CAP_LINE_DOLLARS,
        firstApronDollars: OFFSEASON_FIRST_APRON_DOLLARS,
        secondApronDollars: OFFSEASON_SECOND_APRON_DOLLARS,
      },
      teams: capTeams,
      groups: {
        maxCapSpace: underCap.map((team) => team.teamId),
        cappedOut: cappedOut.map((team) => team.teamId),
        hardCappedFirstApron: hardCappedFirst.map((team) => team.teamId),
        hardCappedSecondApron: hardCappedSecond.map((team) => team.teamId),
      },
      maxCapSpaceDollars: underCap[0]?.capSpaceDollars ?? 0,
    },
    optionDecisions: [...result.optionDecisions],
    extensions: [...result.extensions],
    topSignings,
    starPatienceStressTest: {
      subject: stressTest.subject,
      stuck: stressTest.stuck,
      contender: stressTest.contender,
    },
  });

  const failures: string[] = [];
  if (result.signings.length === 0) {
    failures.push('offseason free agency produced no signings');
  }
  if (result.unsignedPlayerIds.length > 0) {
    failures.push(
      `${String(result.unsignedPlayerIds.length)} free agents remained unsigned after roster fill`,
    );
  }
  if (!stressTest.stuck.tradeDemanded || !stressTest.stuck.extensionRefused) {
    failures.push('28-win star patience scenario did not reach extension refusal and trade demand');
  }
  if (stressTest.contender.tradeDemanded || stressTest.contender.extensionRefused) {
    failures.push('58-win contender star patience scenario unexpectedly broke');
  }

  const details = formatLabFreeAgencyLines(state, payload);
  return makeReport(
    'lab free-agency',
    {
      seasonYear: state.seasonYear,
      seasonKey: state.seasonKey,
      seed: state.seed,
      teamCount: state.snapshot.teams.length,
      playerCount: state.snapshot.players.length,
    },
    {
      details,
      failures,
      payload,
      exitCode: failures.length === 0 ? 0 : 1,
    },
  );
}

export { labFreeAgencyPayloadSchema };
