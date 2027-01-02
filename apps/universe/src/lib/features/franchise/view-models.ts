/**
 * Pure view models for the Franchise Universe / Rebuild Rush hub.
 *
 * Every function is a deterministic function of the engine `UniverseState`
 * (or a worker query result) it is handed: no storage, worker, clock, or
 * RNG access happens here, so the helpers are unit-testable without a DOM.
 * The hub components render these rows; all basketball rules stay in the
 * engine behind the worker.
 */
import {
  UNIVERSE_BUYOUT_DISCOUNT_RATE,
  UNIVERSE_ROLE_EXPECTATIONS,
  UNIVERSE_SETTING_DEFINITIONS,
  labelForUniverseSettingValue,
  type RebuildRushPersonalRecord,
  type RebuildRushScenarioDefinition,
  type TradeProposal,
  type UniverseDraftAsset,
  type UniverseGameSummary,
  type UniverseLeagueStandingRow,
  type UniversePhase,
  type UniversePlayer,
  type UniverseRoleExpectation,
  type UniverseSettingKey,
  type UniverseSettings,
  type UniverseStandingRowView,
  type UniverseState,
  type UniverseStatus,
} from '@hoop-rush/data-contracts';
import { formatPlayoffFinish, formatRecord } from '#lib/format.ts';

/* ------------------------------------------------------------------ */
/* Identity / team helpers                                             */
/* ------------------------------------------------------------------ */

export function userTeamOf(state: UniverseState): UniverseState['teams'][number] | undefined {
  return state.teams.find((team) => team.teamId === state.userTeamId);
}

export function teamNameMapOf(state: UniverseState): Map<string, string> {
  return new Map(state.teams.map((team) => [team.teamId, team.displayName]));
}

export function teamNameOf(state: UniverseState, teamId: string): string {
  return state.teams.find((team) => team.teamId === teamId)?.displayName ?? teamId;
}

/* ------------------------------------------------------------------ */
/* Run-kind scoping (Franchise vs Rebuild Rush routes)                 */
/* ------------------------------------------------------------------ */

export type UniverseRunKind = 'franchise' | 'rebuild-rush';

/** A state carrying a Rebuild Rush challenge belongs to that mode; else Franchise. */
export function runKindOfState(state: { readonly challenge?: unknown }): UniverseRunKind {
  return state.challenge != null ? 'rebuild-rush' : 'franchise';
}

/** True when no expected kind is set, or the state's kind matches it. */
export function stateMatchesExpectedKind(state: { readonly challenge?: unknown }, expectedKind?: UniverseRunKind | null): boolean {
  return expectedKind === undefined || expectedKind === null || runKindOfState(state) === expectedKind;
}

/**
 * True when a shelf summary's kind matches the expected kind. Summary kinds
 * are the edition save kinds ('franchise' | 'rebuild-rush' | …); the legacy
 * setup alias 'hot-seat' also reads as Rebuild Rush.
 */
export function summaryMatchesExpectedKind(summary: { readonly kind: string }, expectedKind?: UniverseRunKind | null): boolean {
  if (expectedKind === undefined || expectedKind === null) return true;
  const kind = summary.kind === 'hot-seat' ? 'rebuild-rush' : summary.kind;
  return kind === expectedKind;
}

/** Player-facing note for a kind mismatch (also used as the controller notice). */
export function kindMismatchNotice(expectedKind: UniverseRunKind, actualKind: UniverseRunKind): string {
  const label = (kind: UniverseRunKind): string => (kind === 'rebuild-rush' ? 'Rebuild Rush' : 'Franchise Universe');
  return `That save is a ${label(actualKind)} run, so it cannot open here. Open it from ${label(actualKind)} instead — your ${label(expectedKind)} saves are listed below.`;
}

/** 1-based season number within the run (current season = archives + 1). */
export function seasonIndexOf(state: UniverseState): number {
  return state.history.length + 1;
}

export function overallOf(player: UniversePlayer): number {
  return player.summaryRatings.overallRating;
}

/** `$12.4M` / `$850K` compact money for contract columns. */
export function formatDollars(dollars: number): string {
  if (!Number.isFinite(dollars)) return '—';
  const abs = Math.abs(dollars);
  if (abs >= 1_000_000) return `$${(dollars / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `$${Math.round(dollars / 1_000)}K`;
  return `$${Math.trunc(dollars)}`;
}

/** Human label for a draft asset ("2028 1st · BOS", "2027 2nd swap"). */
export function assetLabel(asset: UniverseDraftAsset, names?: ReadonlyMap<string, string>): string {
  const originalTeamId = asset.kind === 'pick' ? asset.originalTeamId : asset.counterpartyTeamId;
  const owner = names?.get(originalTeamId) ?? originalTeamId;
  const protection = asset.protection === 'unprotected' ? '' : ` (${asset.protection === 'top-3' ? 'Top 3' : 'Lottery'} protected)`;
  return `${asset.draftYear} ${asset.round === 1 ? '1st' : '2nd'}${asset.kind === 'swap' ? ' swap' : ''} · ${owner}${protection}`;
}

/* ------------------------------------------------------------------ */
/* Phase / status / primary action                                     */
/* ------------------------------------------------------------------ */

const PHASE_LABELS: Readonly<Record<UniversePhase, string>> = {
  'regular-season': 'Regular season',
  playoffs: 'Playoffs',
  'lottery-and-draft': 'Lottery & draft',
  'options-extensions-fa': 'Options, extensions & free agency',
  'progression-and-retirements': 'Progression & retirements',
  'next-season-setup': 'Next season setup',
};

export function phaseLabel(phase: UniversePhase): string {
  return PHASE_LABELS[phase] ?? phase;
}

export function statusLabel(status: UniverseStatus): string {
  switch (status) {
    case 'active':
      return 'In progress';
    case 'completed':
      return 'Completed';
    case 'fired':
      return 'Run ended';
    case 'continued':
      return 'Continuing ungraded';
  }
}

export type PrimaryActionId =
  | 'sim-regular'
  | 'sim-playoffs'
  | 'finish-playoffs'
  | 'goto-draft'
  | 'advance-offseason-step'
  | 'advance-progression'
  | 'advance-next-season'
  | 'continue-run'
  | 'view-report'
  | 'none';

export interface PrimaryAction {
  readonly id: PrimaryActionId;
  readonly label: string;
  readonly hint: string;
}

/** The one next step the hub should offer first, from phase + status only. */
export function primaryActionFor(state: UniverseState): PrimaryAction {
  if (state.status === 'completed') {
    return state.challenge !== undefined
      ? {
          id: 'view-report',
          label: 'View your Rebuild Rush report',
          hint: 'Your grade is frozen. Continue the rebuild ungraded, or start the scenario again.',
        }
      : { id: 'view-report', label: 'View final report', hint: 'This run has finished. Continue ungraded or start a new save.' };
  }
  if (state.status === 'fired') {
    return { id: 'none', label: 'This run has ended', hint: 'Start a new save from the shelf.' };
  }
  switch (state.phase) {
    case 'regular-season':
      return {
        id: 'sim-regular',
        label: 'Sim games',
        hint: `Next games coming up at slot ${String(state.season.completedRegularSlots + 1)}.`,
      };
    case 'playoffs':
      return { id: 'sim-playoffs', label: 'Sim playoffs', hint: 'Advance every active series by one step.' };
    case 'lottery-and-draft':
      return { id: 'goto-draft', label: 'Open the draft room', hint: 'Reveal the lottery, scout the class, and make your picks.' };
    case 'options-extensions-fa':
      return {
        id: 'advance-offseason-step',
        label: 'Advance the offseason',
        hint: state.offseason === null ? 'Start the offseason desk.' : 'Move the offseason desk one step forward.',
      };
    case 'progression-and-retirements':
      return { id: 'advance-progression', label: 'Run progression', hint: 'Players develop, decline, and retire.' };
    case 'next-season-setup':
      return { id: 'advance-next-season', label: 'Start the new season', hint: 'Roll the league into the next season.' };
  }
}

/* ------------------------------------------------------------------ */
/* Records & recent games                                              */
/* ------------------------------------------------------------------ */

function gameWinner(game: UniverseGameSummary): string {
  return game.homePoints > game.awayPoints ? game.homeTeamId : game.awayTeamId;
}

export function recordForTeam(
  games: readonly UniverseGameSummary[],
  teamId: string,
  phase: 'regular' | 'playoff' | 'all' = 'regular',
): { wins: number; losses: number } {
  let wins = 0;
  let losses = 0;
  for (const game of games) {
    if (phase !== 'all' && game.phase !== phase) continue;
    if (game.homeTeamId !== teamId && game.awayTeamId !== teamId) continue;
    if (gameWinner(game) === teamId) wins += 1;
    else losses += 1;
  }
  return { wins, losses };
}

/** Career regular-season record (archived seasons + the current one). */
export function careerRecordOf(state: UniverseState): { wins: number; losses: number } {
  let wins = 0;
  let losses = 0;
  for (const archive of state.history) {
    wins += archive.userRegularWins;
    losses += archive.userRegularLosses;
  }
  if (!state.history.some((archive) => archive.seasonKey === state.seasonKey)) {
    const current = recordForTeam(state.season.games, state.userTeamId);
    wins += current.wins;
    losses += current.losses;
  }
  return { wins, losses };
}

export interface RecentGameRow {
  readonly gameId: string;
  readonly phase: 'regular' | 'playoff';
  readonly slot: number;
  readonly opponentTeamId: string;
  readonly opponentName: string;
  readonly home: boolean;
  readonly userPoints: number;
  readonly opponentPoints: number;
  readonly won: boolean;
  readonly overtimePeriods: number;
  readonly hasBoxScore: boolean;
}

export function recentUserGames(state: UniverseState, limit = 6): RecentGameRow[] {
  const names = teamNameMapOf(state);
  return state.season.games
    .filter((game) => game.homeTeamId === state.userTeamId || game.awayTeamId === state.userTeamId)
    .slice(-limit)
    .reverse()
    .map((game) => {
      const home = game.homeTeamId === state.userTeamId;
      const opponentTeamId = home ? game.awayTeamId : game.homeTeamId;
      return {
        gameId: game.gameId,
        phase: game.phase,
        slot: game.slot,
        opponentTeamId,
        opponentName: names.get(opponentTeamId) ?? opponentTeamId,
        home,
        userPoints: home ? game.homePoints : game.awayPoints,
        opponentPoints: home ? game.awayPoints : game.homePoints,
        won: gameWinner(game) === state.userTeamId,
        overtimePeriods: game.overtimePeriods,
        hasBoxScore: game.boxScore !== undefined,
      };
    });
}

export function gameById(state: UniverseState, gameId: string): UniverseGameSummary | undefined {
  return state.season.games.find((game) => game.gameId === gameId);
}

/* ------------------------------------------------------------------ */
/* Roster rows                                                         */
/* ------------------------------------------------------------------ */

export interface RosterRow {
  readonly playerId: UniversePlayer['playerId'];
  readonly displayName: string;
  readonly primaryPosition: string;
  readonly playable: string;
  readonly overall: number;
  readonly age: number;
  readonly salaryDollars: number;
  readonly yearsRemaining: number;
  readonly optionType: string;
  readonly rosterSlot: string;
  readonly isStarter: boolean;
  readonly minuteTarget: number | null;
  readonly fatigue: number;
  readonly injuredGames: number;
  readonly injuryLabel: string | null;
  readonly developmentFocus: boolean;
  /** Day offset rest runs through (engine `restUntilDay`), or null when resting is off. */
  readonly restUntilDay: number | null;
  /** Approximate resting days left from the next user game (see `remainingRestDays`). */
  readonly restDaysRemaining: number;
}

/* ------------------------------------------------------------------ */
/* Waive / buyout preview + rest-day seeding                           */
/* ------------------------------------------------------------------ */

function seasonKeyForYear(year: number): string {
  return `${year}-${String((year + 1) % 100).padStart(2, '0')}`;
}

export interface WaivePreview {
  readonly negotiated: boolean;
  /** Full remaining guaranteed money over the contract (before any discount). */
  readonly remainingGuaranteedDollars: number;
  /** Dead money the waive/buyout records (15% off when negotiated). */
  readonly buyoutDollars: number;
  /** Portion charged to this season's payroll (prorated mid-season). */
  readonly dueThisSeasonDollars: number;
}

/**
 * Mirrors the engine `buyoutTermsFor` math from the player's own contract
 * fields: the stored salary schedule (or flat salary) over the remaining
 * years, the negotiated-buyout discount, and the mid-season proration.
 * Pure preview only — the engine recomputes authoritatively on dispatch.
 */
export function waivePreviewFor(player: UniversePlayer, state: UniverseState, negotiated: boolean): WaivePreview {
  const contract = player.contract;
  const years = Math.max(1, Math.min(5, Math.round(contract.yearsRemaining)));
  const stored = contract.salaryScheduleDollars;
  const schedule =
    stored !== undefined && stored.length > 0
      ? stored.slice(0, years).map((value) => Math.max(0, Math.round(value)))
      : Array.from({ length: years }, () => contract.salaryDollars);
  while (schedule.length < years) schedule.push(schedule[schedule.length - 1] ?? contract.salaryDollars);
  const remainingGuaranteedDollars = schedule.reduce((sum, salary) => sum + salary, 0);
  const factor = negotiated ? 1 - UNIVERSE_BUYOUT_DISCOUNT_RATE : 1;
  const startsNextSeason = state.phase === 'options-extensions-fa' && contract.signedSeasonKey === seasonKeyForYear(state.seasonYear + 1);
  let fraction = 1;
  if (!startsNextSeason && state.phase === 'regular-season') {
    fraction = Math.max(0.05, Math.min(1, (82 - state.season.completedRegularSlots) / 82));
  } else if (!startsNextSeason && state.phase === 'playoffs') {
    fraction = 0.25;
  }
  return {
    negotiated,
    remainingGuaranteedDollars,
    buyoutDollars: Math.round(remainingGuaranteedDollars * factor),
    dueThisSeasonDollars: Math.round((schedule[0] ?? contract.salaryDollars) * factor * fraction),
  };
}

/** Engine rest sets `restUntilDay = nextGameDay + restDays - 1`; invert it. */
export function remainingRestDays(restUntilDay: number | null | undefined, nextDayOffset: number | null): number {
  if (restUntilDay === null || restUntilDay === undefined || nextDayOffset === null) return 0;
  return Math.max(0, Math.round(restUntilDay - nextDayOffset + 1));
}

/**
 * Next user-game day offset as far as `state` alone can say: the engine's
 * playoff formula (last user game + 3), else the day after the last played
 * user game. Exact in the playoffs; a documented approximation mid-season
 * (the full schedule lives in the engine, not the saved state games).
 */
export function approxNextUserGameDayOffset(state: UniverseState): number | null {
  const userDays = state.season.games
    .filter((game) => game.homeTeamId === state.userTeamId || game.awayTeamId === state.userTeamId)
    .map((game) => game.dayOffset);
  if (state.phase === 'playoffs') {
    return userDays.length === 0 ? 249 : Math.max(...userDays) + 3;
  }
  if (state.phase !== 'regular-season') return null;
  return userDays.length === 0 ? 0 : Math.max(...userDays) + 1;
}

/** Rest options the RosterSection select offers (mirrors its option list). */
export const REST_DAY_OPTIONS = [0, 1, 2, 3, 5, 7, 10, 14] as const;

/** Seed value for the rest select: actual resting days left, snapped down to an offered option. */
export function seededRestDays(state: UniverseState, playerId: string, teamId: string = state.userTeamId): number {
  const restUntilDay = state.season.health[teamId]?.players?.[playerId]?.restUntilDay ?? null;
  const remaining = remainingRestDays(restUntilDay, approxNextUserGameDayOffset(state));
  let seeded = 0;
  for (const option of REST_DAY_OPTIONS) {
    if (option <= remaining) seeded = option;
  }
  return seeded;
}

export function rosterRows(state: UniverseState, teamId: string = state.userTeamId): RosterRow[] {
  const starters = new Set(state.coaching.startingFive ?? []);
  const health = state.season.health[teamId]?.players ?? {};
  const targets = state.coaching.minuteTargets ?? {};
  const focusId = state.coaching.developmentPlayerId ?? null;
  return state.players
    .filter((player) => player.teamId === teamId)
    .map((player) => {
      const line = health[player.playerId];
      return {
        playerId: player.playerId,
        displayName: player.displayName,
        primaryPosition: player.positions.primary,
        playable: player.positions.playable.join('·'),
        overall: overallOf(player),
        age: player.age,
        salaryDollars: player.contract.salaryDollars,
        yearsRemaining: player.contract.yearsRemaining,
        optionType: player.contract.optionType,
        rosterSlot: player.rosterSlot ?? 'standard',
        isStarter: starters.has(player.playerId),
        minuteTarget: targets[player.playerId] ?? null,
        fatigue: line?.fatigue ?? 0,
        injuredGames: line?.injuryGamesRemaining ?? 0,
        injuryLabel: line?.injuryLabel ?? null,
        developmentFocus: focusId === player.playerId,
        restUntilDay: line?.restUntilDay ?? null,
        restDaysRemaining: remainingRestDays(line?.restUntilDay ?? null, approxNextUserGameDayOffset(state)),
      };
    })
    .sort((a, b) => b.overall - a.overall || a.displayName.localeCompare(b.displayName));
}

/* ------------------------------------------------------------------ */
/* Standings (worker view rows -> shared table rows)                   */
/* ------------------------------------------------------------------ */

/**
 * Maps worker standings view rows onto the shared `StandingsTable` shape.
 * The worker view carries no conference split, so conference wins/losses
 * read 0-0 (the table only uses them for its conference columns when
 * present); totals, seeds, and qualification pass through unchanged.
 */
export function standingsRowsForTable(rows: readonly UniverseStandingRowView[], userTeamId: string): UniverseLeagueStandingRow[] {
  return rows.map((row) => ({
    teamId: row.teamId,
    displayName: row.displayName,
    abbreviation: row.abbreviation,
    conference: row.conference,
    isUserTeam: row.teamId === userTeamId,
    seed: row.seed,
    gamesPlayed: row.gamesPlayed,
    wins: row.wins,
    losses: row.losses,
    winPct: row.winPct,
    conferenceWins: 0,
    conferenceLosses: 0,
    pointsFor: row.pointsFor,
    pointsAgainst: row.pointsAgainst,
    pointDifferential: row.pointDifferential,
    qualified: row.qualified,
  }));
}

/* ------------------------------------------------------------------ */
/* Season stats (player + team), derived from state                    */
/* ------------------------------------------------------------------ */

export interface PlayerStatRow {
  readonly playerId: string;
  readonly displayName: string;
  readonly teamId: string;
  readonly teamName: string;
  readonly gamesPlayed: number;
  readonly pointsPerGame: number;
  readonly reboundsPerGame: number;
  readonly assistsPerGame: number;
  readonly stealsPerGame: number;
  readonly blocksPerGame: number;
  readonly turnoversPerGame: number;
  readonly fgPct: number | null;
  readonly tpPct: number | null;
  readonly ftPct: number | null;
  readonly totalPoints: number;
}

function perGame(total: number, games: number): number {
  return games > 0 ? Math.round((total / games) * 10) / 10 : 0;
}

function pct(made: number, attempted: number): number | null {
  return attempted > 0 ? Math.round((made / attempted) * 1000) / 10 : null;
}

/** League player stats joined with identities from the roster pools. */
export function playerStatRows(state: UniverseState): PlayerStatRow[] {
  const names = teamNameMapOf(state);
  const identities = new Map<string, UniversePlayer>();
  for (const player of [...state.players, ...state.freeAgentPlayers]) {
    identities.set(player.playerId, player);
  }
  return state.season.playerStats
    .map((stats) => {
      const player = identities.get(stats.playerId);
      return {
        playerId: stats.playerId,
        displayName: player?.displayName ?? stats.playerId,
        teamId: stats.teamId,
        teamName: names.get(stats.teamId) ?? stats.teamId,
        gamesPlayed: stats.gamesPlayed,
        pointsPerGame: perGame(stats.points, stats.gamesPlayed),
        reboundsPerGame: perGame(stats.rebounds, stats.gamesPlayed),
        assistsPerGame: perGame(stats.assists, stats.gamesPlayed),
        stealsPerGame: perGame(stats.steals, stats.gamesPlayed),
        blocksPerGame: perGame(stats.blocks, stats.gamesPlayed),
        turnoversPerGame: perGame(stats.turnovers, stats.gamesPlayed),
        fgPct: pct(stats.fgm, stats.fga),
        tpPct: pct(stats.tpm, stats.tpa),
        ftPct: pct(stats.ftm, stats.fta),
        totalPoints: stats.points,
      };
    })
    .sort((a, b) => b.totalPoints - a.totalPoints || a.displayName.localeCompare(b.displayName));
}

export interface TeamStatRow {
  readonly teamId: string;
  readonly displayName: string;
  readonly conference: string;
  readonly gamesPlayed: number;
  readonly wins: number;
  readonly losses: number;
  readonly pointsFor: number;
  readonly pointsAgainst: number;
  readonly pointDifferential: number;
  /** Shooting/counting totals when box scores were recorded, else null. */
  readonly fieldGoals: { made: number; attempted: number } | null;
  readonly threes: { made: number; attempted: number } | null;
  readonly rebounds: number | null;
  readonly assists: number | null;
}

interface TeamStatAccumulator {
  teamId: string;
  displayName: string;
  conference: string;
  gamesPlayed: number;
  wins: number;
  losses: number;
  pointsFor: number;
  pointsAgainst: number;
  fieldGoals: { made: number; attempted: number } | null;
  threes: { made: number; attempted: number } | null;
  rebounds: number | null;
  assists: number | null;
}

/** Team totals aggregated from played games (box-score detail when kept). */
export function teamStatRows(state: UniverseState): TeamStatRow[] {
  const byTeam = new Map<string, TeamStatAccumulator>();
  const ensure = (teamId: string): TeamStatAccumulator => {
    const existing = byTeam.get(teamId);
    if (existing) return existing;
    const team = state.teams.find((entry) => entry.teamId === teamId);
    const created: TeamStatAccumulator = {
      teamId,
      displayName: team?.displayName ?? teamId,
      conference: team?.conference ?? '',
      gamesPlayed: 0,
      wins: 0,
      losses: 0,
      pointsFor: 0,
      pointsAgainst: 0,
      fieldGoals: null,
      threes: null,
      rebounds: null,
      assists: null,
    };
    byTeam.set(teamId, created);
    return created;
  };
  for (const game of state.season.games) {
    const home = ensure(game.homeTeamId);
    const away = ensure(game.awayTeamId);
    home.gamesPlayed += 1;
    away.gamesPlayed += 1;
    home.pointsFor += game.homePoints;
    home.pointsAgainst += game.awayPoints;
    away.pointsFor += game.awayPoints;
    away.pointsAgainst += game.homePoints;
    if (gameWinner(game) === game.homeTeamId) {
      home.wins += 1;
      away.losses += 1;
    } else {
      away.wins += 1;
      home.losses += 1;
    }
    if (game.boxScore !== undefined) {
      for (const side of [home, away]) {
        const lines = game.boxScore.filter((line) => line.teamId === side.teamId);
        const fg = side.fieldGoals ?? { made: 0, attempted: 0 };
        const tp = side.threes ?? { made: 0, attempted: 0 };
        for (const line of lines) {
          fg.made += line.fgm;
          fg.attempted += line.fga;
          tp.made += line.tpm;
          tp.attempted += line.tpa;
          side.rebounds = (side.rebounds ?? 0) + line.rebounds;
          side.assists = (side.assists ?? 0) + line.assists;
        }
        side.fieldGoals = fg;
        side.threes = tp;
      }
    }
  }
  return [...byTeam.values()]
    .map((row) => ({ ...row, pointDifferential: row.pointsFor - row.pointsAgainst }))
    .sort((a, b) => b.pointDifferential - a.pointDifferential || b.wins - a.wins);
}

/* ------------------------------------------------------------------ */
/* Playoffs / awards / history                                         */
/* ------------------------------------------------------------------ */

export interface PlayoffSeriesRow {
  readonly seriesId: string;
  readonly round: number;
  readonly roundLabel: string;
  readonly seriesSlot: number;
  readonly highTeamId: string;
  readonly highName: string;
  readonly highSeed: number;
  readonly highWins: number;
  readonly lowTeamId: string;
  readonly lowName: string;
  readonly lowSeed: number;
  readonly lowWins: number;
  readonly leaderTeamId: string | null;
  readonly complete: boolean;
  readonly involvesUser: boolean;
}

export function playoffSeriesRows(state: UniverseState): PlayoffSeriesRow[] {
  const names = teamNameMapOf(state);
  const series = state.playoffs?.series ?? [];
  return series
    .map((entry) => {
      const highWins = entry.games.filter((game) => game.winnerTeamId === entry.highTeamId).length;
      const lowWins = entry.games.filter((game) => game.winnerTeamId === entry.lowTeamId).length;
      return {
        seriesId: entry.seriesId,
        round: entry.round,
        roundLabel: ['First round', 'Semifinals', 'Conference finals', 'Finals'][entry.round - 1] ?? `Round ${entry.round}`,
        seriesSlot: entry.seriesSlot,
        highTeamId: entry.highTeamId,
        highName: names.get(entry.highTeamId) ?? entry.highTeamId,
        highSeed: entry.highSeed,
        highWins,
        lowTeamId: entry.lowTeamId,
        lowName: names.get(entry.lowTeamId) ?? entry.lowTeamId,
        lowSeed: entry.lowSeed,
        lowWins,
        leaderTeamId: highWins === lowWins ? null : highWins > lowWins ? entry.highTeamId : entry.lowTeamId,
        complete: highWins === 4 || lowWins === 4,
        involvesUser: entry.highTeamId === state.userTeamId || entry.lowTeamId === state.userTeamId,
      };
    })
    .sort((a, b) => a.round - b.round || a.seriesSlot - b.seriesSlot);
}

export interface AwardRow {
  readonly awardId: string;
  readonly title: string;
  readonly displayName: string | null;
  readonly teamName: string | null;
  readonly statLine: string;
  readonly userTeam: boolean;
}

/** Current-season awards locked so far (regular-season winners + Finals MVP). */
export function awardRows(state: UniverseState): AwardRow[] {
  const rows: AwardRow[] = [];
  for (const winner of state.season.regularAwards?.winners ?? []) {
    rows.push({
      awardId: winner.awardId,
      title: winner.title,
      displayName: winner.displayName,
      teamName: winner.teamName,
      statLine: winner.statLine,
      userTeam: winner.teamId === state.userTeamId,
    });
  }
  const finalsMvp = state.season.finalsMvp;
  if (finalsMvp !== undefined) {
    rows.push({
      awardId: finalsMvp.awardId,
      title: finalsMvp.title,
      displayName: finalsMvp.displayName,
      teamName: finalsMvp.teamName,
      statLine: finalsMvp.statLine,
      userTeam: finalsMvp.teamId === state.userTeamId,
    });
  }
  return rows;
}

export interface HistoryRow {
  readonly seasonKey: string;
  readonly wins: number;
  readonly losses: number;
  readonly recordLabel: string;
  readonly finishLabel: string;
  readonly championName: string | null;
  readonly isUserChampion: boolean;
}

export function historyRows(state: UniverseState): HistoryRow[] {
  return state.history.map((archive) => ({
    seasonKey: archive.seasonKey,
    wins: archive.userRegularWins,
    losses: archive.userRegularLosses,
    recordLabel: formatRecord(archive.userRegularWins, archive.userRegularLosses),
    finishLabel: formatPlayoffFinish(archive.userPlayoffFinish),
    championName: archive.championTeamName,
    isUserChampion: archive.championTeamId === state.userTeamId,
  }));
}

/* ------------------------------------------------------------------ */
/* Trade proposal builder                                              */
/* ------------------------------------------------------------------ */

export interface TradeSelection {
  readonly partnerTeamId: string;
  readonly outgoingPlayerIds: readonly string[];
  readonly outgoingAssetIds: readonly string[];
  readonly incomingPlayerIds: readonly string[];
  readonly incomingAssetIds: readonly string[];
}

/** Builds the two-team cycle proposal the engine/worker evaluate & execute. */
export function buildTradeProposal(userTeamId: string, selection: TradeSelection): TradeProposal {
  return {
    sides: [
      { teamId: userTeamId, playerIds: [...selection.outgoingPlayerIds], assetIds: [...selection.outgoingAssetIds] },
      { teamId: selection.partnerTeamId, playerIds: [...selection.incomingPlayerIds], assetIds: [...selection.incomingAssetIds] },
    ],
  } as unknown as TradeProposal;
}

export function proposalHasPieces(selection: TradeSelection): boolean {
  return (
    selection.outgoingPlayerIds.length + selection.outgoingAssetIds.length > 0 &&
    selection.incomingPlayerIds.length + selection.incomingAssetIds.length > 0
  );
}

/** Roster players of one team as tradeable pieces, best first. */
export function tradeablePlayers(state: UniverseState, teamId: string): UniversePlayer[] {
  return state.players.filter((player) => player.teamId === teamId).sort((a, b) => overallOf(b) - overallOf(a));
}

export function ownedAssets(state: UniverseState, teamId: string): UniverseDraftAsset[] {
  return state.draftAssets.filter((asset) => asset.ownerTeamId === teamId).sort((a, b) => a.draftYear - b.draftYear || a.round - b.round);
}

/**
 * Splits a two-team proposal into the builder's selection from the user's
 * side (used to prefill the counter-offer editor from an incoming offer).
 * Returns null when the proposal does not involve the user's team.
 */
export function selectionFromProposal(proposal: TradeProposal, userTeamId: string): TradeSelection | null {
  const mine = proposal.sides.find((side) => side.teamId === userTeamId);
  const theirs = proposal.sides.find((side) => side.teamId !== userTeamId);
  if (mine === undefined || theirs === undefined) return null;
  return {
    partnerTeamId: theirs.teamId,
    outgoingPlayerIds: [...mine.playerIds],
    outgoingAssetIds: [...mine.assetIds],
    incomingPlayerIds: [...theirs.playerIds],
    incomingAssetIds: [...theirs.assetIds],
  };
}

/** Case-insensitive substring filter over player display names (free-agent search). */
export function filterPlayersByName<T extends { readonly displayName: string }>(players: readonly T[], query: string): T[] {
  const needle = query.trim().toLowerCase();
  if (needle === '') return [...players];
  return players.filter((player) => player.displayName.toLowerCase().includes(needle));
}

/* ------------------------------------------------------------------ */
/* Offseason form normalization (FA bids, extensions, sign-and-trades) */
/* ------------------------------------------------------------------ */

/** Raw FA bid form values (strings straight from the inputs). */
export interface FaBidTermsDraft {
  readonly contractType: string;
  readonly salary: number;
  readonly years: number;
  readonly option: string;
  /** '' = no role promise. */
  readonly role?: string;
  /** ''/undefined = no minutes promise. */
  readonly minutes?: number | string;
  /** ''/undefined = default raises. */
  readonly raisePercent?: number | string;
  readonly noTradeClause?: boolean;
}

export interface NormalizedFaBidTerms {
  readonly contractType: string;
  readonly firstYearSalaryDollars: number;
  readonly years: number;
  readonly option: string;
  readonly role?: UniverseRoleExpectation;
  readonly minutes?: number;
  readonly raisePercent?: number;
  readonly noTradeClause?: boolean;
}

export type NormalizeResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: string };

function parseOptionalInt(
  value: number | string | undefined,
  label: string,
  min: number,
  max: number,
): NormalizeResult<number | undefined> {
  if (value === undefined || value === '') return { ok: true, value: undefined };
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(parsed) || !Number.isInteger(parsed) || parsed < min || parsed > max) {
    return { ok: false, error: `${label} must be a whole number between ${min} and ${max}.` };
  }
  return { ok: true, value: parsed };
}

/**
 * Validates a free-agent bid form and keeps only the optional terms the
 * player actually set (role/minutes/raise/no-trade clause), so the default
 * flow dispatches exactly the pre-existing payload shape.
 */
export function normalizeFaBidTerms(draft: FaBidTermsDraft): NormalizeResult<NormalizedFaBidTerms> {
  const salary = Math.trunc(draft.salary);
  if (!Number.isFinite(salary) || salary <= 0) return { ok: false, error: 'First-year salary must be a positive amount.' };
  if (!Number.isInteger(draft.years) || draft.years < 1 || draft.years > 5) {
    return { ok: false, error: 'Contract years must be between 1 and 5.' };
  }
  let role: UniverseRoleExpectation | undefined;
  if (draft.role !== undefined && draft.role !== '') {
    if (!(UNIVERSE_ROLE_EXPECTATIONS as readonly string[]).includes(draft.role)) {
      return { ok: false, error: 'Choose a role expectation from the list.' };
    }
    role = draft.role as UniverseRoleExpectation;
  }
  const minutes = parseOptionalInt(draft.minutes, 'Promised minutes', 0, 48);
  if (!minutes.ok) return minutes;
  let raisePercent: number | undefined;
  if (draft.raisePercent !== undefined && draft.raisePercent !== '') {
    const parsed = typeof draft.raisePercent === 'number' ? draft.raisePercent : Number(draft.raisePercent);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 8) {
      return { ok: false, error: 'Annual raise must be between 0% and 8%.' };
    }
    raisePercent = parsed;
  }
  return {
    ok: true,
    value: {
      contractType: draft.contractType,
      firstYearSalaryDollars: salary,
      years: draft.years,
      option: draft.option,
      ...(role === undefined ? {} : { role }),
      ...(minutes.value === undefined ? {} : { minutes: minutes.value }),
      ...(raisePercent === undefined ? {} : { raisePercent }),
      ...(draft.noTradeClause === true ? { noTradeClause: true } : {}),
    },
  };
}

export interface ExtensionOfferDraft {
  readonly salaryDollars?: number | string;
  readonly yearsRemaining?: number | string;
}

export interface NormalizedExtensionOffer {
  readonly salaryDollars?: number;
  readonly yearsRemaining?: number;
}

/** Empty fields stay empty: the engine applies its market offer defaults. */
export function normalizeExtensionOffer(draft: ExtensionOfferDraft): NormalizeResult<NormalizedExtensionOffer> {
  const salary = parseOptionalInt(
    typeof draft.salaryDollars === 'string' && draft.salaryDollars.trim() === '' ? undefined : draft.salaryDollars,
    'Extension salary',
    1,
    Number.MAX_SAFE_INTEGER,
  );
  if (!salary.ok) return salary;
  const years = parseOptionalInt(
    typeof draft.yearsRemaining === 'string' && draft.yearsRemaining.trim() === '' ? undefined : draft.yearsRemaining,
    'Extension years',
    1,
    5,
  );
  if (!years.ok) return years;
  return {
    ok: true,
    value: {
      ...(salary.value === undefined ? {} : { salaryDollars: salary.value }),
      ...(years.value === undefined ? {} : { yearsRemaining: years.value }),
    },
  };
}

export interface SignAndTradeDraft {
  readonly playerId: string;
  readonly salary: number;
  readonly years: number;
  readonly role?: string;
  readonly minutes?: number | string;
  readonly outgoingPlayerIds: readonly string[];
  readonly outgoingAssetIds: readonly string[];
}

export interface NormalizedSignAndTrade {
  readonly playerId: string;
  readonly firstYearSalaryDollars: number;
  readonly years: number;
  /** Sign-and-trades must be option-free; the engine rejects any option. */
  readonly option: 'none';
  readonly outgoingPlayerIds: string[];
  readonly outgoingAssetIds: string[];
  readonly role?: UniverseRoleExpectation;
  readonly minutes?: number;
}

/** Validates the sign-and-trade dialog form against the command schema bounds. */
export function normalizeSignAndTradeInput(draft: SignAndTradeDraft): NormalizeResult<NormalizedSignAndTrade> {
  const salary = Math.trunc(draft.salary);
  if (!Number.isFinite(salary) || salary <= 0) return { ok: false, error: 'First-year salary must be a positive amount.' };
  if (!Number.isInteger(draft.years) || draft.years < 1 || draft.years > 4) {
    return { ok: false, error: 'Sign-and-trade contracts run 1–4 years.' };
  }
  if (draft.outgoingPlayerIds.length === 0 && draft.outgoingAssetIds.length === 0) {
    return { ok: false, error: 'The incumbent needs consideration: send at least one player or pick.' };
  }
  let role: UniverseRoleExpectation | undefined;
  if (draft.role !== undefined && draft.role !== '') {
    if (!(UNIVERSE_ROLE_EXPECTATIONS as readonly string[]).includes(draft.role)) {
      return { ok: false, error: 'Choose a role expectation from the list.' };
    }
    role = draft.role as UniverseRoleExpectation;
  }
  const minutes = parseOptionalInt(draft.minutes, 'Promised minutes', 0, 48);
  if (!minutes.ok) return minutes;
  return {
    ok: true,
    value: {
      playerId: draft.playerId,
      firstYearSalaryDollars: salary,
      years: draft.years,
      option: 'none',
      outgoingPlayerIds: [...draft.outgoingPlayerIds],
      outgoingAssetIds: [...draft.outgoingAssetIds],
      ...(role === undefined ? {} : { role }),
      ...(minutes.value === undefined ? {} : { minutes: minutes.value }),
    },
  };
}

/* ------------------------------------------------------------------ */
/* Settings rows (all nine Universe settings)                          */
/* ------------------------------------------------------------------ */

export interface SettingRow {
  readonly key: UniverseSettingKey;
  readonly label: string;
  readonly help: string;
  readonly minLabel: string;
  readonly maxLabel: string;
  readonly unit?: string;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly value: number;
  readonly defaultValue: number;
  readonly editPolicy: 'creation-only' | 'editable';
  readonly effectiveTiming: string;
  /** Named-stop label for the current value (e.g. "Alternate Timeline"), if any. */
  readonly stopLabel: string | null;
  /** True when this run cannot change the setting (creation-only or scenario-locked). */
  readonly locked: boolean;
  readonly lockReason: string | null;
}

/**
 * One row per Universe setting definition, valued from the run's resolved
 * settings. `lockedKeys` carries scenario locks (Rebuild Rush locks every
 * setting for the challenge); creation-only edit policy locks the rest
 * after creation. Edits themselves go through the typed settings command.
 */
export function settingRows(
  values: UniverseSettings,
  options: { lockedKeys?: ReadonlySet<string>; lockReason?: string } = {},
): SettingRow[] {
  const lockedKeys = options.lockedKeys ?? new Set<string>();
  return UNIVERSE_SETTING_DEFINITIONS.map((definition) => {
    const scenarioLocked = lockedKeys.has(definition.key);
    const creationLocked = definition.editPolicy === 'creation-only';
    return {
      key: definition.key,
      label: definition.label,
      help: definition.help,
      minLabel: definition.minLabel,
      maxLabel: definition.maxLabel,
      ...(definition.unit === undefined ? {} : { unit: definition.unit }),
      min: definition.min,
      max: definition.max,
      step: definition.step,
      value: values[definition.key],
      defaultValue: definition.default,
      editPolicy: definition.editPolicy,
      effectiveTiming: definition.effectiveTiming,
      stopLabel: labelForUniverseSettingValue(definition, values[definition.key]),
      locked: scenarioLocked || creationLocked,
      lockReason: scenarioLocked
        ? (options.lockReason ?? 'Locked for this run — the rules bridge keeps it fixed.')
        : creationLocked
          ? 'Set at creation — this rule cannot change in a live save.'
          : null,
    };
  });
}

/* ------------------------------------------------------------------ */
/* Rebuild Rush tracker / report / scenario cards                      */
/* ------------------------------------------------------------------ */

export interface TrackerObjectiveRow {
  readonly id: string;
  readonly label: string;
  readonly met: boolean;
  readonly value: number;
  readonly target: number;
  readonly detail: string;
}

export interface TrackerBonusRow {
  readonly id: string;
  readonly label: string;
  readonly points: number;
  readonly earned: boolean;
  readonly status: string;
  readonly detail: string;
}

export interface TrackerHouseRuleRow {
  readonly id: string;
  readonly label: string;
  readonly detail: string;
  readonly satisfied: boolean;
  readonly violated: boolean;
}

export interface RebuildTrackerRows {
  readonly objectives: TrackerObjectiveRow[];
  readonly bonuses: TrackerBonusRow[];
  readonly houseRules: TrackerHouseRuleRow[];
  readonly seasonsTaken: number;
  readonly speedPoints: number;
  readonly speedMaxPoints: number;
  readonly objectivesMet: number;
  readonly bonusesEarned: number;
  readonly bonusPointsEarned: number;
}

/** Structural slice of the engine tracker snapshot this UI renders. */
export interface RebuildTrackerLike {
  readonly seasonsTaken: number;
  readonly speedPoints: number;
  readonly speedMaxPoints: number;
  readonly objectives: readonly {
    readonly id: string;
    readonly met: boolean;
    readonly value: number;
    readonly target: number;
    readonly detail: string;
  }[];
  readonly bonuses: readonly {
    readonly id: string;
    readonly earned: boolean;
    readonly status: string;
    readonly points: number;
    readonly detail: string;
  }[];
  readonly houseRules: readonly {
    readonly id: string;
    readonly label: string;
    readonly detail: string;
    readonly satisfied: boolean;
    readonly violated: boolean;
  }[];
}

/**
 * Labels tracker progress with the scenario definition's own objective and
 * bonus copy when available (falling back to ids for archived attempts).
 */
export function rebuildTrackerRows(
  tracker: RebuildTrackerLike,
  definition: Pick<RebuildRushScenarioDefinition, 'objectives' | 'bonuses'> | null,
): RebuildTrackerRows {
  const objectiveLabels = new Map((definition?.objectives ?? []).map((entry) => [entry.id, entry.label]));
  const bonusLabels = new Map((definition?.bonuses ?? []).map((entry) => [entry.id, entry.label]));
  const objectives = tracker.objectives.map((entry) => ({
    id: entry.id,
    label: objectiveLabels.get(entry.id) ?? entry.id,
    met: entry.met,
    value: entry.value,
    target: entry.target,
    detail: entry.detail,
  }));
  const bonuses = tracker.bonuses.map((entry) => ({
    id: entry.id,
    label: bonusLabels.get(entry.id) ?? entry.id,
    points: entry.points,
    earned: entry.earned,
    status: entry.status,
    detail: entry.detail,
  }));
  return {
    objectives,
    bonuses,
    houseRules: tracker.houseRules.map((entry) => ({ ...entry })),
    seasonsTaken: tracker.seasonsTaken,
    speedPoints: tracker.speedPoints,
    speedMaxPoints: tracker.speedMaxPoints,
    objectivesMet: objectives.filter((entry) => entry.met).length,
    bonusesEarned: bonuses.filter((entry) => entry.earned).length,
    bonusPointsEarned: bonuses.filter((entry) => entry.earned).reduce((sum, entry) => sum + entry.points, 0),
  };
}

/** Earned bonus "stars" for a scenario (capped at its bonus count). */
export function earnedStarsFor(personal: RebuildRushPersonalRecord | null, totalBonuses: number): number {
  if (personal === null) return 0;
  return Math.min(totalBonuses, new Set(personal.earnedBonusIds).size);
}

export interface ScenarioCardModel {
  readonly id: string;
  readonly title: string;
  readonly tagline: string;
  readonly premise: string;
  readonly teamName: string;
  readonly abbreviation: string;
  readonly seasonKey: string;
  readonly difficulty: string;
  readonly difficultyStars: number;
  readonly expectedLabel: string;
  readonly eliteLabel: string;
  readonly objectives: readonly string[];
  readonly bonusCount: number;
  readonly bonusPoints: number;
  readonly rosterCount: number;
  readonly attempts: number;
  readonly completions: number;
  readonly bestGrade: string | null;
  readonly bestScore: number | null;
  readonly fastestSeasons: number | null;
  readonly championships: number;
  readonly earnedStars: number;
}

function difficultyStarsFor(definition: RebuildRushScenarioDefinition): number {
  if (definition.difficultyStars !== undefined) return definition.difficultyStars;
  return definition.difficulty === 'Medium' ? 2 : definition.difficulty === 'Hard' ? 3 : 5;
}

/** Scenario shelf card model from the engine definition + personal record. */
export function scenarioCardModel(
  definition: RebuildRushScenarioDefinition,
  personal: RebuildRushPersonalRecord | null,
): ScenarioCardModel {
  return {
    id: definition.id,
    title: definition.title,
    tagline: definition.tagline,
    premise: definition.premise,
    teamName: definition.team.teamName,
    abbreviation: definition.team.abbreviation,
    seasonKey: definition.season.seasonKey,
    difficulty: definition.difficulty,
    difficultyStars: difficultyStarsFor(definition),
    expectedLabel: `${definition.expectedSeasons.min}–${definition.expectedSeasons.max} seasons`,
    eliteLabel: `${definition.eliteSeasons} ${definition.eliteSeasons === 1 ? 'season' : 'seasons'} or fewer for elite pace`,
    objectives: definition.objectives.map((objective) => objective.label),
    bonusCount: definition.bonuses.length,
    bonusPoints: definition.bonuses.reduce((sum, bonus) => sum + bonus.points, 0),
    rosterCount: definition.roster.players.length,
    attempts: personal?.attempts ?? 0,
    completions: personal?.completions ?? 0,
    bestGrade: personal?.bestResult?.grade ?? null,
    bestScore: personal?.bestResult?.score ?? null,
    fastestSeasons: personal?.fastest?.seasonsTaken ?? null,
    championships: personal?.championships ?? 0,
    earnedStars: earnedStarsFor(personal, definition.bonuses.length),
  };
}

export interface RebuildCollectionProgress {
  readonly completed: number;
  readonly totalScenarios: number;
  readonly stars: number;
  readonly totalStars: number;
  readonly bestGrade: string | null;
  readonly bestScore: number | null;
}

/** Collection-wide progress across all scenario definitions + records. */
export function rebuildCollectionProgress(
  definitions: readonly RebuildRushScenarioDefinition[],
  records: ReadonlyMap<string, RebuildRushPersonalRecord | null>,
): RebuildCollectionProgress {
  let completed = 0;
  let stars = 0;
  let totalStars = 0;
  let bestGrade: string | null = null;
  let bestScore: number | null = null;
  for (const definition of definitions) {
    totalStars += definition.bonuses.length;
    const personal = records.get(definition.id) ?? null;
    if (personal === null) continue;
    if (personal.completions > 0) completed += 1;
    stars += earnedStarsFor(personal, definition.bonuses.length);
    if (personal.bestResult !== null && (bestScore === null || personal.bestResult.score > bestScore)) {
      bestScore = personal.bestResult.score;
      bestGrade = personal.bestResult.grade;
    }
  }
  return { completed, totalScenarios: definitions.length, stars, totalStars, bestGrade, bestScore };
}

/* ------------------------------------------------------------------ */
/* Fantasy-draft pool loading (request identity + pick validation)     */
/* ------------------------------------------------------------------ */

export interface DraftPoolRequestGuard {
  /** Starts a new pool request for `seasonKey`, superseding any earlier one. */
  begin(seasonKey: string): number;
  /** True only for the latest begin() with the same season key. */
  isCurrent(requestId: number, seasonKey: string): boolean;
  /** Supersedes any in-flight request (no new request becomes current). */
  invalidate(): void;
}

/**
 * Identity guard for async draft-pool loads: a slow response for season A
 * must never overwrite (or clear the error of) the pool for season B.
 */
export function createDraftPoolRequestGuard(): DraftPoolRequestGuard {
  let sequence = 0;
  let current: { readonly requestId: number; readonly seasonKey: string } | null = null;
  return {
    begin(seasonKey: string): number {
      sequence += 1;
      current = { requestId: sequence, seasonKey };
      return sequence;
    },
    isCurrent(requestId: number, seasonKey: string): boolean {
      return current !== null && current.requestId === requestId && current.seasonKey === seasonKey;
    },
    invalidate(): void {
      sequence += 1;
      current = null;
    },
  };
}

/**
 * True when the selection is exactly `requiredCount` distinct ids that all
 * exist in the currently loaded pool. Stale picks from another season's
 * pool (or duplicates) never validate.
 */
export function validateFantasyPicks(
  selectedIds: readonly string[],
  players: readonly { readonly playerId: string }[],
  requiredCount: number,
): boolean {
  if (selectedIds.length !== requiredCount) return false;
  if (new Set(selectedIds).size !== selectedIds.length) return false;
  const poolIds = new Set(players.map((player) => player.playerId));
  return selectedIds.every((id) => poolIds.has(id));
}
