import type {
  FullCourtAvailabilityEntry,
  HoopLegacyAuditionCriterion,
  HoopLegacyAuditionVerdict,
  HoopLegacyCareerRole,
  HoopLegacyDepthCompetitor,
  HoopLegacyDraftTier,
  HoopLegacyOpeningKind,
  HoopLegacyRookieInvestment,
  HoopLegacyRookieOutlook,
  HoopLegacySlotGroup,
  SimulationPlayer,
} from '@hoop-rush/data-contracts';
import { clamp, mean } from '../../domain/math.ts';
import { playableSlotGroups } from '../../domain/positions.ts';

/**
 * V1.5 rookie opportunity model. Draft position sets investment and the initial
 * chance; readiness, healthy positional depth, and versatility decide the
 * actual opening. The shared rotation still owns team minutes.
 */
export const HOOP_LEGACY_OPPORTUNITY_VERSION = 'hoop-legacy-opportunity-v1';

const MAX_PROJECTED_MINUTES = 40;

export interface HoopLegacyRookieInvestmentInput {
  readonly pick: number | null;
  readonly round?: number | null;
  readonly contractKind?: 'two-way' | 'training-camp' | null;
}

export interface HoopLegacyRookieOpportunityInput extends HoopLegacyRookieInvestmentInput {
  readonly controlledPlayerId: string;
  /** Draft readiness, 0..100. Undrafted and legacy callers pass the overall. */
  readonly readiness: number;
  /** Team fit from the draft or signing offer, 0..100. */
  readonly teamFit?: number;
  readonly roster: readonly SimulationPlayer[];
  readonly availability?: readonly FullCourtAvailabilityEntry[];
}

export interface HoopLegacyRookieOpportunity {
  readonly investment: HoopLegacyRookieInvestment;
  readonly role: HoopLegacyCareerRole;
  readonly outlook: HoopLegacyRookieOutlook;
}

function round(value: number, digits = 1): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function playerValue(player: SimulationPlayer): number {
  if (player.overall !== undefined) return player.overall;
  const canonical = player.ratingProfile?.canonicalOverall;
  if (canonical !== undefined) return canonical;
  return mean(Object.values(player.ratings));
}

function minutesOf(player: SimulationPlayer): number {
  return player.anchors?.minutesPerGame ?? 0;
}

function isAvailable(
  playerId: string,
  availability: readonly FullCourtAvailabilityEntry[] | undefined,
): boolean {
  return availability?.find((entry) => entry.playerId === playerId)?.available ?? true;
}

export function hoopLegacyRookieInvestmentFor(
  input: HoopLegacyRookieInvestmentInput,
): HoopLegacyRookieInvestment {
  const pick = input.pick;
  if (pick === null) {
    const twoWay = input.contractKind === 'two-way';
    return {
      tier: 'undrafted',
      contractSecurity: twoWay ? 'two-way' : 'camp',
      evaluationRunwayGames: twoWay ? 8 : 5,
      developmentPriority: twoWay ? 25 : 18,
    };
  }
  if (pick <= 5) {
    return {
      tier: 'lottery',
      contractSecurity: 'guaranteed',
      evaluationRunwayGames: 24,
      developmentPriority: 95,
    };
  }
  if (pick <= 14) {
    return {
      tier: 'lottery',
      contractSecurity: 'guaranteed',
      evaluationRunwayGames: 20,
      developmentPriority: 88,
    };
  }
  if (pick <= 30) {
    return {
      tier: 'first-round',
      contractSecurity: 'partial',
      evaluationRunwayGames: 16,
      developmentPriority: 72,
    };
  }
  return {
    tier: 'second-round',
    contractSecurity: 'non-guaranteed',
    evaluationRunwayGames: 10,
    developmentPriority: 45,
  };
}

function baseMinutesFor(tier: HoopLegacyDraftTier, pick: number | null): number {
  if (tier === 'lottery') return pick !== null && pick <= 5 ? 30 : 25;
  if (tier === 'first-round') return 20;
  if (tier === 'second-round') return 13;
  return 6;
}

function positionGroupOf(groups: readonly HoopLegacySlotGroup[]): HoopLegacySlotGroup {
  return groups[0] ?? 'F';
}

function positionLabel(group: HoopLegacySlotGroup): string {
  return group === 'G' ? 'guard' : group === 'F' ? 'wing' : 'center';
}

export function hoopLegacyAuditionEvaluationFor(
  positionGroup: HoopLegacySlotGroup,
): HoopLegacyAuditionCriterion[] {
  if (positionGroup === 'G') return ['ball-security', 'shot-creation'];
  if (positionGroup === 'C') return ['rebounding', 'rim-protection'];
  return ['spacing', 'perimeter-defense'];
}

export function hoopLegacyEarnMoreFor(group: HoopLegacySlotGroup): string {
  if (group === 'G') return 'Win the trial with ball security and shot creation.';
  if (group === 'C') return 'Hold the role with rebounding and rim protection.';
  return 'Earn minutes with spacing and perimeter defense.';
}

export function hoopLegacyRoleForMinutes(minutesPerGame: number): HoopLegacyCareerRole {
  const minutes = round(clamp(minutesPerGame, 0, 48), 1);
  if (minutes >= 28) return { assignment: 'starter', minutesPerGame: minutes };
  if (minutes >= 18) return { assignment: 'rotation', minutesPerGame: minutes };
  if (minutes >= 6) return { assignment: 'bench', minutesPerGame: minutes };
  return { assignment: 'reserve', minutesPerGame: minutes };
}

interface RankedCompetitor {
  readonly player: SimulationPlayer;
  readonly overall: number;
  readonly minutesPerGame: number;
  readonly available: boolean;
}

function rankedCompetitors(input: HoopLegacyRookieOpportunityInput): RankedCompetitor[] {
  const controlled = input.roster.find((player) => player.playerId === input.controlledPlayerId);
  if (controlled === undefined) {
    throw new Error(
      `hoop legacy: opportunity input lost controlled player ${input.controlledPlayerId}`,
    );
  }
  const groups = new Set(playableSlotGroups(controlled.positions));
  const controlledValue = playerValue(controlled);
  const ranked: RankedCompetitor[] = [];
  for (const player of input.roster) {
    if (player.playerId === controlled.playerId) continue;
    if (!playableSlotGroups(player.positions).some((group) => groups.has(group))) continue;
    const overall = round(playerValue(player), 0);
    const minutesPerGame = minutesOf(player);
    const established = minutesPerGame >= 18 || overall >= controlledValue;
    if (!established) continue;
    ranked.push({
      player,
      overall,
      minutesPerGame: round(minutesPerGame, 1),
      available: isAvailable(player.playerId, input.availability),
    });
  }
  ranked.sort((left, right) => {
    if (left.overall !== right.overall) return right.overall - left.overall;
    if (left.minutesPerGame !== right.minutesPerGame) {
      return right.minutesPerGame - left.minutesPerGame;
    }
    return left.player.playerId < right.player.playerId ? -1 : 1;
  });
  return ranked;
}

function outlookCompetitors(ranked: readonly RankedCompetitor[]): HoopLegacyDepthCompetitor[] {
  return ranked.slice(0, 3).map((entry) => ({
    playerId: entry.player.playerId,
    displayName: entry.player.displayName,
    overall: entry.overall,
    minutesPerGame: entry.minutesPerGame,
    available: entry.available,
  }));
}

function openingFor(input: {
  readonly rank: readonly RankedCompetitor[];
  readonly groups: readonly HoopLegacySlotGroup[];
}): { opening: HoopLegacyOpeningKind; reason: string } {
  const healthy = input.rank.filter((entry) => entry.available);
  const injured = input.rank.filter((entry) => !entry.available);
  const group = positionGroupOf(input.groups);
  const label = positionLabel(group);
  if (healthy.length === 0 && injured.length > 0) {
    return {
      opening: 'injury',
      reason: `${injured[0]?.player.displayName ?? 'A starter'} is out at ${label}; the staff needs cover.`,
    };
  }
  if (healthy.length === 0) {
    return {
      opening: 'thin-depth',
      reason: `No healthy ${label} is ahead of you; the backup job is open.`,
    };
  }
  if (healthy.length === 1) {
    return {
      opening: 'open-job',
      reason: `${healthy[0]?.player.displayName ?? 'One player'} is the only ${label} ahead; a strong trial can split the minutes.`,
    };
  }
  if (healthy.length <= 2 && input.groups.length > 1) {
    return {
      opening: 'versatile-cover',
      reason: `The staff can cover two positions with you behind ${String(healthy.length)} ${label}s.`,
    };
  }
  return {
    opening: 'crowded',
    reason: `${String(healthy.length)} healthy ${label}s are ahead; you need a strong trial to crack the rotation.`,
  };
}

export function hoopLegacyRookieOpportunity(
  input: HoopLegacyRookieOpportunityInput,
): HoopLegacyRookieOpportunity {
  const controlled = input.roster.find((player) => player.playerId === input.controlledPlayerId);
  if (controlled === undefined) {
    throw new Error(
      `hoop legacy: opportunity input lost controlled player ${input.controlledPlayerId}`,
    );
  }
  const groups = playableSlotGroups(controlled.positions);
  if (groups.length === 0) {
    throw new Error(`hoop legacy: ${controlled.playerId} has no playable position`);
  }
  const investment = hoopLegacyRookieInvestmentFor(input);
  const ranked = rankedCompetitors(input);
  const healthyAhead = ranked.filter((entry) => entry.available).length;
  const injuredAhead = ranked.length - healthyAhead;
  const readiness = clamp(input.readiness, 0, 100);
  const base = baseMinutesFor(investment.tier, input.pick);
  const readinessDelta = Math.round((readiness - 60) * 0.2);
  const fitDelta =
    input.teamFit === undefined ? 0 : Math.round((clamp(input.teamFit, 0, 100) - 50) * 0.06);
  const depthPenalty = Math.min(15, healthyAhead * 5);
  const openingBonus =
    injuredAhead > 0
      ? Math.min(6, injuredAhead * 3)
      : healthyAhead === 0
        ? 2
        : healthyAhead === 1
          ? 1
          : 0;
  // A signed rookie still gets a short look; the trial is how that look grows.
  const projectedMinutes = clamp(
    Math.max(4, Math.round(base + readinessDelta + fitDelta + openingBonus - depthPenalty)),
    4,
    MAX_PROJECTED_MINUTES,
  );
  const opening = openingFor({
    rank: ranked,
    groups,
  });
  const positionGroup = positionGroupOf(groups);
  return {
    investment,
    role: hoopLegacyRoleForMinutes(projectedMinutes),
    outlook: {
      investment,
      projectedMinutesLow: clamp(projectedMinutes - 2, 0, 48),
      projectedMinutesHigh: clamp(projectedMinutes + 2, 0, 48),
      positionGroup,
      playablePositionGroups: groups,
      opening: opening.opening,
      openingReason: opening.reason,
      ahead: outlookCompetitors(ranked),
      evaluation: hoopLegacyAuditionEvaluationFor(positionGroup),
      earnMore: hoopLegacyEarnMoreFor(positionGroup),
    },
  };
}

/**
 * The trial asks for a slightly larger workload than the current role, and at
 * least the chance the live depth chart and health currently allow.
 */
export function hoopLegacyAuditionTrialRole(
  baselineRole: HoopLegacyCareerRole,
  opportunityRole?: HoopLegacyCareerRole,
): HoopLegacyCareerRole {
  const baselineMinutes = clamp(baselineRole.minutesPerGame, 0, 48);
  const raised = baselineMinutes >= 36 ? baselineMinutes : baselineMinutes + 4;
  return hoopLegacyRoleForMinutes(
    clamp(Math.max(raised, opportunityRole?.minutesPerGame ?? 0), 0, 40),
  );
}

/** The reviewed role: an expansion raises the workload, an end restores the baseline. */
export function hoopLegacyAuditionRoleAfter(input: {
  readonly decision: HoopLegacyAuditionVerdict;
  readonly trialRole: HoopLegacyCareerRole;
  readonly baselineRole: HoopLegacyCareerRole;
}): HoopLegacyCareerRole {
  if (input.decision === 'end') return input.baselineRole;
  if (input.decision === 'extend') return input.trialRole;
  return hoopLegacyRoleForMinutes(clamp(input.trialRole.minutesPerGame + 4, 0, 40));
}

/** A short bench trial reviews after three controlled games. */
export const HOOP_LEGACY_AUDITION_REVIEW_GAMES = 3;
export const HOOP_LEGACY_AUDITION_EXTENSION_GAMES = 2;

export function hoopLegacyAuditionMaxExtensions(investment: HoopLegacyRookieInvestment): number {
  if (investment.evaluationRunwayGames >= 20) return 2;
  if (investment.evaluationRunwayGames >= 12) return 1;
  return 0;
}

export function hoopLegacyAuditionCompetitors(input: {
  readonly controlledPlayerId: string;
  readonly roster: readonly SimulationPlayer[];
  readonly availability?: readonly FullCourtAvailabilityEntry[];
}): readonly {
  readonly playerId: string;
  readonly displayName: string;
  readonly overall: number;
  readonly available: boolean;
}[] {
  const controlled = input.roster.find((player) => player.playerId === input.controlledPlayerId);
  if (controlled === undefined) {
    throw new Error(
      `hoop legacy: audition input lost controlled player ${input.controlledPlayerId}`,
    );
  }
  const groups = new Set(playableSlotGroups(controlled.positions));
  const candidates = rankedCompetitors({
    pick: null,
    controlledPlayerId: input.controlledPlayerId,
    readiness: playerValue(controlled),
    roster: input.roster,
    ...(input.availability === undefined ? {} : { availability: input.availability }),
  });
  const sameGroup = candidates.filter((entry) =>
    playableSlotGroups(entry.player.positions).some((group) => groups.has(group)),
  );
  const pool = sameGroup.length > 0 ? sameGroup : candidates;
  if (pool.length > 0) {
    return pool.slice(0, 3).map((entry) => ({
      playerId: entry.player.playerId,
      displayName: entry.player.displayName,
      overall: entry.overall,
      available: entry.available,
    }));
  }
  const fallback = input.roster
    .filter((player) => player.playerId !== controlled.playerId)
    .map((player) => ({
      player,
      overall: round(playerValue(player), 0),
      available: isAvailable(player.playerId, input.availability),
    }))
    .sort((left, right) => {
      if (left.overall !== right.overall) return right.overall - left.overall;
      return left.player.playerId < right.player.playerId ? -1 : 1;
    })
    .slice(0, 2);
  return fallback.map((entry) => ({
    playerId: entry.player.playerId,
    displayName: entry.player.displayName,
    overall: entry.overall,
    available: entry.available,
  }));
}

export interface HoopLegacyAuditionLine {
  readonly playerId: string;
  readonly seconds: number;
  readonly points: number;
  readonly rebounds: number;
  readonly assists: number;
  readonly steals: number;
  readonly blocks: number;
  readonly turnovers: number;
  readonly tpm: number;
  readonly tpa: number;
}

export interface HoopLegacyAuditionEvidenceInput {
  readonly athleteLines: readonly HoopLegacyAuditionLine[];
  readonly competitorLines: Readonly<Record<string, readonly HoopLegacyAuditionLine[]>>;
  readonly criteria: readonly HoopLegacyAuditionCriterion[];
  readonly reviewAfterGames: number;
  readonly extensionsUsed: number;
  readonly maxExtensions: number;
  readonly evaluationRunwayGames: number;
  /** A competing player got hurt during the trial, opening the job. */
  readonly opportunityOpened: boolean;
}

export interface HoopLegacyAuditionCompetitorEvidence {
  readonly playerId: string;
  readonly gamesObserved: number;
  readonly minutesPerGame: number;
  readonly score: number;
}

export interface HoopLegacyAuditionEvidence {
  readonly gamesObserved: number;
  readonly minutesPerGame: number;
  readonly athleteScore: number;
  readonly bestCompetitorScore: number | null;
  readonly performanceRatio: number | null;
  readonly competitors: readonly HoopLegacyAuditionCompetitorEvidence[];
  readonly recommendation: HoopLegacyAuditionVerdict | null;
  readonly allowedDecisions: readonly HoopLegacyAuditionVerdict[];
  readonly reason: string;
}

function per36(value: number, seconds: number): number {
  if (seconds <= 0) return 0;
  return (value * 36 * 60) / seconds;
}

function criterionRate(
  criterion: HoopLegacyAuditionCriterion,
  line: HoopLegacyAuditionLine,
): number {
  if (line.seconds <= 0) return 0;
  if (criterion === 'ball-security') {
    return per36(line.assists * 2 + line.steals * 1.5 - line.turnovers * 1.5, line.seconds);
  }
  if (criterion === 'shot-creation') {
    return per36(line.points * 0.75 + line.assists * 1.25, line.seconds);
  }
  if (criterion === 'spacing') {
    const accuracy = line.tpa > 0 ? line.tpm / line.tpa - 0.33 : 0;
    return per36(line.tpm * 3, line.seconds) + accuracy * 60;
  }
  if (criterion === 'perimeter-defense') {
    return per36(line.steals * 2.5 + line.blocks * 1.5, line.seconds);
  }
  if (criterion === 'rebounding') {
    return per36(line.rebounds * 1.1 + line.blocks * 0.9, line.seconds);
  }
  return per36(line.blocks * 3 + line.rebounds * 0.5, line.seconds);
}

function auditionScore(
  lines: readonly HoopLegacyAuditionLine[],
  criteria: readonly HoopLegacyAuditionCriterion[],
): number {
  if (lines.length === 0 || criteria.length === 0) return 0;
  const totalSeconds = lines.reduce((sum, line) => sum + line.seconds, 0);
  if (totalSeconds <= 0) return 0;
  const total = lines.reduce((sum, line) => {
    const rates = criteria.map((criterion) => criterionRate(criterion, line));
    return sum + mean(rates) * (line.seconds / 60);
  }, 0);
  return round((total * 60) / totalSeconds, 2);
}

function minutesPerGameOf(lines: readonly HoopLegacyAuditionLine[]): number {
  if (lines.length === 0) return 0;
  const totalSeconds = lines.reduce((sum, line) => sum + line.seconds, 0);
  return round(totalSeconds / 60 / lines.length, 1);
}

export function hoopLegacyAuditionEvidenceOf(
  input: HoopLegacyAuditionEvidenceInput,
): HoopLegacyAuditionEvidence {
  const gamesObserved = input.athleteLines.length;
  const minutesPerGame = minutesPerGameOf(input.athleteLines);
  const athleteScore = auditionScore(input.athleteLines, input.criteria);
  const competitors: HoopLegacyAuditionCompetitorEvidence[] = Object.entries(input.competitorLines)
    .map(([playerId, lines]) => ({
      playerId,
      gamesObserved: lines.length,
      minutesPerGame: minutesPerGameOf(lines),
      score: auditionScore(lines, input.criteria),
    }))
    .sort((left, right) => {
      if (left.score !== right.score) return right.score - left.score;
      return left.playerId < right.playerId ? -1 : 1;
    });
  const bestCompetitorScore =
    competitors.length === 0 ? null : Math.max(...competitors.map((entry) => entry.score));
  const performanceRatio =
    bestCompetitorScore === null || bestCompetitorScore <= 0
      ? null
      : round(athleteScore / bestCompetitorScore, 2);

  if (gamesObserved < input.reviewAfterGames) {
    return {
      gamesObserved,
      minutesPerGame,
      athleteScore,
      bestCompetitorScore,
      performanceRatio,
      competitors,
      recommendation: null,
      allowedDecisions: [],
      reason: `${String(gamesObserved)} of ${String(input.reviewAfterGames)} trial games are committed.`,
    };
  }

  const canExtend =
    input.extensionsUsed < input.maxExtensions &&
    (performanceRatio === null ||
      performanceRatio >= (input.evaluationRunwayGames >= 18 ? 0.7 : 0.75));
  const canExpand =
    athleteScore > 0 &&
    (input.opportunityOpened ||
      performanceRatio === null ||
      performanceRatio >= (input.evaluationRunwayGames >= 18 ? 0.95 : 1));
  const allowedDecisions: HoopLegacyAuditionVerdict[] = [
    'end',
    ...(canExtend ? (['extend'] as const) : []),
    ...(canExpand ? (['expand'] as const) : []),
  ];
  const recommendation: HoopLegacyAuditionVerdict = canExpand
    ? 'expand'
    : canExtend
      ? 'extend'
      : 'end';
  const comparison =
    performanceRatio === null
      ? 'with no competing workload to measure against'
      : `${String(performanceRatio)}x the best competing rate`;
  const reason = `Over ${String(gamesObserved)} games at ${String(minutesPerGame)} minutes, the trial produced ${comparison}.`;
  return {
    gamesObserved,
    minutesPerGame,
    athleteScore,
    bestCompetitorScore,
    performanceRatio,
    competitors,
    recommendation,
    allowedDecisions,
    reason,
  };
}
