import { describe, expect, test } from 'bun:test';
import {
  OFFSEASON_FIRST_APRON_DOLLARS,
  franchiseIdSchema,
  universeStateSchema,
  playerIdSchema,
  playerVersionId,
  seedFromString,
  seedSchema,
  type UniversePlayer,
  type UniverseState,
  type Seed,
  type TradeProposal,
} from '@hoop-rush/data-contracts';
import { offseasonCapRulesFor } from '../offseason/index.ts';
import {
  advanceUniverseNextSeason,
  advanceUniverseOffseasonStep,
  buildUniverseCapSummary,
  createUniverseBaseState,
  createSyntheticUniversePlayer,
  decideUniverseOption,
  evaluateUniverseFreeAgentOffer,
  evaluateUniverseSignAndTrade,
  executeUniverseSignAndTrade,
  executeUniverseTrade,
  universeOffseasonBoard,
  universeTradeVerdict,
  seasonKeyForYear,
  signFreeAgentToTeam,
  startUniverseOffseason,
  submitUniverseFreeAgentBid,
  type UniverseSignAndTradeInput,
} from './index.ts';

const RUN_SEED: Seed = seedSchema.parse('0123456789abcdef0123456789abcdef');
const NOW = '2026-01-01T00:00:00.000Z';

function testSeed(label: string): Seed {
  return seedSchema.parse(seedFromString(`snt-hard-cap-test:${label}`));
}

function buildLeague(): UniverseState {
  const seasonYear = 2026;
  const seasonKey = seasonKeyForYear(seasonYear);
  const teams = Array.from({ length: 4 }, (_, teamIndex) => ({
    teamId: franchiseIdSchema.parse(`team-0${String(teamIndex)}`),
    displayName: `Team ${String(teamIndex)}`,
    abbreviation: `T${String(teamIndex)}`,
    conference: teamIndex < 2 ? ('east' as const) : ('west' as const),
  }));
  const players: UniversePlayer[] = [];
  for (const team of teams) {
    for (let playerIndex = 0; playerIndex < 8; playerIndex += 1) {
      const playerId = playerIdSchema.parse(`player-${team.teamId}-${String(playerIndex)}`);
      const primaryPositions = ['PG', 'SG', 'SF', 'PF', 'C'] as const;
      const primary = primaryPositions[playerIndex % primaryPositions.length] ?? 'SF';
      const isUser = team.teamId === teams[0]?.teamId;
      const overall =
        isUser && playerIndex === 0
          ? 84
          : isUser && playerIndex === 1
            ? 80
            : 68 + ((playerIndex + Number(team.teamId.slice(-1))) % 14);
      players.push(
        createSyntheticUniversePlayer({
          playerId,
          playerVersionId: playerVersionId(playerId, team.teamId, 'hot-seat', seasonKey),
          displayName: `Team ${team.teamId.slice(-1)} Player ${String(playerIndex)}`,
          teamId: team.teamId,
          age: 24 + (playerIndex % 6),
          primaryPosition: primary,
          playablePositions: [primary],
          overall,
          seed: testSeed(`profile:${playerId}`),
          trajectorySeed: testSeed(`career:${playerId}`),
          contract: {
            salaryDollars: 3_000_000 + overall * 100_000,
            yearsRemaining: 1 + ((playerIndex + 1) % 4),
            optionType: isUser && playerIndex === 0 ? 'team' : 'none',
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
  return createUniverseBaseState({
    runId: 'snt-hard-cap-test',
    runSeed: RUN_SEED,
    nowIso: NOW,
    seasonYear,
    userTeamId: teams[0]?.teamId ?? franchiseIdSchema.parse('team-00'),
    teams,
    players,
  });
}

describe('hot seat sign-and-trade hard cap accounting', () => {
  test('uses later-season aprons, persists the first-apron lock through reload and signings/trades, then expires', () => {
    const state = buildLeague();
    const crafted = state.players.find(
      (player) => player.teamId !== state.userTeamId && player.contract.yearsRemaining === 1,
    );
    if (crafted === undefined) throw new Error('missing expiring rival player');
    crafted.age = 27;
    crafted.contract.birdRights = true;
    crafted.summaryRatings = { ...crafted.summaryRatings, overallRating: 88 };
    crafted.starPatience = 90;

    const laterSeasonYear = 2030;
    state.seasonYear = laterSeasonYear;
    state.seasonKey = seasonKeyForYear(laterSeasonYear);
    state.phase = 'options-extensions-fa';
    const started = startUniverseOffseason(state);
    for (const prompt of [...started.pendingOptions]) {
      decideUniverseOption(state, prompt.playerId, true);
    }
    advanceUniverseOffseasonStep(state);
    const board = universeOffseasonBoard(state);
    const target = board?.freeAgents.find((fa) => fa.playerId === crafted.playerId);
    if (target === undefined) throw new Error('missing sign-and-trade target');

    const rules = offseasonCapRulesFor(laterSeasonYear, state.header.startedSeasonYear);
    expect(rules.firstApronDollars).toBeGreaterThan(OFFSEASON_FIRST_APRON_DOLLARS);

    const newSalary = Math.min(target.expectedSalaryDollars, rules.maxSalaryDollars);
    const deadMoney = 2_000_000;
    const userPlayers = state.players.filter((player) => player.teamId === state.userTeamId);
    const outgoing = userPlayers[0];
    const filler = userPlayers[1];
    if (outgoing === undefined || filler === undefined) throw new Error('missing user players');
    outgoing.summaryRatings = { ...outgoing.summaryRatings, overallRating: 98 };
    const fillerSalary = rules.firstApronDollars - deadMoney - newSalary;
    if (fillerSalary < 0) throw new Error('invalid boundary setup');
    for (const player of userPlayers) {
      player.contract.salaryDollars = 0;
    }
    outgoing.contract.salaryDollars = newSalary;
    filler.contract.salaryDollars = fillerSalary;
    state.buyouts = [
      {
        buyoutId: 'snt-test-buyout',
        teamId: state.userTeamId,
        playerId: playerIdSchema.parse('snt-test-buyout-player'),
        displayName: 'Dead Money',
        seasonKey: state.seasonKey,
        slot: null,
        negotiated: false,
        remainingGuaranteedDollars: deadMoney,
        buyoutDollars: deadMoney,
        dueThisSeasonDollars: deadMoney,
      },
    ];

    const input: UniverseSignAndTradeInput = {
      playerId: target.playerId,
      firstYearSalaryDollars: newSalary,
      years: 3,
      option: 'none',
      outgoingPlayerIds: [outgoing.playerId],
      outgoingAssetIds: [],
      role: 'star',
      minutes: 34,
    };
    const boundary = evaluateUniverseSignAndTrade(state, input);
    expect(boundary.legal).toBe(true);

    const overApron = structuredClone(state);
    const overFiller = overApron.players.find((player) => player.playerId === filler.playerId);
    if (overFiller === undefined) throw new Error('missing filler');
    overFiller.contract.salaryDollars += 100_000;
    const overEvaluation = evaluateUniverseSignAndTrade(overApron, input);
    expect(overEvaluation.violations.some((violation) => violation.code === 'snt-apron')).toBe(
      true,
    );

    const result = executeUniverseSignAndTrade(state, input);
    expect(result.signing.contract.raisePercent).toBe(8);
    expect(result.signing.contract.totalDollars).toBeGreaterThan(newSalary * 3);
    const signedPlayer = state.players.find((player) => player.playerId === target.playerId);
    expect(signedPlayer?.contract.salaryScheduleDollars?.length).toBe(3);
    expect(signedPlayer?.contract.annualRaisePercent).toBe(8);
    expect(state.rolePromises?.[target.playerId]).toEqual({
      teamId: state.userTeamId,
      role: 'star',
      minutes: 34,
    });
    expect(state.hardCapLocks).toHaveLength(1);
    expect(state.hardCapLocks[0]).toMatchObject({
      teamId: state.userTeamId,
      seasonKey: seasonKeyForYear(laterSeasonYear + 1),
      hardCap: 'first-apron',
    });
    expect(buildUniverseCapSummary(state).hardCappedAt).toBe('first-apron');
    expect(universeOffseasonBoard(state)?.capSheet.hardCappedAt).toBe('first-apron');

    const reloaded = universeStateSchema.parse(JSON.parse(JSON.stringify(state)) as unknown);
    expect(buildUniverseCapSummary(reloaded).hardCappedAt).toBe('first-apron');
    expect(universeOffseasonBoard(reloaded)?.capSheet.hardCappedAt).toBe('first-apron');
    expect(() => executeUniverseSignAndTrade(reloaded, input)).toThrow(/already signed/);
    expect(evaluateUniverseSignAndTrade(reloaded, input).violations.map((v) => v.code)).toContain(
      'snt-signed',
    );
    expect(() =>
      submitUniverseFreeAgentBid(reloaded, target.playerId, {
        contractType: 'veteran-minimum',
        firstYearSalaryDollars: rules.veteranMinimumDollars,
        years: 1,
        option: 'none',
      }),
    ).toThrow(/already signed/);

    const otherFreeAgent = universeOffseasonBoard(reloaded)?.freeAgents.find(
      (fa) => fa.playerId !== target.playerId && !fa.signed,
    );
    if (otherFreeAgent === undefined) throw new Error('missing second free agent');
    const signingAttempt = evaluateUniverseFreeAgentOffer(reloaded, otherFreeAgent.playerId, {
      contractType: 'veteran-minimum',
      firstYearSalaryDollars: rules.veteranMinimumDollars,
      years: 1,
      option: 'none',
    });
    expect(signingAttempt.interest.legal).toBe(false);
    expect(signingAttempt.interest.violations.map((v) => v.code)).toContain('hard-cap-exceeded');

    const tradePartnerPlayer = reloaded.players.find(
      (player) => player.teamId !== reloaded.userTeamId && player.playerId !== target.playerId,
    );
    const userAsset = reloaded.draftAssets.find(
      (asset) =>
        asset.ownerTeamId === reloaded.userTeamId && asset.kind === 'pick' && asset.round === 2,
    );
    if (tradePartnerPlayer === undefined || userAsset === undefined) {
      throw new Error('missing trade check fixtures');
    }
    tradePartnerPlayer.contract.salaryDollars = 100_000;
    userAsset.draftYear = laterSeasonYear + 2;
    const tradeProposal: TradeProposal = {
      sides: [
        {
          teamId: reloaded.userTeamId,
          playerIds: [],
          assetIds: [userAsset.pickId],
        },
        {
          teamId: tradePartnerPlayer.teamId,
          playerIds: [tradePartnerPlayer.playerId],
          assetIds: [],
        },
      ],
    };
    const tradeVerdict = universeTradeVerdict(reloaded, tradeProposal);
    expect(tradeVerdict.violations.map((v) => v.code)).toContain('hard-cap-exceeded');
    expect(tradeVerdict.executable).toBe(false);
    const tradeAttempt = executeUniverseTrade(reloaded, tradeProposal);
    expect(tradeAttempt.ok).toBe(false);
    if (!tradeAttempt.ok) expect(tradeAttempt.rejection.code).toBe('hard-cap-exceeded');

    const nextSeason = advanceUniverseNextSeason(reloaded);
    expect(nextSeason.completed).toBe(false);
    expect(reloaded.hardCapLocks).toHaveLength(1);
    expect(buildUniverseCapSummary(reloaded).hardCappedAt).toBe('first-apron');
    const poolPlayer = reloaded.freeAgentPlayers[0];
    if (poolPlayer === undefined) throw new Error('missing unsigned free agent pool');
    expect(() =>
      signFreeAgentToTeam({
        state: reloaded,
        teamId: reloaded.userTeamId,
        playerId: poolPlayer.playerId,
        contractKind: 'standard-minimum',
        years: 1,
      }),
    ).toThrow(/hard-capped/);

    advanceUniverseNextSeason(reloaded);
    expect(reloaded.hardCapLocks).toHaveLength(0);
    for (const player of reloaded.players) player.contract.salaryDollars = 0;
    expect(buildUniverseCapSummary(reloaded).hardCappedAt).toBe('none');
  });
});
