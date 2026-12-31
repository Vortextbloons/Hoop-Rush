import type {
  UniverseCapSummary,
  UniverseRotationProjection,
  UniverseState,
} from '@hoop-rush/data-contracts';
import {
  contractSalaryScheduleDollars,
  maxSalaryTierForServiceYears,
  OFFSEASON_MAX_SALARY_TIER_LABELS,
  offseasonCapRulesFor,
} from '../offseason/cap.ts';
import { buildUniverseCapSummary, capTierFor } from './insights.ts';
import { universeTeamPayrollDollars } from './hard-cap.ts';
import { deadMoneyDueThisSeason, twoWayGamesPlayedForTeam } from './roster.ts';
import { universeRotationProjectionFor } from './rotation.ts';
import { hotSeatDisplayDollars } from './variants/hot-seat/scenarios/economics.ts';
import { compareIds } from './util.ts';

export interface UniverseSeasonCapLines {
  readonly seasonYear: number;
  readonly capLineDollars: number;
  readonly taxLineDollars: number;
  readonly firstApronDollars: number;
  readonly secondApronDollars: number;
  readonly capLineDisplay: number;
  readonly taxLineDisplay: number;
  readonly firstApronDisplay: number;
  readonly secondApronDisplay: number;
}

export interface UniverseCapPresentation {
  readonly summary: UniverseCapSummary | null;
  readonly lines: UniverseSeasonCapLines;
  readonly payrollDollars: number;
  readonly deadMoneyDollars: number;
  readonly tier: UniverseCapSummary['tier'];
}

export interface UniverseTeamCapPresentation {
  readonly lines: UniverseSeasonCapLines;
  readonly payrollDollars: number;
  readonly deadMoneyDollars: number;
  readonly tier: UniverseCapSummary['tier'];
}

export function deadMoneyDollarsOf(state: UniverseState, teamId: string): number {
  if (!Array.isArray(state.buyouts)) return 0;
  try {
    return deadMoneyDueThisSeason(state, teamId);
  } catch {
    return 0;
  }
}

export function teamPayrollDollarsOf(state: UniverseState, teamId: string): number {
  if (!Array.isArray(state.buyouts)) {
    return state.players.reduce(
      (sum, player) => (player.teamId === teamId ? sum + player.contract.salaryDollars : sum),
      0,
    );
  }
  return universeTeamPayrollDollars(state, teamId);
}

export function capSummaryForState(
  state: UniverseState,
  provided?: UniverseCapSummary | null,
): UniverseCapSummary | null {
  if (
    provided !== null &&
    provided !== undefined &&
    (provided.seasonYear === undefined || provided.seasonYear === state.seasonYear)
  ) {
    return provided;
  }
  try {
    return buildUniverseCapSummary(state);
  } catch {
    return null;
  }
}

export function seasonCapLinesFor(
  state: UniverseState,
  summary?: UniverseCapSummary | null,
): UniverseSeasonCapLines {
  const scenarioId = state.header.scenarioId;
  let rules: ReturnType<typeof offseasonCapRulesFor> | null = null;
  try {
    rules = offseasonCapRulesFor(state.seasonYear, state.header.startedSeasonYear);
  } catch {
    rules = null;
  }
  const capLineDollars = summary?.capLineDollars ?? rules?.salaryCapDollars ?? 0;
  const taxLineDollars = summary?.taxLineDollars ?? rules?.taxLineDollars ?? 0;
  const firstApronDollars = summary?.firstApronDollars ?? rules?.firstApronDollars ?? 0;
  const secondApronDollars = summary?.secondApronDollars ?? rules?.secondApronDollars ?? 0;
  return {
    seasonYear: state.seasonYear,
    capLineDollars,
    taxLineDollars,
    firstApronDollars,
    secondApronDollars,
    capLineDisplay: hotSeatDisplayDollars(capLineDollars, scenarioId),
    taxLineDisplay: hotSeatDisplayDollars(taxLineDollars, scenarioId),
    firstApronDisplay: hotSeatDisplayDollars(firstApronDollars, scenarioId),
    secondApronDisplay: hotSeatDisplayDollars(secondApronDollars, scenarioId),
  };
}

function tierForPayroll(
  payrollDollars: number,
  state: UniverseState,
  lines: UniverseSeasonCapLines,
): UniverseCapSummary['tier'] {
  try {
    return capTierFor(payrollDollars, state.seasonYear, state.header.startedSeasonYear);
  } catch {
    if (payrollDollars <= lines.capLineDollars) return 'under-cap';
    if (payrollDollars <= lines.firstApronDollars) return 'over-cap-below-first-apron';
    if (payrollDollars <= lines.secondApronDollars) return 'between-aprons';
    return 'above-second-apron';
  }
}

export function capPresentationForState(
  state: UniverseState,
  provided?: UniverseCapSummary | null,
): UniverseCapPresentation {
  const summary = capSummaryForState(state, provided);
  const lines = seasonCapLinesFor(state, summary);
  const deadMoneyDollars = summary?.deadMoneyDollars ?? deadMoneyDollarsOf(state, state.userTeamId);
  const payrollDollars = summary?.payrollDollars ?? teamPayrollDollarsOf(state, state.userTeamId);
  return {
    summary,
    lines,
    payrollDollars,
    deadMoneyDollars,
    tier: summary?.tier ?? tierForPayroll(payrollDollars, state, lines),
  };
}

export function teamCapPresentationOf(
  state: UniverseState,
  teamId: string,
): UniverseTeamCapPresentation {
  const lines = seasonCapLinesFor(state, null);
  const payrollDollars = teamPayrollDollarsOf(state, teamId);
  return {
    lines,
    payrollDollars,
    deadMoneyDollars: deadMoneyDollarsOf(state, teamId),
    tier: tierForPayroll(payrollDollars, state, lines),
  };
}

export function universeContractLedger(state: UniverseState, summary: UniverseCapSummary | null) {
  const roster = state.players
    .filter((player) => player.teamId === state.userTeamId)
    .sort((left, right) => right.contract.salaryDollars - left.contract.salaryDollars);
  const byId = new Map((summary?.contracts ?? []).map((entry) => [entry.playerId, entry]));
  return roster.map((player) => {
    const capEntry = byId.get(player.playerId) ?? null;
    const scheduleDollars =
      capEntry?.salaryScheduleDollars ?? contractSalaryScheduleDollars(player.contract);
    return {
      player,
      salaryDollars: capEntry?.salaryDollars ?? player.contract.salaryDollars,
      yearsRemaining: capEntry?.yearsRemaining ?? player.contract.yearsRemaining,
      optionType: capEntry?.optionType ?? player.contract.optionType,
      rookieScale: capEntry?.rookieScale ?? player.contract.rookieScale,
      birdRights: capEntry?.birdRights ?? player.contract.birdRights,
      contractType: capEntry?.contractType ?? player.contract.contractType ?? null,
      raisePercent: capEntry?.annualRaisePercent ?? player.contract.annualRaisePercent ?? null,
      noTradeClause: capEntry?.noTradeClause ?? player.contract.noTradeClause === true,
      maxSalaryDollars: capEntry?.maxSalaryDollars ?? null,
      maxTierLabel:
        capEntry?.yearsOfService !== undefined
          ? OFFSEASON_MAX_SALARY_TIER_LABELS[maxSalaryTierForServiceYears(capEntry.yearsOfService)]
          : null,
      yearsOfService: capEntry?.yearsOfService ?? null,
      schedule: scheduleDollars.map((dollars, index) => ({
        label: String((state.seasonYear + index) % 100).padStart(2, '0'),
        dollars,
      })),
    };
  });
}

export function regularSeasonPacingOf(state: UniverseState): {
  readonly gamesPlayed: number;
  readonly totalGames: number;
  readonly deadlineGame: number;
  readonly lastOpenTradeGame: number;
  readonly gamesLeftToLastChance: number;
  readonly gamesLeftToSeasonEnd: number;
  readonly beforeDeadline: boolean;
  readonly atLastChance: boolean;
  readonly afterDeadline: boolean;
  readonly simTenStep: number;
} {
  const totalGames = 82;
  const gamesPlayed = state.season.completedRegularSlots;
  const deadlineGame = state.header.tradeDeadlineSlot;
  const lastOpenTradeGame = Math.max(0, deadlineGame - 1);
  const gamesLeftToLastChance = Math.max(0, lastOpenTradeGame - gamesPlayed);
  const gamesLeftToSeasonEnd = Math.max(0, totalGames - gamesPlayed);
  const isRegular = state.phase === 'regular-season';
  const beforeDeadline = isRegular && gamesPlayed < lastOpenTradeGame;
  const atLastChance = isRegular && gamesPlayed === lastOpenTradeGame;
  const afterDeadline = isRegular && gamesPlayed >= deadlineGame;
  const simTenStep = beforeDeadline
    ? Math.min(10, gamesLeftToLastChance)
    : afterDeadline
      ? Math.min(10, gamesLeftToSeasonEnd)
      : 0;
  return {
    gamesPlayed,
    totalGames,
    deadlineGame,
    lastOpenTradeGame,
    gamesLeftToLastChance,
    gamesLeftToSeasonEnd,
    beforeDeadline,
    atLastChance,
    afterDeadline,
    simTenStep,
  };
}

export function deadlineStatusOf(state: UniverseState): {
  readonly label: string;
  readonly value: string;
  readonly urgent: boolean;
  readonly open: boolean;
  readonly lastChance: boolean;
} {
  if (state.phase === 'options-extensions-fa') {
    return { label: 'Trade window', value: 'Open', urgent: false, open: true, lastChance: false };
  }
  if (state.phase !== 'regular-season') {
    return {
      label: 'Trade window',
      value: 'Locked',
      urgent: false,
      open: false,
      lastChance: false,
    };
  }
  const pacing = regularSeasonPacingOf(state);
  if (pacing.afterDeadline) {
    return {
      label: 'Trade deadline',
      value: 'Passed',
      urgent: false,
      open: false,
      lastChance: false,
    };
  }
  if (pacing.atLastChance) {
    return {
      label: 'Trade deadline',
      value: 'Last chance',
      urgent: true,
      open: true,
      lastChance: true,
    };
  }
  return {
    label: 'Deadline',
    value: `${String(pacing.gamesLeftToLastChance)}G left`,
    urgent: pacing.gamesLeftToLastChance <= 10,
    open: true,
    lastChance: false,
  };
}

export type UniverseOffseasonPrimaryAction =
  | { readonly kind: 'continue-to-progression' }
  | { readonly kind: 'open-offseason' }
  | { readonly kind: 'start-offseason' }
  | { readonly kind: 'auto-complete' };

export function offseasonPrimaryActionOf(input: {
  readonly offseasonCompleted: boolean;
  readonly offseasonStarted: boolean;
  readonly inOffseasonView: boolean;
}): UniverseOffseasonPrimaryAction {
  // Live rival offers never become the primary action: they are optional
  // opportunities the player can review from the alert/deck, ignore, or let
  // lapse by continuing — never a gate they must decline their way through.
  if (input.offseasonCompleted) return { kind: 'continue-to-progression' };
  if (!input.inOffseasonView) return { kind: 'open-offseason' };
  if (!input.offseasonStarted) return { kind: 'start-offseason' };
  return { kind: 'auto-complete' };
}

export function universeRotationProjection(state: UniverseState): UniverseRotationProjection {
  const roster = state.players
    .filter((player) => player.teamId === state.userTeamId)
    .sort(
      (left, right) =>
        right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
        compareIds(left.playerId, right.playerId),
    );
  return universeRotationProjectionFor(
    roster,
    state.coaching,
    state.season.health[state.userTeamId],
    {
      phase: state.phase,
      twoWayGamesPlayed: twoWayGamesPlayedForTeam(state, state.userTeamId),
    },
  );
}

export function universeRosterSummary(state: UniverseState): Array<{
  playerId: string;
  displayName: string;
  age: number;
  overall: number;
  positions: string[];
  salaryDollars: number;
  yearsRemaining: number;
  optionType: string;
  starPatience: number;
  isRookie: boolean;
}> {
  return state.players
    .filter((player) => player.teamId === state.userTeamId)
    .sort(
      (left, right) =>
        right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
        compareIds(left.playerId, right.playerId),
    )
    .map((player) => ({
      playerId: player.playerId,
      displayName: player.displayName,
      age: player.age,
      overall: Math.round(player.summaryRatings.overallRating),
      positions: [...player.positions.playable],
      salaryDollars: player.contract.salaryDollars,
      yearsRemaining: player.contract.yearsRemaining,
      optionType: player.contract.optionType,
      starPatience: player.starPatience,
      isRookie: player.isRookie,
    }));
}
