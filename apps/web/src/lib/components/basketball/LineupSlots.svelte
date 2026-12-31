<script lang="ts">
  import { Check, ChevronDown, X } from '@lucide/svelte';
  import { slide } from 'svelte/transition';
  import type { LineupSlotPlayer } from '#lib/ui/player-view.js';
  import { flipDurationMs } from '#lib/ui/motion.js';
  import Button from '../ui/Button.svelte';
  import PlayerPortrait from './PlayerPortrait.svelte';
  import RatingRing from './RatingRing.svelte';

  const slideDuration = flipDurationMs();

  let {
    players,
    startingFive,
    slotLabels = ['PG', 'SG', 'SF', 'PF', 'C'],
    kicker = 'Starting five',
    title = 'Who starts tonight?',
    description = '',
    emptySlotLabel = 'Open slot',
    injuredNote = 'auto-replaced in the game plan',
    disabled = false,
    onSwapSlot,
    class: className = '',
  }: {
    players: readonly LineupSlotPlayer[];
    startingFive: readonly string[];
    slotLabels?: readonly string[];
    kicker?: string;
    title?: string;
    description?: string;
    emptySlotLabel?: string;
    injuredNote?: string;
    disabled?: boolean;
    onSwapSlot: (slot: number, playerId: string) => void;
    class?: string;
  } = $props();

  let activeSlot = $state<number | null>(null);

  const playerById = $derived(new Map<string, LineupSlotPlayer>(players.map((p) => [p.id, p])));
  const injuredSet = $derived(
    new Set(players.filter((player) => player.injured === true).map((player) => player.id)),
  );
  const injuredStarterNames = $derived(
    startingFive
      .map((playerId) => playerById.get(playerId))
      .filter(
        (player): player is LineupSlotPlayer => player !== undefined && injuredSet.has(player.id),
      )
      .map((player) => player.name),
  );
  const activePlayerId = $derived(activeSlot === null ? null : (startingFive[activeSlot] ?? null));
  const pickerPlayers = $derived(
    [...players].sort(
      (left, right) =>
        Number(startingFive.includes(right.id)) - Number(startingFive.includes(left.id)) ||
        (right.minutes ?? 0) - (left.minutes ?? 0) ||
        right.overall - left.overall ||
        left.name.localeCompare(right.name),
    ),
  );

  function toggleSlot(slot: number): void {
    if (disabled) return;
    activeSlot = activeSlot === slot ? null : slot;
  }

  function choosePlayer(playerId: string): void {
    if (activeSlot === null || disabled) return;
    onSwapSlot(activeSlot, playerId);
    activeSlot = null;
  }

  function starterSlotOf(playerId: string): number {
    return startingFive.indexOf(playerId);
  }
</script>

<section class={['lineup-slots-section', className]} aria-label="Starting five">
  <div class="lineup-head">
    <div class="lineup-head-left">
      <p class="lineup-kicker">{kicker}</p>
      <h3 class="lineup-title">{title}</h3>
    </div>
    {#if description !== ''}
      <p class="lineup-description">{description}</p>
    {:else}
      <p class="lineup-description">Click any starter card to swap.</p>
    {/if}
  </div>

  <div class="lineup-slot-grid">
    {#each slotLabels as slotLabel, slot (slotLabel)}
      {@const playerId = startingFive[slot] ?? null}
      {@const player = playerId === null ? null : (playerById.get(playerId) ?? null)}
      {@const injured = player !== null && injuredSet.has(player.id)}
      {@const isActive = activeSlot === slot}
      <Button
        variant="surface"
        class="lineup-slot"
        data-injured={injured ? 'true' : undefined}
        aria-pressed={isActive}
        aria-label={player === null
          ? `${slotLabel} slot open. Tap to choose a starter.`
          : `${slotLabel} slot: ${player.name}, ${player.overall} overall, ${player.minutes ?? 0} minutes${injured ? ', injured' : ''}. Tap to swap.`}
        {disabled}
        onclick={() => toggleSlot(slot)}
      >
        {#if player !== null}
          {#key player.id}
            <span class="slot-art ui-enter-fast" aria-hidden="true">
              <PlayerPortrait
                playerId={player.portraitId ?? player.id}
                descriptor={player.portrait}
                displayName={player.name}
                variant="cutout"
                frame="card"
                eager
              />
            </span>
            <span class="slot-art-fade" aria-hidden="true"></span>
            <span class="slot-content ui-enter-fast">
              <span class="slot-top">
                <span class="slot-pos">{slotLabel}</span>
                <span class="slot-right">
                  <span class="slot-min">{player.minutes ?? 0}<small>m</small></span>
                  <span class="slot-chevron" aria-hidden="true">
                    <ChevronDown size={13} />
                  </span>
                </span>
              </span>
              <strong class="slot-name">{player.name}</strong>
              <span class="slot-meta">
                <span class="slot-meta-pos">{player.positionLabel}</span>
                <RatingRing overall={player.overall} size="xs" />
                {#if injured}
                  <span class="slot-out">Out</span>
                {/if}
              </span>
            </span>
          {/key}
        {:else}
          <span class="slot-empty-wrap">
            <span class="slot-pos">{slotLabel}</span>
            <span class="slot-empty">{emptySlotLabel}</span>
          </span>
        {/if}
      </Button>
    {/each}
  </div>

  {#if injuredStarterNames.length > 0}
    <p class="lineup-injury ui-enter-fast">
      Injured starter{injuredStarterNames.length === 1 ? '' : 's'}
      {injuredNote}: {injuredStarterNames.join(', ')}.
    </p>
  {/if}

  {#if activeSlot !== null}
    <div
      transition:slide={{ duration: slideDuration }}
      class="lineup-picker"
      role="group"
      aria-label={`Choose ${slotLabels[activeSlot] ?? ''} starter`}
    >
      <div class="lineup-picker-head">
        <div>
          <p class="lineup-kicker lineup-picker-kicker">Change starter</p>
          <h4 class="lineup-picker-title">Choose {slotLabels[activeSlot] ?? ''}</h4>
        </div>
        <Button size="sm" tone="ghost" onclick={() => (activeSlot = null)}>
          <X size={14} aria-hidden="true" /> Close
        </Button>
      </div>
      <div class="lineup-options">
        {#each pickerPlayers as player (player.id)}
          {@const slotIndex = starterSlotOf(player.id)}
          {@const current = player.id === activePlayerId}
          {@const injured = injuredSet.has(player.id)}
          <Button
            variant="surface"
            class="lineup-option"
            aria-pressed={current}
            {disabled}
            onclick={() => choosePlayer(player.id)}
          >
            <span class="lineup-option-avatar">
              <PlayerPortrait
                playerId={player.portraitId ?? player.id}
                descriptor={player.portrait}
                displayName={player.name}
                variant="circle"
              />
            </span>
            <span class="lineup-option-text">
              <strong class="lineup-option-name">{player.name}</strong>
              <span class="lineup-option-meta">
                <span>{player.positionLabel}</span>
                <RatingRing overall={player.overall} size="xs" />
                <span>{player.minutes ?? 0}m</span>
              </span>
              <span class="lineup-option-tags">
                {#if injured}
                  <span class="option-tag" data-kind="out">Out</span>
                {/if}
                {#if slotIndex >= 0}
                  <span class="option-tag" data-kind="starter">
                    {slotLabels[slotIndex] ?? 'Slot'}
                  </span>
                {:else}
                  <span class="option-tag">Bench</span>
                {/if}
                {#each player.badges ?? [] as badge (badge.label)}
                  <span class="option-tag" data-kind={badge.kind ?? 'neutral'}>{badge.label}</span>
                {/each}
              </span>
            </span>
            {#if current}
              <Check size={16} class="lineup-option-check" aria-hidden="true" />
            {/if}
          </Button>
        {/each}
      </div>
    </div>
  {/if}
</section>

<style>
  .lineup-slots-section {
    display: grid;
    min-width: 0;
    gap: 0.45rem;
  }

  .lineup-head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.35rem 0.75rem;
  }

  .lineup-head-left {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.45rem;
  }

  .lineup-kicker {
    margin: 0;
    color: var(--ui-accent-text, var(--ui-accent));
    font-family: var(--ui-font-mono, var(--font-mono));
    font-size: 0.64rem;
    font-weight: 800;
    letter-spacing: 0.08em;
    line-height: 1.2;
    text-transform: uppercase;
  }

  .lineup-title {
    margin: 0;
    color: var(--ui-ink, #f3f1eb);
    font-family: var(--ui-font-display, var(--font-display));
    font-size: 1.2rem;
    font-weight: 800;
    line-height: 1;
    text-transform: uppercase;
  }

  .lineup-description {
    margin: 0;
    color: var(--ui-dim, #818a9a);
    font-size: 0.72rem;
    line-height: 1.25;
  }

  .lineup-slot-grid {
    display: grid;
    min-width: 0;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.45rem;
  }

  .lineup-slot-grid > :global(button.ui-surface-action:last-child:nth-child(odd)) {
    grid-column: 1 / -1;
  }

  @media (min-width: 820px) {
    .lineup-slot-grid {
      grid-template-columns: repeat(5, minmax(0, 1fr));
    }

    .lineup-slot-grid > :global(button.ui-surface-action:last-child:nth-child(odd)) {
      grid-column: auto;
    }
  }

  :global(.lineup-slot) {
    position: relative;
    display: flex;
    align-items: stretch;
    min-width: 0;
    min-height: 4.9rem;
    padding: 0;
    overflow: hidden;
    border: 1px solid var(--ui-line, rgb(243 241 235 / 0.12));
    border-top: 2px solid color-mix(in oklab, var(--ui-accent) 72%, transparent);
    border-radius: 0.38rem;
    background: linear-gradient(
      135deg,
      color-mix(in oklab, var(--ui-accent) 12%, var(--ui-surface-2, #171b23)) 0%,
      color-mix(in oklab, var(--ui-surface-1, #11141a) 96%, black) 62%
    );
    color: var(--ui-ink, #f3f1eb);
    text-align: left;
    cursor: pointer;
    outline: none;
    transition:
      border-color 140ms ease,
      background-color 140ms ease,
      box-shadow 140ms ease;
  }

  :global(.lineup-slot:hover:not(:disabled)) {
    border-color: var(--ui-accent-border, var(--ui-accent));
    box-shadow: 0 8px 20px -14px color-mix(in oklab, var(--ui-accent) 55%, transparent);
  }

  :global(.lineup-slot:focus-visible) {
    outline: 2px solid var(--ui-select-bg, #ffda46);
    outline-offset: 2px;
  }

  :global(.lineup-slot[aria-pressed='true']) {
    border-color: var(--ui-select-bg, #ffda46);
    border-top-color: var(--ui-select-bg, #ffda46);
    background: var(--ui-select-bg, #ffda46);
    color: var(--ui-select-fg, #090b0f);
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.45),
      0 8px 20px -12px color-mix(in oklab, var(--ui-select-bg, #ffda46) 80%, transparent);
  }

  :global(.lineup-slot:disabled) {
    cursor: wait;
    opacity: 0.62;
  }

  :global(.lineup-slot[data-injured='true']) .slot-art {
    filter: grayscale(0.55) brightness(0.82);
  }

  .slot-art {
    position: absolute;
    inset: 0.15rem auto 0 -0.2rem;
    z-index: 1;
    width: 4.9rem;
    pointer-events: none;
    transition: transform 180ms cubic-bezier(0.22, 1, 0.36, 1);
  }

  :global(.lineup-slot:hover:not(:disabled)) .slot-art {
    transform: scale(1.04);
  }

  .slot-art
    :global(
      .hs-portrait[data-variant='cutout'][data-frame='card'] .hs-portrait-img[data-nba='false']
    ) {
    border: 0;
    border-radius: 0;
    box-shadow: none;
    aspect-ratio: auto;
  }

  .slot-art :global(.hs-portrait[data-frame='card'] .hs-portrait-crest) {
    border: 0;
    border-radius: 0;
    box-shadow: none;
    background: transparent;
  }

  .slot-art :global(.hs-portrait[data-frame='card'] .hs-portrait-crest-initials) {
    font-size: 1.75rem;
    opacity: 0.45;
  }

  .slot-art-fade {
    position: absolute;
    inset: 0;
    z-index: 2;
    background: linear-gradient(
      90deg,
      transparent 0%,
      transparent 22%,
      color-mix(in oklab, var(--ui-surface-1, #11141a) 82%, transparent) 44%,
      color-mix(in oklab, var(--ui-surface-1, #11141a) 96%, black) 60%
    );
    pointer-events: none;
  }

  :global(.lineup-slot[aria-pressed='true']) .slot-art-fade {
    background: linear-gradient(
      90deg,
      transparent 0%,
      transparent 22%,
      color-mix(in oklab, var(--ui-select-bg, #ffda46) 86%, transparent) 44%,
      var(--ui-select-bg, #ffda46) 60%
    );
  }

  .slot-content {
    position: relative;
    z-index: 3;
    display: grid;
    flex: 1;
    min-width: 0;
    align-content: space-between;
    gap: 0.16rem;
    padding: 0.42rem 0.5rem 0.4rem 3.85rem;
  }

  .slot-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.25rem;
  }

  .slot-pos {
    display: inline-flex;
    align-items: center;
    padding: 0.08rem 0.3rem;
    border-radius: 0.18rem;
    background: color-mix(in oklab, var(--ui-surface-well, #080a0e) 82%, transparent);
    color: var(--ui-accent-text, var(--ui-accent));
    font-family: var(--ui-font-mono, var(--font-mono));
    font-size: 0.6rem;
    font-weight: 800;
    letter-spacing: 0.06em;
    line-height: 1.2;
  }

  :global(.lineup-slot[aria-pressed='true']) .slot-pos {
    background: var(--ui-select-fg, #090b0f);
    color: var(--ui-select-bg, #ffda46);
  }

  .slot-right {
    display: inline-flex;
    align-items: center;
    gap: 0.18rem;
  }

  .slot-min {
    color: var(--ui-ink, #f3f1eb);
    font-family: var(--ui-font-display, var(--font-display));
    font-size: 1.08rem;
    font-weight: 800;
    line-height: 1;
    font-variant-numeric: tabular-nums;
  }

  .slot-min small {
    color: var(--ui-muted, #a8b0be);
    font-family: var(--ui-font-mono, var(--font-mono));
    font-size: 0.56rem;
    font-weight: 700;
  }

  :global(.lineup-slot[aria-pressed='true']) .slot-min {
    color: var(--ui-select-fg, #090b0f);
  }

  :global(.lineup-slot[aria-pressed='true']) .slot-min small {
    color: color-mix(in oklab, var(--ui-select-fg, #090b0f) 72%, transparent);
  }

  .slot-chevron {
    display: grid;
    place-items: center;
    color: var(--ui-dim, #818a9a);
    transition:
      transform 200ms cubic-bezier(0.22, 1, 0.36, 1),
      color 160ms ease;
  }

  :global(.lineup-slot[aria-pressed='true']) .slot-chevron {
    color: var(--ui-select-fg, #090b0f);
    transform: rotate(180deg);
  }

  .slot-name {
    overflow: hidden;
    color: var(--ui-ink, #f3f1eb);
    font-family: var(--ui-font-display, var(--font-display));
    font-size: 1.05rem;
    font-weight: 800;
    line-height: 1.02;
    letter-spacing: 0.015em;
    text-transform: uppercase;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  :global(.lineup-slot[aria-pressed='true']) .slot-name {
    color: var(--ui-select-fg, #090b0f);
  }

  .slot-meta {
    display: flex;
    align-items: center;
    gap: 0.28rem;
    min-width: 0;
    color: var(--ui-muted, #a8b0be);
    font-family: var(--ui-font-mono, var(--font-mono));
    font-size: 0.58rem;
    line-height: 1.1;
  }

  .slot-meta-pos {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  :global(.lineup-slot[aria-pressed='true']) .slot-meta {
    color: color-mix(in oklab, var(--ui-select-fg, #090b0f) 74%, transparent);
  }

  .slot-out {
    padding: 0.04rem 0.22rem;
    border-radius: 0.14rem;
    background: color-mix(in oklab, var(--ui-bad, #ef4d4d) 24%, transparent);
    color: color-mix(in oklab, var(--ui-bad, #ef4d4d) 55%, white);
    font-size: 0.52rem;
    font-weight: 800;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .slot-empty-wrap {
    display: flex;
    flex: 1;
    align-items: center;
    gap: 0.5rem;
    padding: 0.55rem 0.65rem;
  }

  .slot-empty {
    color: var(--ui-muted, #a8b0be);
    font-size: 0.72rem;
  }

  .lineup-injury {
    margin: 0;
    padding: 0.32rem 0.58rem;
    border: 1px solid color-mix(in oklab, var(--ui-bad, #ef4d4d) 34%, transparent);
    border-radius: 0.26rem;
    background: color-mix(in oklab, var(--ui-bad, #ef4d4d) 10%, transparent);
    color: color-mix(in oklab, var(--ui-bad, #ef4d4d) 50%, white);
    font-size: 0.72rem;
    line-height: 1.3;
  }

  .lineup-picker {
    display: grid;
    gap: 0.5rem;
    padding: 0.65rem;
    border: 1px solid var(--ui-accent-border, var(--ui-accent));
    border-top: 2px solid var(--ui-select-bg, #ffda46);
    border-radius: 0.38rem;
    background:
      radial-gradient(
        65% 120% at 4% 0%,
        color-mix(in oklab, var(--ui-select-bg, #ffda46) 11%, transparent) 0%,
        transparent 68%
      ),
      color-mix(in oklab, var(--ui-surface-1, #11141a) 97%, black);
  }

  .lineup-picker-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.45rem;
  }

  .lineup-picker-kicker {
    color: var(--ui-select-bg, #ffda46);
  }

  .lineup-picker-title {
    margin: 0;
    color: var(--ui-ink, #f3f1eb);
    font-family: var(--ui-font-display, var(--font-display));
    font-size: 1.15rem;
    font-weight: 800;
    line-height: 1;
    text-transform: uppercase;
  }

  .lineup-options {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(12rem, 1fr));
    gap: 0.35rem;
  }

  :global(.lineup-option) {
    display: flex;
    min-width: 0;
    align-items: center;
    gap: 0.48rem;
    padding: 0.38rem 0.5rem;
    border: 1px solid var(--ui-line-soft, rgb(243 241 235 / 0.08));
    border-radius: 0.3rem;
    background: color-mix(in oklab, var(--ui-surface-2, #171b23) 82%, transparent);
    color: var(--ui-ink, #f3f1eb);
    text-align: left;
    cursor: pointer;
    outline: none;
  }

  :global(.lineup-option:hover:not(:disabled)) {
    border-color: var(--ui-accent-border, var(--ui-accent));
    background: color-mix(in oklab, var(--ui-surface-3, #202530) 95%, transparent);
  }

  :global(.lineup-option:focus-visible) {
    outline: 2px solid var(--ui-select-bg, #ffda46);
    outline-offset: 2px;
  }

  :global(.lineup-option[aria-pressed='true']) {
    border-color: var(--ui-select-bg, #ffda46);
    background: color-mix(in oklab, var(--ui-select-bg, #ffda46) 14%, var(--ui-surface-2, #171b23));
  }

  :global(.lineup-option:disabled) {
    cursor: wait;
    opacity: 0.6;
  }

  .lineup-option-avatar {
    display: block;
    width: 2.1rem;
    height: 2.1rem;
    flex: none;
    overflow: hidden;
    border-radius: 999px;
    background: var(--ui-surface-2, #171b23);
  }

  .lineup-option-text {
    display: grid;
    min-width: 0;
    flex: 1;
    gap: 0.1rem;
    text-align: left;
  }

  .lineup-option-name {
    overflow: hidden;
    color: var(--ui-ink, #f3f1eb);
    font-size: 0.78rem;
    font-weight: 700;
    line-height: 1.15;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .lineup-option-meta {
    display: flex;
    align-items: center;
    gap: 0.3rem;
    color: var(--ui-muted, #a8b0be);
    font-family: var(--ui-font-mono, var(--font-mono));
    font-size: 0.6rem;
  }

  .lineup-option-tags {
    display: flex;
    flex-wrap: wrap;
    gap: 0.2rem;
    margin-top: 0.08rem;
  }

  :global(.lineup-option) :global(.lineup-option-check) {
    flex: none;
    color: var(--ui-select-bg, #ffda46);
  }

  .option-tag {
    display: inline-flex;
    align-items: center;
    padding: 0.04rem 0.24rem;
    border-radius: 0.14rem;
    background: color-mix(in oklab, var(--ui-ink, #f3f1eb) 8%, transparent);
    color: var(--ui-muted, #a8b0be);
    font-family: var(--ui-font-mono, var(--font-mono));
    font-size: 0.54rem;
    font-weight: 800;
    letter-spacing: 0.03em;
    line-height: 1.2;
    text-transform: uppercase;
  }

  .option-tag[data-kind='starter'] {
    background: color-mix(in oklab, var(--ui-accent) 24%, transparent);
    color: var(--ui-accent-text, var(--ui-ink));
  }

  .option-tag[data-kind='out'] {
    background: color-mix(in oklab, var(--ui-bad, #ef4d4d) 22%, transparent);
    color: color-mix(in oklab, var(--ui-bad, #ef4d4d) 50%, white);
  }

  /* Keep the portrait figure clear of the name: the art box used to extend
     past the content's left padding, covering first letters. */
  .slot-art {
    width: 3.9rem;
  }
  .slot-content {
    padding-left: 4.15rem;
  }
  .slot-name {
    line-height: 1.12;
  }
  @media (max-width: 819px) {
    .slot-art {
      width: 3.2rem;
    }
    .slot-content {
      padding-left: 3.4rem;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    :global(.lineup-slot),
    .slot-art,
    .slot-chevron {
      transition: none;
    }
  }
</style>
