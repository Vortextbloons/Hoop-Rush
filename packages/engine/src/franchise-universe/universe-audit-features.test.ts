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
  createUniverseFranchiseAiDriver,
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
import { advanceUniverseNextSeason } from './phases/next-season.ts';
import { playoffPictureForRows } from './pause-conditions.ts';
import { proposalKey } from './ai/role-evaluation.ts';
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

function shopAiProposals(state: UniverseState, touchingUser: boolean, limit: number) {
  const aiPlayers = [...state.players]
    .filter((player) => player.teamId !== state.userTeamId)
    .sort((a, b) => b.summaryRatings.overallRating - a.summaryRatings.overallRating);
  const foundList: Array<{
    candidate: UniversePlayer;
    proposal: ReturnType<typeof shopTradePlayer>[number]['proposal'];
    partnerTeamId: string;
  }> = [];
  let validationState = state;
  const seenCandidates = new Set<string>();
  for (const originalCandidate of aiPlayers) {
    if (foundList.length >= limit) break;
    if (seenCandidates.has(originalCandidate.playerId)) continue;
    // Re-shop from the evolving validation state each round: offers from
    // the original index go stale once an accepted framework moves players.
    const candidate = validationState.players.find((player) => player.playerId === originalCandidate.playerId) ?? originalCandidate;
    if ((candidate.teamId as string) === (state.userTeamId as string)) continue;
    const index = toTradeLeagueIndex(validationState);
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
      // framework that actually passes it. Validation runs against an
      // evolving clone (accepted frameworks applied in order) so the
      // returned set is mutually executable in sequence — independent
      // clones can return overlapping frameworks whose later closes go
      // stale once an earlier close moves the shared player.
      if (!touchingUser) {
        const clone = structuredClone(validationState);
        if (!_executeAiTrade(clone, offer.proposal, 20, 'test')) continue;
        validationState = clone;
      }
      seenCandidates.add(candidate.playerId);
      foundList.push({ candidate, proposal: offer.proposal, partnerTeamId: offer.partnerTeamId });
      break;
    }
  }
  return foundList;
}

function shopAiProposal(state: UniverseState, touchingUser: boolean) {
  return shopAiProposals(state, touchingUser, 1)[0] ?? null;
}

function insertDueRumor(state: UniverseState, found: NonNullable<ReturnType<typeof shopAiProposal>>, confidence: number, slot = 20) {
  const sellerSide = found.proposal.sides[0]!;
  const rumor = {
    rumorId: `rumor-test-${found.candidate.playerId}-${String(confidence)}-${String(slot)}-${String(state.tradeRumors.length)}`,
    seasonKey: state.seasonKey,
    marketWindow: 'quiet-early' as const,
    kind: 'quiet-feeler' as const,
    status: 'open' as string,
    slot,
    resolveSlot: slot,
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
    // player-team-00-2 carries a 3-year deal, so the window is uncapped.
    const playerId = 'player-team-00-2';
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

  test('an offseason signing window starts next season and honors contract length', () => {
    const state = buildLeague();
    state.phase = 'options-extensions-fa';
    const longPlayer = 'player-team-00-2'; // 3 years remaining
    _persistRolePromise(state, longPlayer, { teamId: state.userTeamId, role: 'starter', minutes: 30 });
    expect(state.rolePromises?.[longPlayer]?.madeSeasonYear).toBe(2027);
    expect(state.rolePromises?.[longPlayer]?.expiresSeasonYear).toBe(2029);

    const shortPlayer = 'player-team-00-0'; // 1 year remaining
    _persistRolePromise(state, shortPlayer, { teamId: state.userTeamId, role: 'rotation', minutes: 16 });
    expect(state.rolePromises?.[shortPlayer]?.madeSeasonYear).toBe(2027);
    expect(state.rolePromises?.[shortPlayer]?.expiresSeasonYear).toBe(2027);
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

describe('review #1 rumor trades share living AI accounting', () => {
  test('a rumor close consumes season/team/pair/proposal allowances and persists', () => {
    const state = buildLeague();
    const found = shopAiProposal(state, false)!;
    const rumor = insertDueRumor(state, found, 100, 15);
    const driver = createUniverseFranchiseAiDriver(state);
    driver.afterSlot?.(state, 15, 'regular');
    expect(rumor.status).toBe('executed');
    const snapshot = state.livingAi!;
    expect(snapshot.seasonTradeCount).toBeGreaterThanOrEqual(1);
    const sellerTeamId = found.proposal.sides[0]!.teamId;
    const buyerTeamId = found.proposal.sides[1]!.teamId;
    expect(snapshot.teamTradeCounts.find((entry) => entry.teamId === sellerTeamId)?.count).toBeGreaterThanOrEqual(1);
    expect(snapshot.teamTradeCounts.find((entry) => entry.teamId === buyerTeamId)?.count).toBeGreaterThanOrEqual(1);
    expect(snapshot.proposalKeys).toContain(proposalKey(found.proposal));
    expect(snapshot.tradePairs).toContain([sellerTeamId, buyerTeamId].sort().join('|'));
    // Save/reload preserves the accounting snapshot.
    const reparsed = universeStateSchema.parse(JSON.parse(JSON.stringify(state)) as unknown);
    expect(reparsed.livingAi?.seasonTradeCount).toBe(snapshot.seasonTradeCount);
  });

  test('a player acquired via a rumor close cannot be flipped by the next rumor', () => {
    const state = buildLeague();
    const found = shopAiProposal(state, false)!;
    const rumor = insertDueRumor(state, found, 100, 15);
    const driver = createUniverseFranchiseAiDriver(state);
    driver.afterSlot?.(state, 15, 'regular');
    expect(rumor.status).toBe('executed');
    const moved = state.players.find((player) => player.careerEvents?.some((event) => event.kind === 'traded'))!;
    const destTeamId = moved.teamId;
    // Build a framework that moves the just-acquired player onward.
    const indexNow = toTradeLeagueIndex(state);
    let flipProposal: ReturnType<typeof shopTradePlayer>[number]['proposal'] | null = null;
    try {
      const offers = shopTradePlayer(indexNow, destTeamId, moved.playerId, { maxOffers: 5 });
      flipProposal = offers.find((offer) => !offer.proposal.sides.some((side) => side.teamId === state.userTeamId))?.proposal ?? null;
    } catch {
      flipProposal = null;
    }
    expect(flipProposal).not.toBeNull();
    const flipRumor = insertDueRumor(
      state,
      { candidate: moved, proposal: flipProposal!, partnerTeamId: flipProposal!.sides[1]!.teamId },
      100,
      16,
    );
    driver.afterSlot?.(state, 16, 'regular');
    expect(flipRumor.status).toBe('open');
    expect(state.players.find((player) => player.playerId === moved.playerId)?.teamId).toBe(destTeamId);
  });

  test('deadline sweep resolves frameworks stranded past the close cap', () => {
    const state = buildLeague();
    const deadline = state.header.tradeDeadlineSlot;
    const proposals = shopAiProposals(state, false, 3);
    expect(proposals.length).toBeGreaterThanOrEqual(3);
    for (const found of proposals.slice(0, 3)) {
      insertDueRumor(state, found, 100, deadline);
    }
    runProactiveAiTrades(state, deadline, { onlyOffers: true, rumorsOnly: true });
    const seasonRumors = state.tradeRumors.filter((rumor) => rumor.seasonKey === state.seasonKey);
    expect(seasonRumors.some((rumor) => rumor.status === 'open')).toBe(false);
    expect(seasonRumors.filter((rumor) => rumor.status === 'executed').length).toBeLessThanOrEqual(2);
    expect(seasonRumors.some((rumor) => rumor.detail.includes('deadline'))).toBe(true);
  });
});

describe('review #4 promise outcomes survive season rollover', () => {
  function rolloverWithPromise(promiseMinutes: number, actualMpg: number): UniverseState {
    const state = buildLeague();
    const player = state.players.find((entry) => entry.playerId === 'player-team-00-0')!;
    state.rolePromises = {
      [player.playerId]: {
        teamId: state.userTeamId,
        role: 'starter',
        minutes: promiseMinutes,
        madeSeasonYear: 2024,
        expiresSeasonYear: 2026,
      },
    };
    state.season.playerStats.push({
      playerId: player.playerId,
      teamId: player.teamId,
      gamesPlayed: 60,
      starts: 60,
      seconds: Math.round(60 * 60 * actualMpg),
      points: 600,
      rebounds: 120,
      offRebounds: 30,
      assists: 90,
      steals: 20,
      blocks: 10,
      turnovers: 60,
      fouls: 80,
      fgm: 220,
      fga: 450,
      tpm: 40,
      tpa: 120,
      ftm: 120,
      fta: 150,
    } as never);
    advanceUniverseNextSeason(state);
    return state;
  }

  const findAfterRollover = (state: UniverseState) =>
    [...state.players, ...state.freeAgentPlayers].find((entry) => entry.playerId === 'player-team-00-0')!;

  test('a kept promise is recorded kept after the actual rollover', () => {
    const state = rolloverWithPromise(30, 34);
    const player = findAfterRollover(state);
    expect(state.rolePromises?.[player.playerId]).toBeUndefined();
    expect(player.careerEvents?.some((event) => event.kind === 'promise-kept')).toBe(true);
  });

  test('an unfulfilled promise is recorded broken after the actual rollover', () => {
    const state = rolloverWithPromise(30, 12);
    const player = findAfterRollover(state);
    expect(player.careerEvents?.some((event) => event.kind === 'promise-broken')).toBe(true);
  });
});

describe('review #6/#2 in-loop pause evaluation and clinch math', () => {
  test('the engine loop stops mid-chunk at the deadline-approach mark', () => {
    const state = buildLeague();
    state.season.completedRegularSlots = state.header.tradeDeadlineSlot - 5;
    const result = advanceUniverseRegular(state, 10, DEFAULT_ERA_SIM_PROFILE, createEngineContext(), {
      pausePolicy: { conditions: { 'deadline-approaching': true } },
    });
    expect(result.pauseHit?.id).toBe('deadline-approaching');
    expect(result.simulatedSlots).toBe(2);
  });

  test('an empty pause policy is deterministically identical to no policy', () => {
    const plain = buildLeague();
    const policed = buildLeague();
    advanceUniverseRegular(plain, 10, DEFAULT_ERA_SIM_PROFILE, createEngineContext());
    advanceUniverseRegular(policed, 10, DEFAULT_ERA_SIM_PROFILE, createEngineContext(), { pausePolicy: { conditions: {} } });
    expect(policed.season.completedRegularSlots).toBe(plain.season.completedRegularSlots);
    expect(policed.season.games).toEqual(plain.season.games);
  });

  test('season seed movement is not a clinch; mathematical bounds are', () => {
    const row = (teamId: string, wins: number, losses: number) => ({ teamId, wins, losses, gamesPlayed: wins + losses });
    // Early season: everyone can still finish anywhere.
    const early = [row('u', 5, 6), ...Array.from({ length: 14 }, (_, i) => row(`r${String(i)}`, 6, 5))];
    expect(playoffPictureForRows(early, 'u', 8, 82)).toBe('none');
    // Seven rivals can still catch a 45-win floor (max >= 45), the rest cannot: guaranteed top-8.
    const clinchRows = [
      row('u', 45, 25),
      ...Array.from({ length: 7 }, (_, i) => row(`r${String(i)}`, 40, 30)),
      ...Array.from({ length: 7 }, (_, i) => row(`w${String(i)}`, 20, 50)),
    ];
    expect(playoffPictureForRows(clinchRows, 'u', 8, 82)).toBe('clinched');
    // Eight rivals already own more wins than this team can reach (20 + 12 remaining).
    const elimRows = [
      row('u', 20, 50),
      ...Array.from({ length: 8 }, (_, i) => row(`r${String(i)}`, 35, 35)),
      ...Array.from({ length: 6 }, (_, i) => row(`w${String(i)}`, 10, 60)),
    ];
    expect(playoffPictureForRows(elimRows, 'u', 8, 82)).toBe('eliminated');
    // Straddling the cutoff with games left is neither.
    const bubble = [row('u', 30, 30), ...Array.from({ length: 14 }, (_, i) => row(`r${String(i)}`, 30, 30))];
    expect(playoffPictureForRows(bubble, 'u', 8, 82)).toBe('none');
  });
});
