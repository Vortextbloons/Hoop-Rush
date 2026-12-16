import {
  HOOP_LEGACY_CREATION_RULES,
  HOOP_LEGACY_ORIGIN_STORY_BREAKER_RULES,
  HOOP_LEGACY_RISE_BACKGROUND_RULES,
  HOOP_LEGACY_RISE_PROFILE_RULES,
  createHoopLegacyProspect,
  deriveHoopLegacyTendencies,
  getHoopLegacyOriginStory,
  hoopLegacyInterviewOptionFor,
  hoopLegacyInterviewOptionsFor,
  hoopLegacyRiseBackgroundProfile,
  hoopLegacyRisePathCatalog,
  hoopLegacyShowcaseDefaultFor,
  hoopLegacyShowcaseOptionsFor,
  hoopLegacyStandardPresetBuild,
  previewHoopLegacyBuild,
  resolveHoopLegacyPrimaryPosition,
  scoutHoopLegacyProspect,
  type HoopLegacyAgentPriority,
  type HoopLegacyBuildInput,
  type HoopLegacyBuildPreview,
  type HoopLegacyBuildRules,
  type HoopLegacyInterviewRole,
  type HoopLegacyOriginStoryId,
  type HoopLegacyProspect,
  type HoopLegacyRiseBackground,
  type HoopLegacyRisePreview,
  type HoopLegacyShowcaseChoice,
  type HoopLegacyUnrestrictedBuildPreview,
  type HoopLegacyWorkoutFocus,
} from '@hoop-rush/engine';
import {
  HOOP_LEGACY_PLAYSTYLE_TENDENCY_KEYS,
  POSITIONS,
  REQUIRED_RATING_KEYS,
  seasonKeySchema,
  type HoopLegacyArchetype,
  type HoopLegacyPlaystyleTendencyKey,
  type HoopLegacyCareerSetupSelection,
  type HoopLegacyPreDraftChoices,
  type HoopLegacyRiseProfileFactFacts,
  type HoopLegacyUniverse,
  type HoopRushManifest,
  type PortraitId,
  type PortraitLibrary,
  type Position,
  type Seed,
  type SimulationRatings,
} from '@hoop-rush/data-contracts';
import {
  HOOP_LEGACY_PLAYSTYLE_CONTROLS,
  previewHoopLegacyCareerBuild,
  reportHoopLegacyDraftClass,
  type HoopLegacyDraftClassReport,
} from '@hoop-rush/application/hoop-legacy';
import type {
  HoopLegacyAssessmentChoiceView,
  HoopLegacyAssessmentReadView,
  HoopLegacyAssessmentView,
  HoopLegacyBuilderErrorView,
  HoopLegacyBuilderHandlers,
  HoopLegacyBuilderStageId,
  HoopLegacyComparisonView,
  HoopLegacyMeasurementId,
  HoopLegacyPortraitView,
  HoopLegacyRatingKey,
  HoopLegacyRatingNotice,
  HoopLegacyScoutingView,
  HoopLegacyStoryBreakersView,
  HoopLegacyValidationIssueView,
} from './hoop-legacy-builder-view.js';

/**
 * The in-memory builder draft. It is presentation-owned state that is only
 * converted into an application build when the player enters the draft, so
 * navigating between stages never loses an edit.
 */
export interface HoopLegacyBuilderRiseDraft {
  readonly background: HoopLegacyRiseBackground;
  /** null derives the path's best ready attribute. */
  readonly standoutTool: HoopLegacyRatingKey | null;
  /** Slot order; repeats are allowed, so slots on one attribute stack. */
  readonly capBreakers: readonly (HoopLegacyRatingKey | null)[];
}

/** Pending Origin Stories breakers; the story itself comes from the setup. */
export interface HoopLegacyBuilderStoryDraft {
  /** Slot order; repeats are allowed, so slots on one attribute stack. */
  readonly capBreakers: readonly (HoopLegacyRatingKey | null)[];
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

const WORKOUT_FOCUS_OPTIONS: readonly HoopLegacyAssessmentChoiceView<HoopLegacyWorkoutFocus>[] = [
  { id: 'shooting', label: 'Shooting', note: 'Threes, midrange, free throws' },
  { id: 'finishing', label: 'Finishing', note: 'Rim scoring, strength, and lift' },
  { id: 'playmaking', label: 'Playmaking', note: 'Handle, passing, and offensive reads' },
  {
    id: 'perimeter-defense',
    label: 'Perimeter defense',
    note: 'On-ball defense, steals, and speed',
  },
  {
    id: 'interior-defense',
    label: 'Interior defense',
    note: 'Rim protection, boards, and strength',
  },
  { id: 'athleticism', label: 'Athleticism', note: 'Speed, strength, and vertical' },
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

function splitDisplayName(displayName: string): { firstName: string; lastName: string } {
  const parts = displayName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { firstName: '', lastName: '' };
  if (parts.length === 1) return { firstName: parts[0] ?? '', lastName: '' };
  return { firstName: parts.slice(0, -1).join(' '), lastName: parts[parts.length - 1] ?? '' };
}

function draftFromBuild(
  build: HoopLegacyBuildInput,
  rise: HoopLegacyBuilderRiseDraft | null,
  story: HoopLegacyBuilderStoryDraft | null = null,
) {
  const name = splitDisplayName(build.displayName);
  return {
    firstName: name.firstName,
    lastName: name.lastName,
    age: build.age,
    position: build.positions[0] ?? 'SG',
    // Every entry path starts from the shipped single-position builder, even
    // when the engine preset behind it lists two playable positions.
    secondaryPosition: null,
    heightInches: build.heightInches,
    weightLbs: build.weightLbs,
    ratings: { ...build.ratings },
    portraitId: null,
    rise,
    story,
  };
}

/**
 * The in-memory builder draft, derived from draftFromBuild above so the
 * state contract cannot drift from the constructor every entry path starts
 * from. The overlay restores the fields that constructor does not set (or
 * sets to null) but edits later add.
 */
export type HoopLegacyBuilderDraft = Omit<
  ReturnType<typeof draftFromBuild>,
  'secondaryPosition' | 'portraitId'
> & {
  /**
   * One optional playable position after the primary, for a Rise build only.
   * Null or undefined keeps the shipped single-position build; a value equal
   * to `position` is dropped when the build input is formed.
   */
  readonly secondaryPosition?: Position | null;
  /** Face chosen in the builder; null keeps the identity's derived assignment. */
  readonly portraitId: PortraitId | null;
  /**
   * Explicit play-style overrides for a Rise build only. Absent or empty keeps
   * the tendencies derived from the ratings and positions; Lab and Origin
   * Stories drafts never carry overrides, so their shipped inputs are unchanged.
   */
  readonly tendencies?: Partial<Record<HoopLegacyPlaystyleTendencyKey, number>>;
};

/**
 * The engine's standard preset is the starting point; every edit is validated
 * by the same engine rules as a fully custom build. The Rise path seeds the
 * preset's ratings from its own projected starting profile, which is free.
 */
export function hoopLegacyInitialBuilderDraft(): HoopLegacyBuilderDraft {
  return hoopLegacyRiseBuilderDraftFrom(
    draftFromBuild(hoopLegacyStandardPresetBuild({ displayName: '' }), null),
  );
}

/** An editable builder draft seeded from a fictional origin story. */
export function hoopLegacyOriginStoryBuilderDraft(
  storyId: HoopLegacyOriginStoryId,
): HoopLegacyBuilderDraft {
  return draftFromBuild(getHoopLegacyOriginStory(storyId).build, null, {
    capBreakers: Array.from(
      { length: HOOP_LEGACY_ORIGIN_STORY_BREAKER_RULES.capBreakers },
      () => null,
    ),
  });
}

/** The builder draft for the chosen career entry path. */
export function hoopLegacyCareerEntryBuilderDraft(
  setup: HoopLegacyCareerSetupSelection,
): HoopLegacyBuilderDraft {
  if (setup.mode === 'origin-stories') return hoopLegacyOriginStoryBuilderDraft(setup.storyId);
  if (setup.mode === 'lab') {
    return draftFromBuild(hoopLegacyStandardPresetBuild({ displayName: '' }), null);
  }
  return hoopLegacyInitialBuilderDraft();
}

/**
 * A Rise draft whose ratings start exactly on the path's projected profile, so
 * the prospect enters the builder with nothing spent and every legal gain
 * charged from that profile.
 */
export function hoopLegacyRiseBuilderDraftFrom(
  template: HoopLegacyBuilderDraft,
  rise: HoopLegacyBuilderRiseDraft = {
    background: 'college',
    standoutTool: null,
    capBreakers: [null, null, null],
  },
): HoopLegacyBuilderDraft {
  const base: HoopLegacyBuilderDraft = { ...template, rise };
  const preview = previewHoopLegacyBuild(hoopLegacyBuilderInput(base), { mode: 'rise' });
  return { ...base, ratings: { ...(preview.rise?.baselineRatings ?? base.ratings) } };
}

export function hoopLegacyBuilderInput(draft: HoopLegacyBuilderDraft): HoopLegacyBuildInput {
  return {
    displayName: `${draft.firstName} ${draft.lastName}`.trim(),
    age: draft.age,
    // A Rise prospect may also cover one secondary spot. It rides after the
    // primary the caps, frame, and age were priced from; Lab and Origin
    // Stories builds keep their existing single-position input.
    positions:
      draft.rise !== null &&
      draft.secondaryPosition != null &&
      draft.secondaryPosition !== draft.position
        ? [draft.position, draft.secondaryPosition]
        : [draft.position],
    heightInches: draft.heightInches,
    weightLbs: draft.weightLbs,
    ratings: draft.ratings,
    // Style rides only on a Rise build, and only the dials the player moved.
    // Untouched dials keep the engine-derived values in the preview, scouting,
    // and drafted prospect; Lab and Origin Stories keep their shipped input.
    ...(draft.rise === null ||
    draft.tendencies === undefined ||
    HOOP_LEGACY_PLAYSTYLE_TENDENCY_KEYS.every((key) => draft.tendencies?.[key] === undefined)
      ? {}
      : {
          tendencies: Object.fromEntries(
            HOOP_LEGACY_PLAYSTYLE_TENDENCY_KEYS.filter(
              (key) => draft.tendencies?.[key] !== undefined,
            ).map((key) => [key, draft.tendencies?.[key] as number]),
          ),
        }),
    ...(draft.rise === null
      ? {}
      : {
          rise: {
            background: draft.rise.background,
            ...(draft.rise.standoutTool === null ? {} : { standoutTool: draft.rise.standoutTool }),
            capBreakers: draft.rise.capBreakers.filter(
              (key): key is HoopLegacyRatingKey => key !== null,
            ),
          },
        }),
    // Only an Origin Stories draft opts in. Rise and The Lab keep the legacy
    // build input so their callers and saved shapes stay exactly as shipped.
    ...(draft.story === null
      ? {}
      : {
          originStory: {
            capBreakers: draft.story.capBreakers.filter(
              (key): key is HoopLegacyRatingKey => key !== null,
            ),
          },
        }),
  };
}

export function hoopLegacyIsStandardDraft(draft: HoopLegacyBuilderDraft): boolean {
  if (draft.rise !== null) {
    if (draft.secondaryPosition != null && draft.secondaryPosition !== draft.position) {
      return false;
    }
    if (draft.rise.standoutTool !== null) return false;
    if (draft.rise.capBreakers.some((key) => key !== null)) return false;
    if (
      draft.tendencies !== undefined &&
      HOOP_LEGACY_PLAYSTYLE_TENDENCY_KEYS.some((key) => draft.tendencies?.[key] !== undefined)
    ) {
      return false;
    }
    const preview = previewHoopLegacyBuild(hoopLegacyBuilderInput(draft), { mode: 'rise' });
    return (
      preview.rise !== null &&
      (Object.keys(draft.ratings) as HoopLegacyRatingKey[]).every(
        (key) => draft.ratings[key] === preview.rise?.baselineRatings[key],
      )
    );
  }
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

export function hoopLegacyHeightLabel(inches: number): string {
  const feet = Math.floor(inches / 12);
  const remainder = inches % 12;
  return `${String(feet)}'${String(remainder)}" (${String(inches)} in)`;
}

const RISE_SLOT_COUNT = HOOP_LEGACY_RISE_PROFILE_RULES.capBreakers;

/**
 * Keeps a story build legal when its caps move under an already-bought rating.
 * A removed or reassigned breaker lowers a cap, and a body change moves the
 * effective rating, so either can push a purchased point past the ceiling.
 * Clamping the entered value returns the spend automatically because pricing
 * reads the same draft, and the notice names the affected skills.
 */
function clampHoopLegacyStoryRatings(
  draft: HoopLegacyBuilderDraft,
  rules: HoopLegacyBuildRules,
): { readonly draft: HoopLegacyBuilderDraft; readonly notice: string | null } {
  const preview = previewHoopLegacyBuild(hoopLegacyBuilderInput(draft), rules);
  const ratings: SimulationRatings = { ...draft.ratings };
  const clamped: HoopLegacyRatingKey[] = [];
  for (const key of REQUIRED_RATING_KEYS) {
    const limit = preview.ratingLimits[key];
    if (ratings[key] > limit.maximum) {
      ratings[key] = limit.maximum;
      clamped.push(key);
    } else if (ratings[key] < limit.minimum) {
      ratings[key] = limit.minimum;
    }
  }
  if (clamped.length === 0) return { draft, notice: null };
  const names = clamped.map((key) => RATING_LABELS[key].toLowerCase()).join(', ');
  return {
    draft: { ...draft, ratings },
    notice: `The story cap could not hold every bought point: ${names} moved down to stay inside the cap. That spend returned to the budget.`,
  };
}

/**
 * The one rule for a change that moves the path's starting profile: the age,
 * background, standout tool, frame, or position. A deliberate edit is read as
 * its offset above the profile the player was looking at, so the new profile
 * carries that intent forward, an untouched row lands exactly on the new free
 * baseline, and a row the new cap cannot hold clamps with a named notice.
 * Breakers are replayed against the new caps, and one that no longer buys a
 * full point returns to its slot rather than being applied silently.
 *
 * The free reference the engine charges from is the *effective* starting
 * profile (the rated value after the frame trade-off), so the offset must be
 * measured against that. Using the pre-frame baseline would treat a path whose
 * frame moves speed or strength as if the player had bought those points.
 *
 * An Origin Story reuses the same rule: its caps are authored facts, so a
 * breaker or body change clamps any bought point the new limit cannot hold.
 */
export function hoopLegacyRiseRebase(
  draft: HoopLegacyBuilderDraft,
  patch: Partial<
    Pick<
      HoopLegacyBuilderDraft,
      'age' | 'position' | 'secondaryPosition' | 'heightInches' | 'weightLbs' | 'rise' | 'story'
    >
  >,
  rules: HoopLegacyBuildRules = { mode: 'rise' },
): { readonly draft: HoopLegacyBuilderDraft; readonly notice: string | null } {
  // A primary move onto the chosen secondary clears it rather than leaving a
  // duplicate build; every other edit on the draft rides through untouched.
  const resolvedPosition = patch.position ?? draft.position;
  const resolvedSecondary =
    patch.secondaryPosition !== undefined ? patch.secondaryPosition : draft.secondaryPosition;
  const next: HoopLegacyBuilderDraft = {
    ...draft,
    ...patch,
    secondaryPosition:
      resolvedSecondary != null && resolvedSecondary === resolvedPosition
        ? null
        : resolvedSecondary,
  };
  if (next.rise === null) {
    // A story's ceilings come from its authored data, so a body or breaker
    // change only moves the effective ratings. Clamp a bought point the story
    // cap can no longer hold so the builder stays legal without moving the cap.
    return next.story === null
      ? { draft: next, notice: null }
      : clampHoopLegacyStoryRatings(next, rules);
  }
  const rise = next.rise;
  const before = previewHoopLegacyBuild(hoopLegacyBuilderInput(draft), rules);
  const base = before.rise;
  if (base === null) return { draft: next, notice: null };

  const rebased: HoopLegacyBuilderDraft = { ...next, ratings: { ...draft.ratings } };
  const first = previewHoopLegacyBuild(hoopLegacyBuilderInput(rebased), rules);
  const newBase = first.rise;
  if (newBase === null) return { draft: next, notice: null };

  const ratings: SimulationRatings = { ...draft.ratings };
  const clamped: HoopLegacyRatingKey[] = [];
  for (const key of REQUIRED_RATING_KEYS) {
    // A deliberate gain is what the player bought above the free profile's
    // effective rating; anything at or below it was free and stays free.
    const bought = Math.max(0, before.effectiveRatings[key] - base.effectiveBaseline[key]);
    const limit = first.ratingLimits[key];
    const value = newBase.baselineRatings[key] + bought;
    const bounded = Math.min(limit.maximum, Math.max(limit.minimum, value));
    if (bought > 0 && bounded < value) clamped.push(key);
    ratings[key] = bounded;
  }

  const slots = replayRiseBreakerSlots(rise.capBreakers, rise, { ...rebased, ratings }, rules);
  const notices: string[] = [];
  if (clamped.length > 0) {
    const names = clamped.map((key) => RATING_LABELS[key].toLowerCase()).join(', ');
    notices.push(
      `The new caps could not hold every bought point: ${names} moved down to stay inside the cap. That spend returned to the budget.`,
    );
  }
  if (slots.returned.length > 0) {
    const names = slots.returned.map((key) => RATING_LABELS[key].toLowerCase()).join(', ');
    notices.push(
      `${names} already reached the ${String(HOOP_LEGACY_RISE_PROFILE_RULES.absoluteRatingMaximum)} ceiling, so that cap breaker came back to its slot.`,
    );
  }
  return {
    draft: { ...rebased, ratings, rise: { ...rise, capBreakers: slots.capBreakers } },
    notice: notices.length === 0 ? null : notices.join(' '),
  };
}

/**
 * Replays breaker slots against the build's caps, in slot order. A slot the
 * engine says cannot raise its cap returns to the unspent state and is
 * reported, instead of being written into a wasted allocation.
 */
function replayRiseBreakerSlots(
  previous: readonly (HoopLegacyRatingKey | null)[],
  rise: HoopLegacyBuilderRiseDraft,
  draft: HoopLegacyBuilderDraft,
  rules: HoopLegacyBuildRules,
): {
  readonly capBreakers: readonly (HoopLegacyRatingKey | null)[];
  readonly returned: readonly HoopLegacyRatingKey[];
} {
  const capBreakers: (HoopLegacyRatingKey | null)[] = [];
  const returned: HoopLegacyRatingKey[] = [];
  const accepted: HoopLegacyRatingKey[] = [];
  for (let index = 0; index < RISE_SLOT_COUNT; index += 1) {
    const slot = previous[index] ?? null;
    if (slot === null) {
      capBreakers.push(null);
      continue;
    }
    const preview = previewHoopLegacyBuild(
      hoopLegacyBuilderInput({ ...draft, rise: { ...rise, capBreakers: [...accepted, slot] } }),
      rules,
    );
    if (preview.issues.some((issue) => issue.code === 'rise-breaker-at-ceiling')) {
      returned.push(slot);
      capBreakers.push(null);
      continue;
    }
    accepted.push(slot);
    capBreakers.push(slot);
  }
  return { capBreakers, returned };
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
  readonly preDraft?: {
    readonly agentPriority: { readonly id: string; readonly label: string; readonly note: string };
    readonly showcase: {
      readonly scenarioLabel: string;
      readonly choiceLabel: string;
      readonly skipped: boolean;
      readonly score: number;
      readonly note: string;
      readonly evidence: readonly { readonly field: HoopLegacyRatingKey; readonly value: number }[];
    };
  } | null;
}

export function hoopLegacyScoutingViewOf(
  report: ScoutViewReport | null,
  reason: string | null = null,
  path: HoopLegacyPathView | null = null,
  preDraft: ScoutViewReport['preDraft'] = null,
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
      path,
      agentPriority: null,
      showcase: null,
      message: 'Finish the blocking build issues and the live report appears here.',
    };
  }
  const resolvedPreDraft = preDraft ?? report.preDraft ?? null;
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
    path,
    agentPriority: resolvedPreDraft?.agentPriority ?? null,
    showcase:
      resolvedPreDraft === null
        ? null
        : {
            scenarioLabel: resolvedPreDraft.showcase.scenarioLabel,
            choiceLabel: resolvedPreDraft.showcase.choiceLabel,
            skipped: resolvedPreDraft.showcase.skipped,
            score: resolvedPreDraft.showcase.score,
            note: resolvedPreDraft.showcase.note,
            evidence: resolvedPreDraft.showcase.evidence.map((entry) => ({
              id: entry.field,
              label: ratingLabel(entry.field),
              valueLabel: String(entry.value),
            })),
          },
    updatedLabel: 'Updated with this rating change',
  };
}

const EVIDENCE_LABELS: Readonly<Record<'low' | 'medium' | 'high', string>> = {
  low: 'Thin evidence',
  medium: 'Moderate evidence',
  high: 'Strong evidence',
};

function groupReadinessOf(
  rise: HoopLegacyRisePreview,
  keys: readonly HoopLegacyRatingKey[],
): number {
  let total = 0;
  let count = 0;
  for (const key of keys) {
    const entry = rise.attributes.find((candidate) => candidate.rating === key);
    if (entry === undefined) continue;
    const span = entry.cap - entry.minimum;
    total += span <= 0 ? 0 : Math.min(1, Math.max(0, (entry.effective - entry.minimum) / span));
    count += 1;
  }
  return count === 0 ? 0 : Math.round((total / count) * 100);
}

function capRangeOf(preview: HoopLegacyBuildPreview | HoopLegacyUnrestrictedBuildPreview): {
  readonly min: number;
  readonly max: number;
} {
  if (preview.rise === null && preview.originStory?.eligible !== true) {
    return {
      min: HOOP_LEGACY_CREATION_RULES.ratingMaximum,
      max: HOOP_LEGACY_CREATION_RULES.ratingMaximum,
    };
  }
  if (preview.rise === null) {
    const caps = REQUIRED_RATING_KEYS.map((key) => preview.originStory?.caps[key] ?? 0);
    return { min: Math.min(...caps), max: Math.max(...caps) };
  }
  return preview.rise.attributes.reduce(
    (range, entry) => ({
      min: Math.min(range.min, entry.cap),
      max: Math.max(range.max, entry.cap),
    }),
    { min: HOOP_LEGACY_RISE_PROFILE_RULES.absoluteRatingMaximum, max: 0 },
  );
}

/**
 * The path facts a Rise builder shows in scouting and on the dossier. Every
 * number here comes from the engine preview; this only labels it.
 */
export function hoopLegacyPathViewOf(
  preview: HoopLegacyBuildPreview | HoopLegacyUnrestrictedBuildPreview,
  draft: HoopLegacyBuilderDraft,
  seasonKey: string,
) {
  const rise = preview.rise;
  if (rise === null || draft.rise === null) return null;
  const rules = HOOP_LEGACY_RISE_BACKGROUND_RULES[rise.background];
  const period = hoopLegacyRisePathCatalog(seasonKeySchema.parse(seasonKey)).paths.find(
    (entry) => entry.id === rise.background,
  );
  const label = period?.label ?? rise.backgroundLabel;
  const slots = Array.from({ length: RISE_SLOT_COUNT }, (_, index) => {
    const rating = draft.rise?.capBreakers[index] ?? null;
    if (rating === null) return { index, rating: null, label: null, capLabel: null };
    const entry = rise.attributes.find((candidate) => candidate.rating === rating);
    return {
      index,
      rating,
      label: RATING_LABELS[rating],
      capLabel: entry === undefined ? null : String(entry.cap),
    };
  });
  return {
    backgroundId: rise.background,
    label,
    evidenceLabel: EVIDENCE_LABELS[rise.evidence],
    readinessNote: rise.readinessNote,
    ageRange: { min: rules.ageRange[0], max: rules.ageRange[1] },
    ageNote: `${label} starts at ${String(rules.ageRange[0])} to ${String(rules.ageRange[1])}.`,
    runwayNote:
      rise.ageRunway >= 0.7
        ? 'A long runway: this prospect can close much of the gap to the caps.'
        : rise.ageRunway >= 0.5
          ? 'A steady runway: expect gradual growth toward the caps.'
          : 'A short runway: the role is close to set and gains come slowly.',
    standoutTool: rise.standoutTool,
    standoutToolLabel: RATING_LABELS[rise.standoutTool],
    growthFocusLabel: RATING_LABELS[rise.growthFocus],
    breakers: {
      total: HOOP_LEGACY_RISE_PROFILE_RULES.capBreakers,
      used: rise.capBreakers.length,
      remaining: rise.capBreakersRemaining,
      standoutOptions: standoutToolOptionsOf(rise.background),
      slots,
    },
  };
}

/** The Rise starting-path block exactly as hoopLegacyPathViewOf builds it. */
export type HoopLegacyPathView = NonNullable<ReturnType<typeof hoopLegacyPathViewOf>>;

/**
 * Attributes the chosen path actually honors as a standout tool. The engine
 * accepts a tool only from the path's ready groups, so the chooser offers
 * exactly those rather than the full attribute list.
 */
function standoutToolOptionsOf(
  background: HoopLegacyRiseBackground,
): readonly HoopLegacyRatingKey[] {
  const rules = HOOP_LEGACY_RISE_BACKGROUND_RULES[background];
  return REQUIRED_RATING_KEYS.filter(
    (key) =>
      hoopLegacyRiseBackgroundProfile({
        background,
        age: rules.ageRange[0],
        positions: ['SF'],
        standoutTool: key,
      }).standoutTool === key,
  );
}

export function hoopLegacyPathChooserViewOf(
  rise: HoopLegacyBuilderRiseDraft,
  draft: HoopLegacyBuilderDraft,
  seasonKey: string,
) {
  const catalog = hoopLegacyRisePathCatalog(seasonKeySchema.parse(seasonKey));
  const selected = catalog.paths.find((entry) => entry.id === rise.background);
  const rules = HOOP_LEGACY_RISE_BACKGROUND_RULES[rise.background];
  return {
    selectedId: rise.background,
    label: selected?.label ?? rules.label,
    options: catalog.paths.map((entry) => {
      const option = HOOP_LEGACY_RISE_BACKGROUND_RULES[entry.id];
      const fits = draft.age >= option.ageRange[0] && draft.age <= option.ageRange[1];
      return {
        id: entry.id,
        label: entry.label,
        note: entry.readinessNote,
        available: fits,
        noteLimit: fits
          ? null
          : `Starts at ${String(option.ageRange[0])} to ${String(option.ageRange[1])}`,
      };
    }),
    ageRange: { min: rules.ageRange[0], max: rules.ageRange[1] },
    ageNote: `${selected?.label ?? rules.label} starts at ${String(rules.ageRange[0])} to ${String(rules.ageRange[1])}.`,
  };
}

/** The starting-background chooser exactly as hoopLegacyPathChooserViewOf builds it. */
export type HoopLegacyPathChooserView = ReturnType<typeof hoopLegacyPathChooserViewOf>;

/** One chooser option; the builder always sets the limit note the contract keeps optional. */
export type HoopLegacyBackgroundOptionView = Omit<
  HoopLegacyPathChooserView['options'][number],
  'noteLimit'
> & {
  /** Reason the path cannot be used for the current body or age. */
  readonly noteLimit?: string | null;
};

/**
 * The standard Origin Story breaker picker. Every number comes from the
 * engine's preview against the authored catalog story, so the view only labels
 * the caps it is given and never recomputes eligibility.
 */
export function hoopLegacyStoryBreakersViewOf(
  preview: HoopLegacyBuildPreview | HoopLegacyUnrestrictedBuildPreview,
  draft: HoopLegacyBuilderDraft,
): HoopLegacyStoryBreakersView | null {
  const originStory = preview.originStory;
  const story = draft.story;
  if (originStory === null || !originStory.eligible || story === null) return null;
  const slots = Array.from({ length: originStory.capBreakersAvailable }, (_, index) => {
    const rating = story.capBreakers[index] ?? null;
    if (rating === null) return { index, rating: null, label: null, capLabel: null };
    return {
      index,
      rating,
      label: RATING_LABELS[rating],
      capLabel: String(originStory.caps[rating]),
      currentLabel: String(draft.ratings[rating]),
    };
  });
  const caps = REQUIRED_RATING_KEYS.map((key) => originStory.caps[key]);
  return {
    standoutTool: originStory.standoutTool,
    standoutToolLabel:
      originStory.standoutTool === null ? null : RATING_LABELS[originStory.standoutTool],
    capRange: { min: Math.min(...caps), max: Math.max(...caps) },
    note: `Each breaker adds one point to a skill's development cap. Current ratings, overall, and budget stay put, and three breakers can stack on one skill. Ratings entered also stay inside each skill's cap, so a breaker can allow a legal gain now instead of waiting for growth.`,
    breakers: {
      total: originStory.capBreakersAvailable,
      used: originStory.capBreakers.length,
      remaining: originStory.capBreakersRemaining,
      standoutOptions: [],
      slots,
    },
  };
}

/**
 * The same path block rebuilt from the facts saved with a prospect, so the
 * draft dossier and a reloaded save read the path exactly as creation showed.
 * The period label comes from the engine's season-keyed catalog, so it cannot
 * drift between creation and reload.
 */
export function hoopLegacySavedPathViewOf(
  fact: HoopLegacyRiseProfileFactFacts,
  seasonKey: string,
): HoopLegacyPathView {
  const catalog = hoopLegacyRisePathCatalog(seasonKeySchema.parse(seasonKey));
  const entry = catalog.paths.find((path) => path.id === fact.background);
  const rules = HOOP_LEGACY_RISE_BACKGROUND_RULES[fact.background];
  const label = entry?.label ?? rules.label;
  const slots = Array.from({ length: RISE_SLOT_COUNT }, (_, index) => {
    const rating = fact.capBreakers[index] ?? null;
    if (rating === null) return { index, rating: null, label: null, capLabel: null };
    return {
      index,
      rating,
      label: RATING_LABELS[rating],
      capLabel: String(fact.developmentCaps[rating]),
    };
  });
  return {
    backgroundId: fact.background,
    label,
    evidenceLabel: EVIDENCE_LABELS[entry?.evidence ?? rules.evidence],
    readinessNote: entry?.readinessNote ?? rules.readinessNote,
    ageRange: { min: rules.ageRange[0], max: rules.ageRange[1] },
    ageNote: `${label} starts at ${String(rules.ageRange[0])} to ${String(rules.ageRange[1])}.`,
    runwayNote: `Started at ${String(fact.age)} with these caps carried into the career.`,
    standoutTool: fact.standoutTool,
    standoutToolLabel: RATING_LABELS[fact.standoutTool],
    growthFocusLabel: RATING_LABELS[fact.standoutTool],
    breakers: {
      total: HOOP_LEGACY_RISE_PROFILE_RULES.capBreakers,
      used: fact.capBreakers.length,
      remaining: HOOP_LEGACY_RISE_PROFILE_RULES.capBreakers - fact.capBreakers.length,
      standoutOptions: [],
      slots,
    },
  };
}

function validationOf(
  preview: HoopLegacyBuildPreview | HoopLegacyUnrestrictedBuildPreview,
  draft: HoopLegacyBuilderDraft,
) {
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

/** The authoritative stage validation exactly as validationOf builds it. */
export type HoopLegacyBuilderValidationView = ReturnType<typeof validationOf>;

export interface HoopLegacyBuilderPresentationInput {
  readonly stage: HoopLegacyBuilderStageId;
  readonly draft: HoopLegacyBuilderDraft;
  readonly seed: Seed;
  readonly generatedClass: readonly HoopLegacyProspect[];
  readonly manifest: HoopRushManifest | null;
  readonly leagueLabel: string | null;
  readonly portrait: HoopLegacyPortraitView | null;
  readonly portraitLibrary: PortraitLibrary | null;
  /** The universe already created for this run; null before setup finishes. */
  readonly universe: HoopLegacyUniverse | null;
  readonly setup: HoopLegacyCareerSetupSelection;
  readonly preDraftChoices: HoopLegacyPreDraftChoices;
  /** The save's pinned starting season; period labels resolve against it. */
  readonly startingSeasonKey: string;
  /** Team labels for the assessment's fit list. */
  readonly teamLabelOf?: (franchiseId: string) => { label: string; abbreviation: string };
  readonly busy: boolean;
  readonly error: HoopLegacyBuilderErrorView | null;
  readonly ratingNotice?: HoopLegacyRatingNotice | null;
  /** Feedback for a path/body change that moved ratings or returned a breaker. */
  readonly notice?: string | null;
  readonly handlers: HoopLegacyBuilderHandlers;
}

function careerEntryViewOf(setup: HoopLegacyCareerSetupSelection) {
  if (setup.mode === 'origin-stories') {
    const story = getHoopLegacyOriginStory(setup.storyId);
    const selected = new Set(setup.objectiveIds ?? []);
    return {
      modeLabel: 'Origin Stories',
      classificationLabel:
        story.universeClassification === 'custom' ? 'Custom league' : 'Standard league',
      summary: story.circumstances,
      budgetLabel: 'Standard budget',
      story: {
        title: story.title,
        circumstances: story.circumstances,
        objectives: story.optionalObjectives
          .filter((objective) => selected.has(objective.id))
          .map((objective) => ({
            id: objective.id,
            label: objective.label,
            note: objective.description,
          })),
      },
    };
  }
  if (setup.mode === 'lab') {
    return {
      modeLabel: 'The Lab',
      classificationLabel: 'Custom league',
      summary: 'A custom league with no build budget, used to test unusual prospects.',
      budgetLabel: 'No budget limit',
      story: null,
    };
  }
  return {
    modeLabel: 'The Rise',
    classificationLabel: 'Standard league',
    summary: 'The standard rookie path with the shared build budget.',
    budgetLabel: 'Standard budget',
    story: null,
  };
}

/** The chosen career-entry context exactly as careerEntryViewOf builds it. */
export type HoopLegacyCareerEntryView = ReturnType<typeof careerEntryViewOf>;
export type HoopLegacyCareerEntryStoryView = NonNullable<HoopLegacyCareerEntryView['story']>;

function ratingLabel(key: HoopLegacyRatingKey): string {
  return RATING_LABELS[key];
}

function choiceLabel<TId extends string>(
  options: readonly HoopLegacyAssessmentChoiceView<TId>[],
  id: TId,
): string {
  return options.find((option) => option.id === id)?.label ?? id;
}

const PRIORITY_OPTIONS: readonly HoopLegacyAssessmentChoiceView<HoopLegacyAgentPriority>[] = [
  {
    id: 'early-minutes',
    label: 'Early minutes',
    note: 'Find the clearest path to playing time now.',
  },
  {
    id: 'development-support',
    label: 'Development support',
    note: 'Prioritize a staff that invests reps in young players.',
  },
  { id: 'contention', label: 'Contention', note: 'Prioritize a team ready to win now.' },
];

function showcaseOptionsOf(
  positions: readonly Position[],
): readonly HoopLegacyAssessmentChoiceView<HoopLegacyShowcaseChoice>[] {
  return hoopLegacyShowcaseOptionsFor(positions).map((option) => ({
    id: option.id,
    label: option.label,
    note: option.note,
  }));
}

/**
 * Position-aware interview shortlist from the engine catalog, ordered by the
 * prospect's real ratings at their chosen primary. A role the prospect already
 * picked (including the legacy default) stays visible even when it falls
 * outside the shortlist, so replaying a saved assessment never drops it.
 */
function interviewOptionsOf(
  positions: readonly Position[],
  ratings: SimulationRatings,
  selected: HoopLegacyInterviewRole,
): {
  readonly options: readonly HoopLegacyAssessmentChoiceView<HoopLegacyInterviewRole>[];
  readonly prompt: string;
} {
  const primary = positions[0] ?? 'SF';
  const catalog = hoopLegacyInterviewOptionsFor(positions, ratings);
  const selectedOption = hoopLegacyInterviewOptionFor(selected, positions, ratings);
  const listed = catalog.some((option) => option.id === selected)
    ? catalog
    : [
        ...catalog,
        {
          ...selectedOption,
          note: `Kept from your earlier choice. ${selectedOption.note}`,
        },
      ];
  return {
    options: listed.map((option) => ({
      id: option.id,
      label: option.label,
      note: `${option.note} Rated on ${option.ratings
        .map((field) => `${ratingLabel(field)} ${String(ratings[field])}`)
        .join(' · ')}.`,
    })),
    prompt: `As a ${POSITION_LABELS[primary]} (${positions.join('/')}), clubs ask: ${selectedOption.prompt} Your answer re-reads each team's need and fit for this role — estimate only, no guaranteed pick or minutes.`,
  };
}

function assessmentViewOf(input: {
  readonly report: HoopLegacyDraftClassReport;
  readonly choices: HoopLegacyPreDraftChoices;
  readonly prospect: HoopLegacyDraftClassReport['controlledProspect'];
  readonly teamLabelOf?: (franchiseId: string) => { label: string; abbreviation: string };
}): HoopLegacyAssessmentView {
  const { report, choices, prospect, teamLabelOf } = input;
  const preDraft = report.preDraftReport;
  // The showcase catalog is primary-first, matching the engine's stored
  // choice; the saved playable set itself stays in canonical order.
  const showcasePrimary = resolveHoopLegacyPrimaryPosition(
    prospect.player.positions,
    prospect.primaryPosition,
  );
  const showcasePositions =
    showcasePrimary === undefined
      ? prospect.player.positions
      : [showcasePrimary, ...prospect.player.positions.filter((p) => p !== showcasePrimary)];
  const showcaseOptions = showcaseOptionsOf(showcasePositions);
  const priorityFact = preDraft.agentPriority ?? null;
  const showcaseResult = preDraft.showcase ?? null;
  const selectedShowcase =
    choices.showcase?.skipped === true ? null : (choices.showcase?.choiceId ?? null);
  const priorityId = choices.priority ?? priorityFact?.id ?? 'early-minutes';
  const defaultShowcase = hoopLegacyShowcaseDefaultFor(
    showcasePositions,
    prospect.player.ratings,
    priorityId,
  );
  const defaultShowcaseLabel =
    showcaseOptions.find((option) => option.id === defaultShowcase)?.label ?? defaultShowcase;
  const showcaseView =
    priorityFact === null || showcaseResult === null
      ? null
      : {
          scenarioLabel: showcaseResult.scenarioLabel,
          scenarioNote: showcaseResult.scenarioNote,
          selectedId: selectedShowcase,
          options: showcaseOptions,
          skipped: showcaseResult.skipped,
          defaultId: defaultShowcase,
          defaultLabel: defaultShowcaseLabel,
          result: {
            label: 'Showcase read',
            valueLabel: `${String(showcaseResult.score)} / 100`,
            note: showcaseResult.skipped
              ? `Skipped · ${showcaseResult.choiceLabel} default`
              : showcaseResult.choiceLabel,
            metrics: showcaseResult.evidence.map((entry) => ({
              id: entry.field,
              label: ratingLabel(entry.field),
              valueLabel: String(entry.value),
            })),
          } satisfies HoopLegacyAssessmentReadView,
        };
  const priorityView =
    priorityFact === null
      ? null
      : {
          selected: choices.priority ?? priorityFact.id,
          options: PRIORITY_OPTIONS,
          note: priorityFact.note,
        };
  const workout: HoopLegacyAssessmentReadView = {
    label: 'Workout grade',
    valueLabel: `${String(preDraft.workout.score)} / 100`,
    note: `${choiceLabel(WORKOUT_FOCUS_OPTIONS, choices.workoutFocus)} group`,
    metrics: preDraft.workout.evidence.map((entry) => ({
      id: entry.field,
      label: ratingLabel(entry.field),
      valueLabel: String(entry.value),
    })),
  };
  const interviewCatalog = interviewOptionsOf(
    showcasePositions,
    prospect.player.ratings,
    choices.interviewRole,
  );
  const adjustment = preDraft.scoutingAdjustment;
  const fits = [...preDraft.teamReads]
    .sort((left, right) => {
      if (priorityFact !== null) {
        const priority = (right.priorityFit ?? 0) - (left.priorityFit ?? 0);
        if (priority !== 0) return priority;
      }
      return right.draftAdjustment - left.draftAdjustment || right.roleNeed - left.roleNeed;
    })
    .slice(0, 5)
    .map((read) => {
      const team = teamLabelOf?.(read.franchiseId) ?? {
        label: read.franchiseId,
        abbreviation: '',
      };
      return {
        franchiseId: read.franchiseId,
        teamLabel: team.label,
        abbreviation: team.abbreviation,
        roleNeed: read.roleNeed,
        roleFit: read.roleFit,
        draftAdjustment: read.draftAdjustment,
        priorityFit: read.priorityFit ?? null,
        closeLook: read.closeLook === true,
        reason: read.reason ?? null,
      };
    });
  const topFit = fits[0];
  const interview: HoopLegacyAssessmentReadView = {
    label: 'Role fit',
    valueLabel: `${String(preDraft.interview.roleFit)} / 100`,
    note: `${choiceLabel(interviewCatalog.options, choices.interviewRole)} interview${
      topFit === undefined
        ? ''
        : ` · strongest read ${topFit.teamLabel}: need ${String(topFit.roleNeed)}, fit ${String(topFit.roleFit)}`
    }. Estimate only.`,
    metrics: preDraft.interview.evidence.map((entry) => ({
      id: entry.field,
      label: ratingLabel(entry.field),
      valueLabel: String(entry.value),
    })),
  };
  const closeLookCount = fits.filter((fit) => fit.closeLook).length;
  const priorityNote =
    priorityFact === null
      ? null
      : `${priorityFact.label} priority ordered the fits${closeLookCount > 0 ? `; ${String(closeLookCount)} close-look club${closeLookCount === 1 ? '' : 's'} invited a workout` : ''}.`;
  return {
    status: 'complete',
    statusLabel: 'Live estimate',
    message: null,
    agentPriority: priorityView,
    showcase: showcaseView,
    workoutFocus: {
      selected: choices.workoutFocus,
      options: WORKOUT_FOCUS_OPTIONS,
    },
    interviewRole: {
      selected: choices.interviewRole,
      options: interviewCatalog.options,
      prompt: interviewCatalog.prompt,
    },
    workout,
    interview,
    scouting: {
      scoutingAdjustment: adjustment,
      draftRange: {
        low: report.scouting.draftRange.lowPick,
        high: report.scouting.draftRange.highPick,
      },
      label: 'Updated projection · Estimate',
      note:
        adjustment === 0
          ? 'The assessment left the league-wide read unchanged.'
          : `The assessment moved the league-wide read ${adjustment > 0 ? 'up' : 'down'} ${String(Math.abs(adjustment))} board ${Math.abs(adjustment) === 1 ? 'point' : 'points'}.`,
    },
    teamFits: fits,
    updatedLabel: priorityNote ?? 'Updates with the workout and interview choices.',
  };
}

function unavailableAssessmentView(
  message: string,
  choices: HoopLegacyPreDraftChoices,
  interviewContext?: {
    readonly positions: readonly Position[];
    readonly ratings: SimulationRatings;
  },
): HoopLegacyAssessmentView {
  const interviewCatalog =
    interviewContext === undefined
      ? null
      : interviewOptionsOf(
          interviewContext.positions,
          interviewContext.ratings,
          choices.interviewRole,
        );
  return {
    status: 'unavailable',
    statusLabel: 'Unavailable',
    message,
    agentPriority: null,
    showcase: null,
    workoutFocus: {
      selected: choices.workoutFocus,
      options: WORKOUT_FOCUS_OPTIONS,
    },
    interviewRole: {
      selected: choices.interviewRole,
      options: interviewCatalog?.options ?? [],
      prompt: interviewCatalog?.prompt ?? null,
    },
    workout: null,
    interview: null,
    scouting: null,
    teamFits: [],
    updatedLabel: null,
  };
}

/**
 * The Rise style dials for the current draft. Derived values come from the
 * engine's own derivation over the preview's effective ratings, so an untouched
 * dial reads exactly what the prospect would carry with no override, and a
 * moved dial names the derived value it can return to.
 */
export function hoopLegacyBuilderPlaystyleViewOf(input: {
  readonly draft: HoopLegacyBuilderDraft;
  readonly preview: HoopLegacyBuildPreview | HoopLegacyUnrestrictedBuildPreview;
}) {
  const { draft, preview } = input;
  if (draft.rise === null) return null;
  const derived = deriveHoopLegacyTendencies(preview.effectiveRatings, preview.positions);
  const overrides = draft.tendencies ?? {};
  return {
    note: 'How often you choose each action, separate from how well your ratings let you do it. Style is free: it spends no budget and never changes a rating, a cap, or your overall. Scouts and the simulator read these choices, and you can change them any time in your career.',
    controls: HOOP_LEGACY_PLAYSTYLE_CONTROLS.map((control) => {
      const override = overrides[control.key];
      const derivedValue = derived[control.key];
      const value = preview.tendencies[control.key];
      return {
        key: control.key,
        label: control.label,
        summary: control.summary,
        value,
        statusLabel:
          override === undefined
            ? `Derived from your build · ${String(derivedValue)}`
            : `Custom · derived is ${String(derivedValue)}`,
        canClear: override !== undefined,
        clearLabel: `Use derived ${String(derivedValue)}`,
      };
    }),
  };
}

/** The Rise style dials exactly as hoopLegacyBuilderPlaystyleViewOf builds them. */
export type HoopLegacyBuilderPlaystyleView = NonNullable<
  ReturnType<typeof hoopLegacyBuilderPlaystyleViewOf>
>;

export function hoopLegacyBuilderViewOf(input: HoopLegacyBuilderPresentationInput) {
  const { draft, seed, generatedClass } = input;
  const build = hoopLegacyBuilderInput(draft);
  const careerPreview = previewHoopLegacyCareerBuild({ build, setup: input.setup });
  const preview = careerPreview.preview;
  const setupRules = careerPreview.setupRules;
  const budgetUnlimited = preview.budgetPolicy === 'unrestricted';
  const validation = validationOf(preview, draft);
  const controlled = validation.valid
    ? createHoopLegacyProspect({
        build,
        seed,
        ordinal: 0,
        buildRules: setupRules.buildRules,
      })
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
  const entry = careerEntryViewOf(input.setup);
  const standard = hoopLegacyIsStandardDraft(draft) ? 'Standard preset' : 'Custom build';
  const badgeLabel =
    input.setup.mode === 'origin-stories'
      ? 'Origin story build'
      : budgetUnlimited
        ? 'Lab build'
        : standard;

  let assessment: HoopLegacyAssessmentView | null = null;
  let preDraftFacts: ScoutViewReport['preDraft'] = null;
  if (input.stage === 'future') {
    const interviewContext = {
      positions:
        draft.secondaryPosition != null && draft.secondaryPosition !== draft.position
          ? [draft.position, draft.secondaryPosition]
          : [draft.position],
      ratings: preview.effectiveRatings,
    };
    if (!validation.valid) {
      assessment = unavailableAssessmentView(
        'Finish the blocking build issues and the combine report appears here.',
        input.preDraftChoices,
        interviewContext,
      );
    } else if (
      input.universe === null ||
      input.universe.universeKind !== setupRules.universeClassification
    ) {
      assessment = unavailableAssessmentView(
        `This ${setupRules.mode} entry needs a ${setupRules.universeClassification} universe.`,
        input.preDraftChoices,
        interviewContext,
      );
    } else {
      try {
        const draftReport = reportHoopLegacyDraftClass({
          universe: input.universe,
          build,
          setup: input.setup,
          preDraftChoices: input.preDraftChoices,
        });
        assessment = assessmentViewOf({
          report: draftReport,
          choices: input.preDraftChoices,
          prospect: draftReport.controlledProspect,
          ...(input.teamLabelOf === undefined ? {} : { teamLabelOf: input.teamLabelOf }),
        });
        const facts = draftReport.preDraftReport;
        if (facts.agentPriority !== undefined && facts.showcase !== undefined) {
          preDraftFacts = {
            agentPriority: facts.agentPriority,
            showcase: facts.showcase,
          };
        }
      } catch (error) {
        assessment = unavailableAssessmentView(
          error instanceof Error
            ? error.message
            : 'The workout and interview results could not be read.',
          input.preDraftChoices,
          interviewContext,
        );
      }
    }
  }

  const story = hoopLegacyStoryBreakersViewOf(preview, draft);
  const storyCaps = preview.originStory?.eligible === true;
  const capRange = capRangeOf(preview);
  const ratingGroups = RATING_GROUPS.map((group) => {
    let spent = 0;
    const ratings = group.keys.map((key) => {
      const value = draft.ratings[key];
      const cost = preview.ratingsCost[key];
      const cap = preview.ratingsCap[key];
      const delta = preview.ratingDeltas[key];
      spent += cost;
      const limit = preview.ratingLimits[key];
      const pricing = preview.ratingPricing[key];
      const breakerBase =
        preview.rise?.attributes.find((entry) => entry.rating === key)?.base ??
        (preview.originStory?.eligible === true ? preview.originStory.baseCaps[key] : null);
      return {
        key,
        label: RATING_LABELS[key],
        value,
        effectiveValue: preview.effectiveRatings[key],
        delta,
        cost: pricing.nextCost,
        min: limit.minimum,
        max: limit.maximum,
        cap,
        ...(breakerBase === null ? {} : { baseCap: breakerBase, breakerPoints: cap - breakerBase }),
        maxAffordable: pricing.maxAffordable,
        unlimited: budgetUnlimited,
        notice: input.ratingNotice?.key === key ? input.ratingNotice.message : null,
        canIncrease: value < pricing.maxAffordable,
        canDecrease: value > limit.minimum,
      };
    });
    return {
      id: group.id,
      label: group.label,
      spent,
      ...(preview.rise === null ? {} : { readiness: groupReadinessOf(preview.rise, group.keys) }),
      ratings,
    };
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
      positionLabel:
        draft.rise !== null &&
        draft.secondaryPosition != null &&
        draft.secondaryPosition !== draft.position
          ? `${POSITION_LABELS[draft.position]} / ${POSITION_LABELS[draft.secondaryPosition]}`
          : POSITION_LABELS[draft.position],
      overall: controlled?.overall ?? preview.overall,
      archetypeLabel: ARCHETYPE_LABELS[archetype],
      badgeLabel,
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
      // The Rise-only secondary, priced from the primary above. The primary
      // is excluded so one position can never be entered twice.
      ...(draft.rise === null
        ? {}
        : {
            selectedSecondaryPositionId:
              draft.secondaryPosition != null && draft.secondaryPosition !== draft.position
                ? draft.secondaryPosition
                : null,
            secondaryPositions: POSITIONS.filter((position) => position !== draft.position).map(
              (position) => {
                const range = HOOP_LEGACY_CREATION_RULES.heightInchesByPosition[position];
                const fits = draft.heightInches >= range[0] && draft.heightInches <= range[1];
                return {
                  id: position,
                  label: POSITION_LABELS[position],
                  available: true,
                  note: fits ? null : `Typical ${String(range[0])}–${String(range[1])} in`,
                };
              },
            ),
          }),
      measurements: [
        {
          id: 'heightInches' as const,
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
          id: 'weightLbs' as const,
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
      ratingCap:
        budgetUnlimited || preview.rise !== null || storyCaps
          ? null
          : HOOP_LEGACY_CREATION_RULES.ratingMaximum,
      capRange,
      ratingRange: {
        min: HOOP_LEGACY_CREATION_RULES.ratingMinimum,
        max: budgetUnlimited
          ? HOOP_LEGACY_CREATION_RULES.ratingMaximum
          : (preview.rise?.attributes.reduce(
              (high, entry) => Math.max(high, entry.cap),
              HOOP_LEGACY_CREATION_RULES.ratingMinimum,
            ) ??
            (storyCaps
              ? REQUIRED_RATING_KEYS.reduce(
                  (high, key) => Math.max(high, preview.ratingLimits[key].maximum),
                  HOOP_LEGACY_CREATION_RULES.ratingMinimum,
                )
              : HOOP_LEGACY_CREATION_RULES.ratingMaximum)),
      },
      unlimited: budgetUnlimited,
      note: budgetUnlimited
        ? `The Lab has no budget limit. Every rating still caps at ${String(HOOP_LEGACY_CREATION_RULES.ratingMaximum)} and every body and position rule still applies.`
        : preview.rise === null
          ? storyCaps
            ? `Your story is free at the authored values below. Each skill has its own development cap, so growth later follows the story's position, frame, and standout skill rather than one shared number.`
            : `Ratings are free up to ${String(HOOP_LEGACY_CREATION_RULES.ratingBase)}. Each point above costs 1–6 build points from the ${String(preview.budget)}-point budget.`
          : `Your ${preview.rise.backgroundLabel} profile is free at the values below. Each point above it costs budget, and every rating stops at its own cap for this background, position, and frame.`,
    },
    ratingGroups,
    playstyle: hoopLegacyBuilderPlaystyleViewOf({ draft, preview }),
    scouting: hoopLegacyScoutingViewOf(
      report,
      reasons.join(', ') || null,
      draft.rise === null ? null : hoopLegacyPathViewOf(preview, draft, input.startingSeasonKey),
      preDraftFacts,
    ),
    validation,
    assessment,
    entry,
    path:
      draft.rise === null
        ? null
        : hoopLegacyPathChooserViewOf(draft.rise, draft, input.startingSeasonKey),
    story,
    ...(input.notice == null ? {} : { notice: input.notice }),
    tradeoff:
      preview.physicalTradeoffs.length > 0
        ? {
            title: 'Body trade-off',
            message: preview.physicalTradeoffs.map((entry) => entry.reason).join(' '),
          }
        : preview.remaining !== null && preview.remaining < 20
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

/**
 * The builder presentation contract: exactly what hoopLegacyBuilderViewOf
 * returns, so the view props cannot drift from the presenter that builds them.
 * The overlay restores the fields inference cannot see: the body/budget/
 * rating-group contracts carry optionals the builder always sets (and the
 * group cap it never sets), and entry/notice stay optional view inputs.
 */
type HoopLegacyBuilderViewPropsBase = ReturnType<typeof hoopLegacyBuilderViewOf>;

/**
 * The shapes hoopLegacyBuilderViewOf builds inline, derived from its return
 * type above so they cannot drift from the builder. Each overlay only
 * restores the optionality or widening the explicit contract had and that
 * inference from the always-populated builder output would lose.
 */
export type HoopLegacyBuilderIdentityView = Omit<
  HoopLegacyBuilderViewPropsBase['identity'],
  'positionLabel' | 'overall' | 'archetypeLabel' | 'badgeLabel'
> & {
  readonly positionLabel: string | null;
  readonly overall: number | null;
  readonly archetypeLabel: string | null;
  readonly badgeLabel?: string | null;
};

export type HoopLegacyPositionOptionView = Omit<
  HoopLegacyBuilderViewPropsBase['body']['positions'][number],
  'id' | 'note'
> & {
  readonly id: string;
  readonly note?: string | null;
};

export type HoopLegacyMeasurementInputView = NonNullable<
  HoopLegacyBuilderViewPropsBase['body']['measurements'][number]['input']
>;

export type HoopLegacyMeasurementView = Omit<
  HoopLegacyBuilderViewPropsBase['body']['measurements'][number],
  'id' | 'input'
> & {
  readonly id: HoopLegacyMeasurementId;
  readonly input?: HoopLegacyMeasurementInputView | null;
};

export type HoopLegacyBodyView = Omit<
  HoopLegacyBuilderViewPropsBase['body'],
  | 'selectedPositionId'
  | 'positions'
  | 'secondaryPositions'
  | 'measurements'
  | 'bodyTypeLabel'
  | 'tradeoffNote'
> & {
  readonly selectedPositionId: string | null;
  readonly positions: readonly HoopLegacyPositionOptionView[];
  /**
   * Optional secondary position for a standard Rise build. Absent outside
   * The Rise, so The Lab and authored Origin Stories keep their shipped
   * single-position inputs. Null means the prospect plays only the primary.
   */
  readonly selectedSecondaryPositionId?: string | null;
  /** Secondary choices, never including the primary position. */
  readonly secondaryPositions?: readonly HoopLegacyPositionOptionView[];
  readonly measurements: readonly HoopLegacyMeasurementView[];
  readonly bodyTypeLabel?: string | null;
  /** Plain-language size consequence shown beside the body controls. */
  readonly tradeoffNote?: string | null;
};

export type HoopLegacyBudgetView = Omit<
  HoopLegacyBuilderViewPropsBase['budget'],
  'unlimited' | 'capRange'
> & {
  readonly capRange: { readonly min: number; readonly max: number };
  /** True when the build has no budget limit, so cost stops constraining. */
  readonly unlimited?: boolean;
};

export type HoopLegacyRatingView = Omit<
  HoopLegacyBuilderViewPropsBase['ratingGroups'][number]['ratings'][number],
  'effectiveValue' | 'delta' | 'cap' | 'unlimited' | 'notice'
> & {
  /** Rating the simulation and scouting use after body trade-offs. */
  readonly effectiveValue?: number | null;
  /** Effective minus purchased; omit when body choices do not change it. */
  readonly delta?: number | null;
  /** Development cap this attribute grows toward, after any cap breakers. */
  readonly cap?: number | null;
  /** True when the build has no budget limit, so cost stops constraining. */
  readonly unlimited?: boolean;
  /** Feedback for an entry that the cap or budget clamped. */
  readonly notice?: string | null;
};

export type HoopLegacyRatingGroupView = Omit<
  HoopLegacyBuilderViewPropsBase['ratingGroups'][number],
  'ratings' | 'readiness'
> & {
  /** Optional group spend ceiling; omit when the rules have no group cap. */
  readonly cap?: number | null;
  /** How far the group's current ratings sit toward their caps, 0–100. */
  readonly readiness?: number | null;
  readonly ratings: readonly HoopLegacyRatingView[];
};

export type HoopLegacyTradeoffView = NonNullable<HoopLegacyBuilderViewPropsBase['tradeoff']>;

export type HoopLegacyBuilderViewProps = Omit<
  HoopLegacyBuilderViewPropsBase,
  | 'body'
  | 'budget'
  | 'identity'
  | 'ratingGroups'
  | 'tradeoff'
  | 'entry'
  | 'notice'
  | 'path'
  | 'story'
  | 'assessment'
  | 'playstyle'
  | 'busyLabel'
  | 'finalActionLabel'
> & {
  readonly identity: HoopLegacyBuilderIdentityView;
  readonly body: HoopLegacyBodyView;
  readonly budget: HoopLegacyBudgetView;
  readonly ratingGroups: readonly HoopLegacyRatingGroupView[];
  readonly tradeoff?: HoopLegacyTradeoffView | null;
  /** Career path context shown above the editor. */
  readonly entry?: HoopLegacyCareerEntryView | null;
  /** Feedback for a path or body change that moved ratings or returned a breaker. */
  readonly notice?: string | null;
  /** Starting career path chooser; null for The Lab and Origin Stories. */
  readonly path?: HoopLegacyBuilderViewPropsBase['path'];
  /** Standard Origin Story starting breakers; null for Rise, The Lab, and custom stories. */
  readonly story?: HoopLegacyBuilderViewPropsBase['story'];
  /** Optional pre-draft combine/workout/interview view for the final stage. */
  readonly assessment?: HoopLegacyBuilderViewPropsBase['assessment'];
  /** Rise-only independent style dials; null for The Lab and Origin Stories. */
  readonly playstyle?: HoopLegacyBuilderViewPropsBase['playstyle'];
  readonly busyLabel?: HoopLegacyBuilderViewPropsBase['busyLabel'];
  readonly finalActionLabel?: HoopLegacyBuilderViewPropsBase['finalActionLabel'];
};
