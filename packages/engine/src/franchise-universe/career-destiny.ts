import type {
  BoomOrBustOutcome,
  PlayerId,
  ProgressionTrajectory,
  ProspectHiddenArc,
  Seed,
  UniverseDestinyMode,
} from '@hoop-rush/data-contracts';
import { assignProgressionTrajectory, careerPotentialOverall, resolveCareerTrajectoryProfile } from '../progression/index.ts';
import { createRng } from '../sim/rng.ts';
import type { HistoricalCareerFacts } from './prospect-identity.ts';
import { universeProgressionCareerSeed } from './seeds.ts';
import { interpolateUniverseSlider } from './universe-settings.ts';
import type { UniverseHistoricalCatalog } from './scenarios/types.ts';

/**
 * Blended-destiny seeding for real catalog players. A player's packaged
 * career arc (season-by-season OVR across the historical catalog) biases —
 * never locks — their hidden trajectory and ceiling. The Destiny Dial
 * picks the blend weight: true-history mostly follows the arc,
 * alternate-timeline flips a weighted coin per player, and wild-card is
 * exactly the legacy behavior (weighted-random trajectory, formula
 * ceiling) so absent-dial saves keep their seeded results.
 */

interface CareerArcSeason {
  readonly seasonYear: number;
  readonly ovr: number;
  readonly gamesPlayed: number | null;
  readonly minutesPerGame: number | null;
}

export interface CareerArc {
  readonly playerId: PlayerId;
  readonly seasons: readonly CareerArcSeason[];
}

/** Group every catalog season by player into sorted career arcs. */
export function buildCareerArcIndex(catalog: UniverseHistoricalCatalog): ReadonlyMap<PlayerId, CareerArc> {
  const byPlayer = new Map<PlayerId, Map<number, CareerArcSeason>>();
  for (const season of catalog.seasons) {
    for (const team of season.teams) {
      for (const player of team.roster) {
        let years = byPlayer.get(player.playerId);
        if (years === undefined) {
          years = new Map();
          byPlayer.set(player.playerId, years);
        }
        const existing = years.get(season.seasonYear);
        const entry: CareerArcSeason = {
          seasonYear: season.seasonYear,
          ovr: player.summaryRatings.overallRating,
          gamesPlayed: player.anchors?.gamesPlayed ?? null,
          minutesPerGame: player.anchors?.minutesPerGame ?? null,
        };
        if (existing === undefined || entry.ovr > existing.ovr) years.set(season.seasonYear, entry);
      }
    }
  }
  const index = new Map<PlayerId, CareerArc>();
  for (const [playerId, years] of byPlayer) {
    index.set(playerId, { playerId, seasons: [...years.values()].sort((a, b) => a.seasonYear - b.seasonYear) });
  }
  return index;
}

interface ArcDestiny {
  readonly hiddenArc: ProspectHiddenArc;
  readonly trajectory: ProgressionTrajectory;
  readonly boomOrBustOutcome: BoomOrBustOutcome | null;
  readonly peakOvr: number;
  readonly peakIndex: number;
  readonly spanYears: number;
  /** 0..1 from how many catalog seasons back the classification. */
  readonly confidence: number;
}

/** Classify a real career arc into the hidden-arc vocabulary the engine speaks. */
function classifyCareerArc(arc: CareerArc): ArcDestiny {
  const seasons = arc.seasons;
  const first = seasons[0];
  const last = seasons[seasons.length - 1];
  let peakOvr = -1;
  let peakIndex = 0;
  seasons.forEach((season, index) => {
    if (season.ovr > peakOvr) {
      peakOvr = season.ovr;
      peakIndex = index;
    }
  });
  const firstOvr = first?.ovr ?? 0;
  const lastOvr = last?.ovr ?? firstOvr;
  const peakDelta = peakOvr - firstOvr;
  const declineFromPeak = peakOvr - lastOvr;
  const spanYears = last && first ? last.seasonYear - first.seasonYear : 0;
  const count = seasons.length;
  const confidence = count >= 6 ? 1 : count === 5 ? 0.85 : count === 4 ? 0.7 : count === 3 ? 0.5 : count === 2 ? 0.3 : 0;

  let hiddenArc: ProspectHiddenArc = 'Steady';
  let trajectory: ProgressionTrajectory = 'Steady';
  let boomOrBustOutcome: BoomOrBustOutcome | null = null;
  if (count >= 3 && peakDelta >= 7 && peakIndex <= 2 && declineFromPeak >= 5 && spanYears <= 8) {
    // Rocketed early, then faded — the trap arc: grows fast to his real
    // peak ceiling, then the normal aging curves take over.
    hiddenArc = 'Flash in the Pan';
    trajectory = 'Boom-or-Bust';
    boomOrBustOutcome = 'boom';
  } else if (peakDelta >= 10 && peakIndex <= 3) {
    hiddenArc = 'Prodigy';
    trajectory = 'Prodigy';
  } else if (peakDelta >= 8 && peakIndex >= 4) {
    hiddenArc = 'Late Bloomer';
    trajectory = 'Late Bloomer';
  } else if (spanYears >= 12 && declineFromPeak <= 9 && peakDelta >= 2) {
    hiddenArc = 'Ageless Ironman';
    trajectory = 'Ageless Ironman';
  } else if (peakDelta >= 14) {
    hiddenArc = 'Boom-or-Bust';
    trajectory = 'Boom-or-Bust';
  } else if (count >= 3 && peakDelta <= 7 && declineFromPeak >= 3 && spanYears <= 9) {
    hiddenArc = 'Boom-or-Bust';
    trajectory = 'Boom-or-Bust';
    boomOrBustOutcome = 'bust';
  }
  // Otherwise Steady: low-delta careers plateau at their real peak via the
  // ceiling anchor in resolvePlayerDestiny (the Early Plateau path).
  return { hiddenArc, trajectory, boomOrBustOutcome, peakOvr, peakIndex, spanYears, confidence };
}

/** Whole-career availability facts for historical identity derivation. */
export function careerFactsFromArc(arc: CareerArc): HistoricalCareerFacts {
  let totalGames = 0;
  let peakMinutesPerGame = 0;
  let lowAvailabilitySeasons = 0;
  let ironSeasons = 0;
  for (const season of arc.seasons) {
    const games = season.gamesPlayed ?? 0;
    totalGames += games;
    peakMinutesPerGame = Math.max(peakMinutesPerGame, season.minutesPerGame ?? 0);
    if (games >= 1 && games <= 55) lowAvailabilitySeasons += 1;
    if (games >= 70) ironSeasons += 1;
  }
  return { catalogSeasons: arc.seasons.length, totalGames, peakMinutesPerGame, lowAvailabilitySeasons, ironSeasons };
}

interface PlayerDestinyInput {
  readonly runSeed: Seed;
  readonly playerId: PlayerId;
  readonly age: number;
  readonly overall: number;
  /** Season being built; locates the player inside his arc. */
  readonly seasonYear?: number;
  readonly arc?: CareerArc;
  /** Legacy destiny dial; `historyDrift` wins when both are supplied. */
  readonly destiny?: UniverseDestinyMode;
  /** History-drift slider position (0–100); the three exact stops reproduce the legacy modes. */
  readonly historyDrift?: number;
}

interface PlayerDestiny {
  readonly trajectory: ProgressionTrajectory;
  readonly potentialOverall: number;
  readonly boomOrBustOutcome: BoomOrBustOutcome | null;
  readonly hiddenArc: ProspectHiddenArc | null;
  readonly destinyWeight: number;
  readonly leap: boolean;
}

interface HistoryDriftCoefficients {
  readonly drift: number;
  /** Chance to use a classified historical path, before multiplying by confidence. */
  readonly anchorChance: number;
  /** Share of the remaining real peak headroom kept for anchored players. */
  readonly anchoredHeadroomShare: number;
  /** Share of formula headroom kept for unanchored players. */
  readonly formulaHeadroomShare: number;
  /** Extra leap chance for eligible young players. */
  readonly leapChance: number;
  /** At 100 the resolver takes the legacy Wild Card early return. */
  readonly wildCard: boolean;
}

/**
 * History-drift coefficients. The exact stops reproduce the legacy modes
 * (0 = True History, 50 = Alternate Timeline, 100 = Wild Card); between
 * stops each row interpolates linearly within its half of the slider, so
 * more drift always reduces historical influence. Formula (arc-less)
 * headroom is monotonic in drift (0.58 / 0.72 / 1.0 stops): sliding toward
 * Wild Card smoothly unlocks more upside instead of dipping at the middle
 * stop. The middle stop also offers the rare leap.
 */
export function historyDriftCoefficients(driftInput: number): HistoryDriftCoefficients {
  const drift = Math.min(100, Math.max(0, Math.round(driftInput)));
  return {
    drift,
    anchorChance: interpolateUniverseSlider(drift, 0.9, 0.55, 0),
    anchoredHeadroomShare: interpolateUniverseSlider(drift, 1, 0.7, 0.7),
    formulaHeadroomShare: interpolateUniverseSlider(drift, 0.58, 0.72, 1),
    leapChance: interpolateUniverseSlider(drift, 0, 1 / 15, 0),
    wildCard: drift === 100,
  };
}

function historyDriftForInput(input: PlayerDestinyInput): number {
  if (input.historyDrift !== undefined) return input.historyDrift;
  const destiny = input.destiny ?? 'wild-card';
  return destiny === 'true-history' ? 0 : destiny === 'alternate-timeline' ? 50 : 100;
}

/**
 * Resolve one real player's seeded trajectory + ceiling. Wild-card drift
 * (and arc-less players) reproduce the legacy streams exactly. Anchored
 * players use their real peak as the ceiling (no headroom once the build
 * season is past their real peak year), with a small wiggle. Seeded draw
 * order is unchanged at every drift value: the destiny RNG is only created
 * past the Wild Card return, and the leap draws last.
 */
export function resolvePlayerDestiny(input: PlayerDestinyInput): PlayerDestiny {
  const careerSeed = universeProgressionCareerSeed(input.runSeed, input.playerId);
  const legacyTrajectory = assignProgressionTrajectory(careerSeed, input.playerId);
  const legacyProfile = resolveCareerTrajectoryProfile(careerSeed, input.playerId, legacyTrajectory);
  const formulaPotential = careerPotentialOverall(
    input.overall,
    input.age,
    legacyProfile,
    createRng(`${careerSeed}:potential:${input.playerId}`),
  );
  const legacyOutcome = legacyTrajectory === 'Boom-or-Bust' ? legacyProfile.boomOrBustOutcome : null;
  const legacy: PlayerDestiny = {
    trajectory: legacyTrajectory,
    potentialOverall: formulaPotential,
    boomOrBustOutcome: legacyOutcome,
    hiddenArc: null,
    destinyWeight: 0,
    leap: false,
  };
  const coefficients = historyDriftCoefficients(historyDriftForInput(input));
  if (coefficients.wildCard) return legacy;

  // Drift compresses every ceiling toward the player's actual current
  // overall in the middle of the slider: destiny biases outcomes instead
  // of guaranteeing the generous legacy formula headroom at 19. At drift 0
  // the share is 1, which reproduces the legacy True History potential.
  const temper = (potential: number): number =>
    coefficients.formulaHeadroomShare === 1
      ? potential
      : Math.min(99, Math.max(input.overall, Math.round(input.overall + (potential - input.overall) * coefficients.formulaHeadroomShare)));

  const rng = createRng(`${careerSeed}:destiny:${input.playerId}`);
  const classified = input.arc === undefined || input.arc.seasons.length === 0 ? null : classifyCareerArc(input.arc);
  const weight = classified === null ? 0 : coefficients.anchorChance * classified.confidence;

  let result: PlayerDestiny;
  if (classified !== null && weight > 0 && rng.next() < weight) {
    const trajectory = classified.trajectory;
    let boomOrBustOutcome: BoomOrBustOutcome | null = null;
    if (trajectory === 'Boom-or-Bust') {
      boomOrBustOutcome =
        classified.boomOrBustOutcome ?? resolveCareerTrajectoryProfile(careerSeed, input.playerId, trajectory).boomOrBustOutcome;
    }
    const seasons = (input.arc as CareerArc).seasons;
    let currentIndex = seasons.length - 1;
    if (input.seasonYear !== undefined) {
      const found = seasons.findIndex((season) => season.seasonYear === input.seasonYear);
      currentIndex = found >= 0 ? found : seasons.filter((season) => season.seasonYear < (input.seasonYear as number)).length;
    }
    const destinyCeiling = currentIndex >= classified.peakIndex ? input.overall : classified.peakOvr;
    const anchoredCeiling =
      coefficients.anchoredHeadroomShare === 1
        ? destinyCeiling
        : Math.round(input.overall + (destinyCeiling - input.overall) * coefficients.anchoredHeadroomShare);
    const wiggle = Math.round((rng.next() + rng.next() - 1) * 2 * (1 - weight) * 3);
    const potentialOverall = Math.min(99, Math.max(input.overall, anchoredCeiling + wiggle));
    result = { trajectory, potentialOverall, boomOrBustOutcome, hiddenArc: classified.hiddenArc, destinyWeight: weight, leap: false };
  } else {
    result = { ...legacy, potentialOverall: temper(formulaPotential) };
  }

  // Hidden leap: rare eruption for a young player whose destiny otherwise
  // reads ordinary — the #44 pick who becomes a star. The chance peaks at
  // the Alternate Timeline stop and tapers to zero at both extremes; with
  // no chance there is no draw, matching the legacy stops exactly.
  if (coefficients.leapChance > 0 && input.age <= 22 && result.potentialOverall < input.overall + 13) {
    if (rng.next() < coefficients.leapChance) {
      result = { ...result, potentialOverall: Math.min(99, input.overall + 14 + rng.nextInt(0, 4)), leap: true };
    }
  }
  return result;
}
