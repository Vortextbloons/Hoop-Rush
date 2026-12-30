<script lang="ts">
  import type { Snippet } from 'svelte';
  import { onMount, untrack } from 'svelte';
  import type { HavocBattleResult, HavocBattleTape } from '@hoop-rush/data-contracts';
  import Button from '#lib/components/ui/Button.svelte';
  import GamecastBattleBroadcast from './GamecastBattleBroadcast.svelte';
  import GamecastPlaybackControls from './GamecastPlaybackControls.svelte';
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

  $effect(() => {
    const key = replayKey;
    const count = total;
    untrack(() => playback.sync(key, count));
  });

  onMount(() => {
    untrack(() => playback.sync(replayKey, total));
    const stop = playback.start();
    return stop;
  });

  const frame = $derived(activeStream.frame(playback.cursor));

  let finishedForKey: string | null = null;
  $effect(() => {
    if (!playback.finished) {
      finishedForKey = null;
      return;
    }
    if (finishedForKey === replayKey) return;
    finishedForKey = replayKey;
    onfinished?.();
  });
</script>

<section
  aria-label={gameNumber === undefined ? 'Game replay' : `Game ${String(gameNumber)} replay`}
>
  {#if !playback.finished}
    <div class="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1">
      <GamecastPlaybackControls
        paused={playback.paused}
        complete={false}
        ontoggle={() => playback.toggle()}
        onskip={() => playback.skip()}
        speed={playback.speed}
        onspeedchange={(speed) => playback.setSpeed(speed)}
      />
      <span class="text-xs text-muted-foreground">
        Your replay only. Pausing or skipping changes nothing else.
      </span>
    </div>
  {/if}
  <GamecastBattleBroadcast
    {result}
    {gameNumber}
    {frame}
    progress={playback.progress}
    {localSide}
    {minimal}
    {theme}
    {teamIdentity}
  >
    {#snippet actions()}
      {#if playback.finished}
        <Button size="sm" tone="secondary" onclick={() => playback.replay()}>Replay</Button>
      {/if}
    {/snippet}
  </GamecastBattleBroadcast>
</section>
