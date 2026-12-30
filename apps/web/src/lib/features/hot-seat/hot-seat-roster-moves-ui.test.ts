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
import HotSeatRosterMoves from './HotSeatRosterMoves.svelte';
import type { HotSeatController } from './hot-seat-controller.svelte.js';
import { rosterSlotLabelOf, tenDayGamesRemainingOf } from './hot-seat-roster-presenter.js';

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
  const players: HotSeatPlayer[] = [];
  for (let index = 0; index < 12; index += 1) {
    const playerId = playerIdSchema.parse(`player-user-${String(index)}`);
    players.push(
      createSyntheticHotSeatPlayer({
        playerId,
        playerVersionId: playerVersionId(playerId, USER_TEAM, 'hot-seat', seasonKey),
        displayName: index === 0 ? 'Jalen Johnson' : `User Player ${String(index)}`,
        teamId: USER_TEAM,
        age: 24,
        primaryPosition: 'SF',
        playablePositions: ['SF'],
        overall: 80 - index,
        seed: seedSchema.parse(seedFromString(`moves-ui:${playerId}`)),
        trajectorySeed: seedSchema.parse(seedFromString(`moves-career:${playerId}`)),
        contract: {
          salaryDollars: 4_000_000,
          yearsRemaining: 2,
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
  for (let index = 0; index < 8; index += 1) {
    const playerId = playerIdSchema.parse(`player-opp-${String(index)}`);
    players.push(
      createSyntheticHotSeatPlayer({
        playerId,
        playerVersionId: playerVersionId(playerId, OPP_TEAM, 'hot-seat', seasonKey),
        displayName: `Opp Player ${String(index)}`,
        teamId: OPP_TEAM,
        age: 25,
        primaryPosition: 'C',
        playablePositions: ['C'],
        overall: 74 - index,
        seed: seedSchema.parse(seedFromString(`moves-ui:${playerId}`)),
        trajectorySeed: seedSchema.parse(seedFromString(`moves-career:${playerId}`)),
        contract: {
          salaryDollars: 3_000_000,
          yearsRemaining: 2,
          optionType: 'none',
          rookieScale: false,
          birdRights: false,
          signedSeasonKey: seasonKey,
        },
        isRookie: false,
        draftYear: null,
      }),
    );
  }
  const twoWayId = playerIdSchema.parse('player-user-twoway');
  const twoWay = createSyntheticHotSeatPlayer({
    playerId: twoWayId,
    playerVersionId: playerVersionId(twoWayId, USER_TEAM, 'hot-seat', seasonKey),
    displayName: 'Two Way Prospect',
    teamId: USER_TEAM,
    age: 21,
    primaryPosition: 'PG',
    playablePositions: ['PG'],
    overall: 66,
    seed: seedSchema.parse(seedFromString('moves-ui:twoway')),
    trajectorySeed: seedSchema.parse(seedFromString('moves-career:twoway')),
    contract: {
      salaryDollars: 1_250_000,
      yearsRemaining: 1,
      optionType: 'none',
      rookieScale: false,
      birdRights: false,
      signedSeasonKey: seasonKey,
    },
    isRookie: true,
    draftYear: 2026,
  });
  players.push({ ...twoWay, rosterSlot: 'two-way' });

  const state = createHotSeatState({
    runId: 'hot-seat-roster-moves-ui-test',
    runSeed: RUN_SEED,
    nowIso: '2026-01-01T00:00:00.000Z',
    seasonYear,
    userTeamId: USER_TEAM,
    clockYears: 4,
    teams,
    players,
  });

  const poolId = playerIdSchema.parse('player-pool-1');
  const poolPlayer = createSyntheticHotSeatPlayer({
    playerId: poolId,
    playerVersionId: playerVersionId(poolId, OPP_TEAM, 'hot-seat', seasonKey),
    displayName: 'Unsigned Wing',
    teamId: OPP_TEAM,
    age: 25,
    primaryPosition: 'SG',
    playablePositions: ['SG', 'SF'],
    overall: 71,
    seed: seedSchema.parse(seedFromString('moves-ui:pool')),
    trajectorySeed: seedSchema.parse(seedFromString('moves-career:pool')),
    contract: {
      salaryDollars: 2_500_000,
      yearsRemaining: 1,
      optionType: 'none',
      rookieScale: false,
      birdRights: false,
      signedSeasonKey: seasonKey,
    },
    isRookie: false,
    draftYear: null,
  });
  state.freeAgentPlayers = [poolPlayer];
  return state;
}

const controller = {
  busy: false,
  dispatch: () => Promise.resolve(true),
} as unknown as HotSeatController;

describe('hot seat roster moves panel', () => {
  test('renders slot board, unsigned signings, and release actions', () => {
    const { body } = render(HotSeatRosterMoves, {
      props: { controller, run: buildState() },
    });
    expect(body).toContain('Slots &amp; signings');
    expect(body).toContain('Standard slots');
    expect(body).toContain('Two-way slots');
    expect(body).toContain('10-day deals');
    expect(body).toContain('Unsigned Wing');
    expect(body).toContain('Sign Unsigned Wing to a standard veteran-minimum deal');
    expect(body).toContain('Sign Unsigned Wing to a 10-day contract');
    expect(body).toContain('Two Way Prospect');
    expect(body).toContain('Buy out Jalen Johnson');
    expect(body).toContain('Waive Jalen Johnson');
    expect(body).toContain('To two-way');
    expect(body).toContain('To standard');
  });

  test('presenter labels slots and counts ten-day games remaining', () => {
    const state = buildState();
    const twoWay = state.players.find((p) => p.rosterSlot === 'two-way');
    const firstPlayer = state.players[0];
    if (twoWay === undefined || firstPlayer === undefined) {
      throw new Error('missing roster fixture players');
    }
    expect(rosterSlotLabelOf(twoWay)).toBe('Two-Way');
    expect(rosterSlotLabelOf(firstPlayer)).toBe('Standard');
    const tenDay = {
      ...firstPlayer,
      rosterSlot: 'ten-day' as const,
      tenDayExpiresAtSlot: 30,
    };
    expect(rosterSlotLabelOf(tenDay)).toBe('10-Day');
    expect(tenDayGamesRemainingOf(tenDay, 24)).toBe(6);
    expect(tenDayGamesRemainingOf(firstPlayer, 24)).toBeNull();
  });
});
