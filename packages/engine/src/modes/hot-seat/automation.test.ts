import { describe, expect, test } from 'bun:test';
import {
  HOT_SEAT_DEFAULT_AUTOMATION_SETTINGS,
  commandIdSchema,
  franchiseIdSchema,
  hotSeatStateSchema,
  playerIdSchema,
  playerVersionId,
  seedFromString,
  seedSchema,
  type HotSeatAutomationSettings,
  type HotSeatCommand,
  type HotSeatIncomingTradeOffer,
  type HotSeatPlayer,
  type HotSeatState,
  type Seed,
  type TradeProposal,
} from '@hoop-rush/data-contracts';
import { DEFAULT_ERA_SIM_PROFILE } from '@hoop-rush/test-fixtures';
import { createEngineContext } from '../../sim/kernel.ts';
import {
  applyHotSeatCommand,
  applyHotSeatStaffAutomation,
  autoCompleteHotSeatOffseason,
  createHotSeatState,
  createSyntheticHotSeatPlayer,
  defaultHotSeatStartingFive,
  hotSeatAutomationSettingsOf,
  hotSeatOffseasonBoard,
  hotSeatScheduleForState,
  seasonKeyForYear,
  startHotSeatOffseason,
  type HotSeatCommandEnvironment,
  type HotSeatInitialTeam,
} from './index.ts';

const RUN_SEED: Seed = seedSchema.parse('0123456789abcdef0123456789abcdef');
const NOW = '2026-01-01T00:00:00.000Z';
const ENV: HotSeatCommandEnvironment = {
  nowIso: NOW,
  profile: DEFAULT_ERA_SIM_PROFILE,
  context: createEngineContext(),
};

function testSeed(label: string): Seed {
  return seedSchema.parse(seedFromString(`hot-seat-automation-test:${label}`));
}

function buildLeague(input: { readonly variant?: HotSeatState['variant'] } = {}): HotSeatState {
  const seasonYear = 2026;
  const seasonKey = seasonKeyForYear(seasonYear);
  const teams: HotSeatInitialTeam[] = Array.from({ length: 6 }, (_, teamIndex) => ({
    teamId: franchiseIdSchema.parse(`team-0${String(teamIndex)}`),
    displayName: `Team ${String(teamIndex)}`,
    abbreviation: `T${String(teamIndex)}`,
    conference: teamIndex < 3 ? 'east' : 'west',
  }));
  const userOveralls = [88, 84, 82, 68, 67, 65, 66, 69];
  const userYears = [4, 1, 2, 3, 3, 2, 2, 2];
  const primaryPositions = ['PG', 'SG', 'SF', 'PF', 'C', 'PG', 'SG', 'SF'] as const;
  const players: HotSeatPlayer[] = [];
  for (const team of teams) {
    for (let playerIndex = 0; playerIndex < 8; playerIndex += 1) {
      const playerId = playerIdSchema.parse(`player-${team.teamId}-${String(playerIndex)}`);
      const primary = primaryPositions[playerIndex] ?? 'SF';
      const isUser = team.teamId === teams[0]?.teamId;
      const overall = isUser
        ? (userOveralls[playerIndex] ?? 65)
        : 68 + ((playerIndex + Number(team.teamId.slice(-1))) % 14);
      players.push(
        createSyntheticHotSeatPlayer({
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
  return createHotSeatState({
    runId: 'hot-seat-automation-test',
    runSeed: RUN_SEED,
    nowIso: NOW,
    seasonYear,
    userTeamId: teams[0]?.teamId ?? franchiseIdSchema.parse('team-00'),
    ...(input.variant === undefined ? {} : { variant: input.variant }),
    teams,
    players,
  });
}

let commandCounter = 0;
function apply(state: HotSeatState, payload: Record<string, unknown>) {
  commandCounter += 1;
  const command = {
    ...payload,
    commandId: commandIdSchema.parse(`automation-cmd-${String(commandCounter)}`),
    runId: state.runId,
    expectedRevision: state.revision,
  } as unknown as HotSeatCommand;
  return applyHotSeatCommand(state, command, ENV);
}

function settings(patch: Partial<HotSeatAutomationSettings> = {}): HotSeatAutomationSettings {
  return { ...HOT_SEAT_DEFAULT_AUTOMATION_SETTINGS, ...patch };
}

function setSettings(state: HotSeatState, patch: Partial<HotSeatAutomationSettings>) {
  return apply(state, {
    type: 'set-hot-seat-automation-settings',
    settings: settings(patch),
  });
}

function userPlayer(state: HotSeatState, index: number): HotSeatPlayer {
  const player = state.players.find(
    (entry) => entry.playerId === `player-${state.userTeamId}-${String(index)}`,
  );
  if (player === undefined) throw new Error(`missing user player ${String(index)}`);
  return player;
}

function partnerPlayer(
  state: HotSeatState,
  partnerIndex: number,
  playerIndex: number,
): HotSeatPlayer {
  const partner = state.teams[partnerIndex];
  if (partner === undefined) throw new Error('missing partner');
  const player = state.players.find(
    (entry) => entry.playerId === `player-${partner.teamId}-${String(playerIndex)}`,
  );
  if (player === undefined) throw new Error('missing partner player');
  return player;
}

function offerFor(
  state: HotSeatState,
  input: {
    readonly outgoing: HotSeatPlayer;
    readonly incoming: HotSeatPlayer;
    readonly partnerIndex: number;
    readonly offerId?: string;
  },
): HotSeatIncomingTradeOffer {
  const partner = state.teams[input.partnerIndex];
  if (partner === undefined) throw new Error('missing partner');
  const proposal: TradeProposal = {
    sides: [
      {
        teamId: state.userTeamId,
        playerIds: [input.outgoing.playerId],
        assetIds: [],
      },
      {
        teamId: partner.teamId,
        playerIds: [input.incoming.playerId],
        assetIds: [],
      },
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
    expect(state.automation).toEqual(HOT_SEAT_DEFAULT_AUTOMATION_SETTINGS);
    const legacy = structuredClone(state) as HotSeatState & { automation?: unknown };
    delete legacy.automation;
    const parsed = hotSeatStateSchema.parse(legacy);
    expect(parsed.automation).toBeUndefined();
    expect(hotSeatAutomationSettingsOf(parsed)).toEqual(HOT_SEAT_DEFAULT_AUTOMATION_SETTINGS);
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
    } as unknown as HotSeatState['automation'];
    const parsedOldPolicy = hotSeatStateSchema.parse(oldPolicy);
    expect(hotSeatAutomationSettingsOf(parsedOldPolicy)).toMatchObject({
      autoDraft: false,
      autoRotation: false,
      autoHealth: false,
    });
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
    expect(hotSeatAutomationSettingsOf(outcome.state)).toEqual(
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
    expect(hotSeatStateSchema.parse(outcome.state)).toEqual(outcome.state);
  });

  test('decline-all auto-declines pending offers, logs the staff reason, and leaves rosters untouched', () => {
    const state = buildLeague();
    state.season.completedRegularSlots = 10;
    const outgoing = userPlayer(state, 6);
    const incoming = partnerPlayer(state, 1, 4);
    const offer = offerFor(state, { outgoing, incoming, partnerIndex: 1, offerId: 'offer-all' });
    state.incomingTradeOffers = [offer];
    const before = new Map<string, string>(
      state.players.map((player) => [String(player.playerId), String(player.teamId)]),
    );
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
    expect(hotSeatStateSchema.parse(outcome.state)).toEqual(outcome.state);
  });

  test('decline-unneeded keeps need-fillers and declines offers that miss a roster hole', () => {
    const state = buildLeague();
    state.season.completedRegularSlots = 10;
    const benchGuard = userPlayer(state, 6);
    const benchWing = userPlayer(state, 7);
    const partnerGuard = partnerPlayer(state, 1, 0);
    const partnerBig = partnerPlayer(state, 1, 4);
    const noNeed = offerFor(state, {
      outgoing: benchGuard,
      incoming: partnerGuard,
      partnerIndex: 1,
      offerId: 'offer-no-need',
    });
    // A second offer adds big-man depth, which the user roster is short on,
    // so staff leaves it for the player to review.
    const needed = offerFor(state, {
      outgoing: benchWing,
      incoming: partnerBig,
      partnerIndex: 1,
      offerId: 'offer-need',
    });
    state.incomingTradeOffers = [noNeed, needed];
    const outcome = setSettings(state, { incomingOffers: 'decline-unneeded' });
    expect(outcome.result.status).toBe('accepted');
    const afterNoNeed = outcome.state.incomingTradeOffers.find(
      (entry) => entry.offerId === 'offer-no-need',
    );
    const afterNeed = outcome.state.incomingTradeOffers.find(
      (entry) => entry.offerId === 'offer-need',
    );
    expect(afterNoNeed?.status).toBe('declined');
    expect(afterNoNeed?.resolvedBy).toBe('staff');
    expect(afterNoNeed?.resolutionNote).toContain('need');
    expect(afterNeed?.status).toBe('pending');
    expect(afterNeed?.resolvedBy).toBeUndefined();
    expect(hotSeatStateSchema.parse(outcome.state)).toEqual(outcome.state);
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
    expect(
      outcome.state.offseason?.extensions.filter(
        (entry) => entry.teamId === outcome.state.userTeamId,
      ),
    ).toHaveLength(0);
    const board = hotSeatOffseasonBoard(outcome.state);
    expect(board?.pendingOptions).toHaveLength(0);
    expect(
      board?.extensionCandidates.some(
        (candidate) =>
          candidate.playerId === userPlayer(outcome.state, 2).playerId && !candidate.offered,
      ),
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
    expect(
      delegated.state.offseason?.extensions.filter(
        (entry) => entry.teamId === delegated.state.userTeamId,
      ),
    ).toHaveLength(0);

    const advanced = apply(delegated.state, { type: 'advance-hot-seat-offseason-step' });
    expect(advanced.result.status).toBe('accepted');
    expect(advanced.state.offseason?.completed).toBe(true);
    expect(advanced.state.offseason?.waves).toHaveLength(3);
    expect(advanced.state.phase).toBe('progression-and-retirements');
    expect(advanced.result.notes.some((note) => note.includes('Staff resolved'))).toBe(true);
    expect(advanced.result.summary).toContain('Staff completed the offseason');
    expect(hotSeatStateSchema.parse(advanced.state)).toEqual(advanced.state);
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
    expect(hotSeatStateSchema.parse(outcome.state)).toEqual(outcome.state);
  });

  test('legacy session delegation reads as delegated duties until the new policy is saved', () => {
    const created = buildLeague();
    created.phase = 'options-extensions-fa';
    const session = startHotSeatOffseason(created);
    const state = structuredClone(created) as HotSeatState & { automation?: unknown };
    delete state.automation;
    state.offseason = { ...session, delegated: true };
    expect(hotSeatAutomationSettingsOf(state)).toMatchObject({
      offseasonOptions: true,
      offseasonExtensions: true,
      offseasonFreeAgency: true,
      autoCompleteOffseason: false,
    });
    const saved = setSettings(state, {});
    expect(saved.result.status).toBe('accepted');
    expect(saved.state.offseason?.delegated).toBe(false);
    expect(hotSeatAutomationSettingsOf(saved.state).offseasonOptions).toBe(false);
  });

  test('a live offer holds a staff-completed offseason while the offer pause is on', () => {
    const base = buildLeague();
    base.phase = 'options-extensions-fa';
    startHotSeatOffseason(base);
    autoCompleteHotSeatOffseason(base);
    expect(base.offseason?.completed).toBe(true);
    base.season.completedRegularSlots = 0;
    const outgoing = userPlayer(base, 6);
    const incoming = partnerPlayer(base, 1, 4);
    const liveOffer: HotSeatIncomingTradeOffer = {
      ...offerFor(base, { outgoing, incoming, partnerIndex: 1, offerId: 'offer-live' }),
      marketWindow: 'offseason',
      createdSlot: null,
      expiresSlot: null,
    };
    base.incomingTradeOffers = [liveOffer];

    const review = apply(base, {
      type: 'set-hot-seat-automation-settings',
      settings: settings({
        autoCompleteOffseason: true,
        pauseOnLiveOffer: true,
        incomingOffers: 'review',
      }),
    });
    expect(review.result.status).toBe('accepted');
    expect(review.state.phase).toBe('options-extensions-fa');
    expect(review.state.incomingTradeOffers[0]?.status).toBe('pending');

    const declined = apply(review.state, {
      type: 'respond-hot-seat-incoming-offer',
      offerId: 'offer-live',
      action: 'decline',
    });
    expect(declined.result.status).toBe('accepted');
    expect(declined.state.phase).toBe('progression-and-retirements');

    const noPause = apply(base, {
      type: 'set-hot-seat-automation-settings',
      settings: settings({
        autoCompleteOffseason: true,
        pauseOnLiveOffer: false,
        incomingOffers: 'review',
      }),
    });
    expect(noPause.result.status).toBe('accepted');
    expect(noPause.state.phase).toBe('progression-and-retirements');
  });

  test('auto-roll never completes a historical grade sheet for the player', () => {
    const state = buildLeague({ variant: 'historical' });
    state.phase = 'next-season-setup';
    const outcome = setSettings(state, { autoProgression: true, autoNextSeason: true });
    expect(outcome.result.status).toBe('accepted');
    expect(outcome.state.phase).toBe('next-season-setup');
    expect(outcome.state.seasonYear).toBe(2026);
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
      expect(outcome.state.draft?.lotteryRevealCount).toBe(
        outcome.state.draft?.lottery.reveal.length ?? -1,
      );
      expect(outcome.result.summary).toContain('Staff ran the draft');
      expect(hotSeatStateSchema.parse(outcome.state)).toEqual(outcome.state);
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
    const outcome = applyHotSeatStaffAutomation(state);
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
    state.coaching.minuteTargets = Object.fromEntries(
      roster.map((player, index) => [player.playerId, index < 5 ? 48 : 0]),
    );
    const off = setSettings(state, {});
    expect(off.result.status).toBe('accepted');
    expect(off.state.coaching.startingFive).toEqual([...manualFive]);

    const first = setSettings(state, { autoRotation: true });
    const second = setSettings(structuredClone(state), { autoRotation: true });
    expect(first.result.status).toBe('accepted');
    expect(first.state.coaching.startingFive).toEqual(defaultHotSeatStartingFive(roster));
    expect(
      Object.values(first.state.coaching.minuteTargets ?? {}).reduce(
        (sum, minutes) => sum + minutes,
        0,
      ),
    ).toBe(240);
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
    teamHealth.players[star.playerId] = {
      ...teamHealth.players[star.playerId]!,
      fatigue: 90,
    };
    const nextGame = hotSeatScheduleForState(state).find(
      (game) =>
        game.slot > state.season.completedRegularSlots &&
        (game.homeTeamId === state.userTeamId || game.awayTeamId === state.userTeamId),
    );
    if (nextGame === undefined) throw new Error('missing next user game');

    const off = setSettings(state, {});
    expect(off.result.status).toBe('accepted');
    expect(off.state.coaching.trainingIntensity).not.toBe('light');
    expect(off.state.season.health[state.userTeamId]?.players[star.playerId]?.restUntilDay).toBe(
      null,
    );

    const first = setSettings(state, { autoHealth: true });
    const second = setSettings(structuredClone(state), { autoHealth: true });
    for (const outcome of [first, second]) {
      expect(outcome.result.status).toBe('accepted');
      expect(outcome.state.coaching.trainingIntensity).toBe('light');
      expect(
        outcome.state.season.health[state.userTeamId]?.players[star.playerId]?.restUntilDay,
      ).toBe(nextGame.dayOffset);
      expect(outcome.result.summary).toContain('Staff scheduled rest');
      expect(hotSeatStateSchema.parse(outcome.state)).toEqual(outcome.state);
    }
    expect(first.state.coaching).toEqual(second.state.coaching);
    expect(first.state.season.health[state.userTeamId]).toEqual(
      second.state.season.health[state.userTeamId],
    );

    const calm = buildLeague();
    const calmHealth = calm.season.health[calm.userTeamId];
    if (calmHealth === undefined) throw new Error('missing calm health');
    calmHealth.trainingLoad = 40;
    const calmOutcome = setSettings(calm, { autoHealth: true });
    expect(calmOutcome.result.status).toBe('accepted');
    expect(calmOutcome.state.coaching.trainingIntensity).not.toBe('light');
    for (const entry of Object.values(
      calmOutcome.state.season.health[calm.userTeamId]?.players ?? {},
    )) {
      expect(entry.restUntilDay).toBeNull();
    }
  });
});
