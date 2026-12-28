import {
  gamecastBattleAbilityCursor,
  gamecastBattleFeedCursor,
  gamecastBattlePlaybackFold,
  gamecastBattlePlaybackItems,
  type GamecastBattleAbilityCursor,
  type GamecastBattleAbilityLine,
  type GamecastBattleFeedCursor,
  type GamecastBattleFeedLine,
  type GamecastBattleOutput,
  type GamecastBattlePlaybackFold,
  type GamecastBattlePlaybackItem,
  type GamecastBattleVisibleState,
} from './gamecast-battle-playback';
import {
  gamecastBattleLiveBoxFold,
  type GamecastBattleLiveBoxFold,
  type GamecastBattleSideBox,
} from './gamecast-battle-view';

export interface GamecastBattlePlaybackFrame {
  readonly visible: GamecastBattleVisibleState;
  readonly feed: readonly GamecastBattleFeedLine[];
  readonly boxes: readonly GamecastBattleSideBox[];
  readonly abilities: readonly GamecastBattleAbilityLine[];
  readonly abilityCount: number;
}

/**
 * Append-only playback fold for recorded broadcasts. The cap-rush and havoc
 * broadcasts tick at 100ms; rebuilding the revealed prefix, feed, and boxes on
 * every tick is quadratic work. The shared cursors fold only newly revealed
 * items, keep the ability feed bounded, and publish snapshot arrays per frame.
 */
export class GamecastBattlePlaybackStream {
  readonly items: readonly GamecastBattlePlaybackItem[];
  private readonly fold: GamecastBattlePlaybackFold;
  private readonly feed: GamecastBattleFeedCursor;
  private readonly abilities: GamecastBattleAbilityCursor;
  private readonly boxes: GamecastBattleLiveBoxFold;

  constructor(output: GamecastBattleOutput) {
    this.items = gamecastBattlePlaybackItems(output.tape);
    this.fold = gamecastBattlePlaybackFold(this.items);
    this.feed = gamecastBattleFeedCursor(output, this.items);
    this.abilities = gamecastBattleAbilityCursor(output, this.items);
    this.boxes = gamecastBattleLiveBoxFold(output.result);
  }

  frame(visibleCount: number): GamecastBattlePlaybackFrame {
    const visible = this.fold.visibleAt(visibleCount);
    const abilities = this.abilities.abilitiesAt(visibleCount);
    return {
      visible: { ...visible, events: [...visible.events], scoring: [...visible.scoring] },
      feed: [...this.feed.linesAt(visibleCount)],
      boxes: this.boxes.boxesAt(visible),
      abilities: [...abilities.lines],
      abilityCount: abilities.count,
    };
  }
}
