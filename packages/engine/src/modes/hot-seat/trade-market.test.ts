import { describe, expect, test } from 'bun:test';
import {
  commandIdSchema,
  franchiseIdSchema,
  hotSeatStateSchema,
  playerIdSchema,
  playerVersionId,
  seedFromString,
  seedSchema,
  type HotSeatCommand,
  type HotSeatIncomingTradeOffer,
  type HotSeatPlayer,
  type HotSeatState,
  type Seed,
  type TradeProposal,
} from '@hoop-rush/data-contracts';
import { DEFAULT_ERA_SIM_PROFILE } from '@hoop-rush/test-fixtures';
import { createEngineContext } from '../../sim/kernel.ts';
import { evaluateTradeProposal } from '../../trade/gm.ts';
import { validateTrade } from '../../trade/legality.ts';
import { toTradeLeagueIndex } from './projections.ts';
import {
  advanceHotSeatRegular,
  createHotSeatState,
  createSyntheticHotSeatPlayer,
  executeHotSeatTrade,
  expireHotSeatIncomingOffers,
  hotSeatShopTradePlayer,
  hotSeatTradeBlock,
  hotSeatTradeDirectionFor,
  hotSeatTradeVerdict,
  runHotSeatOffseasonAiTrades,
  runProactiveAiTrades,
  seasonKeyForYear,
  type HotSeatCommandEnvironment,
  type HotSeatInitialTeam,
} from './index.ts';
import { applyHotSeatCommand } from './commands.ts';
import { hotSeatTradeWindowForSlot } from './ai-gm.ts';
import { createRng } from '../../sim/rng.ts';
import { _marketCandidates, _proposalPassesSafeguards } from './ai-gm-market.ts';
import { _maybeCreateIncomingOffer } from './ai-gm-rumors.ts';
import { _neutralTradeRatiosForIndex } from './trade-acceptance.ts';
import { projectHotSeatStorySparks } from './wire.ts';

const RUN_SEED: Seed = seedSchema.parse('fedcba9876543210fedcba9876543210');
const NOW = '2026-01-01T00:00:00.000Z';
const ENV: HotSeatCommandEnvironment = {
  nowIso: NOW,
  profile: DEFAULT_ERA_SIM_PROFILE,
  context: createEngineContext(),
};

function testSeed(label: string): Seed {
  return seedSchema.parse(seedFromString(`hot-seat-trade-market-test:${label}`));
}

function buildLeague(): HotSeatState {
  const seasonYear = 2026;
  const seasonKey = seasonKeyForYear(seasonYear);
  const teams: HotSeatInitialTeam[] = Array.from({ length: 6 }, (_, teamIndex) => ({
    teamId: franchiseIdSchema.parse(`team-0${String(teamIndex)}`),
    displayName: `Team ${String(teamIndex)}`,
    abbreviation: `T${String(teamIndex)}`,
    conference: teamIndex < 3 ? 'east' : 'west',
  }));
  const players: HotSeatPlayer[] = [];
  for (const team of teams) {
    for (let playerIndex = 0; playerIndex < 8; playerIndex += 1) {
      const playerId = playerIdSchema.parse(`player-${team.teamId}-${String(playerIndex)}`);
      const primary = (['PG', 'SG', 'SF', 'PF', 'C'] as const)[playerIndex % 5] ?? 'SF';
      const isUser = team.teamId === teams[0]?.teamId;
      const overall =
        isUser && playerIndex === 0
          ? 88
          : 68 + ((playerIndex + Number(team.teamId.slice(-1))) % 14);
      players.push(
        createSyntheticHotSeatPlayer({
          playerId,
          playerVersionId: playerVersionId(playerId, team.teamId, 'hot-seat', seasonKey),
          displayName: `Team ${team.teamId.slice(-1)} Player ${String(playerIndex)}`,
          teamId: team.teamId,
          age: 24 + (playerIndex % 9),
          primaryPosition: primary,
          playablePositions: [primary],
          overall,
          seed: testSeed(`profile:${playerId}`),
          trajectorySeed: testSeed(`career:${playerId}`),
          contract: {
            salaryDollars: 4_000_000 + overall * 120_000,
            yearsRemaining: 1 + ((playerIndex + 1) % 4),
            optionType: 'none',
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
    runId: 'hot-seat-trade-market-test',
    runSeed: RUN_SEED,
    nowIso: NOW,
    seasonYear,
    userTeamId: teams[0]?.teamId ?? franchiseIdSchema.parse('team-00'),
    teams,
    players,
  });
}

let commandCounter = 0;
function dispatchTradeMarket(
  state: HotSeatState,
  payload: Record<string, unknown>,
): ReturnType<typeof applyHotSeatCommand> {
  commandCounter += 1;
  const command = {
    ...payload,
    commandId: commandIdSchema.parse(`trade-market-cmd-${String(commandCounter)}`),
    runId: state.runId,
    expectedRevision: state.revision,
  } as unknown as HotSeatCommand;
  return applyHotSeatCommand(state, command, ENV);
}

function equalize(player: HotSeatPlayer, overall = 80): void {
  player.age = 28;
  player.summaryRatings = { ...player.summaryRatings, overallRating: overall };
  player.contract = {
    ...player.contract,
    salaryDollars: 20_000_000,
    yearsRemaining: 2,
    optionType: 'none',
    birdRights: false,
  };
}

function pendingOfferFor(state: HotSeatState, expiresSlot: number): HotSeatIncomingTradeOffer {
  const target = [...state.players]
    .filter((player) => player.teamId === state.userTeamId)
    .sort(
      (left, right) => right.summaryRatings.overallRating - left.summaryRatings.overallRating,
    )[0];
  if (target === undefined) throw new Error('missing user target');
  equalize(target, 82);
  const offers = hotSeatShopTradePlayer(state, target.playerId, { maxOffers: 5 });
  const offer = offers[0];
  if (offer === undefined) throw new Error('expected at least one shop offer');
  return {
    offerId: 'test-incoming-offer-1',
    seasonKey: state.seasonKey,
    partnerTeamId: offer.partnerTeamId,
    partnerTeamName:
      state.teams.find((team) => team.teamId === offer.partnerTeamId)?.displayName ??
      offer.partnerTeamId,
    proposal: offer.proposal,
    status: 'pending',
    marketWindow: 'quiet-early',
    createdSlot: state.season.completedRegularSlots,
    expiresSlot,
    resolvedSlot: null,
    edited: false,
    userNetGain: 0,
    partnerNetGain: 0,
  };
}

describe('hot seat trade market windows', () => {
  test('classifies quiet early, ramp-up, and deadline week against the deadline slot', () => {
    const state = buildLeague();
    const deadline = state.header.tradeDeadlineSlot;
    expect(hotSeatTradeWindowForSlot(state, 3)).toBe('quiet-early');
    expect(hotSeatTradeWindowForSlot(state, deadline - 10)).toBe('ramp-up');
    expect(hotSeatTradeWindowForSlot(state, deadline - 3)).toBe('deadline-week');
    expect(hotSeatTradeWindowForSlot(state, deadline)).toBe('deadline-week');
  });

  test('quiet opening week whispers without closing AI deals and stays deterministic', () => {
    const first = buildLeague();
    const second = structuredClone(first);
    for (let slot = 1; slot <= 5; slot += 1) {
      runProactiveAiTrades(first, slot);
      runProactiveAiTrades(second, slot);
    }
    expect(first.leagueTransactions).toHaveLength(0);
    expect(first).toEqual(second);
    expect(hotSeatStateSchema.parse(first)).toEqual(first);
  });

  test('deadline-week ticks are deterministic and rumors precede their closes', () => {
    const base = buildLeague();
    const tank = base.teams.find((team) => team.teamId === 'team-01');
    const buyer = base.teams.find((team) => team.teamId === 'team-02');
    if (tank === undefined || buyer === undefined) throw new Error('missing teams');
    tank.gmPersonality = 'tank-commander';
    buyer.gmPersonality = 'win-now-desperate';
    const veteran = base.players
      .filter((player) => player.teamId === tank.teamId)
      .sort((left, right) => right.age - left.age)[0];
    if (veteran === undefined) throw new Error('missing veteran');
    veteran.age = 33;
    const deadline = base.header.tradeDeadlineSlot;
    const first = structuredClone(base);
    const second = structuredClone(base);
    for (let slot = deadline - 13; slot <= deadline; slot += 1) {
      runProactiveAiTrades(first, slot);
      runProactiveAiTrades(second, slot);
    }
    expect(first).toEqual(second);
    expect(first.tradeRumors.length).toBeGreaterThan(0);
    for (const transaction of first.leagueTransactions) {
      const executed = first.tradeRumors.find(
        (rumor) =>
          rumor.status === 'executed' && (rumor.resolveSlot ?? 99) <= (transaction.slot ?? 99),
      );
      expect(
        executed === undefined || (rumorSlotOf(executed) ?? 0) <= (transaction.slot ?? 0),
      ).toBe(true);
    }
    expect(hotSeatStateSchema.parse(first)).toEqual(first);
  });

  test('advanceHotSeatRegular only stops mid-batch on fresh offers when opted in', () => {
    // Probe the seeded market one slot at a time until a fresh offer
    // lands, keeping the exact pre-offer state for both runs below.
    const probe = buildLeague();
    const deadline = probe.header.tradeDeadlineSlot;
    let beforeOfferState: HotSeatState | null = null;
    let offerSlot = -1;
    for (let slot = 1; slot < deadline; slot += 1) {
      const beforeIds = new Set(
        probe.incomingTradeOffers
          .filter((offer) => offer.status === 'pending')
          .map((offer) => offer.offerId),
      );
      const snapshot = structuredClone(probe);
      advanceHotSeatRegular(probe, 1, DEFAULT_ERA_SIM_PROFILE, createEngineContext());
      const fresh = probe.incomingTradeOffers.some(
        (offer) => offer.status === 'pending' && !beforeIds.has(offer.offerId),
      );
      if (fresh) {
        offerSlot = slot;
        beforeOfferState = snapshot;
        break;
      }
    }
    if (beforeOfferState === null || offerSlot < 1) {
      throw new Error('expected a seeded fresh offer before the deadline');
    }
    const start: HotSeatState = beforeOfferState;

    // Legacy bulk callers simulate every requested slot.
    const bulk = structuredClone(start);
    const bulkResult = advanceHotSeatRegular(
      bulk,
      10,
      DEFAULT_ERA_SIM_PROFILE,
      createEngineContext(),
    );
    expect(bulkResult.simulatedSlots).toBe(10);
    expect(bulkResult.pausedForNewOffers).toBe(false);
    expect(bulk.season.completedRegularSlots).toBe(offerSlot + 9);

    // The opt-in interactive batch stops right after the offer slot.
    const paused = structuredClone(start);
    const pausedResult = advanceHotSeatRegular(
      paused,
      10,
      DEFAULT_ERA_SIM_PROFILE,
      createEngineContext(),
      { pauseForNewOffers: true },
    );
    expect(pausedResult.simulatedSlots).toBe(1);
    expect(pausedResult.offersCreated).toBeGreaterThan(0);
    expect(pausedResult.pausedForNewOffers).toBe(true);
    expect(paused.season.completedRegularSlots).toBe(offerSlot);
    expect(
      paused.incomingTradeOffers.some(
        (offer) => offer.status === 'pending' && offer.createdSlot === offerSlot,
      ),
    ).toBe(true);
  });
});

function rumorSlotOf(rumor: { readonly slot: number | null }): number | null {
  return rumor.slot;
}

describe('hot seat incoming offer lifecycle', () => {
  test('accept executes the pitched package and settles the offer', () => {
    const state = buildLeague();
    state.season.completedRegularSlots = 10;
    const offer = pendingOfferFor(state, 20);
    state.incomingTradeOffers = [offer];
    const outcome = dispatchTradeMarket(state, {
      type: 'respond-hot-seat-incoming-offer',
      offerId: offer.offerId,
      action: 'accept',
    });
    expect(outcome.result.status).toBe('accepted');
    expect(outcome.state.incomingTradeOffers[0]?.status).toBe('accepted');
    expect(outcome.state.gmLedger.some((entry) => entry.kind === 'trade')).toBe(true);
  });

  test('decline leaves rosters untouched and records the answer', () => {
    const state = buildLeague();
    state.season.completedRegularSlots = 10;
    const offer = pendingOfferFor(state, 20);
    state.incomingTradeOffers = [offer];
    const outcome = dispatchTradeMarket(state, {
      type: 'respond-hot-seat-incoming-offer',
      offerId: offer.offerId,
      action: 'decline',
    });
    expect(outcome.result.status).toBe('accepted');
    expect(outcome.state.incomingTradeOffers[0]?.status).toBe('declined');
    expect(outcome.state.gmLedger).toHaveLength(0);
  });

  test('edit sends a counter package and executes when the rival accepts', () => {
    const state = buildLeague();
    state.season.completedRegularSlots = 10;
    const offer = pendingOfferFor(state, 20);
    state.incomingTradeOffers = [offer];
    const sweetener = state.draftAssets.find(
      (asset) =>
        asset.ownerTeamId === state.userTeamId &&
        asset.round === 2 &&
        asset.draftYear > state.seasonYear,
    );
    if (sweetener === undefined) throw new Error('missing sweetener');
    const edited: TradeProposal = {
      sides: offer.proposal.sides.map((side) =>
        side.teamId === state.userTeamId
          ? { ...side, assetIds: [...side.assetIds, sweetener.pickId] }
          : side,
      ),
    };
    expect(hotSeatTradeVerdict(state, edited).executable).toBe(true);
    const outcome = dispatchTradeMarket(state, {
      type: 'edit-hot-seat-incoming-offer',
      offerId: offer.offerId,
      proposal: edited,
    });
    expect(outcome.result.status).toBe('accepted');
    expect(outcome.state.incomingTradeOffers[0]?.status).toBe('accepted');
    expect(outcome.state.incomingTradeOffers[0]?.edited).toBe(true);
  });

  test('expired offers lapse once the completed slot passes their clock', () => {
    const state = buildLeague();
    state.season.completedRegularSlots = 10;
    state.incomingTradeOffers = [pendingOfferFor(state, 12)];
    state.season.completedRegularSlots = 12;
    expect(expireHotSeatIncomingOffers(state)).toBe(0);
    state.season.completedRegularSlots = 13;
    expect(expireHotSeatIncomingOffers(state)).toBe(1);
    expect(state.incomingTradeOffers[0]?.status).toBe('expired');
    const outcome = dispatchTradeMarket(state, {
      type: 'respond-hot-seat-incoming-offer',
      offerId: 'test-incoming-offer-1',
      action: 'accept',
    });
    expect(outcome.result.status).toBe('rejected');
  });

  test('market ticks after the deadline still sweep lapsed offers', () => {
    const state = buildLeague();
    const deadline = state.header.tradeDeadlineSlot;
    state.season.completedRegularSlots = 10;
    state.incomingTradeOffers = [pendingOfferFor(state, 12)];
    expect(state.incomingTradeOffers[0]?.status).toBe('pending');
    // A tick past the deadline runs no new market activity, but the
    // expiry sweep still honors the tick slot even though
    // completedRegularSlots (10) has not itself reached the deadline.
    const tick = runProactiveAiTrades(state, deadline + 1);
    expect(tick).toEqual({ tradesExecuted: 0, rumorsCreated: 0, offersCreated: 0 });
    expect(state.incomingTradeOffers[0]?.status).toBe('expired');
    expect(hotSeatStateSchema.parse(state)).toEqual(state);
  });
});

describe('hot seat three-team deals', () => {
  test('cycle legality, GM acceptance, verdict, and execution rotate every package', () => {
    const state = buildLeague();
    const teamIds = ['team-00', 'team-01', 'team-02'] as const;
    const heads: HotSeatPlayer[] = [];
    for (const teamId of teamIds) {
      const team = state.teams.find((entry) => entry.teamId === teamId);
      if (team === undefined) throw new Error('missing team');
      team.gmPersonality = 'balanced';
      const head = state.players.find((player) => player.teamId === teamId);
      if (head === undefined) throw new Error('missing head');
      equalize(head);
      heads.push(head);
    }
    const [firstHead, secondHead, thirdHead] = heads;
    if (firstHead === undefined || secondHead === undefined || thirdHead === undefined) {
      throw new Error('missing heads');
    }
    const proposal: TradeProposal = {
      sides: [
        {
          teamId: franchiseIdSchema.parse('team-00'),
          playerIds: [firstHead.playerId],
          assetIds: [],
        },
        {
          teamId: franchiseIdSchema.parse('team-01'),
          playerIds: [secondHead.playerId],
          assetIds: [],
        },
        {
          teamId: franchiseIdSchema.parse('team-02'),
          playerIds: [thirdHead.playerId],
          assetIds: [],
        },
      ],
    };
    const index = toTradeLeagueIndex(state);
    expect(validateTrade(index.snapshot, proposal).legal).toBe(true);
    expect(evaluateTradeProposal(index, proposal).acceptedByAll).toBe(true);
    const verdict = hotSeatTradeVerdict(state, proposal);
    expect(verdict.executable).toBe(true);
    expect(verdict.partnerAccepted).toBe(true);
    const executed = executeHotSeatTrade(state, proposal);
    expect(executed.ok).toBe(true);
    expect(state.players.find((p) => p.playerId === heads[0]?.playerId)?.teamId).toBe(
      franchiseIdSchema.parse('team-01'),
    );
    expect(state.players.find((p) => p.playerId === heads[1]?.playerId)?.teamId).toBe(
      franchiseIdSchema.parse('team-02'),
    );
    expect(state.players.find((p) => p.playerId === heads[2]?.playerId)?.teamId).toBe(
      franchiseIdSchema.parse('team-00'),
    );
    const ledgerEntry = state.gmLedger.find((entry) => entry.kind === 'trade');
    expect(ledgerEntry?.kind).toBe('trade');
    if (ledgerEntry?.kind === 'trade') {
      expect(ledgerEntry.incomingPlayerNames).toContain(thirdHead.displayName);
    }
  });

  test('a repeated team on two sides is illegal', () => {
    const state = buildLeague();
    const first = state.players.find((player) => player.teamId === 'team-01');
    const second = state.players.find(
      (player) => player.teamId === 'team-01' && player.playerId !== first?.playerId,
    );
    if (first === undefined || second === undefined) throw new Error('missing players');
    const proposal: TradeProposal = {
      sides: [
        { teamId: franchiseIdSchema.parse('team-01'), playerIds: [first.playerId], assetIds: [] },
        { teamId: franchiseIdSchema.parse('team-01'), playerIds: [second.playerId], assetIds: [] },
        { teamId: franchiseIdSchema.parse('team-02'), playerIds: [], assetIds: [] },
      ],
    };
    const index = toTradeLeagueIndex(state);
    const legality = validateTrade(index.snapshot, proposal);
    expect(legality.legal).toBe(false);
    expect(legality.violations.some((violation) => violation.code === 'same-team')).toBe(true);
  });
});

describe('hot seat direction-aware block tags', () => {
  test('young pillars read untouchable and expiring veterans read expiring', () => {
    const state = buildLeague();
    const userPlayers = state.players.filter((player) => player.teamId === state.userTeamId);
    const pillar = userPlayers[0];
    const veteran = userPlayers[3];
    if (pillar === undefined || veteran === undefined) throw new Error('missing user players');
    pillar.age = 21;
    pillar.summaryRatings = { ...pillar.summaryRatings, overallRating: 88 };
    veteran.age = 31;
    veteran.summaryRatings = { ...veteran.summaryRatings, overallRating: 76 };
    veteran.contract = { ...veteran.contract, yearsRemaining: 1 };
    const block = hotSeatTradeBlock(state);
    expect(block.players.find((player) => player.playerId === pillar.playerId)?.tags).toContain(
      'untouchable',
    );
    expect(block.players.find((player) => player.playerId === veteran.playerId)?.tags).toContain(
      'expiring',
    );
    expect(['contender', 'playoff-chase', 'treadmill', 'rebuilder']).toContain(
      hotSeatTradeDirectionFor(state).direction,
    );
    expect(block.direction.direction).toBe(hotSeatTradeDirectionFor(state).direction);
  });
});

describe('hot seat offseason AI deals', () => {
  test('run once after free agency completes and stay schema-valid', () => {
    const state = buildLeague();
    state.phase = 'options-extensions-fa';
    state.offseason = {
      optionDecisions: [],
      extensions: [],
      signings: [],
      waves: [],
      expiredPlayerIds: [],
      unsignedPlayerIds: [],
      completed: true,
      stage: 'completed',
      delegated: true,
      pendingOptions: [],
      freeAgents: [],
      userOffers: [],
    };
    const first = runHotSeatOffseasonAiTrades(state);
    expect(first.rumorsCreated).toBeGreaterThan(0);
    const second = runHotSeatOffseasonAiTrades(state);
    expect(second).toEqual({ tradesExecuted: 0, rumorsCreated: 0, offersCreated: 0 });
    expect(state.tradeRumors.every((rumor) => rumor.marketWindow === 'offseason')).toBe(true);
    expect(hotSeatStateSchema.parse(state)).toEqual(state);
  });
});

describe('hot seat AI trade intelligence', () => {
  test('neutral fairness band rejects lopsided AI proposals but passes an even swap', () => {
    const state = buildLeague();
    for (const teamId of ['team-01', 'team-02'] as const) {
      const team = state.teams.find((entry) => entry.teamId === teamId);
      if (team === undefined) throw new Error('missing team');
      team.gmPersonality = 'balanced';
    }
    const headA = state.players.find((player) => player.teamId === 'team-01');
    const headB = state.players.find((player) => player.teamId === 'team-02');
    if (headA === undefined || headB === undefined) throw new Error('missing heads');
    equalize(headA, 82);
    equalize(headB, 82);
    const index = toTradeLeagueIndex(state);
    const evenSwap: TradeProposal = {
      sides: [
        { teamId: franchiseIdSchema.parse('team-01'), playerIds: [headA.playerId], assetIds: [] },
        { teamId: franchiseIdSchema.parse('team-02'), playerIds: [headB.playerId], assetIds: [] },
      ],
    };
    expect(_proposalPassesSafeguards(index, evenSwap)).toBe(true);

    const scrub = [...state.players]
      .filter((player) => player.teamId === 'team-02')
      .sort(
        (left, right) => left.summaryRatings.overallRating - right.summaryRatings.overallRating,
      )[0];
    if (scrub === undefined) throw new Error('missing scrub');
    const fleecing: TradeProposal = {
      sides: [
        { teamId: franchiseIdSchema.parse('team-01'), playerIds: [headA.playerId], assetIds: [] },
        { teamId: franchiseIdSchema.parse('team-02'), playerIds: [scrub.playerId], assetIds: [] },
      ],
    };
    expect(_proposalPassesSafeguards(index, fleecing)).toBe(false);
  });

  test('incoming offers rotate targets and partners without repeating a package', () => {
    const state = buildLeague();
    const rng = createRng('hot-seat-incoming-variety-test');
    const created: HotSeatIncomingTradeOffer[] = [];
    for (let slot = 6; slot <= 240 && created.length < 6; slot += 6) {
      const before = state.incomingTradeOffers.length;
      const made = _maybeCreateIncomingOffer(
        state,
        slot,
        hotSeatTradeWindowForSlot(state, slot),
        rng,
      );
      if (!made) continue;
      const offer = state.incomingTradeOffers[before];
      if (offer === undefined) continue;
      created.push(offer);
      // Decline so the pending cap does not block the next probe; the
      // anti-repeat history deliberately still counts declined pitches.
      offer.status = 'declined';
    }
    expect(created.length).toBeGreaterThanOrEqual(4);
    const targets = new Set<string>();
    const proposalKeys = new Set<string>();
    for (const offer of created) {
      const userSide = offer.proposal.sides.find((side) => side.teamId === state.userTeamId);
      for (const playerId of userSide?.playerIds ?? []) targets.add(playerId);
      for (const assetId of userSide?.assetIds ?? []) targets.add(assetId);
      proposalKeys.add(
        JSON.stringify(
          offer.proposal.sides.map((side) => ({
            teamId: side.teamId,
            playerIds: [...side.playerIds].sort(),
            assetIds: [...side.assetIds].sort(),
          })),
        ),
      );
    }
    expect(targets.size).toBeGreaterThanOrEqual(2);
    expect(proposalKeys.size).toBe(created.length);
    // No pitched rival offer fleeces the partner on neutral value or hands
    // the user a stacked return beyond the wider fallback tier.
    const index = toTradeLeagueIndex(state);
    for (const offer of created) {
      const ratios = _neutralTradeRatiosForIndex(index, offer.proposal);
      const userIndex = offer.proposal.sides.findIndex((side) => side.teamId === state.userTeamId);
      const partnerIndex = offer.proposal.sides.findIndex(
        (side) => side.teamId === offer.partnerTeamId,
      );
      const userRatio = ratios[userIndex] ?? null;
      const partnerRatio = ratios[partnerIndex] ?? null;
      if (partnerRatio !== null) expect(partnerRatio).toBeGreaterThanOrEqual(0.75);
      if (userRatio !== null) expect(userRatio).toBeLessThanOrEqual(1.3);
    }
  });

  test('rumors-only ticks whisper without executing and fizzle by the deadline', () => {
    const state = buildLeague();
    const deadline = state.header.tradeDeadlineSlot;
    let rumorsCreated = 0;
    let tradesExecuted = 0;
    for (let slot = 5; slot < deadline; slot += 2) {
      const tick = runProactiveAiTrades(state, slot, { onlyOffers: true, rumorsOnly: true });
      rumorsCreated += tick.rumorsCreated;
      tradesExecuted += tick.tradesExecuted;
    }
    const deadlineTick = runProactiveAiTrades(state, deadline, {
      onlyOffers: true,
      rumorsOnly: true,
    });
    rumorsCreated += deadlineTick.rumorsCreated;
    tradesExecuted += deadlineTick.tradesExecuted;
    expect(rumorsCreated).toBeGreaterThan(0);
    expect(tradesExecuted).toBe(0);
    expect(state.leagueTransactions).toHaveLength(0);
    expect(
      state.tradeRumors
        .filter((rumor) => rumor.seasonKey === state.seasonKey)
        .every((rumor) => rumor.status !== 'open'),
    ).toBe(true);
  });

  test('league stories default on legacy saves and surface in the wire', () => {
    const state = buildLeague();
    const legacy = structuredClone(state) as { leagueStories?: unknown };
    delete legacy.leagueStories;
    expect(hotSeatStateSchema.parse(legacy).leagueStories).toEqual([]);

    const team = state.teams[1];
    const player = state.players.find((entry) => entry.teamId === team?.teamId);
    if (team === undefined || player === undefined) throw new Error('missing story fixtures');
    state.leagueStories = [
      {
        storyId: 'story-test-shutdown',
        seasonKey: state.seasonKey,
        slot: 10,
        kind: 'shutdown',
        teamId: team.teamId,
        teamName: team.displayName,
        playerId: player.playerId,
        playerName: player.displayName,
        headline: `${player.displayName} shut down by ${team.displayName}`,
        detail: 'Veteran shutdown during the youth evaluation.',
      },
    ];
    const sparks = projectHotSeatStorySparks(state, { maxSparks: 12 });
    expect(
      sparks.some((spark) => spark.sparkId === 'hot-seat:league-story:story-test-shutdown'),
    ).toBe(true);
  });

  test('market candidates span rotation swaps, not only expiring veterans and stars', () => {
    const state = buildLeague();
    const candidates = _marketCandidates(state, createRng('hot-seat-market-candidates-test'));
    const kinds = new Set(candidates.map((candidate) => candidate.kind));
    expect(kinds.has('salary-dump')).toBe(true);
    expect(kinds.has('quiet-feeler')).toBe(true);
    const playerIds = new Set(
      candidates.map((candidate) => candidate.playerId).filter((id) => id !== null),
    );
    expect(playerIds.size).toBeGreaterThanOrEqual(8);
  });
});
