import { describe, expect, test } from 'bun:test';
import { render } from 'svelte/server';
import {
  HOOP_LEGACY_OFFSEASON_PLAN_CATALOG_VERSION,
  hoopLegacyTrainingCampOutcomeSchema,
  type HoopLegacyTrainingCampOutcome,
} from '@hoop-rush/data-contracts';
import type { HoopLegacyOffseasonPlansSnapshot } from '@hoop-rush/application/hoop-legacy';
import HoopLegacyOffseasonPanel from './HoopLegacyOffseasonPanel.svelte';
import HoopLegacyTrainingCampPanel from './HoopLegacyTrainingCampPanel.svelte';
import HoopLegacyCareerHistory from './HoopLegacyCareerHistory.svelte';
import {
  hoopLegacyOffseasonPlansViewOf,
  hoopLegacyTrainingCampViewOf,
} from './hoop-legacy-offseason-view.js';
import type { HoopLegacyCareerHistoryView, HoopLegacyOffseasonView } from './hoop-legacy-view.js';

const OFFSEASON: HoopLegacyOffseasonView = {
  seasonLabel: '2026-27',
  status: 'active',
  statusLabel: 'Under contract',
  statusDetail: 'Malachi Rivers is 22 with 81 OVR.',
  headline: 'Decide the next season',
  description: 'Training focus shapes natural growth.',
  training: {
    focusOptions: [
      { id: 'shooting', label: 'Shooting', description: 'Midrange, three-point, and free throws.' },
      { id: 'defense', label: 'Defense', description: 'Perimeter and interior defense.' },
    ],
    selectedFocus: 'shooting',
    bankedPoints: 4,
    maxUpgradePoints: 4,
    upgradeFocus: 'shooting',
    upgradePoints: 2,
    upgradeNote: '4 banked points are available.',
  },
  plans: null,
  contract: {
    team: { id: 'celtics', label: 'Boston Celtics', abbreviation: 'BOS' },
    yearsRemaining: 1,
    selected: 're-sign',
  },
  canRetire: true,
  retirementRequested: false,
  retirementNote: null,
  actionLabel: 'Start next season',
  actionNote: 'The league turnover commits together.',
  canAdvance: true,
  busy: false,
  busyLabel: 'Running the offseason…',
  error: null,
};

const HISTORY: HoopLegacyCareerHistoryView = {
  headline: 'The career ledger',
  description: 'Every completed season is kept.',
  careerTotalsLabel: '1,476 pts · 328 reb · 402 ast in 82 games',
  seasons: [
    {
      seasonKey: '2025-26',
      seasonLabel: '2025-26',
      team: { id: 'celtics', label: 'Boston Celtics', abbreviation: 'BOS' },
      age: 21,
      overall: 79,
      regularSeason: {
        gamesPlayed: '82',
        minutesPerGame: '24.0',
        pointsPerGame: '18.0',
        reboundsPerGame: '4.0',
        assistsPerGame: '4.9',
        stealsPerGame: '0.9',
        blocksPerGame: '0.2',
        fieldGoalPct: '46.4%',
        threePointPct: '38.1%',
        freeThrowPct: '86.3%',
      },
      playoffs: null,
      champion: { id: 'celtics', label: 'Boston Celtics', abbreviation: 'BOS' },
      isChampion: true,
      completedLabel: 'Completed 2026-06-28',
    },
  ],
  champions: [
    {
      seasonKey: '2025-26',
      champion: { id: 'celtics', label: 'Boston Celtics', abbreviation: 'BOS' },
      runnerUp: { id: 'nuggets', label: 'Denver Nuggets', abbreviation: 'DEN' },
      completedLabel: 'Completed 2026-06-28',
    },
  ],
  selectedSeasonKey: '2025-26',
  selectedSeason: {
    seasonKey: '2025-26',
    headline: 'Boston Celtics win the 2025-26 title',
    description: 'Boston beat Denver.',
    champion: { id: 'celtics', label: 'Boston Celtics', abbreviation: 'BOS' },
    runnerUp: { id: 'nuggets', label: 'Denver Nuggets', abbreviation: 'DEN' },
    completedLabel: 'Completed 2026-06-28',
    games: [
      {
        id: 'fixture-1',
        label: 'Game 1',
        home: { id: 'celtics', label: 'Boston Celtics', abbreviation: 'BOS' },
        away: { id: 'nuggets', label: 'Denver Nuggets', abbreviation: 'DEN' },
        homePoints: 2,
        awayPoints: 0,
        won: true,
        isForfeit: true,
        forfeitLabel: 'Denver Nuggets forfeited 2–0 with fewer than five available players.',
      },
    ],
  },
  busy: false,
  error: null,
};

describe('career offseason and history rendering', () => {
  test('offseason panel keeps training, contract, and retirement choices together', () => {
    const body = render(HoopLegacyOffseasonPanel, {
      props: {
        offseason: OFFSEASON,
        onAdvance: () => undefined,
        onRetry: () => undefined,
        onSelectDevelopmentFocus: () => undefined,
        onSelectUpgradeFocus: () => undefined,
        onChangeUpgradePoints: () => undefined,
        onSelectContractChoice: () => undefined,
        onToggleRetirement: () => undefined,
      },
    }).body;
    expect(body).toContain('Set the summer plan');
    expect(body).toContain('4 banked development points');
    expect(body).toContain('Re-sign with the Boston Celtics');
    expect(body).toContain('Test free agency');
    expect(body).toContain('Retire after this season');
    expect(body).toContain('Start next season');
  });

  test('free-agent offseason points at the saved veteran offers', () => {
    const body = render(HoopLegacyOffseasonPanel, {
      props: {
        offseason: {
          ...OFFSEASON,
          status: 'free-agent',
          statusLabel: 'Free agent',
          statusDetail: 'No team signed the athlete.',
          training: null,
          contract: null,
          canRetire: false,
          actionLabel: 'Continue league',
        },
        onAdvance: () => undefined,
        onRetry: () => undefined,
        onSelectDevelopmentFocus: () => undefined,
        onSelectUpgradeFocus: () => undefined,
        onChangeUpgradePoints: () => undefined,
        onSelectContractChoice: () => undefined,
        onToggleRetirement: () => undefined,
      },
    }).body;
    expect(body).toContain('Pick a team before the league moves on');
    expect(body).toContain('Continue league');
    expect(body).not.toContain('Re-sign with');
  });

  test('history panel shows season rows, champions, and the forfeit result', () => {
    const body = render(HoopLegacyCareerHistory, {
      props: {
        history: HISTORY,
        manifest: null,
        onSelectSeason: () => undefined,
      },
    }).body;
    expect(body).toContain('Season by season');
    expect(body).toContain('Boston Celtics');
    expect(body).toContain('League champions');
    expect(body).toContain('Boston Celtics win the 2025-26 title');
    expect(body).toContain('Denver Nuggets forfeited 2–0');
  });
});

const PLANS: HoopLegacyOffseasonPlansSnapshot = {
  universeId: 'universe-1',
  seasonKey: '2025-26',
  playerId: 'player-1',
  age: 24,
  role: { assignment: 'rotation', minutesPerGame: 22 },
  health: { playerId: 'player-1', available: true, energy: 0.82 },
  bankedDevelopmentPoints: 4,
  options: [
    {
      planId: 'run-the-second-unit',
      label: 'Run the Second Unit',
      summary: 'Live dribble reads for an open backup initiator job.',
      targetedSkills: [
        { rating: 'ballHandling', current: 74, cap: 88, headroom: 14 },
        { rating: 'passing', current: 70, cap: 86, headroom: 16 },
        { rating: 'offensiveIq', current: 72, cap: 90, headroom: 18 },
      ],
      roleRationale: 'Only one player is ahead of you at PG, and you played 22.0 minutes.',
      tradeoff: 'Less summer time for spacing or perimeter defense.',
      recoveryDays: 0,
      projectedGrowth: 4,
      recommended: true,
    },
    {
      planId: 'earn-a-closing-spot',
      label: 'Earn a Closing Spot',
      summary: 'Catch-and-shoot threes and perimeter stops.',
      targetedSkills: [
        { rating: 'threePoint', current: 78, cap: 94, headroom: 16 },
        { rating: 'perimeterDefense', current: 71, cap: 88, headroom: 17 },
        { rating: 'defensiveIq', current: 69, cap: 90, headroom: 21 },
      ],
      roleRationale: 'The team already has a lead guard, and it needs more shooting.',
      tradeoff: 'Less work as a primary creator.',
      recoveryDays: 0,
      projectedGrowth: 4,
      recommended: false,
    },
    {
      planId: 'get-your-legs-back',
      label: 'Get Your Legs Back',
      summary: 'Treatment, conditioning, and a controlled return.',
      targetedSkills: [],
      roleRationale: 'This is a maintenance summer with no injury on file.',
      tradeoff: 'No focused skill block, so growth leans on natural development.',
      recoveryDays: 42,
      projectedGrowth: 0,
      recommended: false,
    },
    {
      planId: 'custom',
      label: 'Custom Plan',
      summary: 'Choose one to three individual skills.',
      targetedSkills: [],
      roleRationale: 'Build the summer around the skills your role asks for.',
      tradeoff: 'A split focus buys one deliberate block.',
      recoveryDays: 0,
      projectedGrowth: 0,
      recommended: false,
    },
  ],
};

const CAMP: HoopLegacyTrainingCampOutcome = hoopLegacyTrainingCampOutcomeSchema.parse({
  catalogVersion: HOOP_LEGACY_OFFSEASON_PLAN_CATALOG_VERSION,
  plan: { planId: 'custom', focus: ['threePoint', 'perimeterDefense'] },
  targetedSkills: [
    { rating: 'threePoint', before: 78, after: 80, cap: 94, headroomBefore: 16 },
    { rating: 'perimeterDefense', before: 71, after: 71, cap: 88, headroomBefore: 17 },
  ],
  ratingChanges: [{ rating: 'threePoint', before: 78, after: 80 }],
  overallBefore: 79,
  overallAfter: 80,
  ageBefore: 24,
  ageAfter: 25,
  development: { pointsEarned: 6, pointsSpent: 2, pointsRemaining: 4 },
  healthBefore: { playerId: 'player-1', available: false, reason: 'injury' },
  healthAfter: { playerId: 'player-1', available: true, energy: 0.9 },
  recoveryDays: 40,
  roleBefore: { assignment: 'rotation', minutesPerGame: 22 },
  roleAfter: { assignment: 'starter', minutesPerGame: 30 },
  team: { franchiseId: 'celtics', depthRank: 2, playersAheadAtPosition: 1 },
  rationale: 'Build the summer around the skills your role asks for.',
  tradeoff: 'A split focus buys one deliberate block.',
});

describe('V1.5 offseason plans and camp presentation', () => {
  test('maps the real review into comparable options and custom skill choices', () => {
    const view = hoopLegacyOffseasonPlansViewOf({
      snapshot: PLANS,
      playerState: null,
      overall: 81,
      selectedPlanId: 'custom',
      customFocus: ['threePoint', 'perimeterDefense'],
    });
    expect(view.seasonLabel).toBe('2025-26');
    expect(view.contextLabel).toContain('24 years old');
    expect(view.contextLabel).toContain('81 OVR');
    expect(view.contextLabel).toContain('Rotation · 22 min/game');
    expect(view.health.label).toBe('Ready to play');
    expect(view.options.map((option) => option.planId)).toEqual([
      'run-the-second-unit',
      'earn-a-closing-spot',
      'get-your-legs-back',
      'custom',
    ]);
    expect(view.options[1]?.targetedSkills[0]?.label).toBe('Three-point');
    expect(view.options[1]?.roleRationale).toContain('lead guard');
    expect(view.options[2]?.recoveryDays).toBe(42);
    expect(view.options[0]?.projectedGrowth).toBe(4);
    expect(view.options[0]?.recommended).toBe(true);
    expect(view.options[3]?.selected).toBe(true);
    expect(view.customSkills.find((skill) => skill.rating === 'threePoint')?.selected).toBe(true);
    expect(view.customSkills.find((skill) => skill.rating === 'passing')?.selected).toBe(false);
    expect(view.customFocus).toEqual(['threePoint', 'perimeterDefense']);
    expect(view.customNote).toContain('2 of 3');
  });

  test('replays a saved camp as actual results with health, recovery, and depth', () => {
    const view = hoopLegacyTrainingCampViewOf({ seasonKey: '2025-26', outcome: CAMP });
    expect(view.planLabel).toBe('Custom Plan');
    expect(view.headline).toContain('growth');
    expect(view.skills[0]).toMatchObject({
      label: 'Three-point',
      before: 78,
      after: 80,
      cap: 94,
      improved: true,
    });
    expect(view.skills[1]?.improved).toBe(false);
    expect(view.ratingChanges).toEqual([{ label: 'Three-point', before: 78, after: 80 }]);
    expect(view.overallBefore).toBe(79);
    expect(view.overallAfter).toBe(80);
    expect(view.healthBefore.label).toContain('injury');
    expect(view.healthAfter.label).toBe('Ready to play');
    expect(view.recoveryLabel).toContain('40 days');
    expect(view.roleBeforeLabel).toBe('Rotation');
    expect(view.roleAfterLabel).toBe('Starter');
    expect(view.depthLabel).toContain('Rotation spot 2');
  });

  test('renders comparable plans, custom skills, and one confirmation', () => {
    const plans = hoopLegacyOffseasonPlansViewOf({
      snapshot: PLANS,
      playerState: null,
      overall: 81,
      selectedPlanId: 'custom',
      customFocus: ['threePoint'],
    });
    const body = render(HoopLegacyOffseasonPanel, {
      props: {
        offseason: {
          ...OFFSEASON,
          plans,
          actionNote: plans.confirmNote,
        },
        onAdvance: () => undefined,
        onRetry: () => undefined,
        onSelectPlan: () => undefined,
        onToggleCustomFocus: () => undefined,
        onSelectDevelopmentFocus: () => undefined,
        onSelectUpgradeFocus: () => undefined,
        onChangeUpgradePoints: () => undefined,
        onSelectContractChoice: () => undefined,
        onToggleRetirement: () => undefined,
      },
    }).body;
    expect(body).toContain('Run the Second Unit');
    expect(body).toContain('Earn a Closing Spot');
    expect(body).toContain('Get Your Legs Back');
    expect(body).toContain('Custom Plan');
    expect(body).toContain('Recommended');
    expect(body).toContain('Only one player is ahead of you');
    expect(body).toContain('42 days');
    expect(body).toContain('up to 4 rating points');
    expect(body).toContain('Three-point');
    expect(body).toContain('1 of 3 skills chosen');
    expect(body).toContain('4 banked development points');
    expect(body).toContain('Start next season');
    expect(body).not.toContain('Development focus');
  });

  test('renders the saved training-camp report with a next action', () => {
    const camp = hoopLegacyTrainingCampViewOf({ seasonKey: '2025-26', outcome: CAMP });
    const body = render(HoopLegacyTrainingCampPanel, {
      props: { camp, onDismiss: () => undefined },
    }).body;
    expect(body).toContain('Training camp');
    expect(body).toContain('Custom Plan');
    expect(body).toContain('79');
    expect(body).toContain('80');
    expect(body).toContain('Three-point');
    expect(body).toContain('Rotation spot 2');
    expect(body).toContain('40 days of recovery');
    expect(body).toContain('Continue to the season');
  });

  test('keeps the legacy no-plan training focus when the review is unavailable', () => {
    const body = render(HoopLegacyOffseasonPanel, {
      props: {
        offseason: OFFSEASON,
        onAdvance: () => undefined,
        onRetry: () => undefined,
        onSelectPlan: () => undefined,
        onToggleCustomFocus: () => undefined,
        onSelectDevelopmentFocus: () => undefined,
        onSelectUpgradeFocus: () => undefined,
        onChangeUpgradePoints: () => undefined,
        onSelectContractChoice: () => undefined,
        onToggleRetirement: () => undefined,
      },
    }).body;
    expect(body).toContain('Set the summer plan');
    expect(body).toContain('Development focus');
    expect(body).not.toContain('Run the Second Unit');
  });
});
