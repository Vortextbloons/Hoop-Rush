import { z } from 'zod';
import {
  HOT_SEAT_TRADE_DEADLINE_SLOT,
  franchiseIdSchema,
  hotSeatGmLedgerEntrySchema,
  hotSeatHeaderSchema,
  hotSeatReportCardSchema,
  hotSeatSeasonArchiveSchema,
  hotSeatStateSchema,
  playerVersionId as makePlayerVersionId,
  seedFromString,
  seedSchema,
  type HotSeatCommand,
  type HotSeatPlayer,
  type HotSeatState,
  type Position,
  type Seed,
  type TradePlayer,
  type TradeProposal,
} from '@hoop-rush/data-contracts';
import {
  applyHotSeatCommand,
  assignProgressionTrajectory,
  buildHotSeatReportCard,
  buildTradeLeagueSnapshot,
  championHistoryOf,
  createEngineContext,
  createHotSeatState,
  createSyntheticHotSeatPlayer,
  hotSeatTradeOffersForUserBestPlayer,
  seasonKeyForYear,
  tradeProspectsFromDraftCatalog,
  type HotSeatCommandEnvironment,
  type HotSeatInitialTeam,
} from '@hoop-rush/engine';
import { parseCount, UsageError } from '../args.ts';
import { makeReport, type CliReport } from '../report.ts';
import { createPackagedData, resolveEraProfile } from './data-loader.ts';

const LAB_NOW_ISO = '2026-01-01T00:00:00.000Z';
const HOT_SEAT_DEFAULT_TEAMS = 30;
const HOT_SEAT_DEFAULT_YEARS = 4;

export function resolveHotSeatSeed(raw: string | undefined): Seed {
  if (raw === undefined || raw.trim() === '') {
    return seedSchema.parse(seedFromString('hoop-rush-hot-seat:1'));
  }
  const trimmed = raw.trim();
  const direct = seedSchema.safeParse(trimmed);
  if (direct.success) return direct.data;
  return seedSchema.parse(seedFromString(`hoop-rush-hot-seat:${trimmed}`));
}

function latestCatalogSeasonYear(candidates: readonly { seasonKey: string }[]): number {
  let latest = 2002;
  for (const candidate of candidates) {
    const year = Number(candidate.seasonKey.slice(0, 4));
    if (Number.isInteger(year) && year > latest) latest = year;
  }
  return latest;
}

function candidatePositions(candidate: {
  positions: { primary: Position; secondary: readonly Position[]; playable: readonly Position[] };
}): { primary: Position; secondary: Position[]; playable: Position[] } {
  const playable = [
    ...new Set([candidate.positions.primary, ...candidate.positions.playable]),
  ].sort();
  const secondary = [...new Set(candidate.positions.secondary)].filter(
    (position) => position !== candidate.positions.primary,
  );
  return { primary: candidate.positions.primary, secondary: secondary.slice(0, 4), playable };
}

function buildInitialHotSeatLeague(args: {
  manifest?: string;
  seed: Seed;
  teamCount: number;
  years: 4 | 5;
  userTeamId?: string;
}): { state: HotSeatState; packaged: ReturnType<typeof createPackagedData>; eraId: string } {
  const packaged = createPackagedData(args.manifest);
  const catalog = packaged.draftCatalog();
  const seasonYear = latestCatalogSeasonYear(catalog.candidates);
  const slots = packaged.manifest.modernFranchiseSlots.slice(0, args.teamCount);
  if (slots.length !== args.teamCount) {
    throw new UsageError(
      `manifest has only ${String(packaged.manifest.modernFranchiseSlots.length)} franchise slots; cannot build ${String(args.teamCount)} teams`,
    );
  }
  const half = args.teamCount / 2;
  const selectedTeams: HotSeatInitialTeam[] = slots.map((slot, index) => ({
    teamId: franchiseIdSchema.parse(slot.franchiseId),
    displayName: slot.displayName,
    abbreviation: slot.franchiseId.slice(0, 3).toUpperCase(),
    conference: index < half ? 'east' : 'west',
  }));
  const userTeamId =
    args.userTeamId !== undefined
      ? franchiseIdSchema.parse(args.userTeamId)
      : (selectedTeams[0]?.teamId ?? franchiseIdSchema.parse('hawks'));
  if (!selectedTeams.some((team) => team.teamId === userTeamId)) {
    throw new UsageError(`--team ${String(args.userTeamId)} is not in the selected league field`);
  }
  const snapshot = buildTradeLeagueSnapshot({
    seasonYear,
    seed: args.seed,
    teams: selectedTeams.map((team) => ({ teamId: team.teamId, displayName: team.displayName })),
    prospects: tradeProspectsFromDraftCatalog(catalog),
    rosterSize: 10,
  });
  const candidateByPlayer = new Map<string, (typeof catalog.candidates)[number]>();
  for (const candidate of catalog.candidates) {
    const candidateYear = Number(candidate.seasonKey.slice(0, 4));
    if (!Number.isInteger(candidateYear) || candidateYear > seasonYear) continue;
    const existing = candidateByPlayer.get(candidate.playerId);
    if (
      existing === undefined ||
      candidate.seasonKey > existing.seasonKey ||
      (candidate.seasonKey === existing.seasonKey &&
        candidate.summaryRatings.overallRating > existing.summaryRatings.overallRating)
    ) {
      candidateByPlayer.set(candidate.playerId, candidate);
    }
  }
  const initialSeasonKey = seasonKeyForYear(seasonYear);
  const players: HotSeatPlayer[] = snapshot.players.map((tradePlayer: TradePlayer) => {
    const candidate = candidateByPlayer.get(tradePlayer.playerId);
    const careerSeed = seedSchema.parse(
      seedFromString(`hoop-rush-hot-seat:career:${args.seed}:${tradePlayer.playerId}`),
    );
    const contract = {
      salaryDollars: tradePlayer.contract.salaryDollars,
      yearsRemaining: Math.max(1, Math.min(5, tradePlayer.contract.yearsRemaining)),
      optionType: tradePlayer.contract.option
        ? tradePlayer.contract.rookieScale
          ? ('team' as const)
          : ('player' as const)
        : ('none' as const),
      rookieScale: tradePlayer.contract.rookieScale,
      birdRights: tradePlayer.contract.birdRights,
      signedSeasonKey: initialSeasonKey,
    };
    if (candidate !== undefined) {
      const positions = candidatePositions(candidate);
      const overall = Math.max(40, Math.min(100, tradePlayer.overall));
      const trajectory = assignProgressionTrajectory(careerSeed, tradePlayer.playerId);
      const headroom =
        tradePlayer.age <= 21 ? 12 : tradePlayer.age <= 24 ? 7 : tradePlayer.age <= 27 ? 3 : 0;
      return {
        playerId: tradePlayer.playerId,
        playerVersionId: candidate.playerVersionId,
        displayName: tradePlayer.displayName,
        teamId: tradePlayer.teamId,
        age: tradePlayer.age,
        positions,
        heightInches: candidate.heightInches,
        weightLbs: candidate.weightLbs,
        summaryRatings: candidate.summaryRatings,
        detailedRatings: candidate.detailedRatings,
        tendencies: candidate.tendencies,
        stamina: candidate.stamina,
        durability: candidate.durability,
        ...(candidate.anchors === undefined ? {} : { anchors: candidate.anchors }),
        ...(candidate.reconstructedThreePoint === undefined
          ? {}
          : { reconstructedThreePoint: candidate.reconstructedThreePoint }),
        isRookie: false,
        draftYear: null,
        trajectory,
        peakOverall: Math.max(overall, candidate.summaryRatings.overallRating),
        potentialOverall: Math.min(99, overall + headroom),
        starPatience: 70,
        contract,
      };
    }
    const profileSeed = seedSchema.parse(
      seedFromString(`hoop-rush-hot-seat:profile:${args.seed}:${tradePlayer.playerId}`),
    );
    return createSyntheticHotSeatPlayer({
      playerId: tradePlayer.playerId,
      playerVersionId: makePlayerVersionId(
        tradePlayer.playerId,
        tradePlayer.teamId,
        'hot-seat',
        initialSeasonKey,
      ),
      displayName: tradePlayer.displayName,
      teamId: tradePlayer.teamId,
      age: tradePlayer.age,
      primaryPosition: tradePlayer.positions[0] ?? 'SF',
      playablePositions: tradePlayer.positions,
      overall: Math.max(40, Math.min(100, tradePlayer.overall)),
      seed: profileSeed,
      trajectorySeed: careerSeed,
      contract,
      isRookie: false,
      draftYear: null,
    });
  });
  const state = createHotSeatState({
    runId: `hot-seat-${args.seed.slice(0, 12)}`,
    runSeed: args.seed,
    nowIso: LAB_NOW_ISO,
    seasonYear,
    userTeamId,
    clockYears: args.years,
    teams: selectedTeams,
    players,
  });
  return { state, packaged, eraId: packaged.manifest.eraSimulationProfiles[0]?.eraId ?? 'modern' };
}

export const labHotSeatPayloadSchema = z.object({
  schemaVersion: z.literal(1),
  command: z.literal('lab hot seat'),
  seed: seedSchema,
  years: z.number().int().min(4).max(5),
  teamCount: z.number().int().min(6).max(30),
  userTeamId: franchiseIdSchema,
  seasonKey: z.string().min(1).max(16),
  status: z.enum(['active', 'completed']),
  seasonsCompleted: z.number().int().nonnegative(),
  playerCount: z.number().int().positive(),
  commandCount: z.number().int().nonnegative(),
  tradeDeadlineSlot: z.number().int().min(50).max(55),
  tradesExecuted: z.number().int().nonnegative(),
  draftPicksLogged: z.number().int().nonnegative(),
  header: hotSeatHeaderSchema,
  gmLedger: z.array(hotSeatGmLedgerEntrySchema),
  history: z.array(hotSeatSeasonArchiveSchema),
  reportCard: hotSeatReportCardSchema,
  champions: z.array(
    z.object({
      seasonKey: z.string().min(1).max(16),
      teamId: franchiseIdSchema,
      teamName: z.string().min(1).max(96),
    }),
  ),
});
export type LabHotSeatPayload = z.infer<typeof labHotSeatPayloadSchema>;

export interface LabHotSeatArgs {
  seed?: string;
  years?: string;
  teams?: string;
  team?: string;
  manifest?: string;
}

type HotSeatCommandDraft =
  | { type: 'advance-hot-seat-regular'; slots: number }
  | { type: 'advance-hot-seat-playoffs' }
  | { type: 'run-hot-seat-draft' }
  | { type: 'make-hot-seat-draft-pick'; prospectId: string }
  | { type: 'advance-hot-seat-offseason' }
  | { type: 'advance-hot-seat-progression' }
  | { type: 'advance-hot-seat-next-season' }
  | { type: 'execute-hot-seat-trade'; proposal: TradeProposal };

export function labHotSeat(args: LabHotSeatArgs = {}): CliReport {
  const seed = resolveHotSeatSeed(args.seed);
  const years = parseCount(args.years, '--years', HOT_SEAT_DEFAULT_YEARS);
  if (years !== 4 && years !== 5) {
    throw new UsageError(`--years is the Hot Seat clock and must be 4 or 5 (got ${String(years)})`);
  }
  const teamCount = parseCount(args.teams, '--teams', HOT_SEAT_DEFAULT_TEAMS);
  if (teamCount < 6 || teamCount > 30 || teamCount % 2 !== 0) {
    throw new UsageError(`--teams must be an even number from 6 to 30 (got ${String(teamCount)})`);
  }
  if (teamCount / 2 < 3) {
    throw new UsageError('--teams must provide at least 3 teams per conference');
  }
  if (args.team !== undefined) {
    const parsedTeam = franchiseIdSchema.safeParse(args.team);
    if (!parsedTeam.success) {
      throw new UsageError(`--team must be a franchise id (got "${args.team}")`);
    }
  }
  const {
    state: initialState,
    packaged,
    eraId,
  } = buildInitialHotSeatLeague({
    manifest: args.manifest,
    seed,
    teamCount,
    years: years,
    userTeamId: args.team,
  });
  const profile = resolveEraProfile(packaged, undefined, eraId);
  const context = createEngineContext();
  const env: HotSeatCommandEnvironment = { nowIso: LAB_NOW_ISO, profile, context };
  let state = initialState;
  let commandCounter = 0;
  const commandNotes: string[] = [];
  const runCommand = (command: HotSeatCommandDraft) => {
    commandCounter += 1;
    const fullCommand = {
      ...command,
      commandId: `cmd-${String(commandCounter).padStart(4, '0')}`,
      runId: state.runId,
      expectedRevision: state.revision,
    } as HotSeatCommand;
    const outcome = applyHotSeatCommand(state, fullCommand, env);
    if (outcome.result.status !== 'accepted') {
      throw new Error(
        `lab hot seat: command ${fullCommand.type} rejected (${outcome.result.rejection?.code ?? 'unknown'}): ${outcome.result.rejection?.message ?? 'no message'}`,
      );
    }
    state = outcome.state;
    commandNotes.push(`${fullCommand.type}: ${outcome.result.summary}`);
    return outcome.result;
  };
  const attemptedTradeSeasons = new Set<number>();
  let guard = 0;
  while (state.status === 'active' && guard < 400) {
    guard += 1;
    switch (state.phase) {
      case 'regular-season': {
        if (
          !attemptedTradeSeasons.has(state.seasonYear) &&
          state.season.completedRegularSlots < state.header.tradeDeadlineSlot
        ) {
          attemptedTradeSeasons.add(state.seasonYear);
          const offers = hotSeatTradeOffersForUserBestPlayer(state);
          for (const offer of offers.slice(0, 3)) {
            commandCounter += 1;
            const command = {
              type: 'execute-hot-seat-trade',
              commandId: `cmd-${String(commandCounter).padStart(4, '0')}`,
              runId: state.runId,
              expectedRevision: state.revision,
              proposal: offer.proposal,
            } as HotSeatCommand;
            const outcome = applyHotSeatCommand(state, command, env);
            if (outcome.result.status === 'accepted') {
              state = outcome.state;
              commandNotes.push(`${command.type}: ${outcome.result.summary}`);
              break;
            }
          }
        }
        const remaining = 82 - state.season.completedRegularSlots;
        runCommand({
          type: 'advance-hot-seat-regular',
          slots: Math.max(1, Math.min(10, remaining)),
        });
        break;
      }
      case 'playoffs':
        runCommand({ type: 'advance-hot-seat-playoffs' });
        break;
      case 'lottery-and-draft':
        runCommand({ type: 'run-hot-seat-draft' });
        break;
      case 'options-extensions-fa':
        runCommand({ type: 'advance-hot-seat-offseason' });
        break;
      case 'progression-and-retirements':
        runCommand({ type: 'advance-hot-seat-progression' });
        break;
      case 'next-season-setup':
        runCommand({ type: 'advance-hot-seat-next-season' });
        break;
    }
  }
  const validated = hotSeatStateSchema.parse(state);
  const reportCard = buildHotSeatReportCard(validated);
  const userTeam = validated.teams.find((team) => team.teamId === validated.userTeamId);
  const tradesExecuted = validated.gmLedger.filter((entry) => entry.kind === 'trade').length;
  const draftPicksLogged = validated.gmLedger.filter((entry) => entry.kind === 'draft-pick').length;
  const failures: string[] = [];
  if (validated.status !== 'completed') {
    failures.push(
      `Hot Seat did not finish its ${String(validated.header.clockYears)}-year clock (phase ${validated.phase}).`,
    );
  }
  if (validated.history.length !== validated.header.clockYears) {
    failures.push(
      `Expected ${String(validated.header.clockYears)} archived seasons, got ${String(validated.history.length)}.`,
    );
  }
  const payload = labHotSeatPayloadSchema.parse({
    schemaVersion: 1,
    command: 'lab hot seat',
    seed,
    years: validated.header.clockYears,
    teamCount: validated.teams.length,
    userTeamId: validated.userTeamId,
    seasonKey: validated.seasonKey,
    status: validated.status,
    seasonsCompleted: validated.history.length,
    playerCount: validated.players.length,
    commandCount: commandCounter,
    tradeDeadlineSlot: validated.header.tradeDeadlineSlot,
    tradesExecuted,
    draftPicksLogged,
    header: validated.header,
    gmLedger: validated.gmLedger,
    history: validated.history,
    reportCard,
    champions: championHistoryOf(validated),
  });
  const details: string[] = [
    `Hot Seat — ${userTeam?.displayName ?? validated.userTeamId} · clock ${String(validated.header.clockYears)} years · ${String(validated.history.length)}/${String(validated.header.clockYears)} seasons · ${validated.status}`,
    `seed ${seed} · teams ${String(validated.teams.length)} · trade deadline slot ${String(validated.header.tradeDeadlineSlot)} (constant ${String(HOT_SEAT_TRADE_DEADLINE_SLOT)})`,
    `Owner mandate: ${validated.header.ownerMandate.label} — ${validated.header.ownerMandate.description}`,
    `Stretch badge: ${validated.header.stretchBadge === null ? 'none' : `${validated.header.stretchBadge.label} (${validated.header.stretchBadge.detail})`}`,
    `GM ledger: ${String(tradesExecuted)} trade(s), ${String(draftPicksLogged)} draft pick(s)`,
    `Report card: ${reportCard.grade} (${reportCard.score.toFixed(1)}) — ${reportCard.headline}`,
    `  ${reportCard.summary}`,
    'Receipts:',
    ...reportCard.receipts.map(
      (receipt) => `  - [${receipt.label}] ${receipt.detail} (${receipt.stat})`,
    ),
    'Seasons:',
    ...validated.history.map((archive) => {
      const champion = archive.championTeamName ?? archive.championTeamId ?? 'no champion';
      return `  - ${archive.seasonKey}: champion ${champion} · user ${String(archive.userRegularWins)}-${String(archive.userRegularLosses)}, ${archive.userPlayoffFinish} · awards ${String(archive.awards.length)} · retired ${String(archive.retirements.length)}`;
    }),
  ];
  void commandNotes;
  return makeReport(
    'lab hot seat',
    {
      seed,
      years: validated.header.clockYears,
      teams: validated.teams.length,
      team: validated.userTeamId,
    },
    { details, payload, failures },
  );
}
