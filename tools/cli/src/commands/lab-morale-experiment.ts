import { z } from 'zod';
import {
  REQUIRED_RATING_KEYS,
  seedSchema,
  type HotSeatCommand,
  type HotSeatPlayer,
  type HotSeatState,
  type SimulationRatings,
  type SimulationTendencies,
} from '@hoop-rush/data-contracts';
import {
  applyHotSeatCommand,
  createEngineContext,
  evaluateHotSeatMorale,
  findTradeOffers,
  hotSeatTradeOffersForPlayer,
  toTradeLeagueIndex,
  type HotSeatCommandEnvironment,
  type PlayerMoraleAssessment,
} from '@hoop-rush/engine';
import { parseCount, UsageError } from '../args.ts';
import { makeReport, type CliReport } from '../report.ts';
import { resolveEraProfile } from './data-loader.ts';
import { buildInitialHotSeatLeague, resolveHotSeatSeed } from './lab-hot-seat.ts';
import {
  careerFactsByPlayer,
  deriveHistoricalIdentity,
  historicalArchetypeLabel,
  historicalGrowthCurveLabel,
  historicalSchemaIdentityFor,
  type HistoricalIdentityProfile,
} from './lab-morale-identities.ts';

/**
 * TEMPORARY headless A/B experiment (lab only — no UI, no persistence,
 * no shipped-default changes).
 *
 * Baseline arm = shipped behavior: morale is re-derived from scratch by
 * `evaluateHotSeatMorale`, star patience follows the shipped offseason
 * formula, catalog veterans carry no identity, and ratings/tendencies
 * are never nudged.
 *
 * Experimental arm clones the same seeded league and adds, in-memory only:
 *  - persisted per-player mood + per-team chemistry updated per 10-slot
 *    block with identity-driven inertia, mentor cushion, locker-room
 *    grenade amplification, and spotlight friction;
 *  - subtle on-court nudges (ratings/tendencies) computed from persisted
 *    mood, applied to the cloned state before each block's games and
 *    removed from the true ratings afterwards (injury wear survives);
 *  - a demand pipeline (grumbling -> role pushback -> press leak ->
 *    formal demand) driven by persisted mood + synced patience. Formal
 *    demands pull patience into the shipped trade-demand band the AI
 *    market scans (user-team demands execute through the shipped trade
 *    command at a discounted floor; AI-team demands enter the shipped
 *    star-demand market and their outcomes are tracked block by block);
 *  - derived historical identities injected into the shipped identity
 *    schema slot so real progression/health code consumes them.
 */

const LAB_NOW_ISO = '2026-01-01T00:00:00.000Z';
const BLOCK_SLOTS = 10;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}
function round1(value: number): number {
  return Math.round(value * 10) / 10;
}
function compareIds(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

// ---------------------------------------------------------------------------
// Persisted mood primitives (pure, exported for tests)
// ---------------------------------------------------------------------------

export type DemandStage =
  'content' | 'grumbling' | 'role-pushback' | 'press-leak' | 'formal-demand';

export const DEMAND_STAGE_ORDER: readonly DemandStage[] = [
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

/**
 * Subtle on-court teeth. Ratings move at most ~3 points and tendencies by
 * single digits, so vibes can bend a night but not out-talent a superteam.
 */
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

  // Effort/composure channel (both directions, capped low — defensive
  // ratings are the most sensitive lever in the possession sim).
  addRating('defensiveIq', clamp(moodDelta * 0.03 + chemDelta * 0.02, -1.8, 1.5));
  addRating('perimeterDefense', clamp(moodDelta * 0.028, -1.8, 1.2));
  addRating('interiorDefense', clamp(moodDelta * 0.028, -1.8, 1.2));
  addRating('steal', clamp(moodDelta * 0.02, -1.2, 0.8));

  if (input.mood < 48) {
    // Disgruntled hero-ball: more iso/shot hunger, worse decisions, and a
    // small composure tax so forced shots actually cost efficiency.
    const unhappy = (48 - input.mood) / 48;
    addTendency('isolationRate', unhappy * 14);
    addTendency('shotRate', unhappy * 8);
    addTendency('usageRate', unhappy * 6);
    addTendency('passRate', -unhappy * 10);
    addTendency('turnoverRate', unhappy * 7);
    addTendency('longMidFrequency', unhappy * 8);
    addTendency('rimFrequency', -unhappy * 5);
    addRating('offensiveIq', -unhappy * 7);
    addRating('passing', -unhappy * 3);
    addRating('ballHandling', -unhappy * 4);
    // Rushed pull-ups: shot comfort, not talent, dips with the mood.
    addRating('midrange', -unhappy * 4);
    addRating('threePoint', -unhappy * 3);
  }
  if (input.mood >= 68) {
    // Locked-in: crisper decisions and ball movement.
    const locked = (input.mood - 68) / 32;
    addTendency('passRate', 3 + locked * 5);
    addTendency('spotUpRate', 2 + locked * 4);
    addTendency('turnoverRate', -3);
    addRating('ballHandling', 1);
    addRating('offensiveIq', 1 + locked * 2);
  }
  if (input.mood >= 65 && input.profile !== undefined) {
    // Poised players steadier still in good spirits; volatile ones less so.
    addRating('offensiveIq', (input.profile.clutchPoiseScore - 60) * 0.03);
  }
  if (input.chemistry >= 68) {
    // Off-ball shooting comfort in a connected offense.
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
  /** A 29+ teammate with mentor aura >= 55 is on this roster. */
  readonly hasMentor: boolean;
  readonly mentorAura: number;
  /** A high-volatility/high-ego teammate can amplify a slide. */
  readonly hasGrenade: boolean;
  /** Two+ spotlight players are sharing heavy minutes on this team. */
  readonly spotlightFriction: boolean;
  /**
   * Consecutive team blocks below .400 (including this one). Persisted
   * mood ratchets down over a sustained slide even when the derived
   * anchor — which mostly measures role satisfaction — stays mid-50s.
   */
  readonly losingBlocks?: number;
}

/** One persisted-state step toward the derived anchor, identity-shaped. */
export function nextPersistedMood(current: number, input: PersistedMoodBlockInput): number {
  let target = input.derivedMorale;
  const profile = input.profile;
  if (profile !== undefined) {
    target += (profile.workEthicScore - 60) * 0.05;
  }
  const losingPressure = clamp((0.5 - input.blockWinPct) * 2, -1, 1);
  if (input.hasMentor && input.mentorAura >= 50) {
    // LosingPressure > 0 on a slide: mentors cushion the drop.
    target += losingPressure * (input.mentorAura - 50) * 0.09;
  }
  if (input.hasGrenade) {
    target -= losingPressure * 3;
  }
  if (input.spotlightFriction) {
    target -= input.blockWinPct < 0.5 ? 6 : 2;
  }
  const losingBlocks = input.losingBlocks ?? 0;
  if (losingBlocks >= 2) {
    const ego = profile?.egoScore ?? 50;
    const perBlock = ego >= 62 ? 2.0 : 0.8;
    const cap = ego >= 62 ? 8 : 4;
    target -= Math.min(cap, (losingBlocks - 1) * perBlock);
  }
  const volatility = profile?.volatilityScore ?? 50;
  const amplitude = 0.8 + volatility / 125;
  target = 60 + (target - 60) * amplitude;
  const rate = clamp(0.28 + (volatility / 100) * 0.25, 0.25, 0.55);
  let mood = current + (target - current) * rate;
  if (input.blockWinPct >= 0.6) mood += 3.5;
  return clamp(round1(mood), 2, 98);
}

function severityOfStage(stage: DemandStage): number {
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

/**
 * Escalation with hysteresis: stages climb as soon as thresholds trip,
 * but de-escalate one step per block unless the player is genuinely happy.
 */
export function nextDemandStage(input: {
  readonly previous: DemandStage;
  readonly mood: number;
  readonly patience: number;
  readonly shortMinutesBlocks: number;
  readonly pressLeakBlocks: number;
}): DemandStage {
  let candidate = Math.max(severityOfMood(input.mood), severityOfPatience(input.patience));
  if (input.shortMinutesBlocks >= 2 && input.mood < 50) {
    candidate = Math.max(candidate, 2);
  }
  const formalUnlocked =
    (input.mood < 32 && input.patience < 35) || (input.pressLeakBlocks >= 2 && input.mood < 36);
  if (candidate === 4 && !formalUnlocked) {
    candidate = 3;
  }
  // A press leak that stays unresolved for multiple blocks escalates to a
  // formal demand even before mood/patience hit the deepest thresholds.
  if (candidate === 3 && input.pressLeakBlocks >= 2 && input.mood < 36) {
    candidate = 4;
  }
  const previous = severityOfStage(input.previous);
  let next = candidate;
  if (candidate < previous) {
    next = input.mood >= 68 ? 0 : previous - 1;
  }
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
// Rating snapshot / nudge application discipline
// ---------------------------------------------------------------------------

interface RatingSnapshot {
  readonly ratings: SimulationRatings;
  readonly tendencies: SimulationTendencies;
}

type BaseMap = Map<string, RatingSnapshot>;
type AppliedDelta = Map<
  string,
  {
    readonly ratings: Partial<SimulationRatings>;
    readonly tendencies: Partial<SimulationTendencies>;
  }
>;

function snapshotBase(state: HotSeatState): BaseMap {
  const base: BaseMap = new Map();
  for (const player of state.players) {
    base.set(player.playerId, {
      ratings: { ...player.detailedRatings },
      tendencies: { ...player.tendencies },
    });
  }
  return base;
}

/**
 * Remove a previously applied nudge from whatever the current ratings
 * are (so genuine in-block mutations like injury wear survive), write
 * the true base back into the state, and return the refreshed base map.
 */
function restoreBaseFromDelta(state: HotSeatState, applied: AppliedDelta): BaseMap {
  const base: BaseMap = new Map();
  for (const player of state.players) {
    const delta = applied.get(player.playerId);
    const ratings: Record<string, number> = { ...player.detailedRatings };
    const tendencies: Record<string, number> = { ...player.tendencies };
    if (delta !== undefined) {
      for (const key of REQUIRED_RATING_KEYS) {
        const shift = delta.ratings[key] ?? 0;
        if (shift !== 0) {
          ratings[key] = clamp(Math.round((ratings[key] ?? 0) - shift), 0, 100);
        }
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

function applyNudges(
  state: HotSeatState,
  base: BaseMap,
  nudges: Map<string, MoodNudge>,
): AppliedDelta {
  const applied: AppliedDelta = new Map();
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
    if (Object.keys(ratingDelta).length === 0 && Object.keys(tendencyDelta).length === 0) {
      continue;
    }
    player.detailedRatings = ratings as SimulationRatings;
    player.tendencies = tendencies as SimulationTendencies;
    applied.set(player.playerId, {
      ratings: ratingDelta as Partial<SimulationRatings>,
      tendencies: tendencyDelta as Partial<SimulationTendencies>,
    });
  }
  return applied;
}

// ---------------------------------------------------------------------------
// Audit tracking
// ---------------------------------------------------------------------------

interface TradeAuditEvent {
  readonly playerId: string;
  readonly displayName: string;
  readonly fromTeamId: string;
  readonly seasonYear: number;
  outcome: 'moved' | 'no-taker' | 'cooled-down' | 'still-demanding';
  readonly returnRatio: number | null;
  readonly leverageLostOverallEquiv: number | null;
  note: string;
}

interface MoodAudit {
  swingsTotal: number;
  swingSamples: number;
  meltdowns: number;
  comebacks: number;
  formalEntries: number;
  cooledDown: number;
  readonly meltdownActive: Set<string>;
  readonly previousMood: Map<string, number>;
  readonly previousStage: Map<string, DemandStage>;
  readonly troughByPlayer: Map<string, number>;
  readonly everFormalTeam: Map<string, string>;
  readonly tradeEvents: TradeAuditEvent[];
}

function createMoodAudit(): MoodAudit {
  return {
    swingsTotal: 0,
    swingSamples: 0,
    meltdowns: 0,
    comebacks: 0,
    formalEntries: 0,
    cooledDown: 0,
    meltdownActive: new Set(),
    previousMood: new Map(),
    previousStage: new Map(),
    troughByPlayer: new Map(),
    everFormalTeam: new Map(),
    tradeEvents: [],
  };
}

function recordMoodObservation(
  audit: MoodAudit,
  playerId: string,
  mood: number,
  stage: DemandStage,
  teamId: string,
): void {
  const previous = audit.previousMood.get(playerId);
  if (previous !== undefined) {
    audit.swingsTotal += Math.abs(mood - previous);
    audit.swingSamples += 1;
    if (previous >= 50 && mood < 30) {
      audit.meltdowns += 1;
      audit.meltdownActive.add(playerId);
    }
  }
  if (mood < 35) audit.meltdownActive.add(playerId);
  if (audit.meltdownActive.has(playerId) && mood >= 60) {
    audit.comebacks += 1;
    audit.meltdownActive.delete(playerId);
  }
  audit.troughByPlayer.set(playerId, Math.min(audit.troughByPlayer.get(playerId) ?? mood, mood));
  const previousStage = audit.previousStage.get(playerId) ?? 'content';
  if (stage === 'formal-demand' && previousStage !== 'formal-demand') {
    audit.formalEntries += 1;
    if (!audit.everFormalTeam.has(playerId)) {
      audit.everFormalTeam.set(playerId, teamId);
    }
  }
  if (
    previousStage === 'formal-demand' &&
    stage !== 'formal-demand' &&
    audit.everFormalTeam.has(playerId)
  ) {
    audit.cooledDown += 1;
  }
  audit.previousMood.set(playerId, mood);
  audit.previousStage.set(playerId, stage);
}

interface PlayerSeasonSnapshot {
  readonly seasonYear: number;
  readonly teamId: string;
  readonly overall: number;
  readonly age: number;
  readonly mood: number;
  readonly stage: DemandStage;
  readonly gamesPlayed: number;
  readonly minutesPerGame: number;
  readonly pointsPerGame: number;
}

interface ArmSeasonResult {
  readonly seasonKey: string;
  readonly championTeamId: string | null;
  readonly standings: readonly {
    readonly teamId: string;
    readonly wins: number;
    readonly losses: number;
  }[];
}

interface ArmRunResult {
  readonly arm: 'baseline' | 'experimental';
  readonly state: HotSeatState;
  readonly seasonsCompleted: number;
  readonly endedFired: boolean;
  readonly seasons: readonly ArmSeasonResult[];
  readonly auditSummary: {
    readonly meanSwing: number;
    readonly meltdowns: number;
    readonly comebacks: number;
    readonly formalDemands: number;
    readonly cooledDown: number;
    readonly moved: number;
    readonly stuck: readonly string[];
    readonly tradeEvents: readonly TradeAuditEvent[];
  };
  readonly snapshotsByPlayer: ReadonlyMap<string, readonly PlayerSeasonSnapshot[]>;
  readonly finalMoodByPlayer: ReadonlyMap<string, number>;
  readonly finalStageByPlayer: ReadonlyMap<string, DemandStage>;
  readonly profiles: ReadonlyMap<string, HistoricalIdentityProfile>;
}

// ---------------------------------------------------------------------------
// Arm runner
// ---------------------------------------------------------------------------

interface ArmRunnerOptions {
  readonly initialState: HotSeatState;
  readonly env: HotSeatCommandEnvironment;
  readonly experimental: boolean;
  readonly seasons: number;
  readonly profiles: ReadonlyMap<string, HistoricalIdentityProfile>;
  readonly deriveProfile: (player: HotSeatPlayer) => HistoricalIdentityProfile;
}

function rosterOf(state: HotSeatState, teamId: string): HotSeatPlayer[] {
  return state.players
    .filter((player) => player.teamId === teamId)
    .sort((left, right) => compareIds(left.playerId, right.playerId));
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

function tradeIncomingValue(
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
    state.players.map((p) => [p.playerId, p.summaryRatings.overallRating]),
  );
  const assetById = new Map(state.draftAssets.map((a) => [a.pickId, a]));
  let value = 0;
  const incomingPlayers: number[] = [];
  for (const side of proposal.sides) {
    if (side.teamId === fromTeamId) continue;
    for (const playerId of side.playerIds) {
      incomingPlayers.push(overallById.get(playerId) ?? 0);
    }
    for (const assetId of side.assetIds) {
      const asset = assetById.get(assetId);
      if (asset === undefined) continue;
      value += asset.kind === 'swap' ? 9 : asset.round === 1 ? 15 : 6;
    }
  }
  // Diminishing returns on multi-player hauls: three rotation players do
  // not equal three times a star. Weights keep the ratio honest.
  const weights = [1, 0.55, 0.35];
  incomingPlayers
    .sort((a, b) => b - a)
    .forEach((overall, index) => {
      value += overall * (weights[index] ?? 0.2);
    });
  return Math.round(value * 10) / 10;
}

function runArm(options: ArmRunnerOptions): ArmRunResult {
  const { env, experimental, seasons, deriveProfile } = options;
  let state: HotSeatState = structuredClone(options.initialState);
  const profiles = new Map(options.profiles);

  const ensureProfile = (player: HotSeatPlayer): HistoricalIdentityProfile | undefined => {
    if (!experimental) return undefined;
    const existing = profiles.get(player.playerId);
    if (existing !== undefined) return existing;
    const derived = deriveProfile(player);
    profiles.set(player.playerId, derived);
    return derived;
  };

  if (experimental) {
    for (const player of state.players) {
      const profile = ensureProfile(player);
      if (profile !== undefined) {
        player.identity = historicalSchemaIdentityFor(profile, player);
      }
    }
  }

  const audit = createMoodAudit();
  const moodByPlayer = new Map<string, number>();
  const derivedMoodByPlayer = new Map<string, number>();
  const stageByPlayer = new Map<string, DemandStage>();
  const shortBlocks = new Map<string, number>();
  const pressBlocks = new Map<string, number>();
  const formalBlocks = new Map<string, number>();
  const below35Blocks = new Map<string, number>();
  const chemByTeam = new Map<string, number>();
  const losingBlocksByTeam = new Map<string, number>();
  const attemptedTradeBySeason = new Set<string>();
  const snapshotsByPlayer = new Map<string, PlayerSeasonSnapshot[]>();
  for (const player of state.players) {
    moodByPlayer.set(player.playerId, 62);
    stageByPlayer.set(player.playerId, 'content');
  }
  for (const team of state.teams) chemByTeam.set(team.teamId, 62);

  let base = snapshotBase(state);
  let applied: AppliedDelta = new Map();
  let commandCounter = 0;

  type CommandDraft =
    | { type: 'advance-hot-seat-regular'; slots: number }
    | { type: 'advance-hot-seat-playoffs' }
    | { type: 'run-hot-seat-draft' }
    | { type: 'advance-hot-seat-offseason' }
    | { type: 'advance-hot-seat-progression' }
    | { type: 'advance-hot-seat-next-season' }
    | {
        type: 'execute-hot-seat-trade';
        proposal: Extract<HotSeatCommand, { type: 'execute-hot-seat-trade' }>['proposal'];
      };

  const runCommand = (command: CommandDraft): void => {
    commandCounter += 1;
    const fullCommand = {
      ...command,
      commandId: `cmd-${String(commandCounter).padStart(4, '0')}`,
      runId: state.runId,
      expectedRevision: state.revision,
    };
    const outcome = applyHotSeatCommand(
      state,
      fullCommand as Parameters<typeof applyHotSeatCommand>[1],
      env,
    );
    if (outcome.result.status !== 'accepted') {
      throw new Error(
        `morale experiment (${experimental ? 'experimental' : 'baseline'}): command ${command.type} rejected (${outcome.result.rejection?.code ?? 'unknown'}): ${outcome.result.rejection?.message ?? 'no message'}`,
      );
    }
    state = outcome.state;
  };

  const syncNewPlayers = (): void => {
    for (const player of state.players) {
      if (!moodByPlayer.has(player.playerId)) {
        moodByPlayer.set(player.playerId, 62);
        stageByPlayer.set(player.playerId, 'content');
      }
      if (experimental && player.identity === undefined) {
        const profile = ensureProfile(player);
        if (profile !== undefined) {
          player.identity = historicalSchemaIdentityFor(profile, player);
        }
      }
    }
    for (const team of state.teams) {
      if (!chemByTeam.has(team.teamId)) chemByTeam.set(team.teamId, 62);
    }
  };

  const buildNudges = (): Map<string, MoodNudge> => {
    const nudges = new Map<string, MoodNudge>();
    for (const player of state.players) {
      const profile = profiles.get(player.playerId);
      nudges.set(
        player.playerId,
        moodNudgeFor({
          mood: moodByPlayer.get(player.playerId) ?? 62,
          chemistry: chemByTeam.get(player.teamId) ?? 62,
          ...(profile === undefined ? {} : { profile }),
        }),
      );
    }
    return nudges;
  };

  const attemptDemandTrades = (): void => {
    if (!experimental) return;
    const deadlineSlot = state.header.tradeDeadlineSlot;
    const completed = state.season.completedRegularSlots;
    // Resolve earlier market entries: the shipped AI market may have
    // moved the player since entry, or the demand may have cooled.
    for (const event of audit.tradeEvents) {
      if (event.outcome !== 'no-taker') continue;
      const current = state.players.find((entry) => entry.playerId === event.playerId);
      if (current !== undefined && current.teamId !== event.fromTeamId) {
        event.outcome = 'moved';
        event.note += ` Shipped AI market moved him to ${current.teamId}.`;
      } else if (
        event.seasonYear === state.seasonYear &&
        completed > deadlineSlot &&
        (stageByPlayer.get(event.playerId) ?? 'content') !== 'formal-demand'
      ) {
        event.outcome = 'cooled-down';
        event.note += ' Cooled down after the deadline without a deal.';
      }
    }
    for (const player of [...state.players].sort((a, b) => compareIds(a.playerId, b.playerId))) {
      if (stageByPlayer.get(player.playerId) !== 'formal-demand') continue;
      if (player.summaryRatings.overallRating < 78) continue;
      const attemptKey = `${player.playerId}:${String(state.seasonYear)}`;
      if (attemptedTradeBySeason.has(attemptKey)) continue;
      const blocks = formalBlocks.get(player.playerId) ?? 0;
      const deadlineImminent = completed > 0 && deadlineSlot - completed <= BLOCK_SLOTS;
      if (blocks < 2 && !deadlineImminent) continue;
      attemptedTradeBySeason.add(attemptKey);

      const offers =
        player.teamId === state.userTeamId
          ? hotSeatTradeOffersForPlayer(state, player.playerId)
          : [];
      const overall = Math.round(player.summaryRatings.overallRating);
      const contractAdj =
        player.contract.yearsRemaining >= 3 ? 3 : player.contract.yearsRemaining === 1 ? -6 : 0;
      const fairValue = overall + contractAdj;
      if (player.teamId !== state.userTeamId) {
        // AI-team demands enter the shipped star-demand market: patience
        // is synced into the trade-demand band (see updateAfterBlock), and
        // the shipped AI GM finds/executes hauls itself. The lab only
        // measures the entry-time market with the lower-level finder.
        let bestRatio: number | null = null;
        let bestIncoming = 0;
        try {
          const finderOffers = findTradeOffers(
            toTradeLeagueIndex(state),
            { kind: 'player', teamId: player.teamId, playerId: player.playerId },
            { maxOffers: 5 },
          );
          for (const offer of finderOffers) {
            const incoming = tradeIncomingValue(state, offer.proposal, player.teamId);
            const ratio = incoming / Math.max(1, fairValue);
            if (bestRatio === null || ratio > bestRatio) {
              bestRatio = ratio;
              bestIncoming = incoming;
            }
          }
        } catch {
          bestRatio = null;
        }
        audit.tradeEvents.push({
          playerId: player.playerId,
          displayName: player.displayName,
          fromTeamId: player.teamId,
          seasonYear: state.seasonYear,
          outcome: 'no-taker',
          returnRatio: bestRatio === null ? null : round1(bestRatio * 100) / 100,
          leverageLostOverallEquiv:
            bestRatio === null ? null : Math.max(0, fairValue - bestIncoming),
          note:
            bestRatio === null
              ? 'Entered shipped AI star-demand market; finder surfaced no offers at entry. Outcome tracked in later blocks.'
              : `Entered shipped AI star-demand market (best finder return ${String(Math.round(bestRatio * 100))}% of fair value at entry). Outcome tracked in later blocks.`,
        });
        continue;
      }
      let best: {
        proposal: (typeof offers)[number]['proposal'];
        incoming: number;
        ratio: number;
      } | null = null;
      for (const offer of offers) {
        const incoming = tradeIncomingValue(state, offer.proposal, player.teamId);
        const ratio = incoming / Math.max(1, fairValue);
        if (ratio < 0.8) continue;
        if (best === null || ratio > best.ratio) {
          best = { proposal: offer.proposal, incoming, ratio };
        }
      }
      if (best === null) {
        audit.tradeEvents.push({
          playerId: player.playerId,
          displayName: player.displayName,
          fromTeamId: player.teamId,
          seasonYear: state.seasonYear,
          outcome: offers.length === 0 ? 'no-taker' : 'no-taker',
          returnRatio: null,
          leverageLostOverallEquiv: null,
          note:
            offers.length === 0
              ? 'Formal demand entered the market; no partner offers at/above the discounted floor (80% of fair value).'
              : 'Formal demand entered the market; every offer fell below the discounted floor (80% of fair value).',
        });
        continue;
      }
      const fromTeamId = player.teamId;
      commandCounter += 1;
      const outcome = applyHotSeatCommand(
        state,
        {
          type: 'execute-hot-seat-trade',
          commandId: `cmd-${String(commandCounter).padStart(4, '0')}`,
          runId: state.runId,
          expectedRevision: state.revision,
          proposal: best.proposal,
        } as Parameters<typeof applyHotSeatCommand>[1],
        env,
      );
      if (outcome.result.status !== 'accepted') {
        audit.tradeEvents.push({
          playerId: player.playerId,
          displayName: player.displayName,
          fromTeamId,
          seasonYear: state.seasonYear,
          outcome: 'no-taker',
          returnRatio: round1(best.ratio * 100) / 100,
          leverageLostOverallEquiv: Math.max(0, fairValue - best.incoming),
          note: `Chosen market deal was rejected by the trade command (${outcome.result.rejection?.message ?? 'unknown'}).`,
        });
        continue;
      }
      state = outcome.state;
      base = snapshotBase(state);
      audit.tradeEvents.push({
        playerId: player.playerId,
        displayName: player.displayName,
        fromTeamId,
        seasonYear: state.seasonYear,
        outcome: 'moved',
        returnRatio: round1(best.ratio * 100) / 100,
        leverageLostOverallEquiv: Math.max(0, fairValue - best.incoming),
        note: `Moved at ${String(Math.round(best.ratio * 100))}% of fair value — the demand discount is the leverage lost.`,
      });
      moodByPlayer.set(player.playerId, 68);
      stageByPlayer.set(player.playerId, 'content');
      formalBlocks.set(player.playerId, 0);
      pressBlocks.set(player.playerId, 0);
    }
  };

  const captureSeasonSnapshot = (): void => {
    const statsByPlayer = new Map(state.season.playerStats.map((row) => [row.playerId, row]));
    for (const team of state.teams) {
      const board = evaluateHotSeatMorale(state, team.teamId);
      const derivedByPlayer = new Map(board.players.map((p) => [p.playerId, p]));
      for (const player of rosterOf(state, team.teamId)) {
        const row = statsByPlayer.get(player.playerId);
        const games = row?.gamesPlayed ?? 0;
        const derived = derivedByPlayer.get(player.playerId);
        const snapshot: PlayerSeasonSnapshot = {
          seasonYear: state.seasonYear,
          teamId: team.teamId,
          overall: Math.round(player.summaryRatings.overallRating),
          age: player.age,
          mood: experimental ? (moodByPlayer.get(player.playerId) ?? 62) : (derived?.morale ?? 62),
          stage: stageByPlayer.get(player.playerId) ?? 'content',
          gamesPlayed: games,
          minutesPerGame: games > 0 && row !== undefined ? round1(row.seconds / 60 / games) : 0,
          pointsPerGame: games > 0 && row !== undefined ? round1(row.points / games) : 0,
        };
        const list = snapshotsByPlayer.get(player.playerId) ?? [];
        list.push(snapshot);
        snapshotsByPlayer.set(player.playerId, list);
      }
    }
  };

  const updateAfterBlock = (blockGames: HotSeatState['season']['games']): void => {
    const records = blockTeamRecords(blockGames);
    for (const team of state.teams) {
      const roster = rosterOf(state, team.teamId);
      const board = evaluateHotSeatMorale(state, team.teamId);
      const derivedByPlayer = new Map<string, PlayerMoraleAssessment>(
        board.players.map((p) => [p.playerId, p]),
      );
      const record = records.get(team.teamId) ?? { wins: 0, losses: 0 };
      const blockTotal = record.wins + record.losses;
      const blockWinPct = blockTotal === 0 ? 0.5 : record.wins / blockTotal;
      const losingBlocks = blockWinPct < 0.4 ? (losingBlocksByTeam.get(team.teamId) ?? 0) + 1 : 0;
      losingBlocksByTeam.set(team.teamId, losingBlocks);

      // Identity-derived locker-room roles for this roster.
      let mentorAura = 0;
      let hasMentor = false;
      let hasGrenade = false;
      const profilesOfRoster = roster
        .map((p) => profiles.get(p.playerId))
        .filter((p): p is HistoricalIdentityProfile => p !== undefined);
      for (const profile of profilesOfRoster) {
        const owner = roster.find((p) => p.playerId === profile.playerId);
        if (owner !== undefined && owner.age >= 29) {
          mentorAura = Math.max(mentorAura, profile.mentorAuraScore);
          if (profile.mentorAuraScore >= 55) hasMentor = true;
        }
        if (profile.volatilityScore >= 70 && profile.egoScore >= 60) hasGrenade = true;
      }

      for (const player of roster) {
        const derived = derivedByPlayer.get(player.playerId);
        if (derived === undefined) continue;
        const profile = profiles.get(player.playerId);
        const minutesRatio = derived.minutesRatio;
        if (minutesRatio < 0.65) {
          shortBlocks.set(player.playerId, (shortBlocks.get(player.playerId) ?? 0) + 1);
        } else {
          shortBlocks.set(player.playerId, 0);
        }

        let mood: number;
        if (experimental) {
          const spotlightPeers = roster.filter((peer) => {
            const peerProfile = profiles.get(peer.playerId);
            const spotlight = (peerProfile?.egoScore ?? 0) >= 65 || peer.tendencies.usageRate >= 27;
            return spotlight && (derivedByPlayer.get(peer.playerId)?.actualMinutes ?? 0) >= 22;
          }).length;
          const isSpotlight = (profile?.egoScore ?? 0) >= 65 || player.tendencies.usageRate >= 27;
          mood = nextPersistedMood(moodByPlayer.get(player.playerId) ?? 62, {
            derivedMorale: derived.morale,
            blockWinPct,
            ...(profile === undefined ? {} : { profile }),
            hasMentor,
            mentorAura,
            hasGrenade,
            spotlightFriction: isSpotlight && spotlightPeers >= 2,
            losingBlocks,
          });
          moodByPlayer.set(player.playerId, mood);
          derivedMoodByPlayer.set(player.playerId, derived.morale);
        } else {
          mood = derived.morale;
          derivedMoodByPlayer.set(player.playerId, mood);
        }

        const press = pressBlocks.get(player.playerId) ?? 0;
        const stage = nextDemandStage({
          previous: stageByPlayer.get(player.playerId) ?? 'content',
          mood,
          patience: player.starPatience,
          shortMinutesBlocks: shortBlocks.get(player.playerId) ?? 0,
          pressLeakBlocks: press,
        });
        stageByPlayer.set(player.playerId, stage);
        if (stage === 'press-leak') pressBlocks.set(player.playerId, press + 1);
        else if (severityOfStage(stage) < 3) pressBlocks.set(player.playerId, 0);
        if (stage === 'formal-demand') {
          formalBlocks.set(player.playerId, (formalBlocks.get(player.playerId) ?? 0) + 1);
        } else {
          formalBlocks.set(player.playerId, 0);
        }
        if (mood < 35) {
          below35Blocks.set(player.playerId, (below35Blocks.get(player.playerId) ?? 0) + 1);
        } else {
          below35Blocks.set(player.playerId, 0);
        }

        recordMoodObservation(audit, player.playerId, mood, stage, team.teamId);

        if (experimental && player.summaryRatings.overallRating >= 74) {
          const syncedTarget = clamp(
            Math.round(8 + mood * 0.78 + (derived.winPct - 0.5) * 10),
            0,
            100,
          );
          // Formal demands must actually enter the shipped patience band
          // the AI market scans, not just the lab's stage map.
          const patienceTarget =
            stage === 'formal-demand' ? Math.min(syncedTarget, 22) : syncedTarget;
          player.starPatience = Math.round(
            player.starPatience + (patienceTarget - player.starPatience) * 0.3,
          );
        }
      }

      if (experimental) {
        const anyFriction = profilesOfRoster.some((p) => p.egoScore >= 65);
        chemByTeam.set(
          team.teamId,
          nextTeamChemistry({
            current: chemByTeam.get(team.teamId) ?? 62,
            derivedTeammateChemistry: board.teammateChemistry,
            mentorAura,
            spotlightFriction: anyFriction && blockWinPct < 0.5,
            blockWinPct,
          }),
        );
      }
    }
  };

  let capturedForSeason: number | null = null;
  let guard = 0;
  while (state.history.length < seasons && state.status === 'active' && guard < 400) {
    guard += 1;
    syncNewPlayers();
    switch (state.phase) {
      case 'regular-season': {
        const gamesBefore = state.season.games.length;
        if (experimental) {
          applied = applyNudges(state, base, buildNudges());
        }
        const remaining = 82 - state.season.completedRegularSlots;
        runCommand({
          type: 'advance-hot-seat-regular',
          slots: Math.max(1, Math.min(BLOCK_SLOTS, remaining)),
        });
        if (experimental) {
          base = restoreBaseFromDelta(state, applied);
          applied = new Map();
        }
        const blockGames = state.season.games.slice(gamesBefore);
        if (blockGames.length > 0) {
          updateAfterBlock(blockGames);
          attemptDemandTrades();
        }
        break;
      }
      case 'playoffs':
        runCommand({ type: 'advance-hot-seat-playoffs' });
        break;
      case 'lottery-and-draft':
        if (capturedForSeason !== state.seasonYear) {
          captureSeasonSnapshot();
          capturedForSeason = state.seasonYear;
        }
        runCommand({ type: 'run-hot-seat-draft' });
        syncNewPlayers();
        break;
      case 'options-extensions-fa':
        runCommand({ type: 'advance-hot-seat-offseason' });
        break;
      case 'progression-and-retirements':
        runCommand({ type: 'advance-hot-seat-progression' });
        base = snapshotBase(state);
        syncNewPlayers();
        break;
      case 'next-season-setup':
        runCommand({ type: 'advance-hot-seat-next-season' });
        base = snapshotBase(state);
        syncNewPlayers();
        break;
    }
  }

  // Resolve cooled-down / still-demanding audit outcomes.
  const teamByPlayer = new Map<string, string>(state.players.map((p) => [p.playerId, p.teamId]));
  for (const event of audit.tradeEvents) {
    if (event.outcome !== 'no-taker') continue;
    const currentTeam = teamByPlayer.get(event.playerId);
    if (currentTeam !== undefined && currentTeam !== event.fromTeamId) {
      event.outcome = 'moved';
    } else {
      event.outcome =
        (stageByPlayer.get(event.playerId) ?? 'content') === 'formal-demand'
          ? 'still-demanding'
          : 'cooled-down';
    }
  }
  const movedPlayers = new Set(
    audit.tradeEvents.filter((e) => e.outcome === 'moved').map((e) => e.playerId),
  );
  for (const [playerId, firstTeam] of audit.everFormalTeam) {
    if (movedPlayers.has(playerId)) continue;
    if (audit.tradeEvents.some((e) => e.playerId === playerId)) continue;
    const currentTeam = teamByPlayer.get(playerId);
    const finalStage = stageByPlayer.get(playerId) ?? 'content';
    if (currentTeam !== undefined && currentTeam !== firstTeam) {
      movedPlayers.add(playerId);
    } else if (finalStage === 'formal-demand') {
      const player = state.players.find((p) => p.playerId === playerId);
      audit.tradeEvents.push({
        playerId,
        displayName: player?.displayName ?? playerId,
        fromTeamId: firstTeam,
        seasonYear: state.seasonYear,
        outcome: 'still-demanding',
        returnRatio: null,
        leverageLostOverallEquiv: null,
        note: 'Formal demand never converted: no trade happened and the stage never cooled.',
      });
    }
  }

  const stuck: string[] = [];
  for (const player of state.players) {
    const mood = experimental
      ? (moodByPlayer.get(player.playerId) ?? 62)
      : (derivedMoodByPlayer.get(player.playerId) ?? 62);
    const longLow = (below35Blocks.get(player.playerId) ?? 0) >= 6;
    if (mood < 30 || longLow) {
      stuck.push(
        `${player.displayName} (${player.teamId}) mood ${String(Math.round(mood))}, stage ${stageByPlayer.get(player.playerId) ?? 'content'}`,
      );
    }
  }

  const seasonsResult: ArmSeasonResult[] = state.history.map((archive) => ({
    seasonKey: archive.seasonKey,
    championTeamId: archive.championTeamId ?? null,
    standings: archive.standings.map((row) => ({
      teamId: row.teamId,
      wins: row.wins,
      losses: row.losses,
    })),
  }));

  return {
    arm: experimental ? 'experimental' : 'baseline',
    state,
    seasonsCompleted: state.history.length,
    endedFired: state.status === 'fired',
    seasons: seasonsResult,
    auditSummary: {
      meanSwing: audit.swingSamples === 0 ? 0 : round1(audit.swingsTotal / audit.swingSamples),
      meltdowns: audit.meltdowns,
      comebacks: audit.comebacks,
      formalDemands: audit.formalEntries,
      cooledDown: audit.cooledDown,
      moved: movedPlayers.size,
      stuck,
      tradeEvents: audit.tradeEvents.slice(0, 40),
    },
    snapshotsByPlayer,
    finalMoodByPlayer: experimental ? moodByPlayer : derivedMoodByPlayer,
    finalStageByPlayer: stageByPlayer,
    profiles,
  };
}

// ---------------------------------------------------------------------------
// Mood-shift probe (same player, forced moods, paired game seeds)
// ---------------------------------------------------------------------------

export interface MoodShiftRow {
  readonly condition: 'Ecstatic' | 'Neutral' | 'Furious';
  readonly mood: number;
  readonly games: number;
  readonly minutesPerGame: number;
  readonly pointsPer36: number;
  readonly trueShootingPct: number;
  readonly effectiveFgPct: number;
  readonly assistToTurnover: number | null;
  readonly usageSharePct: number;
  readonly threePointAttemptRatePct: number;
  readonly freeThrowRatePct: number;
  readonly teamWins: number;
  readonly teamLosses: number;
}

interface ProbeStats {
  games: number;
  seconds: number;
  points: number;
  assists: number;
  turnovers: number;
  fgm: number;
  fga: number;
  tpm: number;
  tpa: number;
  ftm: number;
  fta: number;
}

function runMoodProbe(input: {
  readonly initialState: HotSeatState;
  readonly env: HotSeatCommandEnvironment;
  readonly probeSlots: number;
}): { focal: HotSeatPlayer; rows: MoodShiftRow[] } {
  const focal = [...input.initialState.players].sort(
    (a, b) =>
      b.summaryRatings.overallRating - a.summaryRatings.overallRating ||
      compareIds(a.playerId, b.playerId),
  )[0];
  if (focal === undefined) throw new UsageError('morale experiment: initial league has no players');

  const conditions: { label: MoodShiftRow['condition']; mood: number }[] = [
    { label: 'Ecstatic', mood: 92 },
    { label: 'Neutral', mood: 60 },
    { label: 'Furious', mood: 12 },
  ];
  const rows: MoodShiftRow[] = [];

  for (const condition of conditions) {
    let state: HotSeatState = structuredClone(input.initialState);
    let base = snapshotBase(state);
    let applied: AppliedDelta = new Map();
    let counter = 0;
    const gamesBefore = state.season.games.length;
    let slotsPlayed = 0;
    while (slotsPlayed < input.probeSlots) {
      const slots = Math.min(BLOCK_SLOTS, input.probeSlots - slotsPlayed);
      const nudges = new Map<string, MoodNudge>([
        [focal.playerId, moodNudgeFor({ mood: condition.mood, chemistry: 60 })],
      ]);
      applied = applyNudges(state, base, nudges);
      counter += 1;
      const outcome = applyHotSeatCommand(
        state,
        {
          type: 'advance-hot-seat-regular',
          commandId: `cmd-${String(counter).padStart(4, '0')}`,
          runId: state.runId,
          expectedRevision: state.revision,
          slots,
        } as Parameters<typeof applyHotSeatCommand>[1],
        input.env,
      );
      if (outcome.result.status !== 'accepted') {
        throw new Error(
          `morale experiment probe: advance rejected (${outcome.result.rejection?.message ?? 'unknown'}`,
        );
      }
      state = outcome.state;
      base = restoreBaseFromDelta(state, applied);
      applied = new Map();
      slotsPlayed += slots;
    }

    const row = state.season.playerStats.find((entry) => entry.playerId === focal.playerId);
    const stats: ProbeStats = {
      games: row?.gamesPlayed ?? 0,
      seconds: row?.seconds ?? 0,
      points: row?.points ?? 0,
      assists: row?.assists ?? 0,
      turnovers: row?.turnovers ?? 0,
      fgm: row?.fgm ?? 0,
      fga: row?.fga ?? 0,
      tpm: row?.tpm ?? 0,
      tpa: row?.tpa ?? 0,
      ftm: row?.ftm ?? 0,
      fta: row?.fta ?? 0,
    };
    const teamRows = state.season.playerStats.filter(
      (entry) => entry.teamId === focal.teamId && entry.gamesPlayed > 0,
    );
    const ownLoad =
      stats.games === 0 ? 0 : (stats.fga + stats.fta * 0.44 + stats.turnovers) / stats.games;
    const teamLoad =
      teamRows.reduce(
        (sum, entry) =>
          sum + (entry.fga + entry.fta * 0.44 + entry.turnovers) / Math.max(1, entry.gamesPlayed),
        0,
      ) || 1;
    const probeGames = state.season.games.slice(gamesBefore);
    const records = blockTeamRecords(probeGames);
    const teamRecord = records.get(focal.teamId) ?? { wins: 0, losses: 0 };
    const minutes = stats.games === 0 ? 0 : stats.seconds / 60 / stats.games;
    rows.push({
      condition: condition.label,
      mood: condition.mood,
      games: stats.games,
      minutesPerGame: round1(minutes),
      pointsPer36: minutes === 0 ? 0 : round1(stats.points / (minutes / 36) / stats.games),
      trueShootingPct:
        stats.fga + stats.fta * 0.44 === 0
          ? 0
          : round1((stats.points / (2 * (stats.fga + stats.fta * 0.44))) * 1000) / 10,
      effectiveFgPct:
        stats.fga === 0 ? 0 : round1(((stats.fgm + 0.5 * stats.tpm) / stats.fga) * 1000) / 10,
      assistToTurnover:
        stats.turnovers === 0 ? null : round1((stats.assists / stats.turnovers) * 100) / 100,
      usageSharePct: round1((ownLoad / teamLoad) * 1000) / 10,
      threePointAttemptRatePct: stats.fga === 0 ? 0 : round1((stats.tpa / stats.fga) * 1000) / 10,
      freeThrowRatePct: stats.fga === 0 ? 0 : round1((stats.fta / stats.fga) * 1000) / 10,
      teamWins: teamRecord.wins,
      teamLosses: teamRecord.losses,
    });
  }
  return { focal, rows };
}

// ---------------------------------------------------------------------------
// Spotlight + guardrail
// ---------------------------------------------------------------------------

const SPOTLIGHT_ARCHETYPE_PRIORITY = [
  'ironman-floor-raiser',
  'fiery-alpha',
  'quiet-craft-vet',
  'fragile-high-ceiling',
  'late-blooming-craft',
  'volatile-spark',
] as const;

export function selectSpotlightPlayers(
  players: readonly HotSeatPlayer[],
  profiles: ReadonlyMap<string, HistoricalIdentityProfile>,
): HotSeatPlayer[] {
  const byOverall = [...players].sort(
    (a, b) =>
      b.summaryRatings.overallRating - a.summaryRatings.overallRating ||
      compareIds(a.playerId, b.playerId),
  );
  const selected = new Map<string, HotSeatPlayer>();
  for (const archetype of SPOTLIGHT_ARCHETYPE_PRIORITY) {
    const best = byOverall.find(
      (p) =>
        profiles.get(p.playerId)?.archetype === archetype &&
        p.summaryRatings.overallRating >= 82 &&
        !selected.has(p.playerId),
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

interface SpotlightRow {
  readonly playerId: string;
  readonly displayName: string;
  readonly archetype: string;
  readonly growthCurve: string;
  readonly derivation: string;
  readonly startOverall: number;
  readonly endOverallBaseline: number | null;
  readonly endOverallExperimental: number | null;
  readonly moodTroughExperimental: number | null;
  readonly worstRecordExperimental: string;
  readonly gamesBaseline: number;
  readonly gamesExperimental: number;
  readonly menteeMoodDelta: number | null;
  readonly reachedFormalDemand: boolean;
}

function buildSpotlightRows(input: {
  readonly initialPlayers: readonly HotSeatPlayer[];
  readonly profiles: ReadonlyMap<string, HistoricalIdentityProfile>;
  readonly baseline: ArmRunResult;
  readonly experimental: ArmRunResult;
}): SpotlightRow[] {
  const spotlight = selectSpotlightPlayers(input.initialPlayers, input.profiles);
  const rows: SpotlightRow[] = [];
  for (const player of spotlight) {
    const profile = input.profiles.get(player.playerId);
    const baseSnapshots = input.baseline.snapshotsByPlayer.get(player.playerId) ?? [];
    const expSnapshots = input.experimental.snapshotsByPlayer.get(player.playerId) ?? [];
    const baseEnd = baseSnapshots[baseSnapshots.length - 1];
    const expEnd = expSnapshots[expSnapshots.length - 1];
    // Final-state OVR reflects completed progressions (aging/growth);
    // fall back to the last in-season snapshot when a player retired.
    const finalBaseOverall = input.baseline.state.players.find(
      (entry) => entry.playerId === player.playerId,
    )?.summaryRatings.overallRating;
    const finalExpOverall = input.experimental.state.players.find(
      (entry) => entry.playerId === player.playerId,
    )?.summaryRatings.overallRating;
    const startOverall = Math.round(player.summaryRatings.overallRating);

    // Worst team-context season in the experimental arm: lowest derived
    // team win% approximated by the player's own team wins that season.
    let worstRecord = 'n/a';
    let worstWinPct = Number.POSITIVE_INFINITY;
    for (const snapshot of expSnapshots) {
      const season = input.experimental.seasons.find((s) => {
        const firstYear = Number(s.seasonKey.slice(0, 4));
        return firstYear === snapshot.seasonYear;
      });
      const standing = season?.standings.find((row) => row.teamId === snapshot.teamId);
      if (standing !== undefined) {
        const total = standing.wins + standing.losses;
        const pct = total === 0 ? 0 : standing.wins / total;
        if (pct < worstWinPct) {
          worstWinPct = pct;
          worstRecord = `${String(standing.wins)}-${String(standing.losses)}`;
        }
      }
    }

    // Mentorship read: young teammates' experimental mood vs their own
    // baseline derived mood, season snapshot averages.
    let menteeMoodDelta: number | null = null;
    if (profile !== undefined && profile.mentorAuraScore >= 55 && player.age >= 29) {
      const mentees = input.initialPlayers.filter(
        (p) => p.teamId === player.teamId && p.age <= 24 && p.playerId !== player.playerId,
      );
      const deltas: number[] = [];
      for (const mentee of mentees) {
        const expList = input.experimental.snapshotsByPlayer.get(mentee.playerId) ?? [];
        const baseList = input.baseline.snapshotsByPlayer.get(mentee.playerId) ?? [];
        const years = Math.min(expList.length, baseList.length);
        for (let i = 0; i < years; i += 1) {
          const expSnap = expList[i];
          const baseSnap = baseList[i];
          if (expSnap !== undefined && baseSnap !== undefined) {
            deltas.push(expSnap.mood - baseSnap.mood);
          }
        }
      }
      if (deltas.length > 0) {
        menteeMoodDelta = round1(deltas.reduce((sum, v) => sum + v, 0) / deltas.length);
      }
    }

    rows.push({
      playerId: player.playerId,
      displayName: player.displayName,
      archetype: profile === undefined ? 'unknown' : historicalArchetypeLabel(profile.archetype),
      growthCurve:
        profile === undefined ? 'unknown' : historicalGrowthCurveLabel(profile.growthCurve),
      derivation: profile?.derivationNotes.join(' · ') ?? 'no profile',
      startOverall,
      endOverallBaseline:
        finalBaseOverall !== undefined ? Math.round(finalBaseOverall) : (baseEnd?.overall ?? null),
      endOverallExperimental:
        finalExpOverall !== undefined ? Math.round(finalExpOverall) : (expEnd?.overall ?? null),
      moodTroughExperimental:
        expSnapshots.length === 0 ? null : Math.min(...expSnapshots.map((s) => s.mood)),
      worstRecordExperimental: worstRecord,
      gamesBaseline: baseSnapshots.reduce((sum, s) => sum + s.gamesPlayed, 0),
      gamesExperimental: expSnapshots.reduce((sum, s) => sum + s.gamesPlayed, 0),
      menteeMoodDelta,
      reachedFormalDemand:
        input.experimental.finalStageByPlayer.get(player.playerId) === 'formal-demand' ||
        expSnapshots.some((s) => s.stage === 'formal-demand'),
    });
  }
  return rows;
}

interface GuardrailResult {
  readonly meanAbsWinsSwing: number;
  readonly maxAbsWinsSwing: number;
  readonly superteamWinsDelta: number;
  readonly weakestTeamWinsDelta: number;
  readonly verdict: 'ok' | 'flag-eclipses-talent' | 'flag-invisible';
  readonly note: string;
}

function buildGuardrail(input: {
  readonly initialPlayers: readonly HotSeatPlayer[];
  readonly baseline: ArmRunResult;
  readonly experimental: ArmRunResult;
}): GuardrailResult {
  const talentByTeam = new Map<string, number[]>();
  for (const player of input.initialPlayers) {
    const list = talentByTeam.get(player.teamId) ?? [];
    list.push(player.summaryRatings.overallRating);
    talentByTeam.set(player.teamId, list);
  }
  const talentMean = new Map<string, number>();
  for (const [teamId, values] of talentByTeam) {
    const top = [...values].sort((a, b) => b - a).slice(0, 8);
    talentMean.set(teamId, top.reduce((sum, v) => sum + v, 0) / Math.max(1, top.length));
  }
  const sortedTeams = [...talentMean.entries()].sort(
    (a, b) => b[1] - a[1] || compareIds(a[0], b[0]),
  );
  const superteamId = sortedTeams[0]?.[0];
  const weakestTeamId = sortedTeams[sortedTeams.length - 1]?.[0];

  const deltas: number[] = [];
  const perTeamDelta = new Map<string, number[]>();
  // First season only: later seasons bundle draft/progression/injury
  // cascades from the initial divergence, which would swamp the mood
  // signal the guardrail exists to measure.
  const seasonCount = Math.min(1, input.baseline.seasons.length, input.experimental.seasons.length);
  for (let i = 0; i < seasonCount; i += 1) {
    const baseSeason = input.baseline.seasons[i];
    const expSeason = input.experimental.seasons[i];
    if (baseSeason === undefined || expSeason === undefined) continue;
    for (const baseRow of baseSeason.standings) {
      const expRow = expSeason.standings.find((row) => row.teamId === baseRow.teamId);
      if (expRow === undefined) continue;
      const delta = expRow.wins - baseRow.wins;
      deltas.push(delta);
      const list = perTeamDelta.get(baseRow.teamId) ?? [];
      list.push(delta);
      perTeamDelta.set(baseRow.teamId, list);
    }
  }
  const meanAbs =
    deltas.length === 0
      ? 0
      : round1(deltas.reduce((sum, v) => sum + Math.abs(v), 0) / deltas.length);
  const maxAbs = deltas.length === 0 ? 0 : Math.max(...deltas.map((v) => Math.abs(v)));
  const meanFor = (teamId: string | undefined): number => {
    if (teamId === undefined) return 0;
    const list = perTeamDelta.get(teamId) ?? [];
    return list.length === 0 ? 0 : round1(list.reduce((sum, v) => sum + v, 0) / list.length);
  };
  let verdict: GuardrailResult['verdict'] = 'ok';
  let note = 'Vibes are noticeable but subordinate: mean swing stays inside the guardrail band.';
  if (meanAbs >= 6 || maxAbs >= 14) {
    verdict = 'flag-eclipses-talent';
    note =
      'FLAG: chemistry swings rival roster talent — a good-vibes weak team can out-win its talent nightly. Soften nudges before shipping anything like this.';
  } else if (meanAbs < 0.75 && deltas.length > 0) {
    verdict = 'flag-invisible';
    note = 'FLAG: persisted mood is effectively invisible in results — effects too small to feel.';
  }
  return {
    meanAbsWinsSwing: meanAbs,
    maxAbsWinsSwing: maxAbs,
    superteamWinsDelta: meanFor(superteamId),
    weakestTeamWinsDelta: meanFor(weakestTeamId),
    verdict,
    note,
  };
}

// ---------------------------------------------------------------------------
// Payload + report
// ---------------------------------------------------------------------------

const moodShiftRowSchema = z.object({
  condition: z.enum(['Ecstatic', 'Neutral', 'Furious']),
  mood: z.number(),
  games: z.number().int().nonnegative(),
  minutesPerGame: z.number(),
  pointsPer36: z.number(),
  trueShootingPct: z.number(),
  effectiveFgPct: z.number(),
  assistToTurnover: z.number().nullable(),
  usageSharePct: z.number(),
  threePointAttemptRatePct: z.number(),
  freeThrowRatePct: z.number(),
  teamWins: z.number().int().nonnegative(),
  teamLosses: z.number().int().nonnegative(),
});

const tradeEventSchema = z.object({
  playerId: z.string(),
  displayName: z.string(),
  fromTeamId: z.string(),
  seasonYear: z.number().int(),
  outcome: z.enum(['moved', 'no-taker', 'cooled-down', 'still-demanding']),
  returnRatio: z.number().nullable(),
  leverageLostOverallEquiv: z.number().nullable(),
  note: z.string(),
});

const auditSummarySchema = z.object({
  meanSwing: z.number(),
  meltdowns: z.number().int().nonnegative(),
  comebacks: z.number().int().nonnegative(),
  formalDemands: z.number().int().nonnegative(),
  cooledDown: z.number().int().nonnegative(),
  moved: z.number().int().nonnegative(),
  stuck: z.array(z.string()),
  tradeEvents: z.array(tradeEventSchema),
});

const spotlightRowSchema = z.object({
  playerId: z.string(),
  displayName: z.string(),
  archetype: z.string(),
  growthCurve: z.string(),
  derivation: z.string(),
  startOverall: z.number(),
  endOverallBaseline: z.number().nullable(),
  endOverallExperimental: z.number().nullable(),
  moodTroughExperimental: z.number().nullable(),
  worstRecordExperimental: z.string(),
  gamesBaseline: z.number().int().nonnegative(),
  gamesExperimental: z.number().int().nonnegative(),
  menteeMoodDelta: z.number().nullable(),
  reachedFormalDemand: z.boolean(),
});

export const labMoraleExperimentPayloadSchema = z.object({
  schemaVersion: z.literal(1),
  command: z.literal('lab morale-experiment'),
  seed: seedSchema,
  teamCount: z.number().int().positive(),
  seasonsRequested: z.number().int().min(1).max(3),
  probeSlots: z.number().int().positive(),
  probeFocalPlayer: z.object({
    playerId: z.string(),
    displayName: z.string(),
    teamId: z.string(),
    overall: z.number(),
  }),
  moodShift: z.array(moodShiftRowSchema),
  arms: z.object({
    baseline: z.object({
      seasonsCompleted: z.number().int().nonnegative(),
      endedFired: z.boolean(),
      audit: auditSummarySchema,
    }),
    experimental: z.object({
      seasonsCompleted: z.number().int().nonnegative(),
      endedFired: z.boolean(),
      audit: auditSummarySchema,
    }),
  }),
  spotlight: z.array(spotlightRowSchema),
  guardrail: z.object({
    meanAbsWinsSwing: z.number(),
    maxAbsWinsSwing: z.number(),
    superteamWinsDelta: z.number(),
    weakestTeamWinsDelta: z.number(),
    verdict: z.enum(['ok', 'flag-eclipses-talent', 'flag-invisible']),
    note: z.string(),
  }),
});
export type LabMoraleExperimentPayload = z.infer<typeof labMoraleExperimentPayloadSchema>;

export interface LabMoraleExperimentArgs {
  seed?: string;
  teams?: string;
  seasons?: string;
  probeSlots?: string;
  manifest?: string;
}

export function labMoraleExperiment(args: LabMoraleExperimentArgs = {}): CliReport {
  const seed = resolveHotSeatSeed(args.seed);
  const teamCount = parseCount(args.teams, '--teams', 6);
  if (teamCount < 6 || teamCount > 30 || teamCount % 2 !== 0) {
    throw new UsageError(`--teams must be an even number from 6 to 30 (got ${String(teamCount)})`);
  }
  const seasons = parseCount(args.seasons, '--seasons', 3);
  if (seasons < 1 || seasons > 3) {
    throw new UsageError(`--seasons must be between 1 and 3 (got ${String(seasons)})`);
  }
  const probeSlots = parseCount(args.probeSlots, '--probe-slots', 30);
  if (probeSlots < 1 || probeSlots > 41) {
    throw new UsageError(`--probe-slots must be between 1 and 41 (got ${String(probeSlots)})`);
  }

  const {
    state: initialState,
    packaged,
    eraId,
  } = buildInitialHotSeatLeague({
    manifest: args.manifest,
    seed,
    teamCount,
    years: 4,
  });
  const profile = resolveEraProfile(packaged, undefined, eraId);
  const env: HotSeatCommandEnvironment = {
    nowIso: LAB_NOW_ISO,
    profile,
    context: createEngineContext(),
  };

  const factsByPlayer = careerFactsByPlayer(packaged.draftCatalog());
  const deriveProfile = (player: HotSeatPlayer): HistoricalIdentityProfile =>
    deriveHistoricalIdentity(
      player,
      factsByPlayer.get(player.playerId) ?? {
        catalogSeasons: clamp(player.age - 19, 0, 12),
        totalGames: 0,
        peakMinutesPerGame: 0,
        lowAvailabilitySeasons: 0,
        ironSeasons: 0,
      },
      seed,
    );
  const initialProfiles = new Map<string, HistoricalIdentityProfile>();
  for (const player of initialState.players) {
    initialProfiles.set(player.playerId, deriveProfile(player));
  }

  const baseline = runArm({
    initialState,
    env,
    experimental: false,
    seasons,
    profiles: new Map(),
    deriveProfile,
  });
  const experimental = runArm({
    initialState,
    env,
    experimental: true,
    seasons,
    profiles: initialProfiles,
    deriveProfile,
  });
  const probe = runMoodProbe({ initialState, env, probeSlots });
  const spotlight = buildSpotlightRows({
    initialPlayers: initialState.players,
    profiles: initialProfiles,
    baseline,
    experimental,
  });
  const guardrail = buildGuardrail({
    initialPlayers: initialState.players,
    baseline,
    experimental,
  });

  const payload = labMoraleExperimentPayloadSchema.parse({
    schemaVersion: 1,
    command: 'lab morale-experiment',
    seed,
    teamCount: initialState.teams.length,
    seasonsRequested: seasons,
    probeSlots,
    probeFocalPlayer: {
      playerId: probe.focal.playerId,
      displayName: probe.focal.displayName,
      teamId: probe.focal.teamId,
      overall: probe.focal.summaryRatings.overallRating,
    },
    moodShift: probe.rows,
    arms: {
      baseline: {
        seasonsCompleted: baseline.seasonsCompleted,
        endedFired: baseline.endedFired,
        audit: baseline.auditSummary,
      },
      experimental: {
        seasonsCompleted: experimental.seasonsCompleted,
        endedFired: experimental.endedFired,
        audit: experimental.auditSummary,
      },
    },
    spotlight,
    guardrail,
  });

  const failures: string[] = [];
  if (probe.rows.some((row) => row.games === 0)) {
    failures.push('mood-shift probe produced a condition with zero focal-player games');
  }
  if (spotlight.length < 6) {
    failures.push(`historical spotlight found only ${String(spotlight.length)} stars (need 6-8)`);
  }
  if (baseline.seasonsCompleted === 0 || experimental.seasonsCompleted === 0) {
    failures.push('an arm completed zero seasons');
  }

  const fmtPct = (value: number): string => `${value.toFixed(1)}%`;
  const details: string[] = [
    `Morale x Identity A/B Experiment — ${String(initialState.teams.length)} teams · ${String(seasons)} season(s) requested · seed ${seed}`,
    'Method: same seeded initial league cloned into both arms. Baseline = shipped derived morale + shipped patience, no nudges. Experimental = persisted mood/chemistry (10-slot blocks), identity-shaped inertia, <=5-point decision-rating nudges (<=2 defensive), and a mood-driven demand pipeline feeding the shipped patience/market machinery (finder-measured return ratios report the demand leverage discount). Mood nudges are removed from true ratings after every block (injury wear kept).',
    '',
    `BOX-SCORE MOOD SHIFT — ${probe.focal.displayName} (${probe.focal.teamId}, ${String(Math.round(probe.focal.summaryRatings.overallRating))} OVR), forced mood, teammates/chemistry held neutral, ${String(probeSlots)} schedule slots per condition`,
    '  Condition | Mood | G | MPG | PTS/36 | TS% | eFG% | AST/TOV | USG% | 3PA% | FTr | Team W-L',
    ...probe.rows.map(
      (row) =>
        `  ${row.condition} | ${String(row.mood)} | ${String(row.games)} | ${row.minutesPerGame.toFixed(1)} | ${row.pointsPer36.toFixed(1)} | ${fmtPct(row.trueShootingPct)} | ${fmtPct(row.effectiveFgPct)} | ${row.assistToTurnover === null ? 'n/a' : row.assistToTurnover.toFixed(2)} | ${fmtPct(row.usageSharePct)} | ${fmtPct(row.threePointAttemptRatePct)} | ${fmtPct(row.freeThrowRatePct)} | ${String(row.teamWins)}-${String(row.teamLosses)}`,
    ),
    '',
    'DRAMA FUNNEL & TRADE-DEMAND AUDIT',
    `  Baseline (display-only): mean block-to-block mood swing ${baseline.auditSummary.meanSwing.toFixed(1)} · meltdowns ${String(baseline.auditSummary.meltdowns)} · comebacks ${String(baseline.auditSummary.comebacks)} · formal demands ${String(baseline.auditSummary.formalDemands)} · cooled ${String(baseline.auditSummary.cooledDown)} · moved ${String(baseline.auditSummary.moved)} · seasons ${String(baseline.seasonsCompleted)}${baseline.endedFired ? ' (fired)' : ''}`,
    `  Experimental (persisted): mean swing ${experimental.auditSummary.meanSwing.toFixed(1)} · meltdowns ${String(experimental.auditSummary.meltdowns)} · comebacks ${String(experimental.auditSummary.comebacks)} · formal demands ${String(experimental.auditSummary.formalDemands)} · cooled ${String(experimental.auditSummary.cooledDown)} · moved ${String(experimental.auditSummary.moved)} · seasons ${String(experimental.seasonsCompleted)}${experimental.endedFired ? ' (fired)' : ''}`,
    ...(experimental.auditSummary.tradeEvents.length === 0
      ? ['  Trade pipeline events: none']
      : [
          '  Trade pipeline events (experimental):',
          ...experimental.auditSummary.tradeEvents.map(
            (event) =>
              `    - ${event.displayName} (${event.fromTeamId}, ${String(event.seasonYear)}): ${event.outcome}${event.returnRatio === null ? '' : ` at ${String(Math.round(event.returnRatio * 100))}% of fair value`} — ${event.note}`,
          ),
        ]),
    `  Stuck/spiraled (experimental): ${experimental.auditSummary.stuck.length === 0 ? 'none' : experimental.auditSummary.stuck.join('; ')}`,
    `  Stuck/spiraled (baseline): ${baseline.auditSummary.stuck.length === 0 ? 'none' : baseline.auditSummary.stuck.join('; ')}`,
    '',
    'HISTORICAL IDENTITY SPOTLIGHT',
    '  Player | Archetype (growth) | OVR start -> baseline -> experimental | Mood trough (exp) | Worst team record (exp) | Games base/exp | Mentee mood delta | Formal demand',
    ...spotlight.map(
      (row) =>
        `  ${row.displayName} | ${row.archetype} (${row.growthCurve}) | ${String(row.startOverall)} -> ${row.endOverallBaseline === null ? 'retired/out' : String(row.endOverallBaseline)} -> ${row.endOverallExperimental === null ? 'retired/out' : String(row.endOverallExperimental)} | ${row.moodTroughExperimental === null ? 'n/a' : String(Math.round(row.moodTroughExperimental))} | ${row.worstRecordExperimental} | ${String(row.gamesBaseline)}/${String(row.gamesExperimental)} | ${row.menteeMoodDelta === null ? 'n/a' : `${row.menteeMoodDelta >= 0 ? '+' : ''}${row.menteeMoodDelta.toFixed(1)}`} | ${row.reachedFormalDemand ? 'yes' : 'no'} — derived from ${row.derivation}`,
    ),
    '',
    'TALENT-vs-VIBES GUARDRAIL CHECK',
    `  First-season mean |wins swing|: ${guardrail.meanAbsWinsSwing.toFixed(1)} · max swing: ${String(guardrail.maxAbsWinsSwing)} wins · superteam delta: ${guardrail.superteamWinsDelta >= 0 ? '+' : ''}${guardrail.superteamWinsDelta.toFixed(1)} · weakest-team delta: ${guardrail.weakestTeamWinsDelta >= 0 ? '+' : ''}${guardrail.weakestTeamWinsDelta.toFixed(1)}`,
    `  Verdict: ${guardrail.verdict} — ${guardrail.note}`,
    '  Attribution note: even the first-season swing bundles mood nudges with identity-driven injury-hazard divergence and seeded RNG cascades, so read it as an upper bound on the pure vibes effect. Later seasons diverge further through draft/progression cascades and are not used here.',
    '  Note: this is a lab-only prototype. No shipped defaults, schemas, UI, or saves were changed; experimental state lives only in this process.',
  ];

  return makeReport(
    'lab morale-experiment',
    { seed, teams: teamCount, seasons, probeSlots },
    { details, payload, failures },
  );
}
