import type {
  CapRushBoxParticipant,
  HavocParticipantLine,
  PlayerBoxScore,
} from '@hoop-rush/data-contracts';
import { playerIdSchema } from '@hoop-rush/data-contracts';

type PlayerBoxLine = Pick<
  CapRushBoxParticipant,
  | 'playerId'
  | 'minutes'
  | 'points'
  | 'rebounds'
  | 'offensiveRebounds'
  | 'defensiveRebounds'
  | 'assists'
  | 'steals'
  | 'blocks'
  | 'turnovers'
  | 'fouls'
  | 'fieldGoalsMade'
  | 'fieldGoalsAttempted'
  | 'threesMade'
  | 'threesAttempted'
  | 'freeThrowsMade'
  | 'freeThrowsAttempted'
>;

function playerBoxScoreOf(line: PlayerBoxLine): PlayerBoxScore {
  return {
    playerId: playerIdSchema.parse(line.playerId),
    minutes: line.minutes,
    points: line.points,
    fieldGoals: { made: line.fieldGoalsMade, attempted: line.fieldGoalsAttempted },
    threes: { made: line.threesMade, attempted: line.threesAttempted },
    freeThrows: { made: line.freeThrowsMade, attempted: line.freeThrowsAttempted },
    rebounds: {
      total: line.rebounds,
      offensive: line.offensiveRebounds,
      defensive: line.defensiveRebounds,
    },
    assists: line.assists,
    steals: line.steals,
    blocks: line.blocks,
    turnovers: line.turnovers,
    fouls: line.fouls,
  };
}

export function capRushParticipantOf(line: HavocParticipantLine): CapRushBoxParticipant {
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

export function capRushPlayerBoxScore(line: CapRushBoxParticipant): PlayerBoxScore {
  return playerBoxScoreOf(line);
}

export function capRushHavocBoxScore(line: HavocParticipantLine): PlayerBoxScore {
  const participant = capRushParticipantOf(line);
  return playerBoxScoreOf({ ...participant, points: Math.max(0, participant.points) });
}
