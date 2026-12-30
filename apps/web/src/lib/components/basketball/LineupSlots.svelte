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
    description = 'Pick a slot, then tap a player. Starters stay starters even when a reserve plays more minutes.',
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
    <div>
      <p class="lineup-kicker">{kicker}</p>
      <h3 class="lineup-title">{title}</h3>
    </div>
    {#if description !== ''}
      <p class="lineup-description">{description}</p>
    {/if}
  </div>

  <div class="lineup-slot-grid">
    {#each slotLabels as slotLabel, slot (slotLabel)}
      {@const playerId = startingFive[slot] ?? null}
      {@const player = playerId === null ? null : (playerById.get(playerId) ?? null)}
      {@const injured = player !== null && injuredSet.has(player.id)}
      {@const isActive = activeSlot === slot}
      <button
        type="button"
        class="lineup-slot"
        aria-pressed={isActive}
        aria-label={player === null
          ? `${slotLabel} slot open. Tap to choose a starter.`
          : `${slotLabel} slot: ${player.name}, ${player.overall} overall, ${player.minutes ?? 0} minutes${injured ? ', injured' : ''}. Tap to change.`}
        {disabled}
        onclick={() => toggleSlot(slot)}
      >
        <span class="slot-top">
          <span class="slot-pos">{slotLabel}</span>
          <span class="slot-min">{player?.minutes ?? 0}<small>m</small></span>
        </span>
        {#if player !== null}
          {#key player.id}
            <span class="slot-body ui-enter-fast">
              <span class="slot-portrait">
                <PlayerPortrait
                  playerId={player.portraitId ?? player.id}
                  descriptor={player.portrait}
                  displayName={player.name}
                  variant="circle"
                />
              </span>
              <span class="slot-id">
                <strong class="slot-name">{player.name}</strong>
                <span class="slot-meta">
                  {player.positionLabel}
                  <RatingRing overall={player.overall} size="xs" />
                </span>
              </span>
            </span>
          {/key}
          {#if injured}
            <span class="slot-flag">Out · {injuredNote}</span>
          {:else if isActive}
            <span class="slot-flag">Choose replacement</span>
          {:else}
            <span class="slot-flag">Tap to swap</span>
          {/if}
        {:else}
          <span class="slot-empty">{emptySlotLabel}</span>
        {/if}
        <span class="slot-chevron" aria-hidden="true">
          <ChevronDown size={14} />
        </span>
      </button>
    {/each}
  </div>

  {#if injuredStarterNames.length > 0}
    <p class="lineup-injury ui-enter-fast">
      Injured starter{injuredStarterNames.length === 1 ? '' : 's'} auto-replaced in the game plan: {injuredStarterNames.join(
        ', ',
      )}.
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
          <button
            type="button"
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
                    Starter · {slotLabels[slotIndex] ?? 'Slot'}
                  </span>
                {:else}
                  <span class="option-tag">Reserve</span>
                {/if}
                {#each player.badges ?? [] as badge (badge.label)}
                  <span class="option-tag" data-kind={badge.kind ?? 'neutral'}>{badge.label}</span>
                {/each}
              </span>
            </span>
            {#if current}
              <Check size={16} class="lineup-option-check" aria-hidden="true" />
            {/if}
          </button>
        {/each}
      </div>
    </div>
  {/if}
</section>

<style>
  .lineup-slots-section {
    display: grid;
    min-width: 0;
    gap: 0.625rem;
  }

  .lineup-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .lineup-kicker {
    margin: 0;
    color: var(--ui-muted, #a8b0be);
    font-family: var(--ui-font-body, var(--font-sans));
    font-size: var(--ui-text-label, 0.75rem);
    font-weight: 600;
    letter-spacing: 0.01em;
    line-height: 1.3;
  }

  .lineup-title {
    margin: 0;
    color: var(--ui-ink, #f3f1eb);
    font-family: var(--ui-font-display, var(--font-display));
    font-size: 1.35rem;
    font-weight: 800;
    line-height: 1;
    text-transform: uppercase;
  }

  .lineup-description {
    margin: 0;
    max-width: 42ch;
    color: var(--ui-muted, #a8b0be);
    font-size: 0.72rem;
    line-height: 1.35;
  }

  .lineup-slot-grid {
    display: grid;
    min-width: 0;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.45rem;
  }

  .lineup-slot-grid > button:last-child:nth-child(odd) {
    grid-column: 1 / -1;
  }

  @media (min-width: 720px) {
    .lineup-slot-grid {
      grid-template-columns: repeat(5, minmax(0, 1fr));
    }

    .lineup-slot-grid > button:last-child:nth-child(odd) {
      grid-column: auto;
    }
  }

  .lineup-slot {
    position: relative;
    display: grid;
    min-width: 0;
    gap: 0.4rem;
    padding: 0.5rem;
    border: 1px solid var(--ui-line, rgb(243 241 235 / 0.11));
    border-radius: 0.32rem;
    background: linear-gradient(
      180deg,
      color-mix(in oklab, var(--ui-surface-2, #171b23) 92%, white) 0%,
      color-mix(in oklab, var(--ui-surface-1, #11141a) 94%, black) 100%
    );
    color: var(--ui-ink, #f3f1eb);
    text-align: left;
    cursor: pointer;
    outline: none;
    transition:
      border-color 120ms ease,
      background-color 120ms ease,
      transform 120ms ease;
  }

  .lineup-slot:hover:not(:disabled) {
    border-color: var(--ui-accent-border, var(--ui-accent));
    background: linear-gradient(
      180deg,
      color-mix(in oklab, var(--ui-surface-2) 80%, white) 0%,
      var(--ui-surface-1) 100%
    );
  }

  .lineup-slot:focus-visible {
    outline: 2px solid var(--ui-accent);
    outline-offset: 2px;
  }

  .lineup-slot[aria-pressed='true'] {
    border-color: var(--ui-select-bg, #ffda46);
    background: var(--ui-select-bg, #ffda46);
    color: var(--ui-select-fg, #13160b);
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.5),
      0 8px 20px -14px color-mix(in oklab, var(--ui-select-bg, #ffda46) 80%, transparent);
  }

  .lineup-slot:disabled {
    cursor: wait;
    opacity: 0.62;
  }

  .slot-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.35rem;
  }

  .slot-pos {
    display: inline-flex;
    align-items: center;
    padding: 0.1rem 0.32rem;
    border-radius: 0.14rem;
    background: color-mix(in oklab, var(--ui-surface-well, #080a0e) 75%, transparent);
    color: var(--ui-accent-text, var(--ui-accent));
    font-family: var(--ui-font-mono, var(--font-mono));
    font-size: 0.625rem;
    font-weight: 800;
    letter-spacing: 0.06em;
    line-height: 1.2;
  }

  .lineup-slot[aria-pressed='true'] .slot-pos {
    background: var(--ui-select-fg, #13160b);
    color: var(--ui-select-bg, #ffda46);
  }

  .slot-min {
    color: var(--ui-accent-text, var(--ui-accent));
    font-family: var(--ui-font-display, var(--font-display));
    font-size: 1.05rem;
    font-weight: 800;
    line-height: 1;
    font-variant-numeric: tabular-nums;
  }

  .slot-min small {
    color: var(--ui-muted, #a8b0be);
    font-family: var(--ui-font-body, var(--font-sans));
    font-size: 0.5625rem;
    font-weight: 600;
  }

  .lineup-slot[aria-pressed='true'] .slot-min {
    color: var(--ui-select-fg, #13160b);
  }

  .lineup-slot[aria-pressed='true'] .slot-min small {
    color: color-mix(in oklab, var(--ui-select-fg, #13160b) 70%, transparent);
  }

  .slot-body {
    display: flex;
    min-width: 0;
    align-items: center;
    gap: 0.45rem;
  }

  .slot-portrait {
    display: block;
    width: 2.25rem;
    height: 2.25rem;
    flex: none;
    overflow: hidden;
    border-radius: 999px;
    background: var(--ui-surface-2, #171b23);
  }

  .lineup-slot[aria-pressed='true'] .slot-portrait {
    border: 2px solid var(--ui-select-fg, #13160b);
  }

  .slot-id {
    display: grid;
    min-width: 0;
    gap: 0.1rem;
  }

  .slot-name {
    overflow: hidden;
    color: var(--ui-ink, #f3f1eb);
    font-size: 0.78rem;
    font-weight: 700;
    line-height: 1.15;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .slot-meta {
    display: flex;
    align-items: center;
    gap: 0.35rem;
    overflow: hidden;
    color: var(--ui-muted, #a8b0be);
    font-family: var(--ui-font-mono, var(--font-mono));
    font-size: 0.5625rem;
    line-height: 1.25;
    white-space: nowrap;
  }

  .lineup-slot[aria-pressed='true'] .slot-name {
    color: var(--ui-select-fg, #13160b);
  }

  .lineup-slot[aria-pressed='true'] .slot-meta {
    color: color-mix(in oklab, var(--ui-select-fg, #13160b) 70%, transparent);
  }

  .slot-flag {
    overflow: hidden;
    color: var(--ui-muted, #a8b0be);
    font-family: var(--ui-font-mono, var(--font-mono));
    font-size: 0.5625rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    line-height: 1.2;
    text-overflow: ellipsis;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .lineup-slot[aria-pressed='true'] .slot-flag {
    color: color-mix(in oklab, var(--ui-select-fg, #13160b) 72%, transparent);
  }

  .slot-empty {
    display: grid;
    min-height: 2.25rem;
    place-items: center;
    border: 1px dashed var(--ui-line-strong, rgb(243 241 235 / 0.22));
    border-radius: 0.24rem;
    color: var(--ui-muted, #a8b0be);
    font-size: 0.72rem;
  }

  .lineup-slot[aria-pressed='true'] .slot-empty {
    border-color: color-mix(in oklab, var(--ui-select-fg, #13160b) 40%, transparent);
    color: var(--ui-select-fg, #13160b);
  }

  .slot-chevron {
    position: absolute;
    right: 0.35rem;
    bottom: 0.4rem;
    display: grid;
    place-items: center;
    color: var(--ui-dim, #818a9a);
    pointer-events: none;
    transition:
      transform 220ms cubic-bezier(0.22, 1, 0.36, 1),
      color 180ms ease;
  }

  .lineup-slot[aria-pressed='true'] .slot-chevron {
    color: var(--ui-select-fg, #13160b);
    transform: rotate(180deg);
  }

  .lineup-injury {
    margin: 0;
    padding: 0.375rem 0.625rem;
    border: 1px solid color-mix(in oklab, var(--ui-bad, #ef4d4d) 34%, transparent);
    border-radius: 0.26rem;
    background: color-mix(in oklab, var(--ui-bad, #ef4d4d) 10%, transparent);
    color: color-mix(in oklab, var(--ui-bad, #ef4d4d) 45%, white);
    font-size: 0.72rem;
    line-height: 1.35;
  }

  .lineup-picker {
    display: grid;
    gap: 0.55rem;
    padding: 0.65rem;
    border: 1px solid var(--ui-accent-border, var(--ui-accent));
    border-top: 2px solid var(--ui-accent);
    border-radius: 0.32rem;
    background:
      radial-gradient(
        70% 120% at 4% 0%,
        color-mix(in oklab, var(--ui-accent) 16%, transparent) 0%,
        transparent 68%
      ),
      color-mix(in oklab, var(--ui-surface-1, #11141a) 96%, black);
  }

  .lineup-picker-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .lineup-picker-kicker {
    color: var(--ui-accent-text, var(--ui-accent));
  }

  .lineup-picker-title {
    margin: 0;
    color: var(--ui-ink, #f3f1eb);
    font-family: var(--ui-font-display, var(--font-display));
    font-size: 1.25rem;
    font-weight: 800;
    line-height: 1;
    text-transform: uppercase;
  }

  .lineup-options {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 0.35rem;
  }

  @media (min-width: 620px) {
    .lineup-options {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  @media (min-width: 1180px) {
    .lineup-options {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
  }

  .lineup-option {
    display: flex;
    min-width: 0;
    align-items: center;
    gap: 0.5rem;
    padding: 0.42rem 0.5rem;
    border: 1px solid var(--ui-line-soft, rgb(243 241 235 / 0.065));
    border-radius: 0.26rem;
    background: color-mix(in oklab, var(--ui-surface-2, #171b23) 82%, transparent);
    color: var(--ui-ink, #f3f1eb);
    text-align: left;
    cursor: pointer;
    outline: none;
  }

  .lineup-option:hover:not(:disabled) {
    border-color: var(--ui-accent-border, var(--ui-accent));
    background: color-mix(in oklab, var(--ui-surface-3, #202530) 95%, transparent);
  }

  .lineup-option:focus-visible {
    outline: 2px solid var(--ui-accent);
    outline-offset: 2px;
  }

  .lineup-option[aria-pressed='true'] {
    border-color: var(--ui-accent);
    background: color-mix(
      in oklab,
      var(--ui-accent) 16%,
      color-mix(in oklab, var(--ui-surface-2, #171b23) 90%, transparent)
    );
  }

  .lineup-option:disabled {
    cursor: wait;
    opacity: 0.6;
  }

  .lineup-option-avatar {
    display: block;
    width: 2rem;
    height: 2rem;
    flex: none;
    overflow: hidden;
    border-radius: 999px;
    background: var(--ui-surface-2, #171b23);
  }

  .lineup-option-text {
    display: grid;
    min-width: 0;
    flex: 1;
    gap: 0.125rem;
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
    gap: 0.375rem;
    color: var(--ui-muted, #a8b0be);
    font-family: var(--ui-font-mono, var(--font-mono));
    font-size: 0.625rem;
  }

  .lineup-option-tags {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem;
    margin-top: 0.125rem;
  }

  .lineup-option-check {
    flex: none;
    color: var(--ui-accent-text, var(--ui-accent));
  }

  .option-tag {
    display: inline-flex;
    align-items: center;
    padding: 0.06rem 0.28rem;
    border-radius: 0.12rem;
    background: color-mix(in oklab, var(--ui-ink, #f3f1eb) 8%, transparent);
    color: var(--ui-muted, #a8b0be);
    font-family: var(--ui-font-mono, var(--font-mono));
    font-size: 0.5625rem;
    font-weight: 700;
    letter-spacing: 0.03em;
    line-height: 1.2;
  }

  .option-tag[data-kind='starter'] {
    background: color-mix(in oklab, var(--ui-accent) 24%, transparent);
    color: var(--ui-accent-text, var(--ui-ink));
  }

  .option-tag[data-kind='out'] {
    background: color-mix(in oklab, var(--ui-bad, #ef4d4d) 20%, transparent);
    color: color-mix(in oklab, var(--ui-bad, #ef4d4d) 45%, white);
  }

  @media (prefers-reduced-motion: reduce) {
    .lineup-slot,
    .slot-chevron {
      transition: none;
    }
  }

  /* Shared desktop scale-up (>=1024px) — keeps the Hot Seat density. */
  @media (min-width: 1024px) {
    .lineup-slot-grid {
      gap: 0.549rem;
    }
    .lineup-slot {
      gap: 0.488rem;
      padding: 0.61rem;
    }
    .slot-top {
      gap: 0.427rem;
    }
    .slot-pos {
      padding: 0.122rem 0.3904rem;
      font-size: 0.7937rem;
    }
    .slot-min {
      font-size: 1.239rem;
    }
    .slot-min small {
      font-size: 0.7425rem;
    }
    .slot-body {
      gap: 0.549rem;
    }
    .slot-portrait {
      width: 2.79rem;
      height: 2.79rem;
    }
    .slot-id {
      gap: 0.122rem;
    }
    .slot-name {
      font-size: 0.9516rem;
    }
    .slot-meta {
      gap: 0.427rem;
      font-size: 0.7425rem;
    }
    .slot-flag {
      font-size: 0.7425rem;
    }
    .slot-empty {
      font-size: 0.9144rem;
    }
    .lineup-picker {
      gap: 0.671rem;
      padding: 0.793rem;
    }
    .lineup-options {
      gap: 0.427rem;
    }
    .lineup-option {
      gap: 0.61rem;
      padding: 0.5124rem 0.61rem;
    }
    .option-tag {
      padding: 0.0732rem 0.3416rem;
      font-size: 0.7425rem;
    }
  }
</style>
