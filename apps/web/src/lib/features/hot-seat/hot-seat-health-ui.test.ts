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
import HotSeatHealthControls from './HotSeatHealthControls.svelte';
import type { HotSeatController } from './hot-seat-controller.svelte.js';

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
    {
      teamId: OPP_TEAM,
      displayName: 'Opponent',
      abbreviation: 'OPP',
      conference: 'west' as const,
    },
  ];
  const positions = ['PG', 'SG', 'SF', 'PF', 'C', 'PG', 'SG', 'SF'] as const;
  const players: HotSeatPlayer[] = [];
  for (const team of teams) {
    for (let index = 0; index < positions.length; index += 1) {
      const position = positions[index] ?? 'SF';
      const playerId = playerIdSchema.parse(`player-${team.teamId}-${String(index)}`);
      players.push(
        createSyntheticHotSeatPlayer({
          playerId,
          playerVersionId: playerVersionId(playerId, team.teamId, 'hot-seat', seasonKey),
          displayName: `${team.abbreviation} Player ${String(index)}`,
          teamId: team.teamId,
          age: 25,
          primaryPosition: position,
          playablePositions: [position],
          overall: team.teamId === USER_TEAM ? 86 - index : 78 - index,
          seed: seedSchema.parse(seedFromString(`health-ui:${playerId}`)),
          trajectorySeed: seedSchema.parse(seedFromString(`health-ui-career:${playerId}`)),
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
  const state = createHotSeatState({
    runId: 'hot-seat-health-ui-test',
    runSeed: RUN_SEED,
    nowIso: '2026-01-01T00:00:00.000Z',
    seasonYear,
    userTeamId: USER_TEAM,
    clockYears: 4,
    teams,
    players,
  });
  const first = players.find((player) => player.teamId === USER_TEAM);
  if (first === undefined) throw new Error('missing user player');
  const entry = state.season.health[USER_TEAM]?.players[first.playerId];
  if (entry === undefined) throw new Error('missing health entry');
  entry.injuryGamesRemaining = 82;
  entry.injuryLabel = 'torn ACL';
  entry.injurySeverity = 'season-ending';
  entry.fatigue = 58;
  state.injuryEvents.push({
    eventId: 'ui-health-injury-1',
    seasonKey: state.seasonKey,
    seasonYear: state.seasonYear,
    dayOffset: 12,
    slot: 4,
    phase: 'regular',
    teamId: USER_TEAM,
    playerId: first.playerId,
    displayName: first.displayName,
    injuryLabel: 'torn ACL',
    gamesOut: 82,
    severity: 'season-ending',
    inGame: true,
    period: 2,
    clockSeconds: 311,
    seasonEnding: true,
  });
  return state;
}

function fakeController(): HotSeatController {
  return {
    busy: false,
    error: null,
    notice: null,
    dispatch: () => Promise.resolve(false),
  } as unknown as HotSeatController;
}

describe('Hot Seat health controls UI', () => {
  test('renders health controls, staff quality, medical chart, and injury wire', () => {
    const { body } = render(HotSeatHealthControls, {
      props: { controller: fakeController(), run: buildState() },
    });
    expect(body).toContain('Training room');
    expect(body).toContain('Injury frequency');
    expect(body).toContain('Arcade default');
    expect(body).toContain('Training staff quality');
    expect(body).toContain('Elite');
    expect(body).toContain('Medical chart');
    expect(body).toContain('USR Player 0');
    expect(body).toContain('Season-ending');
    expect(body).toContain('torn ACL');
    expect(body).toContain('Injury wire');
    expect(body).toContain('55');
  });
});
