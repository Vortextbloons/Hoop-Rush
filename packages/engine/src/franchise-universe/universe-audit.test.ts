import { describe, expect, test } from 'bun:test';
import {
  commandIdSchema,
  franchiseIdSchema,
  universeStateSchema,
  playerIdSchema,
  playerVersionId,
  seedFromString,
  seedSchema,
  type UniverseCommand,
  type HotSeatMandate,
  type UniversePlayer,
  type HotSeatScenarioId,
  type UniverseState,
  type Seed,
  type TradeProposal,
} from '@hoop-rush/data-contracts';
import { DEFAULT_ERA_SIM_PROFILE } from '@hoop-rush/test-fixtures';
import { createEngineContext } from '../sim/kernel.ts';
import {
  applyUniverseCommand,
  applyHotSeatMandateGradePolicy,
  applyHotSeatPostseasonAssessment,
  archiveUniverseSeason,
  buildHotSeatOutcomeView,
  buildUniverseReportCard,
  buildHotSeatSeatAssessment,
  createUniverseBaseState,
  createSyntheticUniversePlayer,
  emptySeasonState,
  executeUniverseTrade,
  hotSeatDisplayDollars,
  hotSeatGradeForScore,
  universeLegalTradeCounters,
  universePartnerTradeAcceptance,
  hotSeatScenarioDefinition,
  universeShopTradePlayer,
  universeTeamTradeAcceptance,
  universeTradeOffersForPlayer,
  universeTradeVerdict,
  universeTradeOffersForUserBestPlayer,
  isUniverseIncomingOfferExpired,
  seasonKeyForYear,
  type UniverseCommandEnvironment,
  type UniverseInitialTeam,
} from './index.ts';
import { universePatienceAfterTeamMove } from './patience.ts';

const RUN_SEED: Seed = seedSchema.parse('0123456789abcdef0123456789abcdef');
const NOW = '2026-01-01T00:00:00.000Z';

function testSeed(label: string): Seed {
  return seedSchema.parse(seedFromString(`hot-seat-audit-test:${label}`));
}

function buildLeague(
  options: {
    readonly scenarioId?: HotSeatScenarioId;
    readonly seasonYear?: number;
    readonly userNames?: readonly string[];
  } = {},
): UniverseState {
  const seasonYear = options.seasonYear ?? 2026;
  const seasonKey = seasonKeyForYear(seasonYear);
  const teams: UniverseInitialTeam[] = Array.from({ length: 6 }, (_, teamIndex) => ({
    teamId: franchiseIdSchema.parse(`team-0${String(teamIndex)}`),
    displayName: `Team ${String(teamIndex)}`,
    abbreviation: `T${String(teamIndex)}`,
    conference: teamIndex < 3 ? 'east' : 'west',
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
    runId: 'hot-seat-audit-test',
    runSeed: RUN_SEED,
    nowIso: NOW,
    seasonYear,
    userTeamId: teams[0]?.teamId ?? franchiseIdSchema.parse('team-00'),
    ...(options.scenarioId === undefined ? {} : { scenarioId: options.scenarioId }),
    teams,
    players,
  });
}

const ENV: UniverseCommandEnvironment = {
  nowIso: NOW,
  profile: DEFAULT_ERA_SIM_PROFILE,
  context: createEngineContext(),
};

function apply(
  state: UniverseState,
  payload: Record<string, unknown> & { type: UniverseCommand['type'] },
) {
  return applyUniverseCommand(
    state,
    {
      ...payload,
      commandId: commandIdSchema.parse(
        `cmd-${String(state.revision + 1)}-${payload.type.slice(0, 12)}`,
      ),
      runId: state.runId,
      expectedRevision: state.revision,
    } as unknown as UniverseCommand,
    ENV,
  );
}

function synthesizeSeason(
  state: UniverseState,
  input: {
    readonly wins: number;
    readonly userFinish:
      'missed' | 'first-round' | 'semifinals' | 'conference-finals' | 'finals' | 'champion';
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
  state.phase = 'lottery-and-draft';
  state.playoffs = {
    totalRounds: 4,
    series: [],
    championTeamId: input.champion === true ? userTeamId : null,
    userFinish: input.userFinish,
  };
}

function archiveAndRoll(state: UniverseState): void {
  archiveUniverseSeason(state);
  state.seasonYear += 1;
  state.seasonKey = seasonKeyForYear(state.seasonYear);
  state.season = emptySeasonState(state.teams, state.players);
  state.playoffs = null;
  state.phase = 'regular-season';
}

function configurePlayer(
  player: UniversePlayer,
  input: {
    readonly age: number;
    readonly overall: number;
    readonly salaryDollars: number;
    readonly yearsRemaining: number;
    readonly rookieScale?: boolean;
  },
): void {
  player.age = input.age;
  player.summaryRatings = {
    ...player.summaryRatings,
    overallRating: input.overall,
    offenseRating: input.overall,
    defenseRating: input.overall,
  };
  player.contract = {
    ...player.contract,
    salaryDollars: input.salaryDollars,
    yearsRemaining: input.yearsRemaining,
    optionType: 'none',
    rookieScale: input.rookieScale ?? false,
    birdRights: false,
  };
}

describe('hot seat audit corrections', () => {
  test('scenario metadata and legacy mandate kinds align with the actual goals', () => {
    const okc = buildLeague({
      scenarioId: 'okc-2012',
      seasonYear: 2012,
      userNames: ['Kevin Durant', 'Russell Westbrook', 'James Harden'],
    });
    expect(okc.header.ownerMandate.kind).toBe('win-titles');
    expect(okc.header.ownerMandate.label).toBe('Win 2 Championships');
    expect(okc.header.ownerMandate.targetTitles).toBe(2);
    expect(okc.header.ownerMandate.targetPlayoffs).toBeNull();
    expect(hotSeatScenarioDefinition('okc-2012').mandate.kind).toBe('win-titles');
    expect(hotSeatScenarioDefinition('det-2023').mandate.kind).toBe('win-playoff-series');
    expect(hotSeatScenarioDefinition('bkn-2013').mandate.kind).toBe('reach-finals');
    expect(hotSeatScenarioDefinition('sas-2023').mandate.kind).toBe('win-playoff-series');

    const legacy = structuredClone(okc);
    const legacyMandate: HotSeatMandate = {
      kind: 'win-championship',
      label: 'Keep the Trio — Win Two Championships',
      description: 'Legacy saved mandate.',
      targetWins: null,
      targetPlayoffs: null,
    };
    legacy.header.ownerMandate = legacyMandate;
    const parsed = universeStateSchema.parse(legacy);
    expect(parsed.header.ownerMandate.kind).toBe('win-titles');
    expect(parsed.header.ownerMandate.label).toBe('Win 2 Championships');
    expect(parsed.header.ownerMandate.targetTitles).toBe(2);
    expect(parsed.header.ownerMandate.targetWins).toBeNull();
    expect(parsed.header.ownerMandate.targetPlayoffs).toBeNull();
    expect(universeStateSchema.parse(parsed)).toEqual(parsed);

    const legacyPhi = buildLeague({ scenarioId: 'phi-2013', seasonYear: 2013 });
    legacyPhi.header.ownerMandate = {
      kind: 'make-playoffs',
      label: 'Win a Playoff Series Through the Draft',
      description: 'Legacy saved mandate.',
      targetWins: null,
      targetPlayoffs: 2,
    };
    const parsedPhi = universeStateSchema.parse(legacyPhi);
    expect(parsedPhi.header.ownerMandate.kind).toBe('win-playoff-series');
    expect(parsedPhi.header.ownerMandate.targetSeriesWins).toBe(1);
    expect(parsedPhi.header.ownerMandate.targetPlayoffs).toBeNull();
  });

  test('scored scenario ends after year-four playoffs before the final offseason and continues ungraded from that summer', () => {
    const state = buildLeague({
      scenarioId: 'okc-2012',
      seasonYear: 2012,
      userNames: ['Kevin Durant', 'Russell Westbrook', 'James Harden'],
    });
    for (let year = 1; year <= 3; year += 1) {
      synthesizeSeason(state, {
        wins: year === 2 ? 54 : 58,
        userFinish: year === 1 ? 'champion' : 'conference-finals',
        champion: year === 1,
      });
      const assessed = applyHotSeatPostseasonAssessment(state);
      expect(assessed.fired).toBe(false);
      archiveAndRoll(state);
    }
    expect(state.history).toHaveLength(3);
    synthesizeSeason(state, { wins: 60, userFinish: 'champion', champion: true });
    state.phase = 'playoffs';
    const boundary = apply(state, { type: 'advance-hot-seat-playoffs' });
    expect(boundary.result.status).toBe('accepted');
    const completed = boundary.state;
    expect(completed.status).toBe('completed');
    expect(completed.phase).toBe('lottery-and-draft');
    expect(completed.seasonYear).toBe(2015);
    expect(completed.history).toHaveLength(4);
    expect(
      completed.history.filter((entry) => entry.seasonKey === completed.seasonKey),
    ).toHaveLength(1);
    expect(completed.history[3]?.seasonKey).toBe(completed.seasonKey);
    expect(completed.history[3]?.retirements).toEqual([]);
    expect(completed.seatAssessments).toHaveLength(4);
    expect(completed.draft).not.toBeNull();
    expect(completed.draft?.picks).toEqual([]);
    expect(completed.offseason).toBeNull();
    expect(completed.progression).toBeNull();

    const frozen = completed.frozenOutcome;
    if (frozen === null) throw new Error('missing frozen outcome');
    expect(frozen.kind).toBe('completed');
    expect(frozen.reportCard.mandateMet).toBe(true);
    expect(frozen.reportCard.mandateEvidence).toContain('2 championship');
    expect(frozen.finalRoster?.map((player) => player.displayName)).toContain('Kevin Durant');
    expect(frozen.finalMandate?.kind).toBe('win-titles');
    expect(frozen.finalFinancials?.payrollDollars).toBeGreaterThan(0);
    expect(frozen.finalGrade).toBe(frozen.reportCard.grade);
    expect(completed.frozenOutcome?.finalAssessment?.seasonIndex).toBe(4);
    expect(universeStateSchema.parse(completed)).toEqual(completed);

    const blocked = apply(completed, { type: 'run-hot-seat-draft' });
    expect(blocked.result.status).toBe('rejected');
    expect(blocked.result.rejection?.code).toBe('run-completed');
    const blockedNext = apply(completed, { type: 'advance-hot-seat-next-season' });
    expect(blockedNext.result.rejection?.code).toBe('run-completed');

    const continuedOutcome = apply(completed, { type: 'continue-hot-seat-run' });
    expect(continuedOutcome.result.status).toBe('accepted');
    const continued = continuedOutcome.state;
    expect(continued.status).toBe('continued');
    expect(continued.phase).toBe('lottery-and-draft');
    expect(continued.seasonYear).toBe(completed.seasonYear);
    expect(continued.history).toHaveLength(4);
    expect(continued.frozenOutcome).toEqual(frozen);
    expect(buildUniverseReportCard(continued)).toEqual(frozen.reportCard);
    expect(universeStateSchema.parse(continued)).toEqual(continued);

    const tampered = structuredClone(continued);
    tampered.players = tampered.players.filter((player) => player.displayName !== 'Kevin Durant');
    expect(buildUniverseReportCard(tampered)).toEqual(frozen.reportCard);
    const tamperedView = buildHotSeatOutcomeView(tampered);
    expect(tamperedView.frozen).toBe(true);
    expect(tamperedView.graded).toBe(false);
    expect(tamperedView.reportCard).toEqual(frozen.reportCard);
    expect(tamperedView.finalRoster?.map((player) => player.displayName)).toContain('Kevin Durant');

    const drafted = apply(continued, { type: 'run-hot-seat-draft' });
    expect(drafted.result.status).toBe('accepted');
    expect(drafted.state.phase).toBe('options-extensions-fa');
    const offseason = apply(drafted.state, { type: 'advance-hot-seat-offseason' });
    expect(offseason.result.status).toBe('accepted');
    // A live rival offer created by that advance holds the phase instead
    // of auto-exiting the offseason: answer it through the typed path,
    // then advance again. The completed offseason must not re-run free
    // agency or AI trades on that second advance.
    let offseasonClosedState = offseason.state;
    const liveOffer = offseason.state.incomingTradeOffers.find(
      (offer) =>
        offer.status === 'pending' &&
        offer.marketWindow === 'offseason' &&
        !isUniverseIncomingOfferExpired(offseason.state, offer),
    );
    if (liveOffer !== undefined) {
      expect(offseason.state.phase).toBe('options-extensions-fa');
      expect(liveOffer.partnerTeamId).not.toBe(offseason.state.userTeamId);
      expect(liveOffer.proposal.sides.map((side) => side.teamId)).toContain(
        offseason.state.userTeamId,
      );
      expect(liveOffer.proposal.sides.map((side) => side.teamId)).toContain(
        liveOffer.partnerTeamId,
      );
      const declined = apply(offseason.state, {
        type: 'respond-hot-seat-incoming-offer',
        offerId: liveOffer.offerId,
        action: 'decline',
      });
      expect(declined.result.status).toBe('accepted');
      expect(
        declined.state.incomingTradeOffers.find((offer) => offer.offerId === liveOffer.offerId)
          ?.status,
      ).toBe('declined');
      const rosterFingerprint = (state: UniverseState) =>
        state.players.map(
          (player) =>
            `${player.playerId}:${player.teamId}:${String(player.contract.salaryDollars)}`,
        );
      const beforeClose = declined.state;
      const closed = apply(beforeClose, { type: 'advance-hot-seat-offseason' });
      expect(closed.result.status).toBe('accepted');
      expect(closed.state.phase).toBe('progression-and-retirements');
      expect(closed.state.offseason).toEqual(beforeClose.offseason);
      expect(rosterFingerprint(closed.state)).toEqual(rosterFingerprint(beforeClose));
      expect(closed.state.gmLedger).toHaveLength(beforeClose.gmLedger.length);
      expect(closed.state.leagueTransactions).toHaveLength(beforeClose.leagueTransactions.length);
      expect(closed.state.incomingTradeOffers).toHaveLength(beforeClose.incomingTradeOffers.length);
      // The step and free-agency-day advances must close that same
      // completed offseason from the same declined state, without
      // re-running free agency or AI trades into duplicate signings
      // or trades. applyUniverseCommand clones its input, so each
      // variant starts from the identical saved (declined) state.
      for (const closeType of [
        'advance-hot-seat-offseason-step',
        'advance-hot-seat-free-agency-day',
      ] as const) {
        const alternateClosed = apply(beforeClose, { type: closeType });
        expect(alternateClosed.result.status).toBe('accepted');
        expect(alternateClosed.state.phase).toBe('progression-and-retirements');
        expect(alternateClosed.state.offseason).toEqual(beforeClose.offseason);
        expect(alternateClosed.state.offseason?.signings).toEqual(beforeClose.offseason?.signings);
        expect(alternateClosed.state.offseason?.signings).toHaveLength(
          beforeClose.offseason?.signings.length ?? 0,
        );
        expect(rosterFingerprint(alternateClosed.state)).toEqual(rosterFingerprint(beforeClose));
        expect(alternateClosed.state.gmLedger).toHaveLength(beforeClose.gmLedger.length);
        expect(
          alternateClosed.state.gmLedger.filter((entry) => entry.kind === 'trade'),
        ).toHaveLength(beforeClose.gmLedger.filter((entry) => entry.kind === 'trade').length);
        expect(alternateClosed.state.leagueTransactions).toEqual(beforeClose.leagueTransactions);
        expect(alternateClosed.state.incomingTradeOffers).toHaveLength(
          beforeClose.incomingTradeOffers.length,
        );
        expect(
          alternateClosed.state.incomingTradeOffers.find(
            (offer) => offer.offerId === liveOffer.offerId,
          )?.status,
        ).toBe('declined');
      }
      offseasonClosedState = closed.state;
    }
    const progressed = apply(offseasonClosedState, { type: 'advance-hot-seat-progression' });
    expect(progressed.result.status).toBe('accepted');
    const rolled = apply(progressed.state, { type: 'advance-hot-seat-next-season' });
    expect(rolled.result.status).toBe('accepted');
    expect(rolled.state.status).toBe('continued');
    expect(rolled.state.seasonYear).toBe(2016);
    expect(rolled.state.phase).toBe('regular-season');
    expect(rolled.state.history).toHaveLength(4);
    expect(rolled.state.history.filter((entry) => entry.seasonKey === '2015-16')).toHaveLength(1);
    expect(
      rolled.state.history.find((entry) => entry.seasonKey === '2015-16')?.retirements,
    ).toEqual([]);
    expect(rolled.state.frozenOutcome).toEqual(frozen);
    expect(buildUniverseReportCard(rolled.state)).toEqual(frozen.reportCard);
    expect(universeStateSchema.parse(rolled.state)).toEqual(rolled.state);
  }, 30_000);

  test('fires early by year three after warnings and sustained severe failure with no recovery path', () => {
    const state = buildLeague({
      scenarioId: 'okc-2012',
      seasonYear: 2012,
      userNames: ['Kevin Durant', 'Russell Westbrook', 'James Harden'],
    });
    for (let year = 1; year <= 3; year += 1) {
      synthesizeSeason(state, { wins: 20, userFinish: 'missed' });
      const assessed = applyHotSeatPostseasonAssessment(state);
      if (year < 3) {
        expect(assessed.fired).toBe(false);
        expect(assessed.assessment.warningLevel).toBe(year);
        archiveAndRoll(state);
      } else {
        expect(assessed.fired).toBe(true);
        expect(assessed.assessment.seatStatus).toBe('fired');
        expect(state.status).toBe('fired');
        expect(state.frozenOutcome?.kind).toBe('fired');
        expect(state.history).toHaveLength(3);
        expect(state.frozenOutcome?.reportCard.mandateMet).toBe(false);
        expect(state.frozenOutcome?.finalRoster?.length).toBeGreaterThan(0);
      }
    }
  });

  test('applies scenario-aware rebuilding grace to the Process', () => {
    const state = buildLeague({ scenarioId: 'phi-2013', seasonYear: 2013 });
    for (let year = 1; year <= 3; year += 1) {
      synthesizeSeason(state, { wins: 20, userFinish: 'missed' });
      const assessed = applyHotSeatPostseasonAssessment(state);
      expect(assessed.fired).toBe(false);
      if (year <= 2) {
        expect(assessed.assessment.warningLevel).toBe(1);
      } else {
        expect(assessed.assessment.warningLevel).toBe(2);
      }
      if (year < 3) archiveAndRoll(state);
    }
    expect(state.status).toBe('active');
  });

  test('caps missed mandates below A tier, reserves A+ for exceptional met mandates, and rewards rebuilds', () => {
    expect(applyHotSeatMandateGradePolicy(96, true)).toMatchObject({
      grade: 'A',
      score: 94.9,
    });
    expect(applyHotSeatMandateGradePolicy(97, true).grade).toBe('A+');
    expect(applyHotSeatMandateGradePolicy(96, false)).toMatchObject({
      grade: 'B+',
      score: 81.9,
    });
    expect(applyHotSeatMandateGradePolicy(80, false).grade).toBe('B+');
    expect(hotSeatGradeForScore(96)).toBe('A+');

    const missed = buildLeague({ scenarioId: 'bkn-2013', seasonYear: 2013 });
    for (let year = 1; year <= 4; year += 1) {
      synthesizeSeason(missed, { wins: 68, userFinish: 'conference-finals' });
      archiveAndRoll(missed);
    }
    const missedCard = buildUniverseReportCard(missed);
    expect(missedCard.mandateMet).toBe(false);
    expect(['A+', 'A', 'A-']).not.toContain(missedCard.grade);
    expect(missedCard.score).toBeLessThanOrEqual(81.9);
    expect(missedCard.gradeNote).toContain('B+');
    expect(missedCard.mandateEvidence).toContain('Finals');
    expect(missedCard.scoreBreakdown?.some((entry) => entry.id === 'grade-policy')).toBe(true);
    expect(
      missedCard.scoreBreakdown?.reduce((sum, entry) => sum + entry.points, 0) ?? 0,
    ).toBeCloseTo(missedCard.score, 0);

    const rebuild = buildLeague({ scenarioId: 'phi-2013', seasonYear: 2013 });
    const draftedPlayer = rebuild.players.find((player) => player.playerId === 'player-team-00-2');
    if (draftedPlayer === undefined) throw new Error('missing drafted player');
    rebuild.gmLedger.push({
      kind: 'draft-pick',
      entryId: 'draft-audit-1',
      seasonKey: rebuild.seasonKey,
      pickId: 'pick-audit-1',
      pickNumber: 1,
      round: 1,
      prospectId: draftedPlayer.playerId,
      prospectName: draftedPlayer.displayName,
      teamId: rebuild.userTeamId,
      teamName: 'Team 0',
      trueOverall: 84,
      scoutedOverall: 78,
      note: 'Drafted core piece.',
    });
    for (let year = 1; year <= 4; year += 1) {
      synthesizeSeason(rebuild, {
        wins: 42,
        userFinish: year === 4 ? 'semifinals' : 'missed',
      });
      archiveAndRoll(rebuild);
    }
    const rebuildCard = buildUniverseReportCard(rebuild);
    expect(rebuildCard.mandateMet).toBe(true);
    expect(['A-', 'A', 'A+']).toContain(rebuildCard.grade);
    expect(rebuildCard.score).toBeGreaterThanOrEqual(82);
    const payoff = rebuildCard.scoreBreakdown?.find((entry) => entry.id === 'rebuild-payoff');
    expect(payoff?.points).toBe(12);
    expect(rebuildCard.mandateEvidence?.length ?? 0).toBeGreaterThan(0);
    expect(rebuildCard.gradeNote).toBeDefined();

    const assessment = buildHotSeatSeatAssessment(missed);
    expect(assessment.mandateEvidence?.length ?? 0).toBeGreaterThan(0);
    expect(assessment.scoreBreakdown?.length ?? 0).toBeGreaterThan(0);
    expect(
      assessment.scoreBreakdown?.reduce((sum, entry) => sum + entry.points, 0) ?? 0,
    ).toBeCloseTo(assessment.score, 0);
  });

  test('report card and seat receipts format scenario money through hotSeatDisplayDollars', () => {
    const state = buildLeague({
      scenarioId: 'okc-2012',
      seasonYear: 2012,
      userNames: ['Kevin Durant', 'Russell Westbrook', 'James Harden'],
    });
    const payroll = state.players
      .filter((player) => player.teamId === state.userTeamId)
      .reduce((sum, player) => sum + player.contract.salaryDollars, 0);
    const expected = `$${(hotSeatDisplayDollars(payroll, 'okc-2012') / 1_000_000).toFixed(1)}M`;
    const card = buildUniverseReportCard(state);
    const cardCap = card.receipts.find((receipt) => receipt.id === 'cap-sheet');
    expect(cardCap?.stat).toBe(expected);
    expect(cardCap?.detail).toContain(expected);
    const assessment = buildHotSeatSeatAssessment(state);
    const assessmentCap = assessment.receipts.find((receipt) => receipt.id === 'cap-sheet');
    expect(assessmentCap?.stat).toBe(expected);
    expect(assessmentCap?.detail).toContain(expected);

    const legacy = buildLeague();
    const legacyPayroll = legacy.players
      .filter((player) => player.teamId === legacy.userTeamId)
      .reduce((sum, player) => sum + player.contract.salaryDollars, 0);
    const legacyExpected = `$${(legacyPayroll / 1_000_000).toFixed(1)}M`;
    expect(
      buildUniverseReportCard(legacy).receipts.find((receipt) => receipt.id === 'cap-sheet')?.stat,
    ).toBe(legacyExpected);
  });

  test('trade notes and receipts include both players and picks, and grading distinguishes real busts and overpays', () => {
    const state = buildLeague();
    const userOut = state.players.find((player) => player.playerId === 'player-team-00-0');
    const partnerOut = state.players.find((player) => player.playerId === 'player-team-01-0');
    if (userOut === undefined || partnerOut === undefined) throw new Error('missing players');
    configurePlayer(userOut, {
      age: 28,
      overall: 80,
      salaryDollars: 20_000_000,
      yearsRemaining: 2,
    });
    configurePlayer(partnerOut, {
      age: 28,
      overall: 80,
      salaryDollars: 20_000_000,
      yearsRemaining: 2,
    });
    userOut.starPatience = 10;
    partnerOut.starPatience = 20;
    const userPick = state.draftAssets.find(
      (asset) =>
        asset.kind === 'pick' &&
        asset.ownerTeamId === state.userTeamId &&
        asset.round === 2 &&
        asset.draftYear === state.seasonYear + 2,
    );
    if (userPick === undefined) throw new Error('missing user pick');
    const proposal: TradeProposal = {
      sides: [
        { teamId: state.userTeamId, playerIds: [userOut.playerId], assetIds: [userPick.pickId] },
        {
          teamId: franchiseIdSchema.parse('team-01'),
          playerIds: [partnerOut.playerId],
          assetIds: [],
        },
      ],
    };
    const partnerAcceptance = universePartnerTradeAcceptance(state, proposal);
    expect(partnerAcceptance?.accepted).toBe(true);
    expect(partnerAcceptance?.fleeced).toBe(false);
    expect(partnerAcceptance?.youngCoreBlocked).toBe(false);
    expect(universeTeamTradeAcceptance(state, proposal, state.userTeamId)?.fleecing).toBe(false);
    const executed = apply(state, { type: 'execute-hot-seat-trade', proposal });
    expect(executed.result.status).toBe('accepted');
    expect(
      executed.state.players.find((player) => player.playerId === userOut.playerId)?.starPatience,
    ).toBe(universePatienceAfterTeamMove(10));
    expect(
      executed.state.players.find((player) => player.playerId === partnerOut.playerId)
        ?.starPatience,
    ).toBe(universePatienceAfterTeamMove(20));
    const tradeEntry = executed.state.gmLedger.find((entry) => entry.kind === 'trade');
    if (tradeEntry?.kind !== 'trade') throw new Error('missing trade ledger');
    expect(tradeEntry.note).toContain(userOut.displayName);
    expect(tradeEntry.note).toContain(partnerOut.displayName);
    expect(tradeEntry.note).toContain('2nd-round pick');
    expect(tradeEntry.outgoingAssetLabels).toHaveLength(1);
    expect(tradeEntry.outgoingPlayerNames).toEqual([userOut.displayName]);
    const card = buildUniverseReportCard(executed.state);
    const tradeReceipt = card.receipts.find(
      (receipt) =>
        (receipt.id === 'biggest-fleece' || receipt.id === 'worst-trade') &&
        receipt.detail.includes(userOut.displayName),
    );
    expect(tradeReceipt?.detail).toContain(partnerOut.displayName);
    expect(tradeReceipt?.detail).toContain('2nd-round pick');

    const missedTrade = buildLeague();
    const userMiss = missedTrade.players.find((player) => player.playerId === 'player-team-00-0');
    const partnerMiss = missedTrade.players.find(
      (player) => player.playerId === 'player-team-01-0',
    );
    if (userMiss === undefined || partnerMiss === undefined) throw new Error('missing players');
    configurePlayer(userMiss, {
      age: 25,
      overall: 88,
      salaryDollars: 20_000_000,
      yearsRemaining: 2,
      rookieScale: true,
    });
    configurePlayer(partnerMiss, {
      age: 34,
      overall: 64,
      salaryDollars: 20_000_000,
      yearsRemaining: 2,
    });
    const overpayProposal: TradeProposal = {
      sides: [
        { teamId: missedTrade.userTeamId, playerIds: [userMiss.playerId], assetIds: [] },
        {
          teamId: franchiseIdSchema.parse('team-01'),
          playerIds: [partnerMiss.playerId],
          assetIds: [],
        },
      ],
    };
    expect(
      universeTeamTradeAcceptance(missedTrade, overpayProposal, missedTrade.userTeamId)?.fleecing,
    ).toBe(false);
    const overpayOutcome = apply(missedTrade, {
      type: 'execute-hot-seat-trade',
      proposal: overpayProposal,
    });
    expect(overpayOutcome.result.status).toBe('accepted');
    const overpayCard = buildUniverseReportCard(overpayOutcome.state);
    expect(overpayCard.receipts.find((receipt) => receipt.id === 'worst-trade')?.detail).toContain(
      'Overpaid',
    );
    expect(overpayCard.receipts.find((receipt) => receipt.id === 'worst-trade')?.detail).toContain(
      userMiss.displayName,
    );
    expect(overpayCard.receipts.find((receipt) => receipt.id === 'worst-trade')?.detail).toContain(
      partnerMiss.displayName,
    );

    const positiveOnly = buildLeague();
    positiveOnly.gmLedger.push(
      {
        kind: 'trade',
        entryId: 'trade-positive',
        seasonKey: positiveOnly.seasonKey,
        partnerTeamId: franchiseIdSchema.parse('team-01'),
        partnerTeamName: 'Team 1',
        outgoingPlayerNames: ['Bench Guy'],
        incomingPlayerNames: ['Star Guy', 'Pick Guy'],
        outgoingAssetLabels: [],
        incomingAssetLabels: ['2019 1st-round pick (unprotected)'],
        netValueGain: 12.5,
        note: 'Good trade.',
      },
      {
        kind: 'draft-pick',
        entryId: 'draft-positive',
        seasonKey: positiveOnly.seasonKey,
        pickId: 'pick-positive',
        pickNumber: 40,
        round: 2,
        prospectId: 'prospect-positive',
        prospectName: 'Solid Rookie',
        teamId: positiveOnly.userTeamId,
        teamName: 'Team 0',
        trueOverall: 72,
        scoutedOverall: 70,
        note: 'Solid pick.',
      },
    );
    const positiveCard = buildUniverseReportCard(positiveOnly);
    expect(positiveCard.receipts.find((receipt) => receipt.id === 'worst-trade')?.detail).toBe(
      'No overpays on record.',
    );
    expect(positiveCard.receipts.find((receipt) => receipt.id === 'draft-bust')?.detail).toBe(
      'No draft busts on record.',
    );
  });

  test('manual trade execution rejects guard-flagged packages and legacy offer APIs only surface executable offers', () => {
    const guardState = buildLeague();
    const young = guardState.players.find((player) => player.playerId === 'player-team-01-0');
    const prime = guardState.players.find((player) => player.playerId === 'player-team-00-0');
    if (young === undefined || prime === undefined) throw new Error('missing players');
    configurePlayer(young, {
      age: 21,
      overall: 88,
      salaryDollars: 8_000_000,
      yearsRemaining: 2,
      rookieScale: true,
    });
    configurePlayer(prime, {
      age: 25,
      overall: 89,
      salaryDollars: 43_000_000,
      yearsRemaining: 3,
    });
    const blockedProposal: TradeProposal = {
      sides: [
        { teamId: guardState.userTeamId, playerIds: [prime.playerId], assetIds: [] },
        { teamId: franchiseIdSchema.parse('team-01'), playerIds: [young.playerId], assetIds: [] },
      ],
    };
    const partnerBlocked = universePartnerTradeAcceptance(guardState, blockedProposal);
    expect(partnerBlocked?.youngCoreBlocked || partnerBlocked?.fleeced).toBe(true);
    const expectedBlockedCode =
      partnerBlocked?.youngCoreBlocked && !partnerBlocked.fleeced
        ? 'trade-young-core-blocked'
        : 'trade-partner-fleeced';
    const blocked = executeUniverseTrade(structuredClone(guardState), blockedProposal);
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) {
      expect(blocked.rejection.code).toBe(expectedBlockedCode);
      expect(blocked.rejection.message.length).toBeGreaterThan(10);
    }
    const blockedCommand = apply(guardState, {
      type: 'execute-hot-seat-trade',
      proposal: blockedProposal,
    });
    expect(blockedCommand.result.status).toBe('rejected');
    expect(blockedCommand.result.rejection?.code).toBe(expectedBlockedCode);

    const fleeceState = buildLeague();
    const lowUser = fleeceState.players.find((player) => player.playerId === 'player-team-00-0');
    const starPartner = fleeceState.players.find(
      (player) => player.playerId === 'player-team-01-0',
    );
    if (lowUser === undefined || starPartner === undefined) throw new Error('missing players');
    configurePlayer(lowUser, {
      age: 34,
      overall: 62,
      salaryDollars: 20_000_000,
      yearsRemaining: 2,
    });
    configurePlayer(starPartner, {
      age: 25,
      overall: 88,
      salaryDollars: 20_000_000,
      yearsRemaining: 2,
    });
    const fleeceProposal: TradeProposal = {
      sides: [
        { teamId: fleeceState.userTeamId, playerIds: [lowUser.playerId], assetIds: [] },
        {
          teamId: franchiseIdSchema.parse('team-01'),
          playerIds: [starPartner.playerId],
          assetIds: [],
        },
      ],
    };
    const fleeced = executeUniverseTrade(structuredClone(fleeceState), fleeceProposal);
    expect(fleeced.ok).toBe(false);
    if (!fleeced.ok) expect(fleeced.rejection.code).toBe('trade-partner-fleeced');

    const missingPartner = executeUniverseTrade(structuredClone(guardState), {
      sides: [
        { teamId: guardState.userTeamId, playerIds: [prime.playerId], assetIds: [] },
        { teamId: guardState.userTeamId, playerIds: [], assetIds: [] },
      ],
    });
    expect(missingPartner.ok).toBe(false);
    if (!missingPartner.ok) expect(missingPartner.rejection.code).toBe('trade-invalid');

    const offerState = buildLeague();
    const bestPlayer = offerState.players
      .filter((player) => player.teamId === offerState.userTeamId)
      .sort(
        (left, right) =>
          right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
          left.playerId.localeCompare(right.playerId),
      )[0];
    if (bestPlayer === undefined) throw new Error('missing best player');
    const legacyOffers = universeTradeOffersForUserBestPlayer(offerState);
    expect(legacyOffers).toEqual(
      universeShopTradePlayer(offerState, bestPlayer.playerId, { maxOffers: 5 }),
    );
    for (const offer of legacyOffers) {
      const partner = universePartnerTradeAcceptance(offerState, offer.proposal);
      expect(partner?.accepted).toBe(true);
      expect(partner?.fleeced).toBe(false);
      expect(partner?.youngCoreBlocked).toBe(false);
      expect(
        universeTeamTradeAcceptance(offerState, offer.proposal, offerState.userTeamId)?.fleecing,
      ).toBe(false);
    }
    const playerOffers = universeTradeOffersForPlayer(offerState, bestPlayer.playerId);
    expect(playerOffers).toEqual(legacyOffers);
    for (const offer of playerOffers.slice(0, 2)) {
      const attempt = executeUniverseTrade(structuredClone(offerState), offer.proposal);
      expect(attempt.ok).toBe(true);
    }
  });

  test('shared trade verdict is pure and matches execution gates, reasons, and voluntary overpay', () => {
    const expectParity = (state: UniverseState, proposal: TradeProposal) => {
      const before = structuredClone(state);
      const verdict = universeTradeVerdict(state, proposal);
      expect(state).toEqual(before);
      const attempt = executeUniverseTrade(structuredClone(state), proposal);
      if (verdict.executable) {
        expect(attempt.ok).toBe(true);
        expect(verdict.rejection).toBeNull();
      } else {
        expect(attempt.ok).toBe(false);
        if (!attempt.ok) expect(verdict.rejection).toEqual(attempt.rejection);
      }
      return verdict;
    };
    const matchedProposal = (state: UniverseState): TradeProposal => {
      const userPlayer = state.players.find((player) => player.playerId === 'player-team-00-0');
      const partnerPlayer = state.players.find((player) => player.playerId === 'player-team-01-0');
      if (userPlayer === undefined || partnerPlayer === undefined) {
        throw new Error('missing matched players');
      }
      configurePlayer(userPlayer, {
        age: 27,
        overall: 80,
        salaryDollars: 10_000_000,
        yearsRemaining: 2,
      });
      configurePlayer(partnerPlayer, {
        age: 27,
        overall: 80,
        salaryDollars: 10_000_000,
        yearsRemaining: 2,
      });
      return {
        sides: [
          { teamId: state.userTeamId, playerIds: [userPlayer.playerId], assetIds: [] },
          {
            teamId: franchiseIdSchema.parse('team-01'),
            playerIds: [partnerPlayer.playerId],
            assetIds: [],
          },
        ],
      };
    };

    // Trade deadline and locked phase block before any value judgement.
    const deadlineState = buildLeague();
    const deadlineProposal = matchedProposal(deadlineState);
    deadlineState.season.completedRegularSlots = deadlineState.header.tradeDeadlineSlot;
    const deadlineVerdict = expectParity(deadlineState, deadlineProposal);
    expect(deadlineVerdict.legal).toBe(false);
    expect(deadlineVerdict.rejection?.code).toBe('trade-deadline-passed');
    expect(
      deadlineVerdict.violations.some((violation) => violation.code === 'trade-deadline-passed'),
    ).toBe(true);

    const lockedState = buildLeague();
    const lockedProposal = matchedProposal(lockedState);
    lockedState.phase = 'playoffs';
    const lockedVerdict = expectParity(lockedState, lockedProposal);
    expect(lockedVerdict.rejection?.code).toBe('trade-locked');
    expect(lockedVerdict.reasons[0]).toContain('locked during playoffs');

    // Missing partner and structural illegality keep execution precedence.
    const guardState = buildLeague();
    const prime = guardState.players.find((player) => player.playerId === 'player-team-00-0');
    if (prime === undefined) throw new Error('missing prime');
    const missingPartnerVerdict = expectParity(guardState, {
      sides: [
        { teamId: guardState.userTeamId, playerIds: [prime.playerId], assetIds: [] },
        { teamId: guardState.userTeamId, playerIds: [], assetIds: [] },
      ],
    });
    expect(missingPartnerVerdict.rejection?.code).toBe('trade-invalid');

    const illegalState = buildLeague();
    const illegalProposal = matchedProposal(illegalState);
    const illegalFirstSide = illegalProposal.sides[0];
    if (illegalFirstSide !== undefined) {
      illegalFirstSide.playerIds = [playerIdSchema.parse('player-team-01-1')];
    }
    const illegalVerdict = expectParity(illegalState, illegalProposal);
    expect(illegalVerdict.genericLegal).toBe(false);
    expect(illegalVerdict.legal).toBe(false);
    expect(illegalVerdict.rejection?.code).toBe('trade-illegal');
    expect(illegalVerdict.violations.length).toBeGreaterThan(0);

    // Fleecing the partner surfaces both raw-value guards as reasons.
    const fleeceState = buildLeague();
    const lowUser = fleeceState.players.find((player) => player.playerId === 'player-team-00-0');
    const starPartner = fleeceState.players.find(
      (player) => player.playerId === 'player-team-01-0',
    );
    if (lowUser === undefined || starPartner === undefined) throw new Error('missing players');
    configurePlayer(lowUser, {
      age: 34,
      overall: 62,
      salaryDollars: 5_000_000,
      yearsRemaining: 2,
    });
    configurePlayer(starPartner, {
      age: 25,
      overall: 88,
      salaryDollars: 5_000_000,
      yearsRemaining: 2,
    });
    const fleeceVerdict = expectParity(fleeceState, {
      sides: [
        { teamId: fleeceState.userTeamId, playerIds: [lowUser.playerId], assetIds: [] },
        {
          teamId: franchiseIdSchema.parse('team-01'),
          playerIds: [starPartner.playerId],
          assetIds: [],
        },
      ],
    });
    // The user-fleecing guard alone keeps the deal unexecutable even
    // though it is otherwise legal, so the preview must not report an
    // accepting partner.
    expect(fleeceVerdict.legal).toBe(true);
    expect(fleeceVerdict.partnerAccepted).toBe(false);
    expect(fleeceVerdict.userAcceptance?.fleecing).toBe(true);
    expect(fleeceVerdict.reasons.join(' ')).toContain('would fleece');
    expect(
      fleeceVerdict.violations.some((violation) => violation.code === 'trade-user-fleecing'),
    ).toBe(true);

    // A young cornerstone moved cheaply is blocked with its own reason.
    const youngState = buildLeague();
    const youngUser = youngState.players.find((player) => player.playerId === 'player-team-00-0');
    const youngPartner = youngState.players.find(
      (player) => player.playerId === 'player-team-01-0',
    );
    if (youngUser === undefined || youngPartner === undefined) throw new Error('missing players');
    configurePlayer(youngUser, {
      age: 25,
      overall: 89,
      salaryDollars: 43_000_000,
      yearsRemaining: 3,
    });
    configurePlayer(youngPartner, {
      age: 21,
      overall: 88,
      salaryDollars: 8_000_000,
      yearsRemaining: 2,
      rookieScale: true,
    });
    const youngVerdict = expectParity(youngState, {
      sides: [
        { teamId: youngState.userTeamId, playerIds: [youngUser.playerId], assetIds: [] },
        {
          teamId: franchiseIdSchema.parse('team-01'),
          playerIds: [youngPartner.playerId],
          assetIds: [],
        },
      ],
    });
    expect(youngVerdict.partnerAcceptance?.youngCoreBlocked).toBe(true);
    expect(youngVerdict.partnerAccepted).toBe(false);
    expect(
      youngVerdict.violations.some((violation) => violation.code === 'trade-young-core-blocked'),
    ).toBe(true);

    // Post-trade roster bounds are the final gate.
    const rosterState = buildLeague();
    rosterState.players = rosterState.players.filter(
      (player) =>
        player.teamId !== 'team-01' ||
        [
          'player-team-01-0',
          'player-team-01-1',
          'player-team-01-2',
          'player-team-01-3',
          'player-team-01-4',
        ].includes(player.playerId),
    );
    const rosterPartner = rosterState.players.find(
      (player) => player.playerId === 'player-team-01-0',
    );
    const rosterPick = rosterState.draftAssets.find(
      (asset) =>
        asset.ownerTeamId === rosterState.userTeamId &&
        asset.kind === 'pick' &&
        asset.round === 1 &&
        asset.draftYear > rosterState.seasonYear,
    );
    if (rosterPartner === undefined || rosterPick === undefined) {
      throw new Error('missing roster pieces');
    }
    configurePlayer(rosterPartner, {
      age: 30,
      overall: 62,
      salaryDollars: 3_000_000,
      yearsRemaining: 1,
    });
    const rosterVerdict = expectParity(rosterState, {
      sides: [
        { teamId: rosterState.userTeamId, playerIds: [], assetIds: [rosterPick.pickId] },
        {
          teamId: franchiseIdSchema.parse('team-01'),
          playerIds: [rosterPartner.playerId],
          assetIds: [],
        },
      ],
    });
    expect(rosterVerdict.rosterCountsAfter.find((entry) => entry.teamId === 'team-01')?.count).toBe(
      4,
    );
    expect(rosterVerdict.reasons.join(' ')).toContain('with 4 standard-slot players (needs 5-15)');

    // In-season trades cannot shrink a roster below the 12-player
    // standard minimum (legacy short rosters keep their lower floor),
    // but the same dip to five is valid offseason consolidation
    // (next-season setup refills rosters to twelve before play resumes).
    const flexState = buildLeague();
    flexState.players = flexState.players.filter(
      (player) =>
        player.teamId !== 'team-01' ||
        [
          'player-team-01-0',
          'player-team-01-1',
          'player-team-01-2',
          'player-team-01-3',
          'player-team-01-4',
          'player-team-01-5',
        ].includes(player.playerId),
    );
    const flexPartner = flexState.players.find((player) => player.playerId === 'player-team-01-0');
    const flexPick = flexState.draftAssets.find(
      (asset) =>
        asset.ownerTeamId === flexState.userTeamId &&
        asset.kind === 'pick' &&
        asset.round === 1 &&
        asset.draftYear > flexState.seasonYear,
    );
    if (flexPartner === undefined || flexPick === undefined) {
      throw new Error('missing roster flexibility pieces');
    }
    configurePlayer(flexPartner, {
      age: 30,
      overall: 62,
      salaryDollars: 3_000_000,
      yearsRemaining: 1,
    });
    const flexProposal: TradeProposal = {
      sides: [
        { teamId: flexState.userTeamId, playerIds: [], assetIds: [flexPick.pickId] },
        {
          teamId: franchiseIdSchema.parse('team-01'),
          playerIds: [flexPartner.playerId],
          assetIds: [],
        },
      ],
    };
    const inSeasonVerdict = expectParity(flexState, flexProposal);
    expect(
      inSeasonVerdict.violations.some(
        (violation) => violation.code === 'trade-roster-invalid' && violation.teamId === 'team-01',
      ),
    ).toBe(true);
    expect(inSeasonVerdict.reasons.join(' ')).toContain(
      'with 5 standard-slot players (needs 6-15)',
    );
    const offseasonState = structuredClone(flexState);
    offseasonState.phase = 'options-extensions-fa';
    const offseasonVerdict = expectParity(offseasonState, flexProposal);
    expect(
      offseasonVerdict.violations.some((violation) => violation.code === 'trade-roster-invalid'),
    ).toBe(false);

    // Voluntary user overpay still executes: the user side is never
    // required to pass its own generic acceptance threshold.
    const overpayState = buildLeague();
    const overpayProposal = matchedProposal(overpayState);
    const overpayUser = overpayState.players.find(
      (player) => player.playerId === 'player-team-00-0',
    );
    const overpayPartner = overpayState.players.find(
      (player) => player.playerId === 'player-team-01-0',
    );
    if (overpayUser === undefined || overpayPartner === undefined) {
      throw new Error('missing players');
    }
    configurePlayer(overpayUser, {
      age: 25,
      overall: 88,
      salaryDollars: 20_000_000,
      yearsRemaining: 2,
      rookieScale: true,
    });
    configurePlayer(overpayPartner, {
      age: 34,
      overall: 64,
      salaryDollars: 20_000_000,
      yearsRemaining: 2,
    });
    const overpayVerdict = expectParity(overpayState, overpayProposal);
    expect(overpayVerdict.executable).toBe(true);
    expect(overpayVerdict.userAcceptance?.fleecing).toBe(false);
  });

  test('shop offers and legal counters only surface verdict-executable deals', () => {
    const offerState = buildLeague();
    const bestPlayer = offerState.players
      .filter((player) => player.teamId === offerState.userTeamId)
      .sort(
        (left, right) =>
          right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
          left.playerId.localeCompare(right.playerId),
      )[0];
    if (bestPlayer === undefined) throw new Error('missing best player');
    const offers = universeShopTradePlayer(offerState, bestPlayer.playerId, { maxOffers: 5 });
    expect(offers.length).toBeGreaterThan(0);
    for (const offer of offers) {
      expect(universeTradeVerdict(offerState, offer.proposal).executable).toBe(true);
      const attempt = executeUniverseTrade(structuredClone(offerState), offer.proposal);
      expect(attempt.ok).toBe(true);
    }

    const deadlineState = buildLeague();
    deadlineState.season.completedRegularSlots = deadlineState.header.tradeDeadlineSlot;
    const deadlineOffers = universeShopTradePlayer(deadlineState, bestPlayer.playerId, {
      maxOffers: 5,
    });
    expect(deadlineOffers).toEqual([]);

    const counterState = buildLeague();
    const lowUserPlayer = [...counterState.players]
      .filter((player) => player.teamId === counterState.userTeamId)
      .sort(
        (left, right) =>
          left.summaryRatings.overallRating - right.summaryRatings.overallRating ||
          left.playerId.localeCompare(right.playerId),
      )[0];
    const bestPartnerPlayer = [...counterState.players]
      .filter((player) => player.teamId !== counterState.userTeamId)
      .sort(
        (left, right) =>
          right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
          left.playerId.localeCompare(right.playerId),
      )[0];
    if (lowUserPlayer === undefined || bestPartnerPlayer === undefined) {
      throw new Error('missing counter players');
    }
    const rejected: TradeProposal = {
      sides: [
        { teamId: counterState.userTeamId, playerIds: [lowUserPlayer.playerId], assetIds: [] },
        {
          teamId: bestPartnerPlayer.teamId,
          playerIds: [bestPartnerPlayer.playerId],
          assetIds: [],
        },
      ],
    };
    const counters = universeLegalTradeCounters(counterState, rejected, { maxCounters: 4 });
    for (const counter of counters) {
      expect(universeTradeVerdict(counterState, counter.proposal).executable).toBe(true);
    }
  });
});
