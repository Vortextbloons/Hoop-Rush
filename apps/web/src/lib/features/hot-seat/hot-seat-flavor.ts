import type { FranchiseId, HotSeatPlayer, HotSeatState } from '@hoop-rush/data-contracts';
import { buildHotSeatSeasonRecordBook, hotSeatRegularStatsRows } from '@hoop-rush/engine';
import { formatHeightLabel } from '#lib/components/basketball/player-hero.ts';
import {
  buildPlayerProfileReferences,
  type PlayerProfileReference,
  type PlayerProfileReferences,
  type ProfileSample,
} from '#lib/players/player-profile-references.ts';
import { archetypeOf, defaultSlotForPositions } from '#lib/players/player-profile-archetypes.ts';
import {
  HABIT_RULES,
  MAX_STRENGTHS,
  MAX_WEAKNESSES,
  STRENGTH_RULES,
  WEAKNESS_RULES,
  allTraitsOf,
  summaryOf,
  traitsOf,
  type TraitContext,
} from '#lib/players/player-profile-traits.ts';
import { formatMoneyForScenario, motivationLabel } from './hot-seat-presentation.js';

/**
 * Derived "tells" for the Franchise Universe: archetype, trait chips, role
 * and contract notes, team identity, standings math, and record-book lines.
 * Every line is a threshold over data already recorded on the save
 * (ratings, tendencies, stats, contracts, health, games) — nothing is
 * invented, and players/rivals degrade to nulls instead of guesses.
 */

export interface PlayerFlavorTrait {
  readonly label: string;
  readonly tone: 'good' | 'bad';
}

export interface PlayerIdentityFlavor {
  readonly originLabel: string;
  readonly bodyTypeLabel: string;
  readonly traits: readonly string[];
  readonly swingSkill: string;
  readonly workEthicTier: string;
  readonly characterTier: string;
  readonly injuryHistoryNote: string;
}

export interface HotSeatPlayerFlavor {
  readonly archetype: string;
  readonly archetypeIsIdentity: boolean;
  readonly summary: string;
  readonly chips: readonly PlayerFlavorTrait[];
  readonly topTrait: string | null;
  readonly roleTell: string | null;
  readonly optionTell: string | null;
  readonly contractTells: readonly string[];
  readonly contractTell: string | null;
  readonly moodTell: string | null;
  readonly developmentTell: string | null;
  readonly physicalTell: string | null;
  readonly historicalMpgTell: string | null;
  readonly motivationTell: string | null;
  readonly latestInjuryTell: string | null;
  readonly rosterSlotTell: string | null;
  readonly identity: PlayerIdentityFlavor | null;
}

const TRAIT_LABELS: Readonly<Record<string, string>> = {
  'gym-rat': 'Gym rat',
  'film-junkie': 'Film junkie',
  'late-bloomer': 'Late bloomer',
  'early-bloomer': 'Early bloomer',
  'coach-favorite': 'Coach favorite',
  'locker-room-glue': 'Locker-room glue',
  'alpha-mentality': 'Alpha mentality',
  'needs-structure': 'Needs structure',
  'hot-head': 'Hot head',
  'two-way-motor': 'Two-way motor',
  'playoff-riser': 'Playoff riser',
  streaky: 'Streaky',
  raw: 'Raw',
  polished: 'Polished',
  'iron-man': 'Iron man',
};

function capitalize(value: string): string {
  return value.length === 0 ? value : `${value[0]?.toUpperCase()}${value.slice(1)}`;
}

function ordinal(rank: number): string {
  const rem100 = rank % 100;
  if (rem100 >= 11 && rem100 <= 13) return `${String(rank)}th`;
  switch (rank % 10) {
    case 1:
      return `${String(rank)}st`;
    case 2:
      return `${String(rank)}nd`;
    case 3:
      return `${String(rank)}rd`;
    default:
      return `${String(rank)}th`;
  }
}

export function leagueSamplesOf(
  state: Pick<HotSeatState, 'players' | 'freeAgentPlayers'>,
): ProfileSample[] {
  return [...state.players, ...(state.freeAgentPlayers ?? [])].map((player) => ({
    positions: player.positions.playable,
    playerId: player.playerId,
    heightInches: player.heightInches,
    ratings: player.detailedRatings,
    tendencies: player.tendencies,
  }));
}

/** Slot-group percentile references over the live league (same builder the source catalogs use). */
export function leagueReferencesOf(
  state: Pick<HotSeatState, 'players' | 'freeAgentPlayers'>,
): PlayerProfileReferences {
  return buildPlayerProfileReferences(leagueSamplesOf(state));
}

interface FlavorContext {
  readonly references: PlayerProfileReferences;
  readonly scenarioId: string | undefined;
  readonly userTeamId: string;
  readonly payrollByTeamId: ReadonlyMap<string, number>;
  readonly usageRankByPlayerId: ReadonlyMap<string, number>;
  readonly projectionByPlayerId: ReadonlyMap<
    string,
    { readonly starter: boolean; readonly projectedMinutes: number }
  >;
  readonly motivationByPlayerId: ReadonlyMap<string, string>;
  readonly latestInjuryByPlayerId: ReadonlyMap<string, string>;
  readonly completedRegularSlots: number;
}

function buildFlavorContext(
  state: HotSeatState,
  references: PlayerProfileReferences,
  projectionByPlayerId: FlavorContext['projectionByPlayerId'],
): FlavorContext {
  const payrollByTeamId = new Map<string, number>();
  const playersByTeam = new Map<string, HotSeatPlayer[]>();
  for (const player of state.players) {
    payrollByTeamId.set(
      player.teamId,
      (payrollByTeamId.get(player.teamId) ?? 0) + player.contract.salaryDollars,
    );
    const mates = playersByTeam.get(player.teamId) ?? [];
    mates.push(player);
    playersByTeam.set(player.teamId, mates);
  }
  const usageRankByPlayerId = new Map<string, number>();
  for (const mates of playersByTeam.values()) {
    [...mates]
      .sort(
        (left, right) =>
          right.tendencies.usageRate - left.tendencies.usageRate ||
          left.playerId.localeCompare(right.playerId),
      )
      .forEach((player, index) => usageRankByPlayerId.set(player.playerId, index));
  }
  const motivationByPlayerId = new Map<string, string>();
  for (const fa of state.offseason?.freeAgents ?? []) {
    motivationByPlayerId.set(fa.player.playerId, motivationLabel(fa.motivation));
  }
  const latestInjuryByPlayerId = new Map<string, string>();
  for (const event of state.injuryEvents) {
    latestInjuryByPlayerId.set(
      event.playerId,
      event.seasonKey === state.seasonKey
        ? event.injuryLabel
        : `${event.injuryLabel} (${event.seasonKey})`,
    );
  }
  return {
    references,
    scenarioId: state.header.scenarioId,
    userTeamId: state.userTeamId,
    payrollByTeamId,
    usageRankByPlayerId,
    projectionByPlayerId,
    motivationByPlayerId,
    latestInjuryByPlayerId,
    completedRegularSlots: state.season.completedRegularSlots,
  };
}

function roleTellOf(player: HotSeatPlayer, context: FlavorContext): string | null {
  if (player.teamId !== context.userTeamId) return null;
  const projection = context.projectionByPlayerId.get(player.playerId);
  if (projection === undefined) return null;
  const minutes = Math.round(projection.projectedMinutes);
  if (projection.starter) return `Starter · ${String(minutes)} projected min`;
  if (minutes >= 24) return `Key reserve · ${String(minutes)} projected min`;
  if (minutes >= 14) return `Rotation · ${String(minutes)} projected min`;
  if (minutes > 0) return `Deep bench · ${String(minutes)} projected min`;
  return 'Out of rotation';
}

function optionTellOf(player: HotSeatPlayer, context: FlavorContext): string | null {
  const rank = context.usageRankByPlayerId.get(player.playerId);
  if (rank === undefined) return null;
  const usage = player.tendencies.usageRate;
  if (rank === 0 && usage >= 25) return '#1 option';
  if (rank === 1 && usage >= 23) return 'No. 2 option';
  return null;
}

function contractTellsOf(player: HotSeatPlayer, context: FlavorContext): string[] {
  const contract = player.contract;
  const tells: string[] = [];
  if (contract.rookieScale && contract.rookieScalePick !== undefined) {
    tells.push(
      `#${String(contract.rookieScalePick)} pick${player.draftYear !== null ? `, ${String(player.draftYear)}` : ''} · rookie scale`,
    );
  }
  const schedule = contract.salaryScheduleDollars;
  if (!contract.rookieScale && contract.yearsRemaining === 1 && contract.salaryDollars > 0) {
    tells.push(
      `Prove-it year · ${formatMoneyForScenario(contract.salaryDollars, context.scenarioId)} expiring`,
    );
  }
  if (
    schedule !== undefined &&
    schedule.length >= 2 &&
    (schedule[1] ?? 0) > contract.salaryDollars
  ) {
    tells.push(
      `Raise to ${formatMoneyForScenario(schedule[1] ?? 0, context.scenarioId)} next season`,
    );
  }
  if (contract.noTradeClause === true) tells.push('No-trade clause');
  const payroll = context.payrollByTeamId.get(player.teamId) ?? 0;
  if (payroll > 0 && contract.salaryDollars / payroll >= 0.18) {
    tells.push(`${String(Math.round((contract.salaryDollars / payroll) * 100))}% of payroll`);
  }
  return tells.slice(0, 3);
}

function moodTellOf(player: HotSeatPlayer, context: FlavorContext): string | null {
  if (player.teamId !== context.userTeamId) return null;
  if (player.starPatience >= 65) return null;
  return player.starPatience >= 45 ? 'Restless' : 'Losing patience';
}

function developmentTellOf(player: HotSeatPlayer): string | null {
  const history = player.developmentHistory ?? [];
  const last = history.at(-1);
  if (last === undefined) return null;
  const currentOverall = Math.round(player.summaryRatings.overallRating);
  const delta = currentOverall - Math.round(last.overall);
  if (delta > 0) return `+${String(delta)} last summer`;
  if (delta === 0) return 'Held steady last summer';
  const priorDeltas: number[] = [];
  for (let index = 1; index < history.length; index += 1) {
    const entry = history[index];
    const previous = history[index - 1];
    if (entry !== undefined && previous !== undefined) {
      priorDeltas.push(Math.round(entry.overall) - Math.round(previous.overall));
    }
  }
  const firstDrop = priorDeltas.every((value) => value >= 0);
  return `−${String(Math.abs(delta))} last summer${firstDrop ? ' · first drop' : ''}`;
}

function physicalTellOf(player: HotSeatPlayer): string | null {
  const identity = player.identity;
  if (identity !== undefined && identity.wingspanInches !== null && player.heightInches !== null) {
    if (identity.wingspanInches - player.heightInches >= 3) {
      return `${formatHeightLabel(identity.wingspanInches)} wingspan — plays big`;
    }
  }
  const primary = player.positions.primary;
  if (
    (primary === 'PG' || primary === 'SG') &&
    player.heightInches !== null &&
    player.heightInches >= 79
  ) {
    return `Oversized guard at ${formatHeightLabel(player.heightInches)}`;
  }
  if (primary === 'C' && player.heightInches !== null && player.heightInches <= 80) {
    return `Small-ball five at ${formatHeightLabel(player.heightInches)}`;
  }
  return null;
}

function rosterSlotTellOf(player: HotSeatPlayer, context: FlavorContext): string | null {
  if (player.rosterSlot === 'two-way') return 'Two-Way';
  if (player.rosterSlot === 'ten-day') {
    if (player.tenDayExpiresAtSlot !== null && player.tenDayExpiresAtSlot !== undefined) {
      const remaining = Math.max(0, player.tenDayExpiresAtSlot - context.completedRegularSlots);
      return `10-Day · ${String(remaining)}G left`;
    }
    return '10-Day';
  }
  return null;
}

export function playerFlavorOf(player: HotSeatPlayer, context: FlavorContext): HotSeatPlayerFlavor {
  const slot = defaultSlotForPositions(player.positions.playable, player.heightInches);
  const reference: PlayerProfileReference | null = context.references.forSlot(slot);
  const traitContext: TraitContext = {
    ratings: player.detailedRatings,
    tendencies: player.tendencies,
    rating: (key) => reference?.rating(key, player.detailedRatings[key]) ?? 0,
    tendency: (key) => reference?.tendency(key, player.tendencies[key]) ?? 0,
  };
  const strengths = traitsOf(STRENGTH_RULES, traitContext, MAX_STRENGTHS, false);
  const weaknesses = traitsOf(WEAKNESS_RULES, traitContext, MAX_WEAKNESSES, true);
  const habits = traitsOf(HABIT_RULES, traitContext, 1, false);
  const identityArchetype = player.identity?.archetypeDetail;
  const archetype =
    identityArchetype ??
    archetypeOf(
      allTraitsOf(STRENGTH_RULES, traitContext),
      allTraitsOf(WEAKNESS_RULES, traitContext),
      player.positions.playable,
      player.tendencies,
      traitContext,
      slot,
      player.heightInches,
    );
  const chips: PlayerFlavorTrait[] = [
    ...strengths.slice(0, 2).map((trait) => ({ label: trait.label, tone: 'good' as const })),
    ...(weaknesses[0] !== undefined ? [{ label: weaknesses[0].label, tone: 'bad' as const }] : []),
  ];
  const topTrait = strengths[0]?.label ?? habits[0]?.label ?? null;
  const contractTells = contractTellsOf(player, context);
  const identity = player.identity;
  return {
    archetype,
    archetypeIsIdentity: identityArchetype !== undefined,
    summary: summaryOf(strengths, weaknesses),
    chips,
    topTrait,
    roleTell: roleTellOf(player, context),
    optionTell: optionTellOf(player, context),
    contractTells,
    contractTell: contractTells[0] ?? null,
    moodTell: moodTellOf(player, context),
    developmentTell: developmentTellOf(player),
    physicalTell: physicalTellOf(player),
    historicalMpgTell:
      identity === undefined && player.draftYear !== null && player.stamina.historicalMpg >= 28
        ? `${String(Math.round(player.stamina.historicalMpg))} MPG workhorse in source season`
        : null,
    motivationTell: context.motivationByPlayerId.get(player.playerId) ?? null,
    latestInjuryTell: context.latestInjuryByPlayerId.get(player.playerId) ?? null,
    rosterSlotTell: rosterSlotTellOf(player, context),
    identity:
      identity === undefined
        ? null
        : {
            originLabel: identity.originLabel,
            bodyTypeLabel: capitalize(identity.bodyType),
            traits: identity.traits.slice(0, 2).map((trait) => TRAIT_LABELS[trait] ?? trait),
            swingSkill: identity.swingSkill,
            workEthicTier: capitalize(identity.workEthicTier),
            characterTier: capitalize(identity.characterTier),
            injuryHistoryNote: identity.injuryHistoryNote,
          },
  };
}

/**
 * Flavor for every rostered player in one pass. Callers build this once per
 * save state (`$derived`) and share the map across rows, profile, and trade.
 */
export function flavorMapOf(
  state: HotSeatState,
  projectionByPlayerId: FlavorContext['projectionByPlayerId'] = new Map(),
  references: PlayerProfileReferences = leagueReferencesOf(state),
): Map<string, HotSeatPlayerFlavor> {
  const context = buildFlavorContext(state, references, projectionByPlayerId);
  const map = new Map<string, HotSeatPlayerFlavor>();
  for (const player of state.players) map.set(player.playerId, playerFlavorOf(player, context));
  return map;
}

/** Single-player flavor for detail surfaces that already hold one player's projection. */
export function playerFlavorForState(
  state: HotSeatState,
  player: HotSeatPlayer,
  projectionByPlayerId: FlavorContext['projectionByPlayerId'] = new Map(),
): HotSeatPlayerFlavor {
  const context = buildFlavorContext(state, leagueReferencesOf(state), projectionByPlayerId);
  return playerFlavorOf(player, context);
}

/* ------------------------------------------------------------------ */
/* Team identity                                                       */
/* ------------------------------------------------------------------ */

export interface TeamFlavor {
  readonly identityLine: string | null;
  readonly constructionLine: string | null;
}

interface TeamRateLine {
  readonly teamId: string;
  readonly games: number;
  readonly pace: number;
  readonly threeRate: number;
  readonly ftRate: number;
  readonly tovRate: number;
  readonly rebPerGame: number;
  readonly offRebPerGame: number;
  readonly astPerGame: number;
  readonly ptsPerGame: number;
  readonly allowedPerGame: number;
}

function teamRateLinesOf(state: HotSeatState): TeamRateLine[] {
  const totals = new Map<
    string,
    {
      fga: number;
      fta: number;
      tpa: number;
      tov: number;
      points: number;
      rebounds: number;
      offReb: number;
      assists: number;
    }
  >();
  for (const row of hotSeatRegularStatsRows(state)) {
    const line = totals.get(row.teamId) ?? {
      fga: 0,
      fta: 0,
      tpa: 0,
      tov: 0,
      points: 0,
      rebounds: 0,
      offReb: 0,
      assists: 0,
    };
    line.fga += row.fga;
    line.fta += row.fta;
    line.tpa += row.tpa;
    line.tov += row.turnovers;
    line.points += row.points;
    line.rebounds += row.rebounds;
    line.offReb += row.offRebounds;
    line.assists += row.assists;
    totals.set(row.teamId, line);
  }
  const gamesByTeam = new Map<string, number>();
  const allowedByTeam = new Map<string, number>();
  for (const game of state.season.games) {
    if (game.phase !== 'regular') continue;
    gamesByTeam.set(game.homeTeamId, (gamesByTeam.get(game.homeTeamId) ?? 0) + 1);
    gamesByTeam.set(game.awayTeamId, (gamesByTeam.get(game.awayTeamId) ?? 0) + 1);
    allowedByTeam.set(game.homeTeamId, (allowedByTeam.get(game.homeTeamId) ?? 0) + game.awayPoints);
    allowedByTeam.set(game.awayTeamId, (allowedByTeam.get(game.awayTeamId) ?? 0) + game.homePoints);
  }
  const lines: TeamRateLine[] = [];
  for (const team of state.teams) {
    const totalsLine = totals.get(team.teamId);
    const games = gamesByTeam.get(team.teamId) ?? 0;
    if (totalsLine === undefined || games <= 0) continue;
    const possessions = totalsLine.fga + 0.44 * totalsLine.fta + totalsLine.tov;
    lines.push({
      teamId: team.teamId,
      games,
      pace: possessions / games,
      threeRate: totalsLine.fga > 0 ? totalsLine.tpa / totalsLine.fga : 0,
      ftRate: totalsLine.fga > 0 ? totalsLine.fta / totalsLine.fga : 0,
      tovRate: possessions > 0 ? totalsLine.tov / possessions : 0,
      rebPerGame: totalsLine.rebounds / games,
      offRebPerGame: totalsLine.offReb / games,
      astPerGame: totalsLine.assists / games,
      ptsPerGame: totalsLine.points / games,
      allowedPerGame: (allowedByTeam.get(team.teamId) ?? 0) / games,
    });
  }
  return lines;
}

function rankOf(
  lines: readonly TeamRateLine[],
  teamId: string,
  key: keyof TeamRateLine,
  descending = true,
): number {
  const sorted = [...lines].sort((left, right) => {
    const a = Number(left[key]);
    const b = Number(right[key]);
    return (descending ? b - a : a - b) || left.teamId.localeCompare(right.teamId);
  });
  return sorted.findIndex((line) => line.teamId === teamId) + 1;
}

export function teamFlavorOf(state: HotSeatState, teamId: string): TeamFlavor {
  const lines = teamRateLinesOf(state);
  const leagueSize = lines.length;
  const mine = lines.find((line) => line.teamId === teamId);
  let identityLine: string | null = null;
  if (mine !== undefined && leagueSize >= 8 && mine.games >= 10) {
    const mid = (leagueSize + 1) / 2;
    const candidates: { readonly text: string; readonly extremity: number }[] = [];
    const consider = (rank: number, text: string): void => {
      candidates.push({ text, extremity: Math.abs(rank - mid) });
    };
    const paceRank = rankOf(lines, teamId, 'pace');
    if (paceRank <= 3) {
      consider(
        paceRank,
        paceRank === 1
          ? 'Fastest tempo in the league'
          : `${ordinal(paceRank)} in pace (${mine.pace.toFixed(1)} poss/g)`,
      );
    } else if (paceRank > leagueSize - 3) {
      consider(
        paceRank,
        paceRank === leagueSize
          ? 'Slowest, most deliberate pace in the league'
          : `${ordinal(paceRank)} in pace (${mine.pace.toFixed(1)} poss/g)`,
      );
    }
    const threeRank = rankOf(lines, teamId, 'threeRate');
    if (threeRank <= 3)
      consider(threeRank, `Lives behind the arc — ${ordinal(threeRank)} in 3-point rate`);
    const ftRank = rankOf(lines, teamId, 'ftRate');
    if (ftRank <= 3) consider(ftRank, `Lives at the line — ${ordinal(ftRank)} in free-throw rate`);
    const tovRank = rankOf(lines, teamId, 'tovRate');
    if (tovRank <= 3)
      consider(tovRank, `Loose with the ball — ${ordinal(tovRank)} in turnover rate`);
    const rebRank = rankOf(lines, teamId, 'rebPerGame');
    if (rebRank <= 3) consider(rebRank, `Crashes the glass — ${ordinal(rebRank)} in rebounds/g`);
    const offRebRank = rankOf(lines, teamId, 'offRebPerGame');
    if (offRebRank <= 3)
      consider(offRebRank, `Hunts second chances — ${ordinal(offRebRank)} in offensive rebounds/g`);
    const astRank = rankOf(lines, teamId, 'astPerGame');
    if (astRank <= 3) consider(astRank, `Shares the ball — ${ordinal(astRank)} in assists/g`);
    const ptsRank = rankOf(lines, teamId, 'ptsPerGame');
    if (ptsRank <= 3) consider(ptsRank, `Bucket-getters — ${ordinal(ptsRank)} in scoring/g`);
    const defRank = rankOf(lines, teamId, 'allowedPerGame', false);
    if (defRank <= 3) {
      consider(
        defRank,
        `Stingy defense — allows ${mine.allowedPerGame.toFixed(1)}/g (${ordinal(defRank)} fewest)`,
      );
    }
    candidates.sort((left, right) => right.extremity - left.extremity);
    identityLine =
      candidates
        .slice(0, 2)
        .map((entry) => entry.text)
        .join(' · ') || null;
  }

  const construction: string[] = [];
  const frozen = state.frozenFirstRoundPicks
    .filter((pick) => pick.originalTeamId === teamId)
    .sort((left, right) => left.draftYear - right.draftYear)[0];
  if (frozen !== undefined) {
    construction.push(`Frozen '${String(frozen.draftYear).slice(2)} first (2nd-apron penalty)`);
  }
  const ownedFirsts = state.draftAssets.filter(
    (asset) =>
      asset.ownerTeamId === teamId &&
      asset.kind === 'pick' &&
      asset.round === 1 &&
      asset.draftYear > state.seasonYear &&
      asset.draftYear <= state.seasonYear + 3,
  ).length;
  if (ownedFirsts >= 2) {
    construction.push(`Owns ${String(ownedFirsts)} first-round picks in the next 3 years`);
  }
  const roster = state.players.filter((player) => player.teamId === teamId);
  const coreAges = [...roster]
    .sort(
      (left, right) =>
        right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
        left.playerId.localeCompare(right.playerId),
    )
    .slice(0, 8)
    .map((player) => player.age);
  if (coreAges.length >= 5) {
    const averageAge = coreAges.reduce((sum, age) => sum + age, 0) / coreAges.length;
    const leagueCoreAges = state.teams
      .map((team) => {
        const ages = state.players
          .filter((player) => player.teamId === team.teamId)
          .sort(
            (left, right) =>
              right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
              left.playerId.localeCompare(right.playerId),
          )
          .slice(0, 8)
          .map((player) => player.age);
        return ages.length === 0
          ? null
          : { teamId: team.teamId, average: ages.reduce((a, b) => a + b, 0) / ages.length };
      })
      .filter((value): value is { teamId: FranchiseId; average: number } => value !== null)
      .sort(
        (left, right) => right.average - left.average || left.teamId.localeCompare(right.teamId),
      );
    const oldestRank = leagueCoreAges.findIndex((entry) => entry.teamId === teamId) + 1;
    if (oldestRank === 1 && leagueCoreAges.length >= 8) {
      construction.push(`Oldest core in the league (avg ${averageAge.toFixed(1)})`);
    } else if (oldestRank === leagueCoreAges.length && leagueCoreAges.length >= 8) {
      construction.push(`Youngest core in the league (avg ${averageAge.toFixed(1)})`);
    }
  }
  const centerCount = roster.filter((player) => player.positions.primary === 'C').length;
  if (centerCount >= 3) construction.push(`${String(centerCount)} true centers`);
  const pgCount = roster.filter((player) => player.positions.primary === 'PG').length;
  if (roster.length > 0 && pgCount === 0) construction.push('No true point guard');
  else if (roster.length > 0 && pgCount <= 1) construction.push('Thin at point guard');

  return { identityLine, constructionLine: construction.slice(0, 2).join(' · ') || null };
}

/* ------------------------------------------------------------------ */
/* Standings math                                                      */
/* ------------------------------------------------------------------ */

export interface StandingsMathRow {
  readonly teamId: string;
  readonly wins: number;
  readonly losses: number;
  readonly gamesPlayed: number;
  readonly seed: number;
  readonly abbreviation: string;
}

export function standingsTellOf(
  rows: readonly StandingsMathRow[],
  teamId: string,
  playoffTeams = 6,
): string | null {
  const sorted = [...rows].sort((left, right) => left.seed - right.seed);
  const mine = sorted.find((row) => row.teamId === teamId);
  if (mine === undefined || mine.gamesPlayed <= 0) return null;
  const remaining = Math.max(0, 82 - mine.gamesPlayed);
  const cutoff = sorted.find((row) => row.seed === playoffTeams);
  const chaser = sorted.find((row) => row.seed === playoffTeams + 1);
  if (mine.seed <= playoffTeams && chaser !== undefined) {
    const chaserRemaining = Math.max(0, 82 - chaser.gamesPlayed);
    if (mine.wins > chaser.wins + chaserRemaining) {
      return `Clinched a top-${String(playoffTeams)} seed`;
    }
  }
  if (mine.seed > playoffTeams && cutoff !== undefined) {
    if (mine.wins + remaining < cutoff.wins) {
      return `Top-${String(playoffTeams)} seed out of reach`;
    }
    if (remaining > 0) {
      const gap = (cutoff.wins - mine.wins + (mine.losses - cutoff.losses)) / 2;
      // Rounded win-pct seeding can place a team below the cutoff on
      // tiebreaks while the GB math is already level or negative; a
      // negative "GB" line would contradict the standings, so fall
      // through to the pace tell instead.
      if (gap > 0) return `${gap.toFixed(1)} GB of the ${ordinal(playoffTeams)} seed`;
    }
  }
  if (mine.gamesPlayed >= 20 && remaining > 0) {
    return `${String(Math.round((mine.wins / mine.gamesPlayed) * 82))}-win pace`;
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Season record-book one-liners (franchise perspective)               */
/* ------------------------------------------------------------------ */

export interface RecordBookLine {
  readonly label: string;
  readonly text: string;
}

export function recordBookLinesOf(state: HotSeatState): RecordBookLine[] {
  if (state.season.games.length === 0) return [];
  const book = buildHotSeatSeasonRecordBook(state);
  const lines: RecordBookLine[] = [];
  const overtimeSuffix = (periods: number): string =>
    periods <= 0 ? '' : periods === 1 ? ' · OT' : ` · ${String(periods)}OT`;
  if (book.biggestComeback !== null) {
    const game = book.biggestComeback;
    lines.push({
      label: 'Biggest comeback',
      text: `Down ${String(game.value)} vs ${game.opponentAbbreviation} — won ${String(game.userPoints)}–${String(game.opponentPoints)}${overtimeSuffix(game.overtimePeriods)}`,
    });
  }
  if (book.largestBlowout !== null) {
    const game = book.largestBlowout;
    lines.push({
      label: 'Largest blowout',
      text: `Won by ${String(game.value)} vs ${game.opponentAbbreviation} (${String(game.userPoints)}–${String(game.opponentPoints)})`,
    });
  }
  if (book.longestWinStreak !== null && book.longestWinStreak.value >= 3) {
    lines.push({
      label: 'Longest win streak',
      text: `${String(book.longestWinStreak.value)} straight wins`,
    });
  }
  if (book.mostPoints !== null) {
    const game = book.mostPoints;
    lines.push({
      label: 'Most points',
      text: `${String(game.value)} vs ${game.opponentAbbreviation} (${String(game.userPoints)}–${String(game.opponentPoints)}${overtimeSuffix(game.overtimePeriods)})`,
    });
  }
  if (book.fewestPointsAllowed !== null && lines.length < 4) {
    const game = book.fewestPointsAllowed;
    lines.push({
      label: 'Fewest allowed',
      text: `${String(game.value)} pts vs ${game.opponentAbbreviation}`,
    });
  }
  return lines.slice(0, 4);
}
