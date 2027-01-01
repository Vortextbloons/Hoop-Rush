import { describe, expect, test } from 'bun:test';
import {
  UNIVERSE_AUTOMATION_PRESETS,
  UNIVERSE_DEFAULT_AUTOMATION_SETTINGS,
  universeAutomationPresetIdOf,
  commandIdSchema,
  franchiseIdSchema,
  universeStateSchema,
  playerIdSchema,
  playerVersionId,
  seedFromString,
  seedSchema,
  type UniverseAutomationSettings,
  type UniverseCommand,
  type UniverseIncomingTradeOffer,
  type UniversePlayer,
  type UniverseState,
  type Seed,
  type TradeProposal,
} from '@hoop-rush/data-contracts';
import { DEFAULT_ERA_SIM_PROFILE } from '@hoop-rush/test-fixtures';
import { createEngineContext } from '../sim/kernel.ts';
import {
  applyUniverseCommand,
  applyUniverseStaffAutomation,
  autoCompleteUniverseOffseason,
  createUniverseBaseState,
  createSyntheticUniversePlayer,
  defaultUniverseStartingFive,
  universeAutomationSettingsOf,
  universeOffseasonBoard,
  universeScheduleForState,
  seasonKeyForYear,
  startUniverseOffseason,
  recommendedUniverseScheme,
  recommendedUniverseSchemeForStaff,
  teamSchemeFit,
  UNIVERSE_GAME_PLAN_SCHEMES,
  type UniverseCommandEnvironment,
  type UniverseInitialTeam,
} from './index.ts';
import { evaluateIncomingOfferNeed } from './trade-desk.ts';
import { universeUserTradeEvaluation } from './trade-counters.ts';
import { advanceUniverseRegular } from './phases/regular-season.ts';
import { _autoUserBidsForWave } from './offseason-signing.ts';
import { ensureHealthForRoster } from './phases/game-sim.ts';

const RUN_SEED: Seed = seedSchema.parse('0123456789abcdef0123456789abcdef');
const NOW = '2026-01-01T00:00:00.000Z';
const ENV: UniverseCommandEnvironment = { nowIso: NOW, profile: DEFAULT_ERA_SIM_PROFILE, context: createEngineContext() };

function testSeed(label: string): Seed {
  return seedSchema.parse(seedFromString(`hot-seat-automation-test:${label}`));
}

function buildLeague(input: { readonly variant?: UniverseState['variant'] } = {}): UniverseState {
  const seasonYear = 2026;
  const seasonKey = seasonKeyForYear(seasonYear);
  const teams: UniverseInitialTeam[] = Array.from({ length: 6 }, (_, teamIndex) => ({
    teamId: franchiseIdSchema.parse(`team-0${String(teamIndex)}`),
    displayName: `Team ${String(teamIndex)}`,
    abbreviation: `T${String(teamIndex)}`,
    conference: teamIndex < 3 ? 'east' : 'west',
  }));
  const userOveralls = [88, 84, 82, 68, 67, 65, 66, 69];
  const userYears = [4, 1, 2, 3, 3, 2, 2, 2];
  const primaryPositions = ['PG', 'SG', 'SF', 'PF', 'C', 'PG', 'SG', 'SF'] as const;
  const players: UniversePlayer[] = [];
  for (const team of teams) {
    for (let playerIndex = 0; playerIndex < 8; playerIndex += 1) {
      const playerId = playerIdSchema.parse(`player-${team.teamId}-${String(playerIndex)}`);
      const primary = primaryPositions[playerIndex] ?? 'SF';
      const isUser = team.teamId === teams[0]?.teamId;
      const overall = isUser ? (userOveralls[playerIndex] ?? 65) : 68 + ((playerIndex + Number(team.teamId.slice(-1))) % 14);
      players.push(
        createSyntheticUniversePlayer({
          playerId,
          playerVersionId: playerVersionId(playerId, team.teamId, 'hot-seat', seasonKey),
          displayName: `Team ${team.teamId.slice(-1)} Player ${String(playerIndex)}`,
          teamId: team.teamId,
          age: isUser ? 22 + playerIndex : 24 + (playerIndex % 9),
          primaryPosition: primary,
          playablePositions: [primary],
          overall,
          seed: testSeed(`profile:${playerId}`),
          trajectorySeed: testSeed(`career:${playerId}`),
          contract: {
            salaryDollars: 4_000_000 + overall * 120_000,
            yearsRemaining: isUser ? (userYears[playerIndex] ?? 2) : 2,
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
  const state = createUniverseBaseState({
    runId: 'hot-seat-automation-test',
    runSeed: RUN_SEED,
    nowIso: NOW,
    seasonYear,
    userTeamId: teams[0]?.teamId ?? franchiseIdSchema.parse('team-00'),
    ...(input.variant === undefined ? {} : { variant: input.variant }),
    teams,
    players,
  });
  // Health records are lazy now; materialize them like the first game sim does.
  ensureHealthForRoster(state);
  return state;
}

let commandCounter = 0;
function apply(state: UniverseState, payload: Record<string, unknown>) {
  commandCounter += 1;
  const command = {
    ...payload,
    commandId: commandIdSchema.parse(`automation-cmd-${String(commandCounter)}`),
    runId: state.runId,
    expectedRevision: state.revision,
  } as unknown as UniverseCommand;
  return applyUniverseCommand(state, command, ENV);
}

function settings(patch: Partial<UniverseAutomationSettings> = {}): UniverseAutomationSettings {
  return { ...UNIVERSE_DEFAULT_AUTOMATION_SETTINGS, ...patch };
}

function setSettings(state: UniverseState, patch: Partial<UniverseAutomationSettings>) {
  return apply(state, { type: 'set-hot-seat-automation-settings', settings: settings(patch) });
}

function userPlayer(state: UniverseState, index: number): UniversePlayer {
  const player = state.players.find((entry) => entry.playerId === `player-${state.userTeamId}-${String(index)}`);
  if (player === undefined) throw new Error(`missing user player ${String(index)}`);
  return player;
}

function partnerPlayer(state: UniverseState, partnerIndex: number, playerIndex: number): UniversePlayer {
  const partner = state.teams[partnerIndex];
  if (partner === undefined) throw new Error('missing partner');
  const player = state.players.find((entry) => entry.playerId === `player-${partner.teamId}-${String(playerIndex)}`);
  if (player === undefined) throw new Error('missing partner player');
  return player;
}

function offerFor(
  state: UniverseState,
  input: { readonly outgoing: UniversePlayer; readonly incoming: UniversePlayer; readonly partnerIndex: number; readonly offerId?: string },
): UniverseIncomingTradeOffer {
  const partner = state.teams[input.partnerIndex];
  if (partner === undefined) throw new Error('missing partner');
  const proposal: TradeProposal = {
    sides: [
      { teamId: state.userTeamId, playerIds: [input.outgoing.playerId], assetIds: [] },
      { teamId: partner.teamId, playerIds: [input.incoming.playerId], assetIds: [] },
    ],
  };
  return {
    offerId: input.offerId ?? `offer-${String(input.outgoing.playerId)}`,
    seasonKey: state.seasonKey,
    partnerTeamId: partner.teamId,
    partnerTeamName: partner.displayName,
    proposal,
    reason: 'Test offer.',
    status: 'pending',
    marketWindow: 'quiet-early',
    createdSlot: state.season.completedRegularSlots,
    expiresSlot: state.season.completedRegularSlots + 5,
    resolvedSlot: null,
    edited: false,
    userNetGain: 0,
    partnerNetGain: 0,
  };
}

describe('hot seat run-level staff automation settings', () => {
  test('older saves default to manual staff duties and review-all offers', () => {
    const state = buildLeague();
    expect(state.automation).toEqual(UNIVERSE_DEFAULT_AUTOMATION_SETTINGS);
    const legacy = structuredClone(state) as UniverseState & { automation?: unknown };
    delete legacy.automation;
    const parsed = universeStateSchema.parse(legacy);
    expect(parsed.automation).toBeUndefined();
    expect(universeAutomationSettingsOf(parsed)).toEqual(UNIVERSE_DEFAULT_AUTOMATION_SETTINGS);
    const oldPolicy = structuredClone(state);
    oldPolicy.automation = {
      offseasonOptions: true,
      offseasonExtensions: false,
      offseasonFreeAgency: false,
      autoCompleteOffseason: false,
      autoProgression: false,
      autoNextSeason: false,
      incomingOffers: 'review',
      pauseOnLiveOffer: true,
    } as unknown as UniverseState['automation'];
    const parsedOldPolicy = universeStateSchema.parse(oldPolicy);
    expect(universeAutomationSettingsOf(parsedOldPolicy)).toMatchObject({ autoDraft: false, autoRotation: false, autoHealth: false });
  });

  test('set-hot-seat-automation-settings persists the policy and round-trips', () => {
    const state = buildLeague();
    const outcome = setSettings(state, {
      offseasonOptions: true,
      offseasonFreeAgency: true,
      autoCompleteOffseason: true,
      autoProgression: true,
      autoNextSeason: true,
      incomingOffers: 'decline-unneeded',
      pauseOnLiveOffer: false,
      autoDraft: true,
      autoRotation: true,
      autoHealth: true,
    });
    expect(outcome.result.status).toBe('accepted');
    expect(outcome.result.notes.some((note) => note.includes('never accept trades'))).toBe(true);
    expect(outcome.result.summary).toContain('rookie draft');
    expect(outcome.result.summary).toContain('rotation & game plan');
    expect(outcome.result.summary).toContain('health & rest');
    expect(universeAutomationSettingsOf(outcome.state)).toEqual(
      settings({
        offseasonOptions: true,
        offseasonFreeAgency: true,
        autoCompleteOffseason: true,
        autoProgression: true,
        autoNextSeason: true,
        incomingOffers: 'decline-unneeded',
        pauseOnLiveOffer: false,
        autoDraft: true,
        autoRotation: true,
        autoHealth: true,
      }),
    );
    expect(universeStateSchema.parse(outcome.state)).toEqual(outcome.state);
  });

  test('decline-all auto-declines pending offers, logs the staff reason, and leaves rosters untouched', () => {
    const state = buildLeague();
    state.season.completedRegularSlots = 10;
    const outgoing = userPlayer(state, 6);
    const incoming = partnerPlayer(state, 1, 4);
    const offer = offerFor(state, { outgoing, incoming, partnerIndex: 1, offerId: 'offer-all' });
    state.incomingTradeOffers = [offer];
    const before = new Map<string, string>(state.players.map((player) => [String(player.playerId), String(player.teamId)]));
    const outcome = setSettings(state, { incomingOffers: 'decline-all' });
    expect(outcome.result.status).toBe('accepted');
    const logged = outcome.state.incomingTradeOffers.find((entry) => entry.offerId === 'offer-all');
    expect(logged?.status).toBe('declined');
    expect(logged?.resolvedBy).toBe('staff');
    expect(logged?.resolutionNote).toContain('decline all');
    expect(logged?.resolvedSlot).toBe(10);
    for (const player of outcome.state.players) {
      expect(before.get(String(player.playerId))).toBe(String(player.teamId));
    }
    expect(outcome.result.summary).toContain('auto-declined 1 incoming offer');
    expect(universeStateSchema.parse(outcome.state)).toEqual(outcome.state);
  });

  test('decline-unneeded keeps need-fillers and declines offers that miss a roster hole', () => {
    const state = buildLeague();
    state.season.completedRegularSlots = 10;
    const benchGuard = userPlayer(state, 6);
    const benchWing = userPlayer(state, 7);
    const partnerGuard = partnerPlayer(state, 1, 0);
    const partnerBig = partnerPlayer(state, 1, 4);
    const noNeed = offerFor(state, { outgoing: benchGuard, incoming: partnerGuard, partnerIndex: 1, offerId: 'offer-no-need' });
    // A second offer adds big-man depth, which the user roster is short on,
    // so staff leaves it for the player to review.
    const needed = offerFor(state, { outgoing: benchWing, incoming: partnerBig, partnerIndex: 1, offerId: 'offer-need' });
    state.incomingTradeOffers = [noNeed, needed];
    const outcome = setSettings(state, { incomingOffers: 'decline-unneeded' });
    expect(outcome.result.status).toBe('accepted');
    const afterNoNeed = outcome.state.incomingTradeOffers.find((entry) => entry.offerId === 'offer-no-need');
    const afterNeed = outcome.state.incomingTradeOffers.find((entry) => entry.offerId === 'offer-need');
    expect(afterNoNeed?.status).toBe('declined');
    expect(afterNoNeed?.resolvedBy).toBe('staff');
    expect(afterNoNeed?.resolutionNote).toContain('need');
    expect(afterNeed?.status).toBe('pending');
    expect(afterNeed?.resolvedBy).toBeUndefined();
    expect(universeStateSchema.parse(outcome.state)).toEqual(outcome.state);
  });

  test('delegating team options resolves them when the offseason opens, without advancing the rest', () => {
    const state = buildLeague();
    state.phase = 'options-extensions-fa';
    const outcome = setSettings(state, { offseasonOptions: true });
    expect(outcome.result.status).toBe('accepted');
    expect(outcome.state.phase).toBe('options-extensions-fa');
    expect(outcome.state.offseason).not.toBeNull();
    expect(outcome.state.offseason?.stage).toBe('options-and-extensions');
    expect(outcome.state.offseason?.pendingOptions).toHaveLength(0);
    expect(outcome.state.offseason?.optionDecisions.length).toBeGreaterThan(0);
    expect(outcome.state.offseason?.extensions.filter((entry) => entry.teamId === outcome.state.userTeamId)).toHaveLength(0);
    const board = universeOffseasonBoard(outcome.state);
    expect(board?.pendingOptions).toHaveLength(0);
    expect(
      board?.extensionCandidates.some((candidate) => candidate.playerId === userPlayer(outcome.state, 2).playerId && !candidate.offered),
    ).toBe(true);
    expect(outcome.result.summary).toContain('Staff decided');
  });

  test('delegating free agency keeps manual extensions blocking until the player advances', () => {
    const state = buildLeague();
    state.phase = 'options-extensions-fa';
    const delegated = setSettings(state, {
      offseasonOptions: true,
      offseasonExtensions: false,
      offseasonFreeAgency: true,
      autoCompleteOffseason: true,
      pauseOnLiveOffer: false,
    });
    expect(delegated.result.status).toBe('accepted');
    expect(delegated.state.phase).toBe('options-extensions-fa');
    expect(delegated.state.offseason?.stage).toBe('options-and-extensions');
    expect(delegated.state.offseason?.extensions.filter((entry) => entry.teamId === delegated.state.userTeamId)).toHaveLength(0);

    const advanced = apply(delegated.state, { type: 'advance-hot-seat-offseason-step' });
    expect(advanced.result.status).toBe('accepted');
    expect(advanced.state.offseason?.completed).toBe(true);
    expect(advanced.state.offseason?.waves).toHaveLength(3);
    expect(advanced.state.phase).toBe('progression-and-retirements');
    expect(advanced.result.notes.some((note) => note.includes('Staff resolved'))).toBe(true);
    expect(advanced.result.summary).toContain('Staff completed the offseason');
    expect(universeStateSchema.parse(advanced.state)).toEqual(advanced.state);
  });

  test('full offseason delegation chains through progression and rolls the next season', () => {
    const state = buildLeague({ variant: 'franchise' });
    state.phase = 'options-extensions-fa';
    const outcome = setSettings(state, {
      offseasonOptions: true,
      offseasonExtensions: true,
      offseasonFreeAgency: true,
      autoCompleteOffseason: true,
      autoProgression: true,
      autoNextSeason: true,
      pauseOnLiveOffer: false,
    });
    expect(outcome.result.status).toBe('accepted');
    expect(outcome.state.phase).toBe('regular-season');
    expect(outcome.state.seasonYear).toBe(2027);
    expect(outcome.state.seasonKey).toBe(seasonKeyForYear(2027));
    expect(outcome.state.offseason).toBeNull();
    expect(outcome.state.progression).toBeNull();
    expect(outcome.state.history).toHaveLength(1);
    expect(outcome.result.summary).toContain('Staff rolled into');
    expect(universeStateSchema.parse(outcome.state)).toEqual(outcome.state);
  });

  test('a live offer holds a staff-completed offseason while the offer pause is on', () => {
    const base = buildLeague();
    base.phase = 'options-extensions-fa';
    startUniverseOffseason(base);
    autoCompleteUniverseOffseason(base);
    expect(base.offseason?.completed).toBe(true);
    base.season.completedRegularSlots = 0;
    const outgoing = userPlayer(base, 6);
    const incoming = partnerPlayer(base, 1, 4);
    const liveOffer: UniverseIncomingTradeOffer = {
      ...offerFor(base, { outgoing, incoming, partnerIndex: 1, offerId: 'offer-live' }),
      marketWindow: 'offseason',
      createdSlot: null,
      expiresSlot: null,
    };
    base.incomingTradeOffers = [liveOffer];

    const review = apply(base, {
      type: 'set-hot-seat-automation-settings',
      settings: settings({ autoCompleteOffseason: true, pauseOnLiveOffer: true, incomingOffers: 'review' }),
    });
    expect(review.result.status).toBe('accepted');
    expect(review.state.phase).toBe('options-extensions-fa');
    expect(review.state.incomingTradeOffers[0]?.status).toBe('pending');

    const declined = apply(review.state, { type: 'respond-hot-seat-incoming-offer', offerId: 'offer-live', action: 'decline' });
    expect(declined.result.status).toBe('accepted');
    expect(declined.state.phase).toBe('progression-and-retirements');

    const noPause = apply(base, {
      type: 'set-hot-seat-automation-settings',
      settings: settings({ autoCompleteOffseason: true, pauseOnLiveOffer: false, incomingOffers: 'review' }),
    });
    expect(noPause.result.status).toBe('accepted');
    expect(noPause.state.phase).toBe('progression-and-retirements');
  });

  test('auto-draft waits when off, then reveals, drafts, and chains deterministically when on', () => {
    const offState = buildLeague();
    offState.phase = 'lottery-and-draft';
    const off = setSettings(offState, {});
    expect(off.result.status).toBe('accepted');
    expect(off.state.phase).toBe('lottery-and-draft');
    expect(off.state.draft).toBeNull();

    const firstBase = buildLeague();
    firstBase.phase = 'lottery-and-draft';
    const secondBase = structuredClone(firstBase);
    const first = setSettings(firstBase, { autoDraft: true });
    const second = setSettings(secondBase, { autoDraft: true });
    for (const outcome of [first, second]) {
      expect(outcome.result.status).toBe('accepted');
      expect(outcome.state.phase).toBe('options-extensions-fa');
      expect(outcome.state.draft?.completed).toBe(true);
      expect(outcome.state.draft?.picks.length).toBe(outcome.state.draft?.order.length ?? -1);
      expect(outcome.state.draft?.lotteryRevealCount).toBe(outcome.state.draft?.lottery.reveal.length ?? -1);
      expect(outcome.result.notes.some((note) => note.includes('Staff ran the draft'))).toBe(true);
      expect(universeStateSchema.parse(outcome.state)).toEqual(outcome.state);
    }
    expect(first.state.draft).toEqual(second.state.draft);

    const chainedState = buildLeague({ variant: 'franchise' });
    chainedState.phase = 'lottery-and-draft';
    const chained = setSettings(chainedState, {
      autoDraft: true,
      offseasonOptions: true,
      offseasonExtensions: true,
      offseasonFreeAgency: true,
      autoCompleteOffseason: true,
      autoProgression: true,
      autoNextSeason: true,
      pauseOnLiveOffer: false,
    });
    expect(chained.result.status).toBe('accepted');
    expect(chained.state.phase).toBe('regular-season');
    expect(chained.state.seasonYear).toBe(2027);
  });

  test('auto-draft leaves completed/frozen runs untouched', () => {
    const state = buildLeague();
    state.phase = 'lottery-and-draft';
    state.status = 'completed';
    state.automation = settings({ autoDraft: true });
    const outcome = applyUniverseStaffAutomation(state);
    expect(outcome.notes).toHaveLength(0);
    expect(state.phase).toBe('lottery-and-draft');
    expect(state.draft).toBeNull();
    expect(state.automation.autoDraft).toBe(true);
  });

  test('auto-rotation leaves manual plans alone when off and syncs deterministically when on', () => {
    const state = buildLeague();
    const roster = state.players
      .filter((player) => player.teamId === state.userTeamId)
      .sort((left, right) => String(left.playerId).localeCompare(String(right.playerId)));
    const manualFive = roster.slice(3, 8).map((player) => player.playerId);
    state.coaching.startingFive = [...manualFive];
    state.coaching.minuteTargets = Object.fromEntries(roster.map((player, index) => [player.playerId, index < 5 ? 48 : 0]));
    const off = setSettings(state, {});
    expect(off.result.status).toBe('accepted');
    expect(off.state.coaching.startingFive).toEqual([...manualFive]);

    const first = setSettings(state, { autoRotation: true });
    const second = setSettings(structuredClone(state), { autoRotation: true });
    expect(first.result.status).toBe('accepted');
    expect(first.state.coaching.startingFive).toEqual(defaultUniverseStartingFive(roster));
    expect(Object.values(first.state.coaching.minuteTargets ?? {}).reduce((sum, minutes) => sum + minutes, 0)).toBe(240);
    expect(first.state.coaching.schemeId).toBeDefined();
    expect(first.state.coaching.prepId).toBeUndefined();
    expect(first.result.summary).toContain('Staff set the rotation');
    expect(first.state.coaching).toEqual(second.state.coaching);

    const repeat = setSettings(first.state, { autoRotation: true });
    expect(repeat.result.notes.some((note) => note.includes('Staff set the rotation'))).toBe(false);
  });

  test('auto-health waits when off, then lightens load and rests high-fatigue players deterministically', () => {
    const state = buildLeague();
    const roster = state.players
      .filter((player) => player.teamId === state.userTeamId)
      .sort((left, right) => String(left.playerId).localeCompare(String(right.playerId)));
    const star = roster[0];
    if (star === undefined) throw new Error('missing user star');
    const teamHealth = state.season.health[state.userTeamId];
    if (teamHealth === undefined) throw new Error('missing user health');
    teamHealth.trainingLoad = 80;
    teamHealth.players[star.playerId] = { ...teamHealth.players[star.playerId]!, fatigue: 90 };
    const nextGame = universeScheduleForState(state).find(
      (game) =>
        game.slot > state.season.completedRegularSlots && (game.homeTeamId === state.userTeamId || game.awayTeamId === state.userTeamId),
    );
    if (nextGame === undefined) throw new Error('missing next user game');

    const off = setSettings(state, {});
    expect(off.result.status).toBe('accepted');
    expect(off.state.coaching.trainingIntensity).not.toBe('light');
    expect(off.state.season.health[state.userTeamId]?.players[star.playerId]?.restUntilDay).toBe(null);

    const first = setSettings(state, { autoHealth: true });
    const second = setSettings(structuredClone(state), { autoHealth: true });
    for (const outcome of [first, second]) {
      expect(outcome.result.status).toBe('accepted');
      expect(outcome.state.coaching.trainingIntensity).toBe('light');
      expect(outcome.state.season.health[state.userTeamId]?.players[star.playerId]?.restUntilDay).toBe(nextGame.dayOffset);
      expect(outcome.result.summary).toContain('Staff scheduled rest');
      expect(universeStateSchema.parse(outcome.state)).toEqual(outcome.state);
    }
    expect(first.state.coaching).toEqual(second.state.coaching);
    expect(first.state.season.health[state.userTeamId]).toEqual(second.state.season.health[state.userTeamId]);

    const calm = buildLeague();
    const calmHealth = calm.season.health[calm.userTeamId];
    if (calmHealth === undefined) throw new Error('missing calm health');
    calmHealth.trainingLoad = 40;
    const calmOutcome = setSettings(calm, { autoHealth: true });
    expect(calmOutcome.result.status).toBe('accepted');
    expect(calmOutcome.state.coaching.trainingIntensity).not.toBe('light');
    for (const entry of Object.values(calmOutcome.state.season.health[calm.userTeamId]?.players ?? {})) {
      expect(entry.restUntilDay).toBeNull();
    }
  });
});

describe('staff intelligence upgrades', () => {
  function forceBaseline(player: UniversePlayer, minutes: number): void {
    player.stamina.historicalMpg = minutes;
    const mutable = player as { anchors?: { minutesPerGame?: number } };
    if (mutable.anchors !== undefined) mutable.anchors.minutesPerGame = minutes;
  }

  test('auto-health rests the gassed rotation star, never the twelfth man, and lightens on rotation legs', () => {
    const state = buildLeague();
    const roster = state.players
      .filter((player) => player.teamId === state.userTeamId)
      .sort((left, right) => String(left.playerId).localeCompare(String(right.playerId)));
    const star = roster[0];
    const bench = roster[7];
    if (star === undefined || bench === undefined) throw new Error('missing fixture players');
    forceBaseline(bench, 6);
    const teamHealth = state.season.health[state.userTeamId];
    if (teamHealth === undefined) throw new Error('missing user health');
    teamHealth.trainingLoad = 20;
    for (const player of roster) {
      const entry = teamHealth.players[player.playerId];
      if (entry !== undefined) entry.fatigue = 65;
    }
    teamHealth.players[star.playerId] = { ...teamHealth.players[star.playerId]!, fatigue: 82 };
    teamHealth.players[bench.playerId] = { ...teamHealth.players[bench.playerId]!, fatigue: 97 };

    const outcome = setSettings(state, { autoHealth: true });
    expect(outcome.result.status).toBe('accepted');
    expect(outcome.state.coaching.trainingIntensity).toBe('light');
    const health = outcome.state.season.health[outcome.state.userTeamId];
    expect(health?.players[star.playerId]?.restUntilDay).not.toBeNull();
    expect(health?.players[bench.playerId]?.restUntilDay).toBeNull();
  });

  test('auto-rotation caps a gassed starter minutes and redistributes to fresh legs', () => {
    const state = buildLeague();
    const star = userPlayer(state, 0);
    const teamHealth = state.season.health[state.userTeamId];
    if (teamHealth === undefined) throw new Error('missing user health');
    teamHealth.players[star.playerId] = { ...teamHealth.players[star.playerId]!, fatigue: 92 };

    const outcome = setSettings(state, { autoRotation: true });
    expect(outcome.result.status).toBe('accepted');
    const targets = outcome.state.coaching.minuteTargets ?? {};
    expect(targets[star.playerId] ?? 0).toBeLessThanOrEqual(22);
    expect(Object.values(targets).reduce((sum, minutes) => sum + minutes, 0)).toBe(240);
  });

  test('auto-rotation promotes a buried star whose historical baseline lags his talent', () => {
    const state = buildLeague();
    const star = userPlayer(state, 0);
    expect(star.summaryRatings.overallRating).toBe(88);
    forceBaseline(star, 6);
    const outcome = setSettings(state, { autoRotation: true });
    expect(outcome.result.status).toBe('accepted');
    const targets = outcome.state.coaching.minuteTargets ?? {};
    // OVR minute floor: 88 OVR projects to ~34 MPG, floored at 75% (~26)
    // before the star-tier multiplier — he starts at starter minutes
    // instead of rotting at his 6-MPG historical baseline.
    expect((outcome.state.coaching.startingFive ?? []).map(String)).toContain(String(star.playerId));
    expect(targets[star.playerId] ?? 0).toBeGreaterThanOrEqual(24);
    expect(Object.values(targets).reduce((sum, minutes) => sum + minutes, 0)).toBe(240);
  });

  test('staff scheme pick follows the head coach system when the roster fit is close', () => {
    const state = buildLeague();
    const roster = state.players.filter((player) => player.teamId === state.userTeamId);
    const ranked = UNIVERSE_GAME_PLAN_SCHEMES.map((schemeId) => ({ schemeId, fit: teamSchemeFit(roster, schemeId).fit })).sort(
      (left, right) => right.fit - left.fit,
    );
    const best = ranked[0];
    const runnerUp = ranked[1];
    if (best === undefined || runnerUp === undefined) throw new Error('missing scheme fits');
    expect(recommendedUniverseScheme(roster)).toBe(best.schemeId);

    const headCoach = { preferredScheme: runnerUp.schemeId, attributes: { tactics: 99, adaptability: 99 } };
    state.franchiseSystems = {
      staff: {
        teams: [
          {
            teamId: state.userTeamId,
            budgetDollars: 0,
            staff: { 'head-coach': headCoach, 'assistant-coach': null, 'development-coach': null, 'performance-staff': null, scout: null },
          },
        ],
      },
    } as never;
    // A drilled-in coach system (+6 fit at most) swings close calls only;
    // it never drags the roster into a scheme the talent cannot run.
    expect(recommendedUniverseSchemeForStaff(state, state.userTeamId)).toBe(
      best.fit - runnerUp.fit <= 6 ? runnerUp.schemeId : best.schemeId,
    );
  });

  test('decline-unneeded keeps injury cover at a hurt position and declines it when healthy', () => {
    const build = (injured: boolean) => {
      const state = buildLeague();
      const star = userPlayer(state, 0);
      const teamHealth = state.season.health[state.userTeamId];
      if (teamHealth === undefined) throw new Error('missing user health');
      teamHealth.players[star.playerId] = { ...teamHealth.players[star.playerId]!, injuryGamesRemaining: injured ? 20 : 0 };
      const offer = offerFor(state, { outgoing: userPlayer(state, 7), incoming: partnerPlayer(state, 1, 5), partnerIndex: 1 });
      return { state, offer };
    };

    const hurt = build(true);
    expect(evaluateIncomingOfferNeed(hurt.state, hurt.offer).keep).toBe(true);
    const healthy = build(false);
    expect(evaluateIncomingOfferNeed(healthy.state, healthy.offer).keep).toBe(false);
  });

  test('delegated free-agency bids target the thinnest roster group over a duplicate star name', () => {
    const state = buildLeague();
    state.phase = 'options-extensions-fa';
    const nameGuard = partnerPlayer(state, 1, 0);
    nameGuard.summaryRatings.overallRating = 86;
    nameGuard.age = 30;
    nameGuard.contract.yearsRemaining = 1;
    const needCenter = partnerPlayer(state, 1, 4);
    needCenter.summaryRatings.overallRating = 84;
    needCenter.age = 23;
    needCenter.potentialOverall = 91;
    needCenter.contract.yearsRemaining = 1;

    startUniverseOffseason(state);
    const session = state.offseason;
    if (session === null) throw new Error('missing offseason session');
    _autoUserBidsForWave(state, session, 'wave-1-star');
    const offer = session.userOffers.find((entry) => entry.teamId === state.userTeamId);
    expect(offer).toBeDefined();
    const target = session.freeAgents.find((fa) => fa.player.playerId === offer?.playerId);
    expect(target?.player.positions.primary).toBe('C');
  });

  test('delegated wave-1 bids compete at market instead of bargain rates', () => {
    const build = (aggressiveness: 'conservative' | 'balanced' | 'aggressive') => {
      const state = buildLeague();
      state.phase = 'options-extensions-fa';
      state.automation = settings({ offseasonFreeAgency: true, aggressiveness });
      const needCenter = partnerPlayer(state, 1, 4);
      needCenter.summaryRatings.overallRating = 84;
      needCenter.age = 26;
      needCenter.contract.yearsRemaining = 1;
      startUniverseOffseason(state);
      const session = state.offseason;
      if (session === null) throw new Error('missing offseason session');
      _autoUserBidsForWave(state, session, 'wave-1-star');
      const offer = session.userOffers.find((entry) => entry.teamId === state.userTeamId);
      const target = session.freeAgents.find((fa) => fa.player.playerId === offer?.playerId);
      return { offer, expected: target?.expectedSalaryDollars ?? 0 };
    };
    const balanced = build('balanced');
    expect(balanced.offer).toBeDefined();
    // 84 OVR wave-1 target: floor is 100% of expected salary at balanced
    // (the floor lifts bargain multipliers; personality/need bidding above
    // it is untouched, so this asserts the floor, not a cap).
    expect(balanced.offer!.firstYearSalaryDollars).toBeGreaterThanOrEqual(balanced.expected * 0.99);
    const conservative = build('conservative');
    expect(conservative.offer!.firstYearSalaryDollars).toBeGreaterThanOrEqual(conservative.expected * 0.94);
    expect(balanced.offer!.firstYearSalaryDollars).toBeGreaterThanOrEqual(conservative.offer!.firstYearSalaryDollars);
  });

  test('auto-accept executes a clear bargain through the trade path and logs it', () => {
    const state = buildLeague();
    state.season.completedRegularSlots = 10;
    const outgoing = userPlayer(state, 6);
    outgoing.summaryRatings.overallRating = 84;
    const incoming = partnerPlayer(state, 1, 4);
    incoming.summaryRatings.overallRating = 86;
    const offer = offerFor(state, { outgoing, incoming, partnerIndex: 1, offerId: 'offer-bargain' });
    state.incomingTradeOffers = [offer];

    const outcome = setSettings(state, { incomingOffers: 'auto-accept' });
    expect(outcome.result.status).toBe('accepted');
    const logged = outcome.state.incomingTradeOffers.find((entry) => entry.offerId === 'offer-bargain');
    expect(logged?.status).toBe('accepted');
    expect(logged?.resolvedBy).toBe('staff');
    const moved = outcome.state.players.find((player) => player.playerId === incoming.playerId);
    expect(moved?.teamId).toBe(outcome.state.userTeamId);
    expect(outcome.result.summary).toContain('auto-accepted 1 incoming offer');
  });

  test('auto-accept refuses a worse swap when the outgoing package already has negative value', () => {
    const build = (incomingOverall: number) => {
      const state = buildLeague();
      state.season.completedRegularSlots = 10;
      const outgoing = userPlayer(state, 6);
      outgoing.summaryRatings.overallRating = 62;
      outgoing.contract.salaryDollars = 55_000_000;
      outgoing.contract.yearsRemaining = 4;
      const incoming = partnerPlayer(state, 1, 4);
      incoming.summaryRatings.overallRating = incomingOverall;
      incoming.contract.salaryDollars = 58_000_000;
      incoming.contract.yearsRemaining = 4;
      const offer = offerFor(state, { outgoing, incoming, partnerIndex: 1, offerId: `offer-negative-${String(incomingOverall)}` });
      state.incomingTradeOffers = [offer];
      return { state, offer, incoming };
    };

    // Shedding a bad contract for an even worse one is a loss, not a bargain:
    // staff must not read the negative outgoing value as a free 100% gain.
    const losing = build(63);
    const losingEval = universeUserTradeEvaluation(losing.state, losing.offer.proposal);
    expect(losingEval?.outgoingValue).toBeLessThan(0);
    expect(losingEval?.netGain).toBeLessThan(0);
    const refused = setSettings(losing.state, { incomingOffers: 'auto-accept' });
    expect(refused.state.incomingTradeOffers[0]?.status).toBe('pending');
    expect(refused.state.players.find((player) => player.playerId === losing.incoming.playerId)?.teamId).not.toBe(refused.state.userTeamId);

    // The need-fill verdict prices the same negative-value shed by magnitude:
    // a worse contract coming back declines, a better player coming back keeps.
    const needBuild = (incomingSalary: number, offerId: string) => {
      const state = buildLeague();
      state.season.completedRegularSlots = 10;
      const hurt = userPlayer(state, 2);
      const teamHealth = state.season.health[state.userTeamId];
      if (teamHealth === undefined) throw new Error('missing user health');
      teamHealth.players[hurt.playerId] = { ...teamHealth.players[hurt.playerId]!, injuryGamesRemaining: 20 };
      const outgoing = userPlayer(state, 6);
      outgoing.summaryRatings.overallRating = 62;
      outgoing.contract.salaryDollars = 55_000_000;
      outgoing.contract.yearsRemaining = 4;
      const incoming = partnerPlayer(state, 1, 2);
      incoming.summaryRatings.overallRating = 75;
      incoming.contract.salaryDollars = incomingSalary;
      incoming.contract.yearsRemaining = 4;
      const offer = offerFor(state, { outgoing, incoming, partnerIndex: 1, offerId });
      return { state, offer };
    };

    const worseBack = needBuild(95_000_000, 'offer-negative-worse');
    const worseEval = universeUserTradeEvaluation(worseBack.state, worseBack.offer.proposal);
    expect(worseEval?.outgoingValue).toBeLessThan(0);
    expect(worseEval?.netGain).toBeLessThan(0);
    expect(evaluateIncomingOfferNeed(worseBack.state, worseBack.offer).keep).toBe(false);

    const betterBack = needBuild(58_000_000, 'offer-negative-better');
    const betterEval = universeUserTradeEvaluation(betterBack.state, betterBack.offer.proposal);
    expect(betterEval?.outgoingValue).toBeLessThan(0);
    expect(betterEval?.netGain).toBeGreaterThan(0);
    expect(evaluateIncomingOfferNeed(betterBack.state, betterBack.offer).keep).toBe(true);
  });

  test('staff rests already scheduled for the next game count against the rest ceiling', () => {
    const state = buildLeague();
    const teamHealth = state.season.health[state.userTeamId];
    if (teamHealth === undefined) throw new Error('missing user health');
    teamHealth.trainingLoad = 20;
    for (const index of [0, 1, 2]) {
      const player = userPlayer(state, index);
      teamHealth.players[player.playerId] = { ...teamHealth.players[player.playerId]!, fatigue: 95 };
    }
    const restingCount = (candidate: UniverseState): number =>
      Object.values(candidate.season.health[candidate.userTeamId]?.players ?? {}).filter(
        (health) => health !== undefined && health.restUntilDay !== null && health.restUntilDay !== undefined,
      ).length;

    const first = setSettings(state, { autoHealth: true, aggressiveness: 'conservative' });
    const afterFirst = restingCount(first.state);
    expect(afterFirst).toBeGreaterThan(0);
    // Re-running staff duties for the same game must not stack another rest.
    const second = setSettings(first.state, { autoHealth: true, aggressiveness: 'conservative' });
    expect(restingCount(second.state)).toBe(afterFirst);
  });

  test('auto-accepted trades inside the sim loop are reported in staff notes', () => {
    const state = buildLeague();
    state.season.completedRegularSlots = 10;
    const outgoing = userPlayer(state, 6);
    outgoing.summaryRatings.overallRating = 84;
    const incoming = partnerPlayer(state, 1, 4);
    incoming.summaryRatings.overallRating = 86;
    const offer = offerFor(state, { outgoing, incoming, partnerIndex: 1, offerId: 'offer-sim-accept' });
    state.incomingTradeOffers = [offer];
    state.automation = settings({ incomingOffers: 'auto-accept' });

    const simulated = advanceUniverseRegular(state, 1, ENV.profile, ENV.context, { experiment: { skipDefaultAiMarket: true } });
    expect(simulated.staffNotes.some((note) => /auto-accepted \d+ incoming offers? during the simulation/.test(note))).toBe(true);
    expect(state.incomingTradeOffers.find((entry) => entry.offerId === 'offer-sim-accept')?.status).toBe('accepted');
  });

  test('first-round protection holds packages for the player in both directions', () => {
    const build = () => {
      const state = buildLeague();
      state.season.completedRegularSlots = 10;
      const outgoing = userPlayer(state, 6);
      outgoing.summaryRatings.overallRating = 84;
      const incoming = partnerPlayer(state, 1, 4);
      incoming.summaryRatings.overallRating = 86;
      const partner = state.teams[1];
      if (partner === undefined) throw new Error('missing partner team');
      const firstPick = state.draftAssets.find((asset) => asset.ownerTeamId === partner.teamId && asset.round === 1);
      if (firstPick === undefined) throw new Error('missing partner first-round pick');
      const base = offerFor(state, { outgoing, incoming, partnerIndex: 1, offerId: 'offer-first' });
      const offer = {
        ...base,
        proposal: { sides: [base.proposal.sides[0]!, { ...base.proposal.sides[1]!, assetIds: [firstPick.pickId] }] },
      };
      state.incomingTradeOffers = [offer];
      return { state };
    };

    const held = build();
    const heldOutcome = setSettings(held.state, { incomingOffers: 'auto-accept' });
    expect(heldOutcome.state.incomingTradeOffers[0]?.status).toBe('pending');

    // Decline direction: the same protection keeps a no-need package from
    // being auto-declined sight-unseen, and lifting it restores the filter.
    const declineState = buildLeague();
    declineState.season.completedRegularSlots = 10;
    const partner = declineState.teams[1];
    if (partner === undefined) throw new Error('missing partner team');
    const firstPick = declineState.draftAssets.find((asset) => asset.ownerTeamId === partner.teamId && asset.round === 1);
    if (firstPick === undefined) throw new Error('missing partner first-round pick');
    const base = offerFor(declineState, {
      outgoing: userPlayer(declineState, 7),
      incoming: partnerPlayer(declineState, 1, 0),
      partnerIndex: 1,
      offerId: 'offer-first-decline',
    });
    const declineOffer = {
      ...base,
      proposal: { sides: [base.proposal.sides[0]!, { ...base.proposal.sides[1]!, assetIds: [firstPick.pickId] }] },
    };
    declineState.automation = settings({ incomingOffers: 'decline-unneeded' });
    const heldVerdict = evaluateIncomingOfferNeed(declineState, declineOffer);
    expect(heldVerdict.keep).toBe(true);
    expect(heldVerdict.reason).toContain('first-round');
    declineState.automation = settings({ incomingOffers: 'decline-unneeded', protectFirstRoundPicks: false });
    expect(evaluateIncomingOfferNeed(declineState, declineOffer).keep).toBe(false);
  });

  test('aggressiveness moves the rest line: balanced rests at 75, conservative does not', () => {
    const build = (aggressiveness: 'balanced' | 'conservative') => {
      const state = buildLeague();
      const star = userPlayer(state, 0);
      const teamHealth = state.season.health[state.userTeamId];
      if (teamHealth === undefined) throw new Error('missing user health');
      teamHealth.trainingLoad = 20;
      teamHealth.players[star.playerId] = { ...teamHealth.players[star.playerId]!, fatigue: 75 };
      const outcome = setSettings(state, { autoHealth: true, aggressiveness });
      return outcome.state.season.health[state.userTeamId]?.players[star.playerId]?.restUntilDay ?? null;
    };

    expect(build('balanced')).not.toBeNull();
    expect(build('conservative')).toBeNull();
  });

  test('auto development focus chases the highest-upside young regular', () => {
    const state = buildLeague();
    const prospect = userPlayer(state, 3);
    prospect.age = 23;
    prospect.summaryRatings.overallRating = 68;
    prospect.potentialOverall = 82;
    const outcome = setSettings(state, { autoDevelopmentFocus: true });
    expect(outcome.result.status).toBe('accepted');
    expect(outcome.state.coaching.developmentPlayerId).toBe(prospect.playerId);
    expect(outcome.result.notes.some((note) => note.includes('development focus'))).toBe(true);

    const manual = buildLeague();
    const manualOutcome = setSettings(manual, {});
    expect(manualOutcome.state.coaching.developmentPlayerId ?? null).toBeNull();
  });

  test('a draft checkpoint holds delegated staff before draft night', () => {
    const state = buildLeague();
    state.phase = 'lottery-and-draft';
    const outcome = setSettings(state, { autoDraft: true, checkpointPhases: ['lottery-and-draft'] });
    expect(outcome.result.status).toBe('accepted');
    expect(outcome.state.phase).toBe('lottery-and-draft');
    expect(outcome.state.draft).toBeNull();
  });

  test('auto workouts fill the board before the draft and auto-draft signs UDFAs after', () => {
    const workedState = buildLeague();
    workedState.phase = 'lottery-and-draft';
    const worked = setSettings(workedState, { autoWorkouts: true });
    expect(worked.result.status).toBe('accepted');
    expect(worked.state.draft).not.toBeNull();
    expect(worked.state.draft?.workoutProspectIds.length).toBeGreaterThan(0);

    const draftedState = buildLeague();
    draftedState.phase = 'lottery-and-draft';
    const drafted = setSettings(draftedState, { autoDraft: true });
    expect(drafted.result.status).toBe('accepted');
    expect(drafted.state.draft?.completed).toBe(true);
    const signedIds = drafted.state.draft?.udfaSignedProspectIds ?? [];
    expect(signedIds.length).toBeGreaterThan(0);
    for (const playerId of signedIds) {
      expect(drafted.state.players.find((player) => String(player.playerId) === String(playerId))?.teamId).toBe(drafted.state.userTeamId);
    }
  });

  test('health staff rest a gassed star inside a quick-sim batch, not after it', () => {
    const state = buildLeague();
    const star = userPlayer(state, 0);
    const teamHealth = state.season.health[state.userTeamId];
    if (teamHealth === undefined) throw new Error('missing user health');
    teamHealth.trainingLoad = 20;
    teamHealth.players[star.playerId] = { ...teamHealth.players[star.playerId]!, fatigue: 97 };
    state.automation = settings({ autoHealth: true });

    const outcome = apply(state, { type: 'advance-hot-seat-regular', slots: 3, record: false });
    expect(outcome.result.status).toBe('accepted');
    // In-loop duties rest him before games of the batch (he sits at least
    // the first, when he is freshest on paper); a post-batch-only pass
    // would have let him play all three and rested him afterwards instead.
    expect(outcome.state.season.health[state.userTeamId]?.players[star.playerId]?.gamesPlayed).toBeLessThan(3);
    expect(outcome.result.notes.some((note) => note.includes('Staff scheduled rest'))).toBe(true);
    expect(universeStateSchema.parse(outcome.state)).toEqual(outcome.state);
  });

  test('presets round-trip through the settings command and read back by identity', () => {
    const handsOff = UNIVERSE_AUTOMATION_PRESETS.find((preset) => preset.id === 'hands-off');
    const balanced = UNIVERSE_AUTOMATION_PRESETS.find((preset) => preset.id === 'balanced-staff');
    if (handsOff === undefined || balanced === undefined) throw new Error('missing automation presets');
    expect(universeAutomationPresetIdOf(UNIVERSE_DEFAULT_AUTOMATION_SETTINGS)).toBe('manual');

    const state = buildLeague();
    const outcome = setSettings(state, handsOff.settings);
    expect(outcome.result.status).toBe('accepted');
    expect(universeAutomationPresetIdOf(universeAutomationSettingsOf(outcome.state))).toBe('hands-off');

    const balancedState = buildLeague();
    const balancedOutcome = setSettings(balancedState, balanced.settings);
    expect(universeAutomationPresetIdOf(universeAutomationSettingsOf(balancedOutcome.state))).toBe('balanced-staff');

    const custom = buildLeague();
    custom.automation = { ...UNIVERSE_DEFAULT_AUTOMATION_SETTINGS, autoHealth: true };
    expect(universeAutomationPresetIdOf(universeAutomationSettingsOf(custom))).toBe('custom');
  });
});

describe('standalone draft duties and guardrails', () => {
  test('udfa signings and summer-league invites run without auto-draft', () => {
    const state = buildLeague();
    state.phase = 'lottery-and-draft';
    const drafted = apply(state, { type: 'run-hot-seat-draft' });
    expect(drafted.result.status).toBe('accepted');
    expect(drafted.state.draft?.completed).toBe(true);
    expect(drafted.state.draft?.udfaSignedProspectIds).toHaveLength(0);

    const outcome = setSettings(drafted.state, { autoUdfaSignings: true, autoSummerLeagueInvites: true });
    expect(outcome.result.status).toBe('accepted');
    expect(outcome.state.draft?.udfaSignedProspectIds.length).toBeGreaterThan(0);
    expect(outcome.state.draft?.summerLeagueInviteIds.length).toBeGreaterThan(0);
    expect(outcome.result.summary).toContain('undrafted signings');
    expect(outcome.result.notes.some((note) => note.includes('summer league'))).toBe(true);
    expect(universeStateSchema.parse(outcome.state)).toEqual(outcome.state);
  });

  test('protect-star keeps franchise players out of staff auto-accept', () => {
    const state = buildLeague();
    state.season.completedRegularSlots = 10;
    const outgoing = userPlayer(state, 6);
    outgoing.summaryRatings.overallRating = 85;
    const incoming = partnerPlayer(state, 1, 4);
    incoming.summaryRatings.overallRating = 86;
    const offer = offerFor(state, { outgoing, incoming, partnerIndex: 1, offerId: 'offer-star-swap' });
    state.incomingTradeOffers = [offer];

    const held = setSettings(state, { incomingOffers: 'auto-accept' });
    expect(held.result.status).toBe('accepted');
    expect(held.state.incomingTradeOffers.find((entry) => entry.offerId === 'offer-star-swap')?.status).toBe('pending');

    const unprotected = setSettings(held.state, { incomingOffers: 'auto-accept', protectStarPlayers: false });
    expect(unprotected.result.status).toBe('accepted');
    expect(unprotected.state.incomingTradeOffers.find((entry) => entry.offerId === 'offer-star-swap')?.status).toBe('accepted');
    expect(universeStateSchema.parse(unprotected.state)).toEqual(unprotected.state);
  });

  test('auto-rotation honors role-promise floors only when respect is on', () => {
    const state = buildLeague();
    const bench = userPlayer(state, 6);
    state.rolePromises = { [String(bench.playerId)]: { teamId: state.userTeamId, role: 'rotation', minutes: 24 } };

    const respected = setSettings(state, { autoRotation: true });
    expect(respected.result.status).toBe('accepted');
    const respectedTargets = respected.state.coaching.minuteTargets ?? {};
    expect(respectedTargets[String(bench.playerId)] ?? 0).toBeGreaterThanOrEqual(24);
    expect(Object.values(respectedTargets).reduce((sum, minutes) => sum + minutes, 0)).toBe(240);

    const ignored = setSettings(state, { autoRotation: true, respectRolePromises: false });
    expect(ignored.result.status).toBe('accepted');
    const ignoredTargets = ignored.state.coaching.minuteTargets ?? {};
    expect(ignoredTargets[String(bench.playerId)] ?? 0).toBeLessThan(24);
    expect(universeStateSchema.parse(respected.state)).toEqual(respected.state);
  });

  test('auto coaching plan sets focus and program from the roster profile', () => {
    const state = buildLeague();
    const outcome = setSettings(state, { autoCoachingPlan: true });
    expect(outcome.result.status).toBe('accepted');
    expect(['skills', 'strength', 'recovery']).toContain(outcome.state.coaching.offseasonProgram ?? '');
    const focus = outcome.state.coaching.trainingFocus;
    expect(focus).toBeDefined();
    if (focus !== undefined && focus !== null) {
      expect(['shooting', 'defense', 'playmaking', 'rebounding', 'athleticism', 'iq']).toContain(focus);
    }
    expect(outcome.result.summary).toContain('practice plan');

    const again = setSettings(outcome.state, { autoCoachingPlan: true });
    expect(again.state.coaching).toEqual(outcome.state.coaching);
    expect(universeStateSchema.parse(outcome.state)).toEqual(outcome.state);
  });
});
