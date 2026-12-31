import type {
  HotSeatFrozenFirstPick,
  UniverseHardCapLock,
  UniverseState,
  OffseasonCapSheet,
  OffseasonHardCap,
} from '@hoop-rush/data-contracts';
import { TRADE_MAX_PICK_YEARS_OUT } from '@hoop-rush/data-contracts';
import {
  contractSalaryScheduleDollars,
  formatOffseasonMoneyCompact,
  offseasonCapRulesFor,
  type OffseasonCapRules,
} from '../offseason/index.ts';
import { compareIds, seasonKeyForYear } from './util.ts';

export function universeCapRulesFor(state: Pick<UniverseState, 'seasonYear' | 'header'>): OffseasonCapRules {
  return offseasonCapRulesFor(state.seasonYear, state.header.startedSeasonYear);
}

export function strongestHardCap(left: OffseasonHardCap, right: OffseasonHardCap): OffseasonHardCap {
  if (left === 'second-apron' || right === 'second-apron') return 'second-apron';
  if (left === 'first-apron' || right === 'first-apron') return 'first-apron';
  return 'none';
}

/** A sign-and-trade contract starts next season, so its lock follows that season key. */
export function signAndTradeHardCapSeasonKey(state: Pick<UniverseState, 'seasonYear'>) {
  return seasonKeyForYear(state.seasonYear + 1);
}

export function activeHardCapLockForTeam(
  state: Pick<UniverseState, 'seasonYear' | 'seasonKey' | 'phase'> & { readonly hardCapLocks?: readonly UniverseHardCapLock[] },
  teamId: string,
): UniverseHardCapLock | null {
  const locks = (state.hardCapLocks ?? []).filter((lock) => lock.teamId === teamId);
  if (locks.length === 0) return null;
  const activeSeasonKey = state.phase === 'options-extensions-fa' ? seasonKeyForYear(state.seasonYear + 1) : state.seasonKey;
  return (
    locks.find((lock) => lock.seasonKey === activeSeasonKey && lock.hardCap === 'second-apron') ??
    locks.find((lock) => lock.seasonKey === activeSeasonKey) ??
    null
  );
}

export function hardCapLimitDollarsForLock(rules: OffseasonCapRules, lock: UniverseHardCapLock): number {
  return lock.hardCap === 'second-apron' ? rules.secondApronDollars : rules.firstApronDollars;
}

export function universeTargetCapSeasonKey(
  state: Pick<UniverseState, 'seasonYear' | 'seasonKey'> & { readonly phase?: UniverseState['phase'] },
): UniverseState['seasonKey'] {
  return state.phase === 'options-extensions-fa' ? seasonKeyForYear(state.seasonYear + 1) : state.seasonKey;
}

export function deadMoneyDueForSeason(
  state: Pick<UniverseState, 'buyouts'>,
  teamId: string,
  seasonKey: UniverseState['seasonKey'],
): number {
  return state.buyouts
    .filter((buyout) => buyout.teamId === teamId && buyout.seasonKey === seasonKey)
    .reduce((sum, buyout) => sum + buyout.dueThisSeasonDollars, 0);
}

export function contractSalaryForCapSeason(
  player: UniverseState['players'][number],
  targetSeasonKey: UniverseState['seasonKey'],
  stateSeasonKey: UniverseState['seasonKey'],
): number {
  if (targetSeasonKey === stateSeasonKey || player.contract.signedSeasonKey === targetSeasonKey) {
    return player.contract.salaryDollars;
  }
  if (player.contract.yearsRemaining <= 1 || player.contract.salaryScheduleDollars === undefined) {
    return player.contract.salaryDollars;
  }
  const schedule = contractSalaryScheduleDollars(player.contract);
  return schedule[1] ?? player.contract.salaryDollars;
}

export function universeTeamPayrollDollars(
  state: Pick<UniverseState, 'players' | 'buyouts' | 'seasonKey' | 'seasonYear'> & { readonly phase?: UniverseState['phase'] },
  teamId: string,
): number {
  const targetSeasonKey = universeTargetCapSeasonKey(state);
  const salaries = state.players.reduce(
    (sum, player) => (player.teamId === teamId ? sum + contractSalaryForCapSeason(player, targetSeasonKey, state.seasonKey) : sum),
    0,
  );
  const deadMoney = deadMoneyDueForSeason(state, teamId, targetSeasonKey);
  return salaries + deadMoney;
}

export function universeHardCapViolationMessage(state: UniverseState, teamId: string, projectedPayrollDollars: number): string | null {
  const lock = activeHardCapLockForTeam(state, teamId);
  if (lock === null) return null;
  const limit = hardCapLimitDollarsForLock(universeCapRulesFor(state), lock);
  if (projectedPayrollDollars <= limit) return null;
  const teamName = state.teams.find((team) => team.teamId === teamId)?.displayName ?? teamId;
  const apronLabel = lock.hardCap === 'second-apron' ? 'second' : 'first';
  return `${teamName} is hard-capped at the ${apronLabel} apron for ${lock.seasonKey} (${formatOffseasonMoneyCompact(limit)}); this would push payroll to ${formatOffseasonMoneyCompact(projectedPayrollDollars)}.`;
}

export function applyHardCapLockToCapSheet(sheet: OffseasonCapSheet, lock: UniverseHardCapLock | null): OffseasonCapSheet {
  if (lock === null) return sheet;
  const hardCappedAt = strongestHardCap(sheet.hardCappedAt, lock.hardCap);
  if (hardCappedAt === sheet.hardCappedAt) return sheet;
  // A lock only lowers this season's spending limit. The frozen-pick
  // penalty follows true payroll above the second apron (the sheet's
  // tier), never the mere presence of a lock, so the sheet's penalty
  // year and note basis stay untouched here.
  const apronLabel = hardCappedAt === 'second-apron' ? 'second' : 'first';
  return {
    ...sheet,
    hardCappedAt,
    apronPenaltyNote: `Hard-capped at the ${apronLabel} apron by transaction for ${lock.seasonKey}: spending above the ${apronLabel} apron is blocked. The frozen-pick penalty applies only when payroll is above the second apron.`,
  };
}

export function signAndTradeHardCapLock(state: Pick<UniverseState, 'seasonYear' | 'userTeamId'>): UniverseHardCapLock {
  return {
    teamId: state.userTeamId,
    seasonKey: signAndTradeHardCapSeasonKey(state),
    hardCap: 'first-apron',
    reason: 'Acquired in a sign-and-trade.',
  };
}

export function upsertHardCapLock(state: Pick<UniverseState, 'hardCapLocks'>, lock: UniverseHardCapLock): void {
  const existing = state.hardCapLocks.find((entry) => entry.teamId === lock.teamId && entry.seasonKey === lock.seasonKey);
  const hardCap = strongestHardCap(existing?.hardCap ?? 'none', lock.hardCap);
  state.hardCapLocks = [
    ...state.hardCapLocks.filter((entry) => !(entry.teamId === lock.teamId && entry.seasonKey === lock.seasonKey)),
    { ...lock, hardCap },
  ];
}

/** Keep only locks for the upcoming contract season when a new offseason opens. */
export function pruneHardCapLocksForOffseason(state: UniverseState): void {
  const upcoming = signAndTradeHardCapSeasonKey(state);
  state.hardCapLocks = state.hardCapLocks.filter((lock) => lock.seasonKey === upcoming);
}

/** Drop locks once the calendar has moved past their season. */
export function pruneHardCapLocksForSeason(state: UniverseState, nextSeasonKey: string): void {
  state.hardCapLocks = state.hardCapLocks.filter((lock) => lock.seasonKey === nextSeasonKey);
}

export type FrozenFirstRoundPick = HotSeatFrozenFirstPick;

type FrozenPickState = Pick<
  UniverseState,
  'seasonYear' | 'seasonKey' | 'header' | 'teams' | 'players' | 'buyouts' | 'draftAssets' | 'draft'
> & { readonly frozenFirstRoundPicks?: readonly HotSeatFrozenFirstPick[] };

function frozenPickKey(originalTeamId: string, draftYear: number): string {
  return `${originalTeamId}:${String(draftYear)}`;
}

/**
 * The next draft whose picks are still unconsumed: the in-progress
 * draft's year, or — once that draft is complete (the FA window that
 * follows it) — the following year. Spent slots and the completed
 * year's assessed freezes are history from that point on and must
 * never surface as active freezes or future assets again.
 */
export function nextUnconsumedDraftYear(state: FrozenPickState): number {
  const draft = state.draft;
  if (draft !== null && !draft.completed) return draft.draftYear;
  if (draft !== null && draft.completed) {
    return Math.max(draft.draftYear + 1, state.seasonYear + 1);
  }
  return state.seasonYear + 1;
}

function futureFirstRoundPickKeys(state: FrozenPickState, draftYear: number): Set<string> {
  const keys = new Set<string>();
  for (const asset of state.draftAssets) {
    if (asset.kind === 'pick' && asset.round === 1 && asset.draftYear === draftYear) {
      keys.add(asset.originalTeamId);
    }
  }
  const draft = state.draft;
  if (draft !== null && !draft.completed && draft.draftYear === draftYear) {
    for (const slot of draft.order) {
      if (slot.round === 1) keys.add(slot.originalTeamId);
    }
  }
  return keys;
}

/**
 * Every second-apron frozen first-round pick active right now: picks
 * recorded by an earlier assessment (draft start or rollover) plus the
 * pick a team currently projects onto by sitting above the true second
 * apron threshold. Both target the next unconsumed draft year — never a
 * spent draft — and a freeze only attaches when that pick actually
 * exists inside the future pick horizon. A hard-cap lock alone never
 * freezes a pick.
 */
export function activeFrozenFirstRoundPicks(state: FrozenPickState): FrozenFirstRoundPick[] {
  const byKey = new Map<string, FrozenFirstRoundPick>();
  const nextDraftYear = nextUnconsumedDraftYear(state);
  const horizonYear = state.seasonYear + TRADE_MAX_PICK_YEARS_OUT;
  for (const record of state.frozenFirstRoundPicks ?? []) {
    if (record.draftYear < nextDraftYear || record.draftYear > horizonYear) continue;
    byKey.set(frozenPickKey(record.originalTeamId, record.draftYear), {
      originalTeamId: record.originalTeamId,
      draftYear: record.draftYear,
    });
  }
  const rules = universeCapRulesFor(state);
  const payrollByTeam = new Map<string, number>();
  for (const player of state.players) {
    payrollByTeam.set(player.teamId, (payrollByTeam.get(player.teamId) ?? 0) + player.contract.salaryDollars);
  }
  for (const buyout of state.buyouts) {
    if (buyout.seasonKey !== state.seasonKey) continue;
    payrollByTeam.set(buyout.teamId, (payrollByTeam.get(buyout.teamId) ?? 0) + buyout.dueThisSeasonDollars);
  }
  const futurePicks = futureFirstRoundPickKeys(state, nextDraftYear);
  for (const team of state.teams) {
    if ((payrollByTeam.get(team.teamId) ?? 0) <= rules.secondApronDollars) continue;
    if (!futurePicks.has(team.teamId)) continue;
    byKey.set(frozenPickKey(team.teamId, nextDraftYear), { originalTeamId: team.teamId, draftYear: nextDraftYear });
  }
  return [...byKey.values()].sort(
    (left, right) => left.draftYear - right.draftYear || compareIds(left.originalTeamId, right.originalTeamId),
  );
}

/**
 * Persist the currently active freezes onto state. Called when a season's
 * payroll picture is assessed (draft start, season rollover) so an
 * assessed freeze keeps applying on draft night and after a reload even
 * if payroll later dips below the second apron, and drops once its
 * draft year has passed.
 */
export function syncSecondApronPickFreezes(state: UniverseState): void {
  state.frozenFirstRoundPicks = activeFrozenFirstRoundPicks(state);
}

/** Earliest active frozen-pick year for one original team, if any. */
export function frozenPenaltyYearForTeam(state: FrozenPickState, teamId: string): number | null {
  return activeFrozenFirstRoundPicks(state).find((entry) => entry.originalTeamId === teamId)?.draftYear ?? null;
}

/**
 * Asset ids (outright picks, swaps tied to a frozen original, and live
 * draft-night slots) that trade legality must refuse to move right now.
 * Ownership does not matter: the freeze follows the original team.
 */
export function frozenPickAssetIdsForState(state: FrozenPickState): string[] {
  const keys = new Set(activeFrozenFirstRoundPicks(state).map((entry) => frozenPickKey(entry.originalTeamId, entry.draftYear)));
  if (keys.size === 0) return [];
  const ids = new Set<string>();
  for (const asset of state.draftAssets) {
    if (asset.round !== 1) continue;
    const originalTeamId = asset.kind === 'pick' ? asset.originalTeamId : asset.counterpartyTeamId;
    if (keys.has(frozenPickKey(originalTeamId, asset.draftYear))) ids.add(asset.pickId);
  }
  const draft = state.draft;
  if (draft !== null && !draft.completed) {
    for (const slot of draft.order) {
      if (slot.round !== 1) continue;
      if (keys.has(frozenPickKey(slot.originalTeamId, draft.draftYear))) ids.add(slot.pickId);
    }
  }
  return [...ids].sort(compareIds);
}

/**
 * Reconcile a payroll-tier cap sheet with the freeze that is actually
 * active now. The sheet's own penalty year assumes the upcoming draft
 * is next (`seasonYear + 1`), which is spent once the draft completes —
 * in the FA window the projected freeze targets the next unconsumed
 * draft year instead, and a completed year's freeze drops out entirely.
 */
export function applyActiveFrozenPickToCapSheet(sheet: OffseasonCapSheet, state: FrozenPickState, teamId: string): OffseasonCapSheet {
  const activeYear = frozenPenaltyYearForTeam(state, teamId);
  if ((sheet.apronPickPenaltyYear ?? null) === activeYear) return sheet;
  let apronPenaltyNote: string;
  if (activeYear !== null) {
    if (sheet.tier === 'above-second-apron') {
      apronPenaltyNote = `Hard-capped at the second apron: no MLEs, no salary aggregation in trades, and the ${String(activeYear)} first-round pick is frozen to the end of round one.`;
    } else if (sheet.tier === 'between-aprons' && sheet.hardCappedAt === 'first-apron') {
      apronPenaltyNote = `${sheet.apronPenaltyNote ?? 'Hard-capped at the first apron.'} The ${String(activeYear)} first-round pick is frozen to the end of round one and cannot be traded.`;
    } else if (sheet.hardCappedAt !== 'none') {
      const apronLabel = sheet.hardCappedAt === 'second-apron' ? 'second' : 'first';
      apronPenaltyNote = `Hard-capped at the ${apronLabel} apron by transaction: spending above the ${apronLabel} apron is blocked. The ${String(activeYear)} first-round pick is frozen to the end of round one and cannot be traded.`;
    } else {
      apronPenaltyNote = `The ${String(activeYear)} first-round pick is frozen to the end of round one and cannot be traded.`;
    }
  } else if (sheet.tier === 'above-second-apron') {
    apronPenaltyNote = 'Hard-capped at the second apron: no MLEs, no salary aggregation in trades.';
  } else {
    apronPenaltyNote = sheet.apronPenaltyNote ?? 'No apron hard cap or draft-pick penalty.';
  }
  return { ...sheet, apronPickPenaltyYear: activeYear, apronPenaltyNote };
}
