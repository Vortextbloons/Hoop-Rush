<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HavocBattleResult, HavocBattleTape } from '@hoop-rush/data-contracts';
  import GamecastBattleBroadcast from './GamecastBattleBroadcast.svelte';
  import GamecastLocalReplayShell from './GamecastLocalReplayShell.svelte';
  import { GamecastBattlePlaybackStream } from './gamecast-battle-stream.js';
  import type { LocalGamecastPlayback } from './local-gamecast-playback.svelte.js';

  let {
    result,
    tape,
    replayKey,
    gameNumber = undefined,
    localSide,
    minimal = false,
    theme = 'havoc',
    teamIdentity = undefined,
    playback,
    onfinished = null,
  }: {
    result: HavocBattleResult;
    tape: HavocBattleTape;
    /** Stable identity for this tape; a new key rewinds the local replay. */
    replayKey: string;
    gameNumber?: number;
    localSide: 'home' | 'away';
    minimal?: boolean;
    theme?: 'havoc' | 'duel';
    teamIdentity?: Snippet<['home' | 'away']>;
    /** Local-only player owned by the room; never writes to the room timeline. */
    playback: LocalGamecastPlayback;
    /** Fired once when this screen reaches the final frame (play or skip). */
    onfinished?: (() => void) | null;
  } = $props();

  // The stream folds incrementally per tape; rebuild it only for a new tape
  // identity, and let its cursors rebuild themselves on a local replay.
  let streamTape: HavocBattleTape | null = null;
  let streamResult: HavocBattleResult | null = null;
  let stream: GamecastBattlePlaybackStream | null = null;
  const activeStream = $derived.by(() => {
    if (stream === null || streamTape !== tape || streamResult !== result) {
      streamTape = tape;
      streamResult = result;
      stream = new GamecastBattlePlaybackStream({ result, tape });
    }
    return stream;
  });
  const total = $derived(activeStream.items.length);
  const frame = $derived(activeStream.frame(playback.cursor));
</script>

<GamecastLocalReplayShell
  label={gameNumber === undefined ? 'Game replay' : `Game ${String(gameNumber)} replay`}
  {replayKey}
  {total}
  {playback}
  {onfinished}
>
  {#snippet children(actions)}
    <GamecastBattleBroadcast
      {result}
      {gameNumber}
      {frame}
      progress={playback.progress}
      {localSide}
      {minimal}
      {theme}
      {teamIdentity}
      {actions}
    />
  {/snippet}
</GamecastLocalReplayShell>
