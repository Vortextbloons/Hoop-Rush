import type {
  CommandId,
  FullCourtCommand,
  FullCourtCommandResult,
  FullCourtCreateDraftCommand,
  FullCourtDraftPick,
  FullCourtDraftState,
  FullCourtFinishDraftCommand,
  FullCourtPickPlayerCommand,
  FullCourtPurchaseReportCommand,
  FullCourtRemovePlayerCommand,
  FullCourtRerollDraftOfferCommand,
  FullCourtRerollPerkOffersCommand,
  FullCourtReportTarget,
  FullCourtSpendingEntry,
  FullCourtSwapPlayerCommand,
} from '@hoop-rush/data-contracts';
import {
  FULL_COURT_DEFAULT_MONEY,
  FULL_COURT_DRAFT_SCHEMA_VERSION,
  FULL_COURT_MAX_PERKS,
  FULL_COURT_MAX_PERK_REROLLS,
  FULL_COURT_MAX_BOARD_REROLLS,
  FULL_COURT_MAX_REPORTS,
  FULL_COURT_MIN_ROSTER_SIZE,
  FULL_COURT_OPPONENT_VERSION,
  FULL_COURT_PERK_REROLL_PRICE_DOLLARS,
  FULL_COURT_SANDBOX_MONEY,
  canonicalJson,
  fullCourtCreateDraftCommandSchema,
  fullCourtDraftStateSchema,
  fullCourtReportPriceDollars,
  fullCourtReportTargetKey,
  fullCourtRosterLimit,
  seasonDigestHex,
} from '@hoop-rush/data-contracts';
import { assertCatalogSourceMatches } from '../shared/catalog.ts';
import {
  fullCourtAssessPick,
  fullCourtAssessPurchase,
  type FullCourtPickAssessment,
} from './draft-economy.ts';
import {
  fullCourtMinimumCompletionDollars,
  fullCourtPlayerOf,
  fullCourtPoolPlayerOf,
  fullCourtSalaryDollarsOf,
  type FullCourtCatalogIndex,
} from './draft-catalog.ts';
import { createFullCourtDraftPool } from './draft-pool.ts';
import { drawFullCourtRoundOffer } from './draft-offer.ts';
import { drawFullCourtPerkOffers } from './perk-offers.ts';
import {
  acceptFullCourtCommand,
  rejectFullCourtCommand,
  validateFullCourtRunAndRevision,
  type FullCourtCommandEnvironment,
  type FullCourtCommandOutcome,
} from './draft-outcome.ts';
function salaryEntryIdOf(runId: string, playerVersionId: string): string {
  return `fcs-${seasonDigestHex(canonicalJson({ runId, playerVersionId }))}`;
}

function reportEntryIdOf(runId: string, target: FullCourtReportTarget): string {
  return `fcs-${seasonDigestHex(
    canonicalJson({ runId, report: fullCourtReportTargetKey(target) }),
  )}`;
}

function rerollEntryIdOf(runId: string, commandId: CommandId): string {
  return `fcs-${seasonDigestHex(canonicalJson({ runId, reroll: commandId }))}`;
}

function salariesOf(
  state: FullCourtDraftState,
  picks: readonly FullCourtDraftPick[],
  commandId: CommandId,
): FullCourtSpendingEntry[] {
  const previous = new Map(
    state.spending
      .filter((entry) => entry.kind === 'salary' && entry.playerVersionId !== undefined)
      .map((entry) => [entry.playerVersionId, entry] as const),
  );
  const salaries = picks.map((pick) => {
    const playerVersionId = pick.player.playerVersionId;
    const entry = previous.get(playerVersionId);
    return {
      entryId: salaryEntryIdOf(state.runId, playerVersionId),
      kind: 'salary' as const,
      dollars: pick.salaryDollars,
      commandId: entry?.commandId ?? commandId,
      playerVersionId,
    };
  });
  return [...state.spending.filter((entry) => entry.kind !== 'salary'), ...salaries];
}

export interface CreateFullCourtDraftOptions {
  /** Defaults to `'seeded'` for new runs; `'open'` preserves legacy open-catalog fixtures. */
  readonly pool?: 'seeded' | 'open';
}

export function createFullCourtDraftState(
  command: FullCourtCreateDraftCommand,
  index: FullCourtCatalogIndex,
  options: CreateFullCourtDraftOptions = {},
): FullCourtDraftState {
  const parsed = fullCourtCreateDraftCommandSchema.parse(command);
  assertCatalogSourceMatches(index.catalog.source, parsed.catalog);
  const sandbox = parsed.variant === 'sandbox';
  const chaos = parsed.chaos === true;
  const money = parsed.money ?? (sandbox ? FULL_COURT_SANDBOX_MONEY : FULL_COURT_DEFAULT_MONEY);
  const pool =
    sandbox || options.pool === 'open'
      ? undefined
      : createFullCourtDraftPool({ runSeed: parsed.runSeed, index, money, chaos });
  if (!sandbox) {
    const minimumPayroll = fullCourtMinimumCompletionDollars(
      index,
      new Set(),
      FULL_COURT_MIN_ROSTER_SIZE,
      pool,
    );
    if (
      minimumPayroll === null ||
      minimumPayroll > Math.min(money.hardLimitDollars, money.startingWarChestDollars)
    ) {
      throw new Error('The Full Court catalog and budget cannot fill a legal six-player roster');
    }
  }
  const initialBase = {
    schemaVersion: FULL_COURT_DRAFT_SCHEMA_VERSION,
    runId: parsed.runId,
    revision: 1,
    runSeed: parsed.runSeed,
    variant: parsed.variant,
    ...(chaos ? { chaos: true as const } : {}),
    catalog: parsed.catalog,
    money,
    opponentVersion: FULL_COURT_OPPONENT_VERSION,
    ...(pool === undefined ? {} : { pool }),
    stage: 'drafting' as const,
    picks: [],
    spending: [],
  };
  const offer =
    sandbox || options.pool === 'open'
      ? undefined
      : drawFullCourtRoundOffer({ index, state: initialBase, round: 0, reroll: 0 });
  return fullCourtDraftStateSchema.parse({
    ...initialBase,
    perkOffers: drawFullCourtPerkOffers(parsed.runSeed, 0),
    perkRerollsUsed: 0,
    boardRerollsUsed: 0,
    ...(offer === undefined ? {} : { offer }),
  });
}

function rejectPick(
  state: FullCourtDraftState,
  command: FullCourtPickPlayerCommand,
  playerName: string,
  assessment: Extract<FullCourtPickAssessment, { legal: false }>,
): FullCourtCommandOutcome {
  switch (assessment.reason) {
    case 'phase-mismatch':
      return rejectFullCourtCommand(
        state,
        command,
        'phase-mismatch',
        'the roster is already confirmed',
      );
    case 'roster-full':
      return rejectFullCourtCommand(
        state,
        command,
        'roster-full',
        `a ${state.variant} roster holds at most ${String(fullCourtRosterLimit(state.variant))} players`,
      );
    case 'duplicate-player':
      return rejectFullCourtCommand(
        state,
        command,
        'duplicate-player',
        `${playerName} is already on the roster`,
      );
    case 'hard-limit':
      return rejectFullCourtCommand(
        state,
        command,
        'budget-rejected',
        `signing ${playerName} would push payroll past the $${String(state.money.hardLimitDollars)} hard limit`,
      );
    case 'completion':
      return rejectFullCourtCommand(
        state,
        command,
        'budget-rejected',
        `signing ${playerName} leaves no payroll room for the cheapest legal completion`,
      );
    case 'cash':
      return rejectFullCourtCommand(
        state,
        command,
        'budget-rejected',
        assessment.warChestAfterPick < 0
          ? `the War Chest cannot afford to sign ${playerName}`
          : `signing ${playerName} leaves too little in the War Chest to complete the roster`,
      );
  }
}

function withoutOffer(state: FullCourtDraftState): Omit<FullCourtDraftState, 'offer'> {
  const copy = { ...state };
  delete copy.offer;
  return copy;
}

function applyPickPlayer(
  state: FullCourtDraftState,
  command: FullCourtPickPlayerCommand,
  environment: FullCourtCommandEnvironment,
): FullCourtCommandOutcome {
  const mismatch = validateFullCourtRunAndRevision(state, command, environment);
  if (mismatch !== null) return mismatch;
  if (state.spending.some((entry) => entry.commandId === command.commandId)) {
    return rejectFullCourtCommand(
      state,
      command,
      'command-conflict',
      `command ${command.commandId} already charged the War Chest`,
    );
  }
  const player =
    state.offer?.cards.find((card) => card.player.playerVersionId === command.playerVersionId)
      ?.player ?? fullCourtPoolPlayerOf(environment.index, state, command.playerVersionId);
  if (player === null) {
    const inCatalog = fullCourtPlayerOf(environment.index, command.playerVersionId) !== null;
    return rejectFullCourtCommand(
      state,
      command,
      'player-unavailable',
      inCatalog
        ? `player version ${command.playerVersionId} is not in this draft pool`
        : `player version ${command.playerVersionId} is not in the loaded catalog`,
    );
  }
  const salaryDollars = fullCourtSalaryDollarsOf(player);
  const assessment = fullCourtAssessPick({
    index: environment.index,
    state,
    playerId: player.playerId,
    salaryDollars,
  });
  if (!assessment.legal) return rejectPick(state, command, player.displayName, assessment);
  const picks: FullCourtDraftPick[] = [
    ...state.picks,
    { pickOrdinal: state.picks.length, player, salaryDollars },
  ];
  const spending = salariesOf(state, picks, command.commandId);
  const nextOffer =
    state.offer === undefined || picks.length >= fullCourtRosterLimit(state.variant)
      ? undefined
      : drawFullCourtRoundOffer({
          index: environment.index,
          state: { ...state, picks, spending },
          round: picks.length,
          reroll: state.boardRerollsUsed ?? 0,
        });
  const nextState = fullCourtDraftStateSchema.parse({
    ...withoutOffer(state),
    revision: state.revision + 1,
    picks,
    spending,
    ...(nextOffer === undefined ? {} : { offer: nextOffer }),
  });
  return acceptFullCourtCommand(state, command, nextState);
}

function applyRemovePlayer(
  state: FullCourtDraftState,
  command: FullCourtRemovePlayerCommand,
  environment: FullCourtCommandEnvironment,
): FullCourtCommandOutcome {
  const mismatch = validateFullCourtRunAndRevision(state, command, environment);
  if (mismatch !== null) return mismatch;
  if (state.stage !== 'drafting') {
    return rejectFullCourtCommand(
      state,
      command,
      'phase-mismatch',
      'the roster is confirmed; roster membership is fixed for the run',
    );
  }
  if (!state.picks.some((pick) => pick.player.playerVersionId === command.playerVersionId)) {
    return rejectFullCourtCommand(
      state,
      command,
      'player-not-rostered',
      `player version ${command.playerVersionId} is not on the roster`,
    );
  }
  const picks = state.picks
    .filter((pick) => pick.player.playerVersionId !== command.playerVersionId)
    .map((pick, pickOrdinal) => ({ ...pick, pickOrdinal }));
  const spending = salariesOf(state, picks, command.commandId);
  const nextOffer =
    state.offer === undefined
      ? undefined
      : drawFullCourtRoundOffer({
          index: environment.index,
          state: { ...state, picks, spending },
          round: picks.length,
          reroll: state.boardRerollsUsed ?? 0,
        });
  const nextState = fullCourtDraftStateSchema.parse({
    ...withoutOffer(state),
    revision: state.revision + 1,
    picks,
    spending,
    ...(nextOffer === undefined ? {} : { offer: nextOffer }),
  });
  return acceptFullCourtCommand(state, command, nextState);
}

function applyFinishDraft(
  state: FullCourtDraftState,
  command: FullCourtFinishDraftCommand,
  environment: FullCourtCommandEnvironment,
): FullCourtCommandOutcome {
  const mismatch = validateFullCourtRunAndRevision(state, command, environment);
  if (mismatch !== null) return mismatch;
  if (state.stage !== 'drafting') {
    return rejectFullCourtCommand(
      state,
      command,
      'phase-mismatch',
      'the roster is already confirmed',
    );
  }
  if (state.picks.length < FULL_COURT_MIN_ROSTER_SIZE) {
    return rejectFullCourtCommand(
      state,
      command,
      'roster-too-small',
      `finishing requires at least ${String(FULL_COURT_MIN_ROSTER_SIZE)} picks (have ${String(state.picks.length)})`,
    );
  }
  const nextState = fullCourtDraftStateSchema.parse({
    ...withoutOffer(state),
    revision: state.revision + 1,
    stage: 'complete',
  });
  return acceptFullCourtCommand(state, command, nextState);
}

function applyPurchaseReport(
  state: FullCourtDraftState,
  command: FullCourtPurchaseReportCommand,
  environment: FullCourtCommandEnvironment,
): FullCourtCommandOutcome {
  const mismatch = validateFullCourtRunAndRevision(state, command, environment);
  if (mismatch !== null) return mismatch;
  if (state.spending.some((entry) => entry.commandId === command.commandId)) {
    return rejectFullCourtCommand(
      state,
      command,
      'command-conflict',
      `command ${command.commandId} already charged the War Chest`,
    );
  }
  const targetKey = fullCourtReportTargetKey(command.target);
  if (
    (state.reports ?? []).some((report) => fullCourtReportTargetKey(report.target) === targetKey)
  ) {
    return rejectFullCourtCommand(
      state,
      command,
      'report-owned',
      `this run already bought ${command.target.kind} for that target`,
    );
  }
  const legacyTarget =
    (command.target.kind === 'opponent-film' && command.target.gameId !== undefined) ||
    (command.target.kind === 'player-scouting' && command.target.playerVersionId !== undefined);
  if (state.perkOffers !== undefined && !legacyTarget) {
    if (!state.perkOffers.includes(command.target.kind)) {
      return rejectFullCourtCommand(
        state,
        command,
        'perk-not-offered',
        `${command.target.kind} is not part of this run's offer`,
      );
    }
    if ((state.reports?.length ?? 0) >= FULL_COURT_MAX_PERKS) {
      return rejectFullCourtCommand(
        state,
        command,
        'perk-limit',
        `this run already bought ${String(FULL_COURT_MAX_PERKS)} perks`,
      );
    }
  } else if ((state.reports?.length ?? 0) >= FULL_COURT_MAX_REPORTS) {
    return rejectFullCourtCommand(
      state,
      command,
      'report-unavailable',
      'this run has reached its scouting report limit',
    );
  }
  if (command.target.kind === 'player-scouting') {
    // A run-wide report has no single player to validate; legacy per-player
    // purchases still have to point at a version in this draft.
    const targetVersionId = command.target.playerVersionId;
    if (targetVersionId !== undefined) {
      const inOffer =
        state.offer?.cards.some((card) => card.player.playerVersionId === targetVersionId) === true;
      if (!inOffer && fullCourtPoolPlayerOf(environment.index, state, targetVersionId) === null) {
        const inCatalog = fullCourtPlayerOf(environment.index, targetVersionId) !== null;
        return rejectFullCourtCommand(
          state,
          command,
          'player-unavailable',
          inCatalog
            ? `player version ${targetVersionId} is not in this draft pool`
            : `player version ${targetVersionId} is not in the loaded catalog`,
        );
      }
    }
  }
  const priceDollars = fullCourtReportPriceDollars(command.target.kind);
  const assessment = fullCourtAssessPurchase({
    index: environment.index,
    state,
    priceDollars,
  });
  if (!assessment.legal) {
    return rejectFullCourtCommand(
      state,
      command,
      'budget-rejected',
      assessment.reason === 'completion'
        ? 'the catalog cannot complete a legal roster after this purchase'
        : assessment.minimumCompletionDollars === null
          ? `the War Chest cannot afford this ${command.target.kind} report`
          : `the War Chest cannot cover this report and the cheapest legal completion ($${String(
              assessment.minimumCompletionDollars,
            )} reserve)`,
    );
  }
  const reportId = reportEntryIdOf(state.runId, command.target);
  const focus =
    command.target.kind === 'training-camp' ? (command.target.focus ?? 'conditioning') : undefined;
  const reports = [
    ...(state.reports ?? []),
    {
      reportId,
      kind: command.target.kind,
      target: command.target,
      priceDollars,
      commandId: command.commandId,
      purchasedRevision: state.revision + 1,
      ...(focus === undefined ? {} : { focus }),
    },
  ];
  // Extra Board changes the board size, so the unpicked current round is redrawn
  // through the same seeded recipe with the new reports in scope.
  const redrawOffer =
    command.target.kind === 'extra-board' &&
    state.stage === 'drafting' &&
    state.offer !== undefined &&
    state.picks.length < fullCourtRosterLimit(state.variant);
  const nextOffer = redrawOffer
    ? drawFullCourtRoundOffer({
        index: environment.index,
        state: { ...state, reports },
        round: state.picks.length,
        reroll: state.boardRerollsUsed ?? 0,
      })
    : state.offer;
  const nextState = fullCourtDraftStateSchema.parse({
    ...(redrawOffer ? withoutOffer(state) : state),
    revision: state.revision + 1,
    spending: [
      ...state.spending,
      {
        entryId: reportId,
        kind: 'scouting' as const,
        dollars: priceDollars,
        commandId: command.commandId,
      },
    ],
    reports,
    ...(nextOffer === undefined ? {} : { offer: nextOffer }),
  });
  return acceptFullCourtCommand(state, command, nextState);
}

function applyRerollPerkOffers(
  state: FullCourtDraftState,
  command: FullCourtRerollPerkOffersCommand,
  environment: FullCourtCommandEnvironment,
): FullCourtCommandOutcome {
  const mismatch = validateFullCourtRunAndRevision(state, command, environment);
  if (mismatch !== null) return mismatch;
  if (state.stage !== 'drafting' || state.perkOffers === undefined) {
    return rejectFullCourtCommand(
      state,
      command,
      'phase-mismatch',
      'perk offers are only available while the draft is open',
    );
  }
  const used = state.perkRerollsUsed ?? 0;
  if (used >= FULL_COURT_MAX_PERK_REROLLS) {
    return rejectFullCourtCommand(
      state,
      command,
      'perk-limit',
      `this run already rerolled ${String(FULL_COURT_MAX_PERK_REROLLS)} times`,
    );
  }
  const priceDollars = used === 0 ? 0 : FULL_COURT_PERK_REROLL_PRICE_DOLLARS;
  if (priceDollars > 0) {
    const assessment = fullCourtAssessPurchase({
      index: environment.index,
      state,
      priceDollars,
    });
    if (!assessment.legal) {
      return rejectFullCourtCommand(
        state,
        command,
        'budget-rejected',
        assessment.reason === 'completion'
          ? 'the catalog cannot complete a legal roster after this reroll'
          : `the War Chest cannot afford a $${String(priceDollars)} perk reroll`,
      );
    }
  }
  const nextState = fullCourtDraftStateSchema.parse({
    ...state,
    revision: state.revision + 1,
    perkOffers: drawFullCourtPerkOffers(state.runSeed, used + 1),
    perkRerollsUsed: used + 1,
    ...(priceDollars === 0
      ? {}
      : {
          spending: [
            ...state.spending,
            {
              entryId: rerollEntryIdOf(state.runId, command.commandId),
              kind: 'scouting' as const,
              dollars: priceDollars,
              commandId: command.commandId,
            },
          ],
        }),
  });
  return acceptFullCourtCommand(state, command, nextState);
}

function applyRerollDraftOffer(
  state: FullCourtDraftState,
  command: FullCourtRerollDraftOfferCommand,
  environment: FullCourtCommandEnvironment,
): FullCourtCommandOutcome {
  const mismatch = validateFullCourtRunAndRevision(state, command, environment);
  if (mismatch !== null) return mismatch;
  if (state.stage !== 'drafting' || state.offer === undefined) {
    return rejectFullCourtCommand(
      state,
      command,
      'phase-mismatch',
      'the draft board is only open while drafting',
    );
  }
  if (!(state.reports ?? []).some((report) => report.kind === 'second-opinion')) {
    return rejectFullCourtCommand(
      state,
      command,
      'report-unavailable',
      'Second Opinion was not purchased for this run',
    );
  }
  const used = state.boardRerollsUsed ?? 0;
  if (used >= FULL_COURT_MAX_BOARD_REROLLS) {
    return rejectFullCourtCommand(
      state,
      command,
      'perk-limit',
      `Second Opinion has ${String(FULL_COURT_MAX_BOARD_REROLLS)} board rerolls per run`,
    );
  }
  const offer = drawFullCourtRoundOffer({
    index: environment.index,
    state,
    round: state.picks.length,
    reroll: used + 1,
  });
  if (offer === undefined) {
    return rejectFullCourtCommand(
      state,
      command,
      'player-unavailable',
      'the catalog cannot draw another draft board',
    );
  }
  const nextState = fullCourtDraftStateSchema.parse({
    ...state,
    revision: state.revision + 1,
    offer,
    boardRerollsUsed: used + 1,
  });
  return acceptFullCourtCommand(state, command, nextState);
}

function applySwapPlayer(
  state: FullCourtDraftState,
  command: FullCourtSwapPlayerCommand,
  environment: FullCourtCommandEnvironment,
): FullCourtCommandOutcome {
  const mismatch = validateFullCourtRunAndRevision(state, command, environment);
  if (mismatch !== null) return mismatch;
  if (state.stage !== 'complete') {
    return rejectFullCourtCommand(
      state,
      command,
      'phase-mismatch',
      'Front Office swaps open after the roster is confirmed',
    );
  }
  if (!(state.reports ?? []).some((report) => report.kind === 'lineup-fit')) {
    return rejectFullCourtCommand(
      state,
      command,
      'swap-unavailable',
      'Front Office was not purchased for this run',
    );
  }
  if (state.frontOfficeSwapUsed === true) {
    return rejectFullCourtCommand(
      state,
      command,
      'swap-unavailable',
      'Front Office allows one swap per run',
    );
  }
  const outgoing = state.picks.find(
    (pick) => pick.player.playerVersionId === command.outPlayerVersionId,
  );
  if (outgoing === undefined) {
    return rejectFullCourtCommand(
      state,
      command,
      'player-not-rostered',
      `player version ${command.outPlayerVersionId} is not on the roster`,
    );
  }
  const incoming =
    fullCourtPoolPlayerOf(environment.index, state, command.inPlayerVersionId) ??
    fullCourtPlayerOf(environment.index, command.inPlayerVersionId);
  if (incoming === null) {
    return rejectFullCourtCommand(
      state,
      command,
      'player-unavailable',
      `player version ${command.inPlayerVersionId} is not available`,
    );
  }
  if (state.picks.some((pick) => pick.player.playerId === incoming.playerId)) {
    return rejectFullCourtCommand(
      state,
      command,
      'duplicate-player',
      `${incoming.displayName} is already on the roster`,
    );
  }
  const salaryDollars = fullCourtSalaryDollarsOf(incoming);
  if (salaryDollars > outgoing.salaryDollars) {
    return rejectFullCourtCommand(
      state,
      command,
      'budget-rejected',
      `${incoming.displayName} earns more than the player leaving`,
    );
  }
  const picks = state.picks.map((pick) =>
    pick.player.playerVersionId === command.outPlayerVersionId
      ? { ...pick, player: incoming, salaryDollars }
      : pick,
  );
  const nextState = fullCourtDraftStateSchema.parse({
    ...state,
    revision: state.revision + 1,
    picks,
    spending: salariesOf(state, picks, command.commandId),
    frontOfficeSwapUsed: true,
  });
  return acceptFullCourtCommand(state, command, nextState);
}
/**
 * Durable facts the draft itself cannot know. `completedThroughSlot` is null
 * until the regular-season checkpoint exists, so an old save without one stays
 * purchasable.
 */
export interface FullCourtPurchasePhase {
  readonly completedThroughSlot: number | null;
  readonly postseasonStarted: boolean;
  readonly playedGameIds: ReadonlySet<string>;
}

/**
 * War Room reads are bought for the phase they cover. Training camp closes once
 * any regular-season game is committed and film closes once its fixture is
 * committed (playoff games included). A stale tab re-checks these durable facts
 * at the purchase write boundary so it cannot charge for a closed phase.
 */
export function fullCourtPurchasePhaseRejection(
  state: FullCourtDraftState,
  command: FullCourtPurchaseReportCommand,
  phase: FullCourtPurchasePhase,
): FullCourtCommandResult | null {
  const reject = (message: string): FullCourtCommandResult =>
    rejectFullCourtCommand(state, command, 'report-unavailable', message).result;
  if (
    command.target.kind === 'training-camp' ||
    command.target.kind === 'lineup-fit' ||
    command.target.kind === 'extra-board' ||
    command.target.kind === 'second-opinion' ||
    command.target.kind === 'insurance-policy' ||
    command.target.kind === 'sports-science' ||
    command.target.kind === 'home-fortress'
  ) {
    if (phase.postseasonStarted || (phase.completedThroughSlot ?? 0) > 0) {
      return reject(
        command.target.kind === 'training-camp'
          ? 'Training camp closes before the first regular-season game.'
          : command.target.kind === 'lineup-fit'
            ? 'Roster fit closes before the first regular-season game.'
            : 'Run perks close before the first regular-season game.',
      );
    }
    return null;
  }
  if (command.target.kind === 'opponent-film') {
    if (command.target.gameId === undefined) {
      if (phase.postseasonStarted || (phase.completedThroughSlot ?? 0) > 0) {
        return reject('League opponent film closes before the first regular-season game.');
      }
      return null;
    }
    if (phase.playedGameIds.has(command.target.gameId)) {
      return reject('Film study is available for your next game.');
    }
  }
  return null;
}

/** Front Office is a preseason action; it closes once the opener is committed. */
export function fullCourtSwapPhaseRejection(
  state: FullCourtDraftState,
  command: FullCourtSwapPlayerCommand,
  phase: FullCourtPurchasePhase,
): FullCourtCommandResult | null {
  if (phase.postseasonStarted || (phase.completedThroughSlot ?? 0) > 0) {
    return rejectFullCourtCommand(
      state,
      command,
      'phase-mismatch',
      'Front Office swaps close before the first regular-season game.',
    ).result;
  }
  return null;
}

export function applyFullCourtCommand(
  state: FullCourtDraftState,
  command: FullCourtCommand,
  environment: FullCourtCommandEnvironment,
): FullCourtCommandOutcome {
  if (command.command === 'create-full-court-draft') {
    return rejectFullCourtCommand(
      state,
      command,
      'phase-mismatch',
      'a full court draft already exists for this run',
    );
  }
  return applyFullCourtDraftCommand(state, command, environment);
}

export function applyFullCourtDraftCommand(
  state: FullCourtDraftState,
  command: Exclude<FullCourtCommand, FullCourtCreateDraftCommand>,
  environment: FullCourtCommandEnvironment,
): FullCourtCommandOutcome {
  switch (command.command) {
    case 'pick-full-court-player':
      return applyPickPlayer(state, command, environment);
    case 'remove-full-court-player':
      return applyRemovePlayer(state, command, environment);
    case 'finish-full-court-draft':
      return applyFinishDraft(state, command, environment);
    case 'purchase-full-court-report':
      return applyPurchaseReport(state, command, environment);
    case 'reroll-full-court-perk-offers':
      return applyRerollPerkOffers(state, command, environment);
    case 'reroll-full-court-draft-offer':
      return applyRerollDraftOffer(state, command, environment);
    case 'swap-full-court-player':
      return applySwapPlayer(state, command, environment);
  }
}
