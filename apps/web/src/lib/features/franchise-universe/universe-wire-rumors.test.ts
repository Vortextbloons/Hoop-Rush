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
import { wireLeagueRumors, wireRumorsForState } from './hot-seat-wire-rumors.js';

const TEAM_IDS = ['thunder', 'celtics', 'lakers', 'heat'] as const;

function buildState(options: { withGames?: boolean } = {}): HotSeatState {
  const seasonYear = 2012;
  const seasonKey = seasonKeyForYear(seasonYear);
  const teams = TEAM_IDS.map((teamId, index) => ({
    teamId: franchiseIdSchema.parse(teamId),
    displayName: `Fixture ${teamId}`,
    abbreviation: `F${String(index)}`,
    conference: index < 2 ? ('west' as const) : ('east' as const),
  }));
  const positions = ['PG', 'SG', 'SF'] as const;
  const players: HotSeatPlayer[] = [];
  for (const team of teams) {
    for (let index = 0; index < positions.length; index += 1) {
      const position = positions[index] ?? 'SF';
      const playerId = playerIdSchema.parse(`player-${team.teamId}-${String(index)}`);
      players.push(
        createSyntheticHotSeatPlayer({
          playerId,
          playerVersionId: playerVersionId(playerId, team.teamId, 'hot-seat', seasonKey),
          displayName: `${team.displayName} ${String(index)}`,
          teamId: team.teamId,
          age: 26,
          primaryPosition: position,
          playablePositions: [position],
          overall:
            index === 0 ? 90 - TEAM_IDS.indexOf(team.teamId as (typeof TEAM_IDS)[number]) : 76,
          seed: seedSchema.parse(seedFromString(`rumors:${playerId}`)),
          trajectorySeed: seedSchema.parse(seedFromString(`rumors-career:${playerId}`)),
          contract: {
            salaryDollars: 8_000_000,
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
  }
  const state = createHotSeatState({
    runId: 'hot-seat-rumors-test',
    runSeed: seedSchema.parse('0123456789abcdef0123456789abcdef'),
    nowIso: '2012-01-01T00:00:00.000Z',
    seasonYear,
    userTeamId: franchiseIdSchema.parse('thunder'),
    clockYears: 4,
    teams,
    players,
  });
  const userStar = state.players.find((player) => player.teamId === state.userTeamId);
  if (userStar !== undefined) userStar.starPatience = 52;
  state.injuryEvents.push({
    eventId: 'injury-1',
    seasonKey: state.seasonKey,
    seasonYear: state.seasonYear,
    dayOffset: 2,
    slot: 3,
    phase: 'regular',
    teamId: franchiseIdSchema.parse('lakers'),
    playerId: playerIdSchema.parse('player-lakers-0'),
    displayName: 'Fixture lakers 0',
    injuryLabel: 'right ankle sprain',
    gamesOut: 3,
  });
  if (options.withGames === true) {
    state.season.games.push({
      gameId: 'game-1',
      phase: 'regular',
      slot: 1,
      round: null,
      seriesId: null,
      gameOrdinal: null,
      dayOffset: 0,
      homeTeamId: franchiseIdSchema.parse('celtics'),
      awayTeamId: franchiseIdSchema.parse('thunder'),
      homePoints: 104,
      awayPoints: 98,
      overtimePeriods: 0,
    });
  }
  return state;
}

describe('wire rumor mill', () => {
  test('derives deterministic whispers from league state', () => {
    const state = buildState();
    const first = wireRumorsForState(state, 6);
    const second = wireRumorsForState(state, 6);
    expect(first).toEqual(second);
    expect(first).toHaveLength(6);
    expect(new Set(first.map((item) => item.id)).size).toBe(first.length);
    for (const item of first) {
      expect(item.text.length).toBeGreaterThan(20);
      expect(item.ageLabel.length).toBeGreaterThan(0);
    }
    expect(first.some((item) => item.tag === 'Medical')).toBe(true);
    expect(first.some((item) => item.tag === 'Draft buzz')).toBe(true);
    expect(first.some((item) => item.tag === 'Rumor')).toBe(true);
    expect(first.some((item) => item.text.includes('Fixture lakers 0'))).toBe(true);
  });

  test('respects the requested limit and still fills quiet early seasons', () => {
    const state = buildState();
    expect(wireRumorsForState(state, 3)).toHaveLength(3);
    expect(wireRumorsForState(state, 8)).toHaveLength(8);
    expect(state.season.games).toHaveLength(0);
    expect(wireRumorsForState(state, 5)).toHaveLength(5);
  });

  test('leads with confirmed league deals before generated rumors', () => {
    const state = buildState();
    state.leagueTransactions.push({
      transactionId: 'deal-1',
      seasonKey: state.seasonKey,
      slot: 12,
      kind: 'ai-trade',
      teamAId: franchiseIdSchema.parse('celtics'),
      teamAName: 'Fixture celtics',
      teamBId: franchiseIdSchema.parse('heat'),
      teamBName: 'Fixture heat',
      teamAOutgoingPlayerNames: ['Fixture celtics 1'],
      teamAOutgoingAssetLabels: [],
      teamBOutgoingPlayerNames: ['Fixture heat 1'],
      teamBOutgoingAssetLabels: [],
      teamCId: null,
      teamCName: null,
      teamCOutgoingPlayerNames: [],
      teamCOutgoingAssetLabels: [],
      teamANetGain: 1.5,
      teamBNetGain: -1.5,
      teamCNetGain: null,
      summary: 'Fixture celtics acquire Fixture heat 1 for Fixture celtics 1.',
    });
    const items = wireLeagueRumors(state, 7);
    expect(items).toHaveLength(7);
    expect(items[0]?.tag).toBe('League deal');
    expect(items[0]?.text).toContain('Fixture heat 1');
    expect(items[0]?.ageLabel).toBe('Confirmed');
    expect(items.some((item) => item.tag === 'Rumor')).toBe(true);
  });

  test('uses standings once games are on the board', () => {
    const state = buildState({ withGames: true });
    const items = wireRumorsForState(state, 6);
    expect(items.some((item) => item.text.includes('(1-0)'))).toBe(true);
    expect(items.some((item) => item.text.includes('(0-1)'))).toBe(true);
  });
});
