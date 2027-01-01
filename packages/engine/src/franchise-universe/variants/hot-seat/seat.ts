import {
  hotSeatOutcomeViewSchema,
  hotSeatSeatAssessmentSchema,
  hotSeatSeatOutlookSchema,
  type HotSeatFrozenFinancials,
  type HotSeatFrozenOutcome,
  type HotSeatFrozenRosterPlayer,
  type HotSeatOutcomeView,
  type HotSeatSeatAssessment,
  type HotSeatSeatOutlook,
  type HotSeatSeatStatus,
  type HotSeatScoreComponent,
  type UniverseState,
  type HotSeatRequirementResult,
} from '@hoop-rush/data-contracts';
import { awardUniverseBadge } from '../../badges.ts';
import { archiveUniverseSeason, buildUniverseReportCard, formatMoneyCompact, truncate } from '../../history.ts';
import { isUngradedUniverseRun } from '../../run-variant.ts';
import {
  applyHotSeatMandateGradePolicy,
  buildUniverseCapSummary,
  collectUniverseRunMetrics,
  describeTradePieces,
  draftLedgerStats,
  evaluateHotSeatMandate,
  tradeLedgerStats,
  userRosterOf,
  winPctOf,
} from '../../insights.ts';
import { getHotSeatScenarioRule, scenarioMandateReachable, type UniverseRunTotals } from './scenario-rules.ts';
import { universeLedgerEntryId } from '../../seeds.ts';
import { clamp, round1 } from '../../util.ts';
import { buildRebuildRushTracker } from '../rebuild-rush/lifecycle.ts';
import { rebuildRushDefinitionForState } from '../rebuild-rush/catalog.ts';

const SEVERE_FAILURE_SCORE = 35;

export interface HotSeatSeatAssessmentOptions {
  readonly includeCurrentSeason?: boolean;
}

function historyHasCurrentSeason(state: UniverseState): boolean {
  return state.history.some((entry) => entry.seasonKey === state.seasonKey);
}

function runTotalsForAssessment(state: UniverseState, options: HotSeatSeatAssessmentOptions): UniverseRunTotals {
  const includeCurrent = options.includeCurrentSeason ?? !historyHasCurrentSeason(state);
  return collectUniverseRunMetrics(state, { includeCurrentSeason: includeCurrent });
}

function defaultRequirements(state: UniverseState, seasonIndex: number, totals: UniverseRunTotals): HotSeatRequirementResult[] {
  const mandate = state.header.ownerMandate;
  const clockYears = Math.max(1, state.header.clockYears);
  const pace = Math.max(0, seasonIndex / clockYears);
  let met = false;
  let detail = '';
  switch (mandate.kind) {
    case 'win-championship':
      met = totals.titles >= 1;
      detail = `${String(totals.titles)} championship(s) raised.`;
      break;
    case 'win-titles': {
      const target = mandate.targetTitles ?? 1;
      met = totals.titles >= target;
      detail = `${String(totals.titles)} title(s) against a target of ${String(target)}.`;
      break;
    }
    case 'reach-conference-finals':
      met = totals.conferenceFinals >= 1;
      detail = `${String(totals.conferenceFinals)} conference finals appearance(s).`;
      break;
    case 'reach-finals':
      met = totals.finals >= 1;
      detail = `${String(totals.finals)} NBA Finals appearance(s).`;
      break;
    case 'win-playoff-series': {
      const target = mandate.targetSeriesWins ?? 1;
      met = totals.seriesWins >= target;
      detail = `${String(totals.seriesWins)} series win(s) against a target of ${String(target)}.`;
      break;
    }
    case 'win-total': {
      const target = mandate.targetWins ?? 0;
      const expected = Math.round(target * pace);
      met = totals.totalWins >= expected;
      detail = `${String(totals.totalWins)} wins against a ${String(target)}-win pace (${String(expected)} expected so far).`;
      break;
    }
    case 'make-playoffs': {
      const target = mandate.targetPlayoffs ?? 0;
      const expected = Math.round(target * pace);
      met = totals.playoffBerths >= expected;
      detail = `${String(totals.playoffBerths)} playoff berth(s) against a ${String(target)}-berth pace (${String(expected)} expected so far).`;
      break;
    }
  }
  const requirements: HotSeatRequirementResult[] = [{ id: 'mandate-pace', label: mandate.label, met, detail }];
  const competitive = totals.currentWins >= 32 || totals.playoffBerths >= 1 || totals.titles >= 1;
  requirements.push({
    id: 'competitive',
    label: 'Stay competitive',
    met: competitive,
    detail: `${String(totals.currentWins)} wins this season.`,
  });
  return requirements;
}

function currentSeasonFinishWeight(state: UniverseState, ruleBuildThroughDraft: boolean, seasonIndex: number): number {
  if (!ruleBuildThroughDraft) return 70;
  if (seasonIndex <= 1) return 24;
  if (seasonIndex === 2) return 45;
  return 62;
}

function currentSeasonPlayoffBonus(state: UniverseState): number {
  const finish = state.playoffs?.userFinish ?? null;
  if (finish === 'champion') return 12;
  if (finish === 'finals') return 7;
  if (finish === 'conference-finals') return 4;
  if (finish === 'semifinals') return 2;
  if (finish === 'first-round') return 1;
  return 0;
}

function scoreAssessment(input: {
  state: UniverseState;
  requirements: readonly HotSeatRequirementResult[];
  totals: UniverseRunTotals;
  seasonIndex: number;
  buildThroughDraft: boolean;
  isScenario: boolean;
}): { rawScore: number; breakdown: HotSeatScoreComponent[] } {
  const { state, requirements, totals, seasonIndex, buildThroughDraft, isScenario } = input;
  const winPct = winPctOf(totals.currentWins, totals.currentLosses);
  const winWeight = currentSeasonFinishWeight(state, buildThroughDraft, seasonIndex);
  const breakdown: HotSeatScoreComponent[] = [];
  let total = 0;
  const addComponent = (id: string, label: string, points: number, detail: string): void => {
    const rounded = round1(points);
    breakdown.push({ id, label: label.slice(0, 96), points: rounded, detail: detail.length <= 240 ? detail : `${detail.slice(0, 239)}…` });
    total += rounded;
  };
  addComponent('baseline', 'Baseline', 50, 'Neutral starting seat score.');
  addComponent(
    'record',
    'Season record',
    (winPct - 0.5) * winWeight,
    `${String(totals.currentWins)}-${String(totals.currentLosses)} (${(winPct * 100).toFixed(1)}% win rate).`,
  );
  const totalRequirements = Math.max(1, requirements.length);
  const metCount = requirements.filter((entry) => entry.met).length;
  const ratio = metCount / totalRequirements;
  addComponent(
    'expectations',
    'Season expectations',
    (ratio - 0.5) * 32,
    `${String(metCount)} of ${String(totalRequirements)} requirements met.`,
  );
  const playoffBonus = currentSeasonPlayoffBonus(state);
  if (playoffBonus !== 0) {
    addComponent('playoff-run', 'Playoff run', playoffBonus, `${state.playoffs?.userFinish?.replaceAll('-', ' ') ?? 'no finish'} finish.`);
  }
  if (buildThroughDraft || state.header.scenarioId === 'sas-2023') {
    const youngBonus = Math.min(6, totals.blueChipYoungCoreCount * 1.5) + Math.min(3, totals.draftedYoungCoreCount * 0.75);
    if (youngBonus !== 0) {
      addComponent(
        'young-core',
        'Young core progress',
        youngBonus,
        `${String(totals.youngCoreCount)} young player(s); ${String(totals.blueChipYoungCoreCount)} blue-chip; ${String(totals.draftedYoungCoreCount)} drafted and retained.`,
      );
    }
  }
  if (isScenario && totals.coreRetained) {
    addComponent('core-retained', 'Core intact', 2, 'The scenario core is still on the roster.');
  }
  if (requirements.some((entry) => entry.id === 'keep-core' && !entry.met)) {
    addComponent('core-lost', 'Core broken', -10, 'A required scenario core player is missing.');
  }
  if (state.playoffs?.championTeamId === state.userTeamId) {
    addComponent('champion', 'Championship bonus', 4, 'Won the championship this season.');
  }
  const clamped = round1(clamp(total, 0, 100));
  if (clamped !== round1(total)) {
    addComponent('score-clamp', 'Score range clamp', clamped - total, 'Score is bounded to the 0-100 scale.');
  }
  return { rawScore: clamped, breakdown };
}

function seatStatusForWarning(level: number, fired: boolean): HotSeatSeatStatus {
  if (fired) return 'fired';
  if (level <= 0) return 'safe';
  if (level === 1) return 'warm';
  if (level === 2) return 'hot';
  return 'final-warning';
}

function assessmentReceipts(input: {
  state: UniverseState;
  requirements: readonly HotSeatRequirementResult[];
  met: boolean;
  expectationLabel: string;
  totals: UniverseRunTotals;
}): HotSeatSeatAssessment['receipts'] {
  const { state, requirements, met, expectationLabel, totals } = input;
  const scenarioId = state.header.scenarioId;
  const receipts: HotSeatSeatAssessment['receipts'] = [];
  const failed = requirements.filter((entry) => !entry.met);
  receipts.push({
    id: 'expectation',
    label: met ? 'Expectation Met' : 'Expectation Missed',
    detail: truncate(
      met
        ? `${expectationLabel} — ${requirements.map((entry) => entry.label).join('; ')}`
        : `${expectationLabel} — missed: ${failed.map((entry) => entry.label).join('; ')}`,
    ),
    stat: `${String(totals.currentWins)}-${String(totals.currentLosses)}`,
  });
  const draftStats = draftLedgerStats(state);
  if (draftStats.best !== null) {
    receipts.push({
      id: 'best-draft-steal',
      label: 'Best Draft Steal',
      detail: truncate(
        `${draftStats.best.entry.prospectName} (Pick #${String(draftStats.best.entry.pickNumber)}) hit ${String(draftStats.best.entry.trueOverall)} OVR (${draftStats.best.stealScore >= 0 ? '+' : ''}${draftStats.best.stealScore.toFixed(1)} vs slot).`,
      ),
      stat: `${draftStats.best.stealScore >= 0 ? '+' : ''}${draftStats.best.stealScore.toFixed(1)}`,
    });
  }
  if (draftStats.worst !== null) {
    receipts.push({
      id: 'draft-bust',
      label: 'Draft Bust',
      detail: truncate(
        `${draftStats.worst.entry.prospectName} (Pick #${String(draftStats.worst.entry.pickNumber)}) landed at ${String(draftStats.worst.entry.trueOverall)} OVR (${draftStats.worst.bustScore.toFixed(1)} vs slot).`,
      ),
      stat: `${draftStats.worst.bustScore >= 0 ? '+' : ''}${draftStats.worst.bustScore.toFixed(1)}`,
    });
  }
  const tradeStats = tradeLedgerStats(state);
  if (tradeStats.best !== null) {
    const incoming = describeTradePieces(tradeStats.best.incomingPlayerNames, tradeStats.best.incomingAssetLabels, 'nothing');
    const outgoing = describeTradePieces(tradeStats.best.outgoingPlayerNames, tradeStats.best.outgoingAssetLabels, 'nothing');
    receipts.push({
      id: 'biggest-fleece',
      label: 'Biggest Fleece',
      detail: truncate(`${tradeStats.best.seasonKey} with ${tradeStats.best.partnerTeamName}: got ${incoming}; sent ${outgoing}.`),
      stat: `${tradeStats.best.netValueGain >= 0 ? '+' : ''}${round1(tradeStats.best.netValueGain).toFixed(1)}`,
    });
  }
  if (tradeStats.worst !== null) {
    const incoming = describeTradePieces(tradeStats.worst.incomingPlayerNames, tradeStats.worst.incomingAssetLabels, 'nothing');
    const outgoing = describeTradePieces(tradeStats.worst.outgoingPlayerNames, tradeStats.worst.outgoingAssetLabels, 'nothing');
    receipts.push({
      id: 'worst-trade',
      label: 'Worst Trade',
      detail: truncate(
        `Overpaid: ${tradeStats.worst.seasonKey} with ${tradeStats.worst.partnerTeamName}: got ${incoming}; sent ${outgoing}.`,
      ),
      stat: `${tradeStats.worst.netValueGain >= 0 ? '+' : ''}${round1(tradeStats.worst.netValueGain).toFixed(1)}`,
    });
  }
  const cap = buildUniverseCapSummary(state);
  receipts.push({
    id: 'cap-sheet',
    label: 'Cap Sheet',
    detail: truncate(
      `${formatMoneyCompact(cap.payrollDollars, scenarioId)} payroll · ${cap.tier.replaceAll('-', ' ')} · ${formatMoneyCompact(cap.capSpaceDollars, scenarioId)} cap space.`,
    ),
    stat: formatMoneyCompact(cap.payrollDollars, scenarioId),
  });
  receipts.push({
    id: 'young-core',
    label: 'Young Core',
    detail: truncate(
      `${String(totals.youngCoreCount)} player(s) age 25 or younger; ${String(totals.blueChipYoungCoreCount)} blue-chip; ${String(totals.draftedYoungCoreCount)} drafted and retained.`,
    ),
    stat: `${String(totals.youngCoreCount)} young`,
  });
  return receipts.slice(0, 8);
}

export function buildHotSeatSeatAssessment(state: UniverseState, options: HotSeatSeatAssessmentOptions = {}): HotSeatSeatAssessment {
  const rule = getHotSeatScenarioRule(state.header.scenarioId);
  const totals = runTotalsForAssessment(state, options);
  const previous = state.seatAssessments[state.seatAssessments.length - 1];
  const clockYears = Math.max(1, state.header.clockYears);
  const seasonIndex = previous === undefined ? 1 : Math.min(clockYears, previous.seasonIndex + 1);
  const seasonsRemaining = Math.max(0, clockYears - seasonIndex);
  const expectation =
    rule === null
      ? { label: state.header.ownerMandate.label, detail: state.header.ownerMandate.description }
      : rule.expectationFor(seasonIndex, seasonsRemaining);
  const requirements =
    rule === null ? defaultRequirements(state, seasonIndex, totals) : rule.requirementsFor(seasonIndex, seasonsRemaining, totals);
  const requirementsMet = requirements.every((entry) => entry.met);
  const scored = scoreAssessment({
    state,
    requirements,
    totals,
    seasonIndex,
    buildThroughDraft: rule?.buildThroughDraft === true,
    isScenario: rule !== null,
  });
  const policy = applyHotSeatMandateGradePolicy(scored.rawScore, requirementsMet);
  const score = policy.score;
  const grade = policy.grade;
  const breakdown = [...scored.breakdown];
  if (policy.adjustment !== 0) {
    breakdown.push({
      id: 'grade-policy',
      label: 'Grade policy adjustment',
      points: policy.adjustment,
      detail: truncate(policy.gradeNote ?? 'Grade policy applied.', 240),
    });
  }
  const mandateStatus = evaluateHotSeatMandate(state, totals);
  const previousWarning = previous !== undefined && !previous.fired ? previous.warningLevel : 0;
  const rebuildingGraceSeasons = rule?.rebuildingGraceSeasons ?? 0;
  const graceActive = rule !== null && seasonIndex <= rebuildingGraceSeasons;
  const severeNow = !requirementsMet && score < SEVERE_FAILURE_SCORE;
  const previousSevere = previous !== undefined && !previous.mandateMet && previous.score < SEVERE_FAILURE_SCORE;
  const remainingSeasons = Math.max(0, clockYears - seasonIndex);
  const recoveryPossible = rule !== null && scenarioMandateReachable(rule, totals, remainingSeasons);
  let warningLevel: number;
  let fired = false;
  if (
    rule !== null &&
    !graceActive &&
    seasonIndex >= 3 &&
    seasonIndex < clockYears &&
    previousWarning >= 2 &&
    severeNow &&
    previousSevere &&
    !recoveryPossible
  ) {
    fired = true;
    warningLevel = 4;
  } else if (requirementsMet && score >= 48) {
    warningLevel = Math.max(0, previousWarning - 1);
  } else if (requirementsMet) {
    warningLevel = previousWarning;
  } else if (graceActive) {
    warningLevel = Math.min(1, previousWarning + 1);
  } else {
    const candidate = previousWarning + 1;
    if (rule !== null && seasonIndex >= clockYears && (previousWarning >= 3 || (previousWarning >= 2 && severeNow && previousSevere))) {
      fired = true;
      warningLevel = 4;
    } else {
      warningLevel = Math.min(3, candidate);
    }
  }
  const seatStatus = seatStatusForWarning(warningLevel, fired);
  const assessmentId = universeLedgerEntryId(
    state.runSeed,
    'seat',
    state.seasonYear,
    `${state.seasonKey}:${String(seasonIndex)}:${String(score)}`,
  );
  const requirementSummary = requirements.map((entry) => `${entry.met ? '✓' : '✗'} ${entry.label}`).join(' · ');
  const seatNote = fired
    ? 'The owner has seen enough: you are fired.'
    : warningLevel >= 3
      ? 'Final warning: another missed expectation could end the run.'
      : warningLevel === 2
        ? 'The seat is hot. Deliver or the warnings will keep escalating.'
        : warningLevel === 1
          ? 'Warm seat: the owner expects a response.'
          : 'Safe for now.';
  const summary = truncate(`${String(totals.currentWins)}-${String(totals.currentLosses)} · ${requirementSummary}. ${seatNote}`);
  return hotSeatSeatAssessmentSchema.parse({
    assessmentId,
    seasonKey: state.seasonKey,
    seasonYear: state.seasonYear,
    seasonIndex,
    grade,
    score,
    mandateMet: requirementsMet,
    expectationLabel: expectation.label,
    expectationDetail: expectation.detail,
    headline: `${grade} — ${requirementsMet ? 'Expectation Met' : 'Expectation Missed'}`,
    summary,
    seatStatus,
    warningLevel,
    fired,
    requirements,
    receipts: assessmentReceipts({ state, requirements, met: requirementsMet, expectationLabel: expectation.label, totals }),
    mandateEvidence: truncate(mandateStatus.evidence),
    scoreBreakdown: breakdown,
    ...(policy.gradeNote === null ? {} : { gradeNote: policy.gradeNote }),
  });
}

function frozenOutcomeSnapshot(
  state: UniverseState,
  reportCard: ReturnType<typeof buildUniverseReportCard>,
): {
  finalRoster: HotSeatFrozenRosterPlayer[];
  finalMandate: UniverseState['header']['ownerMandate'];
  finalFinancials: HotSeatFrozenFinancials;
  finalGrade: HotSeatFrozenOutcome['finalGrade'];
} {
  const roster = userRosterOf(state).map((player) => ({
    playerId: player.playerId,
    displayName: player.displayName,
    age: clamp(Math.round(player.age), 18, 45),
    overall: clamp(Math.round(player.summaryRatings.overallRating), 0, 100),
    salaryDollars: Math.max(0, Math.round(player.contract.salaryDollars)),
    yearsRemaining: clamp(Math.round(player.contract.yearsRemaining), 1, 5),
    optionType: player.contract.optionType,
    isRookie: player.isRookie,
  }));
  const cap = buildUniverseCapSummary(state);
  return {
    finalRoster: roster,
    finalMandate: structuredClone(state.header.ownerMandate),
    finalFinancials: {
      payrollDollars: cap.payrollDollars,
      capSpaceDollars: cap.capSpaceDollars,
      tier: cap.tier,
      expiringPlayerIds: [...cap.expiringPlayerIds],
    },
    finalGrade: reportCard.grade,
  };
}

function scoredSeasonsOf(state: UniverseState): HotSeatFrozenOutcome['scoredSeasons'] {
  const limit = state.header.startedSeasonYear + state.header.clockYears - 1;
  const seasons = state.history
    .filter((entry) => entry.seasonYear <= limit)
    .map((entry) => entry.seasonKey)
    .slice(0, state.header.clockYears);
  return seasons.length > 0 ? seasons : [state.seasonKey];
}

export function applyHotSeatPostseasonAssessment(state: UniverseState): { assessment: HotSeatSeatAssessment; fired: boolean } {
  if (isUngradedUniverseRun(state)) {
    throw new Error(`hot seat: ungraded ${state.variant ?? 'open'} runs do not take seat assessments`);
  }
  if (state.challenge !== undefined) {
    throw new Error('hot seat: Rebuild Rush challenges use their objective lifecycle, not seat assessments');
  }
  const existing = state.seatAssessments.find((entry) => entry.seasonKey === state.seasonKey);
  const assessment = existing ?? buildHotSeatSeatAssessment(state);
  if (existing === undefined) {
    state.seatAssessments.push(assessment);
  }
  if (assessment.fired) {
    state.status = 'fired';
    if (!historyHasCurrentSeason(state)) archiveUniverseSeason(state);
    const finalCard = buildUniverseReportCard(state);
    state.frozenOutcome = {
      kind: 'fired',
      seasonKey: state.seasonKey,
      seasonYear: state.seasonYear,
      scoredSeasons: scoredSeasonsOf(state),
      reportCard: finalCard,
      finalAssessment: assessment,
      fired: true,
      ...frozenOutcomeSnapshot(state, finalCard),
    };
  } else {
    if (assessment.warningLevel > 0) {
      awardUniverseBadge(state, {
        id: `seat-warning-${String(assessment.warningLevel)}`,
        label: assessment.warningLevel === 1 ? 'Warm Seat' : assessment.warningLevel === 2 ? 'Hot Seat' : 'Final Warning',
        detail: `${assessment.expectationLabel}: ${String(assessment.score).padStart(2, '0')} seat score.`,
        earnedSeasonKey: state.seasonKey,
      });
    } else {
      awardUniverseBadge(state, {
        id: 'owner-confidence',
        label: 'Owner Confidence',
        detail: `${assessment.expectationLabel} met with a ${assessment.grade} review.`,
        earnedSeasonKey: state.seasonKey,
      });
    }
    if (getHotSeatScenarioRule(state.header.scenarioId) !== null && assessment.seasonIndex >= state.header.clockYears) {
      if (!historyHasCurrentSeason(state)) archiveUniverseSeason(state);
      freezeCompletedHotSeatOutcome(state, assessment);
    }
  }
  return { assessment, fired: assessment.fired };
}

export function freezeCompletedHotSeatOutcome(state: UniverseState, finalAssessment?: HotSeatSeatAssessment | null): void {
  if (isUngradedUniverseRun(state)) return;
  if (state.challenge !== undefined) return;
  if (state.frozenOutcome !== null) return;
  if (!historyHasCurrentSeason(state)) archiveUniverseSeason(state);
  const reportCard = buildUniverseReportCard(state);
  const assessment =
    finalAssessment ?? [...state.seatAssessments].sort((left, right) => left.seasonIndex - right.seasonIndex).slice(-1)[0] ?? null;
  state.frozenOutcome = {
    kind: 'completed',
    seasonKey: state.seasonKey,
    seasonYear: state.seasonYear,
    scoredSeasons: scoredSeasonsOf(state),
    reportCard,
    finalAssessment: assessment,
    fired: false,
    ...frozenOutcomeSnapshot(state, reportCard),
  };
  state.status = 'completed';
  if (reportCard.mandateMet) {
    awardUniverseBadge(state, {
      id: 'mandate-fulfilled',
      label: 'Mandate Fulfilled',
      detail: `${state.header.ownerMandate.label} — ${reportCard.grade} final review.`,
      earnedSeasonKey: state.seasonKey,
    });
  }
}

function rebuildRushOutlook(state: UniverseState): HotSeatSeatOutlook | null {
  const definition = rebuildRushDefinitionForState(state);
  if (definition === null || state.challenge === undefined) return null;
  const tracker = buildRebuildRushTracker(state, definition);
  if (tracker === null) return null;
  const metCount = tracker.objectives.filter((objective) => objective.met).length;
  const onTrack = metCount === tracker.objectives.length;
  return hotSeatSeatOutlookSchema.parse({
    scenarioId: definition.id,
    seasonIndex: tracker.seasonsTaken,
    seasonsRemaining: 0,
    warningLevel: 0,
    seatStatus: tracker.frozenResult !== null ? 'safe' : 'safe',
    expectationLabel: definition.title,
    expectationDetail: `${String(metCount)} of ${String(tracker.objectives.length)} mandatory objectives met — no season deadline.`,
    onTrack,
    headline: onTrack
      ? `${definition.title}: objectives complete`
      : `${definition.title}: ${String(metCount)}/${String(tracker.objectives.length)} objectives`,
    requirements: tracker.objectives.map((objective) => {
      const objDef = definition.objectives.find((entry) => entry.id === objective.id);
      return { id: objective.id, label: objDef?.label ?? objective.id, met: objective.met, detail: objective.detail };
    }),
  });
}

export function buildHotSeatSeatOutlook(state: UniverseState): HotSeatSeatOutlook {
  const rebuildOutlook = rebuildRushOutlook(state);
  if (rebuildOutlook !== null) return rebuildOutlook;
  const rule = getHotSeatScenarioRule(state.header.scenarioId);
  const totals = collectUniverseRunMetrics(state, { includeCurrentSeason: !historyHasCurrentSeason(state) });
  const previous = state.seatAssessments[state.seatAssessments.length - 1];
  const seasonIndex = Math.min(
    state.header.clockYears,
    previous === undefined ? 1 : Math.min(state.header.clockYears, previous.seasonIndex + (historyHasCurrentSeason(state) ? 0 : 1)),
  );
  const seasonsRemaining = Math.max(0, state.header.clockYears - seasonIndex);
  const expectation =
    rule === null
      ? { label: state.header.ownerMandate.label, detail: state.header.ownerMandate.description }
      : rule.expectationFor(seasonIndex, seasonsRemaining);
  const requirements =
    rule === null ? defaultRequirements(state, seasonIndex, totals) : rule.requirementsFor(seasonIndex, seasonsRemaining, totals);
  const onTrack = requirements.every((entry) => entry.met);
  const warningLevel = previous?.fired === true ? 4 : (previous?.warningLevel ?? 0);
  const seatStatus = previous?.fired === true ? 'fired' : seatStatusForWarning(warningLevel, false);
  return hotSeatSeatOutlookSchema.parse({
    scenarioId: rule?.id ?? null,
    seasonIndex,
    seasonsRemaining,
    warningLevel,
    seatStatus,
    expectationLabel: expectation.label,
    expectationDetail: expectation.detail,
    onTrack,
    headline: onTrack ? `On track: ${expectation.label}` : `Pressure rising: ${expectation.label}`,
    requirements,
  });
}

function rebuildRushOutcomeView(state: UniverseState): HotSeatOutcomeView | null {
  const challenge = state.challenge;
  if (challenge === undefined) return null;
  const definition = rebuildRushDefinitionForState(state);
  if (definition === null) return null;
  const result = challenge.frozenResult;
  const fallbackReport = buildUniverseReportCard(state);
  const reportCard =
    result === null
      ? fallbackReport
      : {
          grade: result.grade,
          score: result.score,
          mandateMet: true,
          headline: `${result.grade} — ${result.gradeTitle}`,
          summary: `Completed ${definition.title} in ${String(result.seasonsTaken)} season(s) with ${result.score.toFixed(1)} points.`,
          receipts: result.categories
            .slice(0, 8)
            .map((category) => ({
              id: category.id,
              label: category.label,
              detail: category.detail,
              stat: `${category.points.toFixed(1)}/${String(category.maxPoints)}`,
            })),
          scoreBreakdown: result.categories
            .slice(0, 12)
            .map((category) => ({
              id: category.id,
              label: category.label,
              points: category.points,
              detail: category.detail.slice(0, 240),
            })),
          mandateEvidence: `${String(result.seasonsTaken)} season(s) · ${result.completedSeasonKey}`,
        };
  const after = result?.after ?? null;
  const finalRoster =
    after === null
      ? undefined
      : after.roster
          .slice(0, 20)
          .map((player) => ({
            playerId: player.playerId,
            displayName: player.displayName,
            age: player.age,
            overall: player.overall,
            salaryDollars: player.salaryDollars,
            yearsRemaining: player.yearsRemaining,
            optionType: 'none' as const,
            isRookie: false,
          }));
  const finalFinancials =
    after === null
      ? undefined
      : {
          payrollDollars: after.payrollDollars,
          capSpaceDollars: after.capSpaceDollars,
          tier: after.tier,
          expiringPlayerIds: after.roster.filter((player) => player.yearsRemaining === 1).map((player) => player.playerId),
        };
  return hotSeatOutcomeViewSchema.parse({
    frozen: result !== null,
    graded: state.status !== 'continued',
    reportCard,
    frozenOutcome: null,
    finalAssessment: null,
    assessments: [],
    canContinue: result !== null && state.status === 'completed',
    challenge,
    challengeResult: result,
    ...(finalRoster === undefined ? {} : { finalRoster }),
    ...(finalFinancials === undefined ? {} : { finalFinancials }),
    ...(result === null ? {} : { finalGrade: result.grade }),
  });
}

export function buildHotSeatOutcomeView(state: UniverseState): HotSeatOutcomeView {
  const challengeView = rebuildRushOutcomeView(state);
  if (challengeView !== null) return challengeView;
  const reportCard = buildUniverseReportCard(state);
  const lastAssessment =
    state.frozenOutcome?.finalAssessment ??
    [...state.seatAssessments].sort((left, right) => left.seasonIndex - right.seasonIndex).slice(-1)[0] ??
    null;
  const fallbackSnapshot = state.status === 'active' ? null : frozenOutcomeSnapshot(state, reportCard);
  const finalRoster = state.frozenOutcome?.finalRoster ?? fallbackSnapshot?.finalRoster;
  const finalMandate = state.frozenOutcome?.finalMandate ?? fallbackSnapshot?.finalMandate;
  const finalFinancials = state.frozenOutcome?.finalFinancials ?? fallbackSnapshot?.finalFinancials;
  const finalGrade = state.frozenOutcome?.finalGrade ?? fallbackSnapshot?.finalGrade;
  return hotSeatOutcomeViewSchema.parse({
    frozen: state.status !== 'active',
    graded: !isUngradedUniverseRun(state) && state.status !== 'continued',
    reportCard,
    frozenOutcome: state.frozenOutcome,
    finalAssessment: lastAssessment,
    assessments: state.seatAssessments,
    canContinue: state.status === 'completed' || state.status === 'fired',
    ...(finalRoster === undefined ? {} : { finalRoster }),
    ...(finalMandate === undefined ? {} : { finalMandate }),
    ...(finalFinancials === undefined ? {} : { finalFinancials }),
    ...(finalGrade === undefined ? {} : { finalGrade }),
  });
}
