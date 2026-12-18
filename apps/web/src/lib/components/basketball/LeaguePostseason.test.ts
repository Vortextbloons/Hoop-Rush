import { describe, expect, test } from 'bun:test';
import { render } from 'svelte/server';
import LeaguePostseason from './LeaguePostseason.svelte';
import type { LeagueSeriesView } from './league-postseason.js';

const names: Record<string, string> = {
  'user-team': 'Your Five',
  'opp-team': 'Rivals',
};
const seeds: Record<string, number> = { 'user-team': 2, 'opp-team': 7 };

const series: LeagueSeriesView = {
  roundLabel: 'Conference Semifinals',
  statusLabel: 'Game 3',
  active: true,
  highTeamId: 'user-team',
  lowTeamId: 'opp-team',
  highWins: 2,
  lowWins: 1,
  games: [
    {
      gameId: 'game-1',
      ordinal: 1,
      userHome: true,
      won: true,
      userPoints: 110,
      opponentPoints: 101,
      flagLabel: null,
    },
    {
      gameId: 'game-2',
      ordinal: 2,
      userHome: false,
      won: false,
      userPoints: 98,
      opponentPoints: 104,
      flagLabel: 'OT',
    },
  ],
};

const base = {
  eyebrow: 'Cap Rush · Postseason',
  headline: 'Conference Semifinals is live.',
  message: 'One game at a time.',
  ariaLabel: 'Cap Rush postseason',
  teamNameOf: (teamId: string) => names[teamId] ?? teamId,
  teamSeedOf: (teamId: string) => seeds[teamId] ?? 0,
  teamIdentityOf: () => null,
};

describe('LeaguePostseason', () => {
  test('renders the headline, seed pill, current series and game rows', () => {
    const { body } = render(LeaguePostseason, {
      props: {
        ...base,
        seedLabel: 'west seed 2 · 58–24',
        series,
        userTeamId: 'user-team',
      },
    });
    expect(body).toContain('Conference Semifinals is live.');
    expect(body).toContain('west seed 2 · 58–24');
    expect(body).toContain('Your Five');
    expect(body).toContain('Rivals');
    expect(body).toContain('Seed 2');
    expect(body).toContain('Seed 7');
    expect(body).toContain('Game 2');
    expect(body).toContain('110–101');
    expect(body).toContain('98–104');
    expect(body).toContain('OT');
    expect(body).toContain('Best of seven · First to 4');
  });

  test('renders the championship banner for a user champion', () => {
    const { body } = render(LeaguePostseason, {
      props: {
        ...base,
        headline: 'Champions.',
        championUser: { teamName: 'Your Five', label: 'Cap Rush champion', celebrate: false },
      },
    });
    expect(body).toContain('Champions.');
    expect(body).toContain('Cap Rush champion');
    expect(body).toContain('Your Five');
  });
});
