import { describe, expect, test } from 'bun:test';
import type { HotSeatState } from '@hoop-rush/data-contracts';
import { buildHotSeatDraftRecap } from './hot-seat-draft-recap.ts';

function buildState(): HotSeatState {
  return {
    userTeamId: 'thunder',
    teams: [
      { teamId: 'thunder', displayName: 'Oklahoma City Thunder', abbreviation: 'OKC' },
      { teamId: 'lakers', displayName: 'Los Angeles Lakers', abbreviation: 'LAL' },
    ],
    players: [
      {
        playerId: 'p-reyes',
        displayName: 'Mateo Reyes',
        teamId: 'thunder',
        draftYear: 2014,
        age: 20,
        summaryRatings: { overallRating: 84 },
      },
      {
        playerId: 'p-okafor',
        displayName: 'Jalen Okafor',
        teamId: 'lakers',
        draftYear: 2014,
        age: 22,
        summaryRatings: { overallRating: 76 },
      },
    ],
    gmLedger: [
      {
        kind: 'draft-pick',
        entryId: 'pick-1',
        seasonKey: '2013-14',
        pickId: 'pick-a',
        pickNumber: 4,
        round: 1,
        prospectId: 'prospect-reyes',
        prospectName: 'Mateo Reyes',
        teamId: 'thunder',
        teamName: 'Oklahoma City Thunder',
        trueOverall: 81,
        scoutedOverall: 78,
        note: 'Pick #4',
      },
      {
        kind: 'draft-pick',
        entryId: 'pick-2',
        seasonKey: '2013-14',
        pickId: 'pick-b',
        pickNumber: 32,
        round: 2,
        prospectId: 'prospect-okafor',
        prospectName: 'Jalen Okafor',
        teamId: 'thunder',
        teamName: 'Oklahoma City Thunder',
        trueOverall: 72,
        scoutedOverall: 70,
        note: 'Pick #32',
      },
      {
        kind: 'draft-pick',
        entryId: 'pick-3',
        seasonKey: '2012-13',
        pickId: 'pick-c',
        pickNumber: 12,
        round: 1,
        prospectId: 'prospect-gone',
        prospectName: 'Ghost Prospect',
        teamId: 'thunder',
        teamName: 'Oklahoma City Thunder',
        trueOverall: 69,
        scoutedOverall: 70,
        note: 'Pick #12',
      },
    ],
  } as unknown as HotSeatState;
}

describe('buildHotSeatDraftRecap', () => {
  test('groups picks by draft class and tracks current player status', () => {
    const recap = buildHotSeatDraftRecap(buildState());
    expect(recap.totalPicks).toBe(3);
    expect(recap.classes.map((entry) => entry.draftYear)).toEqual([2014, 2013]);
    const first = recap.classes[0];
    expect(first?.label).toBe('2014 Draft Class');
    expect(first?.picks.map((pick) => pick.prospectName)).toEqual(['Mateo Reyes', 'Jalen Okafor']);
    expect(first?.picks[0]?.status).toBe('on-roster');
    expect(first?.picks[0]?.currentOverall).toBe(84);
    expect(first?.picks[1]?.status).toBe('elsewhere');
    expect(first?.bestPick?.prospectName).toBe('Mateo Reyes');
    const second = recap.classes[1];
    expect(second?.picks[0]?.status).toBe('not-in-league');
    expect(second?.picks[0]?.currentOverall).toBeNull();
  });
});
