import {
  hotSeatStateSchema,
  type FranchiseId,
  type HotSeatMandate,
  type HotSeatScenarioId,
  type HotSeatState,
  type LeaguePlayoffFinish,
  type MyNbaHistoricalSetup,
  type RewriteCatalog,
  type RewriteScenario,
  type Seed,
} from '@hoop-rush/data-contracts';
import {
  createHotSeatState,
  type CreateHotSeatStateInput,
  type HotSeatInitialTeam,
} from './state.ts';
import { computeHotSeatStandings } from './projections.ts';
import { applyScenarioPickObligations, withHeaderScenarioId } from './scenarios/initialize.ts';
import { buildScenarioPlayers } from './scenarios/players.ts';
import type {
  HotSeatHistoricalCatalog,
  HotSeatHistoricalPlayer,
  HotSeatHistoricalSeason,
  HotSeatScenarioDefinition,
} from './scenarios/types.ts';

/**
 * Historical challenges: the twelve shipped Rewrite eras rebuilt as
 * one-season MyNBA runs on the shared franchise (Hot Seat) engine. The
 * Rewrite catalog stays the data source for rosters and real-history
 * benchmarks; the engine owns state creation, seasons, and grading facts.
 */

/** Historical runs are graded after a single season against reality. */
export const HISTORICAL_CLOCK_YEARS = 1 as const;

/** The MyNBA `historical` setup variant (`{ kind: 'historical', scenarioId }`). */
export type HistoricalSetupInput = MyNbaHistoricalSetup;

export interface HistoricalChallengeDefinition {
  readonly scenarioId: string;
  readonly seasonKey: string;
  readonly seasonYear: number;
  readonly userTeamId: FranchiseId;
  readonly teamName: string;
  readonly abbreviation: string;
  readonly conference: 'east' | 'west';
  readonly colors: { readonly primary: string; readonly secondary: string };
  readonly coachName: string;
  readonly nativeSystem: string;
  readonly characterName: string;
  readonly characterNote: string;
  readonly directiveTitle: string;
  readonly directiveDescription: string;
  readonly benchmarkSummary: string;
  readonly realWins: number;
  readonly realLosses: number;
  readonly realPlayoffWins: number;
  readonly realPlayoffLosses: number;
  readonly realPlayoffPointDifferential: number;
  readonly realPlayoffFinish: LeaguePlayoffFinish;
  readonly realChampion: boolean;
  readonly fidelityMarginWins: number;
  readonly realStar: {
    readonly playerId: string;
    readonly displayName: string;
    readonly ppg: number;
    readonly rpg: number;
    readonly apg: number;
  };
}

export interface BuildHistoricalStateInput {
  readonly setup: HistoricalSetupInput;
  readonly catalog: HotSeatHistoricalCatalog;
  readonly rewriteCatalog?: RewriteCatalog;
  readonly runId: string;
  readonly runSeed: Seed;
  readonly nowIso: string;
  /** Defaults to {@link HISTORICAL_CLOCK_YEARS}. */
  readonly clockYears?: number;
}

export function historicalChallengeFromScenario(
  scenario: RewriteScenario,
): HistoricalChallengeDefinition {
  return {
    scenarioId: scenario.id,
    seasonKey: scenario.seasonKey,
    seasonYear: Number(scenario.seasonKey.slice(0, 4)),
    userTeamId: scenario.teamId,
    teamName: scenario.teamName,
    abbreviation: scenario.abbreviation,
    conference: scenario.conference,
    colors: { ...scenario.colors },
    coachName: scenario.coachName,
    nativeSystem: scenario.nativeSystem,
    characterName: scenario.characterName,
    characterNote: scenario.characterNote,
    directiveTitle: scenario.directiveTitle,
    directiveDescription: scenario.directiveDescription,
    benchmarkSummary: scenario.benchmarkSummary,
    realWins: scenario.realWins,
    realLosses: scenario.realLosses,
    realPlayoffWins: scenario.realPlayoffWins,
    realPlayoffLosses: scenario.realPlayoffLosses,
    realPlayoffPointDifferential: scenario.realPlayoffPointDifferential,
    realPlayoffFinish: scenario.realPlayoffFinish,
    realChampion: scenario.realChampion,
    fidelityMarginWins: scenario.fidelityMarginWins,
    realStar: { ...scenario.realStar },
  };
}

export function historicalChallengeOf(
  rewriteCatalog: RewriteCatalog,
  scenarioId: string,
): HistoricalChallengeDefinition | null {
  const scenario = rewriteCatalog.scenarios.find((entry) => entry.id === scenarioId);
  return scenario === undefined ? null : historicalChallengeFromScenario(scenario);
}

/** Display summaries for setup pickers; the challenge definition is the summary. */
export function listHistoricalChallenges(
  rewriteCatalog: RewriteCatalog,
): readonly HistoricalChallengeDefinition[] {
  return rewriteCatalog.scenarios.map(historicalChallengeFromScenario);
}

function truncate(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

/**
 * Owner mandate for a historical run: repeat (or beat) what really
 * happened, expressed in the franchise mandate vocabulary so seat
 * grading and the shared hub can score it unchanged.
 */
export function historicalMandateFor(challenge: HistoricalChallengeDefinition): HotSeatMandate {
  const description = truncate(
    `${challenge.directiveDescription} Real benchmark: ${String(challenge.realWins)}-${String(challenge.realLosses)}, ${challenge.realPlayoffFinish}.`,
    240,
  );
  const label = truncate(challenge.directiveTitle, 96);
  switch (challenge.realPlayoffFinish) {
    case 'champion':
      return {
        kind: 'win-championship',
        label,
        description,
        targetWins: null,
        targetPlayoffs: null,
      };
    case 'finals':
      return {
        kind: 'reach-finals',
        label,
        description,
        targetWins: null,
        targetPlayoffs: null,
      };
    case 'conference-finals':
      return {
        kind: 'reach-conference-finals',
        label,
        description,
        targetWins: null,
        targetPlayoffs: null,
      };
    case 'semifinals':
    case 'first-round':
      return {
        kind: 'win-playoff-series',
        label,
        description,
        targetWins: null,
        targetPlayoffs: null,
        targetSeriesWins: 1,
      };
    case 'missed':
      return {
        kind: 'make-playoffs',
        label,
        description,
        targetWins: null,
        targetPlayoffs: 1,
      };
  }
}

function historicalSeasonFromScenario(scenario: RewriteScenario): HotSeatHistoricalSeason {
  const seasonYear = Number(scenario.seasonKey.slice(0, 4));
  return {
    seasonKey: scenario.seasonKey,
    seasonYear,
    teams: scenario.teams.map((team) => ({
      teamId: team.teamId,
      displayName: team.displayName,
      abbreviation: team.abbreviation,
      conference: team.conference,
      roster: team.roster.map((player): HotSeatHistoricalPlayer => ({
        ...player,
        draftYear: player.isRookie ? seasonYear : null,
        draftPick: null,
        contractYearsRemaining: null,
        contractOption: null,
      })),
    })),
  };
}

function scenarioDefinitionFor(
  challenge: HistoricalChallengeDefinition,
): HotSeatScenarioDefinition {
  // The scenario definition machinery (player building, pick resets) only
  // reads roster moves, contract specs, featured names, and season facts;
  // a historical challenge supplies none of the draft/trade obligations.
  return {
    id: challenge.scenarioId as HotSeatScenarioId,
    title: challenge.directiveTitle,
    premise: challenge.directiveDescription,
    seasonYear: challenge.seasonYear,
    seasonKey: challenge.seasonKey as HotSeatScenarioDefinition['seasonKey'],
    userTeamId: challenge.userTeamId,
    clockYears: 4,
    mandate: historicalMandateFor(challenge),
    goal: {},
    featuredPlayerNames: [challenge.realStar.displayName],
    rosterMoves: [],
    contractSpecs: [],
    pickObligations: [],
    dataNotes: [challenge.benchmarkSummary],
  } as HotSeatScenarioDefinition;
}

function withHistoricalVariant(state: HotSeatState): HotSeatState {
  const candidate = structuredClone(state) as HotSeatState & { variant?: string };
  candidate.variant = 'historical';
  try {
    return hotSeatStateSchema.parse(candidate) as HotSeatState;
  } catch {
    // Pre-variant schemas strip the field; createMyNbaState sets it
    // authoritatively, so an equivalent valid state is the right output.
    return hotSeatStateSchema.parse(structuredClone(state));
  }
}

/**
 * Build a schema-valid Hot Seat/Historical state for one Rewrite era.
 * `catalog` is the shared historical catalog (draft classes, later
 * seasons); `rewriteCatalog` supplies the era's league and benchmark
 * and is required — the twelve historical starts only exist there.
 */
export function buildHistoricalState(input: BuildHistoricalStateInput): HotSeatState {
  const scenarioId = input.setup.scenarioId;
  const scenario = input.rewriteCatalog?.scenarios.find((entry) => entry.id === scenarioId) ?? null;
  if (scenario === null) {
    const known = input.rewriteCatalog?.scenarios.map((entry) => entry.id).join(', ') ?? 'none';
    throw new Error(
      `historical challenge ${scenarioId}: rewrite catalog has no such scenario (available: ${known})`,
    );
  }
  const challenge = historicalChallengeFromScenario(scenario);
  const season = historicalSeasonFromScenario(scenario);
  if (!season.teams.some((team) => team.teamId === challenge.userTeamId)) {
    throw new Error(
      `historical challenge ${challenge.scenarioId}: user team ${challenge.userTeamId} missing from ${challenge.seasonKey}`,
    );
  }
  const definition = scenarioDefinitionFor(challenge);
  const teams: HotSeatInitialTeam[] = season.teams.map((team) => ({
    teamId: team.teamId,
    displayName: team.displayName,
    abbreviation: team.abbreviation,
    conference: team.conference,
  }));
  const players = buildScenarioPlayers(definition, season, input.runSeed);
  const clockYears = input.clockYears ?? HISTORICAL_CLOCK_YEARS;
  const base = createHotSeatState({
    runId: input.runId,
    runSeed: input.runSeed,
    nowIso: input.nowIso,
    seasonYear: challenge.seasonYear,
    userTeamId: challenge.userTeamId,
    // Historical clock is one season; the cast absorbs the state
    // factory's 4|5 input type (the state schema itself accepts 1..5).
    clockYears: clockYears as CreateHotSeatStateInput['clockYears'],
    teams,
    players,
    ownerMandate: historicalMandateFor(challenge),
  });
  void input.catalog;
  const withPicks = applyScenarioPickObligations(base, definition);
  // Variant first: the state schema only accepts a scenario id on a
  // non-hot-seat clock-valid variant, so attach scenarioId afterwards.
  return withHeaderScenarioId(withHistoricalVariant(withPicks), challenge.scenarioId);
}

/** Alias matching the `createMyNbaState` delegate naming. */
export const createMyNbaHistoricalState = buildHistoricalState;

export function isHistoricalState(state: HotSeatState): boolean {
  return (state as HotSeatState & { variant?: string }).variant === 'historical';
}

const PLAYOFF_FINISH_RANK: Readonly<Record<LeaguePlayoffFinish, number>> = {
  missed: 0,
  'first-round': 1,
  semifinals: 2,
  'conference-finals': 3,
  finals: 4,
  champion: 5,
};

export const HISTORICAL_PLAYOFF_FINISH_LABELS: Readonly<Record<LeaguePlayoffFinish, string>> = {
  missed: 'Missed playoffs',
  'first-round': 'First round',
  semifinals: 'Conference semifinals',
  'conference-finals': 'Conference finals',
  finals: 'NBA Finals',
  champion: 'Champion',
};

export type HistoricalFidelityGrade = 'fell-short' | 'matched' | 'rewrote';

export interface HistoricalResultRow {
  readonly label: string;
  readonly real: string;
  readonly sim: string;
  readonly highlight: boolean;
}

export interface HistoricalResult {
  readonly grade: HistoricalFidelityGrade;
  readonly directiveMet: boolean;
  readonly champion: boolean;
  readonly wins: number;
  readonly losses: number;
  readonly realWins: number;
  readonly realLosses: number;
  readonly playoffFinish: LeaguePlayoffFinish;
  readonly playoffWins: number;
  readonly playoffLosses: number;
  readonly realPlayoffFinish: LeaguePlayoffFinish;
  readonly realPlayoffWins: number;
  readonly realPlayoffLosses: number;
  readonly playoffPointDifferential: number;
  readonly realPlayoffPointDifferential: number;
  readonly starSimLine: string;
  readonly starRealLine: string;
  readonly explanation: string;
  readonly rows: readonly HistoricalResultRow[];
}

function signed(value: number): string {
  return value > 0 ? `+${String(value)}` : String(value);
}

function perGameLine(totals: {
  readonly gamesPlayed: number;
  readonly points: number;
  readonly rebounds: number;
  readonly assists: number;
}): string {
  if (totals.gamesPlayed === 0) return 'No games yet';
  const games = totals.gamesPlayed;
  return `${(totals.points / games).toFixed(1)} PPG · ${(totals.rebounds / games).toFixed(1)} RPG · ${(totals.assists / games).toFixed(1)} APG`;
}

/**
 * Real-vs-Sim grade for a historical run, from the franchise state's own
 * recorded facts (season archive once archived, otherwise the live
 * standings/playoffs/player stats). Mirrors the retired Rewrite fidelity
 * rules against the challenge benchmark.
 */
export function historicalResultFor(
  state: HotSeatState,
  challenge: HistoricalChallengeDefinition,
): HistoricalResult {
  const archive = state.history[0] ?? null;
  const standings = computeHotSeatStandings(state);
  const userRow =
    archive?.standings.find((row) => row.teamId === state.userTeamId) ??
    [...standings.east, ...standings.west].find((row) => row.teamId === state.userTeamId) ??
    null;
  const wins = archive?.userRegularWins ?? userRow?.wins ?? 0;
  const losses = archive?.userRegularLosses ?? userRow?.losses ?? 0;
  const playoffs = archive?.playoffs ?? state.playoffs;
  const championTeamId = playoffs?.championTeamId ?? null;
  const champion = championTeamId === state.userTeamId;
  const playoffFinish: LeaguePlayoffFinish = champion
    ? 'champion'
    : (archive?.userPlayoffFinish ?? playoffs?.userFinish ?? 'missed');

  let playoffWins = 0;
  let playoffLosses = 0;
  let playoffPointDifferential = 0;
  for (const series of playoffs?.series ?? []) {
    for (const game of series.games) {
      const isHome = game.homeTeamId === state.userTeamId;
      const userPoints = isHome ? game.homePoints : game.awayPoints;
      const opponentPoints = isHome ? game.awayPoints : game.homePoints;
      playoffPointDifferential += userPoints - opponentPoints;
      if (userPoints > opponentPoints) playoffWins += 1;
      else playoffLosses += 1;
    }
  }

  const finishRank = PLAYOFF_FINISH_RANK[playoffFinish];
  const realFinishRank = PLAYOFF_FINISH_RANK[challenge.realPlayoffFinish];
  const bothChampion = champion && challenge.realChampion;
  const rewrote =
    wins > challenge.realWins ||
    finishRank > realFinishRank ||
    (bothChampion &&
      (playoffWins > challenge.realPlayoffWins ||
        (playoffWins === challenge.realPlayoffWins &&
          playoffPointDifferential > challenge.realPlayoffPointDifferential)));
  const matched =
    !rewrote &&
    (playoffFinish === challenge.realPlayoffFinish ||
      Math.abs(wins - challenge.realWins) <= challenge.fidelityMarginWins);
  const grade: HistoricalFidelityGrade = rewrote ? 'rewrote' : matched ? 'matched' : 'fell-short';
  const directiveMet = challenge.realChampion
    ? champion
    : champion || wins > challenge.realWins || finishRank > realFinishRank;

  const starTotals = state.season.playerStats.find(
    (row) => row.playerId === challenge.realStar.playerId,
  );
  const starSimLine = starTotals === undefined ? 'No games yet' : perGameLine(starTotals);
  const starRealLine = `${challenge.realStar.ppg.toFixed(1)} PPG · ${challenge.realStar.rpg.toFixed(1)} RPG · ${challenge.realStar.apg.toFixed(1)} APG`;
  const finishLabel = HISTORICAL_PLAYOFF_FINISH_LABELS[playoffFinish].toLowerCase();
  const realFinishLabel =
    HISTORICAL_PLAYOFF_FINISH_LABELS[challenge.realPlayoffFinish].toLowerCase();
  const explanation =
    grade === 'rewrote'
      ? `${String(wins)}-${String(losses)} with a ${finishLabel} finish beats the real ${String(challenge.realWins)}-${String(challenge.realLosses)} (${realFinishLabel}). History rewritten.`
      : grade === 'matched'
        ? `${String(wins)}-${String(losses)} with a ${finishLabel} finish tracks the real ${String(challenge.realWins)}-${String(challenge.realLosses)} (${realFinishLabel}). History matched.`
        : `${String(wins)}-${String(losses)} with a ${finishLabel} finish falls short of the real ${String(challenge.realWins)}-${String(challenge.realLosses)} (${realFinishLabel}).`;

  const row = (
    label: string,
    real: string,
    sim: string,
    highlight: boolean,
  ): HistoricalResultRow => ({
    label,
    real,
    sim,
    highlight,
  });

  return {
    grade,
    directiveMet,
    champion,
    wins,
    losses,
    realWins: challenge.realWins,
    realLosses: challenge.realLosses,
    playoffFinish,
    playoffWins,
    playoffLosses,
    realPlayoffFinish: challenge.realPlayoffFinish,
    realPlayoffWins: challenge.realPlayoffWins,
    realPlayoffLosses: challenge.realPlayoffLosses,
    playoffPointDifferential,
    realPlayoffPointDifferential: challenge.realPlayoffPointDifferential,
    starSimLine,
    starRealLine,
    explanation,
    rows: [
      row(
        'Record',
        `${String(challenge.realWins)}-${String(challenge.realLosses)}`,
        `${String(wins)}-${String(losses)}`,
        wins !== challenge.realWins,
      ),
      row(
        'Playoff Finish',
        HISTORICAL_PLAYOFF_FINISH_LABELS[challenge.realPlayoffFinish],
        HISTORICAL_PLAYOFF_FINISH_LABELS[playoffFinish],
        finishRank !== realFinishRank,
      ),
      row(
        'Playoff Record',
        `${String(challenge.realPlayoffWins)}-${String(challenge.realPlayoffLosses)}`,
        `${String(playoffWins)}-${String(playoffLosses)}`,
        playoffWins !== challenge.realPlayoffWins,
      ),
      row(
        'Playoff Point Differential',
        signed(challenge.realPlayoffPointDifferential),
        signed(playoffPointDifferential),
        playoffPointDifferential !== challenge.realPlayoffPointDifferential,
      ),
      row(challenge.realStar.displayName, starRealLine, starSimLine, starSimLine !== starRealLine),
    ],
  };
}
