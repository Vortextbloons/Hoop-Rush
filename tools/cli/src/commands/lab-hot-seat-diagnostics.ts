import { z } from 'zod';
import {
  franchiseIdSchema,
  HOT_SEAT_MAX_ROSTER_SIZE,
  HOT_SEAT_MIN_ROSTER_SIZE,
  OFFSEASON_CAP_LINE_DOLLARS,
  seasonKeySchema,
  type HotSeatPlayer,
  type HotSeatReportCard,
  type HotSeatState,
} from '@hoop-rush/data-contracts';
import { offseasonPayrollTierFor, patienceBandFor } from '@hoop-rush/engine';
import { mean, median, percentile, round1, round2, spread } from '../stats.ts';

export const HOT_SEAT_STAR_OVR_MIN = 80;
export const HOT_SEAT_DIAGNOSTICS_SCHEMA_VERSION = 1 as const;

export type HotSeatDiagnosticCapture = 'season-start' | 'season-end';

const num = z.number();
const nullableNum = z.number().nullable();

export const hotSeatTeamDiagnosticSchema = z.object({
  teamId: franchiseIdSchema,
  rosterSize: num.int().nonnegative(),
  ovrMean: num,
  topFiveOvrMean: num,
  payrollDollars: num.int().nonnegative(),
  payrollToCapLine: num,
  payrollTier: z.enum([
    'under-cap',
    'over-cap-below-first-apron',
    'between-aprons',
    'above-second-apron',
  ]),
  expiringCount: num.int().nonnegative(),
  starCount: num.int().nonnegative(),
  starPatienceMean: nullableNum,
  starTradeDemandCount: num.int().nonnegative(),
});
export type HotSeatTeamDiagnostic = z.infer<typeof hotSeatTeamDiagnosticSchema>;

export const hotSeatSeasonDiagnosticSchema = z.object({
  capture: z.enum(['season-start', 'season-end']),
  seasonKey: seasonKeySchema,
  seasonYear: num.int(),
  playerCount: num.int().nonnegative(),
  rosterSizes: z.object({
    min: num.int().nonnegative(),
    max: num.int().nonnegative(),
    mean: num,
    teamsBelowMin: num.int().nonnegative(),
    teamsAboveMax: num.int().nonnegative(),
  }),
  ovr: z.object({
    mean: num,
    median: num,
    p25: num,
    p75: num,
    p90: num,
    min: num,
    max: num,
    ge80: num.int().nonnegative(),
    ge90: num.int().nonnegative(),
  }),
  payroll: z.object({
    leagueTotalDollars: num.int().nonnegative(),
    meanTeamDollars: num,
    minTeamDollars: num.int().nonnegative(),
    maxTeamDollars: num.int().nonnegative(),
    capLineDollars: num.int().positive(),
    teamsUnderCap: num.int().nonnegative(),
    teamsOverCapBelowFirstApron: num.int().nonnegative(),
    teamsBetweenAprons: num.int().nonnegative(),
    teamsAboveSecondApron: num.int().nonnegative(),
  }),
  contracts: z.object({
    expiringOneYear: num.int().nonnegative(),
    meanYearsRemaining: num,
    rookieScaleCount: num.int().nonnegative(),
    signedForFutureSeason: num.int().nonnegative(),
    yearsRemainingOutOfRange: num.int().nonnegative(),
  }),
  stars: z.object({
    count: num.int().nonnegative(),
    meanPatience: nullableNum,
    minPatience: nullableNum,
    content: num.int().nonnegative(),
    restless: num.int().nonnegative(),
    extensionRefusal: num.int().nonnegative(),
    tradeDemand: num.int().nonnegative(),
  }),
  rookies: z.object({
    count: num.int().nonnegative(),
    meanOvr: nullableNum,
    meanMinutesPerGame: nullableNum,
    playedCount: num.int().nonnegative(),
    userTeamCount: num.int().nonnegative(),
    userTeamMeanMinutesPerGame: nullableNum,
  }),
  patienceEvents: z.object({
    tradeDemandInSeason: num.int().nonnegative(),
    extensionRefusalInSeason: num.int().nonnegative(),
    tradeDemandCumulative: num.int().nonnegative(),
    evaluated: z.boolean(),
  }),
  aiTrades: z.object({
    inSeason: num.int().nonnegative(),
    cumulative: num.int().nonnegative(),
  }),
  core: z.object({
    tracked: num.int().nonnegative(),
    retainedOnUserTeam: num.int().nonnegative(),
    departedNames: z.array(z.string().min(1).max(96)).max(12),
  }),
  tradesCumulative: num.int().nonnegative(),
  draftPicksCumulative: num.int().nonnegative(),
  anomalies: z.array(z.string().min(1).max(64)).max(16),
  userTeam: hotSeatTeamDiagnosticSchema,
  teams: z.array(hotSeatTeamDiagnosticSchema),
});
export type HotSeatSeasonDiagnostic = z.infer<typeof hotSeatSeasonDiagnosticSchema>;

export const hotSeatContractAnomalyKindSchema = z.enum([
  'countdown-stalled',
  'countdown-skipped',
  'countdown-increased',
  'years-remaining-out-of-range',
  'future-signed-contract',
  'rookie-scale-too-long',
]);
export type HotSeatContractAnomalyKind = z.infer<typeof hotSeatContractAnomalyKindSchema>;

export const hotSeatContractAnomalySchema = z.object({
  playerId: z.string().min(1).max(80),
  displayName: z.string().min(1).max(96),
  seasonKey: seasonKeySchema,
  kind: hotSeatContractAnomalyKindSchema,
  detail: z.string().min(1).max(240),
  fromYearsRemaining: num.int().nullable(),
  toYearsRemaining: num.int().nullable(),
});
export type HotSeatContractAnomaly = z.infer<typeof hotSeatContractAnomalySchema>;

export const hotSeatRookieCohortDiagnosticSchema = z.object({
  draftYear: num.int(),
  playerCount: num.int().nonnegative(),
  firstSeasonKey: seasonKeySchema,
  latestSeasonKey: seasonKeySchema,
  meanFirstOvr: num,
  meanLatestOvr: num,
  meanOvrDelta: num,
  meanLatestMinutesPerGame: nullableNum,
});
export type HotSeatRookieCohortDiagnostic = z.infer<typeof hotSeatRookieCohortDiagnosticSchema>;

export const hotSeatDiagnosticsTimelineEntrySchema = z.object({
  seasonKey: seasonKeySchema,
  userWins: num.int().nonnegative(),
  userLosses: num.int().nonnegative(),
  userPlayoffFinish: z.string().min(1).max(48),
  championTeamId: franchiseIdSchema.nullable(),
  cumulativeWins: num.int().nonnegative(),
  cumulativePlayoffBerths: num.int().nonnegative(),
  cumulativeFinals: num.int().nonnegative(),
  cumulativeTitles: num.int().nonnegative(),
  tradesInSeason: num.int().nonnegative(),
  draftPicksInSeason: num.int().nonnegative(),
});
export type HotSeatDiagnosticsTimelineEntry = z.infer<typeof hotSeatDiagnosticsTimelineEntrySchema>;

export const hotSeatDiagnosticsSchema = z.object({
  schemaVersion: z.literal(HOT_SEAT_DIAGNOSTICS_SCHEMA_VERSION),
  seed: z.string().min(1),
  userTeamId: franchiseIdSchema,
  clockYears: num.int().min(4).max(5),
  teamCount: num.int().positive(),
  seasons: z.array(hotSeatSeasonDiagnosticSchema),
  rookieCohorts: z.array(hotSeatRookieCohortDiagnosticSchema),
  contractAnomalies: z.array(hotSeatContractAnomalySchema),
  timeline: z.array(hotSeatDiagnosticsTimelineEntrySchema),
  summary: z.object({
    captureCount: num.int().nonnegative(),
    seasonStartCount: num.int().nonnegative(),
    seasonEndCount: num.int().nonnegative(),
    leagueOvrMeanFirst: nullableNum,
    leagueOvrMeanLast: nullableNum,
    leagueOvrMeanDrift: nullableNum,
    leaguePayrollFirstDollars: num.int().nonnegative().nullable(),
    leaguePayrollLastDollars: num.int().nonnegative().nullable(),
    contractAnomalyCount: num.int().nonnegative(),
    tradesTotal: num.int().nonnegative(),
    draftPicksTotal: num.int().nonnegative(),
    grade: z.string().min(1).max(8),
    gradeScore: num,
    mandateKind: z.string().min(1).max(48),
    mandateLabel: z.string().min(1).max(96),
    mandateMet: z.boolean(),
    mandateTargetWins: num.int().nullable(),
    mandateTargetPlayoffs: num.int().nullable(),
    totalWins: num.int().nonnegative(),
    totalLosses: num.int().nonnegative(),
    playoffBerths: num.int().nonnegative(),
    conferenceFinalsOrBetter: num.int().nonnegative(),
    finalsOrBetter: num.int().nonnegative(),
    titles: num.int().nonnegative(),
    bestTradeNetValueGain: nullableNum,
    runStatus: z.enum(['active', 'completed', 'fired', 'continued']),
    salaryUnits: z.literal('simulation-dollars'),
    goalLabel: z.string().min(1).max(96).nullable(),
    demandEventsTotal: num.int().nonnegative(),
    aiTradesTotal: num.int().nonnegative(),
    unevaluatedSeasonKeys: z.array(seasonKeySchema).max(10),
    coreRetention: z
      .object({
        tracked: num.int().nonnegative(),
        retainedAtLastCapture: num.int().nonnegative(),
        departedNames: z.array(z.string().min(1).max(96)).max(12),
      })
      .nullable(),
  }),
});
export type HotSeatDiagnostics = z.infer<typeof hotSeatDiagnosticsSchema>;

function ovrOf(player: HotSeatPlayer): number {
  return player.summaryRatings.overallRating;
}

function signedSeasonYearOf(player: HotSeatPlayer): number | null {
  const key = player.contract.signedSeasonKey;
  if (key === undefined) return null;
  const year = Number(key.slice(0, 4));
  return Number.isInteger(year) ? year : null;
}

function minutesPerGameOf(
  state: HotSeatState,
  playerId: string,
): { mpg: number | null; played: boolean } {
  const row = state.season.playerStats.find((entry) => entry.playerId === playerId);
  if (row === undefined || row.gamesPlayed <= 0) return { mpg: null, played: false };
  return { mpg: round1((row.seconds / 60) * (1 / row.gamesPlayed)), played: true };
}

function teamDiagnostic(
  state: HotSeatState,
  teamId: HotSeatTeamDiagnostic['teamId'],
): HotSeatTeamDiagnostic {
  const players = state.players.filter((player) => player.teamId === teamId);
  const ovrsDesc = players.map(ovrOf).sort((a, b) => b - a);
  const payroll = players.reduce((sum, player) => sum + player.contract.salaryDollars, 0);
  const payrollRounded = Math.max(0, Math.round(payroll));
  const stars = players.filter((player) => ovrOf(player) >= HOT_SEAT_STAR_OVR_MIN);
  return {
    teamId,
    rosterSize: players.length,
    ovrMean: round2(mean(players.map(ovrOf))),
    topFiveOvrMean: round2(mean(ovrsDesc.slice(0, 5))),
    payrollDollars: payrollRounded,
    payrollToCapLine: round2(payrollRounded / OFFSEASON_CAP_LINE_DOLLARS),
    payrollTier: offseasonPayrollTierFor(payrollRounded),
    expiringCount: players.filter((player) => player.contract.yearsRemaining === 1).length,
    starCount: stars.length,
    starPatienceMean:
      stars.length === 0 ? null : round1(mean(stars.map((player) => player.starPatience))),
    starTradeDemandCount: stars.filter(
      (player) => patienceBandFor(player.starPatience) === 'trade-demand',
    ).length,
  };
}

export interface HotSeatSeasonDiagnosticOptions {
  corePlayerNames?: readonly string[];
}

export function captureHotSeatSeasonDiagnostic(
  state: HotSeatState,
  capture: HotSeatDiagnosticCapture,
  options: HotSeatSeasonDiagnosticOptions = {},
): HotSeatSeasonDiagnostic {
  const coreNames = [...new Set(options.corePlayerNames ?? [])].sort();
  const coreRetained = coreNames.filter((name) =>
    state.players.some(
      (player) => player.displayName === name && player.teamId === state.userTeamId,
    ),
  );
  const patienceEvents = state.patienceEvents;
  const leagueTransactions = state.leagueTransactions;
  const teams = [...state.teams]
    .sort((a, b) => (a.teamId < b.teamId ? -1 : a.teamId > b.teamId ? 1 : 0))
    .map((team) => teamDiagnostic(state, team.teamId));
  const userTeam =
    teams.find((team) => team.teamId === state.userTeamId) ??
    ({
      teamId: state.userTeamId,
      rosterSize: 0,
      ovrMean: 0,
      topFiveOvrMean: 0,
      payrollDollars: 0,
      payrollToCapLine: 0,
      payrollTier: 'under-cap',
      expiringCount: 0,
      starCount: 0,
      starPatienceMean: null,
      starTradeDemandCount: 0,
    } satisfies HotSeatTeamDiagnostic);
  const ovrs = state.players.map(ovrOf).sort((a, b) => a - b);
  const ovrSpread = spread(ovrs);
  const rosterSizes = teams.map((team) => team.rosterSize);
  const sizeSpread = spread(rosterSizes);
  const stars = state.players.filter((player) => ovrOf(player) >= HOT_SEAT_STAR_OVR_MIN);
  const starBands = { content: 0, restless: 0, extensionRefusal: 0, tradeDemand: 0 };
  for (const star of stars) {
    const band = patienceBandFor(star.starPatience);
    if (band === 'content') starBands.content += 1;
    else if (band === 'restless') starBands.restless += 1;
    else if (band === 'extension-refusal') starBands.extensionRefusal += 1;
    else starBands.tradeDemand += 1;
  }
  const rookies = state.players.filter((player) => player.isRookie);
  const rookieMinutes = rookies.map((player) => minutesPerGameOf(state, player.playerId));
  const rookieMpgs = rookieMinutes.flatMap((entry) => (entry.mpg === null ? [] : [entry.mpg]));
  const userRookieMpgs = rookies
    .filter((player) => player.teamId === state.userTeamId)
    .flatMap((player) => {
      const entry = minutesPerGameOf(state, player.playerId);
      return entry.mpg === null ? [] : [entry.mpg];
    });
  const futureSigned = state.players.filter((player) => {
    const signedYear = signedSeasonYearOf(player);
    return signedYear !== null && signedYear > state.seasonYear;
  });
  const outOfRange = state.players.filter(
    (player) => player.contract.yearsRemaining < 1 || player.contract.yearsRemaining > 5,
  );
  const anomalies: string[] = [];
  if (teams.some((team) => team.rosterSize < HOT_SEAT_MIN_ROSTER_SIZE))
    anomalies.push('roster-below-min');
  if (teams.some((team) => team.rosterSize > HOT_SEAT_MAX_ROSTER_SIZE))
    anomalies.push('roster-above-max');
  if (capture === 'season-start' && futureSigned.length > 0)
    anomalies.push('contract-future-signed');
  if (outOfRange.length > 0) anomalies.push('contract-years-remaining-out-of-range');
  if (
    state.players.some(
      (player) => player.contract.rookieScale && player.contract.yearsRemaining > 4,
    )
  )
    anomalies.push('rookie-scale-too-long');
  const countTier = (tier: HotSeatTeamDiagnostic['payrollTier']): number =>
    teams.filter((team) => team.payrollTier === tier).length;
  return hotSeatSeasonDiagnosticSchema.parse({
    capture,
    seasonKey: state.seasonKey,
    seasonYear: state.seasonYear,
    playerCount: state.players.length,
    rosterSizes: {
      min: sizeSpread.min,
      max: sizeSpread.max,
      mean: sizeSpread.mean,
      teamsBelowMin: teams.filter((team) => team.rosterSize < HOT_SEAT_MIN_ROSTER_SIZE).length,
      teamsAboveMax: teams.filter((team) => team.rosterSize > HOT_SEAT_MAX_ROSTER_SIZE).length,
    },
    ovr: {
      mean: ovrSpread.mean,
      median: round2(median(ovrs)),
      p25: percentile(ovrs, 0.25),
      p75: percentile(ovrs, 0.75),
      p90: percentile(ovrs, 0.9),
      min: ovrSpread.min,
      max: ovrSpread.max,
      ge80: ovrs.filter((value) => value >= 80).length,
      ge90: ovrs.filter((value) => value >= 90).length,
    },
    payroll: {
      leagueTotalDollars: teams.reduce((sum, team) => sum + team.payrollDollars, 0),
      meanTeamDollars: round2(mean(teams.map((team) => team.payrollDollars))),
      minTeamDollars: teams.reduce(
        (min, team) => Math.min(min, team.payrollDollars),
        teams[0]?.payrollDollars ?? 0,
      ),
      maxTeamDollars: teams.reduce((m, t) => Math.max(m, t.payrollDollars), 0),
      capLineDollars: OFFSEASON_CAP_LINE_DOLLARS,
      teamsUnderCap: countTier('under-cap'),
      teamsOverCapBelowFirstApron: countTier('over-cap-below-first-apron'),
      teamsBetweenAprons: countTier('between-aprons'),
      teamsAboveSecondApron: countTier('above-second-apron'),
    },
    contracts: {
      expiringOneYear: state.players.filter((p) => p.contract.yearsRemaining === 1).length,
      meanYearsRemaining: round2(mean(state.players.map((p) => p.contract.yearsRemaining))),
      rookieScaleCount: state.players.filter((p) => p.contract.rookieScale).length,
      signedForFutureSeason: futureSigned.length,
      yearsRemainingOutOfRange: outOfRange.length,
    },
    stars: {
      count: stars.length,
      meanPatience: stars.length === 0 ? null : round1(mean(stars.map((p) => p.starPatience))),
      minPatience: stars.length === 0 ? null : Math.min(...stars.map((p) => p.starPatience)),
      ...starBands,
    },
    rookies: {
      count: rookies.length,
      meanOvr: rookies.length === 0 ? null : round2(mean(rookies.map(ovrOf))),
      meanMinutesPerGame: rookieMpgs.length === 0 ? null : round1(mean(rookieMpgs)),
      playedCount: rookieMinutes.filter((entry) => entry.played).length,
      userTeamCount: rookies.filter((p) => p.teamId === state.userTeamId).length,
      userTeamMeanMinutesPerGame: userRookieMpgs.length === 0 ? null : round1(mean(userRookieMpgs)),
    },
    patienceEvents: {
      tradeDemandInSeason: patienceEvents.filter(
        (event) => event.seasonYear === state.seasonYear && event.kind === 'trade-demand',
      ).length,
      extensionRefusalInSeason: patienceEvents.filter(
        (event) => event.seasonYear === state.seasonYear && event.kind === 'extension-refusal',
      ).length,
      tradeDemandCumulative: patienceEvents.filter((event) => event.kind === 'trade-demand').length,
      evaluated: patienceEvents.some((event) => event.seasonYear === state.seasonYear),
    },
    aiTrades: {
      inSeason: leagueTransactions.filter((entry) => entry.seasonKey === state.seasonKey).length,
      cumulative: leagueTransactions.length,
    },
    core: {
      tracked: coreNames.length,
      retainedOnUserTeam: coreRetained.length,
      departedNames: coreNames.filter((name) => !coreRetained.includes(name)),
    },
    tradesCumulative: state.gmLedger.filter((entry) => entry.kind === 'trade').length,
    draftPicksCumulative: state.gmLedger.filter((entry) => entry.kind === 'draft-pick').length,
    anomalies,
    userTeam,
    teams,
  });
}

interface CohortPlayerTrack {
  firstOvr: number;
  latestOvr: number;
  latestMpg: number | null;
}

interface CohortTrack {
  firstSeasonKey: HotSeatSeasonDiagnostic['seasonKey'];
  latestSeasonKey: HotSeatSeasonDiagnostic['seasonKey'];
  players: Map<string, CohortPlayerTrack>;
}

export interface HotSeatDiagnosticsBuildOptions {
  goalLabel?: string | null;
}

export interface HotSeatDiagnosticsCollector {
  record(state: HotSeatState, capture: HotSeatDiagnosticCapture): HotSeatSeasonDiagnostic;
  build(
    state: HotSeatState,
    reportCard: HotSeatReportCard,
    options?: HotSeatDiagnosticsBuildOptions,
  ): HotSeatDiagnostics;
  readonly snapshots: readonly HotSeatSeasonDiagnostic[];
  readonly contractAnomalies: readonly HotSeatContractAnomaly[];
}

export function createHotSeatDiagnosticsCollector(
  options: {
    corePlayerNames?: readonly string[];
  } = {},
): HotSeatDiagnosticsCollector {
  const snapshots: HotSeatSeasonDiagnostic[] = [];
  const seenCaptures = new Set<string>();
  const anomalies: HotSeatContractAnomaly[] = [];
  const seenAnomalies = new Set<string>();
  const prevStartContracts = new Map<
    string,
    { yearsRemaining: number; signedSeasonKey: string | null; seasonYear: number }
  >();
  const cohorts = new Map<number, CohortTrack>();
  const seenPatienceEventIds = new Set<string>();
  const seenTransactionIds = new Set<string>();
  const demandBySeasonYear = new Map<number, number>();
  const refusalBySeasonYear = new Map<number, number>();
  const observedEventYears = new Set<number>();
  const evaluatedByPhaseYears = new Set<number>();
  const aiTradesBySeasonKey = new Map<string, number>();

  const observeRollingState = (state: HotSeatState): void => {
    if (state.phase === 'progression-and-retirements' || state.phase === 'next-season-setup') {
      evaluatedByPhaseYears.add(state.seasonYear);
    }
    for (const event of state.patienceEvents) {
      if (seenPatienceEventIds.has(event.eventId)) continue;
      seenPatienceEventIds.add(event.eventId);
      observedEventYears.add(event.seasonYear);
      if (event.kind === 'trade-demand') {
        demandBySeasonYear.set(
          event.seasonYear,
          (demandBySeasonYear.get(event.seasonYear) ?? 0) + 1,
        );
      } else if (event.kind === 'extension-refusal') {
        refusalBySeasonYear.set(
          event.seasonYear,
          (refusalBySeasonYear.get(event.seasonYear) ?? 0) + 1,
        );
      }
    }
    for (const entry of state.leagueTransactions) {
      if (seenTransactionIds.has(entry.transactionId)) continue;
      seenTransactionIds.add(entry.transactionId);
      aiTradesBySeasonKey.set(entry.seasonKey, (aiTradesBySeasonKey.get(entry.seasonKey) ?? 0) + 1);
    }
  };

  const addAnomaly = (anomaly: HotSeatContractAnomaly): void => {
    const key = `${anomaly.playerId}:${anomaly.seasonKey}:${anomaly.kind}`;
    if (seenAnomalies.has(key)) return;
    seenAnomalies.add(key);
    anomalies.push(anomaly);
  };

  const record = (
    state: HotSeatState,
    capture: HotSeatDiagnosticCapture,
  ): HotSeatSeasonDiagnostic => {
    observeRollingState(state);
    const key = `${state.seasonKey}:${capture}`;
    if (seenCaptures.has(key)) {
      const existing = snapshots.find(
        (snapshot) => snapshot.seasonKey === state.seasonKey && snapshot.capture === capture,
      );
      if (existing !== undefined) return existing;
    }
    seenCaptures.add(key);
    const snapshot = captureHotSeatSeasonDiagnostic(state, capture, {
      corePlayerNames: options.corePlayerNames ?? [],
    });
    snapshots.push(snapshot);

    if (capture === 'season-start') {
      for (const player of state.players) {
        const years = player.contract.yearsRemaining;
        const signedKey = player.contract.signedSeasonKey ?? null;
        if (years < 1 || years > 5) {
          addAnomaly({
            playerId: player.playerId,
            displayName: player.displayName,
            seasonKey: state.seasonKey,
            kind: 'years-remaining-out-of-range',
            detail: `yearsRemaining ${String(years)} is outside 1..5`,
            fromYearsRemaining: null,
            toYearsRemaining: years,
          });
        }
        const signedYear = signedSeasonYearOf(player);
        if (signedYear !== null && signedYear > state.seasonYear) {
          addAnomaly({
            playerId: player.playerId,
            displayName: player.displayName,
            seasonKey: state.seasonKey,
            kind: 'future-signed-contract',
            detail: `signedSeasonKey ${signedKey ?? ''} is after ${state.seasonKey}`,
            fromYearsRemaining: null,
            toYearsRemaining: years,
          });
        }
        if (player.contract.rookieScale && years > 4) {
          addAnomaly({
            playerId: player.playerId,
            displayName: player.displayName,
            seasonKey: state.seasonKey,
            kind: 'rookie-scale-too-long',
            detail: `rookie-scale contract has ${String(years)} years remaining (max 4)`,
            fromYearsRemaining: null,
            toYearsRemaining: years,
          });
        }
        const prev = prevStartContracts.get(player.playerId);
        if (prev !== undefined) {
          const gap = state.seasonYear - prev.seasonYear;
          const isNewContract = signedKey !== prev.signedSeasonKey || signedKey === state.seasonKey;
          if (gap >= 1 && !isNewContract) {
            const expected = prev.yearsRemaining - gap;
            if (years !== expected) {
              const kind =
                years > prev.yearsRemaining
                  ? 'countdown-increased'
                  : years === prev.yearsRemaining
                    ? 'countdown-stalled'
                    : 'countdown-skipped';
              addAnomaly({
                playerId: player.playerId,
                displayName: player.displayName,
                seasonKey: state.seasonKey,
                kind,
                detail: `contract yearsRemaining ${String(prev.yearsRemaining)} -> ${String(years)} over ${String(gap)} season(s) on signedSeasonKey ${signedKey ?? 'none'} (expected ${String(expected)})`,
                fromYearsRemaining: prev.yearsRemaining,
                toYearsRemaining: years,
              });
            }
          }
        }
        prevStartContracts.set(player.playerId, {
          yearsRemaining: years,
          signedSeasonKey: signedKey,
          seasonYear: state.seasonYear,
        });
      }
    }

    for (const player of state.players) {
      if (player.draftYear === null) continue;
      const cohort = cohorts.get(player.draftYear);
      const tracked = cohort?.players.get(player.playerId);
      if (!player.isRookie && tracked === undefined) continue;
      const entry = cohort ?? {
        firstSeasonKey: state.seasonKey,
        latestSeasonKey: state.seasonKey,
        players: new Map<string, CohortPlayerTrack>(),
      };
      if (cohort === undefined) cohorts.set(player.draftYear, entry);
      const { mpg } = minutesPerGameOf(state, player.playerId);
      if (tracked === undefined) {
        entry.players.set(player.playerId, {
          firstOvr: ovrOf(player),
          latestOvr: ovrOf(player),
          latestMpg: mpg,
        });
      } else {
        tracked.latestOvr = ovrOf(player);
        if (mpg !== null) tracked.latestMpg = mpg;
      }
      entry.latestSeasonKey = state.seasonKey;
    }
    return snapshot;
  };

  const build = (
    state: HotSeatState,
    reportCard: HotSeatReportCard,
    buildOptions: HotSeatDiagnosticsBuildOptions = {},
  ): HotSeatDiagnostics => {
    const ordered = [...snapshots].sort(
      (a, b) =>
        a.seasonYear - b.seasonYear ||
        (a.capture === b.capture ? 0 : a.capture === 'season-start' ? -1 : 1),
    );
    observeRollingState(state);
    const sumByYear = (
      byYear: ReadonlyMap<number, number>,
      includeYear: (year: number) => boolean,
    ): number =>
      [...byYear.entries()].reduce(
        (sum, [year, count]) => (includeYear(year) ? sum + count : sum),
        0,
      );
    const sumAiByKey = (includeKey: (key: string) => boolean): number =>
      [...aiTradesBySeasonKey.entries()].reduce(
        (sum, [key, count]) => (includeKey(key) ? sum + count : sum),
        0,
      );
    const evaluatedForYear = (seasonYear: number): boolean =>
      observedEventYears.has(seasonYear) ||
      evaluatedByPhaseYears.has(seasonYear) ||
      ordered.some((snapshot) => snapshot.seasonYear > seasonYear);
    const enrichedSeasons: HotSeatSeasonDiagnostic[] = ordered.map((snapshot) => {
      const demandInSeason = demandBySeasonYear.get(snapshot.seasonYear) ?? 0;
      const refusalInSeason = refusalBySeasonYear.get(snapshot.seasonYear) ?? 0;
      const aiInSeason = aiTradesBySeasonKey.get(snapshot.seasonKey) ?? 0;
      const isEnd = snapshot.capture === 'season-end';
      return {
        ...snapshot,
        patienceEvents: {
          tradeDemandInSeason: demandInSeason,
          extensionRefusalInSeason: refusalInSeason,
          tradeDemandCumulative: sumByYear(demandBySeasonYear, (year) =>
            isEnd ? year <= snapshot.seasonYear : year < snapshot.seasonYear,
          ),
          evaluated: evaluatedForYear(snapshot.seasonYear),
        },
        aiTrades: {
          inSeason: aiInSeason,
          cumulative: sumAiByKey((key) =>
            isEnd ? key <= snapshot.seasonKey : key < snapshot.seasonKey,
          ),
        },
      };
    });
    const unevaluatedSeasonKeys = [
      ...new Set(
        enrichedSeasons
          .filter((snapshot) => !snapshot.patienceEvents.evaluated)
          .map((snapshot) => snapshot.seasonKey),
      ),
    ];
    const firstStart = ordered.find((snapshot) => snapshot.capture === 'season-start');
    const lastEnd =
      [...ordered].reverse().find((snapshot) => snapshot.capture === 'season-end') ??
      ordered[ordered.length - 1];

    let cumulativeWins = 0;
    let cumulativeBerths = 0;
    let cumulativeFinals = 0;
    let cumulativeTitles = 0;
    let conferenceFinals = 0;
    const timeline: HotSeatDiagnosticsTimelineEntry[] = state.history.map((archive) => {
      cumulativeWins += archive.userRegularWins;
      const isBerth = archive.userPlayoffFinish !== 'missed';
      if (isBerth) cumulativeBerths += 1;
      if (
        archive.userPlayoffFinish === 'champion' ||
        archive.userPlayoffFinish === 'finals' ||
        archive.userPlayoffFinish === 'conference-finals'
      )
        conferenceFinals += 1;
      if (archive.userPlayoffFinish === 'champion' || archive.userPlayoffFinish === 'finals')
        cumulativeFinals += 1;
      if (archive.championTeamId === state.userTeamId) cumulativeTitles += 1;
      return {
        seasonKey: archive.seasonKey,
        userWins: archive.userRegularWins,
        userLosses: archive.userRegularLosses,
        userPlayoffFinish: archive.userPlayoffFinish,
        championTeamId: archive.championTeamId,
        cumulativeWins,
        cumulativePlayoffBerths: cumulativeBerths,
        cumulativeFinals,
        cumulativeTitles,
        tradesInSeason: state.gmLedger.filter(
          (entry) => entry.kind === 'trade' && entry.seasonKey === archive.seasonKey,
        ).length,
        draftPicksInSeason: state.gmLedger.filter(
          (entry) => entry.kind === 'draft-pick' && entry.seasonKey === archive.seasonKey,
        ).length,
      };
    });

    const rookieCohorts: HotSeatRookieCohortDiagnostic[] = [...cohorts.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([draftYear, cohort]) => {
        const tracks = [...cohort.players.values()];
        const meanFirst = mean(tracks.map((track) => track.firstOvr));
        const meanLatest = mean(tracks.map((track) => track.latestOvr));
        const mpgs = tracks.flatMap((track) => (track.latestMpg === null ? [] : [track.latestMpg]));
        return {
          draftYear,
          playerCount: tracks.length,
          firstSeasonKey: cohort.firstSeasonKey,
          latestSeasonKey: cohort.latestSeasonKey,
          meanFirstOvr: round2(meanFirst),
          meanLatestOvr: round2(meanLatest),
          meanOvrDelta: round2(meanLatest - meanFirst),
          meanLatestMinutesPerGame: mpgs.length === 0 ? null : round1(mean(mpgs)),
        };
      });

    const tradeEntries = state.gmLedger.filter((entry) => entry.kind === 'trade');
    return hotSeatDiagnosticsSchema.parse({
      schemaVersion: HOT_SEAT_DIAGNOSTICS_SCHEMA_VERSION,
      seed: state.runSeed,
      userTeamId: state.userTeamId,
      clockYears: state.header.clockYears,
      teamCount: state.teams.length,
      seasons: hotSeatSeasonDiagnosticSchema.array().parse(enrichedSeasons),
      rookieCohorts,
      contractAnomalies: [...anomalies].sort(
        (a, b) =>
          (a.seasonKey < b.seasonKey ? -1 : a.seasonKey > b.seasonKey ? 1 : 0) ||
          (a.playerId < b.playerId ? -1 : a.playerId > b.playerId ? 1 : 0) ||
          (a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : 0),
      ),
      timeline,
      summary: {
        captureCount: ordered.length,
        seasonStartCount: ordered.filter((s) => s.capture === 'season-start').length,
        seasonEndCount: ordered.filter((s) => s.capture === 'season-end').length,
        leagueOvrMeanFirst: firstStart?.ovr.mean ?? null,
        leagueOvrMeanLast: lastEnd?.ovr.mean ?? null,
        leagueOvrMeanDrift:
          firstStart === undefined || lastEnd === undefined
            ? null
            : round2(lastEnd.ovr.mean - firstStart.ovr.mean),
        leaguePayrollFirstDollars: firstStart?.payroll.leagueTotalDollars ?? null,
        leaguePayrollLastDollars: lastEnd?.payroll.leagueTotalDollars ?? null,
        contractAnomalyCount: anomalies.length,
        tradesTotal: tradeEntries.length,
        draftPicksTotal: state.gmLedger.filter((entry) => entry.kind === 'draft-pick').length,
        grade: reportCard.grade,
        gradeScore: reportCard.score,
        mandateKind: state.header.ownerMandate.kind,
        mandateLabel: state.header.ownerMandate.label,
        mandateMet: reportCard.mandateMet,
        mandateTargetWins: state.header.ownerMandate.targetWins,
        mandateTargetPlayoffs: state.header.ownerMandate.targetPlayoffs,
        totalWins: cumulativeWins,
        totalLosses: state.history.reduce((sum, a) => sum + a.userRegularLosses, 0),
        playoffBerths: cumulativeBerths,
        conferenceFinalsOrBetter: conferenceFinals,
        finalsOrBetter: cumulativeFinals,
        titles: cumulativeTitles,
        bestTradeNetValueGain:
          tradeEntries.length === 0
            ? null
            : round2(Math.max(...tradeEntries.map((entry) => entry.netValueGain))),
        runStatus: state.status,
        salaryUnits: 'simulation-dollars',
        goalLabel: buildOptions.goalLabel ?? null,
        demandEventsTotal: sumByYear(demandBySeasonYear, () => true),
        aiTradesTotal: sumAiByKey(() => true),
        unevaluatedSeasonKeys,
        coreRetention:
          lastEnd === undefined || lastEnd.core.tracked === 0
            ? null
            : {
                tracked: lastEnd.core.tracked,
                retainedAtLastCapture: lastEnd.core.retainedOnUserTeam,
                departedNames: [...lastEnd.core.departedNames],
              },
      },
    });
  };

  return {
    record,
    build,
    get snapshots() {
      return [...snapshots];
    },
    get contractAnomalies() {
      return [...anomalies];
    },
  };
}

export function buildHotSeatDiagnostics(
  state: HotSeatState,
  reportCard: HotSeatReportCard,
  options: {
    corePlayerNames?: readonly string[];
    goalLabel?: string | null;
  } = {},
): HotSeatDiagnostics {
  const collector = createHotSeatDiagnosticsCollector({
    corePlayerNames: options.corePlayerNames ?? [],
  });
  collector.record(state, 'season-end');
  return collector.build(state, reportCard, { goalLabel: options.goalLabel ?? null });
}
