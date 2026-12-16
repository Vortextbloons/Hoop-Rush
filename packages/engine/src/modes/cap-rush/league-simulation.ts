import type {
  CapRushBoxParticipant,
  CapRushBoxScore,
  CapRushLeagueGame,
  CapRushLeagueScheduleEntry,
  CapRushLockedInputs,
  CapRushTeamBox,
  HavocBattleInput,
  HavocBattleTeamInput,
  HavocParticipantLine,
  HavocTeamInput,
  HavocTeamResult,
} from '@hoop-rush/data-contracts';
import {
  CAP_RUSH_GAME_COUNT,
  HAVOC_MUTATION_CATALOG_VERSION,
  HAVOC_RULES_VERSION,
  HAVOC_SCHEMA_VERSION,
  capRushLeagueGameSchema,
  capRushLeagueGameSeed,
} from '@hoop-rush/data-contracts';
import type { EngineContext } from '../../sim/kernel.ts';
import { simulateAuditedHavocBattleSummary } from '../havoc/core/battle-game.ts';
import { havocBattleGameResultDigest } from '../havoc/core/battle-digests.ts';
import { capRushBattleVersionSet } from './input.ts';

export function capRushLeagueFieldOfLocked(
  locked: CapRushLockedInputs,
): { teamId: string; displayName: string; isUserTeam: boolean }[] {
  return [
    { teamId: locked.human.teamId, displayName: locked.human.displayName, isUserTeam: true },
    ...locked.opponents.map((entry) => ({
      teamId: entry.team.teamId,
      displayName: entry.team.displayName,
      isUserTeam: false,
    })),
  ];
}

interface CapRushLeagueIndex {
  readonly teams: Map<string, HavocTeamInput>;
  readonly slotGames: Map<number, CapRushLeagueScheduleEntry[]>;
  readonly userGameBySlot: Map<number, CapRushLeagueScheduleEntry>;
  readonly slotCounts: number[];
}

const leagueIndexCache = new WeakMap<CapRushLockedInputs, CapRushLeagueIndex>();

function leagueIndexOf(locked: CapRushLockedInputs): CapRushLeagueIndex {
  const cached = leagueIndexCache.get(locked);
  if (cached !== undefined) return cached;
  if (locked.leagueSchedule === undefined) {
    throw new Error('cap rush league: this run has no league schedule');
  }
  const teams = new Map<string, HavocTeamInput>();
  teams.set(locked.human.teamId, locked.human);
  for (const opponent of locked.opponents) teams.set(opponent.team.teamId, opponent.team);
  const slotGames = new Map<number, CapRushLeagueScheduleEntry[]>();
  const userGameBySlot = new Map<number, CapRushLeagueScheduleEntry>();
  const slotCounts = new Array<number>(CAP_RUSH_GAME_COUNT).fill(0);
  for (const game of locked.leagueSchedule) {
    if (game.homeTeamId === locked.human.teamId || game.awayTeamId === locked.human.teamId) {
      if (!userGameBySlot.has(game.slot)) userGameBySlot.set(game.slot, game);
      continue;
    }
    let entries = slotGames.get(game.slot);
    if (entries === undefined) {
      entries = [];
      slotGames.set(game.slot, entries);
    }
    entries.push(game);
    slotCounts[game.slot - 1] = (slotCounts[game.slot - 1] ?? 0) + 1;
  }
  const index: CapRushLeagueIndex = { teams, slotGames, userGameBySlot, slotCounts };
  leagueIndexCache.set(locked, index);
  return index;
}

export function capRushTeamById(locked: CapRushLockedInputs, teamId: string): HavocTeamInput {
  if (locked.human.teamId === teamId) return locked.human;
  const team =
    locked.leagueSchedule === undefined ? undefined : leagueIndexOf(locked).teams.get(teamId);
  if (team === undefined) {
    // Preserve the existing error when a team exists outside a scheduled league.
    const opponent = locked.opponents.find((entry) => entry.team.teamId === teamId);
    if (opponent === undefined) throw new Error(`cap rush league: unknown team ${teamId}`);
    return opponent.team;
  }
  return team;
}

export function capRushLeagueSlotGames(
  locked: CapRushLockedInputs,
  slot: number,
): CapRushLeagueScheduleEntry[] {
  return [...(leagueIndexOf(locked).slotGames.get(slot) ?? [])];
}

export function capRushUserLeagueGameOf(
  locked: CapRushLockedInputs,
  slot: number,
): CapRushLeagueScheduleEntry {
  const game = leagueIndexOf(locked).userGameBySlot.get(slot);
  if (game === undefined) {
    throw new Error(`cap rush league: slot ${String(slot)} has no user game`);
  }
  return game;
}

function participantOf(line: HavocParticipantLine): CapRushBoxParticipant {
  return {
    slot: line.slot,
    kind: line.kind,
    playerId: line.sourcePlayerId,
    displayName: line.displayName,
    minutes: line.minutes,
    points: line.points,
    rebounds: line.rebounds.total,
    offensiveRebounds: line.rebounds.offensive,
    defensiveRebounds: line.rebounds.defensive,
    assists: line.assists,
    steals: line.steals,
    blocks: line.blocks,
    turnovers: line.turnovers,
    fouls: line.fouls,
    fieldGoalsMade: line.fieldGoals.made,
    fieldGoalsAttempted: line.fieldGoals.attempted,
    threesMade: line.threes.made,
    threesAttempted: line.threes.attempted,
    freeThrowsMade: line.freeThrows.made,
    freeThrowsAttempted: line.freeThrows.attempted,
    adjustments: line.adjustments,
  };
}

function teamBoxOf(result: HavocTeamResult): CapRushTeamBox {
  return {
    teamId: result.teamId,
    displayName: result.displayName,
    points: result.points,
    adjustments: result.adjustments,
    teamBonusPoints: result.teamBonusPoints,
    periods: [...result.periods],
    participants: result.participants.map((line) => participantOf(line)),
  };
}

export function capRushBoxOf(
  home: HavocTeamResult,
  away: HavocTeamResult,
  overtimePeriods: number,
): CapRushBoxScore {
  return { home: teamBoxOf(home), away: teamBoxOf(away), overtimePeriods };
}

function battleTeamOf(team: HavocTeamInput, side: 'home' | 'away'): HavocBattleTeamInput {
  return { ...team, side };
}

export function simulateCapRushLeagueGame(input: {
  readonly locked: CapRushLockedInputs;
  readonly entry: CapRushLeagueScheduleEntry;
  readonly context: EngineContext;
}): CapRushLeagueGame {
  const { locked, entry } = input;
  if (entry.homeTeamId === locked.human.teamId || entry.awayTeamId === locked.human.teamId) {
    throw new Error('cap rush league: the user game is simulated through the season path');
  }
  const home = capRushTeamById(locked, entry.homeTeamId);
  const away = capRushTeamById(locked, entry.awayTeamId);
  const battleInput: HavocBattleInput = {
    schemaVersion: HAVOC_SCHEMA_VERSION,
    rulesVersion: HAVOC_RULES_VERSION,
    mutationCatalogVersion: HAVOC_MUTATION_CATALOG_VERSION,
    gameNumber: entry.slot,
    variant: 'havoc',
    seed: capRushLeagueGameSeed(locked.runSeed, entry.gameId),
    profile: locked.profile,
    home: battleTeamOf(home, 'home'),
    away: battleTeamOf(away, 'away'),
    versionSet: capRushBattleVersionSet(locked),
  };
  const battle = simulateAuditedHavocBattleSummary(battleInput, input.context);
  const audit = battle.audit;
  if (!audit.ok) {
    throw new Error(
      `cap rush league: game ${entry.gameId} failed accounting: ${audit.findings.map((finding) => finding.message).join('; ')}`,
    );
  }
  return capRushLeagueGameSchema.parse({
    gameId: entry.gameId,
    slot: entry.slot,
    homeTeamId: entry.homeTeamId,
    awayTeamId: entry.awayTeamId,
    homePoints: battle.result.home.points,
    awayPoints: battle.result.away.points,
    winnerTeamId:
      battle.result.home.points > battle.result.away.points ? entry.homeTeamId : entry.awayTeamId,
    box: capRushBoxOf(battle.result.home, battle.result.away, battle.result.overtimePeriods),
    inputDigest: battle.result.inputDigest,
    resultDigest: havocBattleGameResultDigest(battle.result),
  });
}

export function simulateCapRushLeagueSlot(input: {
  readonly locked: CapRushLockedInputs;
  readonly slot: number;
  readonly context: EngineContext;
  readonly partition?: number;
  readonly partitionCount?: number;
}): CapRushLeagueGame[] {
  const entries = capRushLeagueSlotGames(input.locked, input.slot);
  const count = input.partitionCount ?? 2;
  const selected =
    input.partition === undefined
      ? entries
      : entries.slice(
          Math.ceil((entries.length * input.partition) / count),
          Math.ceil((entries.length * (input.partition + 1)) / count),
        );
  return selected.map((entry) =>
    simulateCapRushLeagueGame({ locked: input.locked, entry, context: input.context }),
  );
}

export function capRushNextLeagueSlot(
  locked: CapRushLockedInputs,
  accepted: number,
): number | null {
  if (locked.leagueSchedule === undefined) return null;
  const counts = leagueIndexOf(locked).slotCounts;
  let remaining = accepted;
  for (let slot = 1; slot <= CAP_RUSH_GAME_COUNT; slot += 1) {
    const count = counts[slot - 1] ?? 0;
    if (remaining < count) return slot;
    remaining -= count;
  }
  return null;
}
