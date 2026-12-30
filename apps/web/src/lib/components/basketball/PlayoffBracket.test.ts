import { describe, expect, test } from 'bun:test';
import { render } from 'svelte/server';
import PlayoffBracket from './PlayoffBracket.svelte';
import type { BracketSeries } from './playoff-bracket.ts';

const names: Record<string, string> = {
  'w1-high': 'West High Town',
  'w1-low': 'West Low City',
  'e1-high': 'East High Town',
  'e1-low': 'East Low City',
  'f-high': 'Finals High Town',
  'f-low': 'Finals Low City',
};
const seeds: Record<string, number> = {
  'w1-high': 1,
  'w1-low': 8,
  'e1-high': 2,
  'e1-low': 7,
  'f-high': 1,
  'f-low': 4,
};
const abbreviations: Record<string, string> = {
  'w1-high': 'WHT',
  'w1-low': 'WLC',
  'e1-high': 'EHT',
  'e1-low': 'ELC',
  'f-high': 'FHT',
  'f-low': 'FLC',
};

function bracketSeries(
  seriesId: string,
  round: number,
  seriesSlot: number,
  highTeamId: string,
  lowTeamId: string,
  winners: readonly string[] = [],
): BracketSeries {
  return {
    seriesId,
    round,
    seriesSlot,
    highTeamId,
    lowTeamId,
    games: winners.map((winnerTeamId) => ({ winnerTeamId })),
  };
}

const fullBracket: readonly BracketSeries[] = [
  bracketSeries('w-r1', 1, 0, 'w1-high', 'w1-low', ['w1-high', 'w1-high', 'w1-high', 'w1-high']),
  bracketSeries('e-r1', 1, 4, 'e1-high', 'e1-low'),
  bracketSeries('finals', 4, 0, 'f-high', 'f-low', ['f-low', 'f-low', 'f-low', 'f-low']),
];

const baseProps = {
  teamNameOf: (teamId: string) => names[teamId] ?? teamId,
  teamSeedOf: (teamId: string) => seeds[teamId] ?? 0,
  teamIdentityOf: (teamId: string) => ({
    franchiseId: teamId,
    teamExternalId: teamId,
    abbreviation: abbreviations[teamId] ?? teamId,
  }),
};

function occurrences(source: string, needle: string): number {
  return source.split(needle).length - 1;
}

describe('PlayoffBracket single-tree rendering', () => {
  test('renders each series, team button, brand lockup, and champion plaque exactly once', () => {
    const { body } = render(PlayoffBracket, {
      props: {
        ...baseProps,
        series: fullBracket,
        userTeamId: 'w1-high',
        selectedSeriesId: 'w-r1',
        onTeamSelect: () => {},
        onSeriesSelect: () => {},
      },
    });

    expect(occurrences(body, 'aria-label="Open ')).toBe(fullBracket.length);
    expect(occurrences(body, 'team-name-button')).toBe(fullBracket.length * 2);
    for (const name of Object.values(names)) {
      expect(occurrences(body, `title="${name}"`)).toBe(1);
    }
    expect(occurrences(body, 'bracket-brand-word')).toBe(1);
    expect(occurrences(body, 'Champions')).toBe(1);
    expect(occurrences(body, 'role="status"')).toBe(1);
    expect(body).toContain('Finals Low City');
    expect(body).toContain('Win series 4–0');
  });

  test('keeps user/selected styling, responsive name variants, and round sections', () => {
    const { body } = render(PlayoffBracket, {
      props: {
        ...baseProps,
        series: fullBracket,
        userTeamId: 'w1-high',
        selectedSeriesId: 'w-r1',
        onTeamSelect: () => {},
        onSeriesSelect: () => {},
      },
    });

    expect(occurrences(body, 'series-selected')).toBe(1);
    expect(occurrences(body, 'series-user')).toBe(1);
    expect(occurrences(body, 'team-name-full')).toBe(fullBracket.length * 2);
    expect(occurrences(body, 'team-name-short')).toBe(fullBracket.length * 2);
    expect(body).toContain('WHT');
    expect(body).toContain('Town');
    expect(body).toContain('Western Conference Finals');
    expect(body).toContain('Eastern Conference Finals');
    expect(body).toContain('Conference Semifinals');
    expect(body).toContain('Bracket view');
    expect(body).toContain('data-mobile-view="west"');
  });

  test('defaults the mobile view to the user conference or the finals', () => {
    const eastUser = render(PlayoffBracket, {
      props: {
        ...baseProps,
        series: fullBracket.slice(0, 2),
        userTeamId: 'e1-low',
      },
    }).body;
    expect(eastUser).toContain('data-mobile-view="east"');

    const finalsReady = render(PlayoffBracket, {
      props: { ...baseProps, series: fullBracket },
    }).body;
    expect(finalsReady).toContain('data-mobile-view="finals"');
  });

  test('shows both finals awaiting texts without a champion plaque before the finals', () => {
    const { body } = render(PlayoffBracket, {
      props: { ...baseProps, series: fullBracket.slice(0, 1) },
    });
    expect(body).toContain('Awaiting conference champions');
    expect(body).toContain('Finals matchup pending conference rounds.');
    expect(body).not.toContain('Champions');
    expect(body).not.toContain('Series in progress');
  });
});
