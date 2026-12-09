import { describe, expect, test } from 'bun:test';
import {
  playerExternalIdSchema,
  playerIdSchema,
  portraitLibrarySchema,
  type HoopRushManifest,
} from '@hoop-rush/data-contracts';
import { buildManifest } from '@hoop-rush/test-fixtures';
import { render } from 'svelte/server';
import HoopLegacyRookieBuilderView from './HoopLegacyRookieBuilderView.svelte';
import {
  hoopLegacyAssessmentAdjustmentLabel,
  hoopLegacyBuilderStage,
  hoopLegacyDraftRangeLabel,
  hoopLegacyIssueForField,
  hoopLegacyNextBuilderStage,
  hoopLegacyPreviousBuilderStage,
  hoopLegacyScoutRangeLabel,
  type HoopLegacyAssessmentView,
  type HoopLegacyBuilderViewProps,
  type HoopLegacyRatingKey,
  type HoopLegacyRatingView,
  type HoopLegacyStoryBreakersView,
} from './hoop-legacy-builder-view.js';

const MANIFEST: HoopRushManifest = buildManifest();

const RATING_LABELS: Record<HoopLegacyRatingKey, string> = {
  insideScoring: 'Inside scoring',
  closeShot: 'Close shot',
  midrange: 'Midrange',
  threePoint: 'Three-point',
  freeThrow: 'Free throw',
  ballHandling: 'Ball handling',
  passing: 'Passing',
  offensiveIq: 'Offensive IQ',
  perimeterDefense: 'Perimeter defense',
  steal: 'Steal',
  interiorDefense: 'Interior defense',
  block: 'Block',
  defensiveIq: 'Defensive IQ',
  speed: 'Speed',
  strength: 'Strength',
  vertical: 'Vertical',
  offensiveRebound: 'Offensive rebound',
  defensiveRebound: 'Defensive rebound',
};

function rating(key: HoopLegacyRatingKey, value: number): HoopLegacyRatingView {
  return {
    key,
    label: RATING_LABELS[key],
    value,
    cost: 1,
    min: 25,
    max: 90,
    maxAffordable: 90,
    canIncrease: true,
    canDecrease: true,
  };
}

function face(playerId: string, playerExternalId: string, bbref: string) {
  return {
    playerId: playerIdSchema.parse(playerId),
    playerExternalId: playerExternalIdSchema.parse(playerExternalId),
    altIds: { bbref, nbaHeadshotAvailable: true },
  };
}

const PORTRAIT_LIBRARY = portraitLibrarySchema.parse({
  schemaVersion: 1,
  namespace: 'hoop-rush-portraits',
  libraryVersion: 'v1',
  assetBase: 'portraits/',
  count: 3,
  totalBytes: 15000,
  portraits: [
    {
      id: 'portrait_000001',
      portrait: 'portraits/0000/portrait_000001.webp',
      mask: 'masks/0000/portrait_000001_jersey.webp',
      width: 192,
      height: 192,
      bytes: 5000,
      maskBytes: 600,
      appearance: { skinTone: 'fair', hairstyle: 'buzz-cut' },
    },
    {
      id: 'portrait_000002',
      portrait: 'portraits/0000/portrait_000002.webp',
      mask: 'masks/0000/portrait_000002_jersey.webp',
      width: 192,
      height: 192,
      bytes: 5000,
      maskBytes: 600,
      appearance: { skinTone: 'deep-brown', hairstyle: 'curls' },
    },
    {
      id: 'portrait_000003',
      portrait: 'portraits/0000/portrait_000003.webp',
      mask: 'masks/0000/portrait_000003_jersey.webp',
      width: 192,
      height: 192,
      bytes: 5000,
      maskBytes: 600,
      appearance: { skinTone: 'medium-bronze', hairstyle: 'fade' },
    },
  ],
});

const BASE_PROPS: HoopLegacyBuilderViewProps = {
  stage: 'game',
  identity: {
    firstName: 'Malachi',
    lastName: 'Rivers',
    displayName: 'Malachi Rivers',
    age: 19,
    positionLabel: 'SG / PG',
    overall: 78,
    archetypeLabel: 'Scoring creator',
    badgeLabel: 'Lottery project',
  },
  portrait: {
    src: null,
    alt: null,
    initials: 'MR',
    jerseyNumber: null,
  },
  portraitLibrary: null,
  body: {
    selectedPositionId: 'SG',
    positions: [
      { id: 'PG', label: 'Point guard', available: true },
      { id: 'SG', label: 'Shooting guard', available: true },
      { id: 'SF', label: 'Small forward', available: true },
      { id: 'PF', label: 'Power forward', available: true },
      { id: 'C', label: 'Center', available: true },
    ],
    measurements: [
      {
        id: 'heightInches',
        label: 'Height',
        valueLabel: '6\'6" (1.98 m)',
        input: { value: 78, min: 72, max: 90, step: 1, unit: 'in' },
      },
      {
        id: 'weightLbs',
        label: 'Weight',
        valueLabel: '198 lbs (90 kg)',
        input: { value: 198, min: 160, max: 300, step: 1, unit: 'lb' },
      },
      {
        id: 'wingspanInches',
        label: 'Wingspan',
        valueLabel: '6\'10" (2.08 m)',
      },
    ],
    bodyTypeLabel: 'Lean athletic',
  },
  budget: {
    remaining: 24,
    total: 120,
    spent: 96,
    ratingCap: 99,
    capRange: { min: 99, max: 99 },
    ratingRange: { min: 25, max: 99 },
    note: 'Each rating point costs one build point. No single rating can pass the cap, and the full build is capped at 120 points.',
  },
  ratingGroups: [
    {
      id: 'scoring',
      label: 'Scoring',
      spent: 34,
      cap: 40,
      ratings: [
        rating('insideScoring', 74),
        rating('closeShot', 76),
        rating('midrange', 80),
        rating('threePoint', 82),
        rating('freeThrow', 77),
      ],
    },
    {
      id: 'playmaking',
      label: 'Playmaking',
      spent: 16,
      cap: 24,
      ratings: [rating('ballHandling', 78), rating('passing', 75), rating('offensiveIq', 76)],
    },
    {
      id: 'defense',
      label: 'Defense',
      spent: 14,
      cap: 30,
      ratings: [
        rating('perimeterDefense', 71),
        rating('steal', 69),
        rating('interiorDefense', 62),
        rating('block', 58),
        rating('defensiveIq', 68),
      ],
    },
    {
      id: 'physical',
      label: 'Physical & glass',
      spent: 24,
      cap: 24,
      ratings: [
        rating('speed', 82),
        rating('strength', 70),
        rating('vertical', 78),
        rating('offensiveRebound', 60),
        rating('defensiveRebound', 64),
      ],
    },
  ],
  scouting: {
    status: 'live',
    statusLabel: 'Live',
    draftRange: { low: 8, high: 14 },
    potentialRange: { low: 86, high: 94 },
    strengths: ['Self-created scoring', 'Perimeter shooting'],
    weaknesses: ['Interior defense'],
    comparisons: [
      {
        face: face('p-201935', '201935', 'hardeja01'),
        displayName: 'James Harden',
        seasonLabel: '2017-18',
        archetypeLabel: 'Scoring creator',
        note: 'Deep range and a strong handle.',
      },
      {
        face: face('p-2037', '2037', 'crawfja01'),
        displayName: 'Jamal Crawford',
        seasonLabel: '2013-14',
        archetypeLabel: 'Shot creator',
        note: 'Offensive fluidity and clutch shot-making.',
      },
    ],
    outlook:
      'Dynamic combo guard with high-level scoring potential and shot creation. Projects as a top-14 pick with All-Star upside if the defensive impact improves.',
    updatedLabel: 'Updated after the latest rating change',
  },
  validation: { valid: true, issues: [] },
  tradeoff: {
    title: 'Tradeoff: shooting investment',
    message:
      'Increasing shooting ratings consumes more of the remaining budget, leaving fewer points for defense, rebounding, and physicals.',
  },
  busy: false,
  error: null,
  leagueLabel: '1990s · 1990-91',
  manifest: MANIFEST,
  onStageChange: () => undefined,
  onIdentityChange: () => undefined,
  onPositionChange: () => undefined,
  onPortraitSelect: () => undefined,
  onMeasurementChange: () => undefined,
  onRatingChange: () => undefined,
  onWorkoutFocusChange: () => undefined,
  onInterviewRoleChange: () => undefined,
  onResetStage: () => undefined,
  onResetBuild: () => undefined,
  onComplete: () => undefined,
  onRetry: () => undefined,
  onRetryScouting: () => undefined,
};

const ASSESSMENT: HoopLegacyAssessmentView = {
  status: 'complete',
  statusLabel: 'Complete',
  agentPriority: {
    selected: 'early-minutes',
    options: [
      { id: 'early-minutes', label: 'Early minutes', note: 'Find the clearest path to minutes.' },
      {
        id: 'development-support',
        label: 'Development support',
        note: 'Prioritize a staff that invests reps.',
      },
      { id: 'contention', label: 'Contention', note: 'Prioritize a ready team.' },
    ],
    note: 'Find the clearest path to minutes.',
  },
  showcase: {
    scenarioLabel: 'College showcase',
    scenarioNote: 'One conference-tournament game with the scouts packed in.',
    selectedId: 'space-the-floor',
    options: [
      { id: 'lead-the-second-unit', label: 'Lead the second unit', note: 'Run the offense.' },
      { id: 'space-the-floor', label: 'Space the floor', note: 'Show catch-and-shoot range.' },
      { id: 'run-the-break', label: 'Run the break', note: 'Push pace in transition.' },
    ],
    skipped: false,
    defaultId: 'space-the-floor',
    defaultLabel: 'Space the floor',
    result: {
      label: 'Showcase read',
      valueLabel: '81 / 100',
      note: 'Space the floor',
      metrics: [
        { id: 'threePoint', label: 'Three-point', valueLabel: '82' },
        { id: 'midrange', label: 'Midrange', valueLabel: '76' },
      ],
    },
  },
  workoutFocus: {
    selected: 'playmaking',
    options: [
      { id: 'shooting', label: 'Shooting', note: 'Threes, midrange, free throws' },
      { id: 'finishing', label: 'Finishing', note: 'Rim pressure and contact' },
      { id: 'playmaking', label: 'Playmaking', note: 'Handle, passing, offensive IQ' },
      { id: 'perimeter-defense', label: 'Perimeter defense', note: 'On-ball and steals' },
      { id: 'interior-defense', label: 'Interior defense', note: 'Rim protection and glass' },
      { id: 'athleticism', label: 'Athleticism', note: 'Speed, strength, vertical' },
    ],
  },
  interviewRole: {
    selected: 'three-and-d',
    prompt:
      'As a Small forward (SF), clubs ask: Can you space the floor without the ball and guard the opposing wing?',
    options: [
      { id: 'primary-creator', label: 'Primary creator', note: 'On-ball engine' },
      { id: 'scoring-wing', label: 'Scoring wing', note: 'Bucket-getting wing' },
      { id: 'three-and-d', label: 'Three-and-D', note: 'Spacing and perimeter stops' },
      { id: 'defensive-anchor', label: 'Defensive anchor', note: 'Back-line leader' },
      { id: 'stretch-big', label: 'Stretch big', note: 'Pick-and-pop size' },
      { id: 'connector', label: 'Connector', note: 'Glue and second-side reads' },
    ],
  },
  workout: {
    label: 'Workout grade',
    valueLabel: '78 / 100',
    note: 'Playmaking group',
    metrics: [
      { id: 'ballHandling', label: 'Ball handling', valueLabel: '78' },
      { id: 'passing', label: 'Passing', valueLabel: '75' },
      { id: 'offensiveIq', label: 'Offensive IQ', valueLabel: '76' },
    ],
  },
  interview: {
    label: 'Role fit',
    valueLabel: '74 / 100',
    note: 'Three-and-D',
    metrics: [
      { id: 'threePoint', label: 'Three-point', valueLabel: '82' },
      { id: 'perimeterDefense', label: 'Perimeter defense', valueLabel: '71' },
      { id: 'steal', label: 'Steal', valueLabel: '69' },
    ],
  },
  scouting: {
    scoutingAdjustment: 1,
    draftRange: { low: 12, high: 18 },
    label: 'The league moved the projection up one board slot.',
    note: 'The workout confirmed the shooting and the interview matched a clear wing role.',
  },
  teamFits: [
    {
      franchiseId: 'por',
      teamLabel: 'Portland Pioneers',
      abbreviation: 'POR',
      roleNeed: 32,
      roleFit: 71,
      draftAdjustment: 2,
      priorityFit: 78,
      closeLook: true,
      reason: 'Only 1 PG body on the roster, so early minutes are open.',
    },
    {
      franchiseId: 'cha',
      teamLabel: 'Charlotte Flight',
      abbreviation: 'CHA',
      roleNeed: 24,
      roleFit: 68,
      draftAdjustment: 0,
      priorityFit: 52,
      closeLook: false,
      reason: '3 PG bodies and a 74-rated roster; minutes must be earned in camp.',
    },
  ],
  updatedLabel: 'Assessment recorded for this build.',
};

function renderBuilder(overrides: Partial<HoopLegacyBuilderViewProps> = {}): string {
  return render(HoopLegacyRookieBuilderView, {
    props: { ...BASE_PROPS, ...overrides },
  }).body;
}

const RISE_PATH = {
  backgroundId: 'college',
  label: 'College',
  evidenceLabel: 'Strong evidence',
  readinessNote: 'Polished fundamentals inside a defined college role.',
  ageRange: { min: 19, max: 22 },
  ageNote: 'College starts at 19 to 22.',
  runwayNote: 'A steady runway: expect gradual growth toward the caps.',
  standoutTool: 'threePoint' as const,
  standoutToolLabel: 'Three-point',
  growthFocusLabel: 'Three-point',
  breakers: {
    total: 3,
    used: 0,
    remaining: 3,
    standoutOptions: ['midrange', 'threePoint', 'freeThrow'] as const,
    slots: [
      { index: 0, rating: null, label: null, capLabel: null },
      { index: 1, rating: null, label: null, capLabel: null },
      { index: 2, rating: null, label: null, capLabel: null },
    ],
  },
} as unknown as HoopLegacyBuilderViewProps['scouting']['path'];

const STORY_CAPS: HoopLegacyStoryBreakersView = {
  standoutTool: 'threePoint',
  standoutToolLabel: 'Three-point',
  capRange: { min: 41, max: 96 },
  note: 'Each breaker adds one point to a skill cap. Current ratings, overall, and budget stay put.',
  breakers: {
    total: 3,
    used: 0,
    remaining: 3,
    standoutOptions: [],
    slots: [
      { index: 0, rating: null, label: null, capLabel: null },
      { index: 1, rating: null, label: null, capLabel: null },
      { index: 2, rating: null, label: null, capLabel: null },
    ],
  },
};

function riseProps(): Partial<HoopLegacyBuilderViewProps> {
  return {
    stage: 'game',
    path: {
      selectedId: 'college',
      label: 'College',
      options: [
        {
          id: 'high-school',
          label: 'High School',
          note: 'Young prospect with a standout tool and the longest runway.',
          available: false,
          noteLimit: 'Starts at 18 to 19',
        },
        {
          id: 'college',
          label: 'College',
          note: 'Polished fundamentals from a defined college role.',
          available: true,
          noteLimit: null,
        },
        {
          id: 'g-league',
          label: 'NBA G League',
          note: 'Recent evidence against professional size and speed.',
          available: true,
          noteLimit: null,
        },
        {
          id: 'euroleague',
          label: 'EuroLeague',
          note: 'Professional-system habits and a defined skill mix.',
          available: true,
          noteLimit: null,
        },
      ],
      ageRange: { min: 19, max: 22 },
      ageNote: 'College starts at 19 to 22.',
    },
    scouting: { ...BASE_PROPS.scouting, path: RISE_PATH },
    budget: {
      remaining: 640,
      total: 800,
      spent: 160,
      ratingCap: null,
      capRange: { min: 61, max: 94 },
      ratingRange: { min: 25, max: 94 },
      note: 'Your College profile is free at the values below.',
    },
    ratingGroups: BASE_PROPS.ratingGroups.map((group) => ({
      ...group,
      readiness: 58,
      ratings: group.ratings.map((entry) =>
        entry.key === 'threePoint'
          ? { ...entry, value: 67, cap: 94, baseCap: 94, breakerPoints: 0, max: 94 }
          : { ...entry, cap: 88 },
      ),
    })),
  };
}

function buttonOpeningTag(body: string, label: string): string {
  for (const match of body.matchAll(/<button\b[^>]*>[\s\S]*?<\/button>/g)) {
    if (match[0].includes(label)) {
      const markup = match[0];
      return markup.slice(0, markup.indexOf('>') + 1);
    }
  }
  throw new Error(`missing button label ${label}`);
}

describe('HoopLegacyRookieBuilderView', () => {
  test('renders the four stages, athlete portrait summary, and selected league context', () => {
    const body = renderBuilder({ stage: 'player' });

    expect(body).toContain('Build your prospect');
    expect(body).toContain('1990s · 1990-91');
    expect(body).toContain('Your Player');
    expect(body).toContain('Body &amp; Position');
    expect(body).toContain('Build Your Game');
    expect(body).toContain('Your NBA Future');
    expect(body).toContain('Malachi Rivers');
    expect(body).toContain('MR');
    expect(body).toContain('OVR');
    expect(body).toContain('78');
    expect(body).toContain('Lottery project');
    expect(body).toContain('Lean athletic');
  });

  test('renders the portrait picker with paging on the player stage', () => {
    const body = renderBuilder({
      stage: 'player',
      portraitLibrary: PORTRAIT_LIBRARY,
      portrait: { id: 'portrait_000002', src: null, alt: null, initials: 'MR' },
    });

    expect(body).toContain('Choose your look');
    expect(body).toContain('Randomize');
    expect(body).toContain('Page 1 of 1 · 3 portraits');
    expect(body).toContain('aria-pressed="true"');
    expect(body).toContain('portraits/v1/portraits/0000/portrait_000001.webp');
    // The selected portrait is previewed in the picker itself, and every
    // published appearance dimension is offered as a combinable filter.
    expect(body).toContain('Selected portrait');
    expect(body).toContain('portraits/v1/portraits/0000/portrait_000002.webp');
    expect(body).toContain('All portraits');
    expect(body).toContain('skin tone');
    expect(body).toContain('hairstyle');
  });

  test('keeps the picker explained when the library could not load', () => {
    const body = renderBuilder({ stage: 'player', portraitLibrary: null });

    expect(body).toContain('Portraits are unavailable right now');
    expect(body).not.toContain('Available portraits');
  });

  test('accepts identity fields and exposes real field validation', () => {
    const body = renderBuilder({
      stage: 'player',
      validation: {
        valid: false,
        issues: [
          {
            id: 'first-name',
            field: 'firstName',
            message: 'Enter a first name.',
            blocking: true,
          },
        ],
      },
    });

    expect(body).toContain('value="Malachi"');
    expect(body).toContain('value="Rivers"');
    expect(body).toContain('value="19"');
    expect(body).toContain('aria-invalid="true"');
    expect(body).toContain('Enter a first name.');
    expect(body).toContain('Blocks progress');
    expect(body).toContain('Finish these before continuing');
    expect(buttonOpeningTag(body, 'Continue to Body')).toContain('disabled');
  });

  test('offers position, measurement, and rating controls with accessible names', () => {
    const body = renderBuilder({ stage: 'body' });

    expect(body).toContain('Primary position');
    expect(body).toContain('aria-pressed="true"');
    expect(body).toContain('Height for Malachi Rivers');
    expect(body).toContain('Weight for Malachi Rivers');

    const game = renderBuilder();
    expect(game).toContain('Increase Three-point for Malachi Rivers');
    expect(game).toContain('Decrease Three-point for Malachi Rivers');
    for (const label of Object.values(RATING_LABELS)) {
      expect(game).toContain(label);
    }
  });

  test('syncs a slider, numeric entry, and one-point steps for every rating row', () => {
    const body = renderBuilder();

    expect((body.match(/type="range"/g) ?? []).length).toBe(18);
    expect((body.match(/type="number"/g) ?? []).length).toBe(18);
    expect(body).toContain('Three-point slider for Malachi Rivers');
    expect(body).toContain('Three-point for Malachi Rivers');
    expect(body).toContain('Highest affordable 90');
    expect(body).toContain('aria-valuetext="82 of 90. Highest affordable 90."');
  });

  test('shows the affordable ceiling and clamped-entry feedback beside the row', () => {
    const ratingGroups = BASE_PROPS.ratingGroups.map((group) => ({
      ...group,
      ratings: group.ratings.map((entry) =>
        entry.key === 'threePoint'
          ? {
              ...entry,
              maxAffordable: 84,
              notice: '95 needs more budget than remains. Highest affordable is 84.',
            }
          : entry,
      ),
    }));
    const body = renderBuilder({ ratingGroups });

    expect(body).toContain('Highest affordable 84');
    expect(body).toContain('95 needs more budget than remains. Highest affordable is 84.');
    expect(body).toContain('role="status"');
  });

  test('shows budget, cap, base range, and the supplied explanation', () => {
    const body = renderBuilder();

    expect(body).toContain('Remaining budget');
    expect(body).toContain('24');
    expect(body).toContain('120');
    expect(body).toContain('Total spent');
    expect(body).toContain('96');
    expect(body).toContain('Attribute cap');
    expect(body).toContain('99');
    expect(body).toContain('Base range');
    expect(body).toContain('25–99');
    expect(body).toContain('Each rating point costs one build point.');
    expect(body).toContain('Tradeoff: shooting investment');
  });

  test('keeps draft range, potential, strengths, weaknesses, comparisons, and estimates readable', () => {
    const body = renderBuilder();

    expect(body).toContain('Live scouting report');
    expect(body).toContain('Pick 8–14');
    expect(body).toContain('86–94');
    expect(body).toContain('Estimate');
    expect(body).toContain('Self-created scoring');
    expect(body).toContain('Perimeter shooting');
    expect(body).toContain('Interior defense');
    expect(body).toContain('James Harden');
    expect(body).toContain('2017-18');
    expect(body).toContain('Deep range and a strong handle.');
    expect(body).toContain('Jamal Crawford');
    expect(body).toContain('Projects as a top-14 pick');
    expect(body).toContain('Updated after the latest rating change');
  });

  test('enables the next stage when the caller marks the stage valid', () => {
    const body = renderBuilder();
    const next = buttonOpeningTag(body, 'Continue to Your NBA Future');

    expect(body).toContain('24 of 120 build points remaining.');
    expect(next).not.toContain('disabled');
  });

  test('blocks the next action and names the unresolved items when invalid', () => {
    const body = renderBuilder({
      validation: {
        valid: false,
        issues: [
          {
            id: 'budget-left',
            message: 'Spend the remaining 4 points.',
            blocking: true,
          },
          {
            id: 'physical-note',
            field: 'heightInches',
            message: 'Height is outside the supported range.',
            blocking: false,
          },
        ],
      },
    });
    const next = buttonOpeningTag(body, 'Continue to Your NBA Future');

    expect(body).toContain('Spend the remaining 4 points.');
    expect(body).toContain('Height is outside the supported range.');
    expect(body).toContain('1 item needs attention before you continue.');
    expect(body).toContain('Blocks progress');
    expect(body).toContain('Note');
    expect(next).toContain('disabled');
    expect(next).toContain('hl-builder-issues');
  });

  test('shows The Lab as a custom league with no budget limit', () => {
    const body = renderBuilder({
      stage: 'game',
      entry: {
        modeLabel: 'The Lab',
        classificationLabel: 'Custom league',
        summary: 'A custom league with no build budget, used to test unusual prospects.',
        budgetLabel: 'No budget limit',
        story: null,
      },
      budget: {
        remaining: null,
        total: null,
        spent: 812,
        ratingCap: 90,
        capRange: { min: 90, max: 90 },
        ratingRange: { min: 25, max: 90 },
        unlimited: true,
        note: 'The Lab has no budget limit. Every rating still caps at 90 and every body and position rule still applies.',
      },
    });

    expect(body).toContain('Hoop Legacy · The Lab');
    expect(body).toContain('Custom league');
    expect(body).toContain('No limit');
    expect(body).toContain('Lab build');
    expect(body).toContain('No budget limit in The Lab.');
    expect(body).toContain('Every rating still caps at 90');
  });

  test('shows the origin story backstory and selected objectives', () => {
    const body = renderBuilder({
      stage: 'player',
      entry: {
        modeLabel: 'Origin Stories',
        classificationLabel: 'Standard league',
        summary: 'A 5-foot-10 scoring point guard with elite shooting.',
        budgetLabel: 'Standard budget',
        story: {
          title: 'Small Guard, Big Stage',
          circumstances: 'A 5-foot-10 scoring point guard with elite shooting.',
          objectives: [
            {
              id: 'small-guard-rotation',
              label: 'Earn a rotation role',
              note: 'Try to become a regular rotation guard.',
            },
          ],
        },
      },
    });

    expect(body).toContain('Hoop Legacy · Origin Stories');
    expect(body).toContain('Small Guard, Big Stage');
    expect(body).toContain('Earn a rotation role');
    expect(body).toContain('Try to become a regular rotation guard.');
  });

  test('renders busy state with a live label and disabled navigation', () => {
    const body = renderBuilder({ busy: true, busyLabel: 'Saving your prospect…' });
    const next = buttonOpeningTag(body, 'Saving your prospect…');

    expect(body).toContain('aria-busy="true"');
    expect(body).toContain('Saving your prospect…');
    expect(body).toContain('aria-live="polite"');
    expect(next).toContain('disabled');
    expect(next).toContain('aria-busy="true"');
  });

  test('makes draft night and the final action explicit', () => {
    const body = renderBuilder({ stage: 'future' });

    expect(body).toContain('Scouts finalize the range');
    expect(body).toContain('The commissioner calls the picks');
    expect(body).toContain('Sign if your name waits');
    expect(body).toContain('Undrafted players can still sign and earn a role.');
    expect(body).toContain('Build identity');
    expect(body).toContain('Scoring creator');
    expect(body).not.toContain('Pre-draft assessment');
    expect(body).toContain('Your draft estimates are set. Enter the draft when ready.');
    expect(buttonOpeningTag(body, 'Enter the draft')).not.toContain('disabled');
  });

  test('emits typed workout focus and interview role choices with selected state', () => {
    const body = renderBuilder({
      stage: 'future',
      assessment: {
        ...ASSESSMENT,
        status: 'idle',
        statusLabel: null,
        workout: null,
        interview: null,
        scouting: null,
        teamFits: [],
        updatedLabel: null,
      },
    });

    expect(body).toContain('Pre-draft assessment');
    expect(body).toContain('Not run');
    expect(body).toContain('Workout focus');
    expect(body).toContain('Interview role');
    expect(body).toContain('As a Small forward (SF), clubs ask');
    expect(body).toContain('Threes, midrange, free throws');
    expect(body).toContain('Glue and second-side reads');
    expect(buttonOpeningTag(body, 'Playmaking')).toContain('aria-pressed="true"');
    expect(buttonOpeningTag(body, 'Shooting')).toContain('aria-pressed="false"');
    expect(buttonOpeningTag(body, 'Three-and-D')).toContain('aria-pressed="true"');
    expect(buttonOpeningTag(body, 'Primary creator')).toContain('aria-pressed="false"');
    expect(body).toContain(
      'Choose an agent priority, showcase, workout focus, and interview role, then enter the draft.',
    );
    expect(body).not.toContain('Scouts finalize the range');
  });

  test('renders supplied combine reads, scouting update, and team fit as estimates', () => {
    const body = renderBuilder({ stage: 'future', assessment: ASSESSMENT });

    expect(body).toContain('Complete');
    expect(body).toContain('Workout grade');
    expect(body).toContain('78 / 100');
    expect(body).toContain('Playmaking group');
    expect(body).toContain('Ball handling');
    expect(body).toContain('Offensive IQ');
    expect(body).toContain('Role fit');
    expect(body).toContain('74 / 100');
    expect(body).toContain('Three-and-D');
    expect(body).toContain('Perimeter defense');
    expect(body).toContain('Scouting update · Estimate');
    expect(body).toContain('+1');
    expect(body).toContain('board points');
    expect(body).toContain('Updated projection');
    expect(body).toContain('Pick 12–18');
    expect(body).toContain('The league moved the projection up one board slot.');
    expect(body).toContain('Team fit');
    expect(body).toContain('Portland Pioneers');
    expect(body).toContain('POR');
    expect(body).toContain('Need');
    expect(body).toContain('32');
    expect(body).toContain('Fit');
    expect(body).toContain('71');
    expect(body).toContain('Board');
    expect(body).toContain('+2');
    expect(body).toContain('Charlotte Flight');
    expect(body).toContain('Assessment recorded for this build.');
    expect(body).toContain('Assessment estimates are in. Enter the draft when ready.');
    expect(buttonOpeningTag(body, 'Shooting')).not.toContain('disabled');
  });

  test('renders the agent priority, skippable showcase, and close-look reasons', () => {
    const body = renderBuilder({ stage: 'future', assessment: ASSESSMENT });

    expect(body).toContain('Agent priority');
    expect(body).toContain('Early minutes');
    expect(body).toContain('Development support');
    expect(buttonOpeningTag(body, 'Early minutes')).toContain('aria-pressed="true"');
    expect(body).toContain('College showcase');
    expect(body).toContain('Space the floor');
    expect(buttonOpeningTag(body, 'Space the floor')).toContain('aria-pressed="true"');
    expect(body).toContain('Skip the showcase');
    expect(body).toContain('Space the floor default');
    expect(body).toContain('Showcase read');
    expect(body).toContain('81 / 100');
    expect(body).toContain('Close look');
    expect(body).toContain('Only 1 PG body on the roster, so early minutes are open.');
    expect(body).toContain('Priority');
    expect(body).toContain('78');
  });

  test('announces a running assessment and locks the choices', () => {
    const body = renderBuilder({
      stage: 'future',
      assessment: {
        ...ASSESSMENT,
        status: 'pending',
        statusLabel: null,
        message: 'Reading the workout and interview…',
        workout: null,
        interview: null,
        scouting: null,
        teamFits: [],
      },
    });

    expect(body).toContain('aria-busy="true"');
    expect(body).toContain('Reading the workout and interview…');
    expect(buttonOpeningTag(body, 'Shooting')).toContain('disabled');
    expect(buttonOpeningTag(body, 'Three-and-D')).toContain('disabled');
  });

  test('keeps the draft action available when the assessment is unavailable', () => {
    const body = renderBuilder({
      stage: 'future',
      assessment: {
        ...ASSESSMENT,
        status: 'unavailable',
        statusLabel: null,
        message: 'The combine data was incomplete.',
        workout: null,
        interview: null,
        scouting: null,
        teamFits: [],
        updatedLabel: null,
      },
    });

    expect(body).toContain('Assessment unavailable');
    expect(body).toContain('The combine data was incomplete.');
    expect(body).toContain('Enter the draft when ready; assessment results are unavailable.');
    expect(body).not.toContain('Workout grade');
    expect(buttonOpeningTag(body, 'Enter the draft')).not.toContain('disabled');
  });

  test('recovers from unavailable scouting and save errors', () => {
    const body = renderBuilder({
      scouting: {
        ...BASE_PROPS.scouting,
        status: 'unavailable',
        message: 'Scouting could not be graded.',
      },
      error: { message: 'The local save did not finish.', recoverable: true },
    });

    expect(body).toContain('Scouting could not be graded.');
    expect(body).toContain('Refresh scouting');
    expect(body).toContain('The local save did not finish.');
    expect(body).toContain('Try again');
    expect(body).toContain('role="alert"');
  });

  test('derives stage navigation and readable estimate labels', () => {
    expect(hoopLegacyBuilderStage('game').label).toBe('Build Your Game');
    expect(hoopLegacyNextBuilderStage('player')?.id).toBe('body');
    expect(hoopLegacyNextBuilderStage('future')).toBeNull();
    expect(hoopLegacyPreviousBuilderStage('player')).toBeNull();
    expect(hoopLegacyPreviousBuilderStage('game')?.id).toBe('body');
    expect(hoopLegacyScoutRangeLabel({ low: 86, high: 94 })).toBe('86–94');
    expect(hoopLegacyScoutRangeLabel({ low: 90, high: 90 })).toBe('90');
    expect(hoopLegacyDraftRangeLabel({ low: 8, high: 14 })).toBe('Pick 8–14');
    expect(hoopLegacyDraftRangeLabel({ low: 1, high: 1 })).toBe('Pick 1');
    expect(hoopLegacyAssessmentAdjustmentLabel(2)).toBe('+2');
    expect(hoopLegacyAssessmentAdjustmentLabel(0)).toBe('0');
    expect(hoopLegacyAssessmentAdjustmentLabel(-1)).toBe('-1');
  });

  test('finds the visible issue attached to a field', () => {
    const validation = {
      valid: false,
      issues: [
        {
          id: 'height',
          field: 'heightInches',
          message: 'Height is outside the supported range.',
          blocking: true,
        },
      ],
    };

    expect(hoopLegacyIssueForField(validation, 'heightInches')?.message).toBe(
      'Height is outside the supported range.',
    );
    expect(hoopLegacyIssueForField(validation, 'weightLbs')).toBeNull();
  });

  test('offers the starting path on Your Player and shows cap breakers on Build Your Game', () => {
    const player = renderBuilder({ ...riseProps(), stage: 'player' });
    expect(player).toContain('Where you are coming from');
    expect(player).toContain('High School');
    expect(player).toContain('NBA G League');
    expect(player).toContain('College');
    expect(player).toContain('EuroLeague');
    expect(player).toContain('aria-pressed="true"');
    expect(buttonOpeningTag(player, 'High School')).toContain('disabled');
    expect(player).toContain('Starts at 18 to 19');

    const game = renderBuilder(riseProps());
    // The cap metric reads as a range, because a Rise build has no single cap.
    expect(game).toContain('61–94');
    expect(game).toContain('Your path');
    expect(game).toContain('Strong evidence');
    expect(game).toContain('Skill to emphasize');
    expect(game).toContain('3 of 3 unspent');
    expect(game).toContain('Breaker 1');
    expect(game).toContain('Unassigned');
    // The row shows current, cap, and readiness instead of only the legacy cap.
    expect(game).toContain('67');
    expect(game).toContain('94 cap');
    expect(game).toContain('Readiness');
  });

  test('shows breaker cap changes and a path-change notice beside the build', () => {
    if (RISE_PATH == null) throw new Error('Expected the Rise path fixture');
    const path = {
      ...RISE_PATH,
      breakers: {
        ...RISE_PATH.breakers,
        used: 1,
        remaining: 2,
        slots: [
          { index: 0, rating: 'threePoint' as const, label: 'Three-point', capLabel: '94' },
          { index: 1, rating: null, label: null, capLabel: null },
          { index: 2, rating: null, label: null, capLabel: null },
        ],
      },
    };
    const body = renderBuilder({
      ...riseProps(),
      scouting: { ...BASE_PROPS.scouting, path },
      notice:
        'The new caps could not hold every bought point: strength moved down to stay inside the cap.',
    });
    expect(body).toContain('2 of 3 unspent');
    expect(body).toContain('Three-point cap 94');
    expect(body).toContain('moved down to stay inside the cap');
    expect(body).toContain('role="status"');
  });

  test('offers Origin Story cap breakers without Rise path or background controls', () => {
    const body = renderBuilder({
      stage: 'game',
      story: STORY_CAPS,
      entry: {
        modeLabel: 'Origin Stories',
        classificationLabel: 'Standard league',
        summary: 'A 5-foot-10 scoring point guard with elite shooting.',
        budgetLabel: 'Standard budget',
        story: {
          title: 'Small Guard, Big Stage',
          circumstances: 'A 5-foot-10 scoring point guard with elite shooting.',
          objectives: [],
        },
      },
      budget: {
        remaining: 620,
        total: 800,
        spent: 180,
        ratingCap: null,
        capRange: { min: 41, max: 96 },
        ratingRange: { min: 25, max: 96 },
        note: 'Each skill has its own development cap.',
      },
    });

    expect(body).toContain('Your origin story');
    expect(body).toContain('Starting cap breakers');
    expect(body).toContain('Standard story');
    expect(body).toContain('Story standout');
    expect(body).toContain('Three-point');
    expect(body).toContain('41–96');
    expect(body).toContain('3 of 3 unspent');
    expect(body).toContain('Breaker 1');
    expect(body).toContain('No cap change');
    expect(body).not.toContain('Where you are coming from');
    expect(body).not.toContain('Skill to emphasize');
  });

  test('shows each stacked story breaker cap beside the current rating', () => {
    const body = renderBuilder({
      stage: 'game',
      story: {
        ...STORY_CAPS,
        breakers: {
          ...STORY_CAPS.breakers,
          used: 3,
          remaining: 0,
          slots: [
            {
              index: 0,
              rating: 'threePoint',
              label: 'Three-point',
              capLabel: '94',
              currentLabel: '67',
            },
            {
              index: 1,
              rating: 'threePoint',
              label: 'Three-point',
              capLabel: '94',
              currentLabel: '67',
            },
            {
              index: 2,
              rating: 'threePoint',
              label: 'Three-point',
              capLabel: '94',
              currentLabel: '67',
            },
          ],
        },
      },
    });

    expect(body).toContain('0 of 3 unspent');
    expect(body).toContain('Three-point cap 94');
    expect(body).toContain('now 67');
  });

  test('shows no story breaker control for The Lab', () => {
    const body = renderBuilder({
      stage: 'game',
      story: null,
      entry: {
        modeLabel: 'The Lab',
        classificationLabel: 'Custom league',
        summary: 'A custom league with no build budget, used to test unusual prospects.',
        budgetLabel: 'No budget limit',
        story: null,
      },
      budget: {
        remaining: null,
        total: null,
        spent: 812,
        ratingCap: 90,
        capRange: { min: 90, max: 90 },
        ratingRange: { min: 25, max: 90 },
        unlimited: true,
        note: 'The Lab has no budget limit.',
      },
    });

    expect(body).not.toContain('Starting cap breakers');
    expect(body).not.toContain('Story standout');
    expect(body).not.toContain('Breaker 1');
  });
});
