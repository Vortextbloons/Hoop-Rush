import type {
  HavocBattleEvent,
  HavocBattleResult,
  HavocBattleScoringEntry,
  HavocBattleTape,
  HavocEvent,
  HavocHomeAway,
  HavocMutationId,
  HavocSide,
} from '@hoop-rush/data-contracts';
import { havocMutationDefinitionOf } from '@hoop-rush/engine';
import { gamecastPeriodLabel } from './gamecast-broadcast-view';
import { clampedCursorCount, gamecastRevealedCount } from './gamecast-playback';

export interface GamecastBattleAbilityLine {
  key: string;
  period: number;
  clockSeconds: number;
  side: HavocHomeAway | null;
  ability: string;
  summary: string;
}

export interface GamecastBattleAbilityNames {
  readonly names: ReadonlyMap<string, string>;
  readonly sides: ReadonlyMap<string, HavocHomeAway>;
  readonly homeName: string;
  readonly awayName: string;
}

export function gamecastBattleAbilityNames(
  result: Pick<HavocBattleResult, 'home' | 'away'>,
): GamecastBattleAbilityNames {
  const names = new Map<string, string>();
  const sides = new Map<string, HavocHomeAway>();
  for (const side of ['home', 'away'] as const) {
    for (const participant of result[side].participants) {
      names.set(participant.instanceId, participant.displayName);
      sides.set(participant.instanceId, side);
    }
  }
  return { names, sides, homeName: result.home.displayName, awayName: result.away.displayName };
}

export function gamecastBattleMutationNameOf(mutationId: HavocMutationId): string {
  return havocMutationDefinitionOf(mutationId).name;
}

export interface GamecastBattleEventNameContext {
  playerName: (instanceId: string) => string;
  homeName: string;
  awayName: string;
  humanSide: HavocHomeAway;
}

function sideTeamNameOf(
  context: GamecastBattleEventNameContext,
  side: HavocSide | HavocHomeAway,
): string {
  if (side === 'home') return context.homeName;
  if (side === 'away') return context.awayName;
  if (side === 'human') {
    return context.humanSide === 'home' ? context.homeName : context.awayName;
  }
  return context.humanSide === 'home' ? context.awayName : context.homeName;
}

export function gamecastBattleEventMutationIdOf(
  event: HavocEvent | HavocBattleEvent,
): HavocMutationId | null {
  switch (event.kind) {
    case 'four-point-dunk':
      return 'four-point-dunk';
    case 'golden-assist':
      return 'golden-assist';
    case 'heat-check':
      return 'heat-check';
    case 'putback':
      return 'second-chance-jackpot';
    case 'and-one-bonus':
      return 'and-one-machine';
    case 'double-or-nothing-foul':
      return 'double-or-nothing';
    case 'turnover-cancelled':
      return 'possession-refund';
    case 'possession-refund':
      return 'possession-refund';
    case 'rebound-loop':
      return 'rebound-loop';
    case 'bounty':
      return 'the-bounty';
    case 'foul-relief':
      return 'foul-thief';
    case 'roulette':
      return 'basketball-roulette';
    case 'clone':
      return 'clone-army';
    case 'time-lord':
      return 'time-lord';
    case 'body-snatcher':
      return 'body-snatcher';
    case 'great-equalizer':
      return 'the-great-equalizer';
    case 'buzzer-bandit':
      return 'buzzer-bandit';
    case 'charity-casino':
      return 'charity-casino';
    case 'fusion-dance':
      return 'fusion-dance';
    case 'darwinism':
      return 'basketball-darwinism';
    case 'cold-blooded':
      return 'cold-blooded';
    case 'triple-threat':
      return 'triple-threat';
    case 'oops-all-centers':
      return 'oops-all-centers';
    case 'hostile-takeover':
      return 'hostile-takeover';
    default:
      return null;
  }
}

export function gamecastBattleEventTextOf(
  event: HavocEvent | HavocBattleEvent,
  context: GamecastBattleEventNameContext,
): string {
  const name = (instanceId: string): string => context.playerName(instanceId);
  switch (event.kind) {
    case 'period-start':
      return `Start of ${gamecastPeriodLabel(event.period)}`;
    case 'period-end':
      return `End of ${gamecastPeriodLabel(event.period)}: ${context.homeName} ${String(event.homeScore)}, ${context.awayName} ${String(event.awayScore)}`;
    case 'possession-start':
      return `${sideTeamNameOf(context, event.offenseSide)} possession ${String(event.possessionId)}`;
    case 'shot-attempt':
      return `${name(event.shooterInstanceId)} ${event.made ? 'makes' : 'misses'} a ${event.shotKind} (${String(event.nominalPoints)} pts)`;
    case 'free-throw-attempt':
      return `${name(event.shooterInstanceId)} ${event.made ? 'makes' : 'misses'} a free throw${event.bonus ? ' (bonus)' : ''}`;
    case 'rebound':
      return `${name(event.playerInstanceId)} ${event.offensive ? 'offensive' : 'defensive'} rebound`;
    case 'assist':
      return `${name(event.assisterInstanceId)} assists ${name(event.scorerInstanceId)}`;
    case 'steal':
      return `${name(event.stealerInstanceId)} steal`;
    case 'block':
      return `${name(event.blockerInstanceId)} blocks ${name(event.shooterInstanceId)}`;
    case 'turnover':
      return `${name(event.playerInstanceId)} turnover`;
    case 'turnover-cancelled':
      return `${name(event.playerInstanceId)} turnover cancelled (Possession Refund)`;
    case 'foul': {
      const shooter =
        event.shooterInstanceId === null ? '' : ` on ${name(event.shooterInstanceId)}`;
      const bonus =
        event.freeThrowsAwarded > 0 ? `, ${String(event.freeThrowsAwarded)} free throws` : '';
      const technical = event.technicalFreeThrows > 0 ? ', technical free throw' : '';
      return `${name(event.foulerInstanceId)} foul${shooter}${bonus}${technical}`;
    }
    case 'substitution':
      return `${name(event.outInstanceId)} leaves (${event.reason}). ${name(event.inInstanceId)} enters`;
    case 'shot-clock-violation':
      return `${sideTeamNameOf(context, event.offenseSide)} shot-clock violation (${String(event.limitSeconds)}s)`;
    case 'extra-possession':
      return `Extra possession ${event.outcome} for ${name(event.ownerInstanceId)}`;
    case 'clone':
      return `Clone ${event.outcome}: ${name(event.cloneInstanceId)}${event.reason === null ? '' : ` (${event.reason})`}`;
    case 'time-lord':
      return `Time Lord: ${sideTeamNameOf(context, event.side)} full clock ${String(event.fullSeconds)}s, rebound clock ${String(event.reboundSeconds)}s (${event.source})`;
    case 'body-snatcher':
      return `Body Snatcher ${event.outcome}: ${name(event.ownerInstanceId)} takes ${name(event.targetInstanceId)}`;
    case 'great-equalizer':
      return `The Great Equalizer ${event.outcome}: ${String(event.cappedInstanceIds.length)} opponent${event.cappedInstanceIds.length === 1 ? '' : 's'} capped`;
    case 'four-point-dunk':
      return `${name(event.shooterInstanceId)} four-point dunk (+1)`;
    case 'golden-assist':
      return `${name(event.assisterInstanceId)} golden assist (+1)`;
    case 'heat-check':
      return `Heat Check ${event.outcome}`;
    case 'putback':
      return `Second Chance Jackpot ${event.outcome}`;
    case 'and-one-bonus':
      return `${name(event.shooterInstanceId)} and-one: +${String(event.bonusFreeThrows)} bonus free throw${event.bonusFreeThrows === 1 ? '' : 's'}`;
    case 'double-or-nothing-foul':
      return `${name(event.ownerInstanceId)} Double or Nothing: opponent granted ${String(event.freeThrowsGranted)} free throw${event.freeThrowsGranted === 1 ? '' : 's'} on the foul`;
    case 'possession-refund':
      return `${name(event.ownerInstanceId)} possession refund. Turnover cancelled`;
    case 'rebound-loop':
      return `${name(event.ownerInstanceId)} Rebound Loop #${String(event.reboundOrdinal)}: +${String(event.granted)} extra possession`;
    case 'bounty': {
      const blocked =
        event.blockedInstanceId === null ? '' : ` on ${name(event.blockedInstanceId)}`;
      return `The Bounty ${event.outcome}${blocked}`;
    }
    case 'foul-relief':
      return `${name(event.ownerInstanceId)} foul relief. Charged fouls now ${String(event.chargedFoulsAfter)}`;
    case 'roulette':
      return `${name(event.ownerInstanceId)} Basketball Roulette #${String(event.attemptOrdinal)}: rolled ${String(event.rolled)} on a ${String(event.nominal)}-point attempt`;
    case 'buzzer-bandit':
      return `Buzzer Bandit ${event.outcome}: ${name(event.ownerInstanceId)} with ${String(event.shotClockTenths / 10)}s on the clock`;
    case 'charity-casino':
      return event.outcome === 'made'
        ? `Charity Casino: ${name(event.ownerInstanceId)} made free throw worth 3`
        : `Charity Casino: ${name(event.ownerInstanceId)} missed free throw gifts the opponent 2 points`;
    case 'fusion-dance':
      return `Fusion Dance ${event.outcome}: ${name(event.ownerInstanceId)} fuses with ${name(event.donorInstanceId)}`;
    case 'darwinism':
      return `Basketball Darwinism: ${name(event.shooterInstanceId)} scoring ratings decay (−${String(event.shooterDecayAfter)})`;
    case 'cold-blooded':
      return event.outcome === 'consumed'
        ? `Cold Blooded payout: ${name(event.ownerInstanceId)} cashes a ${String(event.missStreak)}-miss streak`
        : event.outcome === 'penalty'
          ? `Cold Blooded: ${name(event.ownerInstanceId)} cold streak gifts the opponent a point`
          : `Cold Blooded: ${name(event.ownerInstanceId)} miss streak ${String(event.missStreak)}`;
    case 'triple-threat':
      return event.outcome === 'earned'
        ? `Triple Threat: ${name(event.ownerInstanceId)} completes the quarter trifecta (+6)`
        : event.outcome === 'reset'
          ? `Triple Threat: ${name(event.ownerInstanceId)} progress reset by a miss`
          : `Triple Threat: ${name(event.ownerInstanceId)} hits the ${event.shotClass ?? 'shot'}`;
    case 'oops-all-centers':
      return `Oops, All Centers!: ${name(event.ownerInstanceId)} turns five starters into 7'3" centers`;
    case 'hostile-takeover':
      return `Hostile Takeover ${event.outcome}: ${name(event.fromInstanceId)} trades ratings with ${name(event.toInstanceId)}`;
    case 'game-end':
      return `Final: ${context.homeName} ${String(event.homeScore)}, ${context.awayName} ${String(event.awayScore)}`;
  }
}

export function gamecastBattleAbilityLineOf(
  event: HavocBattleEvent,
  source: GamecastBattleAbilityNames,
): GamecastBattleAbilityLine | null {
  const mutationId = gamecastBattleEventMutationIdOf(event);
  if (mutationId === null || event.kind === 'turnover-cancelled') return null;
  const owner = 'ownerInstanceId' in event ? event.ownerInstanceId : null;
  const side = 'side' in event ? event.side : owner ? source.sides.get(owner) : undefined;
  const summary = gamecastBattleEventTextOf(event, {
    playerName: (id) => source.names.get(id) ?? 'Unknown player',
    homeName: source.homeName,
    awayName: source.awayName,
    humanSide: 'home',
  });
  const ownerName = owner ? source.names.get(owner) : undefined;
  return {
    key: `ability-${String(event.sequence)}`,
    period: event.period,
    clockSeconds: event.clockSeconds,
    side: side ?? null,
    ability: gamecastBattleMutationNameOf(mutationId),
    summary: ownerName && !summary.includes(ownerName) ? `${ownerName}: ${summary}` : summary,
  };
}

export function gamecastBattleAbilityLines(
  result: Pick<HavocBattleResult, 'home' | 'away'>,
  events: readonly HavocBattleEvent[],
): GamecastBattleAbilityLine[] {
  const source = gamecastBattleAbilityNames(result);
  return events.flatMap((event) => {
    const line = gamecastBattleAbilityLineOf(event, source);
    return line === null ? [] : [line];
  });
}

const ABILITY_LINE_LIMIT = 64;

export interface GamecastBattleAbilityFeed {
  readonly lines: readonly GamecastBattleAbilityLine[];
  readonly count: number;
}

/**
 * A monotonic cursor over one broadcast's ability feed. Playback reveals items
 * in order, so each advance appends only the new ability lines instead of
 * rescanning the visible prefix. The retained lines stay bounded; `count` keeps
 * the total number of activations shown.
 */
export interface GamecastBattleAbilityCursor {
  abilitiesAt(visibleCount: number): GamecastBattleAbilityFeed;
}

class AbilityAppender implements GamecastBattleAbilityCursor {
  private readonly items: readonly GamecastBattlePlaybackItem[];
  private readonly source: GamecastBattleAbilityNames;
  private lines: GamecastBattleAbilityLine[] = [];
  private count = 0;
  private revealed = 0;
  private feed: GamecastBattleAbilityFeed = { lines: this.lines, count: 0 };

  constructor(output: GamecastBattleOutput, items: readonly GamecastBattlePlaybackItem[]) {
    this.items = items;
    this.source = gamecastBattleAbilityNames(output.result);
  }

  abilitiesAt(visibleCount: number): GamecastBattleAbilityFeed {
    const revealedCount = clampedCursorCount(this.items.length, visibleCount);
    if (revealedCount < this.revealed) {
      this.lines = [];
      this.count = 0;
      this.revealed = 0;
      this.feed = { lines: this.lines, count: 0 };
    }
    if (revealedCount === this.revealed) return this.feed;
    for (let index = this.revealed; index < revealedCount; index += 1) {
      const event = this.items[index]?.event;
      if (event === undefined || event === null) continue;
      const line = gamecastBattleAbilityLineOf(event, this.source);
      if (line === null) continue;
      this.count += 1;
      this.lines.push(line);
      if (this.lines.length > ABILITY_LINE_LIMIT) this.lines.shift();
    }
    this.revealed = revealedCount;
    // Publish a snapshot so reactive consumers see a new value each advance.
    this.feed = { lines: [...this.lines], count: this.count };
    return this.feed;
  }
}

/** Create a resettable ability cursor for one broadcast. */
export function gamecastBattleAbilityCursor(
  output: GamecastBattleOutput,
  items: readonly GamecastBattlePlaybackItem[],
): GamecastBattleAbilityCursor {
  return new AbilityAppender(output, items);
}

export interface GamecastBattlePlaybackItem {
  key: string;
  kind: 'event' | 'scoring';
  period: number;
  clockSeconds: number;
  index: number;
  event: HavocBattleEvent | null;
  scoring: HavocBattleScoringEntry | null;
}

export interface GamecastBattleVisibleState {
  homeScore: number;
  awayScore: number;
  period: number;
  clockSeconds: number;
  events: HavocBattleEvent[];
  scoring: HavocBattleScoringEntry[];
}

/**
 * A fold cursor over one tape's playback items.
 *
 * Playback advances forward almost every frame, so folding only the newly
 * revealed items keeps each frame proportional to the advance instead of the
 * whole visible prefix. A backward seek (or a new tape) resets and rebuilds.
 * The returned arrays grow in place; callers treat them as read-only and
 * compare them by identity only to detect a reset.
 */
export interface GamecastBattlePlaybackFold {
  visibleAt(visibleCount: number): GamecastBattleVisibleState;
}

export interface GamecastBattleFeedLine {
  key: string;
  period: number;
  clockSeconds: number;
  side: HavocHomeAway;
  summary: string;
  points: number;
}

export interface GamecastBattleOutput {
  result: HavocBattleResult;
  tape: HavocBattleTape;
}

const DEFAULT_PERIOD_SECONDS = 720;

export function gamecastBattlePlaybackItems(tape: HavocBattleTape): GamecastBattlePlaybackItem[] {
  const items: GamecastBattlePlaybackItem[] = [];
  tape.events.forEach((event, index) => {
    items.push({
      key: `event-${String(event.sequence)}`,
      kind: 'event',
      period: event.period,
      clockSeconds: event.clockSeconds,
      index,
      event,
      scoring: null,
    });
  });
  tape.scoring.forEach((entry, index) => {
    items.push({
      key: `scoring-${String(entry.sequence)}`,
      kind: 'scoring',
      period: entry.period,
      clockSeconds: entry.clockSeconds,
      index,
      event: null,
      scoring: entry,
    });
  });
  items.sort(
    (left, right) =>
      left.period - right.period ||
      right.clockSeconds - left.clockSeconds ||
      (left.kind === right.kind ? left.index - right.index : left.kind === 'event' ? -1 : 1),
  );
  return items;
}

export function gamecastBattleVisibleItemCount(
  items: readonly GamecastBattlePlaybackItem[],
  progress: number,
): number {
  return gamecastRevealedCount(items, progress, (item) => item.kind === 'scoring');
}

class IncrementalFold implements GamecastBattlePlaybackFold {
  private readonly items: readonly GamecastBattlePlaybackItem[];
  private homeScore = 0;
  private awayScore = 0;
  private period = 1;
  private clockSeconds = DEFAULT_PERIOD_SECONDS;
  private events: HavocBattleEvent[] = [];
  private scoring: HavocBattleScoringEntry[] = [];
  private folded = 0;
  private view: GamecastBattleVisibleState;

  constructor(items: readonly GamecastBattlePlaybackItem[]) {
    this.items = items;
    this.view = {
      homeScore: 0,
      awayScore: 0,
      period: 1,
      clockSeconds: DEFAULT_PERIOD_SECONDS,
      events: this.events,
      scoring: this.scoring,
    };
  }

  /** Discard the fold and replay the prefix from the start. */
  private rebuild(count: number): GamecastBattleVisibleState {
    this.homeScore = 0;
    this.awayScore = 0;
    this.period = 1;
    this.clockSeconds = DEFAULT_PERIOD_SECONDS;
    this.events = [];
    this.scoring = [];
    this.folded = 0;
    this.advanceTo(count);
    return this.publish();
  }

  visibleAt(visibleCount: number): GamecastBattleVisibleState {
    const count = clampedCursorCount(this.items.length, visibleCount);
    if (count < this.folded) return this.rebuild(count);
    if (count > this.folded) {
      this.advanceTo(count);
      return this.publish();
    }
    return this.view;
  }

  private advanceTo(count: number): void {
    for (let index = this.folded; index < count; index += 1) {
      const item = this.items[index];
      if (item === undefined) continue;
      this.period = item.period;
      this.clockSeconds = item.clockSeconds;
      if (item.event !== null) this.events.push(item.event);
      if (item.scoring !== null) {
        this.scoring.push(item.scoring);
        if (item.scoring.kind !== 'bonus') {
          if (item.scoring.side === 'home') this.homeScore += item.scoring.points;
          else this.awayScore += item.scoring.points;
        }
      }
    }
    this.folded = count;
  }

  private publish(): GamecastBattleVisibleState {
    this.view = {
      homeScore: this.homeScore,
      awayScore: this.awayScore,
      period: this.period,
      clockSeconds: this.clockSeconds,
      // Snapshot the arrays so a later fold never mutates a shared view.
      events: this.events,
      scoring: this.scoring,
    };
    return this.view;
  }
}

/**
 * Create a resettable fold cursor for one tape.
 *
 * Prefer this over repeated {@link gamecastBattleVisibleState} calls when
 * playback advances monotonically: each advance processes only newly revealed
 * items. Backward seeks rebuild from zero, which keeps the result identical to
 * the full fold.
 */
export function gamecastBattlePlaybackFold(
  items: readonly GamecastBattlePlaybackItem[],
): GamecastBattlePlaybackFold {
  return new IncrementalFold(items);
}

export function gamecastBattleVisibleState(
  items: readonly GamecastBattlePlaybackItem[],
  visibleCount: number,
): GamecastBattleVisibleState {
  return new IncrementalFold(items).visibleAt(visibleCount);
}

export function gamecastBattleParticipantNames(
  output: Pick<GamecastBattleOutput, 'result'>,
): Map<string, string> {
  const names = new Map<string, string>();
  for (const team of [output.result.home, output.result.away]) {
    for (const participant of team.participants) {
      names.set(participant.instanceId, participant.displayName);
    }
  }
  return names;
}

function signedPoints(points: number): string {
  return points >= 0 ? `+${String(points)}` : String(points);
}

function feedSummary(entry: HavocBattleScoringEntry, names: ReadonlyMap<string, string>): string {
  const name = names.get(entry.actorInstanceId) ?? 'Unknown';
  if (entry.kind === 'bonus') {
    return `${entry.side === 'home' ? 'Home' : 'Away'} bonus ${signedPoints(entry.points)}`;
  }
  if (entry.kind === 'adjustment') {
    return `${name} adjustment ${signedPoints(entry.points)}`;
  }
  return `${name} ${signedPoints(entry.points)}`;
}

export function gamecastBattleFeedLineOf(
  item: GamecastBattlePlaybackItem,
  names: ReadonlyMap<string, string>,
): GamecastBattleFeedLine | null {
  if (item.scoring === null) return null;
  return {
    key: item.key,
    period: item.scoring.period,
    clockSeconds: item.scoring.clockSeconds,
    side: item.scoring.side,
    summary: feedSummary(item.scoring, names),
    points: item.scoring.points,
  };
}

export function gamecastBattleFeedLines(
  output: GamecastBattleOutput,
  items: readonly GamecastBattlePlaybackItem[],
  visibleCount: number,
): GamecastBattleFeedLine[] {
  return new FeedAppender(output, items).linesAt(visibleCount);
}

/**
 * A monotonic cursor over one broadcast's scoring feed. Playback reveals items
 * in order, so each advance appends only the new scoring entries instead of
 * rescanning the visible prefix.
 */
export interface GamecastBattleFeedCursor {
  linesAt(visibleCount: number): GamecastBattleFeedLine[];
}

class FeedAppender implements GamecastBattleFeedCursor {
  private readonly items: readonly GamecastBattlePlaybackItem[];
  private readonly names: ReadonlyMap<string, string>;
  private lines: GamecastBattleFeedLine[] = [];
  private revealed = 0;

  constructor(output: GamecastBattleOutput, items: readonly GamecastBattlePlaybackItem[]) {
    this.items = items;
    this.names = gamecastBattleParticipantNames(output);
  }

  linesAt(visibleCount: number): GamecastBattleFeedLine[] {
    const count = clampedCursorCount(this.items.length, visibleCount);
    if (count < this.revealed) {
      this.lines = [];
      this.revealed = 0;
    }
    if (count === this.revealed) return this.lines;
    for (let index = this.revealed; index < count; index += 1) {
      const item = this.items[index];
      if (item === undefined) continue;
      const line = gamecastBattleFeedLineOf(item, this.names);
      if (line !== null) this.lines.push(line);
    }
    this.revealed = count;
    // Publish a snapshot so reactive consumers see a new value each advance.
    return (this.lines = [...this.lines]);
  }
}

/** Create a resettable feed cursor for one broadcast. */
export function gamecastBattleFeedCursor(
  output: GamecastBattleOutput,
  items: readonly GamecastBattlePlaybackItem[],
): GamecastBattleFeedCursor {
  return new FeedAppender(output, items);
}
