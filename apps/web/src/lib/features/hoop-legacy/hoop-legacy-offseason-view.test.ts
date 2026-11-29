import { describe, expect, test } from 'bun:test';
import { render } from 'svelte/server';
import HoopLegacyOffseasonPanel from './HoopLegacyOffseasonPanel.svelte';
import HoopLegacyCareerHistory from './HoopLegacyCareerHistory.svelte';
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
