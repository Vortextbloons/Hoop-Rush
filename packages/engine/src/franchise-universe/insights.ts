import {
  UNIVERSE_MAX_ROSTER_SIZE,
  UNIVERSE_MIN_ROSTER_SIZE,
  type UniverseCapSummary,
  type UniverseDraftLedgerEntry,
  type HotSeatGrade,
  type UniversePlayer,
  type UniversePlayoffState,
  type UniverseSeasonArchive,
  type UniverseState,
  type UniverseTradeLedgerEntry,
  type UniverseCareerTotals,
  type LeaguePlayoffFinish,
} from '@hoop-rush/data-contracts';
import { seriesWinnerOf, winsNeededForBestOf } from '../league/playoffs.ts';
import {
  contractSalaryScheduleDollars,
  maxSalaryDollarsForPlayer,
  offseasonApronPenaltyFor,
  offseasonCapRulesFor,
  offseasonLuxuryTaxFor,
  offseasonPayrollTierFor,
  yearsOfServiceForPlayer,
} from '../offseason/index.ts';
import { computeUniverseStandings } from './projections.ts';
import {
  getHotSeatScenarioRule,
  scenarioCoreStatus,
  type UniverseRunTotals,
  type HotSeatScenarioRule,
} from './variants/hot-seat/scenario-rules.ts';
import {
  activeHardCapLockForTeam,
  frozenPenaltyYearForTeam,
  strongestHardCap,
} from './hard-cap.ts';
import { deadMoneyDueThisSeason } from './roster.ts';
import { clamp, compareIds, round1 } from './util.ts';

const SERIES_WINS_NEEDED = winsNeededForBestOf(7);

export function expectedOverallForPick(pickNumber: number): number {
  return clamp(80 - Math.max(0, pickNumber - 1) * 0.5, 55, 80);
}

export function playoffSeriesWinsForPlayoffs(
  playoffs: UniversePlayoffState | null,
  teamId: string,
): number {
  if (playoffs === null) return 0;
  let wins = 0;
  for (const series of playoffs.series) {
    if (series.highTeamId !== teamId && series.lowTeamId !== teamId) continue;
    if (seriesWinnerOf(series, SERIES_WINS_NEEDED) === teamId) wins += 1;
  }
  return wins;
}

function seriesWinsFromFinish(finish: LeaguePlayoffFinish, totalRounds = 4): number {
  if (finish === 'champion') return totalRounds;
  if (finish === 'finals') return Math.max(0, totalRounds - 1);
  if (finish === 'conference-finals') return Math.max(0, totalRounds - 2);
  if (finish === 'semifinals') return Math.max(0, totalRounds - 3);
  return 0;
}

function archiveSeriesWins(archive: UniverseSeasonArchive): number {
  if (archive.playoffs !== null) {
    const actual = playoffSeriesWinsForPlayoffs(archive.playoffs, archive.userTeamId);
    if (
      actual > 0 ||
      archive.userPlayoffFinish === 'first-round' ||
      archive.userPlayoffFinish === 'missed'
    ) {
      return actual;
    }
  }
  return seriesWinsFromFinish(archive.userPlayoffFinish, archive.playoffs?.totalRounds ?? 4);
}

export type UniverseArchiveTotals = UniverseCareerTotals;

/** Durable per-season contribution of one archived season to career totals. */
export function universeArchiveTotalsOf(archive: UniverseSeasonArchive): UniverseArchiveTotals {
  const champion =
    archive.championTeamId === archive.userTeamId || archive.userPlayoffFinish === 'champion';
  return {
    seasons: 1,
    wins: archive.userRegularWins,
    losses: archive.userRegularLosses,
    playoffBerths: archive.userPlayoffFinish !== 'missed' ? 1 : 0,
    playoffSeriesWins: archiveSeriesWins(archive),
    conferenceFinals: conferenceFinalsAppearance(archive.userPlayoffFinish) ? 1 : 0,
    finals: finalAppearance(archive.userPlayoffFinish) ? 1 : 0,
    titles: champion ? 1 : 0,
  };
}

export function addUniverseCareerTotals(
  totals: UniverseCareerTotals | undefined,
  add: UniverseCareerTotals,
): UniverseCareerTotals {
  return {
    seasons: (totals?.seasons ?? 0) + add.seasons,
    wins: (totals?.wins ?? 0) + add.wins,
    losses: (totals?.losses ?? 0) + add.losses,
    playoffBerths: (totals?.playoffBerths ?? 0) + add.playoffBerths,
    playoffSeriesWins: (totals?.playoffSeriesWins ?? 0) + add.playoffSeriesWins,
    conferenceFinals: (totals?.conferenceFinals ?? 0) + add.conferenceFinals,
    finals: (totals?.finals ?? 0) + add.finals,
    titles: (totals?.titles ?? 0) + add.titles,
  };
}

function finalAppearance(finish: LeaguePlayoffFinish): boolean {
  return finish === 'finals' || finish === 'champion';
}

function conferenceFinalsAppearance(finish: LeaguePlayoffFinish): boolean {
  return finish === 'conference-finals' || finalAppearance(finish);
}

export interface UniverseRunMetricsOptions {
  readonly includeCurrentSeason?: boolean;
}

export function collectUniverseRunMetrics(
  state: UniverseState,
  options: UniverseRunMetricsOptions = {},
): UniverseRunTotals {
  const includeCurrent = options.includeCurrentSeason === true;
  let titles = state.careerTotals?.titles ?? 0;
  let finals = state.careerTotals?.finals ?? 0;
  let conferenceFinals = state.careerTotals?.conferenceFinals ?? 0;
  let playoffBerths = state.careerTotals?.playoffBerths ?? 0;
  let seriesWins = state.careerTotals?.playoffSeriesWins ?? 0;
  let totalWins = state.careerTotals?.wins ?? 0;
  let totalLosses = state.careerTotals?.losses ?? 0;
  let seasonsAssessed = state.careerTotals?.seasons ?? 0;
  const winsBySeason: number[] = [];
  for (const archive of state.history) {
    const archiveTotals = universeArchiveTotalsOf(archive);
    seasonsAssessed += archiveTotals.seasons;
    totalWins += archiveTotals.wins;
    totalLosses += archiveTotals.losses;
    winsBySeason.push(archive.userRegularWins);
    titles += archiveTotals.titles;
    finals += archiveTotals.finals;
    conferenceFinals += archiveTotals.conferenceFinals;
    playoffBerths += archiveTotals.playoffBerths;
    seriesWins += archiveTotals.playoffSeriesWins;
  }
  let currentWins = 0;
  let currentLosses = 0;
  if (includeCurrent) {
    const standings = computeUniverseStandings(state);
    const userRow = [...standings.east, ...standings.west].find(
      (row) => row.teamId === state.userTeamId,
    );
    currentWins = userRow?.wins ?? 0;
    currentLosses = userRow?.losses ?? 0;
    seasonsAssessed += 1;
    totalWins += currentWins;
    totalLosses += currentLosses;
    winsBySeason.push(currentWins);
    const finish = state.playoffs?.userFinish ?? null;
    const champion = state.playoffs?.championTeamId === state.userTeamId || finish === 'champion';
    if (champion) {
      titles += 1;
      finals += 1;
    } else if (finish !== null && finalAppearance(finish)) {
      finals += 1;
    }
    if (finish !== null && conferenceFinalsAppearance(finish)) conferenceFinals += 1;
    if (finish !== null && finish !== 'missed') playoffBerths += 1;
    if (state.playoffs !== null) {
      seriesWins += playoffSeriesWinsForPlayoffs(state.playoffs, state.userTeamId);
    } else if (finish !== null) {
      seriesWins += seriesWinsFromFinish(finish, 4);
    }
  }
  const rule = getHotSeatScenarioRule(state.header.scenarioId);
  const userRoster = state.players.filter((player) => player.teamId === state.userTeamId);
  const core = scenarioCoreStatus(
    rule,
    userRoster.map((player) => player.displayName),
  );
  const youngPlayers = userRoster.filter((player) => player.age <= 25);
  const draftedEntries = state.gmLedger.filter(
    (entry): entry is UniverseDraftLedgerEntry =>
      entry.kind === 'draft-pick' && entry.teamId === state.userTeamId,
  );
  const draftedIds = new Set<string>();
  for (const entry of draftedEntries) {
    draftedIds.add(entry.prospectId);
    if (entry.historicalPlayerId !== undefined) draftedIds.add(entry.historicalPlayerId);
  }
  const userDraftedRoster = userRoster.filter((player) => draftedIds.has(player.playerId));
  const draftedYoungCore = youngPlayers.filter((player) => draftedIds.has(player.playerId));
  const trades = state.gmLedger.filter(
    (entry): entry is UniverseTradeLedgerEntry => entry.kind === 'trade',
  );
  return {
    seasonsAssessed,
    titles,
    finals,
    conferenceFinals,
    playoffBerths,
    seriesWins,
    totalWins,
    totalLosses,
    currentWins,
    currentLosses,
    winsBySeason,
    coreRetained: core.retained,
    coreMissing: core.missing,
    youngCoreCount: youngPlayers.length,
    blueChipYoungCoreCount: youngPlayers.filter(
      (player) =>
        player.summaryRatings.overallRating >= 80 ||
        player.potentialOverall >= 86 ||
        (player.age <= 22 && player.potentialOverall >= 82),
    ).length,
    draftedYoungCoreCount: draftedYoungCore.length,
    userDraftedRosterCount: userDraftedRoster.length,
    totalDraftPicks: draftedEntries.length,
    totalTrades: trades.length,
    tradeNetValue: round1(trades.reduce((sum, entry) => sum + entry.netValueGain, 0)),
  };
}

export function userRosterOf(state: UniverseState): UniversePlayer[] {
  return state.players
    .filter((player) => player.teamId === state.userTeamId)
    .sort(
      (left, right) =>
        right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
        compareIds(left.playerId, right.playerId),
    );
}

export function userPayrollDollars(state: UniverseState): number {
  return (
    userRosterOf(state).reduce((sum, player) => sum + player.contract.salaryDollars, 0) +
    deadMoneyDueThisSeason(state, state.userTeamId)
  );
}

export function capTierFor(
  payrollDollars: number,
  seasonYear = 2026,
  baseSeasonYear = seasonYear,
): UniverseCapSummary['tier'] {
  return offseasonPayrollTierFor(payrollDollars, seasonYear, baseSeasonYear);
}

export function buildUniverseCapSummary(state: UniverseState): UniverseCapSummary {
  const roster = userRosterOf(state);
  const deadMoneyDollars = deadMoneyDueThisSeason(state, state.userTeamId);
  const payrollDollars =
    roster.reduce((sum, player) => sum + player.contract.salaryDollars, 0) + deadMoneyDollars;
  const seasonYear = state.seasonYear;
  const baseSeasonYear = state.header.startedSeasonYear;
  const rules = offseasonCapRulesFor(seasonYear, baseSeasonYear);
  const tier = capTierFor(payrollDollars, seasonYear, baseSeasonYear);
  const capSpaceDollars = Math.max(0, rules.salaryCapDollars - payrollDollars);
  const luxuryTax = offseasonLuxuryTaxFor(payrollDollars, seasonYear, baseSeasonYear);
  const basePenalty = offseasonApronPenaltyFor(tier, seasonYear);
  const hardCapLock = activeHardCapLockForTeam(state, state.userTeamId);
  const hardCappedAt = strongestHardCap(basePenalty.hardCappedAt, hardCapLock?.hardCap ?? 'none');
  // The pick penalty follows true payroll above the second apron (or an
  // already-assessed freeze), never a hard-cap lock on its own: a lock
  // only lowers the spending limit shown in `hardCappedAt`. The year is
  // the active freeze's — the next unconsumed draft — so a completed
  // draft's spent penalty year drops out in the FA window that follows.
  const activePenaltyYear = frozenPenaltyYearForTeam(state, state.userTeamId);
  const lockUpgradesCap = hardCappedAt !== basePenalty.hardCappedAt;
  const apronPenaltyNote = lockUpgradesCap
    ? `${
        hardCappedAt === 'second-apron'
          ? 'Hard-capped at the second apron by transaction: spending above the second apron is blocked.'
          : 'Hard-capped at the first apron by transaction: spending above the first apron is blocked.'
      }${
        activePenaltyYear !== null
          ? ` The ${String(activePenaltyYear)} first-round pick is frozen to the end of round one and cannot be traded.`
          : ' The frozen-pick penalty applies only when payroll is above the second apron.'
      }`
    : activePenaltyYear !== null
      ? tier === 'above-second-apron'
        ? `Hard-capped at the second apron: no MLEs, no salary aggregation in trades, and the ${String(activePenaltyYear)} first-round pick is frozen to the end of round one.`
        : `The ${String(activePenaltyYear)} first-round pick is frozen to the end of round one and cannot be traded.`
      : tier === 'above-second-apron'
        ? 'Hard-capped at the second apron: no MLEs, no salary aggregation in trades.'
        : basePenalty.description;
  return {
    payrollDollars,
    capSpaceDollars,
    tier,
    seasonYear,
    capLineDollars: rules.salaryCapDollars,
    taxLineDollars: rules.taxLineDollars,
    firstApronDollars: rules.firstApronDollars,
    secondApronDollars: rules.secondApronDollars,
    maxSalaryDollars: rules.maxSalaryDollars,
    luxuryTaxDollars: luxuryTax.billDollars,
    hardCappedAt,
    apronPickPenaltyYear: activePenaltyYear,
    apronPenaltyNote,
    deadMoneyDollars,
    contracts: roster.map((player) => {
      const yearsOfService = yearsOfServiceForPlayer(
        { age: player.age, draftYear: player.draftYear },
        seasonYear,
      );
      return {
        playerId: player.playerId,
        displayName: player.displayName,
        salaryDollars: player.contract.salaryDollars,
        yearsRemaining: player.contract.yearsRemaining,
        optionType: player.contract.optionType,
        rookieScale: player.contract.rookieScale,
        birdRights: player.contract.birdRights,
        ...(player.contract.contractType === undefined
          ? {}
          : { contractType: player.contract.contractType }),
        salaryScheduleDollars: contractSalaryScheduleDollars(player.contract),
        ...(player.contract.annualRaisePercent === undefined
          ? {}
          : { annualRaisePercent: player.contract.annualRaisePercent }),
        noTradeClause: player.contract.noTradeClause === true,
        ...(player.contract.rookieScalePick === undefined
          ? {}
          : { rookieScalePick: player.contract.rookieScalePick }),
        yearsOfService,
        maxSalaryDollars: maxSalaryDollarsForPlayer(
          { age: player.age, draftYear: player.draftYear },
          seasonYear,
          baseSeasonYear,
        ),
      };
    }),
    expiringPlayerIds: roster
      .filter((player) => player.contract.yearsRemaining === 1)
      .map((player) => player.playerId),
    youngCorePlayerIds: roster
      .filter((player) => player.age <= 25)
      .map((player) => player.playerId),
  };
}

export interface TradeLedgerStats {
  readonly best: UniverseTradeLedgerEntry | null;
  readonly worst: UniverseTradeLedgerEntry | null;
}

export function tradeLedgerStats(state: UniverseState): TradeLedgerStats {
  const entries = state.gmLedger.filter(
    (entry): entry is UniverseTradeLedgerEntry => entry.kind === 'trade',
  );
  if (entries.length === 0) return { best: null, worst: null };
  const sorted = [...entries].sort(
    (left, right) =>
      right.netValueGain - left.netValueGain || compareIds(left.entryId, right.entryId),
  );
  const best = sorted[0];
  const worst = sorted[sorted.length - 1];
  return {
    best: best !== undefined && best.netValueGain > 0 ? best : null,
    worst: worst !== undefined && worst.netValueGain < 0 ? worst : null,
  };
}

export interface DraftLedgerStats {
  readonly best: { readonly entry: UniverseDraftLedgerEntry; readonly stealScore: number } | null;
  readonly worst: { readonly entry: UniverseDraftLedgerEntry; readonly bustScore: number } | null;
}

export function draftLedgerStats(state: UniverseState): DraftLedgerStats {
  const entries = state.gmLedger.filter(
    (entry): entry is UniverseDraftLedgerEntry => entry.kind === 'draft-pick',
  );
  if (entries.length === 0) return { best: null, worst: null };
  const scored = entries.map((entry) => ({
    entry,
    delta: entry.trueOverall - expectedOverallForPick(entry.pickNumber),
  }));
  const sorted = [...scored].sort(
    (left, right) =>
      right.delta - left.delta || compareIds(left.entry.entryId, right.entry.entryId),
  );
  const best = sorted[0];
  const worst = sorted[sorted.length - 1];
  return {
    best:
      best !== undefined && best.delta > 0
        ? { entry: best.entry, stealScore: round1(best.delta) }
        : null,
    worst:
      worst !== undefined && worst.delta < 0
        ? { entry: worst.entry, bustScore: round1(worst.delta) }
        : null,
  };
}

export function hotSeatGradeForScore(score: number): HotSeatGrade {
  if (score >= 95) return 'A+';
  if (score >= 88) return 'A';
  if (score >= 82) return 'A-';
  if (score >= 76) return 'B+';
  if (score >= 70) return 'B';
  if (score >= 64) return 'B-';
  if (score >= 58) return 'C+';
  if (score >= 52) return 'C';
  if (score >= 46) return 'C-';
  if (score >= 35) return 'D';
  return 'F';
}

export interface HotSeatGradePolicy {
  readonly score: number;
  readonly grade: HotSeatGrade;
  readonly gradeNote: string | null;
  readonly adjustment: number;
}

export function applyHotSeatMandateGradePolicy(
  rawScore: number,
  mandateMet: boolean,
): HotSeatGradePolicy {
  const clamped = round1(clamp(rawScore, 0, 100));
  const baseGrade = hotSeatGradeForScore(clamped);
  if (!mandateMet) {
    if (baseGrade === 'A+' || baseGrade === 'A' || baseGrade === 'A-') {
      const capped = 81.9;
      return {
        score: capped,
        grade: 'B+',
        gradeNote: 'Mandate missed: grade capped at B+ (A tier requires fulfilling the mandate).',
        adjustment: round1(capped - clamped),
      };
    }
    return {
      score: clamped,
      grade: baseGrade,
      gradeNote: 'Mandate missed: A tier unavailable.',
      adjustment: 0,
    };
  }
  if (clamped >= 95 && clamped < 97) {
    const capped = 94.9;
    return {
      score: capped,
      grade: 'A',
      gradeNote: 'A+ is reserved for exceptional mandate fulfillment (score 97+).',
      adjustment: round1(capped - clamped),
    };
  }
  if (clamped >= 97) {
    return {
      score: clamped,
      grade: 'A+',
      gradeNote: 'Exceptional mandate fulfillment.',
      adjustment: 0,
    };
  }
  return {
    score: clamped,
    grade: baseGrade,
    gradeNote: 'Mandate fulfilled; grade follows the score scale.',
    adjustment: 0,
  };
}

export function describeTradePieces(
  playerNames: readonly string[],
  assetLabels: readonly string[],
  emptyLabel = 'no players or picks',
): string {
  const pieces = [...playerNames, ...assetLabels];
  return pieces.length === 0 ? emptyLabel : pieces.join(', ');
}

export interface HotSeatMandateEvaluation {
  readonly met: boolean;
  readonly evidence: string;
  readonly label: string;
}

export function evaluateHotSeatMandate(
  state: UniverseState,
  totals: UniverseRunTotals,
): HotSeatMandateEvaluation {
  const rule = getHotSeatScenarioRule(state.header.scenarioId);
  if (rule !== null) {
    return {
      met: rule.mandateMet(totals),
      evidence: rule.mandateEvidence(totals),
      label: state.header.ownerMandate.label,
    };
  }
  const mandate = state.header.ownerMandate;
  switch (mandate.kind) {
    case 'win-championship': {
      const met = totals.titles > 0;
      return {
        met,
        evidence: met
          ? `${String(totals.titles)} championship(s) raised`
          : 'No championship raised',
        label: mandate.label,
      };
    }
    case 'reach-conference-finals': {
      const met = totals.conferenceFinals > 0;
      return {
        met,
        evidence: met
          ? `Reached the conference finals ${String(totals.conferenceFinals)} time(s)`
          : 'Never reached the conference finals',
        label: mandate.label,
      };
    }
    case 'win-total': {
      const target = mandate.targetWins ?? 0;
      return {
        met: totals.totalWins >= target,
        evidence: `${String(totals.totalWins)} wins against a ${String(target)}-win target`,
        label: mandate.label,
      };
    }
    case 'make-playoffs': {
      const target = mandate.targetPlayoffs ?? 0;
      return {
        met: totals.playoffBerths >= target,
        evidence: `${String(totals.playoffBerths)} playoff berth(s) against a ${String(target)}-berth target`,
        label: mandate.label,
      };
    }
    case 'win-titles': {
      const target = mandate.targetTitles ?? 1;
      return {
        met: totals.titles >= target,
        evidence: `${String(totals.titles)} title(s) against a target of ${String(target)}`,
        label: mandate.label,
      };
    }
    case 'win-playoff-series': {
      const target = mandate.targetSeriesWins ?? 1;
      return {
        met: totals.seriesWins >= target,
        evidence: `${String(totals.seriesWins)} playoff series win(s) against a target of ${String(target)}`,
        label: mandate.label,
      };
    }
    case 'reach-finals': {
      const met = totals.finals > 0;
      return {
        met,
        evidence: met
          ? `${String(totals.finals)} NBA Finals appearance(s)`
          : 'Never reached the NBA Finals',
        label: mandate.label,
      };
    }
  }
}

export function rosterBoundsFor(): { min: number; max: number } {
  return { max: UNIVERSE_MAX_ROSTER_SIZE, min: UNIVERSE_MIN_ROSTER_SIZE };
}

export function winPctOf(wins: number, losses: number): number {
  const games = wins + losses;
  return games === 0 ? 0 : wins / games;
}

export function scenarioRuleForState(state: UniverseState): HotSeatScenarioRule | null {
  return getHotSeatScenarioRule(state.header.scenarioId);
}
