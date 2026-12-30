import { describe, expect, test } from 'bun:test';
import {
  franchiseIdSchema,
  hotSeatStateSchema,
  playerIdSchema,
  playerVersionId,
  seedFromString,
  seedSchema,
  type HotSeatPlayer,
  type HotSeatState,
  type Seed,
  type TradeProposal,
} from '@hoop-rush/data-contracts';
import { patienceBandFor } from '../../offseason/index.ts';
import { playerTradeValue } from '../../trade/valuation.ts';
import {
  createHotSeatState,
  createSyntheticHotSeatPlayer,
  projectHotSeatStorySparks,
  seasonKeyForYear,
  type HotSeatInitialTeam,
} from './index.ts';
import { shopTradePlayer } from '../../trade/finder.ts';
import {
  hotSeatPartnerTradeAcceptance,
  hotSeatShopTradeAsset,
  hotSeatShopTradePlayer,
  hotSeatTeamTradeAcceptance,
} from './trade-tools.ts';
import {
  applyHotSeatStarPatience,
  buildHotSeatPatienceBoard,
  hotSeatPatienceAfterTeamMove,
  moderatedStarPatienceDelta,
  type StarPatienceModerationInput,
} from './patience.ts';
import { advanceHotSeatOffseason } from './phases/offseason.ts';
import { advanceHotSeatProgression } from './phases/progression.ts';
import { autoCompleteHotSeatOffseason, startHotSeatOffseason } from './offseason-session.ts';
import { toTradeLeagueIndex } from './projections.ts';

const RUN_SEED: Seed = seedSchema.parse('0123456789abcdef0123456789abcdef');
const NOW = '2026-01-01T00:00:00.000Z';
const TEAM_COUNT = 6;
const ROSTER_SIZE = 8;

function testSeed(label: string): Seed {
  return seedSchema.parse(seedFromString(`hot-seat-balance-test:${label}`));
}

function buildLeague(options: { readonly teamCount?: number } = {}): HotSeatState {
  const teamCount = options.teamCount ?? TEAM_COUNT;
  const seasonYear = 2026;
  const seasonKey = seasonKeyForYear(seasonYear);
  const teams: HotSeatInitialTeam[] = Array.from({ length: teamCount }, (_, teamIndex) => ({
    teamId: franchiseIdSchema.parse(`team-${String(teamIndex).padStart(2, '0')}`),
    displayName: `Team ${String(teamIndex)}`,
    abbreviation: `T${String(teamIndex)}`,
    conference: teamIndex < teamCount / 2 ? 'east' : 'west',
  }));
  const players: HotSeatPlayer[] = [];
  for (const team of teams) {
    for (let playerIndex = 0; playerIndex < ROSTER_SIZE; playerIndex += 1) {
      const playerId = playerIdSchema.parse(`player-${team.teamId}-${String(playerIndex)}`);
      const primaryPositions = ['PG', 'SG', 'SF', 'PF', 'C'] as const;
      const primary = primaryPositions[playerIndex % primaryPositions.length] ?? 'SF';
      const isUser = team.teamId === teams[0]?.teamId;
      const overall =
        isUser && playerIndex === 0
          ? 88
          : isUser && playerIndex === 1
            ? 84
            : isUser && playerIndex === 2
              ? 80
              : 66 + ((playerIndex + Number(team.teamId.slice(-1))) % 16);
      const age =
        isUser && playerIndex === 0
          ? 26
          : isUser && playerIndex === 1
            ? 27
            : 23 + (playerIndex % 8);
      players.push(
        createSyntheticHotSeatPlayer({
          playerId,
          playerVersionId: playerVersionId(playerId, team.teamId, 'hot-seat', seasonKey),
          displayName: `Team ${team.teamId.slice(-1)} Player ${String(playerIndex)}`,
          teamId: team.teamId,
          age,
          primaryPosition: primary,
          playablePositions: [primary],
          overall,
          seed: testSeed(`profile:${playerId}`),
          trajectorySeed: testSeed(`career:${playerId}`),
          contract: {
            salaryDollars: isUser && playerIndex === 0 ? 9_000_000 : 3_000_000 + overall * 100_000,
            yearsRemaining: isUser && playerIndex < 2 ? 1 : 1 + ((playerIndex + 1) % 4),
            optionType: isUser && playerIndex === 1 ? 'team' : 'none',
            rookieScale: false,
            birdRights: playerIndex % 2 === 0,
            signedSeasonKey: seasonKey,
          },
          isRookie: false,
          draftYear: null,
        }),
      );
    }
  }
  return createHotSeatState({
    runId: 'hot-seat-balance-test',
    runSeed: RUN_SEED,
    nowIso: NOW,
    seasonYear,
    userTeamId: teams[0]?.teamId ?? franchiseIdSchema.parse('team-00'),
    teams,
    players,
  });
}

function synthesizeSeason(state: HotSeatState, wins: number): void {
  const userTeamId = state.userTeamId;
  const opponent = state.teams.find((team) => team.teamId !== userTeamId)?.teamId;
  if (opponent === undefined) throw new Error('missing opponent');
  const games = [];
  for (let slot = 1; slot <= 82; slot += 1) {
    const userHome = slot % 2 === 0;
    const userWon = slot <= wins;
    const userPoints = userWon ? 108 : 98;
    const oppPoints = userWon ? 98 : 108;
    games.push({
      gameId: `synth-${state.seasonKey}-${String(slot)}`,
      phase: 'regular' as const,
      slot,
      round: null,
      seriesId: null,
      gameOrdinal: null,
      dayOffset: slot,
      homeTeamId: userHome ? userTeamId : opponent,
      awayTeamId: userHome ? opponent : userTeamId,
      homePoints: userHome ? userPoints : oppPoints,
      awayPoints: userHome ? oppPoints : userPoints,
      overtimePeriods: 0,
    });
  }
  state.season.completedRegularSlots = 82;
  state.season.games = games;
  state.playoffs = { totalRounds: 2, series: [], championTeamId: null, userFinish: 'missed' };
}

function moderationInput(
  overrides: Partial<StarPatienceModerationInput>,
): StarPatienceModerationInput {
  return {
    previousPatience: 70,
    winDelta: 0,
    playoffDelta: 0,
    roleDelta: 0,
    contractDelta: 0,
    totalDelta: 0,
    winPct: 0.5,
    playoffResult: 'first-round',
    contractYearsRemaining: 3,
    salaryRatio: 1,
    actualMinutesPerGame: null,
    ...overrides,
  };
}

/** Replicates the shared formula's per-season components for a timeline check. */
function sharedSeasonComponents(input: {
  readonly wins: number;
  readonly contractYearsRemaining: number;
}): Pick<
  StarPatienceModerationInput,
  'winDelta' | 'playoffDelta' | 'roleDelta' | 'contractDelta' | 'totalDelta' | 'winPct'
> {
  const winPct = input.wins / 82;
  const winDelta = Math.round(Math.max(-28, Math.min(22, (winPct - 0.5) * 90)) * 10) / 10;
  const playoffDelta = -9;
  const roleDelta = 0;
  let contractDelta = 0;
  if (input.contractYearsRemaining >= 3) contractDelta += 3;
  else if (input.contractYearsRemaining === 1) contractDelta -= 5;
  contractDelta = Math.max(-9, Math.min(5, contractDelta));
  return {
    winDelta,
    playoffDelta,
    roleDelta,
    contractDelta,
    totalDelta: Math.round((winDelta + playoffDelta + roleDelta + contractDelta) * 10) / 10,
    winPct,
  };
}

describe('moderated star patience delta', () => {
  test('dampens near-.500 losing drag so a mediocre-team star is not in demand by year 4', () => {
    let patience = 70;
    const contracts = [3, 2, 1, 3];
    for (const years of contracts) {
      const components = sharedSeasonComponents({ wins: 35, contractYearsRemaining: years });
      const delta = moderatedStarPatienceDelta(
        moderationInput({
          ...components,
          previousPatience: patience,
          playoffResult: 'missed-playoffs',
          contractYearsRemaining: years,
        }),
      );
      patience = Math.max(0, Math.min(100, Math.round(patience + delta)));
    }
    expect(patience).toBeGreaterThan(25);
    expect(patienceBandFor(patience)).not.toBe('trade-demand');
  });

  test('preserves a genuine trade demand on a prolonged losing treadmill', () => {
    let patience = 70;
    const contracts = [3, 2, 1, 1];
    for (const years of contracts) {
      const components = sharedSeasonComponents({ wins: 28, contractYearsRemaining: years });
      const delta = moderatedStarPatienceDelta(
        moderationInput({
          ...components,
          previousPatience: patience,
          playoffResult: 'missed-playoffs',
          contractYearsRemaining: years,
        }),
      );
      patience = Math.max(0, Math.min(100, Math.round(patience + delta)));
    }
    expect(patienceBandFor(patience)).toBe('trade-demand');
  });

  test('halves a stacked-role penalty when winning or playing starter minutes', () => {
    const losing = moderationInput({
      winDelta: -6.6,
      playoffDelta: -9,
      roleDelta: -10,
      contractDelta: 3,
      totalDelta: -22.6,
      winPct: 35 / 82,
      playoffResult: 'missed-playoffs',
    });
    const winning = moderationInput({
      ...losing,
      winDelta: 15.4,
      playoffDelta: 3,
      totalDelta: 2.4,
      winPct: 55 / 82,
      playoffResult: 'second-round',
    });
    const winningDelta = moderatedStarPatienceDelta(winning);
    const losingWithMinutes = moderatedStarPatienceDelta(
      moderationInput({ ...losing, actualMinutesPerGame: 34 }),
    );
    const losingBenched = moderatedStarPatienceDelta(losing);
    expect(winningDelta).toBeGreaterThan(2.4);
    expect(losingWithMinutes).toBeGreaterThan(losingBenched);
  });

  test('caps one-season declines and boosts recovery for a disgruntled star now winning', () => {
    const capped = moderatedStarPatienceDelta(
      moderationInput({
        winDelta: 0,
        playoffDelta: -1,
        roleDelta: -24,
        contractDelta: -9,
        totalDelta: -34,
        winPct: 0.55,
        playoffResult: 'first-round',
        contractYearsRemaining: 1,
        salaryRatio: 1,
      }),
    );
    expect(capped).toBeGreaterThanOrEqual(-10);

    const recovery = moderatedStarPatienceDelta(
      moderationInput({
        previousPatience: 20,
        winDelta: 18.6,
        playoffDelta: 6,
        roleDelta: 0,
        contractDelta: 3,
        totalDelta: 27.6,
        winPct: 58 / 82,
        playoffResult: 'conference-finals',
      }),
    );
    expect(recovery).toBeGreaterThan(27.6);
    expect(hotSeatPatienceAfterTeamMove(10)).toBe(40);
    expect(hotSeatPatienceAfterTeamMove(90)).toBe(80);
  });
});

describe('hot seat patience application', () => {
  test('moderates a 35-win missed-playoffs season for the user star', () => {
    const state = buildLeague();
    synthesizeSeason(state, 35);
    const star = state.players.find(
      (player) => player.teamId === state.userTeamId && player.summaryRatings.overallRating >= 85,
    );
    if (star === undefined) throw new Error('missing user star');
    star.starPatience = 70;
    const result = applyHotSeatStarPatience(state);
    const update = result.updates.find((entry) => entry.playerId === star.playerId);
    expect(update?.patience).toBe(57);
    expect(update?.band).toBe('restless');
    expect(star.starPatience).toBe(57);
    expect(buildHotSeatPatienceBoard(state).players.some((p) => p.playerId === star.playerId)).toBe(
      true,
    );
    expect(hotSeatStateSchema.parse(state)).toEqual(state);
  });

  test('auto offseason stores the same moderated patience as the interactive session', () => {
    const interactive = buildLeague();
    synthesizeSeason(interactive, 35);
    interactive.phase = 'options-extensions-fa';
    const auto = structuredClone(interactive);

    startHotSeatOffseason(interactive);
    advanceHotSeatOffseason(auto);

    const interactivePatience = new Map(
      interactive.players.map((player) => [player.playerId, player.starPatience]),
    );
    for (const player of auto.players) {
      const before = interactivePatience.get(player.playerId);
      // Players who signed with a new team get move recovery on both paths;
      // retained players must match exactly.
      if (
        before !== undefined &&
        player.teamId === interactive.players.find((p) => p.playerId === player.playerId)?.teamId
      ) {
        expect(player.starPatience).toBe(before);
      }
    }
    expect(auto.offseason?.completed).toBe(true);
    expect(hotSeatStateSchema.parse(auto)).toEqual(auto);
  });

  test('delegation after partial manual play does not apply patience a second time', () => {
    const state = buildLeague();
    synthesizeSeason(state, 35);
    state.phase = 'options-extensions-fa';
    const session = startHotSeatOffseason(state);
    const afterStart = new Map(
      state.players.map((player) => [player.playerId, player.starPatience]),
    );
    const teamAfterStart = new Map(state.players.map((player) => [player.playerId, player.teamId]));

    // Re-entering start returns the live session without re-applying patience.
    expect(startHotSeatOffseason(state)).toBe(session);
    for (const player of state.players) {
      const expectedPatience = afterStart.get(player.playerId);
      if (expectedPatience === undefined) throw new Error('missing recorded patience');
      expect(player.starPatience).toBe(expectedPatience);
    }

    // Delegate the remainder of the session after partial manual play.
    autoCompleteHotSeatOffseason(state);
    expect(state.offseason?.completed).toBe(true);
    for (const player of state.players) {
      if (player.teamId === teamAfterStart.get(player.playerId)) {
        const expectedPatience = afterStart.get(player.playerId);
        if (expectedPatience === undefined) throw new Error('missing recorded patience');
        expect(player.starPatience).toBe(expectedPatience);
      }
    }
    expect(hotSeatStateSchema.parse(state)).toEqual(state);
  });
});

describe('hot seat partner acceptance helper', () => {
  test('flags a young franchise player swapped for a prime-age star at a steep discount', () => {
    const state = buildLeague();
    const teamA = state.teams.find((team) => team.teamId === 'team-01');
    const teamB = state.teams.find((team) => team.teamId === 'team-02');
    if (teamA === undefined || teamB === undefined) throw new Error('missing teams');
    teamA.gmPersonality = 'balanced';
    teamB.gmPersonality = 'balanced';
    const young = state.players.find((player) => player.teamId === teamA.teamId);
    const prime = state.players.find((player) => player.teamId === teamB.teamId);
    if (young === undefined || prime === undefined) throw new Error('missing players');
    young.age = 21;
    young.summaryRatings = { ...young.summaryRatings, overallRating: 88 };
    young.contract = {
      ...young.contract,
      salaryDollars: 8_000_000,
      yearsRemaining: 2,
      rookieScale: true,
      optionType: 'team',
    };
    prime.age = 25;
    prime.summaryRatings = { ...prime.summaryRatings, overallRating: 89 };
    prime.contract = {
      ...prime.contract,
      salaryDollars: 43_000_000,
      yearsRemaining: 3,
      rookieScale: false,
      optionType: 'none',
    };
    const index = toTradeLeagueIndex(state);
    const youngValue = playerTradeValue(index, young.playerId, teamA.teamId);
    const primeValue = playerTradeValue(index, prime.playerId, teamA.teamId);
    expect(primeValue).toBeLessThan(youngValue * 0.75);
    const proposal: TradeProposal = {
      sides: [
        { teamId: teamA.teamId, playerIds: [young.playerId], assetIds: [] },
        { teamId: teamB.teamId, playerIds: [prime.playerId], assetIds: [] },
      ],
    };
    const acceptance = hotSeatTeamTradeAcceptance(state, proposal, teamA.teamId);
    expect(acceptance).not.toBeNull();
    expect(acceptance?.youngCoreBlocked).toBe(true);
  });

  test('allows a balanced swap of equivalent veterans', () => {
    const state = buildLeague();
    const teamA = state.teams.find((team) => team.teamId === 'team-01');
    const teamB = state.teams.find((team) => team.teamId === 'team-02');
    if (teamA === undefined || teamB === undefined) throw new Error('missing teams');
    teamA.gmPersonality = 'balanced';
    teamB.gmPersonality = 'balanced';
    const first = state.players.find((player) => player.teamId === teamA.teamId);
    const second = state.players.find((player) => player.teamId === teamB.teamId);
    if (first === undefined || second === undefined) throw new Error('missing players');
    for (const player of [first, second]) {
      player.age = 28;
      player.summaryRatings = { ...player.summaryRatings, overallRating: 80 };
      player.contract = {
        ...player.contract,
        salaryDollars: 20_000_000,
        yearsRemaining: 2,
        rookieScale: false,
        optionType: 'none',
        birdRights: false,
      };
    }
    const proposal: TradeProposal = {
      sides: [
        { teamId: teamA.teamId, playerIds: [first.playerId], assetIds: [] },
        { teamId: teamB.teamId, playerIds: [second.playerId], assetIds: [] },
      ],
    };
    for (const teamId of [teamA.teamId, teamB.teamId]) {
      const acceptance = hotSeatTeamTradeAcceptance(state, proposal, teamId);
      expect(acceptance?.accepted).toBe(true);
      expect(acceptance?.fleecing).toBe(false);
      expect(acceptance?.youngCoreBlocked).toBe(false);
    }
  });

  test('handles a negative-value outgoing package at the gain-ratio boundary', () => {
    const state = buildLeague();
    const userTeamId = state.userTeamId;
    const partner = state.teams.find((team) => team.teamId === 'team-01');
    if (partner === undefined) throw new Error('missing partner');
    const overpaid = state.players.find((player) => player.teamId === userTeamId);
    if (overpaid === undefined) throw new Error('missing user player');
    overpaid.age = 34;
    overpaid.summaryRatings = { ...overpaid.summaryRatings, overallRating: 60 };
    overpaid.contract = {
      ...overpaid.contract,
      salaryDollars: 43_000_000,
      yearsRemaining: 4,
      rookieScale: false,
      optionType: 'none',
    };
    const asset = state.draftAssets.find(
      (entry) =>
        entry.ownerTeamId === partner.teamId &&
        entry.round === 2 &&
        entry.draftYear > state.seasonYear,
    );
    if (asset === undefined) throw new Error('missing partner second-round pick');
    const proposal: TradeProposal = {
      sides: [
        { teamId: userTeamId, playerIds: [overpaid.playerId], assetIds: [] },
        { teamId: partner.teamId, playerIds: [], assetIds: [asset.pickId] },
      ],
    };
    const acceptance = hotSeatTeamTradeAcceptance(state, proposal, userTeamId);
    expect(acceptance).not.toBeNull();
    expect(acceptance?.outgoingRawValue).toBeLessThan(0);
    expect(acceptance?.gainRatio).toBeNull();
    expect(acceptance?.fleecing).toBe(false);
  });
});

describe('actual hot seat shopping safeguards', () => {
  test('player shopping filters fleecing returns the raw finder would offer', () => {
    const state = buildLeague();
    const partner = state.teams.find((team) => team.teamId === 'team-02');
    if (partner === undefined) throw new Error('missing partner');
    partner.gmPersonality = 'balanced';
    const fringe = state.players.find(
      (player) => player.teamId === state.userTeamId && player.summaryRatings.overallRating < 80,
    );
    if (fringe === undefined) throw new Error('missing fringe player');
    fringe.age = 25;
    fringe.summaryRatings = { ...fringe.summaryRatings, overallRating: 76 };
    fringe.contract = {
      ...fringe.contract,
      salaryDollars: 6_000_000,
      yearsRemaining: 2,
      rookieScale: false,
      optionType: 'none',
      birdRights: false,
    };
    const gasolLike = state.players.find((player) => player.teamId === partner.teamId);
    const koufosLike = state.players.find(
      (player) => player.teamId === partner.teamId && player.playerId !== gasolLike?.playerId,
    );
    if (gasolLike === undefined || koufosLike === undefined)
      throw new Error('missing partner players');
    gasolLike.age = 33;
    gasolLike.summaryRatings = { ...gasolLike.summaryRatings, overallRating: 84 };
    gasolLike.contract = {
      ...gasolLike.contract,
      salaryDollars: 43_000_000,
      yearsRemaining: 3,
      rookieScale: false,
      optionType: 'none',
    };
    koufosLike.age = 24;
    koufosLike.summaryRatings = { ...koufosLike.summaryRatings, overallRating: 72 };
    koufosLike.contract = {
      ...koufosLike.contract,
      salaryDollars: 3_000_000,
      yearsRemaining: 2,
      rookieScale: false,
      optionType: 'none',
    };
    const rawOffers = shopTradePlayer(
      toTradeLeagueIndex(state),
      state.userTeamId,
      fringe.playerId,
      {
        maxOffers: 5,
      },
    );
    const fleecingRaw = rawOffers.filter((offer) => {
      const userSide = hotSeatTeamTradeAcceptance(state, offer.proposal, state.userTeamId);
      return userSide?.fleecing === true;
    });
    const filtered = hotSeatShopTradePlayer(state, fringe.playerId, { maxOffers: 5 });
    for (const offer of filtered) {
      const userSide = hotSeatTeamTradeAcceptance(state, offer.proposal, state.userTeamId);
      const partnerSide = hotSeatPartnerTradeAcceptance(state, offer.proposal);
      expect(userSide?.fleecing).toBe(false);
      expect(partnerSide?.accepted).toBe(true);
      expect(partnerSide?.fleeced).toBe(false);
      expect(partnerSide?.youngCoreBlocked).toBe(false);
    }
    expect(fleecingRaw.length).toBeGreaterThan(0);
    const filteredIds = new Set(filtered.map((offer) => offer.offerId));
    for (const offer of fleecingRaw) {
      expect(filteredIds.has(offer.offerId)).toBe(false);
    }
  });

  test('pick shopping never presents a young-core dump to the user', () => {
    const state = buildLeague();
    const partner = state.teams.find((team) => team.teamId === 'team-02');
    if (partner === undefined) throw new Error('missing partner');
    const youngCore = state.players.find((player) => player.teamId === partner.teamId);
    if (youngCore === undefined) throw new Error('missing young core');
    youngCore.age = 21;
    youngCore.summaryRatings = { ...youngCore.summaryRatings, overallRating: 88 };
    youngCore.contract = {
      ...youngCore.contract,
      salaryDollars: 8_000_000,
      yearsRemaining: 2,
      rookieScale: true,
      optionType: 'team',
    };
    const userPick = state.draftAssets.find(
      (entry) =>
        entry.ownerTeamId === state.userTeamId &&
        entry.round === 1 &&
        entry.draftYear > state.seasonYear,
    );
    if (userPick === undefined) throw new Error('missing user first-round pick');
    const dumpProposal: TradeProposal = {
      sides: [
        { teamId: state.userTeamId, playerIds: [], assetIds: [userPick.pickId] },
        { teamId: partner.teamId, playerIds: [youngCore.playerId], assetIds: [] },
      ],
    };
    const partnerAcceptance = hotSeatPartnerTradeAcceptance(state, dumpProposal);
    expect(partnerAcceptance?.youngCoreBlocked).toBe(true);
    const offers = hotSeatShopTradeAsset(state, userPick.pickId, { maxOffers: 5 });
    for (const offer of offers) {
      const partnerSide = hotSeatPartnerTradeAcceptance(state, offer.proposal);
      expect(partnerSide?.youngCoreBlocked).toBe(false);
      expect(partnerSide?.fleeced).toBe(false);
    }
  });

  test('expanded pool shopping returns distinct plausible rivals across a wider league', () => {
    const state = buildLeague({ teamCount: 12 });
    const fringe = state.players.find(
      (player) => player.teamId === state.userTeamId && player.summaryRatings.overallRating < 80,
    );
    if (fringe === undefined) throw new Error('missing fringe player');
    fringe.age = 25;
    fringe.summaryRatings = { ...fringe.summaryRatings, overallRating: 76 };
    fringe.contract = {
      ...fringe.contract,
      salaryDollars: 6_000_000,
      yearsRemaining: 2,
      rookieScale: false,
      optionType: 'none',
      birdRights: false,
    };
    // Five partners carry the fleecing package profile; the remaining
    // partners keep ordinary rosters that should yield viable offers.
    const userTeam = state.teams.find((team) => team.teamId === state.userTeamId);
    if (userTeam !== undefined) userTeam.gmPersonality = 'win-now-desperate';
    for (const team of state.teams) {
      if (team.teamId === state.userTeamId) continue;
      team.gmPersonality = 'balanced';
    }
    const fleecingPartnerIds = ['team-01', 'team-02', 'team-03', 'team-04', 'team-05'];
    for (const teamId of fleecingPartnerIds) {
      const inflated = state.players.find((player) => player.teamId === teamId);
      const filler = state.players.find(
        (player) => player.teamId === teamId && player.playerId !== inflated?.playerId,
      );
      if (inflated === undefined || filler === undefined)
        throw new Error('missing partner players');
      inflated.age = 33;
      inflated.summaryRatings = { ...inflated.summaryRatings, overallRating: 84 };
      inflated.contract = {
        ...inflated.contract,
        salaryDollars: 43_000_000,
        yearsRemaining: 3,
        rookieScale: false,
        optionType: 'none',
      };
      filler.age = 24;
      filler.summaryRatings = { ...filler.summaryRatings, overallRating: 72 };
      filler.contract = {
        ...filler.contract,
        salaryDollars: 3_000_000,
        yearsRemaining: 2,
        rookieScale: false,
        optionType: 'none',
      };
    }
    const rawOffers = shopTradePlayer(
      toTradeLeagueIndex(state),
      state.userTeamId,
      fringe.playerId,
      {
        maxOffers: 5,
      },
    );
    const rawPartnerIds = new Set(rawOffers.map((offer) => offer.partnerTeamId));
    const offers = hotSeatShopTradePlayer(state, fringe.playerId, { maxOffers: 5 });
    const partnerIds = offers.map((offer) => offer.partnerTeamId);
    expect(new Set(partnerIds).size).toBe(partnerIds.length);
    expect(offers.length).toBeGreaterThan(0);
    for (const offer of offers) {
      const userSide = hotSeatTeamTradeAcceptance(state, offer.proposal, state.userTeamId);
      const partnerSide = hotSeatPartnerTradeAcceptance(state, offer.proposal);
      expect(userSide?.fleecing).toBe(false);
      expect(partnerSide?.accepted).toBe(true);
      expect(partnerSide?.fleeced).toBe(false);
      expect(partnerSide?.youngCoreBlocked).toBe(false);
    }
    // If the raw top five were filtered below the cap, expansion must have
    // reached at least one rival outside that truncated list.
    const rawViable = rawOffers.filter((offer) => {
      const userSide = hotSeatTeamTradeAcceptance(state, offer.proposal, state.userTeamId);
      const partnerSide = hotSeatPartnerTradeAcceptance(state, offer.proposal);
      if (userSide !== null && userSide.fleecing) return false;
      if (partnerSide === null) return false;
      return partnerSide.accepted && !partnerSide.fleeced && !partnerSide.youngCoreBlocked;
    });
    if (rawViable.length < 5) {
      expect(partnerIds.some((partnerId) => !rawPartnerIds.has(partnerId))).toBe(true);
    }
  });
});

describe('progression retirements', () => {
  test('defers retirement for an elite starter with a stable peak', () => {
    const state = buildLeague();
    const elites = state.players.filter((player) => player.teamId !== state.userTeamId).slice(0, 4);
    for (const player of elites) {
      player.age = 33;
      player.summaryRatings = { ...player.summaryRatings, overallRating: 90 };
      player.peakOverall = 90;
      player.potentialOverall = 90;
      state.season.playerStats.push({
        playerId: player.playerId,
        teamId: player.teamId,
        gamesPlayed: 82,
        starts: 82,
        seconds: 34 * 60 * 82,
        points: 0,
        rebounds: 0,
        offRebounds: 0,
        assists: 0,
        steals: 0,
        blocks: 0,
        turnovers: 0,
        fouls: 0,
        fgm: 0,
        fga: 0,
        tpm: 0,
        tpa: 0,
        ftm: 0,
        fta: 0,
      });
    }
    const result = advanceHotSeatProgression(state);
    for (const player of elites) {
      const current = state.players.find((entry) => entry.playerId === player.playerId);
      if (current !== undefined && current.summaryRatings.overallRating >= 82) {
        expect(result.retirements.some((entry) => entry.playerId === player.playerId)).toBe(false);
      }
    }
    expect(hotSeatStateSchema.parse(state)).toEqual(state);
  });
});

describe('wire offseason news', () => {
  test('surfaces departure, retention, and retirement sparks', () => {
    const state = buildLeague();
    const firstPlayer = state.players[0];
    const secondPlayer = state.players[1];
    if (firstPlayer === undefined || secondPlayer === undefined) throw new Error('missing players');
    const signing = {
      playerId: firstPlayer.playerId,
      displayName: 'Departing Star',
      overall: 87,
      age: 29,
      positions: ['SF'],
      motivation: 'bag-chaser',
      wave: 'wave-1-star',
      incumbentTeamId: franchiseIdSchema.parse('team-01'),
      teamId: franchiseIdSchema.parse('team-02'),
      teamName: 'Team 2',
      contract: {
        offerId: 'offer-departure',
        teamId: franchiseIdSchema.parse('team-02'),
        playerId: firstPlayer.playerId,
        contractType: 'cap-space',
        firstYearSalaryDollars: 30_000_000,
        years: 4,
        option: 'none',
        guaranteedDollars: 120_000_000,
      },
      runnerUpTeamId: null,
      runnerUpTeamName: null,
      runnerUpContract: null,
      playerScore: 100,
      runnerUpScore: null,
      reason: 'Departing Star took the biggest offer.',
      offersConsidered: 3,
    };
    state.offseason = {
      optionDecisions: [],
      extensions: [],
      signings: [signing],
      waves: [],
      expiredPlayerIds: [],
      unsignedPlayerIds: [],
      completed: true,
      stage: 'completed',
      delegated: true,
      pendingOptions: [],
      freeAgents: [],
      userOffers: [],
    } as unknown as HotSeatState['offseason'];
    state.progression = {
      completed: true,
      retirements: [
        {
          playerId: secondPlayer.playerId,
          displayName: 'Aging Great',
          teamId: franchiseIdSchema.parse('team-03'),
          age: 39,
          overall: 84,
          seasonKey: state.seasonKey,
        },
      ],
    };
    const sparks = projectHotSeatStorySparks(state, { maxSparks: 12 });
    expect(sparks.some((spark) => spark.sparkId.includes('departure:'))).toBe(true);
    expect(sparks.some((spark) => spark.sparkId.includes('retirement:'))).toBe(true);
  });
});
