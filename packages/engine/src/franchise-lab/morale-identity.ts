import {
  REQUIRED_RATING_KEYS,
  type FranchiseDemandStage,
  type FranchiseGrowthCurve,
  type FranchiseHistoricalArchetype,
  type FranchiseHistoricalIdentityProfile,
  type HotSeatPlayer,
  type HotSeatPlayerIdentity,
  type HotSeatState,
  type PlayerId,
  type SeasonDraftCatalog,
  type Seed,
  type SimulationRatings,
  type SimulationTendencies,
} from '@hoop-rush/data-contracts';
import { createRng } from '../sim/rng.ts';
import { evaluateHotSeatMorale, type PlayerMoraleAssessment } from '../modes/hot-seat/morale.ts';
import { _findProposalForCandidate } from '../modes/hot-seat/ai-gm-search.ts';
import { _executeAiTrade } from '../modes/hot-seat/ai-gm-support.ts';
import { _dealSummary } from '../modes/hot-seat/ai-gm-rumors.ts';
import type { _MarketCandidate } from '../modes/hot-seat/ai-gm-market.ts';
import { clamp, compareIds, round1 } from './util.ts';

export type HistoricalArchetype = FranchiseHistoricalArchetype;
export type HistoricalGrowthCurve = FranchiseGrowthCurve;
export type HistoricalIdentityProfile = FranchiseHistoricalIdentityProfile;

export interface HistoricalCareerFacts {
  readonly catalogSeasons: number;
  readonly totalGames: number;
  readonly peakMinutesPerGame: number;
}

/** Group draft-catalog candidates into per-player career facts. */
export function careerFactsByPlayer(
  catalog: SeasonDraftCatalog,
): Map<string, HistoricalCareerFacts> {
  const seasons = new Map<string, Set<string>>();
  const games = new Map<string, number>();
  const peakMpg = new Map<string, number>();
  for (const candidate of catalog.candidates) {
    const seasonSet = seasons.get(candidate.playerId) ?? new Set<string>();
    seasonSet.add(candidate.seasonKey);
    seasons.set(candidate.playerId, seasonSet);
    games.set(
      candidate.playerId,
      (games.get(candidate.playerId) ?? 0) + (candidate.anchors?.gamesPlayed ?? 0),
    );
    peakMpg.set(
      candidate.playerId,
      Math.max(peakMpg.get(candidate.playerId) ?? 0, candidate.anchors?.minutesPerGame ?? 0),
    );
  }
  const facts = new Map<string, HistoricalCareerFacts>();
  for (const [playerId, seasonSet] of seasons) {
    facts.set(playerId, {
      catalogSeasons: seasonSet.size,
      totalGames: games.get(playerId) ?? 0,
      peakMinutesPerGame: peakMpg.get(playerId) ?? 0,
    });
  }
  return facts;
}

const FALLBACK_FACTS: HistoricalCareerFacts = {
  catalogSeasons: 0,
  totalGames: 0,
  peakMinutesPerGame: 0,
};

export function historicalArchetypeLabel(archetype: HistoricalArchetype): string {
  switch (archetype) {
    case 'ironman-floor-raiser':
      return 'Ironman floor-raiser';
    case 'fiery-alpha':
      return 'Fiery alpha';
    case 'quiet-craft-vet':
      return 'Quiet late-blooming craft vet';
    case 'fragile-high-ceiling':
      return 'Fragile high-ceiling star';
    case 'late-blooming-craft':
      return 'Late-blooming craft';
    case 'volatile-spark':
      return 'Volatile spark';
    case 'steady-pro':
      return 'Steady pro';
  }
}

export function historicalGrowthCurveLabel(curve: HistoricalGrowthCurve): string {
  switch (curve) {
    case 'early-peak':
      return 'early peak';
    case 'standard-peak':
      return 'standard peak';
    case 'late-bloom':
      return 'late bloom';
    case 'ageless-plateau':
      return 'ageless plateau';
    case 'boom-or-bust':
      return 'boom-or-bust';
  }
}

/**
 * Derive one respectful, grounded historical identity from observable career
 * facts — longevity, durability, role, trajectory, and playstyle — plus a
 * small seeded jitter. Scores stay broad bands; nothing here slanders a
 * player or invents unsupported precision.
 */
export function deriveHistoricalIdentity(
  player: HotSeatPlayer,
  facts: HistoricalCareerFacts = FALLBACK_FACTS,
  seed: Seed,
): HistoricalIdentityProfile {
  const rng = createRng(`${seed}:hist-identity:${player.playerId}`);
  const jitter = (): number => rng.nextInt(-4, 4);
  const ratings = player.detailedRatings;
  const tendencies = player.tendencies;
  const overall = player.summaryRatings.overallRating;
  const longevity = Math.min(facts.catalogSeasons, 15);
  const durability = player.durability.rating;

  const workEthicScore = clamp(
    Math.round(
      52 +
        longevity * 1.4 +
        player.stamina.rating * 0.12 +
        ratings.offensiveIq * 0.08 +
        (player.trajectory === 'Late Bloomer' ? 5 : 0) +
        (durability >= 76 ? 4 : durability < 60 ? -4 : 0) +
        jitter(),
    ),
    0,
    100,
  );
  const egoScore = clamp(
    Math.round(
      38 +
        Math.max(0, tendencies.usageRate - 18) * 1.15 +
        tendencies.isolationRate * 0.22 +
        (overall >= 88 ? 10 : overall >= 84 ? 6 : overall >= 80 ? 3 : 0) +
        (player.age >= 33 ? -5 : 0) +
        jitter(),
    ),
    0,
    100,
  );
  const volatilityScore = clamp(
    Math.round(
      28 +
        egoScore * 0.28 +
        (player.trajectory === 'Boom-or-Bust' ? 16 : player.trajectory === 'Prodigy' ? 6 : 0) +
        (tendencies.usageRate >= 28 ? 7 : 0) +
        (workEthicScore < 50 ? 8 : 0) +
        jitter(),
    ),
    0,
    100,
  );
  const mentorAuraScore = clamp(
    Math.round(
      (player.age >= 30 ? 30 + (player.age - 30) * 4 : player.age >= 27 ? 16 : 0) +
        (ratings.defensiveIq >= 75 ? 10 : ratings.defensiveIq >= 68 ? 5 : 0) +
        (ratings.passing >= 72 ? 8 : ratings.passing >= 66 ? 4 : 0) +
        workEthicScore * 0.14 +
        jitter(),
    ),
    0,
    100,
  );
  const clutchPoiseScore = clamp(
    Math.round(
      42 +
        ratings.offensiveIq * 0.24 +
        ratings.freeThrow * 0.14 +
        (longevity >= 8 ? 8 : longevity >= 4 ? 3 : 0) +
        (volatilityScore >= 65 ? -6 : 0) +
        jitter(),
    ),
    0,
    100,
  );
  const coachabilityScore = clamp(
    Math.round(56 + workEthicScore * 0.22 - egoScore * 0.16 + jitter()),
    0,
    100,
  );
  const competitivenessScore = clamp(
    Math.round(workEthicScore * 0.48 + egoScore * 0.3 + ratings.steal * 0.16 + jitter()),
    0,
    100,
  );
  const characterScore = clamp(
    Math.round(
      mentorAuraScore * 0.36 + coachabilityScore * 0.42 + (volatilityScore < 48 ? 10 : -4) + jitter(),
    ),
    0,
    100,
  );

  const headroom = Math.round(player.potentialOverall) - Math.round(overall);
  let archetype: HistoricalArchetype = 'steady-pro';
  if (durability < 62 && headroom >= 4 && overall >= 78) {
    archetype = 'fragile-high-ceiling';
  } else if (egoScore >= 66 && volatilityScore >= 54 && tendencies.usageRate >= 25) {
    archetype = 'fiery-alpha';
  } else if (
    durability >= 78 &&
    workEthicScore >= 66 &&
    (mentorAuraScore >= 42 || ratings.defensiveIq >= 70)
  ) {
    archetype = 'ironman-floor-raiser';
  } else if (
    player.age >= 29 &&
    egoScore < 56 &&
    ratings.offensiveIq >= 70 &&
    mentorAuraScore >= 38
  ) {
    archetype = 'quiet-craft-vet';
  } else if (player.trajectory === 'Late Bloomer' && ratings.offensiveIq >= 66) {
    archetype = 'late-blooming-craft';
  } else if (volatilityScore >= 62) {
    archetype = 'volatile-spark';
  }

  let growthCurve: HistoricalGrowthCurve = 'standard-peak';
  if (player.trajectory === 'Late Bloomer') growthCurve = 'late-bloom';
  else if (player.trajectory === 'Ageless Ironman' || durability >= 84) {
    growthCurve = 'ageless-plateau';
  } else if (player.trajectory === 'Boom-or-Bust') growthCurve = 'boom-or-bust';
  else if (player.age <= 23 && overall >= 85) growthCurve = 'early-peak';

  return {
    playerId: player.playerId,
    displayName: player.displayName,
    catalogSeasons: facts.catalogSeasons,
    workEthicScore,
    egoScore,
    volatilityScore,
    mentorAuraScore,
    durabilityScore: durability,
    injuryPronenessScore: clamp(100 - durability, 0, 100),
    clutchPoiseScore,
    coachabilityScore,
    competitivenessScore,
    characterScore,
    archetype,
    growthCurve,
    derivationNotes: [
      `${String(longevity)} catalog seasons · dur ${String(durability)}`,
      `USG tendency ${String(Math.round(tendencies.usageRate))} · IQ ${String(Math.round(ratings.offensiveIq))}/${String(Math.round(ratings.defensiveIq))}`,
      `${player.trajectory} curve`,
    ],
  };
}

function workEthicTierFor(score: number): HotSeatPlayerIdentity['workEthicTier'] {
  if (score >= 85) return 'relentless';
  if (score >= 70) return 'driven';
  if (score >= 52) return 'steady';
  if (score >= 36) return 'inconsistent';
  return 'low';
}

function characterTierFor(score: number): HotSeatPlayerIdentity['characterTier'] {
  if (score >= 84) return 'leader';
  if (score >= 68) return 'professional';
  if (score >= 56) return 'competitive';
  if (score >= 42) return 'quiet';
  if (score >= 28) return 'volatile';
  return 'immature';
}

function injuryTierFor(
  durability: number,
): HotSeatPlayerIdentity['injuryHistoryTier'] {
  if (durability >= 74) return 'clean';
  if (durability >= 64) return 'minor';
  if (durability >= 55) return 'recurrent';
  if (durability >= 50) return 'major-answered';
  return 'major-red-flag';
}

/** Project the lab profile onto the shipped identity schema. */
export function historicalSchemaIdentityFor(
  profile: HistoricalIdentityProfile,
  player: HotSeatPlayer,
): HotSeatPlayerIdentity {
  const sorted = [...REQUIRED_RATING_KEYS].sort(
    (left, right) => player.detailedRatings[right] - player.detailedRatings[left],
  );
  const traits: HotSeatPlayerIdentity['traits'] = [];
  if (profile.workEthicScore >= 70) traits.push('gym-rat');
  if (profile.mentorAuraScore >= 68) traits.push('locker-room-glue');
  if (profile.egoScore >= 70) traits.push('alpha-mentality');
  if (profile.volatilityScore >= 68) traits.push('hot-head');
  if (player.durability.rating >= 80) traits.push('iron-man');
  if (player.trajectory === 'Late Bloomer') traits.push('late-bloomer');
  if (profile.coachabilityScore >= 74) traits.push('coach-favorite');
  if (player.detailedRatings.defensiveIq >= 72 && player.detailedRatings.steal >= 66) {
    traits.push('two-way-motor');
  }
  const injuryTier = injuryTierFor(player.durability.rating);
  return {
    archetypeDetail: historicalArchetypeLabel(profile.archetype),
    originLabel: 'Historical catalog · derived identity',
    bodyType: player.identity?.bodyType ?? 'balanced',
    wingspanInches: player.identity?.wingspanInches ?? null,
    combine: player.identity?.combine ?? {
      verticalInches: null,
      laneAgilitySeconds: null,
      threeQuarterSprintSeconds: null,
      benchPressReps: null,
      wingspanInches: null,
      standingReachInches: null,
    },
    strengths: sorted.slice(0, 3),
    weaknesses: sorted.slice(-3).reverse(),
    swingSkill: sorted[sorted.length - 1] ?? 'Consistency',
    workEthicTier: workEthicTierFor(profile.workEthicScore),
    workEthicScore: profile.workEthicScore,
    characterTier: characterTierFor(profile.characterScore),
    characterScore: profile.characterScore,
    coachabilityScore: profile.coachabilityScore,
    competitivenessScore: profile.competitivenessScore,
    injuryHistoryTier: injuryTier,
    injuryHistoryNote:
      injuryTier === 'clean'
        ? 'Durable frame — clean availability record'
        : injuryTier === 'minor'
          ? 'Minor knocks, returns quickly'
          : injuryTier === 'recurrent'
            ? 'Recurrent availability concerns'
            : 'Significant injury history — monitor workload',
    injuryGamesMissed: Math.round(
      Math.max(0, Math.min(110, (82 - player.durability.rating) * 1.2)),
    ),
    traits: [...new Set(traits)].slice(0, 4),
  };
}

// ---------------------------------------------------------------------------
// Persisted mood primitives
// ---------------------------------------------------------------------------

export const DEMAND_STAGE_ORDER: readonly FranchiseDemandStage[] = [
  'content',
  'grumbling',
  'role-pushback',
  'press-leak',
  'formal-demand',
];

export interface MoodNudge {
  readonly ratings: Partial<SimulationRatings>;
  readonly tendencies: Partial<SimulationTendencies>;
}

export interface MoodNudgeInput {
  readonly mood: number;
  readonly chemistry: number;
  readonly profile?: HistoricalIdentityProfile;
}

/** Subtle on-court teeth: ratings move at most a few points, tendencies single digits. */
export function moodNudgeFor(input: MoodNudgeInput): MoodNudge {
  const ratings: Record<string, number> = {};
  const tendencies: Record<string, number> = {};
  const moodDelta = input.mood - 60;
  const chemDelta = input.chemistry - 60;
  const addRating = (key: keyof SimulationRatings, delta: number): void => {
    const rounded = Math.round(delta);
    if (rounded !== 0) ratings[key] = rounded;
  };
  const addTendency = (key: keyof SimulationTendencies, delta: number): void => {
    const rounded = round1(delta);
    if (rounded !== 0) tendencies[key] = rounded;
  };
  addRating('defensiveIq', clamp(moodDelta * 0.05 + chemDelta * 0.03, -3, 2.4));
  addRating('perimeterDefense', clamp(moodDelta * 0.045, -3, 2));
  addRating('interiorDefense', clamp(moodDelta * 0.045, -3, 2));
  addRating('steal', clamp(moodDelta * 0.03, -2, 1.2));
  if (input.mood < 48) {
    const unhappy = (48 - input.mood) / 48;
    addTendency('isolationRate', unhappy * 14);
    addTendency('shotRate', unhappy * 8);
    addTendency('usageRate', unhappy * 6);
    addTendency('passRate', -unhappy * 10);
    addTendency('turnoverRate', unhappy * 7);
  }
  if (input.mood >= 68) {
    const locked = (input.mood - 68) / 32;
    addTendency('passRate', 3 + locked * 5);
    addTendency('spotUpRate', 2 + locked * 4);
    addTendency('turnoverRate', -3);
    addRating('ballHandling', 1);
    addRating('offensiveIq', 1 + locked * 2);
  }
  if (input.mood >= 65 && input.profile !== undefined) {
    addRating('offensiveIq', (input.profile.clutchPoiseScore - 60) * 0.03);
  }
  if (input.chemistry >= 68) {
    addRating('threePoint', 1);
    addTendency('spotUpRate', 3);
  }
  if (input.chemistry <= 42) {
    addRating('passing', -1);
    addRating('ballHandling', -1);
  }
  return {
    ratings: ratings as Partial<SimulationRatings>,
    tendencies: tendencies as Partial<SimulationTendencies>,
  };
}

export interface PersistedMoodBlockInput {
  readonly derivedMorale: number;
  readonly blockWinPct: number;
  readonly profile?: HistoricalIdentityProfile;
  readonly hasMentor: boolean;
  readonly mentorAura: number;
  readonly hasGrenade: boolean;
  readonly spotlightFriction: boolean;
}

export function nextPersistedMood(current: number, input: PersistedMoodBlockInput): number {
  let target = input.derivedMorale;
  const profile = input.profile;
  if (profile !== undefined) target += (profile.workEthicScore - 60) * 0.05;
  const losingPressure = clamp((0.5 - input.blockWinPct) * 2, -1, 1);
  if (input.hasMentor && input.mentorAura >= 50) {
    target -= losingPressure * (input.mentorAura - 50) * 0.09;
  }
  if (input.hasGrenade) target += losingPressure * 3;
  if (input.spotlightFriction) target -= input.blockWinPct < 0.5 ? 6 : 2;
  const volatility = profile?.volatilityScore ?? 50;
  const amplitude = 0.8 + volatility / 125;
  target = 60 + (target - 60) * amplitude;
  const rate = clamp(0.28 + (volatility / 100) * 0.25, 0.25, 0.55);
  let mood = current + (target - current) * rate;
  if (input.blockWinPct >= 0.6) mood += 3.5;
  return clamp(round1(mood), 2, 98);
}

function severityOfStage(stage: FranchiseDemandStage): number {
  return DEMAND_STAGE_ORDER.indexOf(stage);
}

function severityOfMood(mood: number): number {
  if (mood >= 55) return 0;
  if (mood >= 46) return 1;
  if (mood >= 38) return 2;
  if (mood >= 30) return 3;
  return 4;
}

function severityOfPatience(patience: number): number {
  if (patience >= 60) return 0;
  if (patience >= 45) return 1;
  if (patience >= 32) return 2;
  if (patience >= 22) return 3;
  return 4;
}

export function nextDemandStage(input: {
  readonly previous: FranchiseDemandStage;
  readonly mood: number;
  readonly patience: number;
  readonly shortMinutesBlocks: number;
  readonly pressLeakBlocks: number;
}): FranchiseDemandStage {
  let candidate = Math.max(severityOfMood(input.mood), severityOfPatience(input.patience));
  if (input.shortMinutesBlocks >= 2 && input.mood < 50) candidate = Math.max(candidate, 2);
  if (candidate === 4 && !(input.mood < 32 && input.patience < 35) && input.pressLeakBlocks < 2) {
    candidate = 3;
  }
  const previous = severityOfStage(input.previous);
  let next = candidate;
  if (candidate < previous) next = input.mood >= 68 ? 0 : previous - 1;
  return DEMAND_STAGE_ORDER[Math.max(0, Math.min(4, next))] ?? 'content';
}

export function nextTeamChemistry(input: {
  readonly current: number;
  readonly derivedTeammateChemistry: number;
  readonly mentorAura: number;
  readonly spotlightFriction: boolean;
  readonly blockWinPct: number;
}): number {
  let value = input.current + (input.derivedTeammateChemistry - input.current) * 0.3;
  if (input.mentorAura >= 65) value += 2;
  else if (input.mentorAura >= 50) value += 1;
  if (input.spotlightFriction) value -= 2.5;
  if (input.blockWinPct >= 0.6) value += 1;
  else if (input.blockWinPct < 0.35) value -= 1;
  return clamp(round1(value), 5, 97);
}

// ---------------------------------------------------------------------------
// Rating nudge application (always restored before progression/trades)
// ---------------------------------------------------------------------------

export interface RatingSnapshot {
  readonly ratings: SimulationRatings;
  readonly tendencies: SimulationTendencies;
}

export type RatingBaseMap = Map<string, RatingSnapshot>;
export type AppliedMoodDelta = Map<
  string,
  { readonly ratings: Partial<SimulationRatings>; readonly tendencies: Partial<SimulationTendencies> }
>;

export function snapshotRatingBase(state: HotSeatState): RatingBaseMap {
  const base: RatingBaseMap = new Map();
  for (const player of state.players) {
    base.set(player.playerId, {
      ratings: { ...player.detailedRatings },
      tendencies: { ...player.tendencies },
    });
  }
  return base;
}

export function applyMoodNudges(
  state: HotSeatState,
  base: RatingBaseMap,
  nudges: ReadonlyMap<string, MoodNudge>,
): AppliedMoodDelta {
  const applied: AppliedMoodDelta = new Map();
  for (const player of state.players) {
    const nudge = nudges.get(player.playerId);
    const trueBase = base.get(player.playerId);
    if (nudge === undefined || trueBase === undefined) continue;
    const ratings: Record<string, number> = { ...trueBase.ratings };
    const tendencies: Record<string, number> = { ...trueBase.tendencies };
    const ratingDelta: Record<string, number> = {};
    const tendencyDelta: Record<string, number> = {};
    for (const [key, shift] of Object.entries(nudge.ratings)) {
      const before = ratings[key] ?? 0;
      const after = clamp(Math.round(before + (shift ?? 0)), 5, 99);
      ratings[key] = after;
      if (after !== before) ratingDelta[key] = after - before;
    }
    for (const [key, shift] of Object.entries(nudge.tendencies)) {
      const before = tendencies[key] ?? 0;
      const after = clamp(round1(before + (shift ?? 0)), 0, 100);
      tendencies[key] = after;
      if (after !== before) tendencyDelta[key] = round1(after - before);
    }
    if (Object.keys(ratingDelta).length === 0 && Object.keys(tendencyDelta).length === 0) continue;
    player.detailedRatings = ratings as SimulationRatings;
    player.tendencies = tendencies as SimulationTendencies;
    applied.set(player.playerId, {
      ratings: ratingDelta as Partial<SimulationRatings>,
      tendencies: tendencyDelta as Partial<SimulationTendencies>,
    });
  }
  return applied;
}

export function restoreRatingBaseFromDelta(
  state: HotSeatState,
  applied: AppliedMoodDelta,
): RatingBaseMap {
  const base: RatingBaseMap = new Map();
  for (const player of state.players) {
    const delta = applied.get(player.playerId);
    const ratings: Record<string, number> = { ...player.detailedRatings };
    const tendencies: Record<string, number> = { ...player.tendencies };
    if (delta !== undefined) {
      for (const key of REQUIRED_RATING_KEYS) {
        const shift = delta.ratings[key] ?? 0;
        if (shift !== 0) ratings[key] = clamp(Math.round((ratings[key] ?? 0) - shift), 0, 100);
      }
      for (const key of Object.keys(delta.tendencies) as (keyof SimulationTendencies)[]) {
        const shift = delta.tendencies[key] ?? 0;
        if (shift !== 0) {
          tendencies[key] = clamp(round1((tendencies[key] ?? 0) - shift), 0, 100);
        }
      }
    }
    player.detailedRatings = ratings as SimulationRatings;
    player.tendencies = tendencies as SimulationTendencies;
    base.set(player.playerId, {
      ratings: { ...player.detailedRatings },
      tendencies: { ...player.tendencies },
    });
  }
  return base;
}

// ---------------------------------------------------------------------------
// Runtime state and block update
// ---------------------------------------------------------------------------

export interface MoraleTradeEvent {
  readonly playerId: string;
  readonly displayName: string;
  readonly fromTeamId: string;
  readonly seasonYear: number;
  readonly outcome: 'moved' | 'no-taker' | 'cooled-down' | 'still-demanding';
  readonly returnRatio: number | null;
  readonly leverageLostOverallEquiv: number | null;
  readonly note: string;
  readonly slot: number | null;
}

export interface MoraleStageEvent {
  readonly playerId: string;
  readonly displayName: string;
  readonly teamId: string;
  readonly from: FranchiseDemandStage;
  readonly to: FranchiseDemandStage;
  readonly mood: number;
  readonly patience: number;
  readonly seasonYear: number;
  readonly slot: number;
}

export interface MoraleRuntimeState {
  readonly profiles: Map<string, HistoricalIdentityProfile>;
  readonly moodByPlayer: Map<string, number>;
  readonly stageByPlayer: Map<string, FranchiseDemandStage>;
  readonly derivedMoodByPlayer: Map<string, number>;
  readonly shortBlocks: Map<string, number>;
  readonly pressBlocks: Map<string, number>;
  readonly formalBlocks: Map<string, number>;
  readonly below35Blocks: Map<string, number>;
  readonly chemByTeam: Map<string, number>;
  readonly troughByPlayer: Map<string, number>;
  readonly everFormalTeam: Map<string, string>;
  readonly attemptedTradeBySeason: Set<string>;
  readonly tradeEvents: MoraleTradeEvent[];
  readonly stageEvents: MoraleStageEvent[];
  moodObservations: number;
  moodSwingTotal: number;
  meltdowns: number;
  comebacks: number;
  formalEntries: number;
  cooledDown: number;
  readonly meltdownActive: Set<string>;
  readonly previousMood: Map<string, number>;
  readonly previousStage: Map<string, FranchiseDemandStage>;
  readonly spotlightPlayerIds: string[];
  readonly initialProfiles: Map<string, HistoricalIdentityProfile>;
}

export function createMoraleRuntimeState(
  profiles: ReadonlyMap<string, HistoricalIdentityProfile>,
  initialPlayers: readonly HotSeatPlayer[],
): MoraleRuntimeState {
  const profileMap = new Map(profiles);
  const moodByPlayer = new Map<string, number>();
  const stageByPlayer = new Map<string, FranchiseDemandStage>();
  const initialProfiles = new Map<string, HistoricalIdentityProfile>();
  for (const player of initialPlayers) {
    moodByPlayer.set(player.playerId, 62);
    stageByPlayer.set(player.playerId, 'content');
    const profile = profileMap.get(player.playerId);
    if (profile !== undefined) initialProfiles.set(player.playerId, profile);
  }
  const spotlightPlayerIds = [...initialPlayers]
    .filter((player) => player.summaryRatings.overallRating >= 82)
    .sort(
      (left, right) =>
        right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
        compareIds(left.playerId, right.playerId),
    )
    .slice(0, 8)
    .map((player) => player.playerId);
  return {
    profiles: profileMap,
    moodByPlayer,
    stageByPlayer,
    derivedMoodByPlayer: new Map(),
    shortBlocks: new Map(),
    pressBlocks: new Map(),
    formalBlocks: new Map(),
    below35Blocks: new Map(),
    chemByTeam: new Map(),
    troughByPlayer: new Map(),
    everFormalTeam: new Map(),
    attemptedTradeBySeason: new Set(),
    tradeEvents: [],
    stageEvents: [],
    moodObservations: 0,
    moodSwingTotal: 0,
    meltdowns: 0,
    comebacks: 0,
    formalEntries: 0,
    cooledDown: 0,
    meltdownActive: new Set(),
    previousMood: new Map(),
    previousStage: new Map(),
    spotlightPlayerIds,
    initialProfiles,
  };
}

export function ensureMoralePlayer(
  runtime: MoraleRuntimeState,
  player: HotSeatPlayer,
): void {
  if (!runtime.moodByPlayer.has(player.playerId)) {
    runtime.moodByPlayer.set(player.playerId, 62);
  }
  if (!runtime.stageByPlayer.has(player.playerId)) {
    runtime.stageByPlayer.set(player.playerId, 'content');
  }
}

export function ensureMoraleTeam(runtime: MoraleRuntimeState, teamId: string): void {
  if (!runtime.chemByTeam.has(teamId)) runtime.chemByTeam.set(teamId, 62);
}

export function moraleNudgesForState(
  state: HotSeatState,
  runtime: MoraleRuntimeState,
): Map<string, MoodNudge> {
  const nudges = new Map<string, MoodNudge>();
  for (const player of state.players) {
    ensureMoralePlayer(runtime, player);
    ensureMoraleTeam(runtime, player.teamId);
    const profile = runtime.profiles.get(player.playerId);
    nudges.set(
      player.playerId,
      moodNudgeFor({
        mood: runtime.moodByPlayer.get(player.playerId) ?? 62,
        chemistry: runtime.chemByTeam.get(player.teamId) ?? 62,
        ...(profile === undefined ? {} : { profile }),
      }),
    );
  }
  return nudges;
}

export function moraleGrowthMultiplier(runtime: MoraleRuntimeState, playerId: string): number {
  const mood = runtime.moodByPlayer.get(playerId) ?? 62;
  if (mood >= 74) return 1.08;
  if (mood >= 64) return 1.03;
  if (mood < 32) return 0.82;
  if (mood < 45) return 0.92;
  return 1;
}

function blockTeamRecords(
  games: readonly HotSeatState['season']['games'][number][],
): Map<string, { wins: number; losses: number }> {
  const records = new Map<string, { wins: number; losses: number }>();
  for (const game of games) {
    const home = records.get(game.homeTeamId) ?? { wins: 0, losses: 0 };
    const away = records.get(game.awayTeamId) ?? { wins: 0, losses: 0 };
    if (game.homePoints > game.awayPoints) {
      home.wins += 1;
      away.losses += 1;
    } else {
      away.wins += 1;
      home.losses += 1;
    }
    records.set(game.homeTeamId, home);
    records.set(game.awayTeamId, away);
  }
  return records;
}

function recordMoodObservation(
  runtime: MoraleRuntimeState,
  player: HotSeatPlayer,
  mood: number,
  stage: FranchiseDemandStage,
  teamId: string,
  seasonYear: number,
  slot: number,
): void {
  const previous = runtime.previousMood.get(player.playerId);
  if (previous !== undefined) {
    runtime.moodSwingTotal += Math.abs(mood - previous);
    runtime.moodObservations += 1;
    if (previous >= 50 && mood < 30) {
      runtime.meltdowns += 1;
      runtime.meltdownActive.add(player.playerId);
    }
  }
  if (mood < 35) runtime.meltdownActive.add(player.playerId);
  if (runtime.meltdownActive.has(player.playerId) && mood >= 60) {
    runtime.comebacks += 1;
    runtime.meltdownActive.delete(player.playerId);
  }
  runtime.troughByPlayer.set(
    player.playerId,
    Math.min(runtime.troughByPlayer.get(player.playerId) ?? mood, mood),
  );
  const previousStage = runtime.previousStage.get(player.playerId) ?? 'content';
  if (stage !== previousStage) {
    runtime.stageEvents.push({
      playerId: player.playerId,
      displayName: player.displayName,
      teamId,
      from: previousStage,
      to: stage,
      mood,
      patience: player.starPatience,
      seasonYear,
      slot,
    });
  }
  if (stage === 'formal-demand' && previousStage !== 'formal-demand') {
    runtime.formalEntries += 1;
    if (!runtime.everFormalTeam.has(player.playerId)) {
      runtime.everFormalTeam.set(player.playerId, teamId);
    }
  }
  if (
    previousStage === 'formal-demand' &&
    stage !== 'formal-demand' &&
    runtime.everFormalTeam.has(player.playerId)
  ) {
    runtime.cooledDown += 1;
  }
  runtime.previousMood.set(player.playerId, mood);
  runtime.previousStage.set(player.playerId, stage);
}

export interface MoraleBlockUpdateInput {
  readonly games: readonly HotSeatState['season']['games'][number][];
  readonly slot: number;
}

export function updateMoraleAfterBlock(
  state: HotSeatState,
  runtime: MoraleRuntimeState,
  input: MoraleBlockUpdateInput,
): void {
  const records = blockTeamRecords(input.games);
  for (const team of state.teams) {
    const roster = state.players
      .filter((player) => player.teamId === team.teamId)
      .sort((left, right) => compareIds(left.playerId, right.playerId));
    if (roster.length === 0) continue;
    ensureMoraleTeam(runtime, team.teamId);
    for (const player of roster) ensureMoralePlayer(runtime, player);
    const board = evaluateHotSeatMorale(state, team.teamId);
    const derivedByPlayer = new Map<string, PlayerMoraleAssessment>(
      board.players.map((player) => [player.playerId, player]),
    );
    const record = records.get(team.teamId) ?? { wins: 0, losses: 0 };
    const blockTotal = record.wins + record.losses;
    const blockWinPct = blockTotal === 0 ? 0.5 : record.wins / blockTotal;

    let mentorAura = 0;
    let hasMentor = false;
    let hasGrenade = false;
    const profilesOfRoster = roster
      .map((player) => runtime.profiles.get(player.playerId))
      .filter((profile): profile is HistoricalIdentityProfile => profile !== undefined);
    for (const profile of profilesOfRoster) {
      const owner = roster.find((player) => player.playerId === profile.playerId);
      if (owner !== undefined && owner.age >= 29) {
        mentorAura = Math.max(mentorAura, profile.mentorAuraScore);
        if (profile.mentorAuraScore >= 55) hasMentor = true;
      }
      if (profile.volatilityScore >= 70 && profile.egoScore >= 60) hasGrenade = true;
    }

    for (const player of roster) {
      const derived = derivedByPlayer.get(player.playerId);
      if (derived === undefined) continue;
      const profile = runtime.profiles.get(player.playerId);
      const minutesRatio = derived.minutesRatio;
      if (minutesRatio < 0.65) {
        runtime.shortBlocks.set(player.playerId, (runtime.shortBlocks.get(player.playerId) ?? 0) + 1);
      } else {
        runtime.shortBlocks.set(player.playerId, 0);
      }

      const spotlightPeers = roster.filter((peer) => {
        const peerProfile = runtime.profiles.get(peer.playerId);
        const spotlight =
          (peerProfile?.egoScore ?? 0) >= 65 || peer.tendencies.usageRate >= 27;
        return spotlight && (derivedByPlayer.get(peer.playerId)?.actualMinutes ?? 0) >= 22;
      }).length;
      const isSpotlight = (profile?.egoScore ?? 0) >= 65 || player.tendencies.usageRate >= 27;
      const mood = nextPersistedMood(runtime.moodByPlayer.get(player.playerId) ?? 62, {
        derivedMorale: derived.morale,
        blockWinPct,
        ...(profile === undefined ? {} : { profile }),
        hasMentor,
        mentorAura,
        hasGrenade,
        spotlightFriction: isSpotlight && spotlightPeers >= 2,
      });
      runtime.moodByPlayer.set(player.playerId, mood);
      runtime.derivedMoodByPlayer.set(player.playerId, derived.morale);

      const press = runtime.pressBlocks.get(player.playerId) ?? 0;
      const stage = nextDemandStage({
        previous: runtime.stageByPlayer.get(player.playerId) ?? 'content',
        mood,
        patience: player.starPatience,
        shortMinutesBlocks: runtime.shortBlocks.get(player.playerId) ?? 0,
        pressLeakBlocks: press,
      });
      runtime.stageByPlayer.set(player.playerId, stage);
      if (stage === 'press-leak') runtime.pressBlocks.set(player.playerId, press + 1);
      else if (severityOfStage(stage) < 3) runtime.pressBlocks.set(player.playerId, 0);
      if (stage === 'formal-demand') {
        runtime.formalBlocks.set(player.playerId, (runtime.formalBlocks.get(player.playerId) ?? 0) + 1);
      } else {
        runtime.formalBlocks.set(player.playerId, 0);
      }
      if (mood < 35) {
        runtime.below35Blocks.set(player.playerId, (runtime.below35Blocks.get(player.playerId) ?? 0) + 1);
      } else {
        runtime.below35Blocks.set(player.playerId, 0);
      }

      recordMoodObservation(runtime, player, mood, stage, team.teamId, state.seasonYear, input.slot);

      if (player.summaryRatings.overallRating >= 74) {
        const patienceTarget = clamp(
          Math.round(15 + mood * 0.8 + (derived.winPct - 0.5) * 8),
          0,
          100,
        );
        player.starPatience = Math.round(
          player.starPatience + (patienceTarget - player.starPatience) * 0.3,
        );
      }
    }

    const anyFriction = profilesOfRoster.some((profile) => profile.egoScore >= 65);
    runtime.chemByTeam.set(
      team.teamId,
      nextTeamChemistry({
        current: runtime.chemByTeam.get(team.teamId) ?? 62,
        derivedTeammateChemistry: board.teammateChemistry,
        mentorAura,
        spotlightFriction: anyFriction && blockWinPct < 0.5,
        blockWinPct,
      }),
    );
  }
}

export function tradeIncomingValue(
  state: HotSeatState,
  proposal: {
    readonly sides: readonly {
      readonly teamId: string;
      readonly playerIds: readonly string[];
      readonly assetIds: readonly string[];
    }[];
  },
  fromTeamId: string,
): number {
  const overallById = new Map<string, number>(
    state.players.map((player) => [player.playerId, player.summaryRatings.overallRating]),
  );
  const assetById = new Map(state.draftAssets.map((asset) => [asset.pickId, asset]));
  let value = 0;
  for (const side of proposal.sides) {
    if (side.teamId === fromTeamId) continue;
    for (const playerId of side.playerIds) value += overallById.get(playerId) ?? 0;
    for (const assetId of side.assetIds) {
      const asset = assetById.get(assetId);
      if (asset === undefined) continue;
      value += asset.kind === 'swap' ? 9 : asset.round === 1 ? 15 : 6;
    }
  }
  return value;
}

/**
 * Route formal trade demands into the real trade market at reduced leverage.
 * Uses the shipped star-demand blockbuster search, which accepts realistic
 * hauls at ~0.58x raw value — the demand itself is the leverage lost.
 */
export function attemptMoraleDemandTrades(
  state: HotSeatState,
  runtime: MoraleRuntimeState,
  slot: number,
): { moved: number; attempts: MoraleTradeEvent[] } {
  const movedEvents: MoraleTradeEvent[] = [];
  const attempts: MoraleTradeEvent[] = [];
  const deadlineSlot = state.header.tradeDeadlineSlot;
  const completed = state.season.completedRegularSlots;
  for (const player of [...state.players].sort((a, b) => compareIds(a.playerId, b.playerId))) {
    if (runtime.stageByPlayer.get(player.playerId) !== 'formal-demand') continue;
    if (player.summaryRatings.overallRating < 76) continue;
    const attemptKey = `${player.playerId}:${String(state.seasonYear)}`;
    if (runtime.attemptedTradeBySeason.has(attemptKey)) continue;
    const blocks = runtime.formalBlocks.get(player.playerId) ?? 0;
    const deadlineImminent = completed > 0 && deadlineSlot - completed <= 10;
    if (blocks < 2 && !deadlineImminent) continue;
    runtime.attemptedTradeBySeason.add(attemptKey);
    const fromTeamId = player.teamId;
    const candidate: _MarketCandidate = {
      sellerTeamId: player.teamId,
      playerId: player.playerId as PlayerId,
      assetId: null,
      kind: 'star-demand',
    };
    const found = _findProposalForCandidate(state, candidate, createRng(`franchise-lab-demand:${state.runSeed}:${state.seasonYear}:${slot}:${player.playerId}`), {
      allowThreeTeam: true,
    });
    if (found === null) {
      const event: MoraleTradeEvent = {
        playerId: player.playerId,
        displayName: player.displayName,
        fromTeamId,
        seasonYear: state.seasonYear,
        outcome: 'no-taker',
        returnRatio: null,
        leverageLostOverallEquiv: null,
        note: 'Formal demand entered the real trade market; no framework met the discounted star-demand floor.',
        slot,
      };
      runtime.tradeEvents.push(event);
      attempts.push(event);
      continue;
    }
    const incoming = tradeIncomingValue(state, found.proposal, fromTeamId);
    const fairValue = Math.round(player.summaryRatings.overallRating) + (player.contract.yearsRemaining === 1 ? -6 : 0);
    const ratio = round1(incoming / Math.max(1, fairValue) * 100) / 100;
    const applied = _executeAiTrade(
      state,
      found.proposal,
      slot,
      _dealSummary(state, found.proposal, found.reason),
      { demandDriven: true },
    );
    if (!applied) {
      const event: MoraleTradeEvent = {
        playerId: player.playerId,
        displayName: player.displayName,
        fromTeamId,
        seasonYear: state.seasonYear,
        outcome: 'no-taker',
        returnRatio: ratio,
        leverageLostOverallEquiv: Math.max(0, fairValue - incoming),
        note: `Framework rejected by trade safeguards (${found.reason}).`,
        slot,
      };
      runtime.tradeEvents.push(event);
      attempts.push(event);
      continue;
    }
    runtime.moodByPlayer.set(player.playerId, 68);
    runtime.stageByPlayer.set(player.playerId, 'content');
    runtime.formalBlocks.set(player.playerId, 0);
    runtime.pressBlocks.set(player.playerId, 0);
    const event: MoraleTradeEvent = {
      playerId: player.playerId,
      displayName: player.displayName,
      fromTeamId,
      seasonYear: state.seasonYear,
      outcome: 'moved',
      returnRatio: ratio,
      leverageLostOverallEquiv: Math.max(0, fairValue - incoming),
      note: `Moved at ${String(Math.round(ratio * 100))}% of fair value — the demand discount is the leverage lost. ${found.reason}`,
      slot,
    };
    runtime.tradeEvents.push(event);
    attempts.push(event);
    movedEvents.push(event);
  }
  return { moved: movedEvents.length, attempts };
}

export function finalizeMoraleDemandAudit(
  state: HotSeatState,
  runtime: MoraleRuntimeState,
  slot: number | null,
): void {
  const teamByPlayer = new Map<string, string>(
    state.players.map((player) => [player.playerId, player.teamId]),
  );
  const movedPlayers = new Set(
    runtime.tradeEvents
      .filter((event) => event.outcome === 'moved')
      .map((event) => event.playerId),
  );
  for (const [playerId, firstTeam] of runtime.everFormalTeam) {
    if (movedPlayers.has(playerId)) continue;
    const currentTeam = teamByPlayer.get(playerId);
    const finalStage = runtime.stageByPlayer.get(playerId) ?? 'content';
    if (currentTeam !== undefined && currentTeam !== firstTeam) {
      movedPlayers.add(playerId);
    } else if (finalStage === 'formal-demand') {
      const player = state.players.find((entry) => entry.playerId === playerId);
      runtime.tradeEvents.push({
        playerId,
        displayName: player?.displayName ?? playerId,
        fromTeamId: firstTeam,
        seasonYear: state.seasonYear,
        outcome: 'still-demanding',
        returnRatio: null,
        leverageLostOverallEquiv: null,
        note: 'Formal demand never converted: no trade materialized and the stage never cooled.',
        slot,
      });
    }
  }
}

export function selectSpotlightPlayers(
  players: readonly HotSeatPlayer[],
  profiles: ReadonlyMap<string, HistoricalIdentityProfile>,
): HotSeatPlayer[] {
  const byOverall = [...players].sort(
    (a, b) =>
      b.summaryRatings.overallRating - a.summaryRatings.overallRating ||
      compareIds(a.playerId, b.playerId),
  );
  const priority: readonly HistoricalArchetype[] = [
    'ironman-floor-raiser',
    'fiery-alpha',
    'quiet-craft-vet',
    'fragile-high-ceiling',
    'late-blooming-craft',
    'volatile-spark',
  ];
  const selected = new Map<string, HotSeatPlayer>();
  for (const archetype of priority) {
    const best = byOverall.find(
      (player) =>
        profiles.get(player.playerId)?.archetype === archetype &&
        player.summaryRatings.overallRating >= 82 &&
        !selected.has(player.playerId),
    );
    if (best !== undefined) selected.set(best.playerId, best);
    if (selected.size >= 8) break;
  }
  for (const player of byOverall) {
    if (selected.size >= 8) break;
    if (player.summaryRatings.overallRating >= 84) selected.set(player.playerId, player);
  }
  if (selected.size < 6) {
    for (const player of byOverall) {
      if (selected.size >= 6) break;
      selected.set(player.playerId, player);
    }
  }
  return [...selected.values()].sort(
    (a, b) =>
      b.summaryRatings.overallRating - a.summaryRatings.overallRating ||
      compareIds(a.playerId, b.playerId),
  );
}
