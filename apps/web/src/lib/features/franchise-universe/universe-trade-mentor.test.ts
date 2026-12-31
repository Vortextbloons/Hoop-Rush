import { describe, expect, test } from 'bun:test';
import { playerIdSchema, type TradeProposal, type UniversePlayer } from '@hoop-rush/data-contracts';
import { buildTestLeague } from './universe-test-league.ts';
import { mentorTradeImpactOf } from './universe-trade-mentor.ts';

function forceEliteMentor(player: UniversePlayer): void {
  player.age = 33;
  player.stamina.historicalMpg = 30;
  const mutable = player as { anchors?: { minutesPerGame?: number } };
  if (mutable.anchors !== undefined) mutable.anchors.minutesPerGame = 30;
}

function userPlayers(state: ReturnType<typeof buildTestLeague>): UniversePlayer[] {
  return state.players.filter((player) => player.teamId === state.userTeamId);
}

describe('mentorTradeImpactOf', () => {
  test('trading away the only elite mentor warns about the young players left behind', () => {
    const state = buildTestLeague();
    const roster = userPlayers(state);
    const mentor = roster[0];
    const prospect = roster[1];
    if (mentor === undefined || prospect === undefined) throw new Error('missing fixture players');
    forceEliteMentor(mentor);
    mentor.summaryRatings.overallRating = 84;
    prospect.age = 21;

    const rival = state.players.find((player) => player.teamId !== state.userTeamId);
    if (rival === undefined) throw new Error('missing rival player');
    rival.age = 29;

    const proposal: TradeProposal = {
      sides: [
        { teamId: state.userTeamId, playerIds: [playerIdSchema.parse(mentor.playerId)], assetIds: [] },
        { teamId: rival.teamId, playerIds: [playerIdSchema.parse(rival.playerId)], assetIds: [] },
      ],
    };
    const impact = mentorTradeImpactOf(state, proposal);
    expect(impact).not.toBeNull();
    expect(impact?.tone).toBe('warning');
    expect(impact?.losses).toContain(prospect.displayName);
    expect(impact?.lostMentors).toContain(mentor.displayName);
    expect(impact?.detail).toContain(mentor.displayName);
  });

  test('acquiring a veteran mentor lights up the positive version', () => {
    const state = buildTestLeague();
    const roster = userPlayers(state);
    const prospect = roster[1];
    const sendAway = roster[2];
    if (prospect === undefined || sendAway === undefined) throw new Error('missing fixture players');
    prospect.age = 20;

    const veteran = state.players.find((player) => player.teamId !== state.userTeamId);
    if (veteran === undefined) throw new Error('missing rival veteran');
    forceEliteMentor(veteran);
    veteran.summaryRatings.overallRating = 85;

    const proposal: TradeProposal = {
      sides: [
        { teamId: state.userTeamId, playerIds: [playerIdSchema.parse(sendAway.playerId)], assetIds: [] },
        { teamId: veteran.teamId, playerIds: [playerIdSchema.parse(veteran.playerId)], assetIds: [] },
      ],
    };
    const impact = mentorTradeImpactOf(state, proposal);
    expect(impact).not.toBeNull();
    expect(impact?.tone).toBe('positive');
    expect(impact?.gains.length).toBeGreaterThan(0);
    expect(impact?.gainedMentors).toContain(veteran.displayName);
    expect(impact?.detail).toContain(veteran.displayName);
  });

  test('a deal that touches no mentor returns null', () => {
    const state = buildTestLeague();
    const roster = userPlayers(state);
    const first = roster[0];
    const rival = state.players.find((player) => player.teamId !== state.userTeamId);
    if (first === undefined || rival === undefined) throw new Error('missing fixture players');
    first.age = 26;
    rival.age = 26;

    const proposal: TradeProposal = {
      sides: [
        { teamId: state.userTeamId, playerIds: [playerIdSchema.parse(first.playerId)], assetIds: [] },
        { teamId: rival.teamId, playerIds: [playerIdSchema.parse(rival.playerId)], assetIds: [] },
      ],
    };
    expect(mentorTradeImpactOf(state, proposal)).toBeNull();
    expect(mentorTradeImpactOf(state, null)).toBeNull();
  });
});
