import { describe, expect, test } from 'bun:test';
import type { HotSeatState } from '@hoop-rush/data-contracts';
import { buildHotSeatTimeline } from './universe-timeline.ts';

function buildState(): HotSeatState {
  return {
    userTeamId: 'thunder',
    seasonYear: 2013,
    seasonKey: '2013-14',
    teams: [
      { teamId: 'thunder', displayName: 'Oklahoma City Thunder', abbreviation: 'OKC' },
      { teamId: 'lakers', displayName: 'Los Angeles Lakers', abbreviation: 'LAL' },
    ],
    gmLedger: [
      {
        kind: 'trade',
        entryId: 'trade-1',
        seasonKey: '2013-14',
        partnerTeamId: 'lakers',
        partnerTeamName: 'Los Angeles Lakers',
        outgoingPlayerNames: ['Bench Wing'],
        incomingPlayerNames: ['Star Guard'],
        outgoingAssetLabels: [],
        incomingAssetLabels: ['2015 R1'],
        netValueGain: 12.3,
        note: 'Bought low on a star guard.',
      },
      {
        kind: 'draft-pick',
        entryId: 'draft-1',
        seasonKey: '2012-13',
        pickId: 'pick-1',
        pickNumber: 6,
        round: 1,
        prospectId: 'prospect-1',
        prospectName: 'Mateo Reyes',
        teamId: 'thunder',
        teamName: 'Oklahoma City Thunder',
        trueOverall: 81,
        scoutedOverall: 78,
        note: 'Pick #6',
      },
    ],
    leagueTransactions: [
      {
        transactionId: 'league-1',
        seasonKey: '2013-14',
        slot: 20,
        kind: 'ai-trade',
        teamAId: 'lakers',
        teamAName: 'Los Angeles Lakers',
        teamBId: 'heat',
        teamBName: 'Miami Heat',
        teamAOutgoingPlayerNames: ['Player A'],
        teamAOutgoingAssetLabels: [],
        teamBOutgoingPlayerNames: ['Player B'],
        teamBOutgoingAssetLabels: [],
        teamANetGain: 4,
        teamBNetGain: 2,
        summary: 'Lakers and Heat swap rotation wings.',
      },
    ],
    injuryEvents: [
      {
        eventId: 'g1:p1',
        seasonKey: '2013-14',
        seasonYear: 2013,
        dayOffset: 12,
        slot: 5,
        phase: 'regular',
        teamId: 'thunder',
        playerId: 'p1',
        displayName: 'Kevin Durant',
        injuryLabel: 'left ankle sprain',
        gamesOut: 3,
      },
    ],
    offseason: {
      signings: [
        {
          playerId: 'fa-1',
          displayName: 'Veteran Wing',
          overall: 76,
          age: 31,
          teamId: 'thunder',
          teamName: 'Oklahoma City Thunder',
          contract: { years: 2 },
        },
      ],
      extensions: [
        {
          playerId: 'p2',
          displayName: 'Russell Westbrook',
          teamId: 'thunder',
          teamName: 'Oklahoma City Thunder',
          previousYearsRemaining: 1,
          newYearsRemaining: 4,
          accepted: true,
          overall: 92,
        },
      ],
      optionDecisions: [
        {
          playerId: 'p3',
          displayName: 'Bench Big',
          teamId: 'thunder',
          teamName: 'Oklahoma City Thunder',
          optionType: 'team',
          exercised: true,
          reason: 'Cheap rotation insurance.',
        },
      ],
    },
  } as unknown as HotSeatState;
}

describe('buildHotSeatTimeline', () => {
  test('combines trades, draft picks, injuries, and offseason moves newest first', () => {
    const events = buildHotSeatTimeline(buildState());
    expect(events.map((event) => event.kind)).toEqual([
      'option',
      'extension',
      'signing',
      'trade',
      'league-trade',
      'injury',
      'draft',
    ]);
    const injury = events.find((event) => event.kind === 'injury');
    expect(injury).toMatchObject({
      title: 'Kevin Durant injured',
      detail: 'left ankle sprain · out 3 games',
      involvesUserTeam: true,
      playerId: 'p1',
    });
    expect(events.find((event) => event.kind === 'trade')).toMatchObject({
      title: 'Trade with Los Angeles Lakers',
      badgeLabel: 'Trade',
    });
    expect(events.find((event) => event.kind === 'draft')).toMatchObject({
      badgeLabel: 'Draft',
      seasonKey: '2012-13',
    });
    expect(events.find((event) => event.kind === 'league-trade')?.involvesUserTeam).toBe(false);
  });
});
