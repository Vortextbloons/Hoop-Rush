import type { Confidence, ProvenanceKind, SimulationRatings, ReconstructedThreePointProfile } from '@hoop-rush/data-contracts';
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

export function threePointEvidence(
  stats: StatsRow,
  era: Pick<SeasonContext, 'pace' | 'league3PARate'>,
  prior?: ThreePointPriorEvidence,
): { value: number; accuracy: number; volume: number } | null {
  const made = observed(stats, 'tpm');
  const attempted = observed(stats, 'tpa');
  if (made === null || attempted === null || attempted <= 0) return null;
  const priorRate = prior?.priorRate ?? 0.35;
  const priorAttempts = prior?.priorAttempts ?? 250;
  const accuracy =
    (Math.min(made, attempted) + (prior?.makes ?? 0) + priorRate * priorAttempts) / (attempted + (prior?.attempts ?? 0) + priorAttempts);
  const volume = stabilizedRate(stats, 'tpa', 0, era.pace, 150);
  const threeEraCorrection = clamp((0.355 - Math.min(0.355, 0.31 + era.league3PARate * 0.15)) * 0.25, 0, 0.01);
  const lowAttemptPenalty = attempted < 400 ? ((400 - attempted) / 400) * 12 : 0;
  return { value: 64 + (accuracy + threeEraCorrection - 0.355) * 390 + Math.min(5, volume * 0.4) - lowAttemptPenalty, accuracy, volume };
}

function softCap(value: number, knee = 88): number {
  return value <= knee ? value : knee + 3 * Math.log1p(value - knee);
}

function tailStretch(value: number, highKnee: number, lowKnee: number, highFactor = 1.6, lowFactor = 1.35): number {
  if (value > highKnee) return highKnee + (value - highKnee) * highFactor;
  if (value < lowKnee) return lowKnee - (lowKnee - value) * lowFactor;
  return value;
}

export function estimateAttributes(
  input: DerivationInput,
  reconstructed?: ReconstructedThreePointProfile,
): Record<keyof SimulationRatings, AttributeEstimate> {
  const { stats } = input;
  const pace = input.era.pace;
  const exposure = possessionExposure(stats, pace);
  const sample = exposure >= 1500 ? 'high' : exposure >= 400 ? 'medium' : 'low';
  const group = input.position === 'PG' || input.position === 'SG' ? 'G' : input.position === 'C' ? 'C' : 'F';
  const estimate = (value: number, fields: string[], kind: ProvenanceKind = 'derived', evidenceSample = exposure): AttributeEstimate => ({
    value: clamp(value, 0, 100),
    kind,
    fields,
    confidence:
      kind === 'estimated' || kind === 'reconstructed' ? 'low' : evidenceSample >= 1500 ? 'high' : evidenceSample >= 400 ? 'medium' : 'low',
    notesCode: kind === 'estimated' ? 'statistical-prior-v1' : 'attribute-evidence-v1',
  });
  const rate = (key: string, prior: number, priorExposure = 150) => stabilizedRate(stats, key, prior, pace, priorExposure);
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
  const fg2Prior = input.era.league2pPct ?? clamp(0.46 + (100 - pace) * 0.0015 + input.era.league3PARate * 0.16, 0.42, 0.54);
  const zone = (
    made: string,
    attempted: string,
    prior: number,
    slope: number,
    fallback: number,
    fallbackFields = ['fgm', 'fga', 'tpm', 'tpa', 'minutes'],
  ) => {
    const scaledPrior = prior * clamp(fg2Prior / 0.51, 0.85, 1.08);
    const accuracy = shootingRate(stats, made, attempted, scaledPrior, 150);
    const volume = ratePer100(stats, attempted, pace);
    return accuracy === null
      ? estimate(fallback, fallbackFields, 'estimated')
      : estimate(
          softCap(60 + (accuracy - scaledPrior) * slope + Math.min(14, (volume ?? 0) * 1.1)),
          [made, attempted, 'minutes'],
          'derived',
          (observed(stats, attempted) ?? 0) * 4,
        );
  };
  const fg2 =
    shootingRate(
      {
        ...stats,
        twoMade: available('fgm') ? (observed(stats, 'fgm') ?? 0) - (observed(stats, 'tpm') ?? 0) : null,
        twoAttempted: available('fga') ? (observed(stats, 'fga') ?? 0) - (observed(stats, 'tpa') ?? 0) : null,
      },
      'twoMade',
      'twoAttempted',
      fg2Prior,
      60,
    ) ?? fg2Prior;
  const twoAttempts = Math.max(0, (observed(stats, 'fga') ?? 0) - (observed(stats, 'tpa') ?? 0));
  const twoVolume = exposure > 0 ? (twoAttempts * 100) / (exposure + 200) : 0;
  const twoScoring = clamp((twoVolume - 12) * 0.6, -4, 8);
  const insideFallback = 65 + clamp((fg2 - fg2Prior) * 110, -15, 20) + twoScoring;
  const midrangeFallback = 60 + clamp(((ft ?? 0.72) - 0.72) * 40, -10, 10) + Math.max(0, twoScoring) * creationWeight * 0.75;
  const three = threePointEvidence(stats, input.era, { makes: 0, attempts: 0, priorRate: input.ratePriors?.threePointPctPrior ?? 0.35 });
  const threeEstimate =
    three === null
      ? estimate(
          reconstructed === undefined ? 30 + (ft ?? 0.7) * 25 : 65 + (reconstructed.accuracyConservative - 0.355) * 300,
          reconstructed?.evidence.sourceFields ?? ['ftm', 'fta'],
          reconstructed === undefined ? 'estimated' : 'reconstructed',
        )
      : estimate(three.value, ['tpm', 'tpa', 'minutes'], 'derived', (observed(stats, 'tpa') ?? 0) * 4);
  const rebound = (key: string, chances: string, prior: number, slope: number) => {
    const chance = observed(stats, chances);
    const collected = observed(stats, key);
    const tracked = observed(stats, key === 'offensiveRebounds' ? 'trackedOffensiveRebounds' : 'trackedDefensiveRebounds');
    const chanceAdjustment =
      chance !== null && tracked !== null && chance > 0
        ? clamp((tracked / chance - (key === 'offensiveRebounds' ? 0.45 : 0.65)) * 15, -5, 5)
        : 0;
    const fallback = (ratePer100(stats, 'rebounds', pace) ?? 9) * (key === 'offensiveRebounds' ? 0.25 : 0.75);
    return estimate(
      softCap(
        (key === 'offensiveRebounds' ? 48 : 60) +
          ((collected === null ? fallback : rate(key, prior, 1000)) - prior) * slope +
          chanceAdjustment,
      ),
      collected === null ? ['rebounds', 'minutes'] : [key, 'minutes', ...(chance !== null ? [chances] : [])],
      collected === null ? 'estimated' : 'derived',
    );
  };
  const honors = Array.isArray(stats.honors) ? stats.honors : [];
  const allDefense = honors.includes('DEF1') ? 1 : honors.includes('DEF2') ? 0.65 : 0;
  const drebPer100 = ratePer100(stats, 'defensiveRebounds', pace) ?? (ratePer100(stats, 'rebounds', pace) ?? 9) * 0.75;
  const blocks = available('blocks')
    ? rate('blocks', group === 'C' ? 2 : 0.7, 1000)
    : (group === 'C' ? 2.2 : group === 'F' ? 1.0 : 0.5) +
      0.6 * (clamp((drebPer100 - 7) * 0.35, -0.5, 2.2) + clamp(((input.heightInches ?? 78) - 78) * 0.35, -0.7, 1.4) + allDefense * 0.8);
  const steals = available('steals')
    ? rate('steals', group === 'G' ? 1.6 : 1.1, 1000)
    : (group === 'G' ? 1.6 : group === 'F' ? 1.1 : 0.8) + 0.6 * (clamp((drebPer100 - 7) * 0.08, -0.3, 0.8) + allDefense * 0.5);
  const fouls = rate('fouls', 3.8, 1000);
  const rimPct = observed(stats, 'defFgPct');
  const rimAttempts = observed(stats, 'defRimFga');
  const rimBaseline = observed(stats, 'leagueRimFgPct') ?? 0.62;
  const rimMargin =
    rimPct !== null && rimAttempts !== null && rimAttempts > 0 ? ((rimBaseline - rimPct) * rimAttempts) / (rimAttempts + 100) : null;
  const interiorBase = group === 'C' ? 65 : group === 'F' ? 58 : 45;
  const blockReference = group === 'C' ? 2 : group === 'F' ? 1 : 0.5;
  const blockContainment = interiorBase + clamp((blocks - blockReference) * 10, -10, 28);
  const interior = rimMargin === null ? blockContainment : 0.6 * blockContainment + 0.4 * (interiorBase + clamp(rimMargin * 140, -15, 15));
  const deflections = ratePer100(stats, 'deflections', pace);
  const contests = ratePer100(stats, 'contestedShots3pt', pace);
  const hasPerimeter = deflections !== null || contests !== null;
  const perimeterPrior = 62 + clamp((steals - 1.5) * 8, -10, 16);
  const hustleExposure = fieldPossessionExposure(stats, 'deflections', pace);
  const hustleWeight = hustleExposure / (hustleExposure + 400);
  const perimeter = hasPerimeter
    ? perimeterPrior +
      0.6 *
        hustleWeight *
        (60 + clamp(((deflections ?? 2.5) - 2.5) * 5, -10, 14) + clamp(((contests ?? 3) - 3) * 2, -6, 8) - perimeterPrior)
    : perimeterPrior;
  const boxouts = ratePer100(stats, 'boxOuts', pace);
  const defensiveDiscipline =
    66 + allDefense * 13 + clamp((3.8 - fouls) * 5, -16, 12) + (boxouts === null ? 0 : clamp((boxouts - 1.5) * 1.5, -3, 5) * hustleWeight);
  const drives = ratePer100(stats, 'drives', pace);
  const speed = observed(stats, 'avgSpeed');
  const height = input.heightInches ?? 78;
  const mass = input.weightLbs != null && input.weightLbs > 0 ? input.weightLbs * (78 / height) ** 2 : null;
  const jump = observed(stats, 'maxVerticalInches');
  const ageValue = input.age ?? 26;
  const development = ageValue < 24 ? (24 - ageValue) * 0.8 : 0;
  const declineBase = ageValue > 28 ? (ageValue - 28) * 0.5 + Math.pow(Math.max(0, ageValue - 33), 1.35) * 0.85 : 0;
  const declineScale = group === 'G' ? 1.25 : group === 'C' ? 0.8 : 1;
  const ageDecline = clamp(development + declineBase * declineScale, 0, 14);
  const sizeAdjustment = clamp((78 - height) * 0.5, -4, 4) + (mass === null ? 0 : clamp((220 - mass) * 0.04, -3, 3));
  const speedPrior = (group === 'G' ? 72 : group === 'F' ? 68 : 58) + sizeAdjustment * 1.1 - ageDecline;
  const verticalSize = clamp((76 - height) * 1.1, -8, 7) + (mass === null ? 0 : clamp((205 - mass) * 0.07, -5, 5));
  const rimFinish = shootingRate(stats, 'insideFgm', 'insideFga', 0.62, 150);
  const verticalPrior = (group === 'C' ? 63 : 66) + clamp(verticalSize, -8, 8) * (rimFinish === null ? 1 : 0.4) - ageDecline * 1.3;
  const driveExposure = fieldPossessionExposure(stats, 'drives', pace);
  const driveWeight = driveExposure / (driveExposure + 400);
  const rimPrior = group === 'C' ? 7 : 4;
  const rimPressure = rimFinish === null ? 0 : clamp((rate('insideFga', rimPrior, 600) - rimPrior) * 1.5, -3, 8);
  const lift = rimFinish === null ? 0 : clamp((rimFinish - 0.62) * 65, -6, 9);
  const result = {
    insideScoring: zone('insideFgm', 'insideFga', 0.62, 125, insideFallback),
    // (extended ratings are assigned below)
    closeShot: zone('closeFgm', 'closeFga', 0.44, 140, 60 + (fg2 - fg2Prior) * 90),
    midrange: zone('midFgm', 'midFga', 0.42, 205, midrangeFallback, [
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
    offensiveIq: estimate(
      60 +
        clamp((creation - 6) * 1.1, -6, 14) +
        security * 0.7 +
        clamp(((ts ?? 0.565) - 0.565) * 55, -8, 8) +
        clamp((creation / Math.max(12, usage) - 0.2) * 25, -5, 5),
      ['assists', 'turnovers', 'fga', 'fta', 'tsPct', 'minutes'],
      available('turnovers') ? 'derived' : 'estimated',
    ),
    offensiveRebound: rebound('offensiveRebounds', 'offRebChances', 2.3, 7.5),
    defensiveRebound: rebound('defensiveRebounds', 'defRebChances', 6.5, 6),
    interiorDefense: estimate(
      softCap(interior + allDefense * (group === 'C' ? 6 : group === 'F' ? 10 : 2)),
      rimMargin === null ? ['blocks', 'minutes', 'position'] : ['defFgPct', 'defRimFga', 'blocks', 'minutes', 'position'],
      rimMargin === null ? 'estimated' : 'derived',
      (rimAttempts ?? 0) * 5,
    ),
    perimeterDefense: estimate(
      softCap(perimeter + allDefense * (group === 'C' ? 2 : clamp((92 - perimeter) * 0.6, 6, 20))),
      hasPerimeter ? ['steals', 'deflections', 'contestedShots3pt', 'hustleMinutes', 'minutes'] : ['steals', 'minutes'],
      'estimated',
    ),
    steal: estimate(softCap(60 + (steals - 1.5) * 17), ['steals', 'minutes'], available('steals') ? 'derived' : 'estimated'),
    block: estimate(softCap(60 + (blocks - 1) * 13), ['blocks', 'minutes'], available('blocks') ? 'derived' : 'estimated'),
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
      mass === null ? 62 : clamp(62 + (mass - 220) * 0.22 + (mass - (group === 'C' ? 245 : group === 'F' ? 225 : 200)) * 0.18, 30, 97),
      ['heightInches', 'weightLbs'],
      'estimated',
    ),
    vertical: estimate(
      jump === null ? verticalPrior + rimPressure + lift : 70 + (jump - 28) * 2,
      jump === null
        ? ['position', 'heightInches', 'weightLbs', 'age', ...(rimFinish === null ? [] : ['insideFgm', 'insideFga', 'minutes'])]
        : ['maxVerticalInches'],
      jump === null ? 'estimated' : 'derived',
      jump === null ? 0 : 1500,
    ),
  } as unknown as Record<keyof SimulationRatings, AttributeEstimate>;
  const stretches: Partial<Record<keyof SimulationRatings, [number, number, number, number]>> = {
    insideScoring: [72, 58, 1.6, 1.3],
    closeShot: [66, 52, 1.6, 1.3],
    midrange: [66, 54, 1.7, 1.3],
    threePoint: [80, 48, 1.35, 1.3],
    ballHandling: [66, 54, 1.7, 1.35],
    passing: [72, 52, 1.6, 1.3],
    offensiveIq: [66, 52, 1.6, 1.3],
    speed: [76, 60, 1.45, 1.3],
    perimeterDefense: [68, 56, 1.6, 1.3],
    defensiveIq: [70, 62, 1.5, 1.3],
  };
  for (const [key, [highKnee, lowKnee, highFactor, lowFactor]] of Object.entries(stretches)) {
    const entry = result[key as keyof SimulationRatings];
    entry.value = clamp(tailStretch(entry.value, highKnee, lowKnee, highFactor, lowFactor), 0, 100);
  }
  if (jump === null) {
    result.vertical.value = clamp(tailStretch(result.vertical.value, 66, 58, 1.8, 1.3), 0, 100);
  }
  if (allDefense > 0) {
    for (const key of ['interiorDefense', 'perimeterDefense', 'defensiveIq'] as const) {
      result[key].fields.push('honors');
    }
  }
  // Extended skill splits. Most historical box scores do not carry shot-context
  // or tracking splits, so these are explicitly estimated with low/medium
  // confidence from the core evidence instead of fabricated precision; where
  // tracking fields exist (rim defense, box-outs, deflections, contests,
  // potential/secondary assists) the split leans on them.
  const extended = result;
  const rimTrackingFields =
    rimMargin === null ? ['blocks', 'minutes', 'position'] : ['defFgPct', 'defRimFga', 'blocks', 'minutes', 'position'];
  extended.catchAndShootThree = estimate(
    clamp(result.threePoint.value + (group === 'C' ? 1 : 2) + (creationWeight < 0.6 ? 2 : 0), 0, 100),
    ['tpm', 'tpa', 'minutes'],
    'estimated',
    (observed(stats, 'tpa') ?? 0) * 3,
  );
  extended.pullUpThree = estimate(
    clamp(result.threePoint.value - 2 + (creationWeight - 0.5) * 8, 0, 100),
    ['tpm', 'tpa', 'assists', 'minutes'],
    'estimated',
    (observed(stats, 'tpa') ?? 0) * 3,
  );
  extended.cornerThree = estimate(
    clamp(result.threePoint.value + (group === 'G' ? 1 : 2), 0, 100),
    ['tpm', 'tpa', 'minutes'],
    'estimated',
    (observed(stats, 'tpa') ?? 0) * 3,
  );
  extended.shotSelection = estimate(
    clamp(result.offensiveIq.value + clamp(((ts ?? 0.56) - 0.56) * 35, -5, 5), 0, 100),
    ['fga', 'fta', 'turnovers', 'minutes', 'tsPct'],
    available('fga') ? 'derived' : 'estimated',
  );
  extended.drivingLayup = estimate(
    clamp(
      result.insideScoring.value +
        (group === 'G' ? 2 : group === 'C' ? -3 : 0) +
        (drives === null ? 0 : clamp((drives - 10) * 0.25, -2, 3)),
      0,
      100,
    ),
    ['insideFgm', 'insideFga', 'drives', 'minutes'],
    'estimated',
  );
  extended.drivingDunk = estimate(
    clamp(
      result.insideScoring.value +
        0.5 * (result.vertical.value - result.insideScoring.value) +
        (group === 'C' ? -3 : group === 'G' ? 2 : 0),
      0,
      100,
    ),
    ['insideFgm', 'insideFga', 'maxVerticalInches', 'minutes'],
    'estimated',
  );
  extended.contactFinishing = estimate(
    clamp(
      result.insideScoring.value + 0.35 * (result.strength.value - result.insideScoring.value) + clamp((rimPressure ?? 0) * 0.5, -2, 3),
      0,
      100,
    ),
    ['insideFgm', 'insideFga', 'weightLbs', 'minutes'],
    'estimated',
  );
  extended.postScoring = estimate(
    clamp(result.closeShot.value + (group === 'C' ? 5 : input.position === 'PF' ? 3 : input.position === 'SF' ? 0 : -4), 0, 100),
    ['closeFgm', 'closeFga', 'heightInches', 'weightLbs'],
    'estimated',
  );
  extended.passAccuracy = estimate(
    clamp(result.passing.value + security * 0.7 + (available('assists') ? 0 : -2), 0, 100),
    ['assists', 'turnovers', 'minutes'],
    available('assists') ? 'derived' : 'estimated',
  );
  extended.courtVision = estimate(
    clamp(
      result.passing.value + (available('potentialAssists') ? clamp((observed(stats, 'potentialAssists') ?? 0) / 80, -2, 4) : 1),
      0,
      100,
    ),
    available('potentialAssists') ? ['potentialAssists', 'secondaryAssists', 'assists', 'minutes'] : ['assists', 'minutes'],
    available('potentialAssists') ? 'derived' : 'estimated',
  );
  extended.ballSecurity = estimate(
    clamp(result.ballHandling.value + security * 1.1, 0, 100),
    ['turnovers', 'usageRate', 'minutes'],
    'estimated',
  );
  extended.dribbleCreation = estimate(
    clamp(result.ballHandling.value + clamp((usage - 18) * 0.35, -3, 6) + (drives === null ? 0 : clamp((drives - 6) * 0.3, -2, 3)), 0, 100),
    ['usageRate', 'fga', 'fta', 'drives', 'minutes'],
    'estimated',
  );
  extended.onBallContainment = estimate(
    clamp(result.perimeterDefense.value + (hasPerimeter ? clamp(((deflections ?? 2.5) - 2.5) * 0.9, -3, 4) * hustleWeight : 0), 0, 100),
    ['steals', 'deflections', 'contestedShots3pt', 'minutes'],
    'estimated',
  );
  extended.screenNavigation = estimate(
    clamp(result.perimeterDefense.value - (group === 'C' ? 3 : 0), 0, 100),
    ['steals', 'deflections', 'minutes', 'position'],
    'estimated',
  );
  extended.perimeterContest = estimate(
    clamp(result.perimeterDefense.value + (hasPerimeter ? clamp(((contests ?? 3) - 3) * 0.9, -2, 4) * hustleWeight : 0), 0, 100),
    ['contestedShots3pt', 'hustleMinutes', 'minutes'],
    'estimated',
  );
  extended.postDefense = estimate(
    clamp(result.interiorDefense.value + (group === 'C' ? 2 : 0) - 0.2 * (result.block.value - result.interiorDefense.value), 0, 100),
    rimTrackingFields,
    'estimated',
  );
  extended.rimProtection = estimate(
    clamp(result.interiorDefense.value + (rimMargin === null ? 0 : clamp(rimMargin * 110, -6, 8)), 0, 100),
    rimTrackingFields,
    rimMargin === null ? 'estimated' : 'derived',
  );
  extended.helpDefense = estimate(
    clamp(result.defensiveIq.value + (boxouts === null ? 0 : clamp((boxouts - 1.5) * 0.9, -2, 3) * hustleWeight), 0, 100),
    ['fouls', 'boxOuts', 'hustleMinutes', 'minutes'],
    'estimated',
  );
  extended.onBallStripping = estimate(
    clamp(result.steal.value + 0.15 * (result.speed.value - 70), 0, 100),
    ['steals', 'minutes'],
    available('steals') ? 'derived' : 'estimated',
  );
  extended.passingLaneAnticipation = estimate(
    clamp(result.steal.value + (deflections === null ? 0 : clamp((deflections - 2.5) * 1.2, -3, 4) * hustleWeight), 0, 100),
    ['steals', 'deflections', 'minutes'],
    'estimated',
  );
  extended.boxOut = estimate(
    clamp(result.defensiveRebound.value + (boxouts === null ? 0 : clamp((boxouts - 1.5) * 1.2, -3, 4) * hustleWeight), 0, 100),
    boxouts === null ? ['defensiveRebounds', 'heightInches', 'weightLbs'] : ['boxOuts', 'hustleMinutes', 'defensiveRebounds'],
    boxouts === null ? 'estimated' : 'derived',
  );
  extended.lateralQuickness = estimate(
    clamp(result.speed.value + (group === 'G' ? 2 : group === 'C' ? -2 : 0), 0, 100),
    ['avgSpeed', 'laneAgilitySeconds', 'position', 'heightInches'],
    'estimated',
  );
  extended.acceleration = estimate(
    clamp(result.speed.value + (drives === null ? 0 : clamp((drives - 5) * 0.25, -2, 2) * driveWeight), 0, 100),
    ['avgSpeed', 'threeQuarterSprintSeconds', 'drives', 'minutes'],
    'estimated',
  );
  for (const estimate of Object.values(result)) if (estimate.kind === 'derived' && sample === 'low') estimate.confidence = 'low';
  if (reconstructed !== undefined && result.threePoint.kind === 'reconstructed') {
    result.threePoint.confidence = reconstructed.confidence;
    result.threePoint.notesCode = 'three-point-reconstruction-v1';
  }
  return extended;
}
