import type {
  HotSeatPlayer,
  HotSeatState,
  TradeGmPersonality,
  TradeProposal,
} from '@hoop-rush/data-contracts';
import { canPlay } from '../../domain/positions.ts';
import { TRADE_GM_PERSONALITY_LABELS } from '../../trade/valuation.ts';
import { compareIds, round1 } from './util.ts';
import type {
  HotSeatExperimentPlayerSnapshot,
  HotSeatPlayerRole,
  HotSeatTeamTimeline,
} from './ai-experiment-model.ts';

export function mean(values: readonly number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

export function teamRoster(state: HotSeatState, teamId: string): HotSeatPlayer[] {
  return state.players
    .filter((player) => player.teamId === teamId)
    .sort((left, right) => compareIds(left.playerId, right.playerId));
}

export function sortedByOverall(players: readonly HotSeatPlayer[]): HotSeatPlayer[] {
  return [...players].sort(
    (left, right) =>
      right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
      compareIds(left.playerId, right.playerId),
  );
}

export function teamNameOf(state: HotSeatState, teamId: string): string {
  return state.teams.find((team) => team.teamId === teamId)?.displayName ?? teamId;
}

export function gmOf(state: HotSeatState, teamId: string): TradeGmPersonality {
  return state.teams.find((team) => team.teamId === teamId)?.gmPersonality ?? 'balanced';
}

export function gmLabel(personality: TradeGmPersonality): string {
  return TRADE_GM_PERSONALITY_LABELS[personality];
}

export function injuryEntry(
  state: HotSeatState,
  teamId: string,
  playerId: string,
): HotSeatState['season']['health'][string]['players'][string] | undefined {
  return state.season.health[teamId]?.players[playerId];
}

export function classifyHotSeatPlayerRole(player: HotSeatPlayer): HotSeatPlayerRole {
  const ratings = player.detailedRatings;
  const big = canPlay(player.positions.playable, 'C') || player.positions.primary === 'PF';
  if (big) {
    const rim =
      (ratings.block + ratings.interiorDefense + ratings.defensiveRebound + ratings.strength) / 4;
    const stretch =
      (ratings.threePoint + ratings.midrange + ratings.freeThrow + ratings.offensiveIq) / 4;
    const glass =
      (ratings.offensiveRebound +
        ratings.defensiveRebound +
        ratings.strength +
        ratings.interiorDefense) /
      4;
    if (stretch >= rim && stretch >= glass && ratings.threePoint >= 66) return 'stretch-big';
    if (rim >= glass) return 'rim-protector';
    return 'glass-cleaner';
  }
  const handle = (ratings.ballHandling + ratings.passing + ratings.offensiveIq + ratings.speed) / 4;
  const shoot =
    (ratings.threePoint + ratings.midrange + ratings.freeThrow + ratings.offensiveIq) / 4;
  const defense =
    (ratings.perimeterDefense + ratings.steal + ratings.defensiveIq + ratings.speed) / 4;
  if (player.positions.primary === 'PG' || (handle >= 70 && handle >= shoot && handle >= defense)) {
    return 'ballhandler';
  }
  if (shoot >= defense && ratings.threePoint >= 64) return 'wing-shooter';
  if (defense >= shoot) return 'wing-defender';
  return 'wing-shooter';
}

export function roleNeedForHotSeatPlayer(player: HotSeatPlayer): HotSeatPlayerRole {
  const primary = player.positions.primary;
  const role = classifyHotSeatPlayerRole(player);
  if (primary === 'C' || primary === 'PF') {
    if (role === 'stretch-big' && player.detailedRatings.threePoint < 72) return 'rim-protector';
    return role;
  }
  if (primary === 'PG') return 'ballhandler';
  if (primary === 'SG' || primary === 'SF') {
    return role === 'ballhandler' ? 'wing-shooter' : role;
  }
  return role;
}

export function roleFitScoreFor(input: {
  readonly player: HotSeatPlayer;
  readonly need: HotSeatPlayerRole;
  readonly timeline: HotSeatTeamTimeline;
  readonly gmPersonality: TradeGmPersonality;
}): number {
  const { player, need, timeline, gmPersonality } = input;
  const ratings = player.detailedRatings;
  let positional = 0.2;
  if (need === 'rim-protector' || need === 'glass-cleaner' || need === 'stretch-big') {
    positional = canPlay(player.positions.playable, 'C')
      ? 1
      : canPlay(player.positions.playable, 'PF')
        ? 0.75
        : canPlay(player.positions.playable, 'SF')
          ? 0.25
          : 0.05;
  } else if (need === 'ballhandler') {
    positional = canPlay(player.positions.playable, 'PG')
      ? 1
      : canPlay(player.positions.playable, 'SG')
        ? 0.78
        : canPlay(player.positions.playable, 'SF')
          ? 0.3
          : 0.05;
  } else {
    positional = canPlay(player.positions.playable, 'SF')
      ? 1
      : canPlay(player.positions.playable, 'SG') || canPlay(player.positions.playable, 'PF')
        ? 0.68
        : 0.2;
  }
  let skill = 60;
  switch (need) {
    case 'ballhandler':
      skill =
        0.35 * ratings.ballHandling +
        0.25 * ratings.passing +
        0.2 * ratings.offensiveIq +
        0.1 * ratings.speed +
        0.1 * ratings.threePoint;
      break;
    case 'rim-protector':
      skill =
        0.32 * ratings.block +
        0.28 * ratings.interiorDefense +
        0.18 * ratings.defensiveRebound +
        0.12 * ratings.strength +
        0.1 * ratings.defensiveIq;
      break;
    case 'glass-cleaner':
      skill =
        0.3 * ratings.offensiveRebound +
        0.35 * ratings.defensiveRebound +
        0.15 * ratings.strength +
        0.1 * ratings.interiorDefense +
        0.1 * ratings.vertical;
      break;
    case 'stretch-big':
      skill =
        0.4 * ratings.threePoint +
        0.2 * ratings.midrange +
        0.2 * ratings.defensiveRebound +
        0.1 * ratings.interiorDefense +
        0.1 * ratings.freeThrow;
      break;
    case 'wing-shooter':
      skill =
        0.4 * ratings.threePoint +
        0.2 * ratings.midrange +
        0.15 * ratings.freeThrow +
        0.15 * ratings.perimeterDefense +
        0.1 * ratings.speed;
      break;
    case 'wing-defender':
      skill =
        0.35 * ratings.perimeterDefense +
        0.2 * ratings.steal +
        0.2 * ratings.defensiveIq +
        0.15 * ratings.speed +
        0.1 * ratings.threePoint;
      break;
  }
  const overall = player.summaryRatings.overallRating;
  let score = skill * 0.72 + overall * 0.18 + positional * 14;
  if (timeline === 'full-tank' || timeline === 'soft-retool') {
    score += Math.max(0, 27 - player.age) * 1.15;
    score += Math.max(0, player.potentialOverall - overall) * 0.45;
    score -= Math.max(0, player.age - 28) * 1.4;
  } else if (timeline === 'all-in-contender' || timeline === 'playoff-hopeful') {
    score += player.age >= 25 && player.age <= 33 ? 4 : 0;
    score -= player.age <= 20 ? 3 : 0;
  }
  if (gmPersonality === 'win-now-desperate') {
    score += overall * 0.06;
    if (player.age >= 26 && player.age <= 33) score += 3;
  } else if (gmPersonality === 'tank-commander') {
    score += player.age <= 24 ? 4 : 0;
  } else if (gmPersonality === 'analytics-lab') {
    score += (ratings.threePoint + ratings.perimeterDefense) * 0.02;
    score += player.age <= 25 ? 2 : 0;
  }
  return round1(score);
}

export type SpecialistKind = 'shot-blocker' | 'microwave-scorer' | 'defensive-pest';

export interface SpecialistCandidate {
  readonly player: HotSeatPlayer;
  readonly kind: SpecialistKind;
  readonly score: number;
}

export function specialistCandidatesFor(players: readonly HotSeatPlayer[]): SpecialistCandidate[] {
  const candidates: SpecialistCandidate[] = [];
  for (const player of players) {
    const r = player.detailedRatings;
    if (canPlay(player.positions.playable, 'C') || canPlay(player.positions.playable, 'PF')) {
      const score =
        0.45 * r.block + 0.25 * r.interiorDefense + 0.18 * r.defensiveRebound + 0.12 * r.strength;
      if (score >= 52) {
        candidates.push({ player, kind: 'shot-blocker', score });
      }
    }
    if (
      canPlay(player.positions.playable, 'PG') ||
      canPlay(player.positions.playable, 'SG') ||
      canPlay(player.positions.playable, 'SF')
    ) {
      const usage = player.tendencies.usageRate;
      const microwave =
        0.35 * r.threePoint +
        0.22 * r.midrange +
        0.15 * r.freeThrow +
        0.13 * r.offensiveIq +
        0.15 * Math.min(40, usage);
      if (
        (usage >= 20 || (r.threePoint >= 72 && (r.ballHandling >= 68 || r.offensiveIq >= 70))) &&
        microwave >= 56
      ) {
        candidates.push({ player, kind: 'microwave-scorer', score: microwave });
      }
      const pest = 0.35 * r.steal + 0.3 * r.perimeterDefense + 0.2 * r.defensiveIq + 0.15 * r.speed;
      if ((r.steal >= 65 || r.perimeterDefense >= 68) && pest >= 54) {
        candidates.push({ player, kind: 'defensive-pest', score: pest });
      }
    }
  }
  return candidates.sort(
    (left, right) =>
      right.score +
        right.player.summaryRatings.overallRating * 0.12 -
        (left.score + left.player.summaryRatings.overallRating * 0.12) ||
      compareIds(left.player.playerId, right.player.playerId),
  );
}

const BLOOD_RIVAL_PAIRS: ReadonlySet<string> = new Set(
  [
    ['lakers', 'celtics'],
    ['knicks', 'nets'],
    ['clippers', 'lakers'],
    ['warriors', 'cavaliers'],
    ['warriors', 'lakers'],
    ['celtics', 'sixers'],
    ['heat', 'knicks'],
    ['bulls', 'pistons'],
    ['spurs', 'rockets'],
    ['mavericks', 'spurs'],
    ['suns', 'spurs'],
    ['bucks', 'bulls'],
  ].map(([first, second]) => [first, second].sort().join('|')),
);

export function areBloodRivals(leftTeamId: string, rightTeamId: string): boolean {
  return BLOOD_RIVAL_PAIRS.has([leftTeamId, rightTeamId].sort().join('|'));
}

export function isYoungCorePlayer(player: HotSeatPlayer): boolean {
  const overall = player.summaryRatings.overallRating;
  return (
    overall >= 82 || (player.age <= 23 && (overall >= 78 || player.potentialOverall - overall >= 8))
  );
}

export function playerSnapshot(player: HotSeatPlayer): HotSeatExperimentPlayerSnapshot {
  return {
    playerId: player.playerId,
    displayName: player.displayName,
    age: player.age,
    overall: Math.round(player.summaryRatings.overallRating),
    role: classifyHotSeatPlayerRole(player),
  };
}

export function findPlayerByName(
  state: HotSeatState,
  displayName: string,
): HotSeatPlayer | undefined {
  return (
    state.players.find((player) => player.displayName === displayName) ??
    state.freeAgentPlayers.find((player) => player.displayName === displayName)
  );
}

export function teamNeedRole(roster: readonly HotSeatPlayer[]): HotSeatPlayerRole {
  const countAt = (position: string): number =>
    roster.filter((player) => player.positions.primary === position).length;
  if (countAt('PG') === 0) return 'ballhandler';
  if (countAt('C') === 0) return 'rim-protector';
  if (countAt('SF') + countAt('SG') <= 3) return 'wing-shooter';
  if (countAt('PF') + countAt('C') <= 3) return 'glass-cleaner';
  const first = roster[0];
  return first === undefined ? 'wing-shooter' : classifyHotSeatPlayerRole(first);
}

export function describeReturn(
  incomingPlayers: readonly HotSeatExperimentPlayerSnapshot[],
  incomingAssets: readonly string[],
): string {
  const parts: string[] = [];
  for (const asset of incomingAssets) parts.push(asset);
  for (const player of incomingPlayers) {
    parts.push(
      `${player.displayName}${player.age === null ? '' : ` (${String(player.age)}, ${String(player.overall ?? 0)} OVR)`}`,
    );
  }
  if (parts.length === 0) return 'no return';
  return (
    parts.slice(0, 4).join(' + ') + (parts.length > 4 ? ` + ${String(parts.length - 4)} more` : '')
  );
}

export function proposalKey(proposal: TradeProposal): string {
  return JSON.stringify(
    proposal.sides.map((side) => ({
      teamId: side.teamId,
      players: [...side.playerIds].sort(),
      assets: [...side.assetIds].sort(),
    })),
  );
}
