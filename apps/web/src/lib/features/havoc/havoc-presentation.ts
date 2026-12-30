import type {
  HavocComparison,
  HavocDraftPick,
  HavocGameResult,
  HavocMutationEntry,
  HavocMutationId,
  HavocParticipantKind,
  HavocScoringEntry,
  HavocStatLine,
  HavocTier,
} from '@hoop-rush/data-contracts';
import { trueShootingRate, usagePossessions } from '#lib/format.js';
import type { HavocRunView } from '@hoop-rush/application/havoc';
import { HAVOC_GAME_COUNT } from '@hoop-rush/data-contracts';
import { havocMutationDefinitionOf, havocMutationIsTeamExclusive } from '@hoop-rush/engine';
import { gamecastBattleMutationNameOf } from '#lib/gamecast/gamecast-battle-playback.js';

export const HAVOC_TIER_COLORS: Record<HavocTier, string> = {
  1: '#37B7CC',
  2: '#E8AD38',
  3: '#B39AE8',
};

export function havocRecordLabel(wins: number, losses: number): string {
  return `${String(wins)}–${String(losses)}`;
}

export {
  formatGamecastClock as formatHavocClock,
  gamecastPeriodLabel as havocPeriodLabel,
} from '#lib/gamecast/gamecast-broadcast-view.js';
export {
  gamecastBattleEventMutationIdOf as havocEventMutationIdOf,
  gamecastBattleEventTextOf as havocEventTextOf,
} from '#lib/gamecast/gamecast-battle-playback.js';
export type { GamecastBattleEventNameContext as HavocEventNameContext } from '#lib/gamecast/gamecast-battle-playback.js';

export const mutationNameOf = gamecastBattleMutationNameOf;

export function formatSignedPoints(points: number): string {
  return points > 0 ? `+${String(points)}` : String(points);
}

export { gamecastBattleParticipantKindLabel as havocParticipantKindLabel } from '#lib/gamecast/gamecast-battle-labels.js';

export function mutationDescriptionOf(mutationId: HavocMutationId): string {
  return havocMutationDefinitionOf(mutationId).description;
}

export function mutationDownsideOf(mutationId: HavocMutationId): string {
  return havocMutationDefinitionOf(mutationId).downside;
}

export function mutationTierOf(mutationId: HavocMutationId): HavocTier {
  return havocMutationDefinitionOf(mutationId).tier;
}

const HAVOC_SCORING_SOURCE_LABELS: Record<string, string> = {
  roulette: 'Basketball Roulette',
  'four-point-dunk': 'Four-Point Dunk',
  'reverse-basketball': 'Reverse Basketball',
  'golden-assist': 'Golden Assist',
  'double-or-nothing': 'Double or Nothing',
  'heat-check': 'Heat Check',
  'second-chance-jackpot': 'Second Chance Jackpot',
  'the-bounty': 'The Bounty',
  'buzzer-bandit': 'Buzzer Bandit',
  'charity-casino': 'Charity Casino',
  'cold-blooded': 'Cold Blooded',
  'triple-threat': 'Triple Threat',
};

export function havocScoringSourceLabel(source: string): string {
  return HAVOC_SCORING_SOURCE_LABELS[source] ?? source;
}

export interface HavocObjectiveStatus {
  tone: 'alive' | 'lost' | 'perfect' | 'finished';
  label: string;
  detail: string;
}

export function havocObjectiveStatusOf(run: HavocRunView): HavocObjectiveStatus {
  const gamesLeft = HAVOC_GAME_COUNT - run.havocCursor;
  if (gamesLeft <= 0) {
    if (run.perfectSeason) {
      return { tone: 'perfect', label: '82–0', detail: 'Perfect season. No losses.' };
    }
    return {
      tone: 'finished',
      label: havocRecordLabel(run.havocWins, run.havocLosses),
      detail: 'Season complete.',
    };
  }
  if (run.havocLosses === 0) {
    return {
      tone: 'alive',
      label: '82–0 alive',
      detail: `${String(gamesLeft)} games left and no losses yet.`,
    };
  }
  const losses = run.havocLosses === 1 ? '1 loss' : `${String(run.havocLosses)} losses`;
  return {
    tone: 'lost',
    label: '82–0 off the table',
    detail: `${losses} so far. The record is still the goal. Keep playing.`,
  };
}

export function havocComparisonStatusLabel(status: HavocRunView['comparisonStatus']): string {
  if (status === 'not-started') return 'Not started';
  if (status === 'running') return 'In progress';
  if (status === 'complete') return 'Complete';
  return 'Unsupported for these versions';
}

export function havocCompletionStateLabel(state: HavocRunView['completionState']): string {
  if (state === 'draft') return 'Drafting';
  if (state === 'season') return 'Havoc season complete';
  if (state === 'comparison') return 'Normal season complete';
  if (state === 'complete') return 'Complete';
  return 'Abandoned';
}

export function havocScoringTextOf(
  entry: HavocScoringEntry,
  playerName: (instanceId: string) => string,
): string {
  const actor = playerName(entry.actorInstanceId);
  const parts: string[] = [];
  if (entry.kind !== 'adjustment') {
    parts.push(`${String(entry.nominalPoints)} nominal`);
  }
  const dunkAddends = entry.addends.filter((addend) => addend.source === 'four-point-dunk');
  for (const addend of entry.addends) {
    if (addend.source === 'four-point-dunk') continue;
    parts.push(`${havocScoringSourceLabel(addend.source)} ${formatSignedPoints(addend.points)}`);
  }
  for (const multiplier of entry.multipliers) {
    parts.push(`${havocScoringSourceLabel(multiplier.source)} ×${String(multiplier.factor)}`);
  }
  for (const addend of dunkAddends) {
    parts.push(`${havocScoringSourceLabel(addend.source)} ${formatSignedPoints(addend.points)}`);
  }
  const label =
    entry.kind === 'field-goal'
      ? 'field goal'
      : entry.kind === 'free-throw'
        ? 'free throw'
        : entry.kind === 'bonus'
          ? 'team bonus'
          : 'adjustment';
  const detail = parts.length > 0 ? ` (${parts.join(', ')})` : '';
  return `${actor} ${formatSignedPoints(entry.points)} pts. ${label}${detail}`;
}

export interface HavocPlayerSeasonLine {
  instanceId: string;
  displayName: string;
  kind: HavocParticipantKind;
  slot: string;
  sourcePlayerId: string;
  games: number;
  secondsPlayed: number;
  points: number;
  rebounds: number;
  assists: number;
  steals: number;
  blocks: number;
  turnovers: number;
  fouls: number;
  adjustments: number;
}

export interface HavocMutationSeasonLine {
  mutationId: HavocMutationId;
  triggers: number;
  pointsDelta: number;
  freeThrowsGranted: number;
  turnoversCancelled: number;
  extraPossessionsEarned: number;
  extraPossessionsUsed: number;
  extraPossessionsExpired: number;
}

export interface HavocSeasonStats {
  games: number;
  players: HavocPlayerSeasonLine[];
  mutations: HavocMutationSeasonLine[];
}

export function foldHavocSeasonStats(results: readonly HavocGameResult[]): HavocSeasonStats {
  const players = new Map<string, HavocPlayerSeasonLine>();
  const mutations = new Map<HavocMutationId, HavocMutationSeasonLine>();
  for (const result of results) {
    const human = result.humanSide === 'home' ? result.home : result.away;
    for (const participant of human.participants) {
      const existing = players.get(participant.instanceId);
      const line: HavocPlayerSeasonLine = existing ?? {
        instanceId: participant.instanceId,
        displayName: participant.displayName,
        kind: participant.kind,
        slot: participant.slot,
        sourcePlayerId: participant.sourcePlayerId,
        games: 0,
        secondsPlayed: 0,
        points: 0,
        rebounds: 0,
        assists: 0,
        steals: 0,
        blocks: 0,
        turnovers: 0,
        fouls: 0,
        adjustments: 0,
      };
      line.games += 1;
      line.secondsPlayed += participant.secondsPlayed;
      line.points += participant.points;
      line.rebounds += participant.rebounds.total;
      line.assists += participant.assists;
      line.steals += participant.steals;
      line.blocks += participant.blocks;
      line.turnovers += participant.turnovers;
      line.fouls += participant.fouls;
      line.adjustments += participant.adjustments;
      players.set(participant.instanceId, line);
    }
    for (const rollup of result.rollups) {
      const existing = mutations.get(rollup.mutationId);
      const line: HavocMutationSeasonLine = existing ?? {
        mutationId: rollup.mutationId,
        triggers: 0,
        pointsDelta: 0,
        freeThrowsGranted: 0,
        turnoversCancelled: 0,
        extraPossessionsEarned: 0,
        extraPossessionsUsed: 0,
        extraPossessionsExpired: 0,
      };
      line.triggers += rollup.triggers;
      line.pointsDelta += rollup.pointsDelta;
      line.freeThrowsGranted += rollup.freeThrowsGranted;
      line.turnoversCancelled += rollup.turnoversCancelled;
      line.extraPossessionsEarned += rollup.extraPossessionsEarned;
      line.extraPossessionsUsed += rollup.extraPossessionsUsed;
      line.extraPossessionsExpired += rollup.extraPossessionsExpired;
      mutations.set(rollup.mutationId, line);
    }
  }
  return {
    games: results.length,
    players: [...players.values()].sort((a, b) => b.points - a.points),
    mutations: [...mutations.values()].sort((a, b) => b.triggers - a.triggers),
  };
}

export function havocMvpFormulaLabel(weights: HavocComparison['mvpIndexWeights']): string {
  const term = (value: number, label: string, first: boolean): string => {
    if (first) return value < 0 ? `− ${String(-value)} × ${label}` : `${String(value)} × ${label}`;
    return value < 0 ? `− ${String(-value)} × ${label}` : `+ ${String(value)} × ${label}`;
  };
  return [
    term(weights.points, 'points', true),
    term(weights.rebounds, 'rebounds', false),
    term(weights.assists, 'assists', false),
    term(weights.steals, 'steals', false),
    term(weights.blocks, 'blocks', false),
    term(weights.turnovers, 'turnovers', false),
  ].join(' ');
}
export function havocFieldLabel(field: string): string {
  const spaced = field
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2');
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

export function mutationEntriesSummary(entries: readonly HavocMutationEntry[]): string {
  return entries.map((entry) => mutationNameOf(entry.mutationId)).join(', ');
}

const HAVOC_SPECIALIST_CATEGORY_LABELS: Record<string, string> = {
  scoring: 'Scoring',
  playmaking: 'Playmaking',
  defense: 'Defense',
  rebounding: 'Rebounding',
  athleticism: 'Athleticism',
};

export function havocSpecialistCategoryLabel(category: string): string {
  return HAVOC_SPECIALIST_CATEGORY_LABELS[category] ?? category;
}

export function havocOwnedExclusiveMutationIds(
  picks: readonly HavocDraftPick[],
): ReadonlySet<HavocMutationId> {
  const owned = new Set<HavocMutationId>();
  for (const pick of picks) {
    for (const entry of pick.card.mutations) {
      if (havocMutationIsTeamExclusive(entry.mutationId)) owned.add(entry.mutationId);
    }
  }
  return owned;
}

export function havocDeltaTitle(winsGained: number): string {
  if (winsGained >= 20) return 'Game changers';
  if (winsGained >= 10) return 'Power surge';
  if (winsGained > 0) return 'Extra edge';
  if (winsGained == 0) return 'Even split';
  if (winsGained > -10) return 'Power tradeoff';
  if (winsGained > -20) return 'Backfire';
  return 'Havoc overload';
}

/** Usage possessions (FGA + 0.44 FTA + TOV) for one stat line. */
export function havocUsageOf(line: HavocStatLine): number {
  return usagePossessions(line.fieldGoals.attempted, line.freeThrows.attempted, line.turnovers);
}

/** Total usage possessions across a team's combined lines. */
export function havocTeamUsageOf(lines: readonly HavocStatLine[]): number {
  return lines.reduce((total, line) => total + havocUsageOf(line), 0);
}

/** True-shooting rate for one stat line, or null when it cannot be computed. */
export function havocTrueShootingRateOf(line: HavocStatLine): number | null {
  return trueShootingRate(line.points, line.fieldGoals.attempted, line.freeThrows.attempted);
}

/** True-shooting change in percentage points, or null when either rate is missing. */
export function havocTrueShootingDelta(havoc: HavocStatLine, normal: HavocStatLine): number | null {
  const havocRate = havocTrueShootingRateOf(havoc);
  const normalRate = havocTrueShootingRateOf(normal);
  return havocRate === null || normalRate === null ? null : (havocRate - normalRate) * 100;
}

/** Usage-share change as a fraction (0.03 = 3 pp), or null without team samples. */
export function havocUsageDelta(
  havoc: HavocStatLine,
  normal: HavocStatLine,
  havocTeamUsage: number,
  normalTeamUsage: number,
): number | null {
  if (havocTeamUsage <= 0 || normalTeamUsage <= 0) return null;
  return havocUsageOf(havoc) / havocTeamUsage - havocUsageOf(normal) / normalTeamUsage;
}
