import {
  HOOP_LEGACY_CREATION_RULES,
  createHoopLegacyProspect,
  hoopLegacyRatingCap,
  hoopLegacyRatingCost,
  hoopLegacyRatingPointCost,
  hoopLegacyStandardPresetBuild,
  previewHoopLegacyBuild,
  scoutHoopLegacyProspect,
  type HoopLegacyBuildInput,
  type HoopLegacyProspect,
} from '@hoop-rush/engine';
import {
  POSITIONS,
  type HoopLegacyArchetype,
  type HoopRushManifest,
  type PortraitId,
  type PortraitLibrary,
  type Position,
  type Seed,
  type SimulationRatings,
} from '@hoop-rush/data-contracts';
import type {
  HoopLegacyBuilderErrorView,
  HoopLegacyBuilderStageId,
  HoopLegacyBuilderViewProps,
  HoopLegacyComparisonView,
  HoopLegacyPortraitView,
  HoopLegacyRatingKey,
  HoopLegacyRatingNotice,
  HoopLegacyScoutingView,
  HoopLegacyValidationIssueView,
} from './hoop-legacy-builder-view.js';

/**
 * The in-memory builder draft. It is presentation-owned state that is only
 * converted into an application build when the player enters the draft, so
 * navigating between stages never loses an edit.
 */
export interface HoopLegacyBuilderDraft {
  readonly firstName: string;
  readonly lastName: string;
  readonly age: number;
  readonly position: Position;
  readonly heightInches: number;
  readonly weightLbs: number;
  readonly ratings: SimulationRatings;
  /** Face chosen in the builder; null keeps the identity's derived assignment. */
  readonly portraitId: PortraitId | null;
}

const POSITION_LABELS: Readonly<Record<Position, string>> = {
  PG: 'Point guard',
  SG: 'Shooting guard',
  SF: 'Small forward',
  PF: 'Power forward',
  C: 'Center',
};

const RATING_LABELS: Readonly<Record<HoopLegacyRatingKey, string>> = {
  insideScoring: 'Inside scoring',
  closeShot: 'Close shot',
  midrange: 'Midrange',
  threePoint: 'Three-point',
  freeThrow: 'Free throw',
  ballHandling: 'Ball handling',
  passing: 'Passing',
  offensiveIq: 'Offensive IQ',
  offensiveRebound: 'Offensive rebound',
  defensiveRebound: 'Defensive rebound',
  perimeterDefense: 'Perimeter defense',
  interiorDefense: 'Interior defense',
  steal: 'Steal',
  block: 'Block',
  defensiveIq: 'Defensive IQ',
  speed: 'Speed',
  strength: 'Strength',
  vertical: 'Vertical',
};

const RATING_GROUPS: readonly {
  readonly id: string;
  readonly label: string;
  readonly keys: readonly HoopLegacyRatingKey[];
}[] = [
  {
    id: 'scoring',
    label: 'Scoring',
    keys: ['insideScoring', 'closeShot', 'midrange', 'threePoint', 'freeThrow'],
  },
  { id: 'playmaking', label: 'Playmaking', keys: ['ballHandling', 'passing', 'offensiveIq'] },
  {
    id: 'defense',
    label: 'Defense',
    keys: ['perimeterDefense', 'interiorDefense', 'steal', 'block', 'defensiveIq'],
  },
  {
    id: 'physical',
    label: 'Physical & glass',
    keys: ['speed', 'strength', 'vertical', 'offensiveRebound', 'defensiveRebound'],
  },
];

const ARCHETYPE_LABELS: Readonly<Record<HoopLegacyArchetype, string>> = {
  primaryCreator: 'Primary creator',
  secondaryCreator: 'Secondary creator',
  floorSpacer: 'Floor spacer',
  rimRunner: 'Rim runner',
  postAnchor: 'Post anchor',
  glue: 'Glue',
};

const STRENGTH_LABELS = {
  'elite-spacing': 'Elite three-point spacing',
  'plus-spacing': 'Plus three-point shooting',
  'interior-scoring': 'Interior scoring',
  playmaking: 'Playmaking',
  'perimeter-defense': 'Perimeter defense',
  'rim-protection': 'Rim protection',
  'glass-work': 'Rebounding',
  athleticism: 'Athleticism',
  'free-throw-touch': 'Free-throw touch',
  'midrange-touch': 'Midrange touch',
} as const;

const WEAKNESS_LABELS = {
  'no-three-point-range': 'No three-point range',
  'poor-free-throw': 'Poor free-throw shooting',
  'turnover-risk': 'Turnover risk',
  'foul-risk': 'Foul risk',
  'limited-playmaking': 'Limited playmaking',
  'weak-perimeter-defense': 'Weak perimeter defense',
  'weak-interior-defense': 'Weak interior defense',
  'poor-rebounding': 'Poor rebounding',
  'low-athleticism': 'Low athleticism',
} as const;

interface ComparisonTemplate {
  readonly playerId: string;
  readonly playerExternalId: string;
  readonly displayName: string;
  readonly seasonLabel: string;
  readonly note: string;
}

const COMPARISONS: Readonly<Record<HoopLegacyArchetype, readonly ComparisonTemplate[]>> = {
  primaryCreator: [
    {
      playerId: 'p-101108',
      playerExternalId: '101108',
      displayName: 'Chris Paul',
      seasonLabel: '2007-08',
      note: 'Pick-and-roll control and on-ball passing.',
    },
    {
      playerId: 'p-959',
      playerExternalId: '959',
      displayName: 'Steve Nash',
      seasonLabel: '2002-03',
      note: 'Pace, touch, and creating for teammates.',
    },
  ],
  secondaryCreator: [
    {
      playerId: 'p-201935',
      playerExternalId: '201935',
      displayName: 'James Harden',
      seasonLabel: '2017-18',
      note: 'Shot creation with deep range and a strong handle.',
    },
    {
      playerId: 'p-977',
      playerExternalId: '977',
      displayName: 'Kobe Bryant',
      seasonLabel: '2010-11',
      note: 'Self-created scoring from the midrange and rim.',
    },
  ],
  floorSpacer: [
    {
      playerId: 'p-951',
      playerExternalId: '951',
      displayName: 'Ray Allen',
      seasonLabel: '2005-06',
      note: 'Movement shooting and a quick release.',
    },
    {
      playerId: 'p-201939',
      playerExternalId: '201939',
      displayName: 'Stephen Curry',
      seasonLabel: '2015-16',
      note: 'Gravity and range that reshape the floor.',
    },
  ],
  rimRunner: [
    {
      playerId: 'p-203507',
      playerExternalId: '203507',
      displayName: 'Giannis Antetokounmpo',
      seasonLabel: '2019-20',
      note: 'Downhill pressure and finishing at the rim.',
    },
    {
      playerId: 'p-431',
      playerExternalId: '431',
      displayName: 'Shawn Kemp',
      seasonLabel: '1993-94',
      note: 'Loud athletic finishes above the rim.',
    },
  ],
  postAnchor: [
    {
      playerId: 'p-165',
      playerExternalId: '165',
      displayName: 'Hakeem Olajuwon',
      seasonLabel: '1992-93',
      note: 'Post footwork and shot-blocking presence.',
    },
    {
      playerId: 'p-1495',
      playerExternalId: '1495',
      displayName: 'Tim Duncan',
      seasonLabel: '2002-03',
      note: 'Interior scoring, rebounding, and rim defense.',
    },
  ],
  glue: [
    {
      playerId: 'p-203110',
      playerExternalId: '203110',
      displayName: 'Draymond Green',
      seasonLabel: '2015-16',
      note: 'Defense, passing, and the winning plays between stars.',
    },
    {
      playerId: 'p-937',
      playerExternalId: '937',
      displayName: 'Scottie Pippen',
      seasonLabel: '1993-94',
      note: 'Point-forward defense and secondary creation.',
    },
  ],
};

export function hoopLegacyPositionLabel(position: Position): string {
  return POSITION_LABELS[position];
}

export function hoopLegacyArchetypeLabel(archetype: HoopLegacyArchetype): string {
  return ARCHETYPE_LABELS[archetype];
}

/**
 * The engine's standard preset is the starting point; every edit is validated
 * by the same engine rules as a fully custom build.
 */
export function hoopLegacyInitialBuilderDraft(): HoopLegacyBuilderDraft {
  const preset = hoopLegacyStandardPresetBuild();
  return {
    firstName: '',
    lastName: '',
    age: preset.age,
    position: preset.positions[0] ?? 'SG',
    heightInches: preset.heightInches,
    weightLbs: preset.weightLbs,
    ratings: { ...preset.ratings },
    portraitId: null,
  };
}

export function hoopLegacyBuilderInput(draft: HoopLegacyBuilderDraft): HoopLegacyBuildInput {
  return {
    displayName: `${draft.firstName} ${draft.lastName}`.trim(),
    age: draft.age,
    positions: [draft.position],
    heightInches: draft.heightInches,
    weightLbs: draft.weightLbs,
    ratings: draft.ratings,
  };
}

export function hoopLegacyIsStandardDraft(draft: HoopLegacyBuilderDraft): boolean {
  const preset = hoopLegacyStandardPresetBuild();
  if (draft.age !== preset.age) return false;
  if (draft.position !== (preset.positions[0] ?? draft.position)) return false;
  if (draft.heightInches !== preset.heightInches || draft.weightLbs !== preset.weightLbs) {
    return false;
  }
  return (Object.keys(preset.ratings) as HoopLegacyRatingKey[]).every(
    (key) => draft.ratings[key] === preset.ratings[key],
  );
}

/**
 * Highest rating the remaining budget can buy for one attribute. The engine
 * prices every point, so a multi-point edit pays each tier it crosses.
 */
export function hoopLegacyHighestAffordableRating(
  key: HoopLegacyRatingKey,
  currentValue: number,
  remainingBudget: number,
): number {
  const maximum = Math.min(hoopLegacyRatingCap(key), HOOP_LEGACY_CREATION_RULES.ratingMaximum);
  const currentCost = hoopLegacyRatingCost(currentValue);
  let highest = currentValue;
  for (let candidate = currentValue + 1; candidate <= maximum; candidate += 1) {
    if (hoopLegacyRatingCost(candidate) - currentCost > remainingBudget) break;
    highest = candidate;
  }
  return highest;
}

export function hoopLegacyHeightLabel(inches: number): string {
  const feet = Math.floor(inches / 12);
  const remainder = inches % 12;
  return `${String(feet)}'${String(remainder)}" (${String(inches)} in)`;
}

function frameLabel(heightInches: number, weightLbs: number): string {
  const ideal = heightInches * 2.6;
  if (weightLbs < ideal - 14) return 'Lean frame';
  if (weightLbs > ideal + 14) return 'Powerful frame';
  return 'Balanced frame';
}

function initialsOf(firstName: string, lastName: string): string {
  const first = firstName.trim()[0] ?? '';
  const last = lastName.trim()[0] ?? '';
  return `${first}${last}`.toUpperCase() || 'HL';
}

interface ScoutViewReport {
  readonly archetype: HoopLegacyArchetype;
  readonly draftRange: { readonly lowPick: number; readonly highPick: number };
  readonly potential: { readonly low: number; readonly high: number };
  readonly strengths: readonly { readonly code: keyof typeof STRENGTH_LABELS }[];
  readonly weaknesses: readonly { readonly code: keyof typeof WEAKNESS_LABELS }[];
}

export function hoopLegacyScoutingViewOf(
  report: ScoutViewReport | null,
  reason: string | null = null,
): HoopLegacyScoutingView {
  if (report === null) {
    return {
      status: 'unavailable',
      statusLabel: 'Waiting on a legal build',
      draftRange: null,
      potentialRange: null,
      strengths: [],
      weaknesses: [],
      comparisons: [],
      outlook: null,
      message: 'Finish the blocking build issues and the live report appears here.',
    };
  }
  const comparisons: HoopLegacyComparisonView[] = COMPARISONS[report.archetype].map((template) => ({
    face: {
      playerId: template.playerId,
      playerExternalId: template.playerExternalId,
      altIds: { nbaHeadshotAvailable: true },
    } as HoopLegacyComparisonView['face'],
    displayName: template.displayName,
    seasonLabel: template.seasonLabel,
    archetypeLabel: ARCHETYPE_LABELS[report.archetype],
    note: template.note,
  }));
  const topStrength = report.strengths[0];
  const topWeakness = report.weaknesses[0];
  const strengthText =
    topStrength === undefined ? null : STRENGTH_LABELS[topStrength.code].toLowerCase();
  const weaknessText =
    topWeakness === undefined ? null : WEAKNESS_LABELS[topWeakness.code].toLowerCase();
  const outlook = [
    `${ARCHETYPE_LABELS[report.archetype]}${reason === null ? '' : ` · ${reason}`}.`,
    strengthText === null ? null : `Best trait: ${strengthText}.`,
    weaknessText === null ? null : `Scouts will test the ${weaknessText}.`,
  ]
    .filter((entry): entry is string => entry !== null)
    .join(' ');

  return {
    status: 'live',
    statusLabel: 'Live',
    draftRange: { low: report.draftRange.lowPick, high: report.draftRange.highPick },
    potentialRange: { low: report.potential.low, high: report.potential.high },
    strengths: report.strengths.map((entry) => STRENGTH_LABELS[entry.code]),
    weaknesses: report.weaknesses.map((entry) => WEAKNESS_LABELS[entry.code]),
    comparisons,
    outlook,
    updatedLabel: 'Updated with this rating change',
  };
}

function validationOf(
  preview: ReturnType<typeof previewHoopLegacyBuild>,
  draft: HoopLegacyBuilderDraft,
): {
  valid: boolean;
  issues: HoopLegacyValidationIssueView[];
} {
  const issues: HoopLegacyValidationIssueView[] = [];
  if (draft.firstName.trim().length === 0) {
    issues.push({
      id: 'first-name',
      field: 'firstName',
      message: 'Enter a first name.',
      blocking: true,
    });
  }
  if (draft.lastName.trim().length === 0) {
    issues.push({
      id: 'last-name',
      field: 'lastName',
      message: 'Enter a last name.',
      blocking: true,
    });
  }
  for (const issue of preview.issues) {
    if (issue.code === 'name-empty') continue;
    issues.push({
      id: `${issue.code}:${issue.field}`,
      field: issue.field,
      message: issue.message,
      blocking: true,
    });
  }
  for (const advisory of preview.advisories) {
    issues.push({
      id: `advisory:${advisory.code}`,
      field: advisory.field,
      message: advisory.message,
      blocking: false,
    });
  }
  return { valid: issues.every((issue) => !issue.blocking), issues };
}

export interface HoopLegacyBuilderPresentationInput {
  readonly stage: HoopLegacyBuilderStageId;
  readonly draft: HoopLegacyBuilderDraft;
  readonly seed: Seed;
  readonly generatedClass: readonly HoopLegacyProspect[];
  readonly manifest: HoopRushManifest | null;
  readonly leagueLabel: string | null;
  readonly portrait: HoopLegacyPortraitView | null;
  readonly portraitLibrary: PortraitLibrary | null;
  readonly busy: boolean;
  readonly error: HoopLegacyBuilderErrorView | null;
  readonly ratingNotice?: HoopLegacyRatingNotice | null;
  readonly handlers: Pick<
    HoopLegacyBuilderViewProps,
    | 'onStageChange'
    | 'onIdentityChange'
    | 'onPositionChange'
    | 'onMeasurementChange'
    | 'onRatingChange'
    | 'onPortraitSelect'
    | 'onResetStage'
    | 'onResetBuild'
    | 'onComplete'
    | 'onRetry'
  >;
}

export function hoopLegacyBuilderViewOf(
  input: HoopLegacyBuilderPresentationInput,
): HoopLegacyBuilderViewProps {
  const { draft, seed, generatedClass } = input;
  const build = hoopLegacyBuilderInput(draft);
  const preview = previewHoopLegacyBuild(build);
  const validation = validationOf(preview, draft);
  const controlled = validation.valid
    ? createHoopLegacyProspect({ build, seed, ordinal: 0 })
    : null;
  const classProspects = controlled === null ? null : [controlled, ...generatedClass];
  const report =
    controlled === null
      ? null
      : scoutHoopLegacyProspect(controlled, {
          pickCount: 60,
          ...(classProspects === null ? {} : { classProspects }),
        });
  const archetype = controlled?.archetype ?? preview.archetype;
  const displayName = build.displayName || 'Unnamed prospect';
  const standard = hoopLegacyIsStandardDraft(draft) ? 'Standard preset' : 'Custom build';

  const ratingGroups = RATING_GROUPS.map((group) => {
    let spent = 0;
    const ratings = group.keys.map((key) => {
      const value = draft.ratings[key];
      const cost = preview.ratingsCost[key];
      const cap = preview.ratingsCap[key];
      const delta = preview.ratingDeltas[key];
      spent += cost;
      const nextCost = hoopLegacyRatingPointCost(value);
      const min = HOOP_LEGACY_CREATION_RULES.ratingMinimum;
      const max = Math.min(cap, HOOP_LEGACY_CREATION_RULES.ratingMaximum);
      const maxAffordable = hoopLegacyHighestAffordableRating(key, value, preview.remaining);
      return {
        key,
        label: RATING_LABELS[key],
        value,
        effectiveValue: preview.effectiveRatings[key],
        delta,
        cost: nextCost,
        min,
        max,
        maxAffordable,
        notice: input.ratingNotice?.key === key ? input.ratingNotice.message : null,
        canIncrease: value < maxAffordable,
        canDecrease: value > min,
      };
    });
    return { id: group.id, label: group.label, spent, ratings };
  });

  const heightRange = preview.advisoryHeightRange;
  const positionFits = draft.heightInches >= heightRange[0] && draft.heightInches <= heightRange[1];
  const reasons: string[] = [];
  if (!positionFits) {
    reasons.push(
      `${String(heightRange[0])}–${String(heightRange[1])} in is typical for ${POSITION_LABELS[draft.position]}`,
    );
  }
  if (draft.ratings.speed >= 78 || draft.ratings.threePoint >= 78)
    reasons.push('athletic shot profile');
  const bodyTradeoffNote =
    preview.physicalTradeoffs.map((entry) => entry.reason).join(' ') ||
    preview.advisories.map((entry) => entry.message).join(' ') ||
    null;

  const portrait = input.portrait ?? {
    src: null,
    alt: null,
    initials: initialsOf(draft.firstName, draft.lastName),
  };

  return {
    stage: input.stage,
    identity: {
      firstName: draft.firstName,
      lastName: draft.lastName,
      displayName,
      age: draft.age,
      positionLabel: POSITION_LABELS[draft.position],
      overall: controlled?.overall ?? preview.overall,
      archetypeLabel: ARCHETYPE_LABELS[archetype],
      badgeLabel: standard,
    },
    portrait,
    portraitLibrary: input.portraitLibrary,
    body: {
      selectedPositionId: draft.position,
      positions: POSITIONS.map((position) => {
        const range = HOOP_LEGACY_CREATION_RULES.heightInchesByPosition[position];
        const fits = draft.heightInches >= range[0] && draft.heightInches <= range[1];
        return {
          id: position,
          label: POSITION_LABELS[position],
          available: true,
          note: fits ? null : `Typical ${String(range[0])}–${String(range[1])} in`,
        };
      }),
      measurements: [
        {
          id: 'heightInches',
          label: 'Height',
          valueLabel: hoopLegacyHeightLabel(draft.heightInches),
          input: {
            value: draft.heightInches,
            min: preview.absoluteBounds.heightInches[0],
            max: preview.absoluteBounds.heightInches[1],
            step: 1,
            unit: 'in',
          },
        },
        {
          id: 'weightLbs',
          label: 'Weight',
          valueLabel: `${String(draft.weightLbs)} lbs`,
          input: {
            value: draft.weightLbs,
            min: preview.absoluteBounds.weightLbs[0],
            max: preview.absoluteBounds.weightLbs[1],
            step: 1,
            unit: 'lb',
          },
        },
      ],
      bodyTypeLabel: frameLabel(draft.heightInches, draft.weightLbs),
      tradeoffNote: bodyTradeoffNote,
    },
    budget: {
      remaining: preview.remaining,
      total: preview.budget,
      spent: preview.spent,
      ratingCap: HOOP_LEGACY_CREATION_RULES.ratingMaximum,
      ratingRange: {
        min: HOOP_LEGACY_CREATION_RULES.ratingMinimum,
        max: HOOP_LEGACY_CREATION_RULES.ratingMaximum,
      },
      note: `Ratings are free up to ${String(HOOP_LEGACY_CREATION_RULES.ratingBase)}. Each point above costs 1–6 build points from the ${String(preview.budget)}-point budget.`,
    },
    ratingGroups,
    scouting: hoopLegacyScoutingViewOf(report, reasons.join(', ') || null),
    validation,
    tradeoff:
      preview.physicalTradeoffs.length > 0
        ? {
            title: 'Body trade-off',
            message: preview.physicalTradeoffs.map((entry) => entry.reason).join(' '),
          }
        : preview.remaining < 20
          ? {
              title: 'Budget is nearly spent',
              message:
                'Lower a rating to move points into another part of the build. Every point above 40 spends from the same budget.',
            }
          : null,
    busy: input.busy,
    busyLabel: 'Entering the draft…',
    error: input.error,
    leagueLabel: input.leagueLabel,
    finalActionLabel: 'Enter the draft',
    manifest: input.manifest,
    ...input.handlers,
  };
}
