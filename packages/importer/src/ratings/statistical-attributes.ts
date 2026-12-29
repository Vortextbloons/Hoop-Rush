import type {
  Confidence,
  ProvenanceKind,
  SimulationRatings,
  ReconstructedThreePointProfile,
} from '@hoop-rush/data-contracts';
import { clamp } from '../json.ts';
import {
  observed,
  possessionExposure,
  ratePer100,
  shootingRate,
  stabilizedRate,
  effectiveTrueShooting,
  usageFor,
  fieldPossessionExposure,
} from './season-evidence.ts';
import type { StatsRow } from './stats.ts';
import type { DerivationInput, SeasonContext } from './v2.ts';

export interface AttributeEstimate {
  value: number;
  kind: ProvenanceKind;
  fields: string[];
  confidence: Confidence;
  notesCode: string;
}

export interface ThreePointPriorEvidence {
  makes: number;
  attempts: number;
  priorRate?: number;
  priorAttempts?: number;
}

/**
 * Canonical three-point rating mapping. Every caller that wants a three-point
 * rating must use this function so accuracy, era correction, and the volume
 * boost stay in one place.
 */
export function threePointEvidence(
  stats: StatsRow,
  era: Pick<SeasonContext, 'pace' | 'league3PARate'>,
  prior?: ThreePointPriorEvidence,
): { value: number; accuracy: number; volume: number } | null {
  const made = observed(stats, 'tpm');
  const attempted = observed(stats, 'tpa');
  if (made === null || attempted === null || attempted <= 0) return null;
  const priorRate = prior?.priorRate ?? 0.35;
  const priorAttempts = prior?.priorAttempts ?? 100;
  const accuracy =
    (Math.min(made, attempted) + (prior?.makes ?? 0) + priorRate * priorAttempts) /
    (attempted + (prior?.attempts ?? 0) + priorAttempts);
  const volume = stabilizedRate(stats, 'tpa', 0, era.pace, 150);
  const threeEraCorrection = clamp(
    (0.355 - Math.min(0.355, 0.31 + era.league3PARate * 0.15)) * 0.25,
    0,
    0.01,
  );
  return {
    value: 62 + (accuracy + threeEraCorrection - 0.355) * 300 + Math.min(4, volume * 0.4),
    accuracy,
    volume,
  };
}

/**
 * Compresses values above `knee` logarithmically. Rate-based ratings (steal,
 * block, rebounds) used to clamp linearly at 100, so dozens of elite players
 * shared the maximum and their ordering was lost to truncation. The linear
 * scale below the knee — and therefore every median — is unchanged.
 */
function softCap(value: number, knee = 88): number {
  return value <= knee ? value : knee + 3 * Math.log1p(value - knee);
}

export function estimateAttributes(
  input: DerivationInput,
  reconstructed?: ReconstructedThreePointProfile,
): Record<keyof SimulationRatings, AttributeEstimate> {
  const { stats } = input;
  const pace = input.era.pace;
  const exposure = possessionExposure(stats, pace);
  const sample = exposure >= 1500 ? 'high' : exposure >= 400 ? 'medium' : 'low';
  const group =
    input.position === 'PG' || input.position === 'SG' ? 'G' : input.position === 'C' ? 'C' : 'F';
  const estimate = (
    value: number,
    fields: string[],
    kind: ProvenanceKind = 'derived',
    evidenceSample = exposure,
  ): AttributeEstimate => ({
    value: clamp(value, 0, 100),
    kind,
    fields,
    confidence:
      kind === 'estimated' || kind === 'reconstructed'
        ? 'low'
        : evidenceSample >= 1500
          ? 'high'
          : evidenceSample >= 400
            ? 'medium'
            : 'low',
    notesCode: kind === 'estimated' ? 'statistical-prior-v1' : 'attribute-evidence-v1',
  });
  const rate = (key: string, prior: number, priorExposure = 150) =>
    stabilizedRate(stats, key, prior, pace, priorExposure);
  const available = (key: string) => observed(stats, key) !== null;
  const usage = usageFor(stats, pace);
  const assists = rate('assists', 4.5);
  const secondary = rate('secondaryAssists', 0);
  const potential = rate('potentialAssists', assists);
  const creation = assists + secondary * 0.4 + Math.max(0, potential - assists) * 0.15;
  const creationWeight = clamp(creation / 8, 0.25, 1);
  const turnovers = rate('turnovers', 3);
  const expectedTurnovers = 1.5 + usage * 0.045 + creation * 0.12;
  const security = clamp((expectedTurnovers - turnovers) * 5, -12, 12);
  const ts = effectiveTrueShooting(stats, input.era.league3PARate);
  const ft = shootingRate(stats, 'ftm', 'fta', input.ratePriors?.freeThrowPctPrior ?? 0.76, 35);
  const ftRating = ft === null ? 68 : ft * 100;
  const zone = (
    made: string,
    attempted: string,
    prior: number,
    slope: number,
    fallback: number,
    fallbackFields = ['fgm', 'fga', 'tpm', 'tpa', 'minutes'],
  ) => {
    const accuracy = shootingRate(stats, made, attempted, prior, 100);
    const volume = ratePer100(stats, attempted, pace);
    return accuracy === null
      ? estimate(fallback, fallbackFields, 'estimated')
      : estimate(
          softCap(60 + (accuracy - prior) * slope + Math.min(14, (volume ?? 0) * 1.1)),
          [made, attempted, 'minutes'],
          'derived',
          (observed(stats, attempted) ?? 0) * 4,
        );
  };
  const fg2 =
    shootingRate(
      {
        ...stats,
        twoMade: available('fgm')
          ? (observed(stats, 'fgm') ?? 0) - (observed(stats, 'tpm') ?? 0)
          : null,
        twoAttempted: available('fga')
          ? (observed(stats, 'fga') ?? 0) - (observed(stats, 'tpa') ?? 0)
          : null,
      },
      'twoMade',
      'twoAttempted',
      0.51,
      60,
    ) ?? 0.51;
  const twoAttempts = Math.max(0, (observed(stats, 'fga') ?? 0) - (observed(stats, 'tpa') ?? 0));
  const twoVolume = exposure > 0 ? (twoAttempts * 100) / (exposure + 200) : 0;
  const twoScoring = clamp((twoVolume - 12) * 0.6, -4, 8);
  const insideFallback = 65 + clamp((fg2 - 0.51) * 110, -15, 20) + twoScoring;
  const midrangeFallback =
    60 +
    clamp(((ft ?? 0.72) - 0.72) * 45, -10, 10) +
    Math.max(0, twoScoring) * creationWeight * 0.75;
  const three = threePointEvidence(stats, input.era, {
    makes: 0,
    attempts: 0,
    priorRate: input.ratePriors?.threePointPctPrior ?? 0.35,
  });
  const threeEstimate =
    three === null
      ? estimate(
          reconstructed === undefined
            ? 30 + (ft ?? 0.7) * 25
            : 65 + (reconstructed.accuracyConservative - 0.355) * 300,
          reconstructed?.evidence.sourceFields ?? ['ftm', 'fta'],
          reconstructed === undefined ? 'estimated' : 'reconstructed',
        )
      : estimate(
          three.value,
          ['tpm', 'tpa', 'minutes'],
          'derived',
          (observed(stats, 'tpa') ?? 0) * 4,
        );
  const rebound = (key: string, chances: string, prior: number, slope: number) => {
    const chance = observed(stats, chances);
    const collected = observed(stats, key);
    const tracked = observed(
      stats,
      key === 'offensiveRebounds' ? 'trackedOffensiveRebounds' : 'trackedDefensiveRebounds',
    );
    const chanceAdjustment =
      chance !== null && tracked !== null && chance > 0
        ? clamp((tracked / chance - (key === 'offensiveRebounds' ? 0.45 : 0.65)) * 15, -5, 5)
        : 0;
    const fallback =
      (ratePer100(stats, 'rebounds', pace) ?? 9) * (key === 'offensiveRebounds' ? 0.25 : 0.75);
    return estimate(
      softCap(
        (key === 'offensiveRebounds' ? 48 : 60) +
          ((collected === null ? fallback : rate(key, prior, 1000)) - prior) * slope +
          chanceAdjustment,
      ),
      collected === null
        ? ['rebounds', 'minutes']
        : [key, 'minutes', ...(chance !== null ? [chances] : [])],
      collected === null ? 'estimated' : 'derived',
    );
  };
  // Steal/block/rebound rates get a long prior (1,000 possessions): at the
  // default 150, a bench player with a few hundred minutes could rate as the
  // league's best thief or offensive rebounder on noise alone.
  const steals = rate('steals', group === 'G' ? 1.6 : 1.1, 1000);
  const blocks = rate('blocks', group === 'C' ? 2 : 0.7, 1000);
  const fouls = rate('fouls', 3.8, 1000);
  const rimPct = observed(stats, 'defFgPct');
  const rimAttempts = observed(stats, 'defRimFga');
  const rimBaseline = observed(stats, 'leagueRimFgPct') ?? 0.62;
  const rimMargin =
    rimPct !== null && rimAttempts !== null && rimAttempts > 0
      ? ((rimBaseline - rimPct) * rimAttempts) / (rimAttempts + 100)
      : null;
  const honors = Array.isArray(stats.honors) ? stats.honors : [];
  const allDefense = honors.includes('DEF1') ? 1 : honors.includes('DEF2') ? 0.65 : 0;
  const interiorBase = group === 'C' ? 65 : group === 'F' ? 58 : 45;
  const blockReference = group === 'C' ? 2 : group === 'F' ? 1 : 0.5;
  const blockContainment = interiorBase + clamp((blocks - blockReference) * 10, -10, 28);
  const interior =
    rimMargin === null
      ? blockContainment
      : 0.6 * blockContainment + 0.4 * (interiorBase + clamp(rimMargin * 140, -15, 15));
  const deflections = ratePer100(stats, 'deflections', pace);
  const contests = ratePer100(stats, 'contestedShots3pt', pace);
  const hasPerimeter = deflections !== null || contests !== null;
  const perimeterPrior = 59 + clamp((steals - 1.5) * 8, -10, 16);
  const hustleExposure = fieldPossessionExposure(stats, 'deflections', pace);
  const hustleWeight = hustleExposure / (hustleExposure + 400);
  const perimeter = hasPerimeter
    ? perimeterPrior +
      0.6 *
        hustleWeight *
        (60 +
          clamp(((deflections ?? 2.5) - 2.5) * 5, -10, 14) +
          clamp(((contests ?? 3) - 3) * 2, -6, 8) -
          perimeterPrior)
    : perimeterPrior;
  const boxouts = ratePer100(stats, 'boxOuts', pace);
  // Defensive IQ uses discipline and All-Defense honors — steals/blocks already carry their own
  // ratings. The foul rate takes the same long prior as the other rates, and
  // the boxout term is capped lower: at the old weights a low-minute player
  // could top the league on a quiet foul column and a brief boxout sample.
  const defensiveDiscipline =
    69 +
    allDefense * 11 +
    clamp((3.8 - fouls) * 3, -12, 8) +
    (boxouts === null ? 0 : clamp((boxouts - 1.5) * 1, -2, 3) * hustleWeight);
  const drives = ratePer100(stats, 'drives', pace);
  const speed = observed(stats, 'avgSpeed');
  const height = input.heightInches ?? 78;
  const mass =
    input.weightLbs != null && input.weightLbs > 0 ? input.weightLbs * (78 / height) ** 2 : null;
  const jump = observed(stats, 'maxVerticalInches');
  const ageDecline = input.age == null ? 0 : clamp((input.age - 28) * 0.7, 0, 8);
  const sizeAdjustment =
    clamp((78 - height) * 0.5, -4, 4) + (mass === null ? 0 : clamp((220 - mass) * 0.04, -3, 3));
  const speedPrior =
    (group === 'G' ? 72 : group === 'F' ? 68 : 58) + sizeAdjustment * 0.8 - ageDecline;
  const verticalSize =
    clamp((76 - height) * 0.8, -6, 5) +
    (mass === null ? 0 : clamp((205 - mass) * 0.045, -3.5, 3.5));
  const rimFinish = shootingRate(stats, 'insideFgm', 'insideFga', 0.62, 150);
  const verticalPrior =
    (group === 'C' ? 63 : 66) +
    clamp(verticalSize, -8, 8) * (rimFinish === null ? 1 : 0.4) -
    ageDecline * 1.3;
  const driveExposure = fieldPossessionExposure(stats, 'drives', pace);
  const driveWeight = driveExposure / (driveExposure + 400);
  const rimPrior = group === 'C' ? 7 : 4;
  const rimPressure =
    rimFinish === null ? 0 : clamp((rate('insideFga', rimPrior, 600) - rimPrior) * 1.5, -3, 8);
  const lift = rimFinish === null ? 0 : clamp((rimFinish - 0.62) * 65, -6, 9);
  const result: Record<keyof SimulationRatings, AttributeEstimate> = {
    insideScoring: zone('insideFgm', 'insideFga', 0.62, 125, insideFallback),
    closeShot: zone('closeFgm', 'closeFga', 0.44, 140, 60 + (fg2 - 0.51) * 90),
    midrange: zone('midFgm', 'midFga', 0.42, 165, midrangeFallback, [
      'ftm',
      'fta',
      'fga',
      'tpa',
      'minutes',
      'assists',
      ...(available('secondaryAssists') ? ['secondaryAssists', 'passingMinutes'] : []),
      ...(available('potentialAssists') ? ['potentialAssists', 'passingMinutes'] : []),
    ]),
    threePoint: threeEstimate,
    freeThrow: estimate(
      ftRating,
      ft === null ? ['prior'] : ['ftm', 'fta'],
      ft === null ? 'estimated' : 'derived',
      (observed(stats, 'fta') ?? 0) * 6,
    ),
    passing: estimate(
      60 + (Math.min(creation, 10) - 4.5) * 3.8 + Math.sqrt(Math.max(0, creation - 10)) * 3,
      [
        'assists',
        'minutes',
        ...(available('potentialAssists') ? ['potentialAssists'] : []),
        ...(available('secondaryAssists') ? ['secondaryAssists'] : []),
      ],
      available('assists') ? 'derived' : 'estimated',
    ),
    ballHandling: estimate(
      60 +
        clamp((usage - 18) * 1.25, -10, 21) * creationWeight +
        security * 0.65 +
        (drives === null ? 0 : clamp((drives - 10) * 0.3, -3, 3) * driveWeight),
      [
        'usageRate',
        'fga',
        'fta',
        'turnovers',
        'assists',
        'minutes',
        ...(available('secondaryAssists') ? ['secondaryAssists', 'passingMinutes'] : []),
        ...(available('potentialAssists') ? ['potentialAssists', 'passingMinutes'] : []),
        ...(drives === null ? [] : ['drives', 'drivesMinutes']),
      ],
      available('turnovers') ? 'derived' : 'estimated',
    ),
    // Creation volume carries the rating: efficient low-usage spot-up play
    // alone used to outscore the league's actual offensive organizers, whose
    // turnovers are penalized against an expected-turnover line that ignores
    // how much creation their usage involves.
    offensiveIq: estimate(
      60 +
        clamp((creation - 6) * 1.1, -6, 14) +
        security * 0.7 +
        clamp(((ts ?? 0.565) - 0.565) * 55, -8, 8) +
        clamp((creation / Math.max(12, usage) - 0.2) * 25, -5, 5),
      ['assists', 'turnovers', 'fga', 'fta', 'tsPct', 'minutes'],
      available('turnovers') ? 'derived' : 'estimated',
    ),
    offensiveRebound: rebound('offensiveRebounds', 'offRebChances', 2.3, 6),
    defensiveRebound: rebound('defensiveRebounds', 'defRebChances', 6.5, 5),
    interiorDefense: estimate(
      softCap(interior + allDefense * (group === 'C' ? 6 : group === 'F' ? 10 : 2)),
      rimMargin === null
        ? ['blocks', 'minutes', 'position']
        : ['defFgPct', 'defRimFga', 'blocks', 'minutes', 'position'],
      rimMargin === null ? 'estimated' : 'derived',
      (rimAttempts ?? 0) * 5,
    ),
    perimeterDefense: estimate(
      softCap(perimeter + allDefense * (group === 'C' ? 2 : clamp((92 - perimeter) * 0.6, 6, 20))),
      hasPerimeter
        ? ['steals', 'deflections', 'contestedShots3pt', 'hustleMinutes', 'minutes']
        : ['steals', 'minutes'],
      'estimated',
    ),
    steal: estimate(
      softCap(60 + (steals - 1.5) * 17),
      ['steals', 'minutes'],
      available('steals') ? 'derived' : 'estimated',
    ),
    block: estimate(
      softCap(60 + (blocks - 1) * 13),
      ['blocks', 'minutes'],
      available('blocks') ? 'derived' : 'estimated',
    ),
    defensiveIq: estimate(
      defensiveDiscipline,
      ['fouls', 'minutes', ...(boxouts === null ? [] : ['boxOuts', 'hustleMinutes'])],
      'estimated',
    ),
    speed: estimate(
      speedPrior +
        rimPressure * 0.9 +
        (speed === null ? 0 : clamp((speed - 4.25) * 4, -4, 4)) +
        (drives === null ? 0 : clamp((drives - 5) * 0.2, -2, 2) * driveWeight),
      [
        'position',
        'heightInches',
        'weightLbs',
        'age',
        ...(rimFinish === null ? [] : ['insideFga', 'minutes']),
        ...(speed === null ? [] : ['avgSpeed']),
        ...(drives === null ? [] : ['drives', 'drivesMinutes']),
      ],
      'estimated',
    ),
    strength: estimate(
      mass === null ? 62 : 65 + (mass - 220) * 0.4,
      ['heightInches', 'weightLbs'],
      'estimated',
    ),
    vertical: estimate(
      jump === null ? verticalPrior + rimPressure + lift : 70 + (jump - 28) * 2,
      jump === null
        ? [
            'position',
            'heightInches',
            'weightLbs',
            'age',
            ...(rimFinish === null ? [] : ['insideFgm', 'insideFga', 'minutes']),
          ]
        : ['maxVerticalInches'],
      jump === null ? 'estimated' : 'derived',
      jump === null ? 0 : 1500,
    ),
  };
  if (allDefense > 0) {
    for (const key of ['interiorDefense', 'perimeterDefense', 'defensiveIq'] as const) {
      result[key].fields.push('honors');
    }
  }
  for (const estimate of Object.values(result))
    if (estimate.kind === 'derived' && sample === 'low') estimate.confidence = 'low';
  if (reconstructed !== undefined && result.threePoint.kind === 'reconstructed') {
    result.threePoint.confidence = reconstructed.confidence;
    result.threePoint.notesCode = 'three-point-reconstruction-v1';
  }
  return result;
}
