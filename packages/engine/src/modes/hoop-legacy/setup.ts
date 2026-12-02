import type {
  HoopLegacyBuildInput,
  HoopLegacyBuildRules,
  HoopLegacyRatingKey,
} from './prospect.ts';

export const HOOP_LEGACY_SETUP_RULES_VERSION = 'hoop-legacy-setup-v1';
export const HOOP_LEGACY_ORIGIN_STORIES_VERSION = 'hoop-legacy-origin-stories-v1';

export interface HoopLegacyOriginStoryObjective {
  readonly id: string;
  readonly label: string;
  readonly description: string;
}

export interface HoopLegacyOriginStoryPreset<Id extends string = string> {
  readonly id: Id;
  readonly version: 1;
  readonly source: 'fictional';
  readonly title: string;
  readonly circumstances: string;
  readonly universeClassification: 'standard' | 'custom';
  readonly outcomes: 'unscripted';
  /**
   * The authored skill the story is built around. Story development ceilings
   * take their standout headroom from this, never from the draft payload.
   */
  readonly standoutTool: HoopLegacyRatingKey;
  readonly build: HoopLegacyBuildInput;
  readonly optionalObjectives: readonly HoopLegacyOriginStoryObjective[];
}

const originStoryCatalog = [
  {
    id: 'small-guard-big-stage',
    version: 1,
    source: 'fictional',
    title: 'Small Guard, Big Stage',
    circumstances:
      'A 5-foot-10 scoring point guard has elite shooting and ball control, but size leaves clear defensive and strength limitations.',
    universeClassification: 'standard',
    outcomes: 'unscripted',
    standoutTool: 'threePoint',
    build: {
      displayName: 'Mika Reyes',
      age: 19,
      positions: ['PG'],
      heightInches: 70,
      weightLbs: 175,
      ratings: {
        insideScoring: 64,
        closeShot: 70,
        midrange: 82,
        threePoint: 85,
        freeThrow: 90,
        ballHandling: 86,
        passing: 78,
        offensiveIq: 70,
        offensiveRebound: 40,
        defensiveRebound: 46,
        perimeterDefense: 48,
        interiorDefense: 30,
        steal: 56,
        block: 25,
        defensiveIq: 45,
        speed: 82,
        strength: 48,
        vertical: 70,
      },
    },
    optionalObjectives: [
      {
        id: 'small-guard-rotation',
        label: 'Earn a rotation role',
        description: 'Try to become a regular rotation guard during the rookie season.',
      },
    ],
  },
  {
    id: 'second-look-lockdown-wing',
    version: 1,
    source: 'fictional',
    title: 'Second Look Lockdown Wing',
    circumstances:
      'A 6-foot-7, 21-year-old wing defends several positions and brings size and activity, but still needs to build a dependable scoring game.',
    universeClassification: 'standard',
    outcomes: 'unscripted',
    standoutTool: 'perimeterDefense',
    build: {
      displayName: 'Darius Cole',
      age: 21,
      positions: ['SF', 'SG'],
      heightInches: 79,
      weightLbs: 215,
      ratings: {
        insideScoring: 62,
        closeShot: 65,
        midrange: 52,
        threePoint: 58,
        freeThrow: 60,
        ballHandling: 55,
        passing: 52,
        offensiveIq: 65,
        offensiveRebound: 55,
        defensiveRebound: 76,
        perimeterDefense: 87,
        interiorDefense: 70,
        steal: 80,
        block: 65,
        defensiveIq: 85,
        speed: 78,
        strength: 75,
        vertical: 78,
      },
    },
    optionalObjectives: [
      {
        id: 'lockdown-closing-role',
        label: 'Become a trusted stopper',
        description: 'Try to earn late-game defensive minutes with consistent team defense.',
      },
    ],
  },
  {
    id: 'overseas-rim-anchor',
    version: 1,
    source: 'fictional',
    title: 'Overseas Rim Anchor',
    circumstances:
      'A 23-year-old, 7-foot-1 center arrives with proven rebounding and rim protection, while his age and limited perimeter skills narrow the path to growth.',
    universeClassification: 'standard',
    outcomes: 'unscripted',
    standoutTool: 'interiorDefense',
    build: {
      displayName: 'Tomas Vukovic',
      age: 23,
      positions: ['C'],
      heightInches: 85,
      weightLbs: 245,
      ratings: {
        insideScoring: 65,
        closeShot: 65,
        midrange: 40,
        threePoint: 30,
        freeThrow: 50,
        ballHandling: 40,
        passing: 45,
        offensiveIq: 65,
        offensiveRebound: 82,
        defensiveRebound: 88,
        perimeterDefense: 52,
        interiorDefense: 90,
        steal: 40,
        block: 88,
        defensiveIq: 84,
        speed: 62,
        strength: 85,
        vertical: 78,
      },
    },
    optionalObjectives: [
      {
        id: 'rim-anchor-starter',
        label: 'Anchor a starting defense',
        description: 'Try to earn a starting role through rebounding and rim protection.',
      },
    ],
  },
] as const satisfies readonly HoopLegacyOriginStoryPreset[];

export type HoopLegacyOriginStoryId = (typeof originStoryCatalog)[number]['id'];
export type HoopLegacySetupMode = HoopLegacyBuildRules['mode'];

export type HoopLegacySetupSelection =
  | { readonly mode: 'rise' }
  | { readonly mode: 'lab' }
  | { readonly mode: 'origin-stories'; readonly storyId: HoopLegacyOriginStoryId };

export type HoopLegacySetupRules =
  | {
      readonly rulesVersion: typeof HOOP_LEGACY_SETUP_RULES_VERSION;
      readonly mode: 'rise';
      readonly universeClassification: 'standard';
      readonly buildRules: Extract<HoopLegacyBuildRules, { readonly mode: 'rise' }>;
    }
  | {
      readonly rulesVersion: typeof HOOP_LEGACY_SETUP_RULES_VERSION;
      readonly mode: 'lab';
      readonly universeClassification: 'custom';
      readonly buildRules: Extract<HoopLegacyBuildRules, { readonly mode: 'lab' }>;
    }
  | {
      readonly rulesVersion: typeof HOOP_LEGACY_SETUP_RULES_VERSION;
      readonly originStoriesVersion: typeof HOOP_LEGACY_ORIGIN_STORIES_VERSION;
      readonly mode: 'origin-stories';
      readonly universeClassification: 'standard' | 'custom';
      readonly buildRules: Extract<HoopLegacyBuildRules, { readonly mode: 'origin-stories' }>;
      readonly story: { readonly id: HoopLegacyOriginStoryId; readonly version: 1 };
    };

function copyOriginStory<Id extends string>(
  story: HoopLegacyOriginStoryPreset<Id>,
): HoopLegacyOriginStoryPreset<Id> {
  return {
    ...story,
    build: {
      ...story.build,
      positions: [...story.build.positions],
      ratings: { ...story.build.ratings },
    },
    optionalObjectives: story.optionalObjectives.map((objective) => ({ ...objective })),
  };
}

export function listHoopLegacyOriginStories(): readonly HoopLegacyOriginStoryPreset<HoopLegacyOriginStoryId>[] {
  return originStoryCatalog.map((story) => copyOriginStory(story));
}

export function getHoopLegacyOriginStory(
  storyId: HoopLegacyOriginStoryId,
): HoopLegacyOriginStoryPreset<HoopLegacyOriginStoryId> {
  const story = originStoryCatalog.find((candidate) => candidate.id === storyId);
  if (story === undefined) throw new Error(`Unknown Hoop Legacy origin story: ${storyId}`);
  return copyOriginStory(story);
}

/**
 * Safe catalog lookup for a story id that may come from a save or a draft.
 * Story ceilings read the authored position, frame, ratings, and standout from
 * this resolved preset, so those cap inputs never trust the draft payload.
 */
export function findHoopLegacyOriginStory(
  storyId: string,
): HoopLegacyOriginStoryPreset<HoopLegacyOriginStoryId> | undefined {
  const story = originStoryCatalog.find((candidate) => candidate.id === storyId);
  if (story === undefined) return undefined;
  return copyOriginStory(story as HoopLegacyOriginStoryPreset<HoopLegacyOriginStoryId>);
}

/** Returns an editable copy of the versioned fictional starting build. */
export function hoopLegacyOriginStoryBuild(
  storyId: HoopLegacyOriginStoryId,
  overrides: Partial<HoopLegacyBuildInput> = {},
): HoopLegacyBuildInput {
  const preset = getHoopLegacyOriginStory(storyId).build;
  return {
    ...preset,
    ...overrides,
    positions: overrides.positions === undefined ? [...preset.positions] : [...overrides.positions],
    ratings: overrides.ratings === undefined ? { ...preset.ratings } : { ...overrides.ratings },
  };
}

export function resolveHoopLegacySetup(
  selection: Extract<HoopLegacySetupSelection, { readonly mode: 'rise' }>,
): Extract<HoopLegacySetupRules, { readonly mode: 'rise' }>;
export function resolveHoopLegacySetup(
  selection: Extract<HoopLegacySetupSelection, { readonly mode: 'lab' }>,
): Extract<HoopLegacySetupRules, { readonly mode: 'lab' }>;
export function resolveHoopLegacySetup(
  selection: Extract<HoopLegacySetupSelection, { readonly mode: 'origin-stories' }>,
): Extract<HoopLegacySetupRules, { readonly mode: 'origin-stories' }>;
export function resolveHoopLegacySetup(selection: HoopLegacySetupSelection): HoopLegacySetupRules;
export function resolveHoopLegacySetup(selection: HoopLegacySetupSelection): HoopLegacySetupRules {
  if (selection.mode === 'rise') {
    return {
      rulesVersion: HOOP_LEGACY_SETUP_RULES_VERSION,
      mode: 'rise',
      universeClassification: 'standard',
      buildRules: { mode: 'rise' },
    };
  }
  if (selection.mode === 'lab') {
    return {
      rulesVersion: HOOP_LEGACY_SETUP_RULES_VERSION,
      mode: 'lab',
      universeClassification: 'custom',
      buildRules: { mode: 'lab' },
    };
  }
  const story = getHoopLegacyOriginStory(selection.storyId);
  return {
    rulesVersion: HOOP_LEGACY_SETUP_RULES_VERSION,
    originStoriesVersion: HOOP_LEGACY_ORIGIN_STORIES_VERSION,
    mode: 'origin-stories',
    universeClassification: story.universeClassification,
    buildRules: {
      mode: 'origin-stories',
      story: {
        id: story.id,
        version: story.version,
        universeClassification: story.universeClassification,
      },
    },
    story: { id: story.id, version: story.version },
  };
}
