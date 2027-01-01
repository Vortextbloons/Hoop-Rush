import type {
  OffseasonCapSheet,
  OffseasonContractOffer,
  OffseasonContractType,
  OffseasonExtension,
  OffseasonMotivation,
  OffseasonOptionDecision,
  OffseasonPayrollTier,
  OffseasonSigning,
  OffseasonWave,
  OffseasonWaveSummary,
  Position,
  Seed,
  StarPatienceCheck,
  StarPlayoffResult,
  TradeGmAssignment,
  TradeGmPersonality,
  TradeLeagueSnapshot,
  TradePlayer,
  TradeTeam,
} from '@hoop-rush/data-contracts';
import {
  OFFSEASON_CAP_BASE_SEASON_YEAR,
  OFFSEASON_CONTRACT_TYPES,
  OFFSEASON_DEFAULT_ROSTER_MAX_SIZE,
  OFFSEASON_ROOKIE_SCALE_MAX_AGE,
  OFFSEASON_VETERAN_MINIMUM_MAX_YEARS,
  STAR_PATIENCE_INITIAL,
  offseasonSigningSchema,
} from '@hoop-rush/data-contracts';
import { createRng, fnv1a32, hex32 } from '../sim/rng.ts';
import { compareStrings, round2 } from '../domain/math.ts';
import { assignTradeGmPersonalities } from '../trade/gm.ts';
import {
  buildOffseasonCapSheet,
  clampDollars,
  evaluateOfferLegality,
  isNoTradeClauseEligible,
  isOneTimeOffseasonTool,
  maxRaisePercentForContractType,
  maxSalaryDollarsForPlayer,
  offseasonCapRulesFor,
  rookieScaleDollarsFor,
  roundToHundredThousands,
  type OffseasonOfferPlayerInfo,
} from './cap.ts';
import {
  applyEarlyExtension,
  buildContractOffer,
  buildExtensionRecord,
  decideOption,
  evaluateEarlyExtensionDecision,
  expectedMarketSalaryDollars,
  isEarlyExtensionEligible,
} from './contracts.ts';
import {
  evaluateFreeAgentOffers,
  motivationForPlayer,
  projectRoleForPlayer,
  type FreeAgentOfferCandidate,
  type ProjectedRole,
  type RoleRosterPlayer,
} from './motivation.ts';
import { evaluateStarPatienceCheck, evaluateStarPatienceSeason } from './patience.ts';

export const OFFSEASON_WAVE_LABELS: Readonly<Record<OffseasonWave, string>> = {
  'wave-1-star': 'Wave 1 — Max/Star Tier',
  'wave-2-starter': 'Wave 2 — Starter/MLE Tier',
  'wave-3-roster-fill': 'Wave 3 — Vet Min & Roster Fill',
};

export const OFFSEASON_WAVE_ORDER: readonly OffseasonWave[] = ['wave-1-star', 'wave-2-starter', 'wave-3-roster-fill'];

export const OFFSEASON_WAVE1_MIN_OVERALL = 84;
export const OFFSEASON_WAVE2_MIN_OVERALL = 74;
export const OFFSEASON_CORE_MIN_OVERALL = 78;

export const OFFSEASON_EXPIRY_PROBABILITY_BY_YEARS: Readonly<Record<number, number>> = { 1: 1, 2: 0.45, 3: 0.15, 4: 0.06, 5: 0.03 };

export function waveForOverall(overall: number): OffseasonWave {
  if (overall >= OFFSEASON_WAVE1_MIN_OVERALL) return 'wave-1-star';
  if (overall >= OFFSEASON_WAVE2_MIN_OVERALL) return 'wave-2-starter';
  return 'wave-3-roster-fill';
}

export function inferPlayoffResult(wins: number): StarPlayoffResult {
  if (wins >= 62) return 'finals';
  if (wins >= 56) return 'conference-finals';
  if (wins >= 48) return 'second-round';
  if (wins >= 41) return 'first-round';
  return 'missed-playoffs';
}

function compareFreeAgents(left: FreeAgentState, right: FreeAgentState): number {
  if (right.player.overall !== left.player.overall) {
    return right.player.overall - left.player.overall;
  }
  if (left.player.age !== right.player.age) return left.player.age - right.player.age;
  return compareStrings(left.player.playerId, right.player.playerId);
}

function positionGroup(position: Position): 'guard' | 'wing' | 'big' {
  if (position === 'PG' || position === 'SG') return 'guard';
  if (position === 'SF') return 'wing';
  return 'big';
}

function playerGroups(positions: readonly Position[]): Set<'guard' | 'wing' | 'big'> {
  const groups = new Set<'guard' | 'wing' | 'big'>();
  for (const position of positions) groups.add(positionGroup(position));
  return groups;
}

export function rosterNeedFor(
  player: { readonly overall: number; readonly positions: readonly Position[] },
  roster: readonly RoleRosterPlayer[],
): number {
  const counts: Record<'guard' | 'wing' | 'big', number> = { guard: 0, wing: 0, big: 0 };
  for (const member of roster) {
    for (const group of playerGroups(member.positions)) counts[group] += 1;
  }
  const playerGroupSet = playerGroups(player.positions);
  let positionalNeed = 0;
  for (const group of playerGroupSet) {
    positionalNeed = Math.max(positionalNeed, Math.max(0, Math.min(1, 1 - counts[group] / 4)));
  }
  const averageOverall = roster.length === 0 ? 60 : roster.reduce((total, member) => total + member.overall, 0) / roster.length;
  const talentNeed = Math.max(0, Math.min(1, 0.4 + (player.overall - averageOverall) / 20));
  return round2(0.5 * positionalNeed + 0.5 * talentNeed);
}

export interface BirdIncumbentPolicy {
  readonly contentPatienceMin: number;
  readonly starSalaryMultiplier: number;
  readonly starterSalaryMultiplier: number;
  readonly minYearsYoung: number;
  readonly minYearsPrime: number;
  readonly minYearsVeteran: number;
}

export const CONTENT_BIRD_INCUMBENT_POLICY: BirdIncumbentPolicy = {
  contentPatienceMin: 65,
  starSalaryMultiplier: 1.28,
  starterSalaryMultiplier: 1.15,
  minYearsYoung: 4,
  minYearsPrime: 3,
  minYearsVeteran: 2,
};

export interface OffseasonFreeAgencyOptions {
  readonly seed: Seed;
  readonly seasonYear?: number;
  readonly baseSeasonYear?: number;
  readonly rosterMaxSize?: number;
  readonly expiryProbabilities?: Readonly<Record<number, number>>;
  readonly gmAssignments?: readonly TradeGmAssignment[];
  readonly playoffResultByTeam?: Readonly<Record<string, StarPlayoffResult>>;
  readonly previousPatienceByPlayerId?: Readonly<Record<string, number>>;
  readonly precomputedPatienceByPlayerId?: Readonly<Record<string, number>>;
  readonly birdIncumbentPolicy?: BirdIncumbentPolicy;
}

export interface OffseasonFreeAgentRecord {
  readonly playerId: string;
  readonly displayName: string;
  readonly overall: number;
  readonly age: number;
  readonly positions: readonly Position[];
  readonly incumbentTeamId: string;
  readonly incumbentTeamName: string;
  readonly birdRights: boolean;
  readonly motivation: OffseasonMotivation;
  readonly wave: OffseasonWave;
  readonly expectedSalaryDollars: number;
  readonly franchisePatience: number;
}

export interface OffseasonTeamSummary {
  readonly teamId: string;
  readonly displayName: string;
  readonly wins: number;
  readonly losses: number;
  readonly personality: TradeGmPersonality;
  readonly initialPayrollDollars: number;
  readonly finalPayrollDollars: number;
  readonly initialTier: OffseasonPayrollTier;
  readonly finalRosterSize: number;
  readonly usedTools: readonly OffseasonContractType[];
}

export interface OffseasonFreeAgencyResult {
  readonly seasonYear: number;
  readonly seed: Seed;
  readonly rosterMaxSize: number;
  readonly initialFreeAgents: readonly OffseasonFreeAgentRecord[];
  readonly expiredPlayerIds: readonly string[];
  readonly optionDecisions: readonly OffseasonOptionDecision[];
  readonly extensions: readonly OffseasonExtension[];
  readonly capSheets: readonly OffseasonCapSheet[];
  readonly waves: readonly OffseasonWaveSummary[];
  readonly signings: readonly OffseasonSigning[];
  readonly unsignedPlayerIds: readonly string[];
  readonly leagueStarPatience: readonly StarPatienceCheck[];
  readonly finalTeams: readonly OffseasonTeamSummary[];
  readonly finalPlayers: readonly TradePlayer[];
}

interface FreeAgentState {
  readonly player: TradePlayer;
  readonly incumbentTeamId: string;
  readonly incumbentTeamName: string;
  readonly birdRights: boolean;
  readonly motivation: OffseasonMotivation;
  readonly wave: OffseasonWave;
  readonly expectedSalaryDollars: number;
  readonly franchisePatience: number;
}

interface TeamState {
  readonly teamId: TradePlayer['teamId'];
  readonly displayName: string;
  readonly wins: number;
  readonly losses: number;
  readonly personality: TradeGmPersonality;
  readonly roster: TradePlayer[];
  readonly seasonYear: number;
  readonly baseSeasonYear: number;
  payrollDollars: number;
  birdRightsCapHoldDollars: number;
  readonly birdRightsCapHoldByPlayer: Map<string, number>;
  lockedTier: OffseasonPayrollTier;
  readonly usedTools: Set<OffseasonContractType>;
  birdRightsFreeAgentIds: string[];
  capSheet: OffseasonCapSheet;
}

const BIRD_RIGHTS_CAP_HOLD_FACTOR = 1.25;
const RFA_MAX_AGE = 23;
const RFA_MIN_MATCH_PATIENCE = 35;

export function birdRightsCapHoldDollarsFor(
  player: TradePlayer,
  seasonYear = OFFSEASON_CAP_BASE_SEASON_YEAR,
  baseSeasonYear = OFFSEASON_CAP_BASE_SEASON_YEAR,
): number {
  const rules = offseasonCapRulesFor(seasonYear, baseSeasonYear);
  return roundToHundredThousands(
    clampDollars(player.contract.salaryDollars * BIRD_RIGHTS_CAP_HOLD_FACTOR, rules.veteranMinimumDollars, rules.maxSalaryDollars),
  );
}

export function isRestrictedFreeAgent(fa: { readonly player: TradePlayer; readonly birdRights: boolean }): boolean {
  return fa.player.age <= RFA_MAX_AGE && (fa.player.contract.rookieScale || fa.birdRights);
}

function releaseBirdRightsCapHold(team: TeamState, playerId: string): void {
  const hold = team.birdRightsCapHoldByPlayer.get(playerId);
  if (hold !== undefined) {
    team.birdRightsCapHoldByPlayer.delete(playerId);
    team.birdRightsCapHoldDollars = Math.max(0, team.birdRightsCapHoldDollars - hold);
  }
  team.birdRightsFreeAgentIds = team.birdRightsFreeAgentIds.filter((id) => id !== playerId);
}

function refreshTeamCapSheet(team: TeamState): void {
  team.capSheet = buildOffseasonCapSheet({
    teamId: team.teamId,
    payrollDollars: team.payrollDollars,
    capHoldDollars: team.birdRightsCapHoldDollars,
    birdRightsFreeAgentIds: [...team.birdRightsFreeAgentIds].sort(compareStrings),
    usedTools: [...team.usedTools].sort(compareStrings),
    tier: team.lockedTier,
    seasonYear: team.seasonYear,
    baseSeasonYear: team.baseSeasonYear,
  });
}

export function offerIdFor(wave: OffseasonWave, teamId: string, playerId: string, tool: OffseasonContractType): string {
  const key = `${wave}:${teamId}:${playerId}:${tool}`;
  return `off-${tool}-${hex32(fnv1a32(key))}`;
}

const TOOL_TIE_PRIORITY: readonly OffseasonContractType[] = [
  'veteran-minimum',
  'bird-rights',
  'cap-space',
  'room-exception',
  'full-mle',
  'taxpayer-mle',
  'rookie-scale',
];

function toolPriority(tool: OffseasonContractType): number {
  const index = TOOL_TIE_PRIORITY.indexOf(tool);
  return index < 0 ? TOOL_TIE_PRIORITY.length : index;
}

function betterOffer(left: OffseasonContractOffer, right: OffseasonContractOffer): boolean {
  if (left.firstYearSalaryDollars !== right.firstYearSalaryDollars) {
    return left.firstYearSalaryDollars > right.firstYearSalaryDollars;
  }
  const leftPriority = toolPriority(left.contractType);
  const rightPriority = toolPriority(right.contractType);
  if (leftPriority !== rightPriority) return leftPriority < rightPriority;
  if (left.years !== right.years) return left.years > right.years;
  return left.guaranteedDollars > right.guaranteedDollars;
}

export function generateOfferFromTeam(input: {
  readonly fa: FreeAgentState;
  readonly team: TeamState;
  readonly wave: OffseasonWave;
  readonly seasonYear: number;
  readonly baseSeasonYear: number;
  readonly rosterMaxSize: number;
  readonly seed: Seed;
  readonly birdIncumbentPolicy?: BirdIncumbentPolicy;
  /** Chaos GMs roll interest instead of the need gate when set (franchise-universe). */
  readonly chaosInterestChance?: number;
  readonly needThreshold?: number;
  /** Standard-slot roster count when it differs from team.roster.length (two-way exclusions). */
  readonly rosterSize?: number;
  readonly rookieScalePick?: number;
  readonly rookieScaleDollars?: (ctx: {
    readonly wave: OffseasonWave;
    readonly toolMaxSalaryDollars: number;
    readonly targetSalaryDollars: number;
  }) => number;
  readonly postLegalityCheck?: (offer: OffseasonContractOffer) => boolean;
  /** Floor for the salary multiplier vs expected salary (delegated user bids on primary targets). */
  readonly salaryMultiplierFloor?: number | undefined;
}): OffseasonContractOffer | null {
  const { fa, team, wave } = input;
  const rules = offseasonCapRulesFor(input.seasonYear, input.baseSeasonYear);
  const rosterSize = input.rosterSize ?? team.roster.length;
  if (rosterSize >= input.rosterMaxSize) return null;
  const roleRoster: RoleRosterPlayer[] = team.roster.map((member) => ({ overall: member.overall, positions: member.positions }));
  const need = rosterNeedFor(fa.player, roleRoster);
  const personality = team.personality;
  const serviceYears = fa.player.yearsOfService ?? Math.max(0, Math.round(fa.player.age) - 19);
  const playerInfo: OffseasonOfferPlayerInfo = {
    playerId: fa.player.playerId,
    age: fa.player.age,
    overall: fa.player.overall,
    incumbentTeamId: fa.incumbentTeamId,
    birdRights: fa.birdRights,
    yearsOfService: serviceYears,
    ...(input.rookieScalePick === undefined ? {} : { rookieScalePick: input.rookieScalePick }),
  };
  const capSheet = team.capSheet;
  const usedTools = [...team.usedTools].sort(compareStrings);

  const makeOffer = (
    contractType: OffseasonContractType,
    firstYearSalaryDollars: number,
    years: number,
    option: OffseasonContractOffer['option'],
  ): OffseasonContractOffer | null => {
    const maxYears = contractType === 'bird-rights' ? rules.birdMaxYears : rules.nonBirdMaxYears;
    const safeYears = Math.max(1, Math.min(maxYears, Math.round(years)));
    const safeOption = safeYears >= 2 && (option === 'team' || option === 'player' || option === 'early-termination') ? option : 'none';
    const raisePercent = maxRaisePercentForContractType(contractType);
    const noTradeClause =
      contractType === 'bird-rights' &&
      isNoTradeClauseEligible({
        yearsOfService: serviceYears,
        birdRights: fa.birdRights,
        incumbentTeamId: fa.incumbentTeamId,
        teamId: team.teamId,
        contractType,
      });
    const salaryDollars = roundToHundredThousands(firstYearSalaryDollars);
    if (!Number.isInteger(salaryDollars) || salaryDollars <= 0) return null;
    const offer = buildContractOffer({
      offerId: offerIdFor(wave, team.teamId, fa.player.playerId, contractType),
      teamId: team.teamId,
      playerId: fa.player.playerId,
      contractType,
      firstYearSalaryDollars: salaryDollars,
      years: safeYears,
      option: safeOption,
      raisePercent,
      ...(noTradeClause ? { noTradeClause: true } : {}),
    });
    const legality = evaluateOfferLegality({
      capSheet,
      offer,
      player: playerInfo,
      seasonYear: input.seasonYear,
      baseSeasonYear: input.baseSeasonYear,
      usedTools,
      rosterSize,
      rosterMaxSize: input.rosterMaxSize,
    });
    if (!legality.legal) return null;
    return input.postLegalityCheck?.(offer) === false ? null : offer;
  };

  if (wave === 'wave-3-roster-fill') {
    if (fa.incumbentTeamId === team.teamId && fa.birdRights) {
      const birdOffer = makeOffer(
        'bird-rights',
        fa.expectedSalaryDollars,
        fa.player.age <= 28 ? rules.birdMaxYears : fa.player.age <= 31 ? 4 : 2,
        'none',
      );
      if (birdOffer !== null) return birdOffer;
    }
    const scale =
      input.rookieScaleDollars?.({ wave, toolMaxSalaryDollars: capSheet.capSpaceDollars, targetSalaryDollars: fa.expectedSalaryDollars }) ??
      rookieScaleDollarsFor(fa.player.overall, input.seasonYear, null, input.baseSeasonYear);
    if (fa.player.age <= OFFSEASON_ROOKIE_SCALE_MAX_AGE && capSheet.tier === 'under-cap' && scale <= capSheet.capSpaceDollars) {
      const rookieOffer = makeOffer('rookie-scale', scale, 4, 'team');
      if (rookieOffer !== null) return rookieOffer;
    }
    const minYears = fa.player.age <= 25 ? 2 : 1;
    return makeOffer('veteran-minimum', rules.veteranMinimumDollars, minYears, 'none');
  }

  const isIncumbentBirdRights = fa.incumbentTeamId === team.teamId && fa.birdRights;
  if (!isIncumbentBirdRights) {
    if (personality === 'tank-commander' && fa.player.age >= 29) return null;
    if (personality === 'analytics-lab' && fa.player.age >= 34) return null;
    if (personality === 'chaos-gm' && input.chaosInterestChance !== undefined) {
      const rng = createRng(`${input.seed}:interest`);
      if (!rng.chance(input.chaosInterestChance)) return null;
    } else if (personality !== 'win-now-desperate' && need < (input.needThreshold ?? 0.2)) return null;
  }

  let salaryMultiplier = 1;
  let targetYears = 4;
  let targetOption: OffseasonContractOffer['option'] = 'none';
  if (personality === 'win-now-desperate') {
    salaryMultiplier = fa.player.overall >= 78 ? 1.12 : 1.05;
    targetYears = fa.player.age >= 35 ? 2 : fa.player.overall >= 82 ? 4 : 3;
    if (fa.player.overall >= 88 && targetYears >= 3) targetOption = 'player';
  } else if (personality === 'tank-commander') {
    salaryMultiplier = fa.player.age <= 26 ? 0.95 : 0.82;
    targetYears = fa.player.age <= 23 ? 4 : fa.player.age <= 26 ? 3 : 2;
    if (fa.player.age <= 25 && targetYears >= 3) targetOption = 'team';
  } else if (personality === 'analytics-lab') {
    salaryMultiplier = 0.94;
    targetYears = fa.player.age <= 27 ? 4 : fa.player.age <= 30 ? 3 : fa.player.age <= 32 ? 2 : 1;
    if (fa.player.age <= 25 && targetYears >= 3) targetOption = 'team';
  } else if (personality === 'chaos-gm') {
    const rng = createRng(`${input.seed}:offseason:bid:${wave}:${team.teamId}:${fa.player.playerId}`);
    salaryMultiplier = 0.78 + rng.next() * 0.62;
    targetYears = rng.nextInt(1, 4);
    targetOption = rng.chance(0.35) ? (rng.chance(0.5) ? 'team' : 'player') : 'none';
  } else {
    salaryMultiplier = 1;
    targetYears = fa.player.age <= 28 ? 4 : fa.player.age <= 31 ? 3 : fa.player.age <= 34 ? 2 : 1;
  }

  salaryMultiplier *= 0.92 + 0.16 * need;
  const isContentIncumbent =
    fa.incumbentTeamId === team.teamId && fa.birdRights && fa.franchisePatience >= 55 && team.personality !== 'tank-commander';
  if (isContentIncumbent && fa.player.overall >= OFFSEASON_CORE_MIN_OVERALL) {
    salaryMultiplier = Math.max(salaryMultiplier, fa.player.overall >= 85 ? 1.16 : 1.06);
  }
  const birdPolicy = input.birdIncumbentPolicy;
  if (
    birdPolicy !== undefined &&
    fa.incumbentTeamId === team.teamId &&
    fa.birdRights &&
    fa.franchisePatience >= birdPolicy.contentPatienceMin &&
    team.personality !== 'tank-commander' &&
    fa.player.overall >= OFFSEASON_CORE_MIN_OVERALL
  ) {
    salaryMultiplier = Math.max(
      salaryMultiplier,
      fa.player.overall >= 85 ? birdPolicy.starSalaryMultiplier : birdPolicy.starterSalaryMultiplier,
    );
    targetYears = Math.max(
      targetYears,
      fa.player.age <= 31 ? birdPolicy.minYearsYoung : fa.player.age <= 34 ? birdPolicy.minYearsPrime : birdPolicy.minYearsVeteran,
    );
  }
  if (input.salaryMultiplierFloor !== undefined) {
    salaryMultiplier = Math.max(salaryMultiplier, input.salaryMultiplierFloor);
  }
  const targetSalary = roundToHundredThousands(
    clampDollars(
      fa.expectedSalaryDollars * salaryMultiplier,
      rules.veteranMinimumDollars,
      Math.min(
        rules.maxSalaryDollars,
        maxSalaryDollarsForPlayer({ age: fa.player.age, yearsOfService: serviceYears }, input.seasonYear, input.baseSeasonYear),
      ),
    ),
  );

  const candidates: OffseasonContractOffer[] = [];
  for (const tool of capSheet.tools) {
    if (!tool.available) continue;
    if (tool.tool === 'bird-rights') {
      if (fa.incumbentTeamId !== team.teamId || !fa.birdRights || !team.birdRightsFreeAgentIds.includes(fa.player.playerId)) {
        continue;
      }
    }
    if (tool.tool === 'rookie-scale' && fa.player.age > OFFSEASON_ROOKIE_SCALE_MAX_AGE) {
      continue;
    }
    if (tool.tool === 'bird-rights') {
      const salary = roundToHundredThousands(clampDollars(targetSalary, rules.veteranMinimumDollars, rules.maxSalaryDollars));
      const starBirdYears =
        fa.incumbentTeamId === team.teamId && fa.player.overall >= 84 && fa.player.age <= 30 && targetYears >= 4
          ? rules.birdMaxYears
          : targetYears;
      const offer = makeOffer('bird-rights', salary, Math.min(starBirdYears, rules.birdMaxYears), targetOption);
      if (offer !== null) candidates.push(offer);
      continue;
    }
    if (tool.tool === 'veteran-minimum') {
      const offer = makeOffer(
        'veteran-minimum',
        rules.veteranMinimumDollars,
        Math.min(targetYears, OFFSEASON_VETERAN_MINIMUM_MAX_YEARS),
        'none',
      );
      if (offer !== null) candidates.push(offer);
      continue;
    }
    if (tool.tool === 'rookie-scale') {
      const scale =
        input.rookieScaleDollars?.({ wave, toolMaxSalaryDollars: tool.maxSalaryDollars, targetSalaryDollars: targetSalary }) ??
        rookieScaleDollarsFor(fa.player.overall, input.seasonYear, null, input.baseSeasonYear);
      const offer = makeOffer('rookie-scale', scale, 4, 'team');
      if (offer !== null) candidates.push(offer);
      continue;
    }
    if (tool.maxSalaryDollars < rules.veteranMinimumDollars) continue;
    const salary = roundToHundredThousands(clampDollars(targetSalary, rules.veteranMinimumDollars, tool.maxSalaryDollars));
    const years = Math.max(1, Math.min(targetYears, tool.maxYears, rules.nonBirdMaxYears));
    const offer = makeOffer(tool.tool, salary, years, targetOption);
    if (offer !== null) candidates.push(offer);
  }
  if (candidates.length === 0) return null;
  let best = candidates[0];
  if (best === undefined) return null;
  for (const candidate of candidates) {
    if (betterOffer(candidate, best)) best = candidate;
  }
  return best;
}

export function runOffseasonFreeAgency(snapshot: TradeLeagueSnapshot, options: OffseasonFreeAgencyOptions): OffseasonFreeAgencyResult {
  const seasonYear = options.seasonYear ?? snapshot.seasonYear;
  if (!Number.isInteger(seasonYear) || seasonYear < 1900 || seasonYear > 2100) {
    throw new Error(`offseason season year must be four-digit (got ${String(seasonYear)})`);
  }
  const baseSeasonYear = options.baseSeasonYear ?? OFFSEASON_CAP_BASE_SEASON_YEAR;
  const rules = offseasonCapRulesFor(seasonYear, baseSeasonYear);
  const rosterMaxSize = options.rosterMaxSize ?? OFFSEASON_DEFAULT_ROSTER_MAX_SIZE;
  if (!Number.isInteger(rosterMaxSize) || rosterMaxSize < 1) {
    throw new Error(`offseason rosterMaxSize must be positive (got ${String(rosterMaxSize)})`);
  }
  const expiryProbabilities = options.expiryProbabilities ?? OFFSEASON_EXPIRY_PROBABILITY_BY_YEARS;
  const seed = options.seed;

  const teamsSorted = [...snapshot.teams].sort((left, right) => compareStrings(left.teamId, right.teamId));
  const assignmentList = options.gmAssignments ?? assignTradeGmPersonalities(snapshot, seed);
  const personalityByTeam = new Map<string, TradeGmPersonality>();
  for (const assignment of assignmentList) {
    personalityByTeam.set(assignment.teamId, assignment.personality);
  }

  const originalRosterByTeam = new Map<string, TradePlayer[]>();
  for (const team of teamsSorted) originalRosterByTeam.set(team.teamId, []);
  for (const player of [...snapshot.players].sort((left, right) => compareStrings(left.playerId, right.playerId))) {
    originalRosterByTeam.get(player.teamId)?.push(player);
  }

  const teamStates: TeamState[] = teamsSorted.map((team: TradeTeam) => ({
    teamId: team.teamId,
    displayName: team.displayName,
    wins: team.wins,
    losses: team.losses,
    personality: personalityByTeam.get(team.teamId) ?? 'balanced',
    roster: [],
    seasonYear,
    baseSeasonYear,
    payrollDollars: 0,
    birdRightsCapHoldDollars: 0,
    birdRightsCapHoldByPlayer: new Map<string, number>(),
    lockedTier: 'under-cap',
    usedTools: new Set<OffseasonContractType>(),
    birdRightsFreeAgentIds: [],
    capSheet: buildOffseasonCapSheet({ teamId: team.teamId, payrollDollars: 0, seasonYear, baseSeasonYear }),
  }));
  const teamById = new Map<string, TeamState>(teamStates.map((team) => [team.teamId, team]));

  const optionDecisions: OffseasonOptionDecision[] = [];
  const expiredPlayerIds: string[] = [];
  const freeAgentSeeds: Array<{ player: TradePlayer; incumbentTeamId: string; incumbentTeamName: string }> = [];

  const allPlayers = [...snapshot.players].sort((left, right) => compareStrings(left.playerId, right.playerId));
  for (const player of allPlayers) {
    const team = teamById.get(player.teamId);
    if (team === undefined) {
      throw new Error(`offseason player ${player.playerId} references unknown team ${player.teamId}`);
    }
    const probability = expiryProbabilities[player.contract.yearsRemaining] ?? 0;
    const selected = probability >= 1 || createRng(`${seed}:offseason:expiry:${String(seasonYear)}:${player.playerId}`).chance(probability);
    if (!selected) {
      team.roster.push(player);
      team.payrollDollars += player.contract.salaryDollars;
      continue;
    }
    if (player.contract.option) {
      const decision = decideOption({
        player,
        team: { teamId: team.teamId, displayName: team.displayName },
        personality: team.personality,
        seasonYear,
        baseSeasonYear,
        seed,
      });
      optionDecisions.push(decision);
      if (decision.exercised) {
        const retainedPlayer: TradePlayer = {
          ...player,
          contract: { ...player.contract, yearsRemaining: 1, option: false, optionType: 'none' },
        };
        team.roster.push(retainedPlayer);
        team.payrollDollars += retainedPlayer.contract.salaryDollars;
        continue;
      }
    }
    expiredPlayerIds.push(player.playerId);
    freeAgentSeeds.push({ player, incumbentTeamId: team.teamId, incumbentTeamName: team.displayName });
  }

  const freeAgents: FreeAgentState[] = freeAgentSeeds.map((entry) => {
    const incumbentTeam = teamById.get(entry.incumbentTeamId);
    if (incumbentTeam === undefined) {
      throw new Error(`free agent ${entry.player.playerId} has no incumbent team`);
    }
    const originalRoster = originalRosterByTeam.get(entry.incumbentTeamId) ?? [];
    const role = projectRoleForPlayer(entry.player, originalRoster);
    const teamPlayoffResult = options.playoffResultByTeam?.[incumbentTeam.teamId] ?? inferPlayoffResult(incumbentTeam.wins);
    const patienceEvaluation = evaluateStarPatienceSeason({
      seasonYear,
      player: {
        playerId: entry.player.playerId,
        displayName: entry.player.displayName,
        overall: entry.player.overall,
        age: entry.player.age,
        salaryDollars: entry.player.contract.salaryDollars,
        contractYearsRemaining: 1,
      },
      team: {
        teamId: incumbentTeam.teamId,
        teamName: incumbentTeam.displayName,
        wins: incumbentTeam.wins,
        losses: incumbentTeam.losses,
        playoffResult: teamPlayoffResult,
      },
      role,
      previousPatience: options.previousPatienceByPlayerId?.[entry.player.playerId] ?? STAR_PATIENCE_INITIAL,
    });
    return {
      player: entry.player,
      incumbentTeamId: entry.incumbentTeamId,
      incumbentTeamName: entry.incumbentTeamName,
      birdRights: entry.player.contract.birdRights,
      motivation: motivationForPlayer(
        {
          playerId: entry.player.playerId,
          age: entry.player.age,
          overall: entry.player.overall,
          birdRights: entry.player.contract.birdRights,
        },
        seed,
        seasonYear,
      ),
      wave: waveForOverall(entry.player.overall),
      expectedSalaryDollars: expectedMarketSalaryDollars(entry.player, seasonYear, baseSeasonYear),
      franchisePatience: options.precomputedPatienceByPlayerId?.[entry.player.playerId] ?? patienceEvaluation.patience,
    };
  });

  const leagueStarPatience: StarPatienceCheck[] = [];
  const patienceByPlayerId = new Map<string, number>();
  for (const team of teamStates) {
    const rosterSorted = [...team.roster].sort((left, right) => compareStrings(left.playerId, right.playerId));
    const teamPlayoffResult = options.playoffResultByTeam?.[team.teamId] ?? inferPlayoffResult(team.wins);
    for (const player of rosterSorted) {
      if (player.overall < OFFSEASON_CORE_MIN_OVERALL) continue;
      const precomputedPatience = options.precomputedPatienceByPlayerId?.[player.playerId];
      if (precomputedPatience !== undefined) {
        patienceByPlayerId.set(player.playerId, Math.max(0, Math.min(100, Math.round(precomputedPatience))));
        continue;
      }
      const role = projectRoleForPlayer(player, team.roster);
      const check = evaluateStarPatienceCheck({
        seasonYear,
        player: {
          playerId: player.playerId,
          displayName: player.displayName,
          overall: player.overall,
          age: player.age,
          salaryDollars: player.contract.salaryDollars,
          contractYearsRemaining: player.contract.yearsRemaining,
        },
        team: { teamId: team.teamId, teamName: team.displayName, wins: team.wins, losses: team.losses, playoffResult: teamPlayoffResult },
        role,
        previousPatience: options.previousPatienceByPlayerId?.[player.playerId] ?? STAR_PATIENCE_INITIAL,
      });
      leagueStarPatience.push(check);
      patienceByPlayerId.set(player.playerId, check.patience);
    }
  }
  leagueStarPatience.sort((left, right) => {
    const teamCompare = compareStrings(left.teamId, right.teamId);
    if (teamCompare !== 0) return teamCompare;
    return compareStrings(left.playerId, right.playerId);
  });

  const extensions: OffseasonExtension[] = [];
  for (const team of teamStates) {
    for (let index = 0; index < team.roster.length; index += 1) {
      const player = team.roster[index];
      if (player === undefined) continue;
      if (!isEarlyExtensionEligible(player)) continue;
      const patience = patienceByPlayerId.get(player.playerId) ?? STAR_PATIENCE_INITIAL;
      const decision = evaluateEarlyExtensionDecision({
        player,
        team: { teamId: team.teamId, displayName: team.displayName },
        personality: team.personality,
        seasonYear,
        baseSeasonYear,
        patience,
        seed,
      });
      if (!decision.offered) continue;
      const extension = buildExtensionRecord({ player, team: { teamId: team.teamId, displayName: team.displayName }, decision, patience });
      extensions.push(extension);
      if (decision.accepted === true) {
        const extended = applyEarlyExtension(player, extension);
        team.roster[index] = extended;
        team.payrollDollars += extended.contract.salaryDollars - player.contract.salaryDollars;
      }
    }
  }
  extensions.sort((left, right) => {
    const teamCompare = compareStrings(left.teamId, right.teamId);
    if (teamCompare !== 0) return teamCompare;
    return compareStrings(left.playerId, right.playerId);
  });

  const capSheets: OffseasonCapSheet[] = [];
  for (const team of teamStates) {
    const birdRightsFas = freeAgents
      .filter((fa) => fa.incumbentTeamId === team.teamId && fa.birdRights)
      .sort((a, b) => compareStrings(a.player.playerId, b.player.playerId));
    const birdRightsFreeAgentIds = birdRightsFas.map((fa) => fa.player.playerId);
    team.birdRightsFreeAgentIds = birdRightsFreeAgentIds;
    team.birdRightsCapHoldByPlayer.clear();
    let totalHolds = 0;
    for (const fa of birdRightsFas) {
      const hold = birdRightsCapHoldDollarsFor(fa.player, seasonYear, baseSeasonYear);
      team.birdRightsCapHoldByPlayer.set(fa.player.playerId, hold);
      totalHolds += hold;
    }
    team.birdRightsCapHoldDollars = totalHolds;
    const initialPayroll = team.payrollDollars;
    team.lockedTier = buildOffseasonCapSheet({
      teamId: team.teamId,
      payrollDollars: initialPayroll,
      capHoldDollars: totalHolds,
      seasonYear,
      baseSeasonYear,
    }).tier;
    team.capSheet = buildOffseasonCapSheet({
      teamId: team.teamId,
      payrollDollars: initialPayroll,
      capHoldDollars: totalHolds,
      birdRightsFreeAgentIds,
      tier: team.lockedTier,
      seasonYear,
      baseSeasonYear,
    });
    capSheets.push(team.capSheet);
  }

  const initialPayrollByTeam = new Map(teamStates.map((team) => [team.teamId, team.payrollDollars]));
  const initialFreeAgents: OffseasonFreeAgentRecord[] = freeAgents
    .map((fa) => ({
      playerId: fa.player.playerId,
      displayName: fa.player.displayName,
      overall: fa.player.overall,
      age: fa.player.age,
      positions: [...fa.player.positions],
      incumbentTeamId: fa.incumbentTeamId,
      incumbentTeamName: fa.incumbentTeamName,
      birdRights: fa.birdRights,
      motivation: fa.motivation,
      wave: fa.wave,
      expectedSalaryDollars: fa.expectedSalaryDollars,
      franchisePatience: fa.franchisePatience,
    }))
    .sort((left, right) => compareStrings(left.playerId, right.playerId));

  const signedIds = new Set<string>();
  const signings: OffseasonSigning[] = [];
  const waves: OffseasonWaveSummary[] = [];

  for (const wave of OFFSEASON_WAVE_ORDER) {
    const candidates =
      wave === 'wave-3-roster-fill'
        ? freeAgents.filter((fa) => !signedIds.has(fa.player.playerId)).sort(compareFreeAgents)
        : freeAgents.filter((fa) => fa.wave === wave).sort(compareFreeAgents);
    let offerCount = 0;
    let signingCount = 0;
    let totalGuaranteedDollars = 0;

    for (const fa of candidates) {
      if (signedIds.has(fa.player.playerId)) continue;
      const offerCandidates: FreeAgentOfferCandidate[] = [];
      for (const team of teamStates) {
        if (team.roster.length >= rosterMaxSize) continue;
        const offer = generateOfferFromTeam({
          fa,
          team,
          wave,
          seasonYear,
          baseSeasonYear,
          rosterMaxSize,
          seed,
          birdIncumbentPolicy: options.birdIncumbentPolicy,
        });
        if (offer === null) continue;
        const role: ProjectedRole = projectRoleForPlayer(fa.player, team.roster);
        offerCandidates.push({ offer, team: { teamId: team.teamId, displayName: team.displayName, wins: team.wins, role } });
      }
      offerCount += offerCandidates.length;
      if (offerCandidates.length === 0) continue;

      const evaluation = evaluateFreeAgentOffers({
        player: {
          playerId: fa.player.playerId,
          displayName: fa.player.displayName,
          age: fa.player.age,
          overall: fa.player.overall,
          motivation: fa.motivation,
          incumbentTeamId: fa.incumbentTeamId,
          franchisePatience: fa.franchisePatience,
          expectedAnnualSalaryDollars: fa.expectedSalaryDollars,
        },
        offers: offerCandidates,
      });
      const evaluationWinningOffer = evaluation.winningOffer;
      const evaluationWinningTeamId = evaluation.winningTeamId;
      if (evaluationWinningOffer === null || evaluationWinningTeamId === null) continue;
      let winningOffer = evaluationWinningOffer;
      let winnerTeam = teamById.get(evaluationWinningTeamId);
      if (winnerTeam === undefined) {
        throw new Error(`winning offer references unknown team ${evaluationWinningTeamId}`);
      }
      let runnerUpTeamId = evaluation.runnerUpTeamId;
      let runnerUpTeamName = evaluation.runnerUpTeamName;
      let runnerUpContract = evaluation.runnerUpOffer;
      let signingReason = evaluation.reason;

      const incumbentTeam = teamById.get(fa.incumbentTeamId);
      if (
        incumbentTeam !== undefined &&
        winnerTeam.teamId !== incumbentTeam.teamId &&
        isRestrictedFreeAgent(fa) &&
        incumbentTeam.roster.length < rosterMaxSize &&
        fa.franchisePatience >= RFA_MIN_MATCH_PATIENCE
      ) {
        const poisonPillLimit = fa.player.overall >= 82 ? rules.maxSalaryDollars : Math.round(fa.expectedSalaryDollars * 1.28);
        const canMatchTool =
          fa.player.contract.rookieScale || (fa.birdRights && incumbentTeam.birdRightsFreeAgentIds.includes(fa.player.playerId));
        const underCapRoom =
          incumbentTeam.capSheet.tier === 'under-cap' && winningOffer.firstYearSalaryDollars <= incumbentTeam.capSheet.capSpaceDollars;
        const matchTool: OffseasonContractType | null = canMatchTool ? 'bird-rights' : underCapRoom ? 'cap-space' : null;
        if (matchTool !== null && winningOffer.firstYearSalaryDollars <= poisonPillLimit) {
          const matchRaise = Math.min(winningOffer.raisePercent ?? 0, maxRaisePercentForContractType(matchTool));
          const matchedOffer = buildContractOffer({
            offerId: offerIdFor(wave, incumbentTeam.teamId, fa.player.playerId, matchTool),
            teamId: incumbentTeam.teamId,
            playerId: fa.player.playerId,
            contractType: matchTool,
            firstYearSalaryDollars: winningOffer.firstYearSalaryDollars,
            years: winningOffer.years,
            option: winningOffer.option,
            ...(matchRaise > 0 ? { raisePercent: matchRaise } : {}),
            ...(winningOffer.noTradeClause === true ? { noTradeClause: true } : {}),
          });
          runnerUpTeamId = winnerTeam.teamId;
          runnerUpTeamName = winnerTeam.displayName;
          runnerUpContract = winningOffer;
          winningOffer = matchedOffer;
          winnerTeam = incumbentTeam;
          signingReason = `Restricted Free Agent: ${incumbentTeam.displayName} matched ${runnerUpTeamName}'s $${(runnerUpContract.guaranteedDollars / 1_000_000).toFixed(1)}M offer sheet to retain ${fa.player.displayName}.`;
        }
      }

      const signing = offseasonSigningSchema.parse({
        playerId: fa.player.playerId,
        displayName: fa.player.displayName,
        overall: fa.player.overall,
        age: fa.player.age,
        positions: [...fa.player.positions],
        motivation: fa.motivation,
        wave,
        incumbentTeamId: fa.incumbentTeamId,
        teamId: winnerTeam.teamId,
        teamName: winnerTeam.displayName,
        contract: winningOffer,
        runnerUpTeamId,
        runnerUpTeamName,
        runnerUpContract,
        playerScore: evaluation.winningScore?.totalScore ?? 0,
        runnerUpScore: evaluation.runnerUpScore?.totalScore ?? null,
        reason: signingReason,
        offersConsidered: offerCandidates.length,
      });
      signings.push(signing);
      signedIds.add(fa.player.playerId);
      signingCount += 1;
      totalGuaranteedDollars += winningOffer.guaranteedDollars;

      const signedPlayer: TradePlayer = {
        ...fa.player,
        teamId: winnerTeam.teamId,
        contract: {
          salaryDollars: winningOffer.firstYearSalaryDollars,
          yearsRemaining: winningOffer.years,
          rookieScale: winningOffer.contractType === 'rookie-scale',
          option: winningOffer.option !== 'none',
          birdRights: winningOffer.contractType === 'bird-rights',
          optionType: winningOffer.option,
          ...(winningOffer.noTradeClause === true ? { noTradeClause: true } : {}),
        },
      };
      winnerTeam.roster.push(signedPlayer);
      winnerTeam.payrollDollars += winningOffer.firstYearSalaryDollars;
      if (isOneTimeOffseasonTool(winningOffer.contractType)) {
        winnerTeam.usedTools.add(winningOffer.contractType);
      }
      if (incumbentTeam !== undefined) {
        releaseBirdRightsCapHold(incumbentTeam, fa.player.playerId);
      }
      refreshTeamCapSheet(winnerTeam);
      if (incumbentTeam !== undefined && incumbentTeam.teamId !== winnerTeam.teamId) {
        refreshTeamCapSheet(incumbentTeam);
      }
    }

    waves.push({ wave, freeAgentCount: candidates.length, offerCount, signingCount, totalGuaranteedDollars });
  }

  const unsignedPlayerIds = freeAgents
    .filter((fa) => !signedIds.has(fa.player.playerId))
    .map((fa) => fa.player.playerId)
    .sort(compareStrings);

  const finalTeams: OffseasonTeamSummary[] = teamStates.map((team) => ({
    teamId: team.teamId,
    displayName: team.displayName,
    wins: team.wins,
    losses: team.losses,
    personality: team.personality,
    initialPayrollDollars: initialPayrollByTeam.get(team.teamId) ?? 0,
    finalPayrollDollars: team.payrollDollars,
    initialTier: team.lockedTier,
    finalRosterSize: team.roster.length,
    usedTools: OFFSEASON_CONTRACT_TYPES.filter((tool) => team.usedTools.has(tool)),
  }));

  optionDecisions.sort((left, right) => compareStrings(left.playerId, right.playerId));
  expiredPlayerIds.sort(compareStrings);
  const finalPlayers = teamStates
    .flatMap((team) => team.roster.map((player) => ({ ...player, teamId: team.teamId })))
    .sort((left, right) => {
      const teamCompare = compareStrings(left.teamId, right.teamId);
      if (teamCompare !== 0) return teamCompare;
      return compareStrings(left.playerId, right.playerId);
    });

  return {
    seasonYear,
    seed,
    rosterMaxSize,
    initialFreeAgents,
    expiredPlayerIds,
    optionDecisions,
    extensions,
    capSheets,
    waves,
    signings,
    unsignedPlayerIds,
    leagueStarPatience,
    finalTeams,
    finalPlayers,
  };
}
