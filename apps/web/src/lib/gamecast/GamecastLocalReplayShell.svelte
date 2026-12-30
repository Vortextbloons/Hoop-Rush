<script lang="ts">
  import type { Snippet } from 'svelte';
  import { onMount, untrack } from 'svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import GamecastPlaybackControls from './GamecastPlaybackControls.svelte';
  import type { LocalGamecastPlayback } from './local-gamecast-playback.svelte.js';

  let {
    label,
    replayKey,
    total,
    playback,
    onfinished = null,
    children,
  }: {
    label: string;
    replayKey: string;
    total: number;
    playback: LocalGamecastPlayback;
    onfinished?: (() => void) | null;
    children: Snippet<[Snippet]>;
  } = $props();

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

{#snippet replayAction()}
  {#if playback.finished}
    <Button size="sm" tone="secondary" onclick={() => playback.replay()}>Replay</Button>
  {/if}
{/snippet}

<section aria-label={label}>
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
  {@render children(replayAction)}
</section>
