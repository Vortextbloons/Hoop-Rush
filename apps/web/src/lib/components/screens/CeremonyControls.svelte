<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';
  import { ChevronLeft, ChevronRight, FastForward, Pause, Play } from '@lucide/svelte';
  import Button from '../ui/Button.svelte';
  import type { CeremonyDeck } from '#lib/ui/ceremony.svelte.js';

  let {
    deck,
    showDots = true,
    showPlayPause = true,
    showSkip = true,
    showStatus = true,
    prevLabel = 'Back',
    nextLabel = 'Next',
    finishLabel = 'Finish',
    playLabel = 'Auto-play',
    pauseLabel = 'Pause',
    skipLabel = 'Skip to recap',
    progressLabel = 'Ceremony progress',
    status,
    trailing = null,
    class: className = '',
    ...rest
  }: {
    deck: CeremonyDeck;
    showDots?: boolean;
    showPlayPause?: boolean;
    showSkip?: boolean;
    showStatus?: boolean;
    prevLabel?: string;
    nextLabel?: string;
    finishLabel?: string;
    playLabel?: string;
    pauseLabel?: string;
    skipLabel?: string;
    progressLabel?: string;
    /** Optional status override; defaults to the active step counter/label. */
    status?: string | null;
    trailing?: Snippet | null;
  } & HTMLAttributes<HTMLDivElement> = $props();

  const statusText = $derived(
    status ??
      (deck.total === 0
        ? ''
        : `${String(deck.index + 1)} / ${String(deck.total)}${
            deck.current?.label ? ` · ${deck.current.label}` : ''
          }`),
  );
  const currentDotState = $derived((dotIndex: number): 'done' | 'current' | 'upcoming' => {
    if (deck.isFinished || dotIndex < deck.index) return 'done';
    if (dotIndex === deck.index) return 'current';
    return 'upcoming';
  });
</script>

<div {...rest} class={['ui-ceremony-controls', className]}>
  {#if showDots && deck.total > 1}
    <ol class="ui-ceremony-dots" aria-label={progressLabel}>
      {#each deck.steps as step, dotIndex (step.id)}
        <li>
          <Button
            variant="surface"
            class="ui-ceremony-dot"
            data-state={currentDotState(dotIndex)}
            aria-label={`Go to ${step.label ?? `step ${String(dotIndex + 1)}`} (${String(
              dotIndex + 1,
            )} of ${String(deck.total)})`}
            aria-current={dotIndex === deck.index ? 'step' : undefined}
            onclick={() => deck.goTo(dotIndex)}
          ></Button>
        </li>
      {/each}
    </ol>
  {/if}

  <div class="ui-ceremony-controls-row">
    <div class="ui-ceremony-controls-cluster">
      <Button
        size="sm"
        tone="secondary"
        disabled={deck.isFirst}
        aria-label={prevLabel}
        onclick={() => deck.prev()}
      >
        <ChevronLeft size={15} aria-hidden="true" />
        {prevLabel}
      </Button>
      {#if showPlayPause}
        <Button
          size="sm"
          tone="secondary"
          aria-pressed={deck.isPlaying}
          disabled={deck.reducedMotion || deck.isFinished || deck.total === 0}
          aria-label={deck.isPlaying ? pauseLabel : playLabel}
          onclick={() => deck.togglePlay()}
        >
          {#if deck.isPlaying}
            <Pause size={14} aria-hidden="true" />
            {pauseLabel}
          {:else}
            <Play size={14} aria-hidden="true" />
            {playLabel}
          {/if}
        </Button>
      {/if}
    </div>

    {#if showStatus && statusText !== ''}
      <span class="ui-ceremony-status" aria-live="polite">{statusText}</span>
    {/if}

    <div class="ui-ceremony-controls-cluster ui-ceremony-controls-end">
      {#if trailing !== null}
        {@render trailing()}
      {/if}
      {#if showSkip && !deck.isFinished && deck.total > 0}
        <Button size="sm" tone="ghost" aria-label={skipLabel} onclick={() => deck.skipToRecap()}>
          <FastForward size={14} aria-hidden="true" />
          {skipLabel}
        </Button>
      {/if}
      <Button
        size="sm"
        tone="primary"
        disabled={deck.total === 0 || deck.isFinished}
        onclick={() => deck.next()}
      >
        {deck.isLast ? finishLabel : nextLabel}
        <ChevronRight size={15} aria-hidden="true" />
      </Button>
    </div>
  </div>
</div>

<style>
  .ui-ceremony-controls {
    display: grid;
    gap: 0.65rem;
    min-width: 0;
    color: var(--ui-ink, var(--color-foreground));
  }

  .ui-ceremony-dots {
    display: flex;
    gap: 0.3rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .ui-ceremony-dots li {
    flex: 1 1 0;
    min-width: 0;
  }

  :global(.ui-ceremony-dot) {
    display: block;
    width: 100%;
    height: 4px;
    padding: 0;
    border: 0;
    border-radius: var(--ui-pill-radius, 999px);
    background: color-mix(in srgb, var(--ui-line, var(--color-border)) 70%, transparent);
    cursor: pointer;
    transition:
      background-color 180ms ease,
      opacity 180ms ease;
  }

  :global(.ui-ceremony-dot[data-state='done']) {
    background: color-mix(in oklab, var(--ui-accent, var(--color-primary)) 62%, transparent);
  }

  :global(.ui-ceremony-dot[data-state='current']) {
    background: var(--ui-accent, var(--color-primary));
  }

  :global(.ui-ceremony-dot:focus-visible) {
    outline: 2px solid var(--ui-focus, var(--color-ring));
    outline-offset: 2px;
  }

  .ui-ceremony-controls-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem 0.75rem;
    min-width: 0;
  }

  .ui-ceremony-controls-cluster {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem;
    min-width: 0;
  }

  .ui-ceremony-controls-end {
    justify-content: flex-end;
    margin-left: auto;
  }

  .ui-ceremony-status {
    flex: 1 1 auto;
    min-width: 0;
    font-family: var(--ui-font-mono, var(--font-mono));
    font-size: 0.6875rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    color: var(--ui-muted, var(--color-muted-foreground));
    text-align: center;
    text-transform: uppercase;
  }

  @media (max-width: 540px) {
    .ui-ceremony-status {
      order: 3;
      flex-basis: 100%;
      text-align: left;
    }

    .ui-ceremony-controls-end {
      margin-left: 0;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    :global(.ui-ceremony-dot) {
      transition: none;
    }
  }
</style>
