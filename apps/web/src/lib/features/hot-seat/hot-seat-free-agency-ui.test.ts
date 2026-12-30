import { describe, expect, test } from 'bun:test';
import type {
  FranchiseId,
  HotSeatOffseasonBoard,
  HotSeatState,
  PlayerId,
} from '@hoop-rush/data-contracts';
import { render } from 'svelte/server';
import HotSeatFrontOffice from './HotSeatFrontOffice.svelte';
import type { HotSeatController } from './hot-seat-controller.svelte.js';

function fixtureRun(): HotSeatState {
  const player = (playerId: string, displayName: string, overall: number, teamId: string) =>
    ({
      playerId: playerId as PlayerId,
      displayName,
      teamId: teamId as FranchiseId,
      age: 27,
      positions: { primary: 'SG', secondary: ['PG'], playable: ['PG', 'SG'] },
      summaryRatings: {
        overallRating: overall,
        offenseRating: overall,
        defenseRating: overall,
      },
      potentialOverall: overall,
      contract: {
        salaryDollars: 12_000_000,
        yearsRemaining: 2,
        optionType: 'none',
        rookieScale: false,
        birdRights: false,
        signedSeasonKey: '2012-13',
      },
      starPatience: 70,
    }) as unknown as HotSeatState['players'][number];
  return {
    runId: 'run-1',
    revision: 3,
    seasonYear: 2012,
    seasonKey: '2012-13',
    phase: 'options-extensions-fa',
    userTeamId: 'thunder',
    header: {
      scenarioId: 'okc-2012',
      clockYears: 4,
      startedSeasonYear: 2012,
      tradeDeadlineSlot: 52,
    },
    teams: [
      {
        teamId: 'thunder',
        displayName: 'Oklahoma City Thunder',
        abbreviation: 'OKC',
        conference: 'west',
        gmPersonality: 'balanced',
      },
      {
        teamId: 'celtics',
        displayName: 'Boston Celtics',
        abbreviation: 'BOS',
        conference: 'east',
        gmPersonality: 'analytics-lab',
      },
    ],
    players: [
      player('p-user-1', 'James Harden', 92, 'thunder'),
      player('p-user-2', 'Serge Ibaka', 84, 'thunder'),
    ],
    draftAssets: [
      {
        pickId: 'pick-thunder-2014-r1',
        kind: 'pick',
        originalTeamId: 'thunder',
        ownerTeamId: 'thunder',
        round: 1,
        draftYear: 2014,
        protection: 'unprotected',
      },
    ],
    coaching: {},
    season: { completedRegularSlots: 82, games: [], playerStats: [], health: {} },
  } as unknown as HotSeatState;
}

function fixtureBoard(): HotSeatOffseasonBoard {
  return {
    stage: 'free-agency',
    currentWave: 'wave-1-star',
    wavesCompleted: 0,
    delegated: false,
    completed: false,
    capSheet: {
      teamId: 'thunder' as FranchiseId,
      payrollDollars: 60_000_000,
      capSpaceDollars: 40_000_000,
      tier: 'under-cap',
      hardCappedAt: 'none',
      tools: [
        {
          tool: 'cap-space',
          available: true,
          maxSalaryDollars: 40_000_000,
          maxYears: 4,
          reason: 'Under the cap with $40.0M in cap space.',
        },
        {
          tool: 'veteran-minimum',
          available: true,
          maxSalaryDollars: 2_500_000,
          maxYears: 2,
          reason: 'Available to every team (up to 2 years).',
        },
        {
          tool: 'bird-rights',
          available: false,
          maxSalaryDollars: 49_000_000,
          maxYears: 4,
          reason: 'No Bird Rights free agents to re-sign.',
        },
      ],
      birdRightsFreeAgentIds: [],
    },
    pendingOptions: [],
    extensionCandidates: [],
    freeAgencyDay: 2,
    waveProcessedCount: 1,
    waveCandidateCount: 3,
    recentSignings: [
      {
        playerId: 'p-other' as PlayerId,
        displayName: 'Paul Pierce',
        overall: 88,
        age: 35,
        teamId: 'celtics' as FranchiseId,
        teamName: 'Boston Celtics',
        salaryDollars: 15_000_000,
        years: 2,
        wave: 'wave-1-star',
        day: 2,
        kind: 'signing',
        userTeam: false,
        reason: 'Signed with Boston.',
      },
    ],
    freeAgents: [
      {
        playerId: 'p-fa-1' as PlayerId,
        displayName: 'Ray Allen',
        age: 27,
        overall: 86,
        positions: ['SG'],
        motivation: 'spotlight-seeker',
        wave: 'wave-1-star',
        incumbentTeamId: 'celtics' as FranchiseId,
        incumbentTeamName: 'Boston Celtics',
        birdRights: true,
        restricted: true,
        expectedSalaryDollars: 18_000_000,
        franchisePatience: 72,
        signed: false,
        userOffer: {
          contractType: 'cap-space',
          firstYearSalaryDollars: 12_000_000,
          years: 3,
          option: 'none',
        },
        pitch: {
          money: 66,
          role: 82,
          contender: 74,
          loyalty: 30,
          development: 58,
          city: 81,
          headline: 'Minutes and featured role lead this camp (82 pitch).',
        },
        negotiation: {
          status: 'countered',
          meetings: 2,
          revisedBids: 1,
          lastDay: 2,
          role: 'starter',
          minutes: 30,
          counterAsk: {
            salaryDollars: 16_000_000,
            years: 4,
            option: 'player',
            role: 'star',
            minutes: 34,
            note: 'Camp wants the keys: feature role and 34 minutes.',
          },
          agentNote: 'Camp wants the keys: feature role and 34 minutes.',
        },
      },
    ],
  };
}

function fixtureController(board: HotSeatOffseasonBoard): HotSeatController {
  return {
    frontOfficeSection: 'transition',
    busy: false,
    offseasonBoard: board,
    capSummary: null,
    queryLoading: {},
    queryErrors: {},
    dispatch: () => Promise.resolve(true),
    ensureOffseasonBoard: () => Promise.resolve(),
    previewOffseasonOffer: () => Promise.resolve(null),
    setFrontOfficeSection: () => undefined,
  } as unknown as HotSeatController;
}

describe('HotSeatFrontOffice free-agency negotiation room', () => {
  test('renders the day strip, agent meeting pitch, counter, sheet and sign-and-trade', () => {
    const { body } = render(HotSeatFrontOffice, {
      props: { controller: fixtureController(fixtureBoard()), run: fixtureRun() },
    });

    // Day-by-day market strip + recent league signing ticker.
    expect(body).toContain('Market day 2');
    expect(body).toContain('Paul Pierce');
    expect(body).toContain('Advance day 3');
    expect(body).toContain('Resolve Wave 1');

    // Agent meeting: six pitch dimensions, quote, and role/minutes promise.
    expect(body).toContain('Agent meeting');
    expect(body).toContain('Meet agent');
    expect(body).toContain('Money');
    expect(body).toContain('Role &amp; minutes');
    expect(body).toContain('Contender');
    expect(body).toContain('Loyalty');
    expect(body).toContain('Development');
    expect(body).toContain('City');
    expect(body).toContain('Camp wants the keys');
    expect(body).toContain('Contract terms');
    expect(body).toContain('Role promise');
    expect(body).toContain('Bird rights');

    // Camp counter with one-click match, RFA sheet warning, sign-and-trade.
    expect(body).toContain('Camp counter');
    expect(body).toContain('Match counter');
    expect(body).toContain('Restricted offer sheet');
    expect(body).toContain('Sign-and-trade with Boston Celtics');
    expect(body).toContain('Propose sign-and-trade');
    expect(body).toContain('Revise bid');
  });
});
