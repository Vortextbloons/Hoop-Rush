import type {
  PickProtection,
  Seed,
  TradeDraftAsset,
  TradeGmAssignment,
  TradeGmPersonality,
  TradeLeagueSnapshot,
  TradePlayer,
  TradeTeam,
} from '@hoop-rush/data-contracts';
import { CAP_RUSH_MAX_OVERALL, CAP_RUSH_MIN_OVERALL, NBA_REGULAR_SEASON_GAMES_PER_TEAM } from '@hoop-rush/data-contracts';
import { createRng } from '../sim/rng.ts';
import { clamp } from '../domain/math.ts';
import { playerSalaryDollars, playerSalaryEraPercentForYear } from '../modes/shared/salary.ts';

export const TRADE_GM_PERSONALITY_LABELS: Readonly<Record<TradeGmPersonality, string>> = {
  'tank-commander': 'Tank Commander',
  'win-now-desperate': 'Win-Now Desperate',
  'analytics-lab': 'Analytics Lab',
  'chaos-gm': 'Chaos GM',
  balanced: 'Balanced',
};

export const TRADE_PICK_PROTECTION_LABELS: Readonly<Record<PickProtection, string>> = {
  unprotected: 'Unprotected',
  'top-3': 'Top-3',
  lottery: 'Lottery',
};

export const TRADE_GM_PERSONALITIES: readonly TradeGmPersonality[] = [
  'tank-commander',
  'win-now-desperate',
  'analytics-lab',
  'chaos-gm',
  'balanced',
];

export interface TradeLeagueIndex {
  readonly snapshot: TradeLeagueSnapshot;
  readonly seed: Seed;
  readonly teams: readonly TradeTeam[];
  readonly teamById: ReadonlyMap<string, TradeTeam>;
  readonly playerById: ReadonlyMap<string, TradePlayer>;
  readonly playerTeamById: ReadonlyMap<string, TradeTeam>;
  readonly assetById: ReadonlyMap<string, TradeDraftAsset>;
  readonly assetOwnerById: ReadonlyMap<string, TradeTeam>;
  readonly playersByTeam: ReadonlyMap<string, readonly TradePlayer[]>;
  readonly assetsByTeam: ReadonlyMap<string, readonly TradeDraftAsset[]>;
  readonly payrollByTeam: ReadonlyMap<string, number>;
  readonly gmByTeam: ReadonlyMap<string, TradeGmPersonality>;
  readonly playerValueCache: Map<string, number>;
  readonly assetValueCache: Map<string, number>;
  /**
   * Optional run-rule trade standards (Franchise Universe rival-trade slider),
   * attached by the mode's index builder. Absent indexes keep the shared
   * default bands everywhere this field is read.
   */
  readonly tradeStandards?: { readonly gainRatioLimit: number; readonly neutralMinRatio: number; readonly neutralMaxRatio: number };
}

export function createTradeLeagueIndex(
  snapshot: TradeLeagueSnapshot,
  gmAssignments: readonly TradeGmAssignment[],
  seed: Seed,
): TradeLeagueIndex {
  const teamById = new Map<string, TradeTeam>();
  const playerById = new Map<string, TradePlayer>();
  const playerTeamById = new Map<string, TradeTeam>();
  const assetById = new Map<string, TradeDraftAsset>();
  const assetOwnerById = new Map<string, TradeTeam>();
  const playersByTeam = new Map<string, TradePlayer[]>();
  const assetsByTeam = new Map<string, TradeDraftAsset[]>();
  const payrollByTeam = new Map<string, number>();
  const gmByTeam = new Map<string, TradeGmPersonality>();

  for (const team of snapshot.teams) {
    teamById.set(team.teamId, team);
    playersByTeam.set(team.teamId, []);
    assetsByTeam.set(team.teamId, []);
    payrollByTeam.set(team.teamId, 0);
  }
  for (const player of snapshot.players) {
    playerById.set(player.playerId, player);
    const team = teamById.get(player.teamId);
    if (team !== undefined) {
      playerTeamById.set(player.playerId, team);
      playersByTeam.get(player.teamId)?.push(player);
      payrollByTeam.set(player.teamId, (payrollByTeam.get(player.teamId) ?? 0) + player.contract.salaryDollars);
    }
  }
  for (const team of snapshot.teams) {
    for (const asset of team.draftAssets) {
      assetById.set(asset.assetId, asset);
      assetOwnerById.set(asset.assetId, team);
      assetsByTeam.get(team.teamId)?.push(asset);
    }
  }
  for (const assignment of gmAssignments) {
    if (gmByTeam.has(assignment.teamId)) {
      throw new Error(`duplicate GM assignment for team ${assignment.teamId}`);
    }
    gmByTeam.set(assignment.teamId, assignment.personality);
  }
  for (const team of snapshot.teams) {
    if (!gmByTeam.has(team.teamId)) gmByTeam.set(team.teamId, 'balanced');
  }

  return {
    snapshot,
    seed,
    teams: snapshot.teams,
    teamById,
    playerById,
    playerTeamById,
    assetById,
    assetOwnerById,
    playersByTeam,
    assetsByTeam,
    payrollByTeam,
    gmByTeam,
    playerValueCache: new Map(),
    assetValueCache: new Map(),
  };
}

export function tradeSeasonKey(seasonYear: number): string {
  return `${String(seasonYear)}-${String((seasonYear + 1) % 100).padStart(2, '0')}`;
}

function roundTradeValue(value: number): number {
  const rounded = Math.round(value * 100) / 100;
  return rounded === 0 ? 0 : rounded;
}

function interpolate(points: readonly { readonly x: number; readonly y: number }[], x: number): number {
  const first = points[0];
  const last = points[points.length - 1];
  if (first === undefined || last === undefined) throw new Error('interpolation has no anchors');
  if (x <= first.x) return first.y;
  if (x >= last.x) return last.y;
  for (let index = 1; index < points.length; index += 1) {
    const high = points[index];
    const low = points[index - 1];
    if (high === undefined || low === undefined) break;
    if (x > high.x) continue;
    const span = high.x - low.x;
    if (span <= 0) return high.y;
    const progress = (x - low.x) / span;
    return low.y + progress * (high.y - low.y);
  }
  return last.y;
}

const PLAYER_VALUE_ANCHORS = [
  { x: 40, y: 1 },
  { x: 50, y: 3 },
  { x: 60, y: 9 },
  { x: 65, y: 15 },
  { x: 70, y: 26 },
  { x: 75, y: 44 },
  { x: 80, y: 78 },
  { x: 85, y: 140 },
  { x: 88, y: 200 },
  { x: 90, y: 260 },
  { x: 92, y: 340 },
  { x: 94, y: 440 },
  { x: 96, y: 560 },
  { x: 98, y: 700 },
  { x: 100, y: 820 },
] as const;

const AGE_MULTIPLIER_ANCHORS = [
  { x: 18, y: 1.3 },
  { x: 20, y: 1.27 },
  { x: 22, y: 1.22 },
  { x: 24, y: 1.12 },
  { x: 26, y: 1.04 },
  { x: 27, y: 1.0 },
  { x: 29, y: 0.9 },
  { x: 30, y: 0.84 },
  { x: 32, y: 0.7 },
  { x: 34, y: 0.56 },
  { x: 36, y: 0.44 },
  { x: 38, y: 0.34 },
  { x: 40, y: 0.26 },
  { x: 45, y: 0.18 },
] as const;

export function overallTradeValue(overall: number): number {
  return interpolate(PLAYER_VALUE_ANCHORS, clamp(overall, 40, 100));
}

export function ageTradeValueMultiplier(age: number): number {
  return interpolate(AGE_MULTIPLIER_ANCHORS, age);
}

export function fairSalaryDollarsFor(overall: number, seasonYear: number): number {
  const clamped = clamp(Math.round(overall), CAP_RUSH_MIN_OVERALL, CAP_RUSH_MAX_OVERALL);
  // Universe/offseason salaries live in normalized cap units, so the raw
  // curve's pre-2010 era discount is divided back out (modern seasons are
  // unchanged at 100%). Older eras get their level from the era backtrack
  // scale in the cap rules instead. Cap Rush prices off
  // `playerSalaryDollars` directly and keeps its era bargain curve.
  const eraPercent = playerSalaryEraPercentForYear(seasonYear);
  return Math.round((playerSalaryDollars(clamped, tradeSeasonKey(seasonYear)) * 100) / eraPercent);
}

export function playerContractSurplusDollars(player: TradePlayer, seasonYear: number): number {
  return fairSalaryDollarsFor(player.overall, seasonYear) - player.contract.salaryDollars;
}

interface ContractComponents {
  readonly onCourtBase: number;
  readonly contractValue: number;
  readonly contractSurplusDollars: number;
}

/** Share of remaining ceiling gap the market pays for, by age (absent potential = neutral). */
function upsideAgeDiscount(age: number): number {
  if (age <= 22) return 0.6;
  if (age <= 25) return 0.45;
  if (age <= 28) return 0.28;
  if (age <= 31) return 0.15;
  return 0.06;
}

function contractComponents(player: TradePlayer, seasonYear: number): ContractComponents {
  const baseOnCourt = overallTradeValue(player.overall) * ageTradeValueMultiplier(player.age);
  // Franchise Universe market context (optional snapshot fields; neutral
  // when absent so Cap Rush/legacy valuation is byte-identical): pay for
  // realistic remaining ceiling, discount fragile players, credit actual
  // prior-season impact, and mark down open trade-demand situations.
  const ceilingGap =
    player.potentialOverall !== undefined && player.potentialOverall > player.overall
      ? overallTradeValue(player.potentialOverall) - overallTradeValue(player.overall)
      : 0;
  // Aging-vet floor strip: end-of-bench veterans (28+, sub-72 OVR) carry no
  // potential premium — otherwise their phantom ceiling value lets humans
  // dump bad money for free instead of attaching real draft capital.
  const upsideValue =
    player.age >= 28 && player.overall < 72 ? 0 : Math.min(Math.max(0, ceilingGap) * upsideAgeDiscount(player.age), baseOnCourt * 0.6);
  const durability = player.durabilityRating;
  const durabilityMultiplier =
    durability === undefined ? 1 : durability >= 85 ? 1.05 : durability >= 72 ? 1 : durability >= 60 ? 0.94 : durability >= 50 ? 0.87 : 0.8;
  const performanceMultiplier = player.impactIndex === undefined ? 1 : Math.min(1.12, Math.max(0.88, 1 + player.impactIndex * 0.005));
  const demandMultiplier = player.demandStage === 'formal-demand' ? 0.92 : player.demandStage === 'press-leak' ? 0.96 : 1;
  const onCourtBase = (baseOnCourt + upsideValue) * durabilityMultiplier * performanceMultiplier * demandMultiplier;
  const surplusDollars = playerContractSurplusDollars(player, seasonYear);
  const surplusMillions = surplusDollars / 1_000_000;
  let contractValue: number;
  if (surplusMillions >= 0) {
    contractValue = surplusMillions * 1.8;
    if (player.age >= 32) contractValue *= 0.5;
    else if (player.age <= 26) contractValue *= 1.1;
  } else {
    const yearsWeight =
      player.contract.yearsRemaining >= 4
        ? 1.85
        : player.contract.yearsRemaining === 3
          ? 1.55
          : player.contract.yearsRemaining === 2
            ? 1.25
            : 1.0;
    contractValue = surplusMillions * 2.6 * yearsWeight;
    if (player.age >= 30) contractValue *= 1.1;
    if (player.age >= 32) contractValue *= 1.05;
  }
  return { onCourtBase, contractValue, contractSurplusDollars: surplusDollars };
}

function contractFlexibilityMultiplier(player: TradePlayer): number {
  let multiplier = 1;
  if (player.contract.rookieScale) multiplier += 0.05;
  if (player.contract.option) multiplier += 0.025;
  if (player.contract.birdRights) multiplier += 0.025;
  return multiplier;
}

interface TradeGmWeights {
  readonly contractSensitivity: number;
  readonly pickMultipliers: Readonly<Record<PickProtection, number>>;
  readonly secondRoundPickMultiplier: number;
  readonly acceptanceThreshold: number;
  readonly starterAcceptanceThreshold: number | null;
}

const TRADE_GM_WEIGHTS: Readonly<Record<TradeGmPersonality, TradeGmWeights>> = {
  'tank-commander': {
    contractSensitivity: 1.05,
    pickMultipliers: { unprotected: 1.22, 'top-3': 1.04, lottery: 1.0 },
    secondRoundPickMultiplier: 0.94,
    acceptanceThreshold: 1.0,
    starterAcceptanceThreshold: null,
  },
  'win-now-desperate': {
    contractSensitivity: 0.85,
    pickMultipliers: { unprotected: 0.86, 'top-3': 0.8, lottery: 0.78 },
    secondRoundPickMultiplier: 0.64,
    acceptanceThreshold: 1.0,
    starterAcceptanceThreshold: 0.84,
  },
  'analytics-lab': {
    contractSensitivity: 1.4,
    pickMultipliers: { unprotected: 1.12, 'top-3': 0.9, lottery: 0.78 },
    secondRoundPickMultiplier: 0.88,
    acceptanceThreshold: 1.04,
    starterAcceptanceThreshold: null,
  },
  'chaos-gm': {
    contractSensitivity: 1.0,
    pickMultipliers: { unprotected: 1.0, 'top-3': 1.0, lottery: 1.0 },
    secondRoundPickMultiplier: 1.0,
    acceptanceThreshold: 1.0,
    starterAcceptanceThreshold: null,
  },
  balanced: {
    contractSensitivity: 1.0,
    pickMultipliers: { unprotected: 1.0, 'top-3': 1.0, lottery: 1.0 },
    secondRoundPickMultiplier: 1.0,
    acceptanceThreshold: 1.0,
    starterAcceptanceThreshold: null,
  },
};

export function tradeGmWeightsFor(personality: TradeGmPersonality): TradeGmWeights {
  return TRADE_GM_WEIGHTS[personality];
}

function personalityOnCourtMultiplier(personality: TradeGmPersonality, player: TradePlayer): number {
  let multiplier = 1;
  if (personality === 'tank-commander') {
    if (player.age <= 23) multiplier *= 1.2;
    else if (player.age <= 26) multiplier *= 1.06;
    if (player.age >= 26 && player.overall >= 86) multiplier *= 0.7;
    if (player.age >= 30) multiplier *= 0.74;
    if (player.age >= 33) multiplier *= 0.85;
  } else if (personality === 'win-now-desperate') {
    if (player.age >= 30) multiplier *= 0.95;
    if (player.overall >= 78) multiplier *= 1.12;
  } else if (personality === 'analytics-lab') {
    if (player.age <= 24) multiplier *= 1.08;
    if (player.age >= 31) multiplier *= 0.85;
    if (player.overall >= 78) multiplier *= 1.02;
  }
  return multiplier;
}

export function chaosTradeMultiplier(seed: Seed, teamId: string, assetKey: string): number {
  const rng = createRng(`${seed}:trade-chaos:${teamId}:${assetKey}`);
  return 0.86 + rng.next() * 0.32;
}

export function playerBaseTradeValue(player: TradePlayer, seasonYear: number): number {
  const components = contractComponents(player, seasonYear);
  const value = components.onCourtBase * contractFlexibilityMultiplier(player) + components.contractValue;
  return roundTradeValue(value);
}

/**
 * Injury discount by buyer timeline × contract control (real front-office
 * logic, not a flat penalty):
 * - expiring + season-ending injury → ~0 for everyone (pure salary relief);
 * - win-now buyers facing a long absence → steep (capped at 0.45);
 * - tank/rebuild buyers of a young player with 2+ years left → light
 *   medical haircut only (buying low on an injured cornerstone is smart,
 *   and sitting him helps their lottery odds);
 * - everyone else scales with games remaining.
 * Absent injury fields (legacy/Cap Rush snapshots) → neutral 1.
 */
export function injuryValueMultiplier(player: TradePlayer, personality: TradeGmPersonality): number {
  const games = player.injuryGamesRemaining ?? 0;
  if (games <= 0) return 1;
  const seasonEnding = games >= 50;
  if (seasonEnding && player.contract.yearsRemaining <= 1) return 0.05;
  let multiplier = seasonEnding ? 0.35 : games >= 25 ? 0.6 : games >= 10 ? 0.8 : 0.9;
  if (personality === 'tank-commander' && player.age <= 27 && player.contract.yearsRemaining >= 2) {
    multiplier = Math.max(multiplier, 0.85);
  }
  if (personality === 'win-now-desperate' && games >= 25) {
    multiplier = Math.min(multiplier, 0.45);
  }
  return multiplier;
}

export function playerTradeValue(index: TradeLeagueIndex, playerId: string, evaluatingTeamId: string): number {
  const cacheKey = `${evaluatingTeamId}:${playerId}`;
  const cached = index.playerValueCache.get(cacheKey);
  if (cached !== undefined) return cached;
  const player = index.playerById.get(playerId);
  if (player === undefined) throw new Error(`unknown player ${playerId}`);
  const personality = index.gmByTeam.get(evaluatingTeamId) ?? 'balanced';
  const weights = TRADE_GM_WEIGHTS[personality];
  const components = contractComponents(player, index.snapshot.seasonYear);
  const onCourt = components.onCourtBase * contractFlexibilityMultiplier(player) * personalityOnCourtMultiplier(personality, player);
  let total = (onCourt + components.contractValue * weights.contractSensitivity) * injuryValueMultiplier(player, personality);
  if (personality === 'chaos-gm') {
    total *= chaosTradeMultiplier(index.seed, evaluatingTeamId, `player:${player.playerId}`);
  }
  const value = roundTradeValue(total);
  index.playerValueCache.set(cacheKey, value);
  return value;
}

export function draftAssetMarketValue(index: TradeLeagueIndex, asset: TradeDraftAsset, assetOwnerTeamId: string): number {
  const snapshot = index.snapshot;
  const firstRoundBase = 110;
  const secondRoundBase = 16;
  const base = asset.round === 1 ? firstRoundBase : secondRoundBase;
  const protectionFactor = asset.protection === 'unprotected' ? 1 : asset.protection === 'top-3' ? 0.52 : 0.3;
  const yearsOut = Math.max(1, asset.year - snapshot.seasonYear);
  const yearDecay = Math.pow(0.86, yearsOut - 1);
  const pickValue = (teamId: string, protectionMultiplier: number): number => {
    const team = index.teamById.get(teamId);
    const wins = team?.wins ?? NBA_REGULAR_SEASON_GAMES_PER_TEAM / 2;
    const winPct = wins / NBA_REGULAR_SEASON_GAMES_PER_TEAM;
    let slotFactor = 1.34 - 0.9 * winPct;
    // An imminent pick's slot is nearly known (next draft, current wins),
    // while a distant pick is mostly variance — so steepen the slot curve
    // only for next-draft picks instead of treating #1 and #29 alike.
    if (yearsOut === 1) {
      slotFactor = Math.max(0.25, 1 + (slotFactor - 1) * 1.5);
    }
    return base * protectionMultiplier * slotFactor * yearDecay;
  };

  if (asset.kind === 'pick') {
    return roundTradeValue(pickValue(asset.originalTeamId, protectionFactor));
  }

  const ownValue = pickValue(assetOwnerTeamId, 1);
  const counterpartyValue = pickValue(asset.counterpartyTeamId, 1);
  const difference = Math.max(0, counterpartyValue - ownValue);
  const conveyance = asset.protection === 'unprotected' ? 1 : asset.protection === 'top-3' ? 0.6 : 0.25;
  const roundFactor = asset.round === 1 ? 1 : 0.75;
  return roundTradeValue(difference * conveyance * roundFactor);
}

export function draftAssetTradeValue(index: TradeLeagueIndex, assetId: string, evaluatingTeamId: string): number {
  const cacheKey = `${evaluatingTeamId}:${assetId}`;
  const cached = index.assetValueCache.get(cacheKey);
  if (cached !== undefined) return cached;
  const asset = index.assetById.get(assetId);
  if (asset === undefined) throw new Error(`unknown draft asset ${assetId}`);
  const owner = index.assetOwnerById.get(assetId);
  if (owner === undefined) throw new Error(`draft asset ${assetId} has no owner`);
  const personality = index.gmByTeam.get(evaluatingTeamId) ?? 'balanced';
  const weights = TRADE_GM_WEIGHTS[personality];
  const marketValue = draftAssetMarketValue(index, asset, owner.teamId);
  const personalityMultiplier = asset.round === 1 ? weights.pickMultipliers[asset.protection] : weights.secondRoundPickMultiplier;
  let value = marketValue * personalityMultiplier;
  if (personality === 'chaos-gm') {
    value *= chaosTradeMultiplier(index.seed, evaluatingTeamId, `asset:${asset.assetId}`);
  }
  const rounded = roundTradeValue(value);
  index.assetValueCache.set(cacheKey, rounded);
  return rounded;
}

export const TRADE_PACKAGE_DIMINISHING_WEIGHTS: readonly number[] = [1, 0.5, 0.28, 0.15, 0.08, 0.04];

export function packageTradeValue(values: readonly number[]): number {
  const positive: number[] = [];
  let total = 0;
  for (let index = 0; index < values.length; index += 1) {
    const value = values[index] ?? 0;
    if (value > 0) {
      positive.push(value);
    } else if (value < 0) {
      total += value;
    }
  }
  for (let index = 1; index < positive.length; index += 1) {
    const value = positive[index] ?? 0;
    let cursor = index - 1;
    while (cursor >= 0 && (positive[cursor] ?? 0) < value) {
      positive[cursor + 1] = positive[cursor] ?? 0;
      cursor -= 1;
    }
    positive[cursor + 1] = value;
  }
  const lastWeight = TRADE_PACKAGE_DIMINISHING_WEIGHTS[TRADE_PACKAGE_DIMINISHING_WEIGHTS.length - 1] ?? 0;
  for (let position = 0; position < positive.length; position += 1) {
    const value = positive[position];
    if (value === undefined) continue;
    const weight = TRADE_PACKAGE_DIMINISHING_WEIGHTS[position] ?? lastWeight;
    total += value * weight;
  }
  return roundTradeValue(total);
}

export interface TradeAssetRefs {
  readonly playerIds: readonly string[];
  readonly assetIds: readonly string[];
}

export function packageTradeValueForTeam(index: TradeLeagueIndex, teamId: string, refs: TradeAssetRefs): number {
  const values: number[] = [];
  for (const playerId of refs.playerIds) {
    values.push(playerTradeValue(index, playerId, teamId));
  }
  for (const assetId of refs.assetIds) {
    values.push(draftAssetTradeValue(index, assetId, teamId));
  }
  return packageTradeValue(values);
}

/**
 * Personality-free ("balanced") values: what a package is worth before any
 * GM's distorted lens (pick discounts/premiums, chaos multipliers, age
 * biases). AI-generated deals are judged against these so a proposal cannot
 * look fair to both sides purely through valuation arbitrage.
 */
export function neutralPlayerTradeValue(index: TradeLeagueIndex, playerId: string): number {
  const player = index.playerById.get(playerId);
  if (player === undefined) throw new Error(`unknown player ${playerId}`);
  return playerBaseTradeValue(player, index.snapshot.seasonYear);
}

export function neutralDraftAssetTradeValue(index: TradeLeagueIndex, assetId: string): number {
  const asset = index.assetById.get(assetId);
  if (asset === undefined) throw new Error(`unknown draft asset ${assetId}`);
  const owner = index.assetOwnerById.get(assetId);
  if (owner === undefined) throw new Error(`draft asset ${assetId} has no owner`);
  return draftAssetMarketValue(index, asset, owner.teamId);
}

export function neutralPackageTradeValue(index: TradeLeagueIndex, refs: TradeAssetRefs): number {
  const values: number[] = [];
  for (const playerId of refs.playerIds) {
    values.push(neutralPlayerTradeValue(index, playerId));
  }
  for (const assetId of refs.assetIds) {
    values.push(neutralDraftAssetTradeValue(index, assetId));
  }
  return packageTradeValue(values);
}

export function isImmediateStarter(player: TradePlayer): boolean {
  // A player still weeks away from returning is not an immediate starter
  // for a desperate buyer's win-now calculus.
  return player.overall >= 78 && (player.injuryGamesRemaining ?? 0) < 10;
}

export function isAgingStar(player: TradePlayer): boolean {
  return player.age >= 30 && player.overall >= 80;
}
