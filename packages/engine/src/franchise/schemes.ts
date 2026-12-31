import type {
  FranchiseSchemeId,
  FullCourtOffensiveHierarchy,
  FullCourtTactics,
  HotSeatPlayer,
} from '@hoop-rush/data-contracts';
import type { HistoricalIdentityProfile } from '../modes/hot-seat/prospect-identity.ts';
import { clamp, projectMinutes, round1 } from './util.ts';

export interface SchemeDefinition {
  readonly id: FranchiseSchemeId;
  readonly label: string;
  readonly tagline: string;
  readonly strengths: readonly string[];
  readonly tradeoffs: readonly string[];
  readonly tactics: FullCourtTactics;
  /** How quickly system fit grows with reps: window schemes top out early, modern keeps growing. */
  readonly fitGrowth: 'window' | 'developmental';
}

export const SCHEME_DEFINITIONS: Readonly<Record<FranchiseSchemeId, SchemeDefinition>> = {
  'pace-and-space': {
    id: 'pace-and-space',
    label: 'Pace-and-Space',
    tagline: 'Five-out spacing, fast triggers, and a live-three barrage.',
    strengths: ['Three-point volume', 'Transition pace', 'Spacing for creators'],
    tradeoffs: ['Vulnerable on the defensive glass', 'Live by the three, die by the three'],
    tactics: { pace: 'fast', offense: 'perimeter', defense: 'balanced', ballMovement: true },
    fitGrowth: 'window',
  },
  'grit-and-grind': {
    id: 'grit-and-grind',
    label: 'Grit-and-Grind',
    tagline: 'Slow it down, wall off the paint, and make every possession earn its keep.',
    strengths: ['Point-of-attack defense', 'Paint protection', 'Offensive rebounding'],
    tradeoffs: ['Cramped half-court spacing', 'Needs shot-makers late'],
    tactics: { pace: 'slow', offense: 'balanced', defense: 'protect-paint' },
    fitGrowth: 'window',
  },
  heliocentric: {
    id: 'heliocentric',
    label: 'Heliocentric',
    tagline: 'One engine controls every possession and bends the defense to his will.',
    strengths: ['Superstar usage', 'Rim pressure', 'Free-throw generation'],
    tradeoffs: ['Teammates stand around', 'One injury breaks the whole offense'],
    tactics: { pace: 'balanced', offense: 'perimeter', defense: 'balanced' },
    fitGrowth: 'window',
  },
  'motion-read-react': {
    id: 'motion-read-react',
    label: 'Motion / Read-and-React',
    tagline: 'Pass, cut, re-space: five players reading the same picture.',
    strengths: ['Ball movement', 'Off-ball cutting', 'High-IQ half-court offense'],
    tradeoffs: ['Needs connective passers', 'Less bail-out isolation juice'],
    tactics: {
      pace: 'balanced',
      offense: 'ball-movement',
      defense: 'balanced',
      ballMovement: true,
    },
    fitGrowth: 'window',
  },
  'inside-out': {
    id: 'inside-out',
    label: 'Inside-Out',
    tagline: 'Hammer the paint first, then spray it to shooters when the defense collapses.',
    strengths: ['Post and rim scoring', 'Offensive boards', 'Kick-out threes'],
    tradeoffs: ['Spacing depends on bigs', 'Can bog down vs switching'],
    tactics: { pace: 'balanced', offense: 'interior', defense: 'protect-paint' },
    fitGrowth: 'window',
  },
  modern: {
    id: 'modern',
    label: 'Modern Developmental',
    tagline: 'A laboratory system: young legs, switchable wings, and reps that compound.',
    strengths: ['Youth development', 'Positional versatility', 'Long-term fit growth'],
    tradeoffs: ['Rough early fit', 'Veterans can look lost in it'],
    tactics: { pace: 'fast', offense: 'perimeter', defense: 'pressure', ballMovement: true },
    fitGrowth: 'developmental',
  },
};

export interface SchemeFitBreakdown {
  readonly fit: number;
  readonly offenseFit: number;
  readonly defenseFit: number;
  readonly spacing: number;
  readonly youth: number;
  readonly starPower: number;
}

export interface SchemeFitState {
  readonly teamId: string;
  readonly schemeId: FranchiseSchemeId;
  readonly fitByPlayer: Readonly<Record<string, number>>;
  readonly seasonsInScheme: number;
  readonly lastSeasonYear: number;
}

function weightedAverage(
  parts: readonly { readonly value: number; readonly weight: number }[],
): number {
  const totalWeight = parts.reduce((sum, part) => sum + Math.max(0, part.weight), 0);
  if (totalWeight <= 0) return 60;
  return parts.reduce((sum, part) => sum + part.value * Math.max(0, part.weight), 0) / totalWeight;
}

function playerRatings(player: HotSeatPlayer) {
  return {
    r: player.detailedRatings,
    t: player.tendencies,
    age: player.age,
    overall: player.summaryRatings.overallRating,
    potentialHeadroom: Math.max(0, player.potentialOverall - player.summaryRatings.overallRating),
    big: player.positions.playable.includes('C') || player.positions.playable.includes('PF'),
    guard: player.positions.playable.includes('PG') || player.positions.playable.includes('SG'),
  };
}

export function playerSchemeFit(player: HotSeatPlayer, schemeId: FranchiseSchemeId): number {
  const { r, t, age, potentialHeadroom, big } = playerRatings(player);
  let score = 52;
  switch (schemeId) {
    case 'pace-and-space': {
      const value = weightedAverage([
        { value: r.threePoint, weight: 0.22 },
        { value: t.spotUpRate, weight: 0.12 },
        { value: r.speed, weight: 0.14 },
        { value: r.passing, weight: 0.08 },
        { value: r.offensiveIq, weight: 0.1 },
        { value: t.cornerThreeFrequency, weight: 0.08 },
        { value: t.aboveBreakThreeFrequency, weight: 0.08 },
        { value: r.perimeterDefense, weight: 0.08 },
        { value: r.defensiveRebound, weight: 0.05 },
        { value: t.postUpRate, weight: -0.08 },
      ]);
      score += (value - 58) * 0.95 - (big && r.threePoint < 55 ? 7 : 0);
      break;
    }
    case 'grit-and-grind': {
      const value = weightedAverage([
        { value: r.perimeterDefense, weight: 0.2 },
        { value: r.interiorDefense, weight: 0.16 },
        { value: r.defensiveIq, weight: 0.12 },
        { value: r.steal, weight: 0.1 },
        { value: r.offensiveRebound, weight: 0.1 },
        { value: r.strength, weight: 0.08 },
        { value: r.midrange, weight: 0.08 },
        { value: r.closeShot, weight: 0.06 },
        { value: r.freeThrow, weight: 0.05 },
        { value: t.isolationRate, weight: -0.04 },
      ]);
      score += (value - 58) * 0.95;
      break;
    }
    case 'heliocentric': {
      const creator = weightedAverage([
        { value: t.usageRate, weight: 0.22 },
        { value: r.ballHandling, weight: 0.18 },
        { value: r.passing, weight: 0.15 },
        { value: r.offensiveIq, weight: 0.14 },
        { value: r.threePoint, weight: 0.12 },
        { value: t.isolationRate, weight: 0.1 },
        { value: r.freeThrow, weight: 0.09 },
      ]);
      const support = weightedAverage([
        { value: r.threePoint, weight: 0.25 },
        { value: t.spotUpRate, weight: 0.2 },
        { value: r.defensiveIq, weight: 0.12 },
        { value: r.perimeterDefense, weight: 0.12 },
        { value: r.defensiveRebound, weight: 0.1 },
      ]);
      score += (creator - 56) * 0.95 + (support - 58) * 0.2;
      break;
    }
    case 'motion-read-react': {
      const value = weightedAverage([
        { value: r.passing, weight: 0.2 },
        { value: r.offensiveIq, weight: 0.18 },
        { value: t.spotUpRate, weight: 0.12 },
        { value: t.cutRate, weight: 0.12 },
        { value: t.passRate, weight: 0.1 },
        { value: r.ballHandling, weight: 0.08 },
        { value: r.threePoint, weight: 0.08 },
        { value: r.speed, weight: 0.06 },
        { value: t.isolationRate, weight: -0.12 },
      ]);
      score += (value - 58) * 1.0;
      break;
    }
    case 'inside-out': {
      const interior = weightedAverage([
        { value: r.insideScoring, weight: 0.2 },
        { value: r.closeShot, weight: 0.16 },
        { value: t.postUpRate, weight: 0.14 },
        { value: r.offensiveRebound, weight: 0.14 },
        { value: r.strength, weight: 0.12 },
        { value: t.rimFrequency, weight: 0.1 },
        { value: r.midrange, weight: 0.08 },
      ]);
      const perimeter = weightedAverage([
        { value: r.threePoint, weight: 0.3 },
        { value: t.spotUpRate, weight: 0.24 },
        { value: r.passing, weight: 0.12 },
        { value: t.cornerThreeFrequency, weight: 0.12 },
      ]);
      score += (interior - 58) * 0.75 + (perimeter - 58) * 0.28 + (big ? 6 : 0);
      break;
    }
    case 'modern': {
      const athletic = weightedAverage([
        { value: r.speed, weight: 0.16 },
        { value: r.vertical, weight: 0.12 },
        { value: r.steal, weight: 0.1 },
        { value: r.block, weight: 0.1 },
        { value: r.threePoint, weight: 0.16 },
        { value: r.perimeterDefense, weight: 0.14 },
        { value: t.spotUpRate, weight: 0.1 },
        { value: r.offensiveIq, weight: 0.08 },
        { value: potentialHeadroom, weight: 0.12 },
      ]);
      const ageBonus = age <= 23 ? 8 : age <= 26 ? 3 : age >= 31 ? -9 : -2;
      score += (athletic - 56) * 0.9 + ageBonus;
      break;
    }
  }
  return clamp(Math.round(score), 5, 99);
}

export interface TeamSchemeFitOptions {
  readonly minutesByPlayer?: Readonly<Record<string, number>>;
  readonly fitOverrides?: Readonly<Record<string, number>>;
  readonly coachSchemeLevel?: number;
}

export function teamSchemeFit(
  roster: readonly HotSeatPlayer[],
  schemeId: FranchiseSchemeId,
  options: TeamSchemeFitOptions = {},
): SchemeFitBreakdown {
  if (roster.length === 0) {
    return { fit: 50, offenseFit: 50, defenseFit: 50, spacing: 50, youth: 50, starPower: 50 };
  }
  const minutesOf = (player: HotSeatPlayer): number =>
    options.minutesByPlayer?.[player.playerId] ?? projectMinutes(player);
  const ordered = [...roster].sort(
    (left, right) =>
      minutesOf(right) - minutesOf(left) ||
      right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
      (left.playerId < right.playerId ? -1 : 1),
  );
  const rotation = ordered.slice(0, 9);
  const weights = rotation.map((player) => Math.max(1, minutesOf(player)));
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
  const weighted = (values: readonly number[]): number =>
    values.reduce((sum, value, index) => sum + value * (weights[index] ?? 0), 0) /
    Math.max(1, totalWeight);

  const playerFits = rotation.map(
    (player) => options.fitOverrides?.[player.playerId] ?? playerSchemeFit(player, schemeId),
  );
  let fit = weighted(playerFits);
  const starPower = weighted(
    rotation.map((player) => clamp((player.summaryRatings.overallRating - 58) * 2.2, 0, 100)),
  );
  const spacing = weighted(
    rotation.map((player) =>
      clamp(player.detailedRatings.threePoint * 0.7 + player.tendencies.spotUpRate * 0.3, 0, 100),
    ),
  );
  const youth = weighted(rotation.map((player) => clamp(100 - (player.age - 19) * 5.5, 5, 100)));
  const offenseFit = weighted(
    rotation.map((player) => {
      const r = player.detailedRatings;
      if (schemeId === 'inside-out') return r.insideScoring * 0.55 + r.threePoint * 0.45;
      if (schemeId === 'heliocentric')
        return r.ballHandling * 0.35 + r.offensiveIq * 0.35 + r.passing * 0.3;
      if (schemeId === 'motion-read-react') return r.passing * 0.5 + r.offensiveIq * 0.5;
      if (schemeId === 'grit-and-grind') return r.midrange * 0.5 + r.closeShot * 0.5;
      return r.threePoint * 0.5 + r.speed * 0.3 + r.offensiveIq * 0.2;
    }),
  );
  const defenseFit = weighted(
    rotation.map((player) => {
      const r = player.detailedRatings;
      if (schemeId === 'grit-and-grind') {
        return (
          r.perimeterDefense * 0.35 +
          r.interiorDefense * 0.25 +
          r.defensiveIq * 0.25 +
          r.steal * 0.15
        );
      }
      if (schemeId === 'modern') {
        return r.perimeterDefense * 0.3 + r.steal * 0.25 + r.block * 0.25 + r.defensiveIq * 0.2;
      }
      if (schemeId === 'inside-out') {
        return r.interiorDefense * 0.4 + r.defensiveIq * 0.3 + r.perimeterDefense * 0.3;
      }
      return r.defensiveIq * 0.35 + r.perimeterDefense * 0.3 + r.steal * 0.2 + r.block * 0.15;
    }),
  );

  // Scheme-specific roster shape adjustments: no flat buffs, only fit.
  if (schemeId === 'pace-and-space') {
    const shooters = rotation.filter((player) => player.detailedRatings.threePoint >= 68).length;
    fit += shooters >= 4 ? 5 : shooters <= 1 ? -8 : 0;
  } else if (schemeId === 'heliocentric') {
    const focal = ordered[0];
    const focalFit = focal === undefined ? 50 : playerSchemeFit(focal, 'heliocentric');
    const isAlpha = focal !== undefined && focal.tendencies.usageRate >= 27;
    fit = fit * 0.62 + focalFit * 0.38 + (isAlpha ? 7 : -10);
    if (focal !== undefined && focal.age >= 35) fit -= 4;
  } else if (schemeId === 'grit-and-grind') {
    const dogs = rotation.filter(
      (player) =>
        player.detailedRatings.perimeterDefense >= 66 ||
        player.detailedRatings.interiorDefense >= 68,
    ).length;
    fit += dogs >= 5 ? 5 : dogs <= 2 ? -6 : 0;
  } else if (schemeId === 'motion-read-react') {
    const creators = rotation.filter((player) => player.detailedRatings.passing >= 68).length;
    fit += creators >= 4 ? 5 : creators <= 1 ? -7 : 0;
  } else if (schemeId === 'inside-out') {
    const bigs = rotation.filter(
      (player) =>
        player.positions.playable.includes('C') || player.positions.playable.includes('PF'),
    );
    const postBigs = bigs.filter(
      (player) => player.detailedRatings.insideScoring + player.tendencies.postUpRate >= 130,
    ).length;
    fit += postBigs >= 3 ? 4 : postBigs === 0 ? -8 : 0;
  } else if (schemeId === 'modern') {
    const young = rotation.filter((player) => player.age <= 24).length;
    fit += young >= 5 ? 4 : young <= 1 ? -8 : 0;
    fit -= 4; // developmental style starts raw; reps grow it over time
  }
  if (options.coachSchemeLevel !== undefined && options.coachSchemeLevel !== 0) {
    fit += clamp(options.coachSchemeLevel, -12, 12) * 0.5;
  }
  return {
    fit: clamp(Math.round(fit), 5, 99),
    offenseFit: clamp(Math.round(offenseFit), 5, 99),
    defenseFit: clamp(Math.round(defenseFit), 5, 99),
    spacing: clamp(Math.round(spacing), 5, 99),
    youth: clamp(Math.round(youth), 5, 99),
    starPower: clamp(Math.round(starPower), 5, 99),
  };
}

export function buildSchemeHierarchy(
  selected: readonly HotSeatPlayer[],
  schemeId: FranchiseSchemeId,
): FullCourtOffensiveHierarchy | undefined {
  if (selected.length < 5) return undefined;
  const byUsage = [...selected].sort(
    (left, right) =>
      right.tendencies.usageRate - left.tendencies.usageRate ||
      right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
      (left.playerId < right.playerId ? -1 : 1),
  );
  const byPassing = [...selected].sort(
    (left, right) =>
      right.detailedRatings.passing - left.detailedRatings.passing ||
      right.detailedRatings.offensiveIq - left.detailedRatings.offensiveIq ||
      (left.playerId < right.playerId ? -1 : 1),
  );
  const bigs = [...selected]
    .filter(
      (player) =>
        player.positions.playable.includes('C') || player.positions.playable.includes('PF'),
    )
    .sort(
      (left, right) =>
        right.detailedRatings.insideScoring +
          right.tendencies.postUpRate -
          (left.detailedRatings.insideScoring + left.tendencies.postUpRate) ||
        (left.playerId < right.playerId ? -1 : 1),
    );
  const shooters = [...selected].sort(
    (left, right) =>
      right.detailedRatings.threePoint - left.detailedRatings.threePoint ||
      (left.playerId < right.playerId ? -1 : 1),
  );
  const primary = byUsage[0];
  const secondary = byUsage[1];
  const handler = byPassing[0];
  if (schemeId === 'heliocentric') {
    if (primary === undefined) return undefined;
    return {
      primaryPlayerId: primary.playerId,
      ...(secondary === undefined ? {} : { secondaryPlayerId: secondary.playerId }),
      ...(handler === undefined || handler.playerId === primary.playerId
        ? {}
        : { floorGeneralPlayerId: handler.playerId }),
      passingReads: Object.fromEntries(
        [primary, secondary]
          .filter((player): player is HotSeatPlayer => player !== undefined)
          .map((player) => {
            const targets = shooters
              .filter((candidate) => candidate.playerId !== player.playerId)
              .slice(0, 2)
              .map((candidate) => candidate.playerId);
            return [player.playerId, targets] as const;
          })
          .filter(([, targets]) => targets.length > 0),
      ),
    };
  }
  if (schemeId === 'motion-read-react') {
    if (handler === undefined) return undefined;
    const reads = Object.fromEntries(
      byPassing
        .slice(0, 2)
        .map((passer) => {
          const targets = shooters
            .filter((candidate) => candidate.playerId !== passer.playerId)
            .slice(0, 2)
            .map((candidate) => candidate.playerId);
          return [passer.playerId, targets] as const;
        })
        .filter(([, targets]) => targets.length > 0),
    );
    return {
      floorGeneralPlayerId: handler.playerId,
      ...(Object.keys(reads).length > 0 ? { passingReads: reads } : {}),
    };
  }
  if (schemeId === 'inside-out') {
    const post = bigs[0] ?? primary;
    const shooter = shooters.find((candidate) => candidate.playerId !== post?.playerId);
    if (post === undefined) return undefined;
    return {
      primaryPlayerId: post.playerId,
      ...(shooter === undefined ? {} : { secondaryPlayerId: shooter.playerId }),
      ...(handler === undefined ? {} : { floorGeneralPlayerId: handler.playerId }),
    };
  }
  if (schemeId === 'grit-and-grind') {
    return handler === undefined ? undefined : { floorGeneralPlayerId: handler.playerId };
  }
  if (schemeId === 'pace-and-space') {
    return handler === undefined ? undefined : { floorGeneralPlayerId: handler.playerId };
  }
  const modernHandler = byUsage
    .filter((player) => player.age <= 25)
    .sort(
      (left, right) =>
        right.detailedRatings.passing - left.detailedRatings.passing ||
        right.tendencies.usageRate - left.tendencies.usageRate ||
        (left.playerId < right.playerId ? -1 : 1),
    )[0];
  const primaryModern = byUsage[0];
  if (primaryModern === undefined) return undefined;
  return {
    primaryPlayerId: primaryModern.playerId,
    ...(modernHandler === undefined || modernHandler.playerId === primaryModern.playerId
      ? {}
      : { floorGeneralPlayerId: modernHandler.playerId }),
  };
}

export interface SchemeEffectsProfile {
  readonly fit: number;
  readonly offenseMakeScale: number;
  readonly defenseMakeScale: number;
  readonly turnoverScale: number;
  readonly assistScale: number;
  readonly starMakeBonus: number;
  readonly starId: string | null;
  readonly threePointBias: number;
  readonly insideBias: number;
}

/**
 * Convert scheme fit into small, signed effects for the possession seam.
 * Every scheme carries tradeoffs: an edge on one end is paid for on another.
 */
export function schemeEffectsProfile(
  schemeId: FranchiseSchemeId,
  fit: number,
  selected: readonly HotSeatPlayer[],
  coachSchemeLevel = 0,
): SchemeEffectsProfile {
  const fitSigned = clamp((fit - 50) / 50, -1, 1);
  const coachLift = clamp(coachSchemeLevel / 100, -0.1, 0.1);
  const star = [...selected].sort(
    (left, right) =>
      right.tendencies.usageRate - left.tendencies.usageRate ||
      right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
      (left.playerId < right.playerId ? -1 : 1),
  )[0];
  switch (schemeId) {
    case 'pace-and-space':
      return {
        fit,
        offenseMakeScale: 1 + fitSigned * 0.5 + coachLift,
        defenseMakeScale: 1 - 0.35 + fitSigned * 0.2, // soft defense/glass tradeoff
        turnoverScale: 1 + 0.2,
        assistScale: 1 + fitSigned * 0.4,
        starMakeBonus: 0,
        starId: star?.playerId ?? null,
        threePointBias: 0.6 + fitSigned * 0.4,
        insideBias: -0.2,
      };
    case 'grit-and-grind':
      return {
        fit,
        offenseMakeScale: 1 - 0.3 + fitSigned * 0.25,
        defenseMakeScale: 1 + fitSigned * 0.55 + coachLift,
        turnoverScale: 1 - 0.15 + fitSigned * 0.1,
        assistScale: 1 - 0.1,
        starMakeBonus: 0,
        starId: star?.playerId ?? null,
        threePointBias: -0.35,
        insideBias: 0.35 + fitSigned * 0.2,
      };
    case 'heliocentric': {
      const focal = star;
      return {
        fit,
        offenseMakeScale: 1 + fitSigned * 0.35,
        defenseMakeScale: 1 - 0.1 + fitSigned * 0.1,
        turnoverScale: 1 + 0.1,
        assistScale: 1 - 0.45,
        starMakeBonus: focal === undefined ? 0 : 0.75 + fitSigned * 0.5,
        starId: focal?.playerId ?? null,
        threePointBias: 0.15,
        insideBias: 0.25,
      };
    }
    case 'motion-read-react':
      return {
        fit,
        offenseMakeScale: 1 + 0.2 + fitSigned * 0.4,
        defenseMakeScale: 1 - 0.05 + fitSigned * 0.1,
        turnoverScale: 1 + 0.15,
        assistScale: 1 + 0.55 + fitSigned * 0.5,
        starMakeBonus: 0,
        starId: star?.playerId ?? null,
        threePointBias: 0.15 + fitSigned * 0.15,
        insideBias: 0.05,
      };
    case 'inside-out':
      return {
        fit,
        offenseMakeScale: 1 + 0.1 + fitSigned * 0.4,
        defenseMakeScale: 1 + fitSigned * 0.15,
        turnoverScale: 1 - 0.1,
        assistScale: 1 + fitSigned * 0.25,
        starMakeBonus: 0,
        starId: star?.playerId ?? null,
        threePointBias: 0.2 + fitSigned * 0.2,
        insideBias: 0.6 + fitSigned * 0.3,
      };
    case 'modern':
      return {
        fit,
        offenseMakeScale: 1 + fitSigned * 0.6 + coachLift,
        defenseMakeScale: 1 - 0.15 + fitSigned * 0.35,
        turnoverScale: 1 + 0.3,
        assistScale: 1 + fitSigned * 0.45,
        starMakeBonus: 0,
        starId: star?.playerId ?? null,
        threePointBias: 0.35 + fitSigned * 0.35,
        insideBias: 0.1,
      };
  }
}

export function initialSchemeFitState(
  teamId: string,
  schemeId: FranchiseSchemeId,
  roster: readonly HotSeatPlayer[],
  seasonYear: number,
  coachSchemeLevel = 0,
): SchemeFitState {
  const fitByPlayer: Record<string, number> = {};
  for (const player of roster) {
    const raw = playerSchemeFit(player, schemeId);
    fitByPlayer[player.playerId] = clamp(Math.round(raw + coachSchemeLevel), 5, 99);
  }
  return {
    teamId,
    schemeId,
    fitByPlayer,
    seasonsInScheme: 0,
    lastSeasonYear: seasonYear,
  };
}

export function growSchemeFit(
  current: SchemeFitState,
  roster: readonly HotSeatPlayer[],
  input: {
    readonly seasonYear: number;
    readonly minutesByPlayer: Readonly<Record<string, number>>;
    readonly identities?: ReadonlyMap<string, HistoricalIdentityProfile>;
    readonly coachDevelopment?: number;
  },
): { state: SchemeFitState; growthNotes: string[] } {
  const definition = SCHEME_DEFINITIONS[current.schemeId];
  const next: Record<string, number> = {};
  const notes: string[] = [];
  const seasons = Math.max(0, input.seasonYear - current.lastSeasonYear);
  for (const player of roster) {
    const existing =
      current.fitByPlayer[player.playerId] ?? playerSchemeFit(player, current.schemeId);
    const minutes = input.minutesByPlayer[player.playerId] ?? projectMinutes(player);
    const identity = input.identities?.get(player.playerId);
    const workEthic = (identity?.workEthicScore ?? 55) / 100;
    const ageFactor = player.age <= 24 ? 1 : player.age <= 28 ? 0.55 : 0.2;
    const reps = clamp(minutes / 30, 0, 1);
    const growthBase = definition.fitGrowth === 'developmental' ? 9 : 3.2;
    const ceiling =
      definition.fitGrowth === 'developmental'
        ? clamp(existing + 10 + ageFactor * 10, 5, 94)
        : clamp(existing + 3 + ageFactor * 3, 5, 92);
    const step =
      growthBase * ageFactor * reps * (0.55 + workEthic * 0.65) +
      (input.coachDevelopment !== undefined ? input.coachDevelopment / 100 : 0) * ageFactor * 2.5;
    const target = Math.min(ceiling, existing + step * Math.max(1, seasons));
    next[player.playerId] = clamp(round1(target), 5, 99);
    if (target - existing >= 0.5 && ageFactor > 0) {
      notes.push(
        `${player.displayName} ${existing.toFixed(0)} -> ${target.toFixed(0)} ${SCHEME_DEFINITIONS[current.schemeId].label} fit`,
      );
    }
  }
  return {
    state: {
      ...current,
      fitByPlayer: next,
      seasonsInScheme: current.seasonsInScheme + Math.max(1, seasons),
      lastSeasonYear: input.seasonYear,
    },
    growthNotes: notes.slice(0, 5),
  };
}
