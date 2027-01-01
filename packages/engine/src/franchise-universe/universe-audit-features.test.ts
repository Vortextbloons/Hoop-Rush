import { describe, expect, test } from 'bun:test';
import {
  franchiseIdSchema,
  playerIdSchema,
  playerVersionId,
  seasonKeySchema,
  seedFromString,
  seedSchema,
  universeStateSchema,
  type Seed,
  type UniversePlayer,
  type UniverseState,
} from '@hoop-rush/data-contracts';
import { DEFAULT_ERA_SIM_PROFILE } from '@hoop-rush/test-fixtures';
import { createEngineContext } from '../sim/kernel.ts';
import {
  advanceUniverseRegular,
  createUniverseBaseState,
  createSyntheticUniversePlayer,
  createUniverseRuntimeDriver,
  runProactiveAiTrades,
  shoppingListForTeam,
  consecutiveFirstRoundExits,
  syncUniverseCoaching,
  toTradeLeagueIndex,
  UNIVERSE_GAME_PLAN_SCHEMES,
  type UniverseInitialTeam,
} from './index.ts';
import { shopTradePlayer } from '../trade/finder.ts';
import { _executeAiTrade } from './ai-gm-support.ts';
import { _persistRolePromise } from './offseason-session-support.ts';
import { universeAvailableRosterForProfile } from './systems/coaching.ts';
import { seasonKeyForYear } from './util.ts';

const RUN_SEED: Seed = seedSchema.parse('0123456789abcdef0123456789abcdef');
const NOW = '2026-01-01T00:00:00.000Z';

function testSeed(label: string): Seed {
  return seedSchema.parse(seedFromString(`audit-features:${label}`));
}

function buildLeague(): UniverseState {
  const teams: UniverseInitialTeam[] = Array.from({ length: 6 }, (_, i) => ({
    teamId: franchiseIdSchema.parse(`team-0${String(i)}`),
    displayName: `Team ${String(i)}`,
    abbreviation: `T${String(i)}`,
    conference: i < 3 ? ('east' as const) : ('west' as const),
  }));
  const players: UniversePlayer[] = [];
  const positions = ['PG', 'SG', 'SF', 'PF', 'C'] as const;
  for (const [teamIndex, team] of teams.entries()) {
    for (let p = 0; p < 10; p += 1) {
      const playerId = playerIdSchema.parse(`player-${team.teamId}-${String(p)}`);
      const primary = positions[p % positions.length] ?? 'SF';
      const overall = 68 + ((p * 7 + teamIndex * 3) % 20);
      players.push(
        createSyntheticUniversePlayer({
          playerId,
          playerVersionId: playerVersionId(playerId, team.teamId, 'universe', '2026-27'),
          displayName: `Team ${String(teamIndex)} Player ${String(p)}`,
          teamId: team.teamId,
          age: 22 + ((p + teamIndex) % 11),
          primaryPosition: primary,
          playablePositions: [primary],
          overall,
          seed: testSeed(`profile:${playerId}`),
          trajectorySeed: testSeed(`career:${playerId}`),
          contract: {
            salaryDollars: 3_000_000 + overall * 100_000,
            yearsRemaining: 1 + ((p + teamIndex) % 4),
            optionType: 'none',
            rookieScale: false,
            birdRights: p % 2 === 0,
            signedSeasonKey: seasonKeySchema.parse('2026-27'),
          },
          isRookie: false,
          draftYear: null,
        }),
      );
    }
  }
  return createUniverseBaseState({
    runId: 'audit-features-test',
    runSeed: RUN_SEED,
    nowIso: NOW,
    seasonYear: 2026,
    userTeamId: teams[0]!.teamId,
    teams,
    players,
  });
}

function shopAiProposal(state: UniverseState, touchingUser: boolean) {
  const index = toTradeLeagueIndex(state);
  const aiPlayers = [...state.players]
    .filter((player) => player.teamId !== state.userTeamId)
    .sort((a, b) => b.summaryRatings.overallRating - a.summaryRatings.overallRating);
  for (const candidate of aiPlayers) {
    let offers: ReturnType<typeof shopTradePlayer> = [];
    try {
      offers = shopTradePlayer(index, candidate.teamId, candidate.playerId, { maxOffers: 3 });
    } catch {
      continue;
    }
    for (const offer of offers) {
      const touchesUser = offer.proposal.sides.some((side) => side.teamId === state.userTeamId);
      if (touchesUser !== touchingUser) continue;
      // The rumor close runs the full AI gate stack; only return a
      // framework that actually passes it (validated on a clone).
      if (!touchingUser) {
        const clone = structuredClone(state);
        if (!_executeAiTrade(clone, offer.proposal, 20, 'test')) continue;
      }
      return { candidate, proposal: offer.proposal, partnerTeamId: offer.partnerTeamId };
    }
  }
  return null;
}

function insertDueRumor(state: UniverseState, found: NonNullable<ReturnType<typeof shopAiProposal>>, confidence: number) {
  const sellerSide = found.proposal.sides[0]!;
  const rumor = {
    rumorId: `rumor-test-${found.candidate.playerId}-${String(confidence)}`,
    seasonKey: state.seasonKey,
    marketWindow: 'quiet-early' as const,
    kind: 'quiet-feeler' as const,
    status: 'open' as string,
    slot: 20,
    resolveSlot: 20,
    playerId: found.candidate.playerId,
    playerName: found.candidate.displayName,
    teamId: sellerSide.teamId,
    teamName: state.teams.find((team) => team.teamId === sellerSide.teamId)?.displayName ?? sellerSide.teamId,
    partnerTeamId: found.partnerTeamId,
    partnerTeamName: state.teams.find((team) => team.teamId === found.partnerTeamId)?.displayName ?? found.partnerTeamId,
    thirdTeamId: null,
    thirdTeamName: null,
    headline: 'Test rumor',
    detail: 'Test framework.',
    confidence,
    proposal: found.proposal,
  };
  state.tradeRumors = [...state.tradeRumors, rumor as never];
  return rumor;
}

describe('audit §2.2 quick-sim offer snapshot', () => {
  test('an offer created by the living afterSlot market pauses the batch', () => {
    const state = buildLeague();
    const experiment = {
      afterSlot(current: UniverseState, slot: number) {
        current.incomingTradeOffers = [
          ...current.incomingTradeOffers,
          {
            offerId: `offer-slot-${String(slot)}`,
            seasonKey: current.seasonKey,
            partnerTeamId: 'team-01',
            partnerTeamName: 'Team 1',
            proposal: { sides: [] },
            status: 'pending',
            marketWindow: 'quiet-early',
            createdSlot: slot,
            expiresSlot: slot + 3,
            resolvedSlot: null,
            edited: false,
            userNetGain: 0,
            partnerNetGain: 0,
          } as never,
        ];
      },
    };
    const result = advanceUniverseRegular(state, 3, DEFAULT_ERA_SIM_PROFILE, createEngineContext(), {
      pauseForNewOffers: true,
      experiment: experiment as never,
    });
    expect(result.simulatedSlots).toBe(1);
    expect(result.pausedForNewOffers).toBe(true);
  });
});

describe('audit §2.1 rumors develop into trades', () => {
  test('a due framework with full confidence closes through the living path and records career memory', () => {
    const state = buildLeague();
    const found = shopAiProposal(state, false);
    expect(found).not.toBeNull();
    const rumor = insertDueRumor(state, found!, 100);
    const result = runProactiveAiTrades(state, 20, { onlyOffers: true, rumorsOnly: true });
    expect(result.tradesExecuted >= 1).toBe(true);
    expect(rumor.status).toBe('executed');
    expect(state.leagueTransactions.length > 0).toBe(true);
    const movedPlayer = state.players.find((player) => player.careerEvents?.some((event) => event.kind === 'traded'));
    expect(movedPlayer).toBeDefined();
    // Career memory survives the save schema round-trip.
    const reparsed = universeStateSchema.parse(JSON.parse(JSON.stringify(state)) as unknown);
    expect((reparsed.players.find((player) => player.playerId === movedPlayer!.playerId)?.careerEvents?.length ?? 0) > 0).toBe(true);
  });

  test('a due framework with no confidence collapses and is marked fizzled', () => {
    const state = buildLeague();
    const found = shopAiProposal(state, false);
    expect(found).not.toBeNull();
    const rumor = insertDueRumor(state, found!, 0);
    const tradesBefore = state.leagueTransactions.length;
    runProactiveAiTrades(state, 20, { onlyOffers: true, rumorsOnly: true });
    expect(rumor.status).toBe('fizzled');
    expect(rumor.detail).toContain('collapsed');
    expect(state.leagueTransactions.length).toBe(tradesBefore);
  });

  test('a framework touching the user franchise never executes from a rumor', () => {
    const state = buildLeague();
    const found = shopAiProposal(state, true);
    if (found === null) return; // shop produced no user-touching package in this seed
    const rumor = insertDueRumor(state, found, 100);
    const tradesBefore = state.leagueTransactions.length;
    runProactiveAiTrades(state, 20, { onlyOffers: true, rumorsOnly: true });
    expect(rumor.status).toBe('fizzled');
    expect(state.leagueTransactions.length).toBe(tradesBefore);
  });
});

describe('audit §2.6 role promise lifecycle', () => {
  test('_persistRolePromise stamps a three-season window', () => {
    const state = buildLeague();
    const playerId = 'player-team-00-0';
    _persistRolePromise(state, playerId, { teamId: state.userTeamId, role: 'star', minutes: 34 });
    expect(state.rolePromises?.[playerId]).toEqual({
      teamId: state.userTeamId,
      role: 'star',
      minutes: 34,
      madeSeasonYear: 2026,
      expiresSeasonYear: 2028,
    });
  });

  test('sync concludes a lapsed promise with a story and career event, exactly once', () => {
    const state = buildLeague();
    const player = state.players.find((entry) => entry.playerId === 'player-team-00-0')!;
    state.rolePromises = {
      [player.playerId]: { teamId: state.userTeamId, role: 'starter', minutes: 30, madeSeasonYear: 2023, expiresSeasonYear: 2025 },
    };
    syncUniverseCoaching(state);
    expect(state.rolePromises?.[player.playerId]).toBeUndefined();
    expect(state.leagueStories.some((story) => story.kind === 'role-promise')).toBe(true);
    expect(player.careerEvents?.some((event) => event.kind.startsWith('promise-'))).toBe(true);
    const storiesAfterFirst = state.leagueStories.length;
    syncUniverseCoaching(state);
    expect(state.leagueStories.length).toBe(storiesAfterFirst);
  });

  test('a live promise survives sync untouched', () => {
    const state = buildLeague();
    const playerId = 'player-team-00-1';
    state.rolePromises = {
      [playerId]: { teamId: state.userTeamId, role: 'rotation', minutes: 16, madeSeasonYear: 2026, expiresSeasonYear: 2028 },
    };
    syncUniverseCoaching(state);
    expect(state.rolePromises?.[playerId]?.role).toBe('rotation');
  });
});

describe('audit §2.4 opponent prep availability', () => {
  test('injured and resting players leave the prep profile; empty availability falls back', () => {
    const state = buildLeague();
    const teamId = 'team-01';
    const roster = state.players.filter((player) => player.teamId === teamId);
    const [first, second] = roster as [UniversePlayer, UniversePlayer, ...UniversePlayer[]];
    const healthPlayers: Record<string, { injuryGamesRemaining?: number; restUntilDay?: number | null }> = {
      [first.playerId]: { injuryGamesRemaining: 15 },
      [second.playerId]: { injuryGamesRemaining: 0, restUntilDay: 10 },
    };
    state.season.health[teamId] = { teamId: franchiseIdSchema.parse(teamId), trainingLoad: 20, players: healthPlayers } as never;
    const available = universeAvailableRosterForProfile(state, teamId, roster, 10);
    expect(available.some((player) => player.playerId === first.playerId)).toBe(false);
    expect(available.some((player) => player.playerId === second.playerId)).toBe(false);
    expect(available.length).toBe(roster.length - 2);

    for (const player of roster) {
      const entry = healthPlayers[player.playerId] ?? {};
      entry.injuryGamesRemaining = 9;
      healthPlayers[player.playerId] = entry;
    }
    expect(universeAvailableRosterForProfile(state, teamId, roster, 10)).toHaveLength(roster.length);
  });
});

describe('audit §3.1/§3.3 shopping lists and organizational memory', () => {
  test('a team with no playable point guard shops for a ballhandler', () => {
    const state = buildLeague();
    const teamId = 'team-01' as const;
    for (const player of state.players) {
      if (player.teamId !== teamId) continue;
      if (player.positions.primary === 'PG' || player.positions.playable.includes('PG')) {
        player.positions = {
          ...player.positions,
          primary: 'SG',
          playable: player.positions.playable.filter((pos) => pos !== 'PG').concat('SG') as never,
        };
      }
    }
    const list = shoppingListForTeam(state, teamId);
    expect(list.needs).toContain('ballhandler');
    expect(list.labels.join(' ')).toContain('ballhandler');
  });

  test('consecutive first-round exits read from archived series', () => {
    const state = buildLeague();
    const losingArchive = (seasonYear: number) =>
      ({
        seasonKey: seasonKeyForYear(seasonYear),
        seasonYear,
        playoffs: {
          series: [
            {
              seriesId: `s-${String(seasonYear)}`,
              round: 1,
              highTeamId: 'team-01',
              lowTeamId: 'team-02',
              games: Array.from({ length: 4 }, (_, i) => ({
                gameId: `g-${String(seasonYear)}-${String(i)}`,
                gameOrdinal: i + 1,
                homeTeamId: 'team-02',
                awayTeamId: 'team-01',
                dayOffset: i,
                homePoints: 110,
                awayPoints: 100,
                winnerTeamId: 'team-02',
              })),
            },
          ],
        },
      }) as never;
    state.history = [losingArchive(2024), losingArchive(2025)];
    expect(consecutiveFirstRoundExits(state, 'team-01')).toBe(2);
    expect(consecutiveFirstRoundExits(state, 'team-02')).toBe(0);
  });
});

describe('audit §2.3 coaching notes on user summaries', () => {
  test('a user game with an installed plan records coach corner notes', () => {
    const state = buildLeague();
    const scheme = UNIVERSE_GAME_PLAN_SCHEMES[0];
    if (scheme !== undefined) state.coaching = { ...state.coaching, schemeId: scheme };
    const experiment = createUniverseRuntimeDriver(state);
    const result = advanceUniverseRegular(state, 1, DEFAULT_ERA_SIM_PROFILE, createEngineContext(), { record: true, experiment });
    expect(result.gamesSimulated).toBeGreaterThan(0);
    const userGame = state.season.games.find((game) => game.homeTeamId === state.userTeamId || game.awayTeamId === state.userTeamId);
    expect(userGame).toBeDefined();
    expect(userGame?.coachingNotes?.length ?? 0).toBeGreaterThan(0);
    expect(userGame?.coachingNotes?.some((note) => note.headline.includes('prep'))).toBe(true);
    const reparsed = universeStateSchema.parse(JSON.parse(JSON.stringify(state)) as unknown);
    expect(reparsed.season.games.find((game) => game.gameId === userGame!.gameId)?.coachingNotes?.length).toBeGreaterThan(0);
  });
});
