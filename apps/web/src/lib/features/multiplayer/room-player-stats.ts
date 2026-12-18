import type { PlayerBoxScore } from '@hoop-rush/data-contracts';

/**
 * One player's accumulated series line in a two-player room, shared by the
 * Draft Duel championship view and the Fixed Five results. `slotIndex` is the
 * player's first-seen position in a game's player list.
 */
export interface RoomPlayerStatLine {
  playerId: string;
  slotIndex: number;
  games: number;
  minutes: number;
  points: number;
  fieldGoalsMade: number;
  fieldGoalsAttempted: number;
  threesMade: number;
  threesAttempted: number;
  freeThrowsMade: number;
  freeThrowsAttempted: number;
  rebounds: number;
  offensiveRebounds: number;
  defensiveRebounds: number;
  assists: number;
  steals: number;
  blocks: number;
  turnovers: number;
  fouls: number;
}

function blankLine(playerId: string, slotIndex: number): RoomPlayerStatLine {
  return {
    playerId,
    slotIndex,
    games: 0,
    minutes: 0,
    points: 0,
    fieldGoalsMade: 0,
    fieldGoalsAttempted: 0,
    threesMade: 0,
    threesAttempted: 0,
    freeThrowsMade: 0,
    freeThrowsAttempted: 0,
    rebounds: 0,
    offensiveRebounds: 0,
    defensiveRebounds: 0,
    assists: 0,
    steals: 0,
    blocks: 0,
    turnovers: 0,
    fouls: 0,
  };
}

function addBox(line: RoomPlayerStatLine, box: PlayerBoxScore): void {
  line.games += 1;
  line.minutes += box.minutes;
  line.points += box.points;
  line.fieldGoalsMade += box.fieldGoals.made;
  line.fieldGoalsAttempted += box.fieldGoals.attempted;
  line.threesMade += box.threes.made;
  line.threesAttempted += box.threes.attempted;
  line.freeThrowsMade += box.freeThrows.made;
  line.freeThrowsAttempted += box.freeThrows.attempted;
  line.rebounds += box.rebounds.total;
  line.offensiveRebounds += box.rebounds.offensive;
  line.defensiveRebounds += box.rebounds.defensive;
  line.assists += box.assists;
  line.steals += box.steals;
  line.blocks += box.blocks;
  line.turnovers += box.turnovers;
  line.fouls += box.fouls;
}

/** Sum per-game player box scores (one list per game) in first-appearance order. */
export function aggregateRoomPlayerStats(
  teamGames: readonly (readonly PlayerBoxScore[])[],
): RoomPlayerStatLine[] {
  const byPlayerId = new Map<string, RoomPlayerStatLine>();
  for (const players of teamGames) {
    for (const [slotIndex, box] of players.entries()) {
      let line = byPlayerId.get(box.playerId);
      if (!line) {
        line = blankLine(box.playerId, slotIndex);
        byPlayerId.set(box.playerId, line);
      }
      addBox(line, box);
    }
  }
  return [...byPlayerId.values()];
}
