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
  hoopLegacyBuilderStage,
  hoopLegacyDraftRangeLabel,
  hoopLegacyIssueForField,
  hoopLegacyNextBuilderStage,
  hoopLegacyPreviousBuilderStage,
  hoopLegacyScoutRangeLabel,
  type HoopLegacyBuilderViewProps,
  type HoopLegacyRatingKey,
  type HoopLegacyRatingView,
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
  onResetStage: () => undefined,
  onResetBuild: () => undefined,
  onComplete: () => undefined,
  onRetry: () => undefined,
  onRetryScouting: () => undefined,
};

function renderBuilder(overrides: Partial<HoopLegacyBuilderViewProps> = {}): string {
  return render(HoopLegacyRookieBuilderView, {
    props: { ...BASE_PROPS, ...overrides },
  }).body;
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
});
