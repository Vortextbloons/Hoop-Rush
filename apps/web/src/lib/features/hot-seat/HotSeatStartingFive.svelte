<script lang="ts">
  import type { HotSeatPlayer, PlayerId } from '@hoop-rush/data-contracts';
  import { Check, ChevronDown, X } from '@lucide/svelte';
  import { slide } from 'svelte/transition';
  import Button from '#lib/components/ui/Button.svelte';
  import { formatPositions } from '#lib/player-positions.js';
  import HotSeatOverallRing from './HotSeatOverallRing.svelte';
  import HotSeatPortrait from './HotSeatPortrait.svelte';
  import { flipDurationMs } from './hot-seat-motion.js';

  const slideDuration = flipDurationMs();

  const SLOT_LABELS = ['PG', 'SG', 'SF', 'PF', 'C'] as const;

  let {
    roster,
    startingFive,
    minutes,
    injuredIds,
    disabled = false,
    onSwapSlot,
  }: {
    roster: readonly HotSeatPlayer[];
    startingFive: readonly PlayerId[];
    minutes: Readonly<Record<string, number>>;
    injuredIds: ReadonlySet<string>;
    disabled?: boolean;
    onSwapSlot: (slot: number, playerId: PlayerId) => void;
  } = $props();

  let activeSlot = $state<number | null>(null);

  const playerById = $derived(
    new Map<string, HotSeatPlayer>(roster.map((player) => [player.playerId, player])),
  );
  const injuredStarterNames = $derived(
    startingFive
      .map((playerId) => playerById.get(playerId))
      .filter(
        (player): player is HotSeatPlayer =>
          player !== undefined && injuredIds.has(player.playerId),
      )
      .map((player) => player.displayName),
  );
  const activePlayerId = $derived(activeSlot === null ? null : (startingFive[activeSlot] ?? null));
  const pickerPlayers = $derived(
    [...roster].sort(
      (left, right) =>
        Number(startingFive.includes(right.playerId)) -
          Number(startingFive.includes(left.playerId)) ||
        (minutes[right.playerId] ?? 0) - (minutes[left.playerId] ?? 0) ||
        right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
        left.displayName.localeCompare(right.displayName),
    ),
  );

  function toggleSlot(slot: number): void {
    if (disabled) return;
    activeSlot = activeSlot === slot ? null : slot;
  }

  function choosePlayer(playerId: PlayerId): void {
    if (activeSlot === null || disabled) return;
    onSwapSlot(activeSlot, playerId);
    activeSlot = null;
  }

  function starterSlotOf(playerId: PlayerId): number {
    return startingFive.indexOf(playerId);
  }
</script>

<section class="grid min-w-0 gap-2.5" aria-label="Starting five">
  <div class="flex flex-wrap items-end justify-between gap-2">
    <div>
      <p class="hs-kicker">Starting five</p>
      <h3 class="m-0 font-display text-[1.35rem] leading-none font-extrabold uppercase">
        Who starts tonight?
      </h3>
    </div>
    <p class="m-0 max-w-[42ch] text-[0.72rem] leading-snug text-[var(--hs-muted)]">
      Pick a slot, then tap a player. Starters stay starters even when a reserve plays more minutes.
    </p>
  </div>

  <div class="hs-lineup-slots">
    {#each SLOT_LABELS as slotLabel, slot (slotLabel)}
      {@const playerId = startingFive[slot] ?? null}
      {@const player = playerId === null ? null : (playerById.get(playerId) ?? null)}
      {@const injured = player !== null && injuredIds.has(player.playerId)}
      {@const isActive = activeSlot === slot}
      <button
        type="button"
        class="hs-lineup-slot"
        aria-pressed={isActive}
        aria-label={player === null
          ? `${slotLabel} slot open. Tap to choose a starter.`
          : `${slotLabel} slot: ${player.displayName}, ${Math.round(player.summaryRatings.overallRating)} overall, ${minutes[player.playerId] ?? 0} minutes${injured ? ', injured' : ''}. Tap to change.`}
        {disabled}
        onclick={() => toggleSlot(slot)}
      >
        <span class="hs-slot-top">
          <span class="hs-slot-pos">{slotLabel}</span>
          <span class="hs-slot-min">{minutes[player?.playerId ?? ''] ?? 0}<small>m</small></span>
        </span>
        {#if player !== null}
          {#key player.playerId}
            <span class="hs-slot-body hs-enter-fast">
              <span class="hs-slot-portrait">
                <HotSeatPortrait
                  playerId={player.playerId}
                  displayName={player.displayName}
                  variant="circle"
                />
              </span>
              <span class="hs-slot-id">
                <strong class="hs-slot-name">{player.displayName}</strong>
                <span class="hs-slot-meta">
                  {formatPositions(player.positions.playable)}
                  <HotSeatOverallRing overall={player.summaryRatings.overallRating} size="xs" />
                </span>
              </span>
            </span>
          {/key}
          {#if injured}
            <span class="hs-slot-flag">Out · auto-replaced</span>
          {:else if isActive}
            <span class="hs-slot-flag">Choose replacement</span>
          {:else}
            <span class="hs-slot-flag">Tap to swap</span>
          {/if}
        {:else}
          <span class="hs-slot-empty">Open slot</span>
        {/if}
        <span class="hs-slot-chevron" aria-hidden="true">
          <ChevronDown size={14} />
        </span>
      </button>
    {/each}
  </div>

  {#if injuredStarterNames.length > 0}
    <p
      class="hs-enter-fast m-0 rounded-[0.26rem] border border-[rgb(239_77_77/0.34)] bg-[rgb(239_77_77/0.1)] px-2.5 py-1.5 text-[0.72rem] leading-snug text-[#fca5a5]"
    >
      Injured starter{injuredStarterNames.length === 1 ? '' : 's'} auto-replaced in the game plan: {injuredStarterNames.join(
        ', ',
      )}.
    </p>
  {/if}

  {#if activeSlot !== null}
    <div
      transition:slide={{ duration: slideDuration }}
      class="hs-lineup-picker"
      role="group"
      aria-label={`Choose ${SLOT_LABELS[activeSlot]} starter`}
    >
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p class="hs-kicker text-[var(--hs-rim-text)]">Change starter</p>
          <h4 class="m-0 font-display text-xl leading-none font-extrabold uppercase">
            Choose {SLOT_LABELS[activeSlot]}
          </h4>
        </div>
        <Button size="sm" tone="ghost" onclick={() => (activeSlot = null)}>
          <X size={14} aria-hidden="true" /> Close
        </Button>
      </div>
      <div class="hs-lineup-options">
        {#each pickerPlayers as player (player.playerId)}
          {@const slotIndex = starterSlotOf(player.playerId)}
          {@const current = player.playerId === activePlayerId}
          {@const injured = injuredIds.has(player.playerId)}
          <button
            type="button"
            class="hs-lineup-option"
            aria-pressed={current}
            {disabled}
            onclick={() => choosePlayer(player.playerId)}
          >
            <span class="h-8 w-8 shrink-0 overflow-hidden rounded-full bg-[var(--hs-surface-2)]">
              <HotSeatPortrait
                playerId={player.playerId}
                displayName={player.displayName}
                variant="circle"
              />
            </span>
            <span class="min-w-0 flex-1 text-left">
              <strong class="block truncate text-[0.78rem] leading-tight font-bold">
                {player.displayName}
              </strong>
              <span
                class="flex items-center gap-1.5 font-mono text-[0.625rem] text-[var(--hs-muted)]"
              >
                <span>{formatPositions(player.positions.playable)}</span>
                <HotSeatOverallRing overall={player.summaryRatings.overallRating} size="xs" />
                <span>{minutes[player.playerId] ?? 0}m</span>
              </span>
              <span class="mt-0.5 flex flex-wrap gap-1">
                {#if injured}
                  <span class="hs-option-tag" data-kind="out">Out</span>
                {/if}
                {#if slotIndex >= 0}
                  <span class="hs-option-tag" data-kind="starter">
                    Starter · {SLOT_LABELS[slotIndex] ?? 'Slot'}
                  </span>
                {:else}
                  <span class="hs-option-tag">Reserve</span>
                {/if}
              </span>
            </span>
            {#if current}
              <Check size={16} class="shrink-0" aria-hidden="true" />
            {/if}
          </button>
        {/each}
      </div>
    </div>
  {/if}
</section>

<style>
  .hs-lineup-slots {
    display: grid;
    min-width: 0;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.45rem;
  }

  .hs-lineup-slots > button:last-child:nth-child(odd) {
    grid-column: 1 / -1;
  }

  @media (min-width: 720px) {
    .hs-lineup-slots {
      grid-template-columns: repeat(5, minmax(0, 1fr));
    }

    .hs-lineup-slots > button:last-child:nth-child(odd) {
      grid-column: auto;
    }
  }

  .hs-lineup-slot {
    position: relative;
    display: grid;
    min-width: 0;
    gap: 0.4rem;
    padding: 0.5rem;
    border: 1px solid var(--hs-line);
    border-radius: 0.32rem;
    background: linear-gradient(180deg, rgb(22 27 36 / 0.9) 0%, rgb(13 16 22 / 0.94) 100%);
    color: var(--hs-ink);
    text-align: left;
    cursor: pointer;
    outline: none;
    transition:
      border-color 120ms ease,
      background-color 120ms ease,
      transform 120ms ease;
  }

  .hs-lineup-slot:hover:not(:disabled) {
    border-color: var(--hs-rim-border);
    background: linear-gradient(180deg, rgb(29 35 46 / 0.96) 0%, rgb(16 20 27 / 0.98) 100%);
  }

  .hs-lineup-slot:focus-visible {
    outline: 2px solid var(--hs-rim);
    outline-offset: 2px;
  }

  .hs-lineup-slot[aria-pressed='true'] {
    border-color: #ffda46;
    background: #ffda46;
    color: #13160b;
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.5),
      0 8px 20px -14px rgb(255 218 70 / 0.8);
  }

  .hs-lineup-slot:disabled {
    cursor: wait;
    opacity: 0.62;
  }

  .hs-slot-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.35rem;
  }

  .hs-slot-pos {
    display: inline-flex;
    align-items: center;
    padding: 0.1rem 0.32rem;
    border-radius: 0.14rem;
    background: rgb(9 11 15 / 0.75);
    color: var(--hs-rim-text);
    font-family: var(--hs-font-mono);
    font-size: 0.625rem;
    font-weight: 800;
    letter-spacing: 0.06em;
    line-height: 1.2;
  }

  .hs-lineup-slot[aria-pressed='true'] .hs-slot-pos {
    background: #13160b;
    color: #ffda46;
  }

  .hs-slot-min {
    font-family: var(--hs-font-display);
    font-size: 1.05rem;
    font-weight: 800;
    line-height: 1;
    color: var(--hs-rim-text);
    font-variant-numeric: tabular-nums;
  }

  .hs-slot-min small {
    font-family: var(--hs-font-body);
    font-size: 0.5625rem;
    font-weight: 600;
    color: var(--hs-muted);
  }

  .hs-lineup-slot[aria-pressed='true'] .hs-slot-min {
    color: #13160b;
  }

  .hs-lineup-slot[aria-pressed='true'] .hs-slot-min small {
    color: rgb(19 22 11 / 0.7);
  }

  .hs-slot-body {
    display: flex;
    min-width: 0;
    align-items: center;
    gap: 0.45rem;
  }

  .hs-slot-portrait {
    display: block;
    width: 2.25rem;
    height: 2.25rem;
    flex: none;
    overflow: hidden;
    border-radius: 999px;
    background: var(--hs-surface-2);
  }

  .hs-lineup-slot[aria-pressed='true'] .hs-slot-portrait {
    border: 2px solid #13160b;
  }

  .hs-slot-id {
    display: grid;
    min-width: 0;
    gap: 0.1rem;
  }

  .hs-slot-name {
    overflow: hidden;
    color: var(--hs-ink);
    font-size: 0.78rem;
    font-weight: 700;
    line-height: 1.15;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hs-slot-meta {
    display: flex;
    align-items: center;
    gap: 0.35rem;
    overflow: hidden;
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.5625rem;
    line-height: 1.25;
    white-space: nowrap;
  }

  .hs-lineup-slot[aria-pressed='true'] .hs-slot-name {
    color: #13160b;
  }

  .hs-lineup-slot[aria-pressed='true'] .hs-slot-meta {
    color: rgb(19 22 11 / 0.7);
  }

  .hs-slot-flag {
    overflow: hidden;
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.5625rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    line-height: 1.2;
    text-overflow: ellipsis;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .hs-lineup-slot[aria-pressed='true'] .hs-slot-flag {
    color: rgb(19 22 11 / 0.72);
  }

  .hs-slot-empty {
    display: grid;
    min-height: 2.25rem;
    place-items: center;
    border: 1px dashed var(--hs-line-strong);
    border-radius: 0.24rem;
    color: var(--hs-muted);
    font-size: 0.72rem;
  }

  .hs-lineup-slot[aria-pressed='true'] .hs-slot-empty {
    border-color: rgb(19 22 11 / 0.4);
    color: #13160b;
  }

  .hs-slot-chevron {
    position: absolute;
    right: 0.35rem;
    bottom: 0.4rem;
    display: grid;
    place-items: center;
    color: var(--hs-dim);
    pointer-events: none;
    transition:
      transform 220ms cubic-bezier(0.22, 1, 0.36, 1),
      color 180ms ease;
  }

  .hs-lineup-slot[aria-pressed='true'] .hs-slot-chevron {
    color: #13160b;
    transform: rotate(180deg);
  }

  .hs-lineup-picker {
    display: grid;
    gap: 0.55rem;
    padding: 0.65rem;
    border: 1px solid var(--hs-rim-border);
    border-top: 2px solid var(--hs-rim);
    border-radius: 0.32rem;
    background:
      radial-gradient(
        70% 120% at 4% 0%,
        color-mix(in oklab, var(--hs-rim) 16%, transparent) 0%,
        transparent 68%
      ),
      rgb(10 13 18 / 0.96);
  }

  .hs-lineup-options {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 0.35rem;
  }

  @media (min-width: 620px) {
    .hs-lineup-options {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  @media (min-width: 1180px) {
    .hs-lineup-options {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
  }

  .hs-lineup-option {
    display: flex;
    min-width: 0;
    align-items: center;
    gap: 0.5rem;
    padding: 0.42rem 0.5rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 0.26rem;
    background: rgb(18 22 29 / 0.82);
    color: var(--hs-ink);
    text-align: left;
    cursor: pointer;
    outline: none;
  }

  .hs-lineup-option:hover:not(:disabled) {
    border-color: var(--hs-rim-border);
    background: rgb(30 36 48 / 0.95);
  }

  .hs-lineup-option:focus-visible {
    outline: 2px solid var(--hs-rim);
    outline-offset: 2px;
  }

  .hs-lineup-option[aria-pressed='true'] {
    border-color: var(--hs-rim);
    background: color-mix(in oklab, var(--hs-rim) 16%, rgb(18 22 29 / 0.9));
  }

  .hs-lineup-option:disabled {
    cursor: wait;
    opacity: 0.6;
  }

  .hs-option-tag {
    display: inline-flex;
    align-items: center;
    padding: 0.06rem 0.28rem;
    border-radius: 0.12rem;
    background: rgb(243 241 235 / 0.08);
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.5625rem;
    font-weight: 700;
    letter-spacing: 0.03em;
    line-height: 1.2;
  }

  .hs-option-tag[data-kind='starter'] {
    background: color-mix(in oklab, var(--hs-rim) 24%, transparent);
    color: var(--hs-rim-text);
  }

  .hs-option-tag[data-kind='out'] {
    background: rgb(239 77 77 / 0.2);
    color: #fca5a5;
  }

  /* hs-desktop-scale: desktop scale-up (>=1024px) — larger type, airier rows,
     and bigger player wells. Mobile keeps the compact sizes above. */
  @media (min-width: 1024px) {
    .hs-lineup-slots {
      gap: 0.549rem;
    }
    .hs-lineup-slot {
      gap: 0.488rem;
      padding: 0.61rem;
    }
    .hs-slot-top {
      gap: 0.427rem;
    }
    .hs-slot-pos {
      padding: 0.122rem 0.3904rem;
      font-size: 0.7937rem;
    }
    .hs-slot-min {
      font-size: 1.239rem;
    }
    .hs-slot-min small {
      font-size: 0.7425rem;
    }
    .hs-slot-body {
      gap: 0.549rem;
    }
    .hs-slot-portrait {
      width: 2.79rem;
      height: 2.79rem;
    }
    .hs-slot-id {
      gap: 0.122rem;
    }
    .hs-slot-name {
      font-size: 0.9516rem;
    }
    .hs-slot-meta {
      gap: 0.427rem;
      font-size: 0.7425rem;
    }
    .hs-slot-flag {
      font-size: 0.7425rem;
    }
    .hs-slot-empty {
      font-size: 0.9144rem;
    }
    .hs-lineup-picker {
      gap: 0.671rem;
      padding: 0.793rem;
    }
    .hs-lineup-options {
      gap: 0.427rem;
    }
    .hs-lineup-option {
      gap: 0.61rem;
      padding: 0.5124rem 0.61rem;
    }
    .hs-option-tag {
      padding: 0.0732rem 0.3416rem;
      font-size: 0.7425rem;
    }
  }
</style>
