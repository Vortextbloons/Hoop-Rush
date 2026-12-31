import { describe, expect, test } from 'bun:test';
import type {
  HotSeatDraftBoardEntry,
  HotSeatDraftBoardView,
  HotSeatDraftPickResult,
  HotSeatState,
} from '@hoop-rush/data-contracts';
import {
  draftSlotForPick,
  filterDraftProspects,
  formatCombineValue,
  portraitDescriptorForPick,
  portraitIdForEntry,
  portraitIdForPick,
  scoreLabel,
  scoutingLabel,
  selectDraftProspect,
  summerInvitesRemainingOf,
  summerLineByProspectIdOf,
  teamAbbrOf,
  udfaSignedCountOf,
  undraftedEntriesOf,
  userPickCountOf,
  userTwoWayCountOf,
} from './hot-seat-draft-presenter.ts';

function entry(id: string, overrides: Record<string, unknown> = {}): HotSeatDraftBoardEntry {
  return {
    scouted: {
      prospectId: id,
      displayName: `Prospect ${id}`,
      primaryPosition: 'PG',
    },
    drafted: false,
    undrafted: true,
    ...overrides,
  } as unknown as HotSeatDraftBoardEntry;
}

describe('hot seat draft presenter', () => {
  test('filters drafted, position, and case-insensitive trimmed name query', () => {
    const entries = [
      entry('a'),
      entry('b', { scouted: { prospectId: 'b', displayName: 'Big Man', primaryPosition: 'C' } }),
      entry('c', { drafted: true }),
      entry('d', { scouted: { prospectId: 'd', displayName: 'Wing Star', primaryPosition: 'SF' } }),
    ];
    expect(filterDraftProspects(entries, '', 'ALL').map((row) => row.scouted.prospectId)).toEqual([
      'a',
      'b',
      'd',
    ]);
    expect(
      filterDraftProspects(entries, '  star ', 'ALL').map((row) => row.scouted.prospectId),
    ).toEqual(['d']);
    expect(filterDraftProspects(entries, '', 'C').map((row) => row.scouted.prospectId)).toEqual([
      'b',
    ]);
  });

  test('keeps a selected undrafted prospect or falls back to the first filtered row', () => {
    const entries = [entry('a'), entry('b'), entry('c', { drafted: true })];
    const filtered = filterDraftProspects(entries, '', 'ALL');
    expect(selectDraftProspect(entries, 'b', filtered)?.scouted.prospectId).toBe('b');
    expect(selectDraftProspect(entries, 'c', filtered)?.scouted.prospectId).toBe('a');
    expect(selectDraftProspect(entries, 'missing', filtered)?.scouted.prospectId).toBe('a');
    expect(selectDraftProspect(entries, 'b', [])?.scouted.prospectId).toBe('b');
    expect(selectDraftProspect([], null, [])).toBeNull();
  });

  test('resolves draft slots and user pick counts', () => {
    const board = {
      order: [
        { pickNumber: 1, teamId: 'a' },
        { pickNumber: 4, teamId: 'b' },
      ],
      picks: [
        { pickNumber: 1, teamId: 'a' },
        { pickNumber: 2, teamId: 'b' },
        { pickNumber: 3, teamId: 'a' },
      ],
    } as unknown as Pick<HotSeatDraftBoardView, 'order' | 'picks'>;
    expect(draftSlotForPick(board, 4)?.teamId).toBe('b' as never);
    expect(draftSlotForPick(board, 9)).toBeNull();
    expect(draftSlotForPick(board, null)).toBeNull();
    expect(userPickCountOf(board, 'a')).toBe(2);
    expect(userPickCountOf(board, 'z')).toBe(0);
  });

  test('formats labels, portrait ids, and combine scores', () => {
    expect(scoutingLabel('basic', false)).toBe('Basic scouting');
    expect(scoutingLabel('unscouted', false)).toBe('Unscouted');
    expect(scoutingLabel('full-workout', false)).toBe('Full workout');
    expect(scoutingLabel('basic', true)).toBe('Full workout');
    expect(formatCombineValue(null)).toBe('—');
    expect(formatCombineValue(40, '″')).toBe('40″');
    expect(scoreLabel(undefined)).toBe('Needs workout');
    expect(scoreLabel(0)).toBe('0');
    expect(scoreLabel(88)).toBe('88');

    const historical = entry('p', { historicalPlayerId: 'h' });
    expect(portraitIdForEntry(historical)).toBe('h');
    expect(portraitIdForEntry(entry('p'))).toBe('p');
    const pick = {
      prospectId: 'p',
      historicalPlayerId: 'h',
    } as unknown as HotSeatDraftPickResult;
    expect(portraitIdForPick(pick)).toBe('h');
    expect(portraitIdForPick({ prospectId: 'p' } as HotSeatDraftPickResult)).toBe('p');

    const descriptor = { seed: 1 };
    const entries = [entry('p', { portrait: descriptor })];
    expect(portraitDescriptorForPick(entries, { prospectId: 'p' } as HotSeatDraftPickResult)).toBe(
      descriptor as never,
    );
    expect(
      portraitDescriptorForPick(entries, { prospectId: 'missing' } as HotSeatDraftPickResult),
    ).toBeUndefined();
  });

  test('uses shared team abbreviation fallback and summer/UDFA pool selectors', () => {
    const teams = new Map([['abc', { abbreviation: 'ABC' }]]) as never;
    expect(teamAbbrOf(teams, 'abc' as never)).toBe('ABC');
    expect(teamAbbrOf(teams, 'xyz' as never)).toBe('XYZ');

    const board = {
      summerLeagueInviteIds: Array.from({ length: 12 }, (_, index) => `p${index}`),
      udfaSignedProspectIds: ['p1', 'p2'],
      summerLeagueLines: [{ prospectId: 'p1', pointsPerGame: 12 }],
    } as unknown as Pick<
      HotSeatDraftBoardView,
      'summerLeagueInviteIds' | 'udfaSignedProspectIds' | 'summerLeagueLines'
    >;
    expect(summerInvitesRemainingOf(board)).toBe(0);
    expect(udfaSignedCountOf(board)).toBe(2);
    expect(summerLineByProspectIdOf(board).get('p1')?.pointsPerGame).toBe(12);
    expect(undraftedEntriesOf([entry('a'), entry('b', { undrafted: false })]).length).toBe(1);

    const run = {
      userTeamId: 'u',
      players: [
        { teamId: 'u', rosterSlot: 'two-way' },
        { teamId: 'u', rosterSlot: 'two-way' },
        { teamId: 'u', rosterSlot: 'standard' },
        { teamId: 'v', rosterSlot: 'two-way' },
      ],
    } as unknown as Pick<HotSeatState, 'players' | 'userTeamId'>;
    expect(userTwoWayCountOf(run)).toBe(2);
  });
});
