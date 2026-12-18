import { describe, expect, test } from 'bun:test';
import type { CapRushBoxParticipant, CapRushBoxScore } from '@hoop-rush/data-contracts';
import { render } from 'svelte/server';
import CapRushBoxScoreView from './CapRushBoxScore.svelte';

const pid = (value: string): CapRushBoxParticipant['playerId'] =>
  value as CapRushBoxParticipant['playerId'];

function participant(overrides: Partial<CapRushBoxParticipant> = {}): CapRushBoxParticipant {
  return {
    slot: 'PG',
    kind: 'starter',
    playerId: pid('player-pg'),
    displayName: 'Point Guard',
    minutes: 34,
    points: 21,
    rebounds: 4,
    offensiveRebounds: 1,
    defensiveRebounds: 3,
    assists: 8,
    steals: 2,
    blocks: 0,
    turnovers: 3,
    fouls: 2,
    fieldGoalsMade: 8,
    fieldGoalsAttempted: 15,
    threesMade: 3,
    threesAttempted: 7,
    freeThrowsMade: 2,
    freeThrowsAttempted: 2,
    adjustments: 0,
    ...overrides,
  };
}

const box: CapRushBoxScore = {
  overtimePeriods: 1,
  away: {
    teamId: 'away-team',
    displayName: 'Away Town',
    points: 105,
    adjustments: 2,
    teamBonusPoints: 0,
    periods: [30, 28, 25, 22],
    participants: [
      participant({ playerId: pid('away-pg'), displayName: 'Away Guard' }),
      participant({
        playerId: pid('away-clone'),
        displayName: 'Away Clone',
        slot: 'SG',
        kind: 'clone',
        adjustments: 3,
      }),
    ],
  },
  home: {
    teamId: 'user-team',
    displayName: 'Your Five',
    points: 110,
    adjustments: 0,
    teamBonusPoints: 4,
    periods: [28, 30, 27, 25],
    participants: [participant({ playerId: pid('user-pg'), displayName: 'Home Guard' })],
  },
};

describe('CapRushBoxScore', () => {
  test('renders the scoreline, periods, participants and footnotes through the shared box', () => {
    const { body } = render(CapRushBoxScoreView, {
      props: { box, label: 'League game · Slot 12', userTeamId: 'user-team' },
    });
    expect(body).toContain('105–110');
    expect(body).toContain('League game · Slot 12 period scoring');
    expect(body).toContain('Away Guard');
    expect(body).toContain('Home Guard');
    expect(body).toContain('data-kind="clone"');
    expect(body).toContain('adjustments +2');
    expect(body).toContain('team bonus +4');
    expect(body).toContain('1 starters · 1 recorded participants');
    expect(body).toContain('Overtime');
  });
});
