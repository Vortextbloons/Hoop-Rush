<script lang="ts">
  import type { Snippet } from 'svelte';
  import {
    SLOT_INDEXES,
    SLOT_LABELS,
    courtSlotPositions,
    type CourtSlotPosition,
  } from '#lib/player-positions.js';

  export interface CourtSlotInfo {
    readonly index: number;
    readonly label: string;
    readonly position: CourtSlotPosition;
  }

  let {
    ariaLabel,
    mirrored = false,
    slotIdPrefix = null,
    class: className = '',
    style = '',
    slot,
  }: {
    ariaLabel: string;
    /** Flip the wings and bigs for rails that read the court from the other side. */
    mirrored?: boolean;
    /** When set, each slot wrapper gets `id="{slotIdPrefix}{index}"` for scroll/focus targets. */
    slotIdPrefix?: string | null;
    class?: string;
    style?: string;
    slot: Snippet<[info: CourtSlotInfo]>;
  } = $props();

  const positions = $derived(courtSlotPositions(mirrored));
</script>

<div class="court {className}" {style} role="group" aria-label={ariaLabel}>
  <span class="court-arc" aria-hidden="true"></span>
  <span class="court-key" aria-hidden="true"></span>
  <span class="court-rim" aria-hidden="true"></span>
  {#each SLOT_INDEXES as index (index)}
    {@const position = positions[index]!}
    <div
      class="court-slot"
      tabindex="-1"
      id={slotIdPrefix === null ? undefined : `${slotIdPrefix}${index}`}
      style:left={`${position.left}%`}
      style:top={`${position.top}%`}
    >
      {@render slot({ index, label: SLOT_LABELS[index], position })}
    </div>
  {/each}
</div>

<style>
  .court {
    position: relative;
    min-height: var(--court-min-height, 300px);
    overflow: hidden;
    border-radius: var(--court-radius-mobile, var(--court-radius, 0.625rem));
    background: var(--color-court-wood);
    background-image: repeating-linear-gradient(
      90deg,
      var(--court-grain, rgba(255, 255, 255, 0.07)) 0 2px,
      transparent 2px 64px
    );
    box-shadow: inset 0 0 70px var(--court-shade, rgba(78, 39, 6, 0.28));
  }
  @media (min-width: 640px) {
    .court {
      min-height: var(--court-min-height-sm, 410px);
      border-radius: var(--court-radius, 0.625rem);
    }
  }
  @media (min-width: 1024px) {
    .court {
      min-height: var(--court-min-height-lg, var(--court-min-height-sm, 410px));
    }
  }
  .court::before {
    content: '';
    position: absolute;
    left: var(--court-band-inset, 8%);
    right: var(--court-band-inset, 8%);
    top: -2px;
    height: var(--court-band-height, 65%);
    border: 2px solid var(--court-line, rgba(255, 255, 255, 0.68));
    border-top: 0;
  }
  .court-key {
    position: absolute;
    left: 50%;
    top: var(--court-key-top, -70px);
    width: var(--court-key-width, 150px);
    height: var(--court-key-height, 225px);
    transform: translateX(-50%);
    border: 2px solid
      var(--court-key-line, var(--court-line-soft, var(--court-line, rgba(255, 255, 255, 0.68))));
    border-radius: 0 0 var(--court-key-radius, 85px) var(--court-key-radius, 85px);
  }
  .court-arc {
    position: absolute;
    left: var(--court-arc-left, 17%);
    top: var(--court-arc-top, -42%);
    width: var(--court-arc-width, 66%);
    height: var(--court-arc-height, 88%);
    border: 2px solid var(--court-line, rgba(255, 255, 255, 0.68));
    border-radius: 50%;
  }
  .court-rim {
    position: absolute;
    z-index: 2;
    left: 50%;
    top: var(--court-rim-top, clamp(52px, 18%, 73px));
    width: var(--court-rim-width, clamp(40px, 14%, 52px));
    height: var(--court-rim-height, 12px);
    transform: translateX(-50%);
    border: 3px solid var(--color-court-rim);
    border-radius: 50%;
  }
  .court-slot {
    position: absolute;
    z-index: 3;
    width: var(--court-slot-width, 80px);
    transform: translate(-50%, -50%);
    text-align: center;
    scroll-margin-top: 3rem;
    scroll-margin-bottom: 5.5rem;
  }
  @media (min-width: 640px) {
    .court-slot {
      width: var(--court-slot-width-sm, 104px);
    }
  }
</style>
