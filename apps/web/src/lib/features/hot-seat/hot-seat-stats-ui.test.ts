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
import HotSeatDraftRecap from './HotSeatDraftRecap.svelte';
import HotSeatLeaders from './HotSeatLeaders.svelte';
import HotSeatPowerBoard from './HotSeatPowerBoard.svelte';
import HotSeatRecordBook from './HotSeatRecordBook.svelte';
import HotSeatTimeline from './HotSeatTimeline.svelte';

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
          seed: seedSchema.parse(seedFromString(`stats-ui:${playerId}`)),
          trajectorySeed: seedSchema.parse(seedFromString(`stats-ui-career:${playerId}`)),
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
    runId: 'hot-seat-stats-ui-test',
    runSeed: RUN_SEED,
    nowIso: '2026-01-01T00:00:00.000Z',
    seasonYear,
    userTeamId: USER_TEAM,
    clockYears: 4,
    teams,
    players,
  });
  state.gmLedger.push({
    kind: 'trade',
    entryId: 'trade-ui-1',
    seasonKey: state.seasonKey,
    partnerTeamId: OPP_TEAM,
    partnerTeamName: 'Opponent',
    outgoingPlayerNames: ['USR Player 7'],
    incomingPlayerNames: ['OPP Player 0'],
    outgoingAssetLabels: [],
    incomingAssetLabels: [],
    netValueGain: 4.2,
    note: 'UI smoke trade.',
  });
  state.injuryEvents.push({
    eventId: 'ui-injury-1',
    seasonKey: state.seasonKey,
    seasonYear: state.seasonYear,
    dayOffset: 1,
    slot: null,
    phase: 'regular',
    teamId: USER_TEAM,
    playerId: players[0]?.playerId ?? playerIdSchema.parse('missing'),
    displayName: 'USR Player 0',
    injuryLabel: 'left ankle sprain',
    gamesOut: 2,
  });
  return state;
}

describe('Hot Seat analytics UI smoke', () => {
  test('renders power rankings and playoff odds', () => {
    const { body } = render(HotSeatPowerBoard, {
      props: { run: buildState(), onTeamSelect: () => undefined },
    });
    expect(body).toContain('Power rankings');
    expect(body).toContain('Playoff odds');
    expect(body).toContain('User Team');
  });

  test('renders record book, draft recap, timeline, and leaders scopes', () => {
    const state = buildState();
    expect(render(HotSeatRecordBook, { props: { run: state } }).body).toContain('Record wall');
    expect(render(HotSeatDraftRecap, { props: { run: state } }).body).toContain(
      'Draft history recap',
    );
    const timeline = render(HotSeatTimeline, { props: { run: state } }).body;
    expect(timeline).toContain('Transaction &amp; injury timeline');
    expect(timeline).toContain('USR Player 0 injured');
    expect(timeline).toContain('Trade with Opponent');
    const leaders = render(HotSeatLeaders, {
      props: { run: state, onTeamSelect: () => undefined },
    }).body;
    expect(leaders).toContain('Player leaders');
    expect(leaders).toContain('Rookies');
    expect(leaders).toContain('Records');
  });
});
