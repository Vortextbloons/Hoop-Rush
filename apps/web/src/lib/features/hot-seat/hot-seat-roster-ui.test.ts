import { describe, expect, test } from 'bun:test';
import {
  franchiseIdSchema,
  playerIdSchema,
  playerVersionId,
  seedFromString,
  seedSchema,
  type HotSeatPlayer,
  type HotSeatState,
} from '@hoop-rush/data-contracts';
import {
  createHotSeatState,
  createSyntheticHotSeatPlayer,
  seasonKeyForYear,
} from '@hoop-rush/engine';
import { render } from 'svelte/server';
import HotSeatMinutesBoard from './HotSeatMinutesBoard.svelte';
import HotSeatRosterSpotlight from './HotSeatRosterSpotlight.svelte';
import HotSeatStartingFive from './HotSeatStartingFive.svelte';
import { createHotSeatRotationDraft } from './hot-seat-rotation-draft.js';
import { userRosterOf } from './hot-seat-presentation.js';

const USER_TEAM = franchiseIdSchema.parse('team-user');
const OPP_TEAM = franchiseIdSchema.parse('team-opp');
const RUN_SEED = seedSchema.parse('0123456789abcdef0123456789abcdef');

function buildState(): HotSeatState {
  const seasonYear = 2026;
  const seasonKey = seasonKeyForYear(seasonYear);
  const teams = [
    {
      teamId: USER_TEAM,
      displayName: 'User Team',
      abbreviation: 'USR',
      conference: 'east' as const,
    },
    { teamId: OPP_TEAM, displayName: 'Opponent', abbreviation: 'OPP', conference: 'west' as const },
  ];
  const positions = ['PG', 'SG', 'SF', 'PF', 'C', 'PG', 'SG', 'SF'] as const;
  const players: HotSeatPlayer[] = [];
  for (const team of teams) {
    for (let index = 0; index < positions.length; index += 1) {
      const position = positions[index] ?? 'SF';
      const playerId = playerIdSchema.parse(`player-${team.teamId}-${String(index)}`);
      const overall = team.teamId === USER_TEAM ? 88 - index * 2 : 80 - index;
      players.push(
        createSyntheticHotSeatPlayer({
          playerId,
          playerVersionId: playerVersionId(playerId, team.teamId, 'hot-seat', seasonKey),
          displayName:
            team.teamId === USER_TEAM && index === 0
              ? 'Jalen Johnson'
              : `${team.abbreviation} Player ${String(index)}`,
          teamId: team.teamId,
          age: 25,
          primaryPosition: position,
          playablePositions: [position],
          overall,
          seed: seedSchema.parse(seedFromString(`rotation-ui:${playerId}`)),
          trajectorySeed: seedSchema.parse(seedFromString(`rotation-ui-career:${playerId}`)),
          contract: {
            salaryDollars: 4_000_000,
            yearsRemaining: 3,
            optionType: 'none',
            rookieScale: false,
            birdRights: true,
            signedSeasonKey: seasonKey,
          },
          isRookie: false,
          draftYear: null,
        }),
      );
    }
  }
  return createHotSeatState({
    runId: 'hot-seat-rotation-ui-test',
    runSeed: RUN_SEED,
    nowIso: '2026-01-01T00:00:00.000Z',
    seasonYear,
    userTeamId: USER_TEAM,
    clockYears: 4,
    teams,
    players,
  });
}

describe('hot seat roster and rotation components', () => {
  test('spotlight renders surname, OVR ring, attribute comparison, and actions', () => {
    const state = buildState();
    const roster = userRosterOf(state);
    const player = roster[0];
    if (player === undefined) throw new Error('missing player');
    const draft = createHotSeatRotationDraft(roster, state.coaching);
    const { body } = render(HotSeatRosterSpotlight, {
      props: {
        player,
        roster,
        teamAbbreviation: 'USR',
        starter: draft.startingFive.includes(player.playerId),
        projectedMinutes: draft.minuteTargets[player.playerId] ?? 0,
        injured: false,
        injuryGamesRemaining: 0,
        patienceValue: 70,
        salaryLabel: '$4.0M',
        statsShort: '12.0 / 5.0 / 3.0',
        positionLabel: 'PG',
        cycleLabel: '1 / 8',
        canShop: true,
        onCycle: () => undefined,
        onOpenProfile: () => undefined,
        onShop: () => undefined,
      },
    });
    expect(body).toContain('Johnson');
    expect(body).toContain('OVR');
    expect(body).toContain('Team avg');
    expect(body).toContain('Full profile');
    expect(body).toContain('Shop player');
  });

  test('starting five and minutes board render budget, controls, and lock labels', () => {
    const state = buildState();
    const roster = userRosterOf(state);
    const draft = createHotSeatRotationDraft(roster, state.coaching);
    const injuredIds = new Set<string>();
    const start = render(HotSeatStartingFive, {
      props: {
        roster,
        startingFive: draft.startingFive,
        minutes: draft.minuteTargets,
        injuredIds,
        onSwapSlot: () => undefined,
      },
    });
    expect(start.body).toContain('Who starts tonight?');
    expect(start.body).toContain('PG');
    expect(start.body).toContain('Johnson');
    const board = render(HotSeatMinutesBoard, {
      props: {
        roster,
        startingFive: draft.startingFive,
        minuteTargets: draft.minuteTargets,
        lockedIds: [draft.startingFive[0] ?? ''],
        injuredIds,
        onMinutes: () => undefined,
        onToggleLock: () => undefined,
      },
    });
    expect(board.body).toContain('Team minute budget');
    expect(board.body).toContain('240');
    expect(board.body).toContain('Lock minutes for');
    expect(board.body).toContain('Minutes slider for');
  });
});
