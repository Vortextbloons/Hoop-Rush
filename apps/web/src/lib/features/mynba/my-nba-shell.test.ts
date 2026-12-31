import { describe, expect, test } from 'bun:test';
import type { HotSeatState } from '@hoop-rush/data-contracts';
import {
  clockLabelForRun,
  controllerTabForShellTab,
  economicsYearLabelForRun,
  historySectionDeepLink,
  inkForBackground,
  leagueSectionDeepLink,
  shellTabForControllerTab,
  showsOwnerPressure,
  variantBrand,
  variantOfRun,
} from './my-nba-shell.ts';
import {
  displayDollarYearLabelForRun,
  scenarioCoreCards,
  scenarioMetaForId,
  themeVarsForScenario,
  themeVarsForRun,
  userTeamOf,
} from '../hot-seat/hot-seat-presentation.ts';

function source(
  overrides: {
    variant?: HotSeatState['variant'];
    scenarioId?: string;
    userTeamId?: string;
  } = {},
): HotSeatState {
  return {
    variant: overrides.variant,
    header: {
      scenarioId: overrides.scenarioId,
      clockYears: 4,
      startedSeasonYear: 2025,
      tradeDeadlineSlot: 52,
      ownerMandate: {
        kind: 'win-titles',
        label: 'Win',
        description: 'Win.',
        targetWins: null,
        targetPlayoffs: null,
      },
      stretchBadge: null,
      stretchBadges: [],
    },
    seasonYear: 2027,
    seasonKey: '2027-28',
    userTeamId: overrides.userTeamId ?? 'lakers',
    teams: [
      {
        teamId: 'lakers',
        displayName: 'Los Angeles Lakers',
        abbreviation: 'LAL',
        conference: 'west',
        gmPersonality: 'balanced',
      },
    ],
    players: [],
  } as unknown as HotSeatState;
}

describe('variantOfRun', () => {
  test('reads top-level state.variant first', () => {
    expect(variantOfRun(source({ variant: 'fantasy-draft', scenarioId: 'okc-2012' }))).toBe(
      'fantasy-draft',
    );
    expect(variantOfRun(source({ variant: 'historical' }))).toBe('historical');
  });

  test('absent variant matches the engine schema default (hot-seat)', () => {
    expect(variantOfRun(source({ scenarioId: 'sas-2023' }))).toBe('hot-seat');
    expect(variantOfRun(source())).toBe('hot-seat');
    expect(variantOfRun(source({ variant: 'franchise' }))).toBe('franchise');
  });
});

describe('variant chrome gates', () => {
  test('owner pressure is Hot Seat only', () => {
    expect(showsOwnerPressure('hot-seat')).toBe(true);
    expect(showsOwnerPressure('franchise')).toBe(false);
    expect(showsOwnerPressure('fantasy-draft')).toBe(false);
    expect(showsOwnerPressure('historical')).toBe(false);
  });

  test('clock is bounded only for Hot Seat', () => {
    const run = source();
    expect(clockLabelForRun(run, 'hot-seat')).toBe('Year 3 of 4');
    expect(clockLabelForRun(run, 'franchise')).toBe('Year 3');
    expect(clockLabelForRun(run, 'fantasy-draft')).toBe('Year 3');
  });

  test('branding and economics reflect the actual run', () => {
    expect(variantBrand('hot-seat').label).toBe('Franchise Universe · Hot Seat');
    expect(variantBrand('historical').label).toBe(
      'Franchise Universe Historical · One-season challenge',
    );
    expect(variantBrand('fantasy-draft').label).toBe('Franchise Universe · Fantasy Draft');
    expect(economicsYearLabelForRun(source())).toBe('2025$');
    expect(displayDollarYearLabelForRun(source())).toBe('2025$');
    expect(displayDollarYearLabelForRun(source({ scenarioId: 'okc-2012' }))).toBe('2012$');
  });
});

describe('no OKC fallbacks in presentation', () => {
  test('unknown scenario meta is null, theme is neutral slate', () => {
    expect(scenarioMetaForId(undefined)).toBeNull();
    expect(scenarioMetaForId('lakers-2025')).toBeNull();
    expect(themeVarsForScenario(undefined)).toContain('#4c7ea8');
    expect(themeVarsForScenario(undefined)).not.toContain('#007ac1');
    expect(themeVarsForScenario('okc-2012')).toContain('#007ac1');
  });

  test('run theme comes from the user team colors', () => {
    expect(themeVarsForRun(source())).toContain('--hs-rim:#552583');
  });

  test('auto-contrasts ink against the rim color', () => {
    // Pale rims get dark ink; saturated/dark rims keep light ink.
    expect(inkForBackground('#e8eaef')).toBe('#090b0f');
    expect(inkForBackground('#c4ced4')).toBe('#090b0f');
    expect(inkForBackground('#fdb927')).toBe('#090b0f');
    expect(inkForBackground('#007ac1')).toBe('#f7f9fc');
    expect(inkForBackground('#552583')).toBe('#f7f9fc');
    expect(inkForBackground('not-a-color')).toBe('#f7f9fc');
    expect(themeVarsForScenario('bkn-2013')).toContain('--hs-rim-ink:#090b0f');
    expect(themeVarsForScenario('okc-2012')).toContain('--hs-rim-ink:#f7f9fc');
  });

  test('user team fallback does not borrow the Thunder', () => {
    const team = userTeamOf(source());
    expect(team.displayName).toBe('Los Angeles Lakers');
    const missing = {
      ...source(),
      teams: [],
      userTeamId: 'kings',
    } as never;
    expect(userTeamOf(missing).displayName).toBe('kings');
    expect(userTeamOf(missing).displayName).not.toContain('Thunder');
  });

  test('core cards for ordinary runs are the actual roster, not featured names', () => {
    const base = source() as unknown as Record<string, unknown>;
    const player = (name: string, overall: number, id: string) => ({
      playerId: id,
      teamId: 'lakers',
      displayName: name,
      summaryRatings: { overallRating: overall },
      starPatience: 70,
    });
    const run = {
      ...base,
      players: [player('Low Guy', 70, 'p1'), player('Star Guy', 95, 'p2')],
    } as never;
    const core = scenarioCoreCards(run);
    expect(core.label).toBe('Roster core');
    expect(core.cards[0]?.name).toBe('Star Guy');
  });
});

describe('shell tab mapping', () => {
  test('five shell tabs map onto existing controller values', () => {
    expect(shellTabForControllerTab('home')).toBe('home');
    expect(shellTabForControllerTab('office')).toBe('office');
    expect(shellTabForControllerTab('around')).toBe('league');
    expect(shellTabForControllerTab('awards')).toBe('history');
    expect(shellTabForControllerTab('legacy')).toBe('history');
    expect(controllerTabForShellTab('league')).toBe('league');
    expect(controllerTabForShellTab('history')).toBe('legacy');
  });

  test('legacy around/awards tabs deep-link into League news / History awards', () => {
    expect(leagueSectionDeepLink('around')).toBe('news');
    expect(leagueSectionDeepLink('league')).toBeNull();
    expect(leagueSectionDeepLink('awards')).toBeNull();
    expect(historySectionDeepLink('awards')).toBe('awards');
    expect(historySectionDeepLink('legacy')).toBeNull();
    expect(historySectionDeepLink('around')).toBeNull();
  });
});
