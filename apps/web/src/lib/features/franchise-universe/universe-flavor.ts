import type { FranchiseId, UniversePlayer, UniversePlayerSeasonStats, UniverseState } from '@hoop-rush/data-contracts';
import { universeRegularStatsRows } from '@hoop-rush/engine';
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
import { formatMoneyForScenario, motivationLabel } from './universe-presentation.js';
import { ordinal } from '#lib/format.js';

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

export interface UniversePlayerFlavor {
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
  /** Compact delta form (`+2`, `−1`, `Steady`) for crowded table meta lines. */
  readonly developmentTellShort: string | null;
  /** Multi-summer slope (`Climbing arc · +4 over 3 summers`) over the last three recorded steps. */
  readonly arcTell: string | null;
  /** Untapped ceiling from the persisted potential (`+7 to potential`). */
  readonly potentialTell: string | null;
  /** Has not missed a game in a season old enough to mean it. */
  readonly ironManTell: string | null;
  /** Foul-baiting weakness confirmed by the FT line (`Hack target · 54% FT`). */
  readonly freeThrowTell: string | null;
  /** Shot diet skews heavily to three (`Deep-ball diet · 48% threes`). */
  readonly deepBallTell: string | null;
  /** Repeated injury stints this season (`3 injury stints this season`). */
  readonly injuryStintTell: string | null;
  readonly physicalTell: string | null;
  readonly historicalMpgTell: string | null;
  readonly motivationTell: string | null;
  readonly latestInjuryTell: string | null;
  readonly rosterSlotTell: string | null;
  readonly identity: PlayerIdentityFlavor | null;
}

export const PROSPECT_TRAIT_LABELS: Readonly<Record<string, string>> = {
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

/** Display label for a prospect trait key; unknown keys pass through unchanged. */
export function prospectTraitLabel(trait: string): string {
  return PROSPECT_TRAIT_LABELS[trait] ?? trait;
}

function capitalize(value: string): string {
  return value.length === 0 ? value : `${value[0]?.toUpperCase()}${value.slice(1)}`;
}

export function leagueSamplesOf(state: Pick<UniverseState, 'players' | 'freeAgentPlayers'>): ProfileSample[] {
  return [...state.players, ...(state.freeAgentPlayers ?? [])].map((player) => ({
    positions: player.positions.playable,
    playerId: player.playerId,
    heightInches: player.heightInches,
    ratings: player.detailedRatings,
    tendencies: player.tendencies,
  }));
}

/** Slot-group percentile references over the live league (same builder the source catalogs use). */
export function leagueReferencesOf(state: Pick<UniverseState, 'players' | 'freeAgentPlayers'>): PlayerProfileReferences {
  return buildPlayerProfileReferences(leagueSamplesOf(state));
}

const referencesCache = new WeakMap<UniverseState, PlayerProfileReferences>();

function referencesForState(state: UniverseState): PlayerProfileReferences {
  const cached = referencesCache.get(state);
  if (cached !== undefined) return cached;
  const references = leagueReferencesOf(state);
  referencesCache.set(state, references);
  return references;
}

interface FlavorContext {
  readonly references: PlayerProfileReferences;
  readonly scenarioId: string | undefined;
  readonly userTeamId: string;
  readonly payrollByTeamId: ReadonlyMap<string, number>;
  readonly usageRankByPlayerId: ReadonlyMap<string, number>;
  readonly projectionByPlayerId: ReadonlyMap<string, { readonly starter: boolean; readonly projectedMinutes: number }>;
  readonly motivationByPlayerId: ReadonlyMap<string, string>;
  readonly latestInjuryByPlayerId: ReadonlyMap<string, string>;
  readonly statsByPlayerId: ReadonlyMap<string, UniversePlayerSeasonStats>;
  readonly injuryStintsByPlayerId: ReadonlyMap<string, number>;
  readonly completedRegularSlots: number;
}

/** Deterministic wording variant so the same tell does not repeat everywhere. */
function pickFlavorVariant(seed: string, variants: readonly string[]): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < seed.length; index += 1) {
    hash ^= seed.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return variants[(hash >>> 0) % variants.length] ?? variants[0] ?? '';
}

function buildFlavorContext(
  state: UniverseState,
  references: PlayerProfileReferences,
  projectionByPlayerId: FlavorContext['projectionByPlayerId'],
): FlavorContext {
  const payrollByTeamId = new Map<string, number>();
  const playersByTeam = new Map<string, UniversePlayer[]>();
  for (const player of state.players) {
    payrollByTeamId.set(player.teamId, (payrollByTeamId.get(player.teamId) ?? 0) + player.contract.salaryDollars);
    const mates = playersByTeam.get(player.teamId) ?? [];
    mates.push(player);
    playersByTeam.set(player.teamId, mates);
  }
  const usageRankByPlayerId = new Map<string, number>();
  for (const mates of playersByTeam.values()) {
    [...mates]
      .sort((left, right) => right.tendencies.usageRate - left.tendencies.usageRate || left.playerId.localeCompare(right.playerId))
      .forEach((player, index) => usageRankByPlayerId.set(player.playerId, index));
  }
  const motivationByPlayerId = new Map<string, string>();
  for (const fa of state.offseason?.freeAgents ?? []) {
    // Situational motivation phrasing from facts the state supports; the
    // deterministic fallback varies wording without inventing specifics.
    const player = fa.player;
    let tell: string;
    switch (fa.motivation) {
      case 'ring-chaser':
        tell =
          player.age >= 33
            ? 'Veteran seeking one final run'
            : player.summaryRatings.overallRating >= 85
              ? 'Star looking for a stronger supporting cast'
              : pickFlavorVariant(player.playerId, ['Chasing one more deep run', 'Wants a contender, not a rebuild']);
        break;
      case 'bag-chaser':
        tell =
          player.age >= 29
            ? 'Looking for long-term security'
            : player.summaryRatings.overallRating >= 82
              ? 'Seeking maximum annual salary'
              : pickFlavorVariant(player.playerId, ['Money talks loudest this summer', 'One big number changes everything']);
        break;
      case 'spotlight-seeker':
        tell =
          player.tendencies.usageRate >= 26
            ? 'Wants the offense built around him'
            : pickFlavorVariant(player.playerId, ['Wants a starting opportunity', 'Hunting a bigger stage']);
        break;
      case 'loyalist':
        tell = pickFlavorVariant(player.playerId, ['Comfortable with the organization', 'Established relationships he would rather keep']);
        break;
      default:
        tell = motivationLabel(fa.motivation);
    }
    motivationByPlayerId.set(fa.player.playerId, tell);
  }
  const latestInjuryByPlayerId = new Map<string, string>();
  const injuryStintsByPlayerId = new Map<string, number>();
  for (const event of state.injuryEvents) {
    latestInjuryByPlayerId.set(
      event.playerId,
      event.seasonKey === state.seasonKey ? event.injuryLabel : `${event.injuryLabel} (${event.seasonKey})`,
    );
    if (event.seasonKey === state.seasonKey) {
      injuryStintsByPlayerId.set(event.playerId, (injuryStintsByPlayerId.get(event.playerId) ?? 0) + 1);
    }
  }
  const statsByPlayerId = new Map<string, UniversePlayerSeasonStats>();
  for (const row of universeRegularStatsRows(state)) {
    statsByPlayerId.set(row.playerId, row);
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
    statsByPlayerId,
    injuryStintsByPlayerId,
    completedRegularSlots: state.season.completedRegularSlots,
  };
}

function roleTellOf(player: UniversePlayer, context: FlavorContext): string | null {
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

function optionTellOf(player: UniversePlayer, context: FlavorContext): string | null {
  const rank = context.usageRankByPlayerId.get(player.playerId);
  if (rank === undefined) return null;
  const usage = player.tendencies.usageRate;
  if (rank === 0 && usage >= 25) return '#1 option';
  if (rank === 1 && usage >= 23) return 'No. 2 option';
  return null;
}

function contractTellsOf(player: UniversePlayer, context: FlavorContext): string[] {
  const contract = player.contract;
  const tells: string[] = [];
  if (contract.rookieScale && contract.rookieScalePick !== undefined) {
    tells.push(
      `#${String(contract.rookieScalePick)} pick${player.draftYear !== null ? `, ${String(player.draftYear)}` : ''} · rookie scale`,
    );
  }
  const schedule = contract.salaryScheduleDollars;
  if (contract.yearsRemaining === 1 && contract.optionType !== 'none' && contract.salaryDollars > 0) {
    tells.push(
      contract.optionType === 'early-termination'
        ? 'Early-termination option'
        : `${contract.optionType === 'team' ? 'Team' : 'Player'} option · ${formatMoneyForScenario(contract.salaryDollars, context.scenarioId)}`,
    );
  } else if (!contract.rookieScale && contract.yearsRemaining === 1 && contract.salaryDollars > 0) {
    tells.push(`Prove-it year · ${formatMoneyForScenario(contract.salaryDollars, context.scenarioId)} expiring`);
  }
  if (schedule !== undefined && schedule.length >= 2 && (schedule[1] ?? 0) > contract.salaryDollars) {
    tells.push(`Raise to ${formatMoneyForScenario(schedule[1] ?? 0, context.scenarioId)} next season`);
  }
  if (contract.noTradeClause === true) tells.push('No-trade clause');
  // Contract-year behavior from recorded facts: breakout production
  // reprices an extension, unhappiness signals a market test, a veteran
  // trades top dollar for the right fit, recent injuries raise the
  // premium on guaranteed security.
  if (!contract.rookieScale && contract.yearsRemaining === 1 && contract.salaryDollars > 0) {
    const stats = context.statsByPlayerId.get(player.playerId);
    const priorPpg = player.developmentHistory?.at(-1)?.stats?.pointsPerGame;
    if (stats !== undefined && stats.gamesPlayed >= 15 && priorPpg !== undefined) {
      const nowPpg = stats.points / stats.gamesPlayed;
      if (nowPpg >= priorPpg + 3) tells.push('Breakout pricing — the next deal gets pricier by the week');
    }
    if (player.starPatience < 40) tells.push('Camp signaling he may test the market');
    else if (player.age >= 34 && player.starPatience >= 55) tells.push('Veteran may trade top dollar for the right fit');
    if (context.latestInjuryByPlayerId.has(player.playerId)) {
      tells.push('Injury history raises his premium on a secure deal');
    }
  }
  const payroll = context.payrollByTeamId.get(player.teamId) ?? 0;
  if (payroll > 0 && contract.salaryDollars / payroll >= 0.18) {
    tells.push(`${String(Math.round((contract.salaryDollars / payroll) * 100))}% of payroll`);
  }
  return tells.slice(0, 4);
}

function moodTellOf(player: UniversePlayer, context: FlavorContext): string | null {
  if (player.teamId !== context.userTeamId) return null;
  if (player.starPatience >= 65) return null;
  return player.starPatience >= 45 ? 'Restless' : 'Losing patience';
}

function developmentTellsOf(player: UniversePlayer): {
  readonly tell: string | null;
  readonly short: string | null;
  readonly arc: string | null;
} {
  const history = player.developmentHistory ?? [];
  const last = history.at(-1);
  if (last === undefined) return { tell: null, short: null, arc: null };
  const currentOverall = Math.round(player.summaryRatings.overallRating);
  const delta = currentOverall - Math.round(last.overall);
  const priorDeltas: number[] = [];
  for (let index = 1; index < history.length; index += 1) {
    const entry = history[index];
    const previous = history[index - 1];
    if (entry !== undefined && previous !== undefined) {
      priorDeltas.push(Math.round(entry.overall) - Math.round(previous.overall));
    }
  }
  // Multi-summer slope over the last three recorded steps (history deltas
  // plus the step into the current overall) — a rising or fading arc is a
  // different scouting fact than any single summer's move.
  const steps = [...priorDeltas, delta].slice(-3);
  let arc: string | null = null;
  if (steps.length >= 2 && steps.every((value) => value > 0)) {
    const total = steps.reduce((sum, value) => sum + value, 0);
    arc = `Climbing arc · +${String(total)} over ${String(steps.length)} summers`;
  } else if (steps.length >= 2 && steps.every((value) => value < 0)) {
    const total = steps.reduce((sum, value) => sum + value, 0);
    arc = `Fading arc · −${String(Math.abs(total))} over ${String(steps.length)} summers`;
  }
  if (delta > 0) {
    return { tell: `+${String(delta)} last summer`, short: `+${String(delta)}`, arc };
  }
  if (delta === 0) return { tell: 'Held steady last summer', short: 'Steady', arc };
  const firstDrop = priorDeltas.every((value) => value >= 0);
  const magnitude = String(Math.abs(delta));
  // A veteran scorer whose game is shrinking is redefining himself —
  // sixth man, defensive specialist, stretch role — worth naming.
  const reinvention = player.age >= 29 && delta <= -2 ? ' · reinvention watch' : '';
  return { tell: `−${magnitude} last summer${firstDrop ? ' · first drop' : ''}${reinvention}`, short: `−${magnitude}`, arc };
}

function physicalTellOf(player: UniversePlayer): string | null {
  const identity = player.identity;
  if (identity !== undefined && identity.wingspanInches !== null && player.heightInches !== null) {
    if (identity.wingspanInches - player.heightInches >= 3) {
      return `${formatHeightLabel(identity.wingspanInches)} wingspan — plays big`;
    }
  }
  const primary = player.positions.primary;
  if ((primary === 'PG' || primary === 'SG') && player.heightInches !== null && player.heightInches >= 79) {
    return `Oversized guard at ${formatHeightLabel(player.heightInches)}`;
  }
  if (primary === 'C' && player.heightInches !== null && player.heightInches <= 80) {
    return `Small-ball five at ${formatHeightLabel(player.heightInches)}`;
  }
  return null;
}

function rosterSlotTellOf(player: UniversePlayer, context: FlavorContext): string | null {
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

/** Season volume tells from the recorded stat line: availability, FT line, shot diet. */
function volumeTellsOf(
  player: UniversePlayer,
  context: FlavorContext,
): { readonly ironMan: string | null; readonly freeThrow: string | null; readonly deepBall: string | null } {
  const row = context.statsByPlayerId.get(player.playerId) ?? null;
  if (row === null) return { ironMan: null, freeThrow: null, deepBall: null };
  const ironMan =
    context.completedRegularSlots >= 20 && row.gamesPlayed >= 20 && row.gamesPlayed >= context.completedRegularSlots - 1
      ? 'Iron man · no games missed'
      : null;
  const freeThrow = row.fta >= 60 && row.ftm / row.fta < 0.62 ? `Hack target · ${String(Math.round((row.ftm / row.fta) * 100))}% FT` : null;
  const deepBall =
    row.fga >= 120 && row.tpa / row.fga >= 0.45 ? `Deep-ball diet · ${String(Math.round((row.tpa / row.fga) * 100))}% threes` : null;
  return { ironMan, freeThrow, deepBall };
}

export function playerFlavorOf(player: UniversePlayer, context: FlavorContext): UniversePlayerFlavor {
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
  const developmentTells = developmentTellsOf(player);
  const volumeTells = volumeTellsOf(player, context);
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
    developmentTell: developmentTells.tell,
    developmentTellShort: developmentTells.short,
    arcTell: developmentTells.arc,
    potentialTell: (() => {
      const gap = player.potentialOverall - Math.round(player.summaryRatings.overallRating);
      return gap >= 6 ? `+${String(gap)} to potential` : null;
    })(),
    ironManTell: volumeTells.ironMan,
    freeThrowTell: volumeTells.freeThrow,
    deepBallTell: volumeTells.deepBall,
    injuryStintTell: (() => {
      const stints = context.injuryStintsByPlayerId.get(player.playerId) ?? 0;
      return stints >= 2 ? `${String(stints)} injury stints this season` : null;
    })(),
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
            traits: identity.traits.slice(0, 2).map((trait) => prospectTraitLabel(trait)),
            swingSkill: identity.swingSkill,
            workEthicTier: capitalize(identity.workEthicTier),
            characterTier: capitalize(identity.characterTier),
            injuryHistoryNote: identity.injuryHistoryNote,
          },
  };
}

const EMPTY_PROJECTION: FlavorContext['projectionByPlayerId'] = new Map();
const flavorMapCache = new WeakMap<UniverseState, Map<FlavorContext['projectionByPlayerId'], Map<string, UniversePlayerFlavor>>>();

/**
 * Flavor for every rostered player in one pass. Callers build this once per
 * save state (`$derived`) and share the map across rows, profile, and trade.
 */
export function flavorMapOf(
  state: UniverseState,
  projectionByPlayerId?: FlavorContext['projectionByPlayerId'],
  references?: PlayerProfileReferences,
): Map<string, UniversePlayerFlavor> {
  const projection = projectionByPlayerId ?? EMPTY_PROJECTION;
  const cacheable = references === undefined;
  if (cacheable) {
    const cached = flavorMapCache.get(state)?.get(projection);
    if (cached !== undefined) return cached;
  }
  const context = buildFlavorContext(state, references ?? referencesForState(state), projection);
  const map = new Map<string, UniversePlayerFlavor>();
  for (const player of state.players) map.set(player.playerId, playerFlavorOf(player, context));
  if (cacheable) {
    let byProjection = flavorMapCache.get(state);
    if (byProjection === undefined) {
      byProjection = new Map();
      flavorMapCache.set(state, byProjection);
    }
    byProjection.set(projection, map);
  }
  return map;
}

/** Single-player flavor for detail surfaces that already hold one player's projection. */
export function playerFlavorForState(
  state: UniverseState,
  player: UniversePlayer,
  projectionByPlayerId?: FlavorContext['projectionByPlayerId'],
): UniversePlayerFlavor {
  const context = buildFlavorContext(state, referencesForState(state), projectionByPlayerId ?? EMPTY_PROJECTION);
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

function teamRateLinesOf(state: UniverseState): TeamRateLine[] {
  const totals = new Map<
    string,
    { fga: number; fta: number; tpa: number; tov: number; points: number; rebounds: number; offReb: number; assists: number }
  >();
  for (const row of universeRegularStatsRows(state)) {
    const line = totals.get(row.teamId) ?? { fga: 0, fta: 0, tpa: 0, tov: 0, points: 0, rebounds: 0, offReb: 0, assists: 0 };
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

function rankOf(lines: readonly TeamRateLine[], teamId: string, key: keyof TeamRateLine, descending = true): number {
  const sorted = [...lines].sort((left, right) => {
    const a = Number(left[key]);
    const b = Number(right[key]);
    return (descending ? b - a : a - b) || left.teamId.localeCompare(right.teamId);
  });
  return sorted.findIndex((line) => line.teamId === teamId) + 1;
}

const teamFlavorCache = new WeakMap<UniverseState, Map<string, TeamFlavor>>();

export function teamFlavorOf(state: UniverseState, teamId: string): TeamFlavor {
  const cached = teamFlavorCache.get(state)?.get(teamId);
  if (cached !== undefined) return cached;
  const flavor = computeTeamFlavorOf(state, teamId);
  let byTeam = teamFlavorCache.get(state);
  if (byTeam === undefined) {
    byTeam = new Map();
    teamFlavorCache.set(state, byTeam);
  }
  byTeam.set(teamId, flavor);
  return flavor;
}

function computeTeamFlavorOf(state: UniverseState, teamId: string): TeamFlavor {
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
      consider(paceRank, paceRank === 1 ? 'Fastest tempo in the league' : `${ordinal(paceRank)} in pace (${mine.pace.toFixed(1)} poss/g)`);
    } else if (paceRank > leagueSize - 3) {
      consider(
        paceRank,
        paceRank === leagueSize
          ? 'Slowest, most deliberate pace in the league'
          : `${ordinal(paceRank)} in pace (${mine.pace.toFixed(1)} poss/g)`,
      );
    }
    const threeRank = rankOf(lines, teamId, 'threeRate');
    if (threeRank <= 3) consider(threeRank, `Lives behind the arc — ${ordinal(threeRank)} in 3-point rate`);
    const ftRank = rankOf(lines, teamId, 'ftRate');
    if (ftRank <= 3) consider(ftRank, `Lives at the line — ${ordinal(ftRank)} in free-throw rate`);
    const tovRank = rankOf(lines, teamId, 'tovRate');
    if (tovRank <= 3) consider(tovRank, `Loose with the ball — ${ordinal(tovRank)} in turnover rate`);
    const rebRank = rankOf(lines, teamId, 'rebPerGame');
    if (rebRank <= 3) consider(rebRank, `Crashes the glass — ${ordinal(rebRank)} in rebounds/g`);
    const offRebRank = rankOf(lines, teamId, 'offRebPerGame');
    if (offRebRank <= 3) consider(offRebRank, `Hunts second chances — ${ordinal(offRebRank)} in offensive rebounds/g`);
    const astRank = rankOf(lines, teamId, 'astPerGame');
    if (astRank <= 3) consider(astRank, `Shares the ball — ${ordinal(astRank)} in assists/g`);
    const ptsRank = rankOf(lines, teamId, 'ptsPerGame');
    if (ptsRank <= 3) consider(ptsRank, `Bucket-getters — ${ordinal(ptsRank)} in scoring/g`);
    const defRank = rankOf(lines, teamId, 'allowedPerGame', false);
    if (defRank <= 3) {
      consider(defRank, `Stingy defense — allows ${mine.allowedPerGame.toFixed(1)}/g (${ordinal(defRank)} fewest)`);
    }
    // Bottom extremes are identity too: a team can be defined by what it
    // cannot do, and the table should say so before the record does.
    const defAllowRank = rankOf(lines, teamId, 'allowedPerGame', true);
    if (defAllowRank <= 3) {
      consider(
        defAllowRank,
        defAllowRank === 1
          ? `Leakiest defense in the league — allows ${mine.allowedPerGame.toFixed(1)}/g`
          : `Soft defense — ${ordinal(defAllowRank)} most points allowed/g`,
      );
    }
    const tovFewestRank = rankOf(lines, teamId, 'tovRate', false);
    if (tovFewestRank <= 3) {
      consider(
        tovFewestRank,
        tovFewestRank === 1
          ? 'Lowest turnover rate in the league'
          : `Takes care of the ball — ${ordinal(tovFewestRank)} fewest turnovers per possession`,
      );
    }
    const rebFewestRank = rankOf(lines, teamId, 'rebPerGame', false);
    if (rebFewestRank <= 3) {
      consider(rebFewestRank, `Gets outrebounded — ${ordinal(rebFewestRank)} fewest rebounds/g`);
    }
    const astFewestRank = rankOf(lines, teamId, 'astPerGame', false);
    if (astFewestRank <= 3) {
      consider(astFewestRank, `Ball sticks — ${ordinal(astFewestRank)} fewest assists/g`);
    }
    const ptsFewestRank = rankOf(lines, teamId, 'ptsPerGame', false);
    if (ptsFewestRank <= 3) {
      consider(ptsFewestRank, `Struggles to score — ${ordinal(ptsFewestRank)} fewest points/g`);
    }
    // Form and late-game identity come from the game log itself: the
    // trailing streak and the record in games decided by five or fewer.
    const teamGames = state.season.games
      .filter((game) => game.phase === 'regular' && (game.homeTeamId === teamId || game.awayTeamId === teamId))
      .sort((left, right) => left.slot - right.slot || left.dayOffset - right.dayOffset || left.gameId.localeCompare(right.gameId));
    const wonOf = (game: (typeof teamGames)[number]): boolean =>
      game.homeTeamId === teamId ? game.homePoints > game.awayPoints : game.awayPoints > game.homePoints;
    let streakLength = 0;
    let streakWon: boolean | null = null;
    for (let index = teamGames.length - 1; index >= 0; index -= 1) {
      const game = teamGames[index];
      if (game === undefined) break;
      const won = wonOf(game);
      if (streakWon === null) streakWon = won;
      if (won !== streakWon) break;
      streakLength += 1;
    }
    // Streak and clutch records carry their own extremity rather than a
    // league rank, so they push directly instead of through consider().
    if (streakLength >= 4 && streakWon !== null) {
      candidates.push({
        extremity: Math.min(streakLength, 12),
        text: streakWon ? `Scorching · winners of ${String(streakLength)} straight` : `Sliding · ${String(streakLength)} straight losses`,
      });
    }
    const closeGames = teamGames.filter((game) => Math.abs(game.homePoints - game.awayPoints) <= 5);
    const closeWins = closeGames.filter(wonOf).length;
    if (closeGames.length >= 8) {
      const closeWinPct = closeWins / closeGames.length;
      if (closeWinPct >= 0.65) {
        candidates.push({
          extremity: 7,
          text: `Closes tight · ${String(closeWins)}–${String(closeGames.length - closeWins)} in games decided by 5 or fewer`,
        });
      } else if (closeWinPct <= 0.35) {
        candidates.push({
          extremity: 7,
          text: `Folds late · ${String(closeWins)}–${String(closeGames.length - closeWins)} in games decided by 5 or fewer`,
        });
      }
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
        right.summaryRatings.overallRating - left.summaryRatings.overallRating || left.playerId.localeCompare(right.playerId),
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
              right.summaryRatings.overallRating - left.summaryRatings.overallRating || left.playerId.localeCompare(right.playerId),
          )
          .slice(0, 8)
          .map((player) => player.age);
        return ages.length === 0 ? null : { teamId: team.teamId, average: ages.reduce((a, b) => a + b, 0) / ages.length };
      })
      .filter((value): value is { teamId: FranchiseId; average: number } => value !== null)
      .sort((left, right) => right.average - left.average || left.teamId.localeCompare(right.teamId));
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

export function standingsTellOf(rows: readonly StandingsMathRow[], teamId: string, playoffTeams = 6): string | null {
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
  if (mine.seed === sorted.length && mine.gamesPlayed >= 41) {
    return 'Worst record in the league — premium lottery position';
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
