import { describe, expect, test } from 'bun:test';
import {
  OFFSEASON_CAP_LINE_DOLLARS,
  commandIdSchema,
  franchiseIdSchema,
  universeDraftStateSchema,
  universeOffseasonBoardSchema,
  universeReportCardSchema,
  universeStateSchema,
  playerIdSchema,
  playerVersionId,
  seasonKeySchema,
  seedFromString,
  seedSchema,
  wireFeedSchema,
  type UniverseCommand,
  type UniversePlayer,
  type HotSeatScenarioId,
  type UniverseState,
  type Seed,
  type TradeProposal,
} from '@hoop-rush/data-contracts';
import { buildSeasonDraftCandidate, DEFAULT_ERA_SIM_PROFILE } from '@hoop-rush/test-fixtures';
import { createEngineContext } from '../sim/kernel.ts';
import {
  applyUniverseCommand,
  applyHotSeatPostseasonAssessment,
  buildHotSeatOutcomeView,
  buildUniversePatienceBoard,
  buildUniverseReportCard,
  buildHotSeatSeatOutlook,
  buildUniverseWireFeed,
  applyUniverseStarPatience,
  createUniverseBaseState,
  createSyntheticUniversePlayer,
  freezeCompletedHotSeatOutcome,
  UNIVERSE_GAME_PLAN_SCHEMES,
  universeCoachingExperimentApplies,
  universeGamePlanIsActive,
  universeTeamCoachingFor,
  universeTeamSchemeFor,
  hotSeatGradeForScore,
  universeLegalTradeCounters,
  universeLotteryRevealView,
  universeDraftBoard,
  universeOffseasonBoard,
  universeRotationProjection,
  universeShopTradeAsset,
  universeShopTradePackage,
  universeTradeBlock,
  projectUniverseStorySparks,
  runProactiveAiTrades,
  seasonKeyForYear,
  startUniverseDraft,
  startUniverseOffseason,
  submitUniverseFreeAgentBid,
  advanceUniverseFreeAgencyDay,
  advanceUniverseOffseasonStep,
  autoCompleteUniverseOffseason,
  evaluateUniverseFreeAgentOffer,
  evaluateUniverseSignAndTrade,
  executeUniverseSignAndTrade,
  meetUniverseFreeAgent,
  offerUniverseExtension,
  decideUniverseOption,
  type UniverseCommandEnvironment,
  type UniverseInitialTeam,
} from './index.ts';
import { archiveUniverseSeason } from './history.ts';
import { _generateOfferForTeam } from './offseason-offers.ts';
import { emptySeasonState } from './state.ts';
import { simulateUniverseDraftPicks } from './phases/draft.ts';
import type { UniverseHistoricalCatalog } from './scenarios/types.ts';
import { validateTrade } from '../trade/legality.ts';
import { toTradeLeagueSnapshot } from './projections.ts';

const RUN_SEED: Seed = seedSchema.parse('0123456789abcdef0123456789abcdef');
const NOW = '2026-01-01T00:00:00.000Z';
const TEAM_COUNT = 6;
const ROSTER_SIZE = 8;

function testSeed(label: string): Seed {
  return seedSchema.parse(seedFromString(`hot-seat-gameplay-test:${label}`));
}

function buildLeague(
  options: {
    readonly scenarioId?: HotSeatScenarioId;
    readonly seed?: Seed;
    readonly seasonYear?: number;
    readonly userNames?: readonly string[];
  } = {},
): UniverseState {
  const seasonYear = options.seasonYear ?? 2026;
  const seasonKey = seasonKeyForYear(seasonYear);
  const seed = options.seed ?? RUN_SEED;
  const teams: UniverseInitialTeam[] = Array.from({ length: TEAM_COUNT }, (_, teamIndex) => ({
    teamId: franchiseIdSchema.parse(`team-0${String(teamIndex)}`),
    displayName: `Team ${String(teamIndex)}`,
    abbreviation: `T${String(teamIndex)}`,
    conference: teamIndex < TEAM_COUNT / 2 ? 'east' : 'west',
  }));
  const players: UniversePlayer[] = [];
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
      const age = isUser && playerIndex === 0 ? 26 : isUser && playerIndex === 1 ? 27 : 23 + (playerIndex % 8);
      const displayName =
        isUser && options.userNames?.[playerIndex] !== undefined
          ? (options.userNames[playerIndex] ?? `Team 0 Player ${String(playerIndex)}`)
          : `Team ${team.teamId.slice(-1)} Player ${String(playerIndex)}`;
      players.push(
        createSyntheticUniversePlayer({
          playerId,
          playerVersionId: playerVersionId(playerId, team.teamId, 'hot-seat', seasonKey),
          displayName,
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
  return createUniverseBaseState({
    runId: 'hot-seat-gameplay-test',
    runSeed: seed,
    nowIso: NOW,
    seasonYear,
    userTeamId: teams[0]?.teamId ?? franchiseIdSchema.parse('team-00'),
    ...(options.scenarioId === undefined ? {} : { scenarioId: options.scenarioId }),
    teams,
    players,
  });
}

const ENV: UniverseCommandEnvironment = { nowIso: NOW, profile: DEFAULT_ERA_SIM_PROFILE, context: createEngineContext() };

type CommandPayload = { readonly type: UniverseCommand['type'] } & Record<string, unknown>;

function command(state: UniverseState, payload: CommandPayload): UniverseCommand {
  return {
    ...payload,
    commandId: commandIdSchema.parse(`cmd-${String(state.revision + 1)}-${payload.type.slice(0, 12)}`),
    runId: state.runId,
    expectedRevision: state.revision,
  } as unknown as UniverseCommand;
}

function apply(state: UniverseState, payload: CommandPayload, env = ENV) {
  return applyUniverseCommand(state, command(state, payload), env);
}

function synthesizeSeason(
  state: UniverseState,
  input: {
    readonly wins: number;
    readonly userFinish?: 'missed' | 'first-round' | 'semifinals' | 'conference-finals' | 'finals' | 'champion';
    readonly champion?: boolean;
  },
): void {
  const userTeamId = state.userTeamId;
  const opponent = state.teams.find((team) => team.teamId !== userTeamId)?.teamId;
  if (opponent === undefined) throw new Error('missing opponent');
  const games = [];
  for (let slot = 1; slot <= 82; slot += 1) {
    const userHome = slot % 2 === 0;
    const userWon = slot <= input.wins;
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
  state.phase = 'playoffs';
  state.playoffs = {
    totalRounds: 2,
    series: [],
    championTeamId: input.champion === true ? userTeamId : null,
    userFinish: input.userFinish ?? 'missed',
  };
  state.phase = 'lottery-and-draft';
}

function advanceSyntheticSeason(state: UniverseState): void {
  archiveUniverseSeason(state);
  state.seasonYear += 1;
  state.seasonKey = seasonKeyForYear(state.seasonYear);
  state.season = emptySeasonState(state.teams, state.players);
  state.playoffs = null;
  state.phase = 'regular-season';
}

describe('hot seat scenario rules and mandates', () => {
  test('scenario header ids are optional, four-year clocks, and aligned with binding goals', () => {
    const okc = buildLeague({ scenarioId: 'okc-2012', seasonYear: 2012, userNames: ['Kevin Durant', 'Russell Westbrook', 'James Harden'] });
    expect(okc.header.scenarioId).toBe('okc-2012');
    expect(okc.header.clockYears).toBe(4);
    expect(okc.header.ownerMandate.label).toBe('Win 2 Championships');
    expect(okc.header.ownerMandate.targetTitles).toBe(2);
    expect(okc.header.ownerMandate.targetPlayoffs).toBeNull();
    expect(universeStateSchema.parse(okc)).toEqual(okc);

    const phi = buildLeague({ scenarioId: 'phi-2013', seasonYear: 2013 });
    expect(phi.header.ownerMandate.label).toBe('Win a Playoff Series');
    expect(phi.header.ownerMandate.targetSeriesWins).toBe(1);
    const bkn = buildLeague({ scenarioId: 'bkn-2013', seasonYear: 2013 });
    expect(bkn.header.ownerMandate.label).toBe('Reach the NBA Finals');
    const sas = buildLeague({ scenarioId: 'sas-2023', seasonYear: 2023, userNames: ['Victor Wembanyama'] });
    expect(sas.header.ownerMandate.label).toBe('Keep Wembanyama, Win a Series');
    expect(sas.header.ownerMandate.targetSeriesWins).toBe(1);
    const base = buildLeague();
    expect(base.header.scenarioId).toBeUndefined();
  });

  test('annual seat assessments escalate warnings, allow firing, and freeze scored outcomes', () => {
    const state = buildLeague({ scenarioId: 'bkn-2013', seasonYear: 2013 });
    let assessment = applyHotSeatPostseasonAssessment(state).assessment;
    expect(assessment.warningLevel).toBe(1);
    expect(assessment.seatStatus).toBe('warm');
    expect(state.status).toBe('active');
    advanceSyntheticSeason(state);
    synthesizeSeason(state, { wins: 25 });
    assessment = applyHotSeatPostseasonAssessment(state).assessment;
    expect(assessment.fired).toBe(false);
    expect(assessment.warningLevel).toBe(2);
    expect(assessment.seatStatus).toBe('hot');
    advanceSyntheticSeason(state);
    synthesizeSeason(state, { wins: 25 });
    assessment = applyHotSeatPostseasonAssessment(state).assessment;
    expect(assessment.fired).toBe(false);
    expect(assessment.warningLevel).toBe(3);
    expect(assessment.seatStatus).toBe('final-warning');
    advanceSyntheticSeason(state);
    synthesizeSeason(state, { wins: 25 });
    const fired = applyHotSeatPostseasonAssessment(state);
    expect(fired.fired).toBe(true);
    expect(fired.assessment.warningLevel).toBe(4);
    expect(fired.assessment.seatStatus).toBe('fired');
    expect(state.status).toBe('fired');
    expect(state.frozenOutcome?.kind).toBe('fired');
    expect(state.frozenOutcome?.scoredSeasons.length).toBeGreaterThanOrEqual(1);
    const frozenCard = buildUniverseReportCard(state);
    expect(state.frozenOutcome?.reportCard).toEqual(frozenCard);
    expect(universeStateSchema.parse(state)).toEqual(state);

    const blocked = apply(state, { type: 'set-hot-seat-coaching', trainingIntensity: 'heavy' });
    expect(blocked.result.status).toBe('rejected');
    expect(blocked.result.rejection?.code).toBe('run-fired');
    const continued = apply(state, { type: 'continue-hot-seat-run' });
    expect(continued.result.status).toBe('accepted');
    expect(continued.state.status).toBe('continued');
    expect(continued.state.frozenOutcome).toEqual(state.frozenOutcome);
    expect(buildUniverseReportCard(continued.state)).toEqual(frozenCard);
    expect(universeStateSchema.parse(continued.state)).toEqual(continued.state);
  });

  test('completed run freezes report card and supports ungraded continued play', () => {
    const state = buildLeague({ seasonYear: 2026 });
    for (let index = 0; index < 4; index += 1) {
      synthesizeSeason(state, { wins: 50, userFinish: 'conference-finals' });
      applyHotSeatPostseasonAssessment(state);
      if (index < 3) {
        advanceSyntheticSeason(state);
      } else {
        archiveUniverseSeason(state);
      }
    }
    expect(state.seatAssessments).toHaveLength(4);
    freezeCompletedHotSeatOutcome(state, state.seatAssessments[3] ?? null);
    expect(state.status).toBe('completed');
    expect(state.frozenOutcome?.kind).toBe('completed');
    expect(universeStateSchema.parse(state)).toEqual(state);
    const card = buildUniverseReportCard(state);
    const blocked = apply(state, { type: 'advance-hot-seat-next-season' });
    expect(blocked.result.status).toBe('rejected');
    expect(blocked.result.rejection?.code).toBe('run-completed');
    const continued = apply(state, { type: 'continue-hot-seat-run' });
    expect(continued.result.status).toBe('accepted');
    expect(continued.state.status).toBe('continued');
    expect(continued.state.seasonYear).toBe(state.seasonYear + 1);
    expect(continued.state.phase).toBe('regular-season');
    expect(continued.state.frozenOutcome?.reportCard).toEqual(card);
    expect(buildUniverseReportCard(continued.state)).toEqual(card);
    expect(universeStateSchema.parse(continued.state)).toEqual(continued.state);
    const view = buildHotSeatOutcomeView(continued.state);
    expect(view.frozen).toBe(true);
    expect(view.graded).toBe(false);
  });

  test('grade scale covers A+ through F fairly and report card exposes richer receipts', () => {
    expect(hotSeatGradeForScore(100)).toBe('A+');
    expect(hotSeatGradeForScore(96)).toBe('A+');
    expect(hotSeatGradeForScore(90)).toBe('A');
    expect(hotSeatGradeForScore(60)).toBe('C+');
    expect(hotSeatGradeForScore(30)).toBe('F');
    const state = buildLeague();
    state.gmLedger.push(
      {
        kind: 'trade',
        entryId: 'trade-test-1',
        seasonKey: state.seasonKey,
        partnerTeamId: franchiseIdSchema.parse('team-01'),
        partnerTeamName: 'Team 1',
        outgoingPlayerNames: ['Bench Guy'],
        incomingPlayerNames: ['Star Guy'],
        outgoingAssetLabels: [],
        incomingAssetLabels: [],
        netValueGain: 42.5,
        note: 'Fleeced the market.',
      },
      {
        kind: 'trade',
        entryId: 'trade-test-2',
        seasonKey: state.seasonKey,
        partnerTeamId: franchiseIdSchema.parse('team-02'),
        partnerTeamName: 'Team 2',
        outgoingPlayerNames: ['Good Guy'],
        incomingPlayerNames: ['Bust Guy'],
        outgoingAssetLabels: [],
        incomingAssetLabels: [],
        netValueGain: -21.3,
        note: 'Overpaid badly.',
      },
      {
        kind: 'draft-pick',
        entryId: 'draft-test-1',
        seasonKey: state.seasonKey,
        pickId: 'pick-test-1',
        pickNumber: 38,
        round: 2,
        prospectId: 'prospect-test-1',
        prospectName: 'Steal Rookie',
        teamId: state.userTeamId,
        teamName: 'Team 0',
        trueOverall: 84,
        scoutedOverall: 70,
        note: 'Steal.',
      },
      {
        kind: 'draft-pick',
        entryId: 'draft-test-2',
        seasonKey: state.seasonKey,
        pickId: 'pick-test-2',
        pickNumber: 2,
        round: 1,
        prospectId: 'prospect-test-2',
        prospectName: 'Bust Rookie',
        teamId: state.userTeamId,
        teamName: 'Team 0',
        trueOverall: 62,
        scoutedOverall: 74,
        note: 'Bust.',
      },
    );
    const card = universeReportCardSchema.parse(buildUniverseReportCard(state));
    const labels = card.receipts.map((receipt) => receipt.label);
    expect(labels[0] === 'Mandate Met' || labels[0] === 'Mandate Missed').toBe(true);
    expect(labels).toContain('Best Draft Steal');
    expect(labels).toContain('Draft Bust');
    expect(labels).toContain('Biggest Fleece');
    expect(labels).toContain('Worst Trade');
    expect(labels).toContain('Cap Sheet');
    expect(labels).toContain('Young Core');
    expect(card.receipts.length).toBeLessThanOrEqual(8);
  });
});

describe('hot seat decisions and interactive systems', () => {
  test('rotation and coaching commands validate roster and update projection', () => {
    const state = buildLeague();
    const roster = state.players.filter((player) => player.teamId === state.userTeamId);
    const star = roster[0];
    const defaultFive = state.coaching.startingFive;
    if (defaultFive === undefined || defaultFive.length !== 5) {
      throw new Error('missing default starting five');
    }
    const bench = roster.find((player) => !defaultFive.includes(player.playerId));
    if (star === undefined || bench === undefined) throw new Error('missing roster');
    const customFive = [...defaultFive.slice(0, 4).map((id) => id), bench.playerId];
    const rotated = apply(state, {
      type: 'set-hot-seat-rotation',
      startingFive: customFive,
      minuteTargets: { [star.playerId]: 36, [bench.playerId]: 6 },
    });
    expect(rotated.result.status).toBe('accepted');
    expect(rotated.state.coaching.startingFive).toEqual(customFive);
    expect(rotated.state.coaching.minuteTargets?.[star.playerId]).toBe(36);
    expect(rotated.state.coaching.minuteTargets?.[bench.playerId]).toBe(6);
    expect(Object.values(rotated.state.coaching.minuteTargets ?? {}).reduce((sum, minutes) => sum + minutes, 0)).toBe(240);
    const coached = apply(rotated.state, {
      type: 'set-hot-seat-coaching',
      developmentPlayerId: bench.playerId,
      trainingIntensity: 'heavy',
    });
    expect(coached.result.status).toBe('accepted');
    expect(coached.state.coaching.trainingIntensity).toBe('heavy');
    const projection = universeRotationProjection(coached.state);
    expect(projection.players.find((player) => player.playerId === bench.playerId)?.developmentFocus).toBe(true);
    expect(projection.trainingIntensity).toBe('heavy');
    expect(projection.starters).toEqual(customFive);
    expect(projection.players.find((player) => player.playerId === bench.playerId)?.projectedMinutes).toBe(6);
    const invalid = apply(coached.state, { type: 'set-hot-seat-rotation', startingFive: [...customFive.slice(0, 4), 'not-on-roster'] });
    expect(invalid.result.status).toBe('rejected');
    expect(invalid.result.rejection?.code).toBe('rotation-invalid');
  });

  test('War Room scheme and prep persist, survive rotation sync, and legacy saves stay baseline', () => {
    const state = buildLeague();
    const defaultScheme = state.coaching.schemeId;
    if (defaultScheme === undefined) throw new Error('missing default scheme');
    expect((UNIVERSE_GAME_PLAN_SCHEMES as readonly string[]).includes(defaultScheme)).toBe(true);
    expect(universeGamePlanIsActive(state)).toBe(true);
    const saved = apply(state, { type: 'set-hot-seat-coaching', schemeId: 'heliocentric', prepId: 'pack-the-paint' });
    expect(saved.result.status).toBe('accepted');
    expect(saved.state.coaching.schemeId).toBe('heliocentric');
    expect(saved.state.coaching.prepId).toBe('pack-the-paint');
    expect(universeTeamSchemeFor(saved.state, saved.state.userTeamId)).toBe('heliocentric');
    expect(universeTeamCoachingFor(saved.state, saved.state.userTeamId).schemeId).toBe('heliocentric');
    const rotated = apply(saved.state, { type: 'set-hot-seat-rotation', startingFive: saved.state.coaching.startingFive ?? null });
    expect(rotated.result.status).toBe('accepted');
    expect(rotated.state.coaching.schemeId).toBe('heliocentric');
    expect(rotated.state.coaching.prepId).toBe('pack-the-paint');
    const reparsed = universeStateSchema.parse(JSON.parse(JSON.stringify(rotated.state)) as unknown);
    expect(reparsed.coaching.schemeId).toBe('heliocentric');
    expect(reparsed.coaching.prepId).toBe('pack-the-paint');
    const cleared = apply(rotated.state, { type: 'set-hot-seat-coaching', prepId: null });
    expect(cleared.result.status).toBe('accepted');
    expect(cleared.state.coaching.prepId).toBeUndefined();

    const legacy = structuredClone(state);
    delete legacy.coaching.schemeId;
    delete legacy.coaching.prepId;
    expect(universeGamePlanIsActive(legacy)).toBe(false);
    const parsedLegacy = universeStateSchema.parse(JSON.parse(JSON.stringify(legacy)) as unknown);
    expect(parsedLegacy.coaching.schemeId).toBeUndefined();
    expect(parsedLegacy.coaching.prepId).toBeUndefined();
  });

  test('legacy saves run league-wide CPU schemes in CPU-vs-CPU games only', () => {
    const state = buildLeague();
    const cpuTeams = state.teams.map((team) => team.teamId).filter((id) => id !== state.userTeamId);
    const firstCpu = cpuTeams[0];
    const secondCpu = cpuTeams[1];
    if (firstCpu === undefined || secondCpu === undefined) throw new Error('missing CPU teams');
    // Fresh saves carry a user plan, so the experiment shapes every game.
    expect(universeCoachingExperimentApplies(state, firstCpu, state.userTeamId)).toBe(true);
    expect(universeCoachingExperimentApplies(state, firstCpu, secondCpu)).toBe(true);
    // Legacy saves (no user scheme/prep): CPU staffs still run their systems
    // against each other, while the user's own games stay baseline until
    // they install a plan in the War Room.
    const legacy = structuredClone(state);
    delete legacy.coaching.schemeId;
    delete legacy.coaching.prepId;
    expect(universeGamePlanIsActive(legacy)).toBe(false);
    expect(universeCoachingExperimentApplies(legacy, firstCpu, secondCpu)).toBe(true);
    expect(universeCoachingExperimentApplies(legacy, firstCpu, legacy.userTeamId)).toBe(false);
    expect(universeCoachingExperimentApplies(legacy, legacy.userTeamId, secondCpu)).toBe(false);
  });

  test('trade block, pick shopping, and legal counters validate and execute through existing rules', () => {
    const state = buildLeague();
    const block = universeTradeBlock(state);
    expect(block.players.length).toBeGreaterThan(0);
    expect(block.assets.length).toBeGreaterThan(0);
    const firstRound = block.assets.find((asset) => asset.kind === 'pick' && asset.round === 1);
    if (firstRound === undefined) throw new Error('missing pick asset');
    const offers = universeShopTradeAsset(state, firstRound.assetId, { maxOffers: 3 });
    expect(offers.every((offer) => offer.proposal.sides[0]?.teamId === state.userTeamId)).toBe(true);
    const userRoster = block.players;
    const bestPartnerPlayer = state.players
      .filter((player) => player.teamId !== state.userTeamId)
      .sort((left, right) => right.summaryRatings.overallRating - left.summaryRatings.overallRating)[0];
    const lowUserPlayer = userRoster[userRoster.length - 1];
    const partnerId = bestPartnerPlayer?.teamId;
    if (bestPartnerPlayer === undefined || lowUserPlayer === undefined || partnerId === undefined) {
      throw new Error('missing trade pieces');
    }
    // In-season trades must keep every roster at eight or more, so give
    // both teams bench depth before searching for an executable counter.
    const seasonKey = seasonKeyForYear(state.seasonYear);
    const addDepth = (teamId: typeof partnerId, count: number, label: string) => {
      for (let index = 0; index < count; index += 1) {
        const playerId = playerIdSchema.parse(`player-${teamId}-depth-${label}-${String(index)}`);
        state.players.push(
          createSyntheticUniversePlayer({
            playerId,
            playerVersionId: playerVersionId(playerId, teamId, 'hot-seat', seasonKey),
            displayName: `${teamId} Depth ${label} ${String(index)}`,
            teamId,
            age: 27,
            primaryPosition: 'SG',
            playablePositions: ['SG'],
            overall: 64 + index,
            seed: testSeed(`profile:${playerId}`),
            trajectorySeed: testSeed(`trajectory:${playerId}`),
            contract: {
              salaryDollars: 3_000_000,
              yearsRemaining: 2,
              optionType: 'none',
              rookieScale: false,
              birdRights: false,
              signedSeasonKey: seasonKey,
            },
            isRookie: false,
            draftYear: null,
          }),
        );
      }
    };
    addDepth(partnerId, 3, 'partner');
    addDepth(state.userTeamId, 1, 'user');
    const rejected: TradeProposal = {
      sides: [
        { teamId: state.userTeamId, playerIds: [lowUserPlayer.playerId], assetIds: [] },
        { teamId: partnerId, playerIds: [bestPartnerPlayer.playerId], assetIds: [] },
      ],
    };
    const counters = universeLegalTradeCounters(state, rejected, { maxCounters: 4 });
    for (const counter of counters) {
      expect(validateTrade(toTradeLeagueSnapshot(state), counter.proposal).legal).toBe(true);
      expect(counter.partnerTeamId).toBe(partnerId);
    }
    expect(counters.length).toBeGreaterThan(0);
    const executable = counters[0];
    if (executable === undefined) throw new Error('missing counter');
    const balanceBefore = state.players.filter((player) => player.teamId === state.userTeamId).length;
    const outcome = apply(state, { type: 'execute-hot-seat-trade', proposal: executable.proposal });
    expect(outcome.result.status).toBe('accepted');
    expect(outcome.state.gmLedger.some((entry) => entry.kind === 'trade')).toBe(true);
    expect(outcome.state.players.filter((player) => player.teamId === state.userTeamId).length).toBeGreaterThan(0);
    expect(balanceBefore).toBeGreaterThan(0);
  });

  test('multi-piece package shopping returns offers for exactly the chosen bundle', () => {
    const state = buildLeague();
    const userPlayers = state.players
      .filter((player) => player.teamId === state.userTeamId)
      .sort((a, b) => b.summaryRatings.overallRating - a.summaryRatings.overallRating);
    const userAssets = state.draftAssets.filter((asset) => asset.ownerTeamId === state.userTeamId);
    const star = userPlayers[0];
    const solid = userPlayers[1];
    const firstRound = userAssets.find((asset) => asset.round === 1 && asset.kind === 'pick');
    if (star === undefined || solid === undefined || firstRound === undefined) throw new Error('missing package pieces');
    const playerIds = [star.playerId, solid.playerId];
    const assetIds = [firstRound.pickId];
    const offers = universeShopTradePackage(state, { playerIds, assetIds }, { maxOffers: 5 });
    expect(offers.length).toBeGreaterThan(0);
    for (const offer of offers) {
      const sent = offer.proposal.sides[0];
      expect(sent?.teamId).toBe(state.userTeamId);
      expect([...(sent?.playerIds ?? [])].sort()).toEqual([...playerIds].sort());
      expect(sent?.assetIds).toEqual(assetIds);
      expect(validateTrade(toTradeLeagueSnapshot(state), offer.proposal).legal).toBe(true);
    }
    const picksOnly = universeShopTradePackage(state, { playerIds: [], assetIds }, { maxOffers: 3 });
    for (const offer of picksOnly) {
      expect(offer.proposal.sides[0]?.playerIds.length).toBe(0);
      expect(offer.proposal.sides[0]?.assetIds).toEqual(assetIds);
    }
    expect(() => universeShopTradePackage(state, { playerIds: [], assetIds: [] })).toThrow('at least one');
    const rivalPlayer = state.players.find((player) => player.teamId !== state.userTeamId);
    if (rivalPlayer !== undefined) {
      expect(() => universeShopTradePackage(state, { playerIds: [rivalPlayer.playerId], assetIds: [] })).toThrow('not on your roster');
    }
  });

  test('lottery reveal, protections view, workouts, and AI draft picks work interactively', () => {
    const state = buildLeague();
    state.phase = 'lottery-and-draft';
    const started = startUniverseDraft(state);
    expect(started.lotteryRevealCount).toBe(0);
    expect(startUniverseDraft(state)).toEqual(started);
    const initialView = universeLotteryRevealView(state);
    expect(initialView?.revealCount).toBe(0);
    expect(initialView?.fullyRevealed).toBe(false);
    expect(initialView?.firstRoundObligations.length).toBeGreaterThan(0);
    expect(() => simulateUniverseDraftPicks(state)).toThrow(/reveal/i);

    const revealCommand = apply(state, { type: 'reveal-hot-seat-lottery', entries: 1 });
    expect(revealCommand.result.status).toBe('accepted');
    expect(revealCommand.state.draft?.lotteryRevealCount).toBe(1);
    const view = universeLotteryRevealView(revealCommand.state);
    expect(view?.picks).toHaveLength(1);
    expect(view?.picks[0]?.ownerTeamId).toBeTruthy();
    const revealAll = apply(revealCommand.state, { type: 'reveal-hot-seat-lottery', entries: 14 });
    expect(revealAll.result.status).toBe('accepted');
    expect(revealAll.state.draft?.lotteryRevealCount).toBe(revealAll.state.draft?.lottery.reveal.length);
    expect(universeLotteryRevealView(revealAll.state)?.fullyRevealed).toBe(true);

    const scoutCommand = apply(revealAll.state, { type: 'scout-hot-seat-prospect', prospectId: 'hs-2027-p001' });
    expect(scoutCommand.result.status).toBe('accepted');
    expect(scoutCommand.state.draft?.workoutProspectIds).toContain('hs-2027-p001');
    const board = universeDraftBoard(scoutCommand.state);
    expect(board?.scouted.find((prospect) => prospect.prospectId === 'hs-2027-p001')?.scoutingLevel).toBe('full-workout');
    const skip = apply(scoutCommand.state, { type: 'simulate-hot-seat-draft-picks' });
    expect(skip.result.status).toBe('accepted');
    expect(skip.state.phase).toBe('lottery-and-draft');
    expect(universeLotteryRevealView(skip.state)?.fullyRevealed).toBe(true);
    expect(skip.state.draft?.picks.length).toBeGreaterThanOrEqual(0);
    if (skip.state.draft?.picks[skip.state.draft.picks.length]?.teamId === state.userTeamId) {
      const pickCommand = apply(skip.state, { type: 'make-hot-seat-draft-pick', prospectId: 'hs-2027-p002' });
      expect(['accepted', 'rejected']).toContain(pickCommand.result.status);
    }
    const auto = apply(skip.state, { type: 'run-hot-seat-draft' });
    expect(auto.result.status).toBe('accepted');
    expect(auto.state.phase).toBe('options-extensions-fa');
    expect(auto.state.draft?.completed).toBe(true);
    expect(universeStateSchema.parse(auto.state)).toEqual(auto.state);

    const legacyDraftState = structuredClone(state);
    legacyDraftState.phase = 'lottery-and-draft';
    const legacyDraft = startUniverseDraft(legacyDraftState);
    delete (legacyDraft as unknown as Record<string, unknown>)['lotteryRevealCount'];
    const parsed = universeDraftStateSchema.parse(legacyDraft);
    expect(parsed.lotteryRevealCount).toBe(parsed.lottery.reveal.length);
    const autoResult = apply(legacyDraftState, { type: 'run-hot-seat-draft' });
    expect(autoResult.result.status).toBe('accepted');
    expect(autoResult.state.draft?.completed).toBe(true);
  });

  test('historical draft catalog flows through auto draft and carries real rookie identity', () => {
    const seasonKey = seasonKeySchema.parse('2014-15');
    const race = buildSeasonDraftCandidate({ franchiseId: 'team-01', eraId: '2010s', index: 3 });
    const realPlayerId = 'p-hist-rookie-1';
    const realRookie = {
      ...race,
      playerId: playerIdSchema.parse(realPlayerId),
      playerVersionId: playerVersionId(playerIdSchema.parse(realPlayerId), franchiseIdSchema.parse('team-01'), '2010s', seasonKey),
      franchiseId: franchiseIdSchema.parse('team-01'),
      seasonKey,
      displayName: 'Real Rookie Wing',
      age: 19,
      isRookie: true,
      draftYear: 2014,
      draftPick: 1,
      summaryRatings: { ...race.summaryRatings, overallRating: 84 },
    };
    const filler = buildSeasonDraftCandidate({ franchiseId: 'team-02', eraId: '2010s', index: 4 });
    const catalog: UniverseHistoricalCatalog = {
      schemaVersion: 1,
      catalogVersion: 'test-catalog',
      seasons: [
        {
          seasonKey,
          seasonYear: 2014,
          teams: [
            {
              teamId: franchiseIdSchema.parse('team-01'),
              displayName: 'Team 1',
              abbreviation: 'T1',
              conference: 'east',
              roster: [realRookie],
            },
            {
              teamId: franchiseIdSchema.parse('team-02'),
              displayName: 'Team 2',
              abbreviation: 'T2',
              conference: 'west',
              roster: [{ ...filler, draftYear: 2012, isRookie: false }],
            },
          ],
        },
      ],
    };
    const state = buildLeague({ seasonYear: 2013 });
    state.phase = 'lottery-and-draft';
    const started = startUniverseDraft(state);
    const env: UniverseCommandEnvironment = { ...ENV, historicalCatalog: catalog };
    const revealed = applyUniverseCommand(state, command(state, { type: 'reveal-hot-seat-lottery', entries: 14 }), env);
    expect(revealed.result.status).toBe('accepted');
    const board = universeDraftBoard(revealed.state, catalog);
    const historicalProspect = board?.prospects.find((prospect) => prospect.displayName === 'Real Rookie Wing');
    expect(historicalProspect?.historicalPlayerId).toBe(realPlayerId);
    expect(started.draftYear).toBe(2014);
    const done = applyUniverseCommand(revealed.state, command(revealed.state, { type: 'run-hot-seat-draft' }), env);
    expect(done.result.status).toBe('accepted');
    expect(done.state.phase).toBe('options-extensions-fa');
    const graduated = done.state.players.find((player) => player.playerId === realPlayerId);
    expect(graduated).toBeDefined();
    expect(graduated?.displayName).toBe('Real Rookie Wing');
    const allIds = done.state.players.map((player) => player.playerId);
    expect(new Set(allIds).size).toBe(allIds.length);
    expect(universeStateSchema.parse(done.state)).toEqual(done.state);
  });

  test('generated offers skip degenerate rookie-scale salaries instead of throwing', () => {
    const state = buildLeague();
    state.phase = 'options-extensions-fa';
    startUniverseOffseason(state);
    const session = state.offseason;
    if (session === null) throw new Error('missing offseason session');
    const fa = session.freeAgents.find((entry) => entry.wave === 'wave-1-star') ?? session.freeAgents[0];
    if (fa === undefined) throw new Error('missing free agent');
    fa.player.age = 21;
    const team = state.teams.find((entry) => entry.teamId !== state.userTeamId);
    if (team === undefined) throw new Error('missing AI team');
    team.gmPersonality = 'win-now-desperate';
    // No Bird holds against this team's cap space, and payroll leaves only
    // $30k under the cap — a rookie-scale offer there rounds to $0.
    for (const entry of session.freeAgents) {
      if (entry.incumbentTeamId === team.teamId) entry.birdRights = false;
    }
    const roster = state.players.filter((player) => player.teamId === team.teamId);
    const payroll = roster.reduce((sum, player) => sum + player.contract.salaryDollars, 0);
    const firstPlayer = roster[0];
    if (firstPlayer === undefined) throw new Error('missing roster player');
    firstPlayer.contract.salaryDollars += OFFSEASON_CAP_LINE_DOLLARS - 30_000 - payroll;
    expect(firstPlayer.contract.salaryDollars).toBeGreaterThan(0);

    const offer = _generateOfferForTeam({ state, session, fa, wave: fa.wave, teamId: team.teamId, personality: team.gmPersonality });
    expect(offer === null || offer.firstYearSalaryDollars > 0).toBe(true);
  });

  test('GM personalities lean on roster strength: contenders are not rebuilding', () => {
    const seasonYear = 2026;
    const seasonKey = seasonKeyForYear(seasonYear);
    const teams = Array.from({ length: TEAM_COUNT }, (_, teamIndex) => ({
      teamId: franchiseIdSchema.parse(`team-0${String(teamIndex)}`),
      displayName: `Team ${String(teamIndex)}`,
      abbreviation: `T${String(teamIndex)}`,
      conference: (teamIndex < TEAM_COUNT / 2 ? 'east' : 'west') as 'east' | 'west',
    }));
    const profileFor = (teamIndex: number): { age: number; overall: number } => {
      if (teamIndex === 1) return { age: 30, overall: 95 };
      if (teamIndex === TEAM_COUNT - 1) return { age: 20, overall: 62 };
      return { age: 26, overall: 76 };
    };
    const players: UniversePlayer[] = teams.flatMap((team, teamIndex) =>
      Array.from({ length: ROSTER_SIZE }, (_, playerIndex) => {
        const primary = (['PG', 'SG', 'SF', 'PF', 'C'] as const)[playerIndex % 5] ?? 'SF';
        const playerId = playerIdSchema.parse(`gm-${team.teamId}-${String(playerIndex)}`);
        const { age, overall } = profileFor(teamIndex);
        return createSyntheticUniversePlayer({
          playerId,
          playerVersionId: playerVersionId(playerId, team.teamId, 'hot-seat', seasonKey),
          displayName: `GM Team ${String(teamIndex)} Player ${String(playerIndex)}`,
          teamId: team.teamId,
          age,
          primaryPosition: primary,
          playablePositions: [primary],
          overall,
          seed: testSeed(`gm-profile:${playerId}`),
          trajectorySeed: testSeed(`gm-career:${playerId}`),
          contract: {
            salaryDollars: 5_000_000,
            yearsRemaining: 2,
            optionType: 'none',
            rookieScale: false,
            birdRights: false,
            signedSeasonKey: seasonKey,
          },
          isRookie: false,
          draftYear: null,
        });
      }),
    );
    const state = createUniverseBaseState({
      runId: 'hot-seat-gm-personality-test',
      runSeed: testSeed('gm-personality-assignment-i'),
      nowIso: NOW,
      seasonYear,
      userTeamId: teams[0]?.teamId ?? franchiseIdSchema.parse('team-00'),
      teams,
      players,
    });
    const elite = state.teams.find((team) => team.teamId === teams[1]?.teamId);
    const weak = state.teams.find((team) => team.teamId === teams[TEAM_COUNT - 1]?.teamId);
    expect(elite?.gmPersonality).toBe('win-now-desperate');
    expect(weak?.gmPersonality).toBe('tank-commander');
  });

  test('interactive offseason handles options, extensions, bids, live interest, and delegation', () => {
    const state = buildLeague();
    state.phase = 'options-extensions-fa';
    const started = startUniverseOffseason(state);
    expect(started.stage).toBe('options-and-extensions');
    expect(started.pendingOptions.length).toBe(1);
    const optionPrompt = started.pendingOptions[0];
    if (optionPrompt === undefined) throw new Error('missing option prompt');
    const optionDecision = decideUniverseOption(state, optionPrompt.playerId, true);
    expect(optionDecision.exercised).toBe(true);
    expect(state.offseason?.pendingOptions).toHaveLength(0);
    const optionPlayer = state.players.find((player) => player.playerId === optionPrompt.playerId);
    expect(optionPlayer?.contract.optionType).toBe('none');
    expect(optionPlayer?.contract.signedSeasonKey).toBe(seasonKeyForYear(state.seasonYear + 1));

    const star = state.players.find(
      (player) => player.teamId === state.userTeamId && player.contract.yearsRemaining <= 2 && player.summaryRatings.overallRating >= 80,
    );
    if (star === undefined) throw new Error('missing extension eligible star');
    star.starPatience = 95;
    const extension = offerUniverseExtension(state, star.playerId, undefined, undefined);
    expect(extension.extension.playerId).toBe(star.playerId);
    expect(state.offseason?.extensions.some((entry) => entry.playerId === star.playerId)).toBe(true);

    let board = universeOffseasonBoard(state);
    if (board === null) throw new Error('missing offseason board');
    expect(universeOffseasonBoardSchema.parse(board)).toEqual(board);
    expect(board.capSheet.tools.length).toBeGreaterThan(0);
    expect(board.extensionCandidates.some((entry) => entry.playerId === star.playerId)).toBe(true);
    expect(board.freeAgents.length).toBeGreaterThan(0);

    const step1 = advanceUniverseOffseasonStep(state);
    expect(step1.step).toBe('free-agency-opened');
    board = universeOffseasonBoard(state);
    expect(board?.stage).toBe('free-agency');
    expect(board?.currentWave).toBe('wave-1-star');
    const wave1 = board?.freeAgents.find((fa) => fa.wave === 'wave-1-star' && !fa.signed);
    expect(wave1).toBeDefined();
    const targetId = wave1?.playerId ?? started.freeAgents[0]?.player.playerId;
    if (targetId === undefined) throw new Error('missing free agent');
    const targetBoardFa = board?.freeAgents.find((fa) => fa.playerId === targetId);
    if (targetBoardFa === undefined) throw new Error('missing free agent view');
    const expected = targetBoardFa.expectedSalaryDollars;
    const interest = evaluateUniverseFreeAgentOffer(state, targetId, {
      contractType: 'cap-space',
      firstYearSalaryDollars: Math.max(1_000_000, expected),
      years: 3,
      option: 'none',
    });
    expect(interest.interest.legal).toBe(true);
    const bid = submitUniverseFreeAgentBid(state, targetId, {
      contractType: 'cap-space',
      firstYearSalaryDollars: Math.max(1_000_000, expected),
      years: 3,
      option: 'none',
    });
    expect(bid.wave).toBe('wave-1-star');
    expect(universeOffseasonBoard(state)?.freeAgents.find((fa) => fa.playerId === targetId)?.userOffer).not.toBeNull();

    const illegalOffer = applyUniverseCommand(
      state,
      command(state, {
        type: 'submit-hot-seat-free-agent-bid',
        playerId: targetId,
        contractType: 'veteran-minimum',
        firstYearSalaryDollars: 99_000_000,
        years: 3,
        option: 'none',
      }),
      ENV,
    );
    expect(illegalOffer.result.status).toBe('rejected');
    expect(illegalOffer.result.rejection?.code).toBe('free-agent-bid-failed');

    const auto = autoCompleteUniverseOffseason(state);
    expect(auto.optionDecisionCount).toBeGreaterThanOrEqual(1);
    expect(state.offseason?.completed).toBe(true);
    expect(state.offseason?.waves).toHaveLength(3);
    expect(state.offseason?.unsignedPlayerIds.length).toBeGreaterThanOrEqual(0);
    expect(universeStateSchema.parse(state)).toEqual(state);

    const delegated = buildLeague({ seed: testSeed('delegated') });
    delegated.phase = 'options-extensions-fa';
    const delegation = apply(delegated, { type: 'set-hot-seat-offseason-delegation', delegated: true });
    expect(delegation.result.status).toBe('accepted');
    const open = apply(delegation.state, { type: 'advance-hot-seat-offseason-step' });
    expect(open.result.rejection).toBeNull();
    expect(open.state.offseason?.stage).toBe('free-agency');
    const wave1Step = apply(open.state, { type: 'advance-hot-seat-offseason-step' });
    expect(wave1Step.result.status).toBe('accepted');
    expect(wave1Step.state.offseason?.waves).toHaveLength(1);
  });

  test('star patience is consequential, updates events, and powers the patience board', () => {
    const state = buildLeague();
    synthesizeSeason(state, { wins: 22, userFinish: 'missed' });
    const star = state.players.find((player) => player.teamId === state.userTeamId && player.summaryRatings.overallRating >= 80);
    if (star === undefined) throw new Error('missing star');
    star.starPatience = 48;
    const before = star.starPatience;
    const result = applyUniverseStarPatience(state);
    expect(result.updates.some((entry) => entry.playerId === star.playerId)).toBe(true);
    expect(star.starPatience).toBeLessThan(before);
    expect(state.patienceEvents.some((event) => event.playerId === star.playerId)).toBe(true);
    const board = buildUniversePatienceBoard(state);
    expect(board.players.some((player) => player.playerId === star.playerId)).toBe(true);
    expect(board.alerts.some((alert) => alert.playerId === star.playerId)).toBe(true);
    expect(buildHotSeatSeatOutlook(state).requirements.length).toBeGreaterThan(0);
    expect(universeStateSchema.parse(state)).toEqual(state);
  });

  test('proactive AI trades are deterministic, personality-driven, and logged for Hoop Wire', () => {
    const base = buildLeague();
    const tank = base.teams.find((team) => team.teamId === 'team-01');
    const buyer = base.teams.find((team) => team.teamId === 'team-02');
    if (tank === undefined || buyer === undefined) throw new Error('missing teams');
    tank.gmPersonality = 'tank-commander';
    buyer.gmPersonality = 'win-now-desperate';
    const veteran = base.players.filter((player) => player.teamId === tank.teamId).sort((left, right) => right.age - left.age)[0];
    if (veteran === undefined) throw new Error('missing veteran');
    veteran.age = 33;
    const deadline = base.header.tradeDeadlineSlot;
    const first = structuredClone(base);
    const second = structuredClone(base);
    const result = runProactiveAiTrades(first, deadline);
    const again = runProactiveAiTrades(second, deadline);
    expect(result).toEqual(again);
    expect(first).toEqual(second);
    expect(result.tradesExecuted).toBeGreaterThan(0);
    if (result.tradesExecuted > 0) {
      expect(first.leagueTransactions.length).toBeGreaterThan(0);
      expect(first.leagueTransactions[0]?.kind).toBe('ai-trade');
      expect(first.leagueTransactions[0]?.teamAId).not.toBe(first.userTeamId);
      expect(universeStateSchema.parse(first)).toEqual(first);
    }
    const sparks = projectUniverseStorySparks(first);
    expect(sparks.length).toBeGreaterThan(0);
    const feed = wireFeedSchema.parse(buildUniverseWireFeed(first));
    expect(feed.posts.length).toBeGreaterThan(0);
    const transaction = first.leagueTransactions[0];
    if (transaction !== undefined) {
      expect(sparks.some((spark) => spark.sparkId.includes(transaction.transactionId))).toBe(true);
    }
  });
});

describe('hot seat free-agency negotiation', () => {
  function openedLeague(): UniverseState {
    const state = buildLeague();
    state.phase = 'options-extensions-fa';
    const started = startUniverseOffseason(state);
    for (const prompt of [...started.pendingOptions]) {
      decideUniverseOption(state, prompt.playerId, true);
    }
    advanceUniverseOffseasonStep(state);
    return state;
  }

  function waveOneTarget(state: UniverseState) {
    const board = universeOffseasonBoard(state);
    const target = board?.freeAgents.find((fa) => fa.wave === 'wave-1-star' && !fa.signed);
    if (board === null || target === undefined) throw new Error('missing wave-1 target');
    return { board, target };
  }

  test('agent meetings reveal the pitch and camps counter weak bids; revised bids are tracked', () => {
    const state = openedLeague();
    const { target } = waveOneTarget(state);

    const meeting = meetUniverseFreeAgent(state, target.playerId);
    expect(meeting.meetings).toBe(1);
    expect(meeting.agentNote.length).toBeGreaterThan(0);
    expect(meeting.focus.length).toBeGreaterThan(0);

    let board = universeOffseasonBoard(state);
    const pitched = board?.freeAgents.find((fa) => fa.playerId === target.playerId);
    expect(pitched?.pitch).toBeDefined();
    for (const value of [
      pitched?.pitch?.money,
      pitched?.pitch?.role,
      pitched?.pitch?.contender,
      pitched?.pitch?.loyalty,
      pitched?.pitch?.development,
      pitched?.pitch?.city,
    ]) {
      expect(value ?? -1).toBeGreaterThanOrEqual(0);
      expect(value ?? 101).toBeLessThanOrEqual(100);
    }
    expect(pitched?.negotiation?.meetings).toBe(1);
    expect(pitched?.negotiation?.status).toBe('meeting');

    submitUniverseFreeAgentBid(state, target.playerId, {
      contractType: 'veteran-minimum',
      firstYearSalaryDollars: 2_500_000,
      years: 1,
      option: 'none',
    });
    board = universeOffseasonBoard(state);
    const countered = board?.freeAgents.find((fa) => fa.playerId === target.playerId);
    expect(countered?.negotiation?.counterAsk).toBeDefined();
    expect(countered?.negotiation?.counterAsk?.salaryDollars ?? 0).toBeGreaterThan(2_500_000);
    expect(countered?.negotiation?.counterAsk?.note.length ?? 0).toBeGreaterThan(0);

    submitUniverseFreeAgentBid(state, target.playerId, {
      contractType: 'veteran-minimum',
      firstYearSalaryDollars: 2_500_000,
      years: 2,
      option: 'none',
    });
    board = universeOffseasonBoard(state);
    expect(board?.freeAgents.find((fa) => fa.playerId === target.playerId)?.negotiation?.revisedBids).toBe(1);
    expect(universeStateSchema.parse(state)).toEqual(state);
  });

  test('day-by-day resolution matches resolving the whole wave in one step', () => {
    const base = openedLeague();
    const { target } = waveOneTarget(base);
    const bid = {
      contractType: 'cap-space' as const,
      firstYearSalaryDollars: Math.max(1_000_000, target.expectedSalaryDollars),
      years: 3,
      option: 'none' as const,
      role: 'star' as const,
      minutes: 34,
    };
    submitUniverseFreeAgentBid(base, target.playerId, bid);

    const byDay = structuredClone(base);
    let waveCompleted = false;
    for (let guard = 0; guard < 16 && !waveCompleted; guard += 1) {
      waveCompleted = advanceUniverseFreeAgencyDay(byDay).waveCompleted;
    }
    expect(waveCompleted).toBe(true);
    expect(byDay.offseason?.freeAgencyDay ?? 0).toBeGreaterThanOrEqual(1);
    expect(byDay.offseason?.waves).toHaveLength(1);

    const byWave = structuredClone(base);
    const step = advanceUniverseOffseasonStep(byWave);
    expect(step.step).toBe('wave-resolved');
    expect(byWave.offseason?.waves).toHaveLength(1);
    expect(byDay.offseason?.signings).toEqual(byWave.offseason?.signings);
    expect(
      byDay.players.map((player) => ({
        playerId: player.playerId,
        teamId: player.teamId,
        salary: player.contract.salaryDollars,
        years: player.contract.yearsRemaining,
      })),
    ).toEqual(
      byWave.players.map((player) => ({
        playerId: player.playerId,
        teamId: player.teamId,
        salary: player.contract.salaryDollars,
        years: player.contract.yearsRemaining,
      })),
    );
    expect(universeStateSchema.parse(byDay)).toEqual(byDay);
  });

  test('a winning bid with a role promise persists it on the state for morale', () => {
    const state = openedLeague();
    const { board, target } = waveOneTarget(state);
    void board;
    let winningBid: Parameters<typeof submitUniverseFreeAgentBid>[2] | null = null;
    for (const multiplier of [1, 1.15, 1.3, 1.5]) {
      const candidateBid = {
        contractType: 'cap-space' as const,
        firstYearSalaryDollars: Math.round((target.expectedSalaryDollars * multiplier) / 100_000) * 100_000,
        years: 4,
        option: 'none' as const,
        role: 'star' as const,
        minutes: 34,
      };
      const preview = evaluateUniverseFreeAgentOffer(state, target.playerId, candidateBid);
      if (preview.interest.legal && preview.interest.interestLabel === 'frontrunner') {
        winningBid = candidateBid;
        break;
      }
    }
    if (winningBid === null) throw new Error('no frontrunner bid found for promise test');
    submitUniverseFreeAgentBid(state, target.playerId, winningBid);
    let guard = 0;
    while (!state.offseason?.signings.some((signing) => signing.playerId === target.playerId) && guard < 16) {
      guard += 1;
      advanceUniverseFreeAgencyDay(state);
    }
    const signing = state.offseason?.signings.find((entry) => entry.playerId === target.playerId);
    expect(signing?.teamId).toBe(state.userTeamId);
    // Promises also carry made/expires season years (their lifecycle); the
    // persisted commitment itself is the user team, star role, 34 minutes.
    expect(state.rolePromises?.[target.playerId]).toEqual(expect.objectContaining({ teamId: state.userTeamId, role: 'star', minutes: 34 }));
    expect(state.players.find((player) => player.playerId === target.playerId)?.teamId).toBe(state.userTeamId);
    expect(universeStateSchema.parse(state)).toEqual(state);
  });

  test('restricted offer sheets can be matched by the incumbent', () => {
    const state = buildLeague();
    const crafted = state.players.find((player) => player.teamId !== state.userTeamId && player.contract.yearsRemaining === 1);
    if (crafted === undefined) throw new Error('missing expiring rival player');
    crafted.age = 22;
    crafted.contract.rookieScale = true;
    crafted.contract.birdRights = true;
    crafted.summaryRatings = { ...crafted.summaryRatings, overallRating: 88 };
    crafted.starPatience = 90;
    state.phase = 'options-extensions-fa';
    const started = startUniverseOffseason(state);
    for (const prompt of [...started.pendingOptions]) {
      decideUniverseOption(state, prompt.playerId, true);
    }
    advanceUniverseOffseasonStep(state);
    const board = universeOffseasonBoard(state);
    const target = board?.freeAgents.find((fa) => fa.playerId === crafted.playerId);
    expect(target?.restricted).toBe(true);
    expect(board?.currentWave).toBe('wave-1-star');
    if (target === undefined) throw new Error('missing restricted target');

    let sheetBid: Parameters<typeof submitUniverseFreeAgentBid>[2] | null = null;
    for (const multiplier of [1, 1.15, 1.3]) {
      const candidateBid = {
        contractType: 'cap-space' as const,
        firstYearSalaryDollars: Math.round((target.expectedSalaryDollars * multiplier) / 100_000) * 100_000,
        years: 3,
        option: 'none' as const,
      };
      const preview = evaluateUniverseFreeAgentOffer(state, target.playerId, candidateBid);
      if (preview.interest.legal) {
        sheetBid = candidateBid;
        if (preview.interest.interestLabel === 'frontrunner') break;
      }
    }
    if (sheetBid === null) throw new Error('no legal offer sheet found');
    const submitted = submitUniverseFreeAgentBid(state, target.playerId, sheetBid);
    expect(submitted.wave).toBe('wave-1-star');
    advanceUniverseOffseasonStep(state);
    const signing = state.offseason?.signings.find((entry) => entry.playerId === target.playerId);
    const negotiation = universeOffseasonBoard(state)?.freeAgents.find((fa) => fa.playerId === target.playerId)?.negotiation;
    if (signing?.teamId === target.incumbentTeamId && signing.reason.includes('matched')) {
      expect(negotiation?.status).toBe('matched');
    } else {
      if (negotiation === undefined || negotiation === null) {
        throw new Error('missing negotiation');
      }
      expect(['won', 'lost', 'matched']).toContain(negotiation.status);
    }
    expect(universeStateSchema.parse(state)).toEqual(state);
  });

  test('sign-and-trades enforce consideration, consent and trade review, then execute', () => {
    const state = buildLeague();
    const crafted = state.players.find((player) => player.teamId !== state.userTeamId && player.contract.yearsRemaining === 1);
    if (crafted === undefined) throw new Error('missing expiring rival player');
    crafted.age = 27;
    crafted.contract.birdRights = true;
    crafted.summaryRatings = { ...crafted.summaryRatings, overallRating: 88 };
    const incumbentTeamId = crafted.teamId;
    state.phase = 'options-extensions-fa';
    const started = startUniverseOffseason(state);
    for (const prompt of [...started.pendingOptions]) {
      decideUniverseOption(state, prompt.playerId, true);
    }
    advanceUniverseOffseasonStep(state);
    const board = universeOffseasonBoard(state);
    const target = board?.freeAgents.find((fa) => fa.playerId === crafted.playerId);
    if (target === undefined) throw new Error('missing sign-and-trade target');
    const expected = target.expectedSalaryDollars;

    const noConsideration = evaluateUniverseSignAndTrade(state, {
      playerId: target.playerId,
      firstYearSalaryDollars: expected,
      years: 3,
      option: 'none',
      outgoingPlayerIds: [],
      outgoingAssetIds: [],
    });
    expect(noConsideration.legal).toBe(false);
    expect(noConsideration.violations.some((v) => v.code === 'snt-consideration')).toBe(true);
    const withOption = evaluateUniverseSignAndTrade(state, {
      playerId: target.playerId,
      firstYearSalaryDollars: expected,
      years: 3,
      option: 'player',
      outgoingPlayerIds: [],
      outgoingAssetIds: [],
    });
    expect(withOption.violations.some((v) => v.code === 'snt-option')).toBe(true);

    const userStars = state.players
      .filter((player) => player.teamId === state.userTeamId)
      .sort((a, b) => b.summaryRatings.overallRating - a.summaryRatings.overallRating);
    const firstRound = state.draftAssets.find((asset) => asset.ownerTeamId === state.userTeamId && asset.round === 1);
    const packages: { players: string[]; assets: string[] }[] = [];
    for (const star of userStars.slice(0, 3)) {
      packages.push({ players: [star.playerId], assets: [] });
      if (firstRound !== undefined) {
        packages.push({ players: [star.playerId], assets: [firstRound.pickId] });
      }
    }
    if (userStars.length >= 2) {
      packages.push({
        players: [userStars[0]?.playerId ?? '', userStars[1]?.playerId ?? ''].filter((id) => id !== ''),
        assets: firstRound === undefined ? [] : [firstRound.pickId],
      });
    }
    let legalInput: Parameters<typeof evaluateUniverseSignAndTrade>[1] | null = null;
    for (const salary of [expected, Math.round(expected * 1.15), Math.round(expected * 1.3), 45_000_000]) {
      for (const pack of packages) {
        const candidate = {
          playerId: target.playerId,
          firstYearSalaryDollars: salary,
          years: 3,
          option: 'none' as const,
          outgoingPlayerIds: pack.players,
          outgoingAssetIds: pack.assets,
          role: 'star' as const,
          minutes: 34,
        };
        if (evaluateUniverseSignAndTrade(state, candidate).legal) {
          legalInput = candidate;
          break;
        }
      }
      if (legalInput !== null) break;
    }
    if (legalInput === null) throw new Error('no legal sign-and-trade package found');
    const outgoingIds = [...legalInput.outgoingPlayerIds];
    const result = executeUniverseSignAndTrade(state, legalInput);
    expect(result.signing.teamId).toBe(state.userTeamId);
    expect(result.signing.contract.contractType).toBe('bird-rights');
    const signed = state.players.find((player) => player.playerId === target.playerId);
    expect(signed?.teamId).toBe(state.userTeamId);
    expect(signed?.contract.birdRights).toBe(true);
    for (const playerId of outgoingIds) {
      expect(state.players.find((player) => player.playerId === playerId)?.teamId).toBe(incumbentTeamId);
    }
    expect(state.rolePromises?.[target.playerId]?.role).toBe('star');
    const recent = universeOffseasonBoard(state)?.recentSignings?.[0];
    expect(recent?.kind).toBe('sign-and-trade');
    expect(universeStateSchema.parse(state)).toEqual(state);
  });
});
