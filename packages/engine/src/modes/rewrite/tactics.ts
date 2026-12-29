import type {
  FullCourtTactics,
  RewriteCoaching,
  RewriteEmphasis,
  RewriteScenario,
  RewriteSystemId,
} from '@hoop-rush/data-contracts';
export interface RewriteSystemPreset {
  gameplan: RewriteCoaching['gameplan'];
  trainingFocus: RewriteCoaching['trainingFocus'];
}

export const REWRITE_SYSTEM_GAMEPLAN_PRESETS: Readonly<
  Record<RewriteSystemId, RewriteSystemPreset>
> = {
  'inside-out': {
    gameplan: { pace: 2, helpDefense: 2, crashBoards: 3, runSets: 4, defensiveAggression: 2 },
    trainingFocus: 'conditioning',
  },
  triangle: {
    gameplan: { pace: 2, helpDefense: 2, crashBoards: 2, runSets: 4, defensiveAggression: 2 },
    trainingFocus: 'conditioning',
  },
  'defense-first': {
    gameplan: { pace: 2, helpDefense: 4, crashBoards: 3, runSets: 2, defensiveAggression: 3 },
    trainingFocus: 'conditioning',
  },
  'read-and-react': {
    gameplan: { pace: 3, helpDefense: 2, crashBoards: 2, runSets: 2, defensiveAggression: 2 },
    trainingFocus: 'conditioning',
  },
  'pace-and-space': {
    gameplan: { pace: 4, helpDefense: 2, crashBoards: 2, runSets: 3, defensiveAggression: 2 },
    trainingFocus: 'conditioning',
  },
  'modern-development': {
    gameplan: { pace: 2, helpDefense: 2, crashBoards: 2, runSets: 2, defensiveAggression: 2 },
    trainingFocus: 'shooting',
  },
};

/**
 * Per-game adjustments (millionths, the shared effects units) the user plan
 * layers over the Full Court tactics. Positive make/assist adjustments help
 * the offense; positive turnover adjustments hurt whoever holds the ball.
 */
export interface RewriteUserEffects {
  offenseMake: number;
  defenseMake: number;
  offenseTurnover: number;
  defenseTurnover: number;
  offenseAssist: number;
  /** Player version denied extra makes when the emphasis is deny-top-shooter. */
  denyShooterVersion: string | null;
  /** Development player's version when a shooting focus targets extra reps. */
  developmentShooterVersion: string | null;
}

function clampMillionths(value: number): number {
  return Math.max(-16_000, Math.min(16_000, Math.round(value)));
}

export function rewriteTacticsFor(
  coaching: RewriteCoaching,
  emphasis: RewriteEmphasis,
): FullCourtTactics {
  const plan = coaching.gameplan;
  const pace = plan.pace <= 1 ? 'slow' : plan.pace >= 3 ? 'fast' : 'balanced';
  let offense: FullCourtTactics['offense'] = 'balanced';
  if (coaching.systemId === 'pace-and-space' && plan.runSets >= 2) {
    offense = 'perimeter';
  } else if (plan.runSets >= 2) {
    offense = 'ball-movement';
  } else if (plan.crashBoards >= 3) {
    offense = 'interior';
  }
  let defense: FullCourtTactics['defense'] = 'balanced';
  if (emphasis === 'pack-paint') {
    defense = 'protect-paint';
  } else if (emphasis === 'pressure-ballhandler' || plan.defensiveAggression >= 3) {
    defense = 'pressure';
  } else if (plan.helpDefense >= 3) {
    defense = 'protect-paint';
  }
  return { pace, offense, defense };
}

export function rewriteUserEffectsFor(
  coaching: RewriteCoaching,
  emphasis: RewriteEmphasis,
  identityFit: number,
  playbookMastery: number,
  options: {
    denyShooterVersion: string | null;
    developmentShooterVersion: string | null;
  },
): RewriteUserEffects {
  const plan = coaching.gameplan;
  const fitBonus = (identityFit - 50) * 36;
  const masteryBonus = (playbookMastery - 50) * 28;
  let offenseMake =
    (plan.runSets - 2) * 2200 + (plan.crashBoards - 2) * 900 + fitBonus + masteryBonus;
  let defenseMake = (2 - plan.helpDefense) * 2400 + (2 - plan.defensiveAggression) * 900;
  if (emphasis === 'pack-paint') defenseMake -= 2800;
  if (emphasis === 'pressure-ballhandler') defenseMake += 3600;
  if (coaching.trainingFocus === 'film') defenseMake -= 2200;
  if (coaching.trainingFocus === 'shooting') offenseMake += 1400;
  const offenseTurnover =
    (2 - plan.runSets) * 1800 - (playbookMastery - 50) * 34 - (identityFit - 50) * 16;
  let defenseTurnover = (plan.defensiveAggression - 2) * 2800;
  if (emphasis === 'pressure-ballhandler') defenseTurnover += 9000;
  const offenseAssist = (plan.runSets - 2) * 7000 + (playbookMastery - 50) * 55;
  return {
    offenseMake: clampMillionths(offenseMake),
    defenseMake: clampMillionths(defenseMake),
    offenseTurnover: clampMillionths(offenseTurnover),
    defenseTurnover: clampMillionths(defenseTurnover),
    offenseAssist: clampMillionths(offenseAssist * 2),
    denyShooterVersion: emphasis === 'deny-top-shooter' ? options.denyShooterVersion : null,
    developmentShooterVersion:
      coaching.trainingFocus === 'shooting' ? options.developmentShooterVersion : null,
  };
}

export const REWRITE_BALANCED_TACTICS: FullCourtTactics = {
  pace: 'balanced',
  offense: 'balanced',
  defense: 'balanced',
};

export function rewriteSystemLabel(scenario: RewriteScenario, systemId: RewriteSystemId): string {
  return systemId === scenario.nativeSystem ? scenario.coachSystemLabel : systemId;
}
