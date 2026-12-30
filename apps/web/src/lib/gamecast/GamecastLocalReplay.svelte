<script lang="ts">
  import type { HoopRushManifest } from '@hoop-rush/data-contracts';
  import { onMount, untrack } from 'svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import GamecastBroadcast from './GamecastBroadcast.svelte';
  import GamecastPlaybackControls from './GamecastPlaybackControls.svelte';
  import { gamecastFeedLines } from './gamecast-broadcast-view';
  import { gamecastVisibleState } from './gamecast-playback';
  import type { LocalGamecastPlayback } from './local-gamecast-playback.svelte.js';
  import type {
    GamecastParticipantId,
    GamecastPlayer,
    GamecastRecordedGame,
  } from './gamecast-types';

  let {
    output,
    localParticipantId,
    players = {},
    manifest = null,
    playback,
    onfinished = null,
  }: {
    output: GamecastRecordedGame;
    localParticipantId: GamecastParticipantId;
    players?: Record<string, GamecastPlayer>;
    manifest?: HoopRushManifest | null;
    /** Local-only player owned by the room; never writes to the room timeline. */
    playback: LocalGamecastPlayback;
    /** Fired once when this screen reaches the final frame (play or skip). */
    onfinished?: (() => void) | null;
  } = $props();

  const replayKey = $derived(`game-${String(output.gameNumber)}`);
  const total = $derived(output.tape.length);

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

  const visibleCount = $derived(playback.cursor);
  const visible = $derived(gamecastVisibleState(output, visibleCount));
  const feed = $derived(gamecastFeedLines(output, visibleCount));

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

<section aria-label={`Game ${String(output.gameNumber)} replay`}>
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
  <GamecastBroadcast
    {output}
    {visible}
    progress={playback.progress}
    {localParticipantId}
    {feed}
    {players}
    {manifest}
  >
    {#snippet actions()}
      {#if playback.finished}
        <Button size="sm" tone="secondary" onclick={() => playback.replay()}>Replay</Button>
      {/if}
    {/snippet}
  </GamecastBroadcast>
</section>
