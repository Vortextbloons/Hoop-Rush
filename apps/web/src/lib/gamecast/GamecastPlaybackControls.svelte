<script lang="ts">
  import type { Snippet } from 'svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import TogglePill from '#lib/components/ui/TogglePill.svelte';
  import type { GamecastPlaybackSpeed } from './gamecast-playback-lifecycle.svelte.js';

  let {
    paused,
    complete,
    ontoggle,
    onskip = null,
    oncontinue = null,
    continueLabel = null,
    continueDisabled = false,
    speed = 4,
    onspeedchange = null,
    skipDisabled = false,
    size = 'sm',
    leading = null,
    trailing = null,
  }: {
    paused: boolean;
    complete: boolean;
    ontoggle: () => void;
    onskip?: (() => void) | null;
    /** Primary next-step action shown at the top once playback finishes. */
    oncontinue?: (() => void) | null;
    continueLabel?: string | null;
    continueDisabled?: boolean;
    /** Current speed, shown as the active pill when `onspeedchange` is passed. */
    speed?: GamecastPlaybackSpeed;
    /** When passed, renders 1×/2×/4× speed pills that call this with the choice. */
    onspeedchange?: ((speed: GamecastPlaybackSpeed) => void) | null;
    skipDisabled?: boolean;
    size?: 'sm' | 'md';
    leading?: Snippet | null;
    trailing?: Snippet | null;
  } = $props();

  const speedOptions: readonly GamecastPlaybackSpeed[] = [1, 2, 4];
</script>

<div class="flex flex-wrap items-center gap-2">
  {@render leading?.()}
  {#if complete}
    {#if oncontinue !== null && continueLabel !== null}
      <Button {size} tone="primary" disabled={continueDisabled} onclick={oncontinue}>
        {continueLabel}
      </Button>
    {/if}
  {:else}
    <Button {size} tone="secondary" onclick={ontoggle}>{paused ? 'Resume' : 'Pause'}</Button>
    {@render trailing?.()}
    {#if onspeedchange !== null}
      <span class="bc-speed-group" role="group" aria-label="Playback speed">
        {#each speedOptions as option (option)}
          <TogglePill
            active={speed === option}
            aria-label={`Playback speed ${option} times`}
            onclick={() => onspeedchange?.(option)}
          >
            {option}×
          </TogglePill>
        {/each}
      </span>
    {/if}
    {#if onskip !== null}
      <Button {size} tone="secondary" disabled={skipDisabled} onclick={onskip}>
        Skip to final
      </Button>
    {/if}
  {/if}
</div>

<style>
  .bc-speed-group {
    display: inline-flex;
    flex-wrap: wrap;
    gap: 4px;
  }
</style>
