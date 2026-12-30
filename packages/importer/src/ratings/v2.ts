import {
  DERIVATION_METHOD_VERSION,
  SOURCE_VERSION,
  THREE_POINT_RECONSTRUCTION_VERSION,
  type Confidence,
  type ProvenanceKind,
  type ProvenanceMap,
  type ReconstructedThreePointProfile,
  type SimulationAnchors,
  type SimulationRatings,
  type SimulationTendencies,
  type SummaryRatings,
  type RatingProfile,
  type RatingsModelArtifact,
  type ThreePointReconstructionArtifact,
  type PostseasonPlayerStats,
} from '@hoop-rush/data-contracts';
import { clamp, clampRating, clampUnitInterval, safeFloat } from '../json.ts';
import { FIELD_AVAILABILITY } from '../config.ts';
import { deriveRatingProfile } from './v3.ts';
import { DEFAULT_RATINGS_MODEL_ARTIFACT } from './artifact.ts';
import { predictReconstructedProfile, ratingFromAccuracy } from '../reconstruction/predict.ts';
import { seasonIndexFor, type ReconstructionRow } from '../reconstruction/rows.ts';
import type { StatsRow } from './stats.ts';
import { estimateAttributes } from './statistical-attributes.ts';
import { seasonStatsEvidenceSchema, usageFor } from './season-evidence.ts';
export interface SeasonContext {
  leaguePpg: number;
  league3PARate: number;
  pace: number;
  league2pPct?: number;
}
export interface DerivationInput {
  season: string;
  playerId?: string;
  position: string;
  heightInches: number | null;
  weightLbs?: number | null;
  age?: number | null;
  stats: StatsRow;
  era: SeasonContext;
  artifact?: RatingsModelArtifact;
  ratePriors?: {
    threePointPctPrior?: number;
    freeThrowPctPrior?: number;
  };
  threePointReconstruction?: ThreePointReconstructionArtifact;
  teamWinPct?: number | null;
  careerPriorScore?: number | null;
  postseason?: PostseasonPlayerStats;
  postseasonEvidenceAvailable?: boolean;
}
export interface DerivedRecord {
  ratings: SimulationRatings;
  tendencies: SimulationTendencies;
  anchors: SimulationAnchors;
  summaryRatings: SummaryRatings;
  ratingProfile: RatingProfile;
  provenance: ProvenanceMap;
  unclamped: Record<string, number>;
  methods: Record<string, ProvenanceKind>;
  reconstructedThreePoint?: ReconstructedThreePointProfile;
}
export interface PriorTable {
  stealsPer36: number;
  blocksPer36: number;
  turnoversPer36: number;
  offensiveReboundsPer36: number;
  defensiveReboundsPer36: number;
  threePointRatePrior: number;
}
const POSITION_PRIORS: Readonly<Record<string, Readonly<PriorTable>>> = {
  G: {
    stealsPer36: 1.5,
    blocksPer36: 0.4,
    turnoversPer36: 2.6,
    offensiveReboundsPer36: 1.1,
    defensiveReboundsPer36: 4.2,
    threePointRatePrior: 0.18,
  },
  F: {
    stealsPer36: 1.2,
    blocksPer36: 0.9,
    turnoversPer36: 2.4,
    offensiveReboundsPer36: 1.8,
    defensiveReboundsPer36: 6.0,
    threePointRatePrior: 0.12,
  },
  C: {
    stealsPer36: 0.8,
    blocksPer36: 1.9,
    turnoversPer36: 2.3,
    offensiveReboundsPer36: 2.9,
    defensiveReboundsPer36: 7.5,
    threePointRatePrior: 0.04,
  },
};
const LEAGUE_RATE_DEFAULTS: Readonly<
  Record<
    'G' | 'F' | 'C',
    Readonly<{
      threePointPctPrior: number;
      freeThrowPctPrior: number;
    }>
  >
> = {
  G: { threePointPctPrior: 0.36, freeThrowPctPrior: 0.8 },
  F: { threePointPctPrior: 0.35, freeThrowPctPrior: 0.77 },
  C: { threePointPctPrior: 0.31, freeThrowPctPrior: 0.71 },
};
export function positionGroup(detailPos: string): 'G' | 'F' | 'C' {
  return detailPos === 'PG' || detailPos === 'SG'
    ? 'G'
    : detailPos === 'PF' || detailPos === 'SF'
      ? 'F'
      : 'C';
}
export function fieldPublished(field: string, season: string): boolean {
  const boundary = FIELD_AVAILABILITY[field];
  if (boundary === undefined) return true;
  return season >= boundary;
}
function confidenceFor(kind: ProvenanceKind): Confidence {
  switch (kind) {
    case 'observed':
      return 'high';
    case 'derived':
      return 'medium';
    case 'reconstructed':
      return 'low';
    default:
      return 'low';
  }
}
function confidenceForSample(
  kind: ProvenanceKind,
  games: number,
  minutes: number,
  evidenceQuality: 'full' | 'partial' | 'prior' = 'full',
): Confidence {
  if (evidenceQuality === 'prior') return 'low';
  if (games < 10 || minutes < 200) return 'low';
  const confidence = confidenceFor(kind);
  if (evidenceQuality === 'partial') {
    return confidence === 'high' ? 'medium' : confidence;
  }
  if (confidence === 'high' && (games < 30 || minutes < 750)) return 'medium';
  return confidence;
}
interface SeasonTotals {
  gamesPlayed: number;
  minutes: number;
  points: number | null;
  rebounds: number | null;
  offensiveRebounds: number | null;
  defensiveRebounds: number | null;
  assists: number | null;
  steals: number | null;
  blocks: number | null;
  turnovers: number | null;
  fouls: number | null;
  fieldGoalsMade: number | null;
  fieldGoalsAttempted: number | null;
  threesMade: number | null;
  threesAttempted: number | null;
  freeThrowsMade: number | null;
  freeThrowsAttempted: number | null;
  per: number | null;
  boxPlusMinus: number | null;
  usageRate: number | null;
  tsPct: number | null;
  efgPct: number | null;
  offRebChances: number | null;
  defRebChances: number | null;
  contestedShots: number | null;
  contestedShots2pt: number | null;
  contestedShots3pt: number | null;
  deflections: number | null;
  screenAssists: number | null;
  boxOuts: number | null;
  defFgPct: number | null;
  defRimFga: number | null;
  passes: number | null;
  secondaryAssists: number | null;
  potentialAssists: number | null;
  avgSpeed: number | null;
  distanceMiles: number | null;
  drives: number | null;
  closeFgm: number | null;
  closeFga: number | null;
  insideFgm: number | null;
  insideFga: number | null;
  midFgm: number | null;
  midFga: number | null;
  contested3Pct: number | null;
  wingspanInches: number | null;
  maxVerticalInches: number | null;
}
function seasonTotals(stats: StatsRow): SeasonTotals {
  const maybe = (key: string): number | null => {
    const value = stats[key];
    if (value === null || value === undefined) return null;
    const n = safeFloat(value);
    if (!Number.isFinite(n)) return null;
    return n;
  };
  return {
    gamesPlayed: Math.max(0, Math.trunc(maybe('gamesPlayed') ?? 0)),
    minutes: Math.max(0, maybe('minutes') ?? 0),
    points: maybe('points'),
    rebounds: maybe('rebounds'),
    offensiveRebounds: maybe('offensiveRebounds'),
    defensiveRebounds: maybe('defensiveRebounds'),
    assists: maybe('assists'),
    steals: maybe('steals'),
    blocks: maybe('blocks'),
    turnovers: maybe('turnovers'),
    fouls: maybe('fouls'),
    fieldGoalsMade: maybe('fgm'),
    fieldGoalsAttempted: maybe('fga'),
    threesMade: maybe('tpm'),
    threesAttempted: maybe('tpa'),
    freeThrowsMade: maybe('ftm'),
    freeThrowsAttempted: maybe('fta'),
    per: maybe('per'),
    boxPlusMinus: maybe('boxPlusMinus'),
    usageRate: maybe('usageRate'),
    tsPct: maybe('tsPct'),
    efgPct: maybe('efgPct'),
    offRebChances: maybe('offRebChances'),
    defRebChances: maybe('defRebChances'),
    contestedShots: maybe('contestedShots'),
    contestedShots2pt: maybe('contestedShots2pt'),
    contestedShots3pt: maybe('contestedShots3pt'),
    deflections: maybe('deflections'),
    screenAssists: maybe('screenAssists'),
    boxOuts: maybe('boxOuts'),
    defFgPct: maybe('defFgPct'),
    defRimFga: maybe('defRimFga'),
    passes: maybe('passes'),
    secondaryAssists: maybe('secondaryAssists'),
    potentialAssists: maybe('potentialAssists'),
    avgSpeed: maybe('avgSpeed'),
    distanceMiles: maybe('distanceMiles'),
    drives: maybe('drives'),
    closeFgm: maybe('closeFgm') ?? maybe('closeM'),
    closeFga: maybe('closeFga') ?? maybe('closeA'),
    insideFgm: maybe('insideFgm') ?? maybe('insideM'),
    insideFga: maybe('insideFga') ?? maybe('insideA'),
    midFgm: maybe('midFgm') ?? maybe('midM'),
    midFga: maybe('midFga') ?? maybe('midA'),
    contested3Pct: maybe('contested3Pct'),
    wingspanInches: maybe('wingspanInches') ?? maybe('wingspan'),
    maxVerticalInches: maybe('maxVerticalInches') ?? maybe('maxVertical'),
  };
}
interface Resolved {
  value: number;
  kind: ProvenanceKind;
  fields: string[];
}
function resolveCounting(
  observed: number | null,
  published: boolean,
  priorPer36: number,
  minutes: number,
  games: number,
  fields: string[],
  relatedPer36?: number | null,
  share?: number,
  relatedField?: string,
): Resolved {
  if (published && observed !== null && games > 0) {
    return { value: observed / games, kind: 'observed', fields };
  }
  const usedRelated = relatedPer36 !== null && relatedPer36 !== undefined && share !== undefined;
  const estimatePer36 = usedRelated ? relatedPer36 * share : priorPer36;
  const evidenceWeight = minutes / Math.max(1, minutes + 1500);
  const valuePer36 = estimatePer36 * evidenceWeight + priorPer36 * (1 - evidenceWeight);
  const mpg = minutes / Math.max(1, games);
  return {
    value: (valuePer36 * mpg) / 36,
    kind: 'estimated',
    fields: [...fields, usedRelated && relatedField !== undefined ? relatedField : 'prior'],
  };
}
function perGame(total: number | null, games: number): number | null {
  if (total === null || games <= 0) return null;
  return total / games;
}
function per36(total: number | null, minutes: number): number | null {
  if (total === null || minutes <= 0) return null;
  return (total * 36) / minutes;
}
export function derivePlayerRecord(input: DerivationInput): DerivedRecord {
  const stats = seasonStatsEvidenceSchema.parse(input.stats);
  input = { ...input, stats };
  const totals = seasonTotals(input.stats);
  const { gamesPlayed: gp, minutes } = totals;
  const position = positionGroup(input.position);
  const priors = POSITION_PRIORS[position] ??
    POSITION_PRIORS['F'] ??
    POSITION_PRIORS['G'] ?? {
      stealsPer36: 1,
      blocksPer36: 0.8,
      turnoversPer36: 2.4,
      offensiveReboundsPer36: 1.5,
      defensiveReboundsPer36: 5,
      threePointRatePrior: 0.12,
    };
  const unclamped: Record<string, number> = {};
  const methods: Record<string, ProvenanceKind> = {};
  const provenance: ProvenanceMap = {};
  const RATING_SOURCE_FIELD: Readonly<Record<string, string>> = {
    steal: 'steals',
    block: 'blocks',
    offensiveRebound: 'offensiveRebounds',
    defensiveRebound: 'defensiveRebounds',
    threePoint: 'threesAttempted',
    freeThrow: 'freeThrowsAttempted',
  };
  const record = (
    key: string,
    value: number,
    kind: ProvenanceKind,
    fields: string[],
    options: {
      confidence?: Confidence;
      notesCode?: string;
      sourceStatus?: 'available' | 'unavailable' | 'not-applicable';
    } = {},
  ): void => {
    unclamped[key] = value;
    methods[key] = kind;
    const sourceField = RATING_SOURCE_FIELD[key] ?? key;
    const fallbackStatus = fieldPublished(sourceField, input.season) ? undefined : 'not-applicable';
    provenance[key] = {
      kind,
      confidence: options.confidence ?? confidenceForSample(kind, gp, minutes),
      methodVersion: DERIVATION_METHOD_VERSION,
      sourceVersion: SOURCE_VERSION,
      sourceFields: fields,
      sampleGames: gp,
      sampleMinutes: Math.round(minutes),
      sourceStatus: options.sourceStatus ?? fallbackStatus,
      ...(options.notesCode !== undefined ? { notesCode: options.notesCode } : {}),
    };
  };
  const ppg = perGame(totals.points, gp);
  const rpg = perGame(totals.rebounds, gp);
  const apg = perGame(totals.assists, gp);
  const mpg = gp > 0 ? minutes / gp : 0;
  const spg = resolveCounting(
    totals.steals,
    fieldPublished('steals', input.season),
    priors.stealsPer36,
    minutes,
    gp,
    ['steals'],
  );
  const bpg = resolveCounting(
    totals.blocks,
    fieldPublished('blocks', input.season),
    priors.blocksPer36,
    minutes,
    gp,
    ['blocks'],
  );
  const reboundShare =
    priors.offensiveReboundsPer36 / (priors.offensiveReboundsPer36 + priors.defensiveReboundsPer36);
  const rebsPer36 = rpg !== null && mpg > 0 ? (rpg * 36) / mpg : null;
  const oreb = resolveCounting(
    totals.offensiveRebounds,
    fieldPublished('offensiveRebounds', input.season),
    priors.offensiveReboundsPer36,
    minutes,
    gp,
    ['offensiveRebounds'],
    rebsPer36,
    reboundShare,
    'rebounds',
  );
  const dreb = resolveCounting(
    totals.defensiveRebounds,
    fieldPublished('defensiveRebounds', input.season),
    priors.defensiveReboundsPer36,
    minutes,
    gp,
    ['defensiveRebounds'],
    rebsPer36,
    1 - reboundShare,
    'rebounds',
  );
  const fga = totals.fieldGoalsAttempted;
  const fgm = totals.fieldGoalsMade;
  const fta = totals.freeThrowsAttempted;
  const ftm = totals.freeThrowsMade;
  const tpa = totals.threesAttempted;
  const tpm = totals.threesMade;
  const fgPct = fgm !== null && fga !== null && fga > 0 ? clampUnitInterval(fgm / fga) : null;
  const ftPct = ftm !== null && fta !== null && fta > 0 ? clampUnitInterval(ftm / fta) : null;
  const threePct =
    tpm !== null && tpa !== null && tpa > 0 ? clampUnitInterval(Math.min(tpm, tpa) / tpa) : null;
  const reconstructionArtifact = input.threePointReconstruction;
  const reconstructionEligible = !fieldPublished('threesAttempted', input.season) || tpa === null;
  let reconstructedThreePoint: ReconstructedThreePointProfile | undefined;
  if (reconstructionEligible && reconstructionArtifact !== undefined) {
    const reconstructionRow: ReconstructionRow = {
      playerExternalId: input.playerId ?? 'unknown',
      season: input.season,
      seasonIndex: seasonIndexFor(input.season),
      positionGroup: position,
      heightInches: input.heightInches,
      weightLbs: input.weightLbs ?? null,
      age: input.age ?? null,
      minutes: totals.minutes,
      fgm,
      fga,
      tpm,
      tpa,
      ftm,
      fta,
      assists: totals.assists,
      statsSource: 'derivation',
    };
    reconstructedThreePoint = predictReconstructedProfile(
      reconstructionArtifact,
      reconstructionRow,
    ).profile;
  }
  const usage = totals.usageRate;
  const eraThreeAnchor = Math.min(
    0.36,
    Math.max(0.3, 0.3 + (input.era.league3PARate / 0.15) * 0.06),
  );
  const ratePriors = {
    threePointPctPrior:
      input.ratePriors?.threePointPctPrior ??
      Math.min(eraThreeAnchor, LEAGUE_RATE_DEFAULTS[position].threePointPctPrior),
    freeThrowPctPrior:
      input.ratePriors?.freeThrowPctPrior ?? LEAGUE_RATE_DEFAULTS[position].freeThrowPctPrior,
  };
  const shrunkRate = (
    made: number | null,
    attempted: number | null,
    priorRate: number,
  ): number | null => {
    if (made === null || attempted === null || attempted <= 0) return null;
    const clampedMade = Math.min(made, attempted);
    return (clampedMade + priorRate * 80) / (attempted + 80);
  };
  const threePctShrunk = shrunkRate(tpm, tpa, ratePriors.threePointPctPrior);
  const ftPctShrunk = shrunkRate(ftm, fta, ratePriors.freeThrowPctPrior);
  const zones = stats.shotZones;
  const zoneMatches = (total: number, expected: number) =>
    Math.abs(total - expected) <= Math.max(3, expected * 0.05);
  const useZones =
    zones !== undefined &&
    fga !== null &&
    fgm !== null &&
    zoneMatches(zones.insideFga + zones.closeFga + zones.midFga, fga - (tpa ?? 0)) &&
    zoneMatches(zones.insideFgm + zones.closeFgm + zones.midFgm, fgm - (tpm ?? 0));
  const attributeEstimates = estimateAttributes(
    useZones ? { ...input, stats: { ...stats, ...zones } } : input,
    reconstructedThreePoint,
  );
  if (reconstructedThreePoint !== undefined && reconstructionArtifact !== undefined) {
    // Reconstructed shooters (pre-line / missing data) are inferred, mostly
    // from FT touch; shrink toward average and cap at 84 so high-FT% guards
    // of the 1960s–70s do not rate as all-time elite marksmen rivaling Curry.
    attributeEstimates.threePoint.value = clamp(
      58 +
        (ratingFromAccuracy(reconstructionArtifact, reconstructedThreePoint.accuracyConservative) -
          58) *
          0.75,
      30,
      84,
    );
    attributeEstimates.threePoint.notesCode = THREE_POINT_RECONSTRUCTION_VERSION;
  }
  const ratings = {} as SimulationRatings;
  for (const [key, estimate] of Object.entries(attributeEstimates)) {
    record(key, estimate.value, estimate.kind, estimate.fields, {
      confidence: estimate.confidence,
      notesCode: estimate.notesCode,
    });
    ratings[key as keyof SimulationRatings] = clampRating(estimate.value);
  }
  const drivesPer36 = per36(totals.drives, minutes);
  const zoneFallbackNote = fieldPublished('shotLocation', input.season)
    ? 'no-shot-location'
    : 'shot-location-not-applicable';
  const tendencies = {} as SimulationTendencies;
  const t = (
    key: string,
    raw: number,
    kind: ProvenanceKind,
    fields: string[],
    options: { confidence?: Confidence; notesCode?: string } = {},
  ): void => {
    const value = clamp(raw, 0, 100);
    unclamped[`tendency:${key}`] = raw;
    methods[key] = kind;
    provenance[key] = {
      kind,
      confidence: options.confidence ?? confidenceForSample(kind, gp, minutes),
      methodVersion: DERIVATION_METHOD_VERSION,
      sourceVersion: SOURCE_VERSION,
      sourceFields: fields,
      sampleGames: gp,
      sampleMinutes: Math.round(minutes),
      sourceStatus: fieldPublished(key, input.season) ? undefined : 'not-applicable',
      ...(options.notesCode !== undefined ? { notesCode: options.notesCode } : {}),
    };
    tendencies[key as keyof SimulationTendencies] = Math.round(value * 100) / 100;
  };
  const fgaPerGame = fga !== null ? fga / Math.max(1, gp) : null;
  const usageVal = usageFor(input.stats, input.era.pace);
  t(
    'usageRate',
    usageVal,
    usage !== null && usageVal === usage
      ? 'observed'
      : fga !== null && minutes > 0
        ? 'derived'
        : 'estimated',
    usage !== null && usageVal === usage
      ? ['usageRate']
      : ['fga', 'fta', 'turnovers', 'minutes', 'possessionPace'],
  );
  // Pass tendency from assists per 36 minutes. The old formula divided assists
  // by a points-inflated denominator, so prolific scorers who also create
  // (Jokic) rated as reluctant passers (15) below pure passers of lesser
  // creation volume.
  const astPer36 = apg !== null && mpg > 0 ? (apg * 36) / mpg : null;
  const passEvidence =
    astPer36 !== null
      ? clamp(3 + astPer36 * 1.7, 1, 38)
      : apg !== null
        ? clamp(3 + apg * 3.4, 1, 38)
        : 10;
  t('passRate', passEvidence, apg !== null ? 'derived' : 'estimated', ['assists', 'minutes']);
  t(
    'shotRate',
    fgaPerGame !== null ? (fgaPerGame / 48) * 100 : 18,
    fgaPerGame !== null ? 'derived' : 'estimated',
    ['fga'],
  );
  const threeRate =
    reconstructedThreePoint !== undefined
      ? reconstructedThreePoint.attemptRateConservative
      : tpa !== null && fga !== null && fga > 0
        ? tpa / fga
        : priors.threePointRatePrior;
  const freeThrowPressure = fta !== null && fga !== null && fga > 0 ? fta / fga : usageVal / 100;
  const assistRole = clamp((apg ?? 2) / 8, 0, 1);
  const interiorRole = clamp((oreb.value / 4 + Math.max(0, (rpg ?? 4) - 4) / 12) / 2, 0, 1);
  const guardRole = position === 'G' ? 1 : position === 'F' ? 0.45 : 0.1;
  const driveRateFormula = clamp(
    4 + guardRole * 14 + freeThrowPressure * 30 + (usageVal - 18) * 0.35,
    2,
    42,
  );
  const driveRate = drivesPer36 !== null ? clamp(drivesPer36, 2, 42) : driveRateFormula;
  const postUpRate = clamp(
    2 + interiorRole * 26 + (1 - threeRate) * (position === 'C' ? 10 : 3),
    2,
    38,
  );
  const insideFga = totals.insideFga;
  const closeFga = totals.closeFga;
  const midFga = totals.midFga;
  const zoneVolumeTotal =
    insideFga !== null && closeFga !== null && midFga !== null
      ? insideFga + closeFga + midFga
      : null;
  const hasZoneVolume =
    zoneVolumeTotal !== null &&
    zoneVolumeTotal >= 50 &&
    insideFga !== null &&
    insideFga >= 0 &&
    closeFga !== null &&
    closeFga >= 0 &&
    midFga !== null &&
    midFga >= 0 &&
    fga !== null &&
    fga > 0;
  const fgPctForMix = fgPct ?? 0.47;
  const threeRateMixForBig =
    tpa !== null && fga !== null && fga > 0 ? tpa / fga : priors.threePointRatePrior;
  const ftaPerFgaMix = fta !== null && fga !== null && fga > 0 ? fta / fga : 0;
  const rimReliantBigMix =
    (position === 'C' || position === 'F') && threeRateMixForBig < 0.08 && ftaPerFgaMix > 0.3;
  const dunkSignal = threeRateMixForBig < 0.1 ? clamp((fgPctForMix - 0.55) / 0.15, 0, 1) : 0;
  const rimHeuristic = clamp(
    10 +
      freeThrowPressure * 32 +
      interiorRole * 20 +
      guardRole * 2 +
      dunkSignal * 30 +
      (rimReliantBigMix ? 10 : 0),
    6,
    78,
  );
  let rimFrequency: number;
  let rimKind: ProvenanceKind;
  let rimFields: string[];
  let rimNotesCode: string | undefined;
  if (hasZoneVolume && zoneVolumeTotal > 0) {
    const twoRate = clamp(1 - threeRate, 0, 1);
    rimFrequency = clamp((insideFga / zoneVolumeTotal) * twoRate * 100, 6, 78);
    rimKind = 'derived';
    rimFields = ['insideFga', 'closeFga', 'midFga', 'tpa', 'fga'];
    rimNotesCode = undefined;
  } else {
    rimFrequency = rimHeuristic;
    rimKind = 'estimated';
    rimFields = ['fta', 'fga', 'offensiveRebounds', 'position', 'fgm'];
    rimNotesCode = zoneFallbackNote;
  }
  const nonThreeShare = clamp(100 - threeRate * 100 - rimFrequency, 5, 85);
  const longMidFactor = rimReliantBigMix ? 0.22 : 0.34 + guardRole * 0.12;
  const longMidShare = clamp(nonThreeShare * longMidFactor, 4, 36);
  // Caps sit beyond where the formula's raw values land for most players; the
  // old short-mid cap of 35 stacked 56% of the league on one identical value.
  const shortMidShare = clamp(nonThreeShare - longMidShare, 5, 52);
  const cornerShare = clamp(threeRate * 100 * (0.28 + (1 - assistRole) * 0.18), 0, 42);
  const aboveBreakShare = clamp(threeRate * 100 - cornerShare, 0, 62);
  t(
    'driveRate',
    driveRate,
    drivesPer36 !== null ? 'derived' : fta !== null ? 'derived' : 'estimated',
    drivesPer36 !== null ? ['drives', 'minutes'] : ['fta', 'fga', 'usageRate', 'position'],
  );
  t('postUpRate', postUpRate, oreb.kind === 'observed' ? 'derived' : 'estimated', [
    'offensiveRebounds',
    'rebounds',
    'tpa',
    'fga',
    'position',
  ]);
  t('rimFrequency', rimFrequency, rimKind, rimFields, {
    ...(rimNotesCode !== undefined ? { notesCode: rimNotesCode } : {}),
  });
  t(
    'shortMidFrequency',
    shortMidShare,
    hasZoneVolume ? 'derived' : 'estimated',
    hasZoneVolume
      ? ['insideFga', 'closeFga', 'midFga', 'tpa', 'fga']
      : ['fga', 'tpa', 'fta', 'position'],
    { ...(rimNotesCode !== undefined && !hasZoneVolume ? { notesCode: rimNotesCode } : {}) },
  );
  t(
    'longMidFrequency',
    longMidShare,
    hasZoneVolume ? 'derived' : 'estimated',
    hasZoneVolume
      ? ['insideFga', 'closeFga', 'midFga', 'tpa', 'fga']
      : ['fga', 'tpa', 'fta', 'position'],
    { ...(rimNotesCode !== undefined && !hasZoneVolume ? { notesCode: rimNotesCode } : {}) },
  );
  t('cornerThreeFrequency', cornerShare, tpa !== null ? 'derived' : 'estimated', [
    'tpa',
    'fga',
    'assists',
  ]);
  t('aboveBreakThreeFrequency', aboveBreakShare, tpa !== null ? 'derived' : 'estimated', [
    'tpa',
    'fga',
    'assists',
  ]);
  if (reconstructedThreePoint !== undefined) {
    t('threePointRate', reconstructedThreePoint.attemptRateConservative * 100, 'reconstructed', [
      ...reconstructedThreePoint.evidence.sourceFields,
      'model',
    ]);
    const entry = provenance['threePointRate'];
    if (entry !== undefined) {
      entry.confidence = reconstructedThreePoint.confidence;
      entry.notesCode = THREE_POINT_RECONSTRUCTION_VERSION;
    }
  } else if (!fieldPublished('threesAttempted', input.season)) {
    t('threePointRate', 0, 'estimated', ['prior']);
  } else if (tpa !== null && fga !== null && fga > 0) {
    t('threePointRate', (tpa / fga) * 100, 'derived', ['tpa', 'fga']);
  } else {
    t(
      'threePointRate',
      priors.threePointRatePrior * 100 * Math.min(1, input.era.league3PARate / 0.39),
      'estimated',
      ['prior'],
    );
  }
  if (fta !== null && fga !== null && fga > 0) {
    t('freeThrowRate', (fta / fga) * 100, 'derived', ['fta', 'fga']);
  } else if (fta !== null && fgaPerGame !== null && fgaPerGame > 0) {
    t('freeThrowRate', Math.min(50, (fta / Math.max(1, gp) / fgaPerGame) * 100), 'derived', [
      'fta',
      'fga',
    ]);
  } else {
    t('freeThrowRate', clamp(usageVal * 1.2, 10, 50), 'estimated', ['usageRate', 'prior']);
  }
  const possessionDenom = (fga ?? 0) + 0.44 * (fta ?? 0) + (totals.turnovers ?? 0);
  if (totals.turnovers !== null && possessionDenom > 0) {
    t('turnoverRate', (totals.turnovers / possessionDenom) * 100, 'derived', [
      'turnovers',
      'fga',
      'fta',
    ]);
  } else {
    // Missing turnovers (pre-1978): the old usage-scaled guess reached 27% for
    // high-usage stars, far above any plausible center rate (~15%). Use a
    // compressed range so pre-1978 hubs are not weakness-penalized for
    // unrecorded turnovers they likely never committed at that rate.
    t('turnoverRate', clamp(8 + usageVal * 0.18, 8, 20), 'estimated', ['usageRate', 'prior']);
  }
  t(
    'isolationRate',
    clamp((usageVal - 8) * (0.42 + guardRole * 0.28), 1, 30),
    usage !== null ? 'derived' : 'estimated',
    ['usageRate', 'position'],
  );
  t(
    'pickAndRollBallHandlerRate',
    clamp(6 + guardRole * 16 + assistRole * 20 + Math.max(0, usageVal - 20) * 0.55, 4, 52),
    apg !== null ? 'derived' : 'estimated',
    ['assists', 'usageRate', 'position'],
  );
  t(
    'pickAndRollRollManRate',
    clamp(4 + interiorRole * 30 + (position === 'C' ? 6 : 0), 2, 42),
    oreb.kind === 'observed' ? 'derived' : 'estimated',
    ['offensiveRebounds', 'rebounds', 'position'],
  );
  t(
    'spotUpRate',
    clamp(7 + threeRate * 44 + (1 - clamp(usageVal / 32, 0, 1)) * 12, 5, 38),
    tpa !== null ? 'derived' : 'estimated',
    ['tpa', 'fga', 'usageRate'],
  );
  t(
    'transitionRate',
    clamp(6 + (ratings.speed - 50) * 0.5 + spg.value * 2.2, 4, 34),
    spg.kind === 'observed' ? 'derived' : 'estimated',
    ['speed', 'steals'],
  );
  t(
    'cutRate',
    clamp(4 + (1 - clamp(usageVal / 32, 0, 1)) * 12 + interiorRole * 10, 3, 30),
    usage !== null ? 'derived' : 'estimated',
    ['usageRate', 'offensiveRebounds', 'rebounds'],
  );
  t(
    'foulRate',
    2 + ((totals.fouls ?? 0) / Math.max(1, minutes)) * 48,
    (totals.fouls ?? 0) > 0 ? 'derived' : 'estimated',
    ['fouls'],
  );
  // Attempt tendencies used to be near-constants (stealAttempt sd 0.7 across
  // the league) because a ~60-centered rating was multiplied by 0.08. Wider
  // slopes let genuinely different hunters/gamblers/rim-protectors separate.
  t('stealAttemptRate', 3 + ratings.steal * 0.16, 'derived', ['steal']);
  t('blockAttemptRate', 3 + ratings.block * 0.16, 'derived', ['block']);
  t('crashOffensiveGlassRate', 2 + ratings.offensiveRebound * 0.2, 'derived', ['offensiveRebound']);
  const games = Math.max(1, gp);
  const threePointAttemptRate = tpa !== null && fga !== null && fga > 0 ? tpa / fga : null;
  const freeThrowAttemptRate = fta !== null && fga !== null && fga > 0 ? fta / fga : 0;
  unclamped['anchor:freeThrowAttemptRate'] = freeThrowAttemptRate;
  const anchors: SimulationAnchors = {
    gamesPlayed: gp,
    minutesPerGame: Math.min(60, mpg),
    pointsPerGame: ppg ?? 0,
    ...(fga === null ? {} : { fieldGoalAttemptsPerGame: fga / games }),
    reboundsPerGame: rpg ?? 0,
    offensiveReboundsPerGame: oreb.value,
    defensiveReboundsPerGame: dreb.value,
    assistsPerGame: apg ?? 0,
    stealsPerGame: spg.value,
    blocksPerGame: bpg.value,
    turnoversPerGame:
      totals.turnovers !== null ? totals.turnovers / games : (priors.turnoversPer36 * mpg) / 36,
    fieldGoalPct: fgPct ?? 0.45,
    threePointPct: threePct,
    freeThrowPct: ftPct ?? 0.75,
    threePointAttemptRate: clampUnitInterval(threePointAttemptRate),
    freeThrowAttemptRate: clampUnitInterval(Math.min(1, freeThrowAttemptRate)) ?? 0,
    threePointPctShrunk: threePctShrunk,
    freeThrowPctShrunk: ftPctShrunk,
    threePointPctPrior: ratePriors.threePointPctPrior,
    freeThrowPctPrior: ratePriors.freeThrowPctPrior,
    rateShrinkAttempts: 80,
  };
  const v3 = deriveRatingProfile({
    season: input.season,
    ratings,
    tendencies,
    abilityProvenance: provenance,
    stats: input.stats,
    position: input.position,
    heightInches: input.heightInches,
    playerId:
      input.playerId ??
      (typeof input.stats.playerExternalId === 'string' ? input.stats.playerExternalId : undefined),
    artifact: input.artifact ?? DEFAULT_RATINGS_MODEL_ARTIFACT,
    teamWinPct: input.teamWinPct,
    careerPriorScore: input.careerPriorScore,
    age: input.age,
    eraPace: input.era.pace,
    eraThreeRate: input.era.league3PARate,
    eraLeaguePpg: input.era.leaguePpg,
    postseason: input.postseason,
    postseasonEvidenceAvailable: input.postseasonEvidenceAvailable,
  });
  const summaryRatings: SummaryRatings = v3.summaryRatings;
  return {
    ratings,
    tendencies,
    anchors,
    summaryRatings,
    ratingProfile: v3.profile,
    provenance,
    unclamped,
    methods,
    ...(reconstructedThreePoint !== undefined ? { reconstructedThreePoint } : {}),
  };
}
