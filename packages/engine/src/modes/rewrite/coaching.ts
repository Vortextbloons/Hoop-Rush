import {
  REWRITE_DEFAULT_GAMEPLAN,
  REWRITE_SYSTEMS,
  type RewriteCoaching,
  type RewriteGameplan,
  type RewriteLeagueTeam,
  type RewritePlayer,
  type RewriteRunState,
  type RewriteScenario,
  type RewriteTier,
  type Seed,
} from '@hoop-rush/data-contracts';
import {
  allocateMinutes,
  clamp,
  overallOf,
  pickStarters,
  playerById,
  realMinutesPerGame,
  rewriteTeamOf,
} from './internal.ts';
import { REWRITE_SYSTEM_GAMEPLAN_PRESETS, rewriteTacticsFor } from './tactics.ts';

const TIER_RANK: Readonly<Record<RewriteTier, number>> = { star: 0, rotation: 1, bench: 2 };
const TIER_FACTOR: Readonly<Record<RewriteTier, number>> = { star: 1.22, rotation: 1, bench: 0.62 };

export function defaultRewriteTiers(team: RewriteLeagueTeam): Record<string, RewriteTier> {
  const ranked = [...team.roster].sort(
    (left, right) =>
      realMinutesPerGame(right) - realMinutesPerGame(left) ||
      overallOf(right) - overallOf(left) ||
      (left.playerId < right.playerId ? -1 : 1),
  );
  const tiers: Record<string, RewriteTier> = {};
  ranked.forEach((player, index) => {
    tiers[player.playerId] = 'bench';
    void index;
  });
  (ranked[0] !== undefined ? [ranked[0]] : []).forEach((player) => {
    tiers[player.playerId] = 'star';
  });
  if (ranked[1] !== undefined) tiers[ranked[1].playerId] = 'star';
  let rotationCount = 0;
  for (const player of ranked.slice(2)) {
    if (rotationCount >= 6) break;
    if (realMinutesPerGame(player) < 14) break;
    tiers[player.playerId] = 'rotation';
    rotationCount += 1;
  }
  return tiers;
}

export function defaultRewriteCoaching(scenario: RewriteScenario): RewriteCoaching {
  const preset = REWRITE_SYSTEM_GAMEPLAN_PRESETS[scenario.nativeSystem];
  return {
    systemId: scenario.nativeSystem,
    gameplan: { ...preset.gameplan },
    defaultEmphasis: 'balanced',
    trainingFocus: preset.trainingFocus,
    developmentPlayerId: null,
    tiers: defaultRewriteTiers(rewriteTeamOf(scenario, scenario.teamId)),
  };
}

export function createRewriteRun(input: {
  runId: string;
  runSeed: Seed;
  scenario: RewriteScenario;
  nowIso: string;
}): RewriteRunState {
  const { scenario } = input;
  const health: RewriteRunState['health'] = {};
  for (const team of scenario.teams) {
    const players: RewriteRunState['health'][string]['players'] = {};
    for (const player of team.roster) {
      players[player.playerId] = {
        playerId: player.playerId,
        fatigue: 0,
        injuryGamesRemaining: 0,
        injuryLabel: null,
        gamesMissed: 0,
        totalMinutes: 0,
        gamesPlayed: 0,
      };
    }
    health[team.teamId] = {
      teamId: team.teamId,
      players,
      trainingLoad: team.teamId === scenario.teamId ? 20 : 20,
    };
  }
  return {
    schemaVersion: 1,
    runId: input.runId,
    runSeed: input.runSeed,
    scenarioId: scenario.id,
    status: 'active',
    createdAtIso: input.nowIso,
    updatedAtIso: input.nowIso,
    completedAtIso: null,
    coaching: defaultRewriteCoaching(scenario),
    identityFit: 92,
    playbookMastery: 35,
    completedRegularSlots: 0,
    games: [],
    health,
    playoffs: { series: [], championTeamId: null, userFinish: null },
    emphasisOverride: null,
  };
}

function minuteWeight(player: RewritePlayer, coaching: RewriteCoaching): number {
  const tier = coaching.tiers[player.playerId] ?? 'bench';
  const developmentBoost = coaching.developmentPlayerId === player.playerId ? 1.18 : 1;
  return realMinutesPerGame(player) * TIER_FACTOR[tier] * developmentBoost;
}

export interface RewriteRotationSelection {
  starters: string[];
  minuteTargets: Record<string, number>;
}

/**
 * Rotation for a specific available player pool: the top ten by tier and real
 * workload (twelve when minute targets are pinned) share 240 minutes
 * proportionally to real workload (capped), starters are picked positionally
 * from the highest-minute players.
 */
export function rewriteRotationForPlayers(
  players: readonly RewritePlayer[],
  coaching: RewriteCoaching,
): RewriteRotationSelection {
  const overrides = coaching.minuteTargets;
  const hasOverrides = overrides !== undefined && Object.keys(overrides).length > 0;
  const prioritized = [...players].sort(
    (left, right) =>
      Number(
        hasOverrides &&
          overrides[right.playerId] !== undefined &&
          (overrides[right.playerId] ?? 0) > 0,
      ) -
        Number(
          hasOverrides &&
            overrides[left.playerId] !== undefined &&
            (overrides[left.playerId] ?? 0) > 0,
        ) ||
      TIER_RANK[coaching.tiers[left.playerId] ?? 'bench'] -
        TIER_RANK[coaching.tiers[right.playerId] ?? 'bench'] ||
      realMinutesPerGame(right) - realMinutesPerGame(left) ||
      overallOf(right) - overallOf(left) ||
      (left.playerId < right.playerId ? -1 : 1),
  );
  const active = prioritized.slice(0, hasOverrides ? 12 : 10);
  let allocation: number[];
  if (hasOverrides) {
    // Honor manually pinned minute targets (clamped 0..40), then distribute remaining
    // minutes proportionally among unpinned active players so the team always totals 240.
    const pinned: Array<number | null> = active.map((player) => {
      const value = overrides[player.playerId];
      if (value === undefined || !Number.isFinite(value)) return null;
      return Math.round(clamp(value, 0, 40));
    });
    const pinnedSum = pinned.reduce<number>((sum, value) => sum + (value ?? 0), 0);
    const unlockedIndices = active
      .map((_, index) => index)
      .filter((index) => pinned[index] === null);
    if (pinnedSum >= 240 || unlockedIndices.length === 0) {
      // Normalize proportionally so team minutes stay exact at 240.
      const targetWeights = active.map((player, index) => {
        const pin = pinned[index] ?? null;
        if (pin !== null) return pin;
        return minuteWeight(player, coaching);
      });
      allocation = allocateMinutes(targetWeights, 240, 40);
    } else {
      const remaining = 240 - pinnedSum;
      const unlockedWeights = unlockedIndices.map((index) => {
        const player = active[index];
        return player ? minuteWeight(player, coaching) : 1;
      });
      const unlockedAlloc = allocateMinutes(unlockedWeights, remaining, 38);
      allocation = pinned.map((value) => value ?? 0);
      unlockedIndices.forEach((slotIndex, allocIndex) => {
        allocation[slotIndex] = unlockedAlloc[allocIndex] ?? 0;
      });
    }
  } else {
    const weights = active.map((player) => minuteWeight(player, coaching));
    allocation = allocateMinutes(weights, 240, 38);
    // Every active player must project for at least one minute.
    for (let index = 0; index < allocation.length; index += 1) {
      if ((allocation[index] ?? 0) > 0) continue;
      let donor = -1;
      for (let candidate = 0; candidate < allocation.length; candidate += 1) {
        if (
          (allocation[candidate] ?? 0) > 1 &&
          (donor === -1 || (allocation[candidate] ?? 0) > (allocation[donor] ?? 0))
        ) {
          donor = candidate;
        }
      }
      if (donor === -1) break;
      allocation[donor] = (allocation[donor] ?? 0) - 1;
      allocation[index] = 1;
    }
  }
  const minuteTargets: Record<string, number> = {};
  for (const player of players) minuteTargets[player.playerId] = 0;
  active.forEach((player, index) => {
    minuteTargets[player.playerId] = allocation[index] ?? 0;
  });
  const rankedByMinutes = [...active].sort(
    (left, right) =>
      (minuteTargets[right.playerId] ?? 0) - (minuteTargets[left.playerId] ?? 0) ||
      overallOf(right) - overallOf(left) ||
      (left.playerId < right.playerId ? -1 : 1),
  );
  return { starters: pickStarters(rankedByMinutes), minuteTargets };
}

export interface RewriteMinutePlanWarning {
  playerId: string;
  kind: 'star-underused' | 'bench-overused';
  expectedMinutes: number;
  realMinutes: number;
  message: string;
}

export interface RewriteMinutePlan {
  starters: string[];
  minuteTargets: Record<string, number>;
  expectedMinutes: Record<string, number>;
  warnings: RewriteMinutePlanWarning[];
}

export function computeRewriteMinutePlan(
  scenario: RewriteScenario,
  coaching: RewriteCoaching,
): RewriteMinutePlan {
  const team = rewriteTeamOf(scenario, scenario.teamId);
  const selection = rewriteRotationForPlayers(team.roster, coaching);
  const warnings: RewriteMinutePlanWarning[] = [];
  for (const player of team.roster) {
    const expected = selection.minuteTargets[player.playerId] ?? 0;
    const real = realMinutesPerGame(player);
    const tier = coaching.tiers[player.playerId] ?? 'bench';
    if (tier === 'star' && real > 0 && expected < 0.8 * real) {
      warnings.push({
        playerId: player.playerId,
        kind: 'star-underused',
        expectedMinutes: expected,
        realMinutes: Math.round(real * 10) / 10,
        message: `${player.displayName} is a star projected for ${String(expected)} minutes against ${String(Math.round(real * 10) / 10)} real minutes per game.`,
      });
    } else if (tier === 'bench' && expected > real + 8 && expected > 16) {
      warnings.push({
        playerId: player.playerId,
        kind: 'bench-overused',
        expectedMinutes: expected,
        realMinutes: Math.round(real * 10) / 10,
        message: `${player.displayName} is bench-tier but projected for ${String(expected)} minutes against ${String(Math.round(real * 10) / 10)} real minutes per game.`,
      });
    }
  }
  return {
    starters: selection.starters,
    minuteTargets: selection.minuteTargets,
    expectedMinutes: { ...selection.minuteTargets },
    warnings,
  };
}

export type RewriteGameplanSliderId =
  'pace' | 'helpDefense' | 'crashBoards' | 'runSets' | 'defensiveAggression';

export interface RewriteGameplanSliderPreview {
  id: RewriteGameplanSliderId;
  label: string;
  value: number;
  lowLabel: string;
  highLabel: string;
  tradeoff: string;
  predictedEffect: string;
}

export interface RewriteGameplanPreview {
  system: {
    id: RewriteCoaching['systemId'];
    name: string;
    isNative: boolean;
    identityFit: number;
    playbookMastery: number;
  };
  sliders: RewriteGameplanSliderPreview[];
  emphasis: {
    default: RewriteCoaching['defaultEmphasis'];
    override: RewriteCoaching['defaultEmphasis'] | null;
    effect: string;
  };
  focus: {
    id: RewriteCoaching['trainingFocus'];
    label: string;
    effect: string;
    trainingLoad: number;
    fatigueNote: string;
  };
}

const FOCUS_PREVIEW: Readonly<
  Record<
    RewriteCoaching['trainingFocus'],
    { label: string; effect: string; trainingLoad: number; fatigueNote: string }
  >
> = {
  shooting: {
    label: 'Shooting',
    effect:
      'Extra shooting work lifts team make chance slightly; a chosen development player gets primary-option usage.',
    trainingLoad: 7,
    fatigueNote:
      'Hardest on legs: training load climbs fastest and heavy-minute players tire sooner.',
  },
  conditioning: {
    label: 'Conditioning',
    effect: 'Fitness work trims fatigue gained from minutes and eases training load over time.',
    trainingLoad: -6,
    fatigueNote: 'Best protection for heavy-minute stars on back-to-backs.',
  },
  film: {
    label: 'Film Study',
    effect: 'Scouting prep sharpens the defense and accelerates playbook mastery growth.',
    trainingLoad: 2,
    fatigueNote: 'Light physical load; soreness is driven almost entirely by game minutes.',
  },
  recovery: {
    label: 'Recovery',
    effect: 'Recovery emphasis restores the most fatigue between games and drains training load.',
    trainingLoad: -10,
    fatigueNote: 'Freshest legs all season, at the cost of shooting and mastery sharpness.',
  },
};

export const REWRITE_EMPHASIS_EFFECTS: Readonly<
  Record<RewriteCoaching['defaultEmphasis'], string>
> = {
  balanced: 'No targeted adjustment; the five sliders alone shape the game plan.',
  'deny-top-shooter':
    'The opponent\u2019s top scorer draws extra attention and faces a private make-probability penalty on every attempt.',
  'pack-paint':
    'Pack the paint: protect-paint coverage funnels shots to the perimeter and improves defensive rebounding position.',
  'pressure-ballhandler':
    'Pressure the ball-handler: forced turnovers rise, but beaten pressure concedes cleaner opponent looks.',
};

function percentShift(millionths: number): string {
  const points = millionths / 10_000;
  const sign = points > 0 ? '+' : '';
  return `${sign}${points.toFixed(2)}%`;
}

export function rewriteGameplanPreview(
  scenario: RewriteScenario,
  coaching: RewriteCoaching,
): RewriteGameplanPreview {
  const plan: RewriteGameplan = coaching.gameplan;
  const system = REWRITE_SYSTEMS.find((definition) => definition.id === coaching.systemId);
  const isNative = coaching.systemId === scenario.nativeSystem;
  const tactics = rewriteTacticsFor(coaching, coaching.defaultEmphasis);
  const sliders: RewriteGameplanSliderPreview[] = [
    {
      id: 'pace',
      label: 'Pace',
      value: plan.pace,
      lowLabel: 'Walk it up',
      highLabel: 'Run',
      tradeoff: 'Running trades half-court control for transition chances and leg fatigue.',
      predictedEffect:
        plan.pace <= 1
          ? 'Slow tempo: both teams play toward the slow end of the pace scale.'
          : plan.pace >= 3
            ? 'Fast tempo: both teams play toward the fast end of the pace scale.'
            : 'Neutral tempo: no pace shift either way.',
    },
    {
      id: 'helpDefense',
      label: 'Help Defense',
      value: plan.helpDefense,
      lowLabel: 'Stay home',
      highLabel: 'Help early',
      tradeoff:
        'Early help protects the rim but rotates late to shooters; staying home concedes drives.',
      predictedEffect: `Opponent make chance ${percentShift((2 - plan.helpDefense) * 2400)} from positioning${plan.helpDefense >= 3 ? ', with protect-paint floor coverage' : ''}.`,
    },
    {
      id: 'crashBoards',
      label: 'Crash Boards',
      value: plan.crashBoards,
      lowLabel: 'Get back',
      highLabel: 'Crash hard',
      tradeoff:
        'Crashing the offensive glass creates second chances but surrenders defensive balance.',
      predictedEffect:
        tactics.offense === 'interior'
          ? 'Interior-heavy shot diet leans into rim attempts and putback chances.'
          : `Second-chance lean shifts offense ${percentShift((plan.crashBoards - 2) * 900)} via rim pressure.`,
    },
    {
      id: 'runSets',
      label: 'Run Sets',
      value: plan.runSets,
      lowLabel: 'Freelance',
      highLabel: 'Run everything',
      tradeoff:
        'Called sets create better looks and assists, but a deep playbook takes mastery to run cleanly.',
      predictedEffect:
        tactics.offense === 'ball-movement'
          ? 'Ball-movement offense: more passing, higher assist rate, slightly riskier possessions.'
          : tactics.offense === 'perimeter'
            ? 'Perimeter-heavy sets tilt shot selection toward threes.'
            : tactics.offense === 'interior'
              ? 'Freelance offense leans on individual creation and interior attempts.'
              : 'Freelance offense: fewer called sets, creation comes from the players.',
    },
    {
      id: 'defensiveAggression',
      label: 'Defensive Aggression',
      value: plan.defensiveAggression,
      lowLabel: 'Conservative',
      highLabel: 'All pressure',
      tradeoff:
        'Pressure forces turnovers and steals the ball, but beaten gambles open clean shots and tire legs.',
      predictedEffect:
        tactics.defense === 'pressure'
          ? 'Pressure defense: opponent turnovers rise; clean looks rise when the pressure breaks.'
          : `Opponent turnover chance ${percentShift((plan.defensiveAggression - 2) * 2800)} from aggression.`,
    },
  ];
  const focus = FOCUS_PREVIEW[coaching.trainingFocus];
  return {
    system: {
      id: coaching.systemId,
      name: system?.name ?? coaching.systemId,
      isNative,
      identityFit: isNative ? 92 : 40,
      playbookMastery: 35,
    },
    sliders,
    emphasis: {
      default: coaching.defaultEmphasis,
      override: null,
      effect: REWRITE_EMPHASIS_EFFECTS[coaching.defaultEmphasis],
    },
    focus: {
      id: coaching.trainingFocus,
      label: focus.label,
      effect: focus.effect,
      trainingLoad: focus.trainingLoad,
      fatigueNote: focus.fatigueNote,
    },
  };
}

export { REWRITE_DEFAULT_GAMEPLAN };

export function clampGameplanValue(value: number): number {
  return clamp(Math.round(value), 0, 4);
}

/**
 * Applies a coaching change to a run (the command the web layer issues before
 * persisting). Changing system re-derives identity fit from games played and
 * drops playbook mastery for the new system; other edits keep both meters.
 * Tiers are completed for every user-roster player (missing players keep
 * their prior tier, defaulting to bench).
 */
export function applyRewriteCoaching(
  state: RewriteRunState,
  scenario: RewriteScenario,
  coaching: RewriteCoaching,
  nowIso: string,
): RewriteRunState {
  const nextState = structuredClone(state);
  const team = rewriteTeamOf(scenario, scenario.teamId);
  const tiers: Record<string, RewriteTier> = {};
  for (const player of team.roster) {
    tiers[player.playerId] =
      coaching.tiers[player.playerId] ?? nextState.coaching.tiers[player.playerId] ?? 'bench';
  }
  const systemChanged = coaching.systemId !== nextState.coaching.systemId;
  nextState.coaching = { ...coaching, gameplan: { ...coaching.gameplan }, tiers };
  if (systemChanged) {
    nextState.identityFit =
      coaching.systemId === scenario.nativeSystem
        ? 92
        : Math.round((40 + (nextState.completedRegularSlots / 82) * 48) * 10) / 10;
    nextState.playbookMastery =
      Math.round(Math.max(20, nextState.playbookMastery * 0.55) * 10) / 10;
  }
  nextState.updatedAtIso = nowIso;
  return nextState;
}

/**
 * Per-player identity fit (0..100): the run's team identity fit blended with
 * how the player's own game matches the current system (scoring/defense/
 * creation traits the system leans on).
 */
export function rewritePlayerIdentityFit(
  scenario: RewriteScenario,
  run: RewriteRunState,
  playerId: string,
): number {
  const known = playerById(scenario, playerId);
  if (known === undefined) return Math.round(run.identityFit);
  const { player } = known;
  const ratings = player.detailedRatings;
  const tendencies = player.tendencies;
  const components = ((): number[] => {
    switch (run.coaching.systemId) {
      case 'inside-out':
        return [
          ratings.insideScoring,
          tendencies.postUpRate,
          ratings.offensiveRebound,
          tendencies.crashOffensiveGlassRate,
        ];
      case 'triangle':
        return [ratings.passing, ratings.offensiveIq, ratings.ballHandling, tendencies.passRate];
      case 'defense-first':
        return [
          ratings.perimeterDefense,
          ratings.interiorDefense,
          ratings.defensiveIq,
          ratings.block,
        ];
      case 'read-and-react':
        return [
          ratings.ballHandling,
          tendencies.driveRate,
          ratings.speed,
          tendencies.pickAndRollBallHandlerRate,
        ];
      case 'pace-and-space':
        return [
          ratings.threePoint,
          tendencies.threePointRate,
          ratings.speed,
          tendencies.transitionRate,
        ];
      case 'modern-development':
        return [
          ratings.threePoint,
          ratings.ballHandling,
          ratings.perimeterDefense,
          ratings.offensiveIq,
        ];
    }
  })();
  const playerScore =
    components.reduce((sum, value) => sum + value, 0) / Math.max(1, components.length);
  return Math.round(clamp(0.6 * run.identityFit + 0.4 * playerScore, 0, 100));
}
