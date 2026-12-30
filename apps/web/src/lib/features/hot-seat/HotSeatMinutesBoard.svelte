<script lang="ts">
  import {
    HOT_SEAT_MAX_PLAYER_MINUTES,
    HOT_SEAT_MINUTE_TOTAL,
    type HotSeatPlayer,
  } from '@hoop-rush/data-contracts';
  import { Lock, LockOpen, Minus, Plus } from '@lucide/svelte';
  import Meter from '#lib/components/ui/Meter.svelte';
  import { formatPositions } from '#lib/player-positions.js';
  import HotSeatOverallRing from './HotSeatOverallRing.svelte';
  import HotSeatPortrait from './HotSeatPortrait.svelte';
  import { minuteGapMessage } from './hot-seat-rotation-draft.js';

  let {
    roster,
    startingFive,
    minuteTargets,
    lockedIds,
    injuredIds,
    disabled = false,
    onMinutes,
    onToggleLock,
  }: {
    roster: readonly HotSeatPlayer[];
    startingFive: readonly string[];
    minuteTargets: Readonly<Record<string, number>>;
    lockedIds: readonly string[];
    injuredIds: ReadonlySet<string>;
    disabled?: boolean;
    onMinutes: (playerId: string, minutes: number) => void;
    onToggleLock: (playerId: string) => void;
  } = $props();

  const lockedSet = $derived(new Set(lockedIds));
  const totalMinutes = $derived(
    roster.reduce((sum, player) => sum + (minuteTargets[player.playerId] ?? 0), 0),
  );
  const remainingMinutes = $derived(HOT_SEAT_MINUTE_TOTAL - totalMinutes);
  const gapMessage = $derived(minuteGapMessage(remainingMinutes));
  const budgetTone = $derived(
    remainingMinutes === 0 ? 'positive' : remainingMinutes < 0 ? 'negative' : 'primary',
  );
  const budgetSummary = $derived(
    remainingMinutes === 0
      ? `All ${String(HOT_SEAT_MINUTE_TOTAL)} minutes assigned.`
      : remainingMinutes > 0
        ? `${String(remainingMinutes)} ${remainingMinutes === 1 ? 'minute' : 'minutes'} left to assign.`
        : `${String(Math.abs(remainingMinutes))} ${Math.abs(remainingMinutes) === 1 ? 'minute' : 'minutes'} over ${String(HOT_SEAT_MINUTE_TOTAL)}.`,
  );
  const playerById = $derived(
    new Map<string, HotSeatPlayer>(roster.map((player) => [player.playerId, player])),
  );
  const starterRows = $derived(
    startingFive
      .map((playerId) => playerById.get(playerId))
      .filter((player): player is HotSeatPlayer => player !== undefined),
  );
  const reserveRows = $derived(
    roster
      .filter((player) => !startingFive.includes(player.playerId))
      .sort(
        (left, right) =>
          (minuteTargets[right.playerId] ?? 0) - (minuteTargets[left.playerId] ?? 0) ||
          right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
          left.displayName.localeCompare(right.displayName),
      ),
  );
  const groups = $derived([
    {
      key: 'starters',
      label: 'Starters',
      rows: starterRows,
      total: starterRows.reduce((sum, player) => sum + (minuteTargets[player.playerId] ?? 0), 0),
    },
    {
      key: 'reserves',
      label: 'Reserves',
      rows: reserveRows,
      total: reserveRows.reduce((sum, player) => sum + (minuteTargets[player.playerId] ?? 0), 0),
    },
  ]);

  function clampValue(value: number): number {
    if (!Number.isFinite(value)) return 0;
    return Math.max(0, Math.min(HOT_SEAT_MAX_PLAYER_MINUTES, Math.round(value)));
  }
</script>

<div class="grid min-w-0 gap-3" aria-label="Minutes plan">
  <div class="hs-min-budget">
    <div class="hs-min-budget-head">
      <div>
        <p class="hs-kicker">Team minute budget</p>
        <p class="hs-min-total">
          <strong>{totalMinutes}</strong>
          <span>/ {HOT_SEAT_MINUTE_TOTAL} min</span>
        </p>
      </div>
      <div class="flex flex-wrap items-center justify-end gap-1.5">
        {#if lockedSet.size > 0}
          <span class="hs-min-chip">{lockedSet.size} locked</span>
        {/if}
        <span class="hs-min-chip" data-tone={budgetTone}>
          {remainingMinutes === 0
            ? 'Balanced'
            : remainingMinutes > 0
              ? `${remainingMinutes} left`
              : `${Math.abs(remainingMinutes)} over`}
        </span>
      </div>
    </div>
    <Meter
      value={Math.min(totalMinutes, HOT_SEAT_MINUTE_TOTAL)}
      min={0}
      max={HOT_SEAT_MINUTE_TOTAL}
      tone={budgetTone}
      size="lg"
      ariaLabel={`${String(totalMinutes)} of ${String(HOT_SEAT_MINUTE_TOTAL)} minutes assigned`}
      valueText={budgetSummary}
    />
    <p class="m-0 text-[0.72rem] leading-snug text-[var(--hs-muted)]" aria-live="polite">
      {gapMessage ?? budgetSummary}
    </p>
  </div>

  <div class="hs-min-groups">
    {#each groups as group (group.key)}
      <section class="grid min-w-0 content-start gap-1.5" aria-label={`${group.label} minutes`}>
        <header class="flex items-baseline justify-between gap-2 px-0.5">
          <p class="hs-kicker">{group.label}</p>
          <p class="m-0 font-mono text-[0.625rem] font-semibold text-[var(--hs-muted)]">
            {group.total} min
          </p>
        </header>
        <ul class="m-0 grid list-none gap-1.5 p-0">
          {#each group.rows as player (player.playerId)}
            {@const minutes = minuteTargets[player.playerId] ?? 0}
            {@const locked = lockedSet.has(player.playerId)}
            {@const injured = injuredIds.has(player.playerId)}
            {@const controlsDisabled = disabled || locked}
            <li class="hs-min-row" data-locked={locked ? 'true' : undefined}>
              <div class="hs-min-player">
                <span
                  class="h-9 w-9 shrink-0 overflow-hidden rounded-full bg-[var(--hs-surface-2)]"
                >
                  <HotSeatPortrait
                    playerId={player.playerId}
                    displayName={player.displayName}
                    variant="circle"
                  />
                </span>
                <div class="grid min-w-0 gap-0.5">
                  <strong class="truncate text-[0.78rem] leading-tight font-bold">
                    {player.displayName}
                  </strong>
                  <span
                    class="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 font-mono text-[0.625rem] text-[var(--hs-muted)]"
                  >
                    <span>{formatPositions(player.positions.playable)}</span>
                    <HotSeatOverallRing overall={player.summaryRatings.overallRating} size="xs" />
                    {#if injured}
                      <span class="hs-min-tag" data-kind="out">Out</span>
                    {/if}
                    {#if locked}
                      <span class="hs-min-tag" data-kind="lock">Locked</span>
                    {/if}
                  </span>
                </div>
              </div>

              <div class="hs-min-control">
                <div class="hs-min-line">
                  <button
                    type="button"
                    class="hs-min-step"
                    disabled={controlsDisabled || minutes <= 0}
                    aria-label={`Decrease minutes for ${player.displayName}`}
                    onclick={() => onMinutes(player.playerId, clampValue(minutes - 1))}
                  >
                    <Minus size={13} aria-hidden="true" />
                  </button>
                  <label class="hs-min-number-wrap">
                    <span class="sr-only">Minutes for {player.displayName}</span>
                    <input
                      type="number"
                      inputmode="numeric"
                      min="0"
                      max={HOT_SEAT_MAX_PLAYER_MINUTES}
                      step="1"
                      class="hs-min-number"
                      value={minutes}
                      disabled={controlsDisabled}
                      oninput={(event) => {
                        const raw = event.currentTarget.valueAsNumber;
                        if (Number.isFinite(raw)) onMinutes(player.playerId, clampValue(raw));
                      }}
                      onblur={(event) => {
                        if (!Number.isFinite(event.currentTarget.valueAsNumber)) {
                          event.currentTarget.value = String(minutes);
                        }
                      }}
                    />
                    <span class="hs-min-unit" aria-hidden="true">min</span>
                  </label>
                  <button
                    type="button"
                    class="hs-min-step"
                    disabled={controlsDisabled || minutes >= HOT_SEAT_MAX_PLAYER_MINUTES}
                    aria-label={`Increase minutes for ${player.displayName}`}
                    onclick={() => onMinutes(player.playerId, clampValue(minutes + 1))}
                  >
                    <Plus size={13} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    class="hs-min-lock"
                    data-locked={locked ? 'true' : undefined}
                    {disabled}
                    aria-pressed={locked}
                    aria-label={locked
                      ? `Unlock minutes for ${player.displayName}`
                      : `Lock minutes for ${player.displayName}`}
                    onclick={() => onToggleLock(player.playerId)}
                  >
                    {#if locked}
                      <Lock size={13} aria-hidden="true" />
                    {:else}
                      <LockOpen size={13} aria-hidden="true" />
                    {/if}
                  </button>
                </div>
                <input
                  type="range"
                  class="hs-min-slider"
                  min="0"
                  max={HOT_SEAT_MAX_PLAYER_MINUTES}
                  step="1"
                  value={minutes}
                  disabled={controlsDisabled}
                  style={`--hs-min-pct:${(minutes / HOT_SEAT_MAX_PLAYER_MINUTES) * 100}%`}
                  aria-label={`Minutes slider for ${player.displayName}`}
                  aria-valuetext={`${String(minutes)} minutes`}
                  oninput={(event) =>
                    onMinutes(player.playerId, clampValue(event.currentTarget.valueAsNumber))}
                />
              </div>
            </li>
          {/each}
        </ul>
      </section>
    {/each}
  </div>

  <p class="m-0 text-[0.72rem] leading-snug text-[var(--hs-muted)]">
    Drag, type, or tap − / + to set minutes (0–{HOT_SEAT_MAX_PLAYER_MINUTES}). Lock a player to
    protect their minutes when auto-balancing. Starters and reserves both count toward the
    {HOT_SEAT_MINUTE_TOTAL}-minute budget.
  </p>
</div>

<style>
  .hs-min-budget {
    display: grid;
    gap: 0.4rem;
    padding: 0.65rem 0.75rem;
    border: 1px solid var(--hs-line);
    border-radius: 0.32rem;
    background:
      radial-gradient(
        65% 130% at 0% 0%,
        color-mix(in oklab, var(--hs-rim) 14%, transparent) 0%,
        transparent 68%
      ),
      rgb(9 12 17 / 0.72);
  }

  .hs-min-budget-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .hs-min-total {
    display: flex;
    align-items: baseline;
    gap: 0.32rem;
    margin: 0.1rem 0 0;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    line-height: 0.9;
    font-variant-numeric: tabular-nums;
  }

  .hs-min-total strong {
    font-size: clamp(2rem, 3.4vw, 2.65rem);
    font-weight: 800;
    letter-spacing: -0.02em;
  }

  .hs-min-total span {
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.6875rem;
    font-weight: 600;
    letter-spacing: 0.02em;
  }

  .hs-min-chip {
    display: inline-flex;
    align-items: center;
    padding: 0.2rem 0.48rem;
    border: 1px solid var(--hs-line);
    border-radius: 0.2rem;
    background: rgb(18 22 29 / 0.82);
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.625rem;
    font-weight: 700;
    letter-spacing: 0.03em;
    line-height: 1.2;
    white-space: nowrap;
  }

  .hs-min-chip[data-tone='positive'] {
    border-color: rgb(46 201 113 / 0.45);
    background: rgb(46 201 113 / 0.12);
    color: #7ee2ac;
  }

  .hs-min-chip[data-tone='primary'] {
    border-color: var(--hs-rim-border);
    background: var(--hs-rim-soft);
    color: var(--hs-rim-text);
  }

  .hs-min-chip[data-tone='negative'] {
    border-color: rgb(239 77 77 / 0.5);
    background: rgb(239 77 77 / 0.13);
    color: #fca5a5;
  }

  .hs-min-groups {
    display: grid;
    min-width: 0;
    gap: 0.85rem;
  }

  @media (min-width: 1320px) {
    .hs-min-groups {
      grid-template-columns: minmax(0, 0.95fr) minmax(0, 1.05fr);
      align-items: start;
    }
  }

  .hs-min-row {
    display: grid;
    min-width: 0;
    gap: 0.45rem;
    padding: 0.5rem 0.55rem;
    border: 1px solid var(--hs-line-soft);
    border-left: 3px solid color-mix(in oklab, var(--hs-rim) 55%, transparent);
    border-radius: 0.3rem;
    background: rgb(15 19 26 / 0.76);
  }

  .hs-min-row[data-locked='true'] {
    border-color: var(--hs-rim-border);
    border-left-color: var(--hs-rim);
    background: color-mix(in oklab, var(--hs-rim) 8%, rgb(15 19 26 / 0.86));
  }

  .hs-min-player {
    display: flex;
    min-width: 0;
    align-items: center;
    gap: 0.5rem;
  }

  .hs-min-control {
    display: grid;
    min-width: 0;
    gap: 0.35rem;
  }

  .hs-min-line {
    display: flex;
    align-items: center;
    gap: 0.3rem;
  }

  .hs-min-step,
  .hs-min-lock {
    display: grid;
    flex: none;
    place-items: center;
    width: 2.25rem;
    height: 2.25rem;
    min-width: 2.25rem;
    padding: 0;
    border: 1px solid var(--hs-line-strong);
    border-radius: 0.24rem;
    background: rgb(9 11 15 / 0.82);
    color: var(--hs-ink);
    cursor: pointer;
    outline: none;
  }

  .hs-min-step:hover:not(:disabled) {
    border-color: var(--hs-rim);
    color: var(--hs-rim-text);
  }

  .hs-min-step:focus-visible,
  .hs-min-lock:focus-visible,
  .hs-min-number:focus-visible,
  .hs-min-slider:focus-visible {
    outline: 2px solid var(--hs-rim);
    outline-offset: 2px;
  }

  .hs-min-step:disabled,
  .hs-min-lock:disabled {
    cursor: not-allowed;
    opacity: 0.38;
  }

  .hs-min-lock {
    margin-left: auto;
    border-radius: 999px;
  }

  .hs-min-lock[data-locked='true'] {
    border-color: var(--hs-rim);
    background: var(--hs-rim);
    color: var(--hs-rim-ink);
  }

  .hs-min-number-wrap {
    display: inline-flex;
    min-width: 0;
    flex: 1;
    align-items: baseline;
    justify-content: center;
    gap: 0.22rem;
    padding: 0.15rem 0.35rem;
    border: 1px solid var(--hs-line);
    border-radius: 0.24rem;
    background: rgb(8 10 14 / 0.62);
  }

  .hs-min-number {
    width: 2.25rem;
    min-width: 0;
    border: 0;
    background: transparent;
    color: var(--hs-ink);
    font-family: var(--hs-font-mono);
    font-size: 0.86rem;
    font-weight: 700;
    text-align: right;
    outline: none;
    font-variant-numeric: tabular-nums;
    appearance: textfield;
    -moz-appearance: textfield;
  }

  .hs-min-number::-webkit-outer-spin-button,
  .hs-min-number::-webkit-inner-spin-button {
    margin: 0;
    appearance: none;
  }

  .hs-min-number:disabled {
    opacity: 0.65;
  }

  .hs-min-unit {
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.625rem;
    font-weight: 600;
  }

  .hs-min-slider {
    --hs-min-pct: 50%;
    width: 100%;
    height: 1.35rem;
    margin: 0;
    background: transparent;
    cursor: pointer;
    outline: none;
    appearance: none;
    -webkit-appearance: none;
  }

  .hs-min-slider:disabled {
    cursor: not-allowed;
    opacity: 0.55;
  }

  .hs-min-slider::-webkit-slider-runnable-track {
    height: 0.42rem;
    border: 1px solid var(--hs-line-strong);
    border-radius: 999px;
    background: linear-gradient(
      to right,
      var(--hs-rim) 0 var(--hs-min-pct),
      rgb(9 11 15 / 0.9) var(--hs-min-pct) 100%
    );
  }

  .hs-min-slider::-webkit-slider-thumb {
    box-sizing: border-box;
    width: 0.95rem;
    height: 0.95rem;
    margin-top: -0.33rem;
    border: 2px solid #0b0d10;
    border-radius: 999px;
    background: var(--hs-ink);
    appearance: none;
    -webkit-appearance: none;
  }

  .hs-min-slider::-moz-range-track {
    height: 0.42rem;
    border: 1px solid var(--hs-line-strong);
    border-radius: 999px;
    background: rgb(9 11 15 / 0.9);
  }

  .hs-min-slider::-moz-range-progress {
    height: 0.42rem;
    border-radius: 999px;
    background: var(--hs-rim);
  }

  .hs-min-slider::-moz-range-thumb {
    box-sizing: border-box;
    width: 0.95rem;
    height: 0.95rem;
    border: 2px solid #0b0d10;
    border-radius: 999px;
    background: var(--hs-ink);
  }

  .hs-min-tag {
    display: inline-flex;
    align-items: center;
    padding: 0.05rem 0.26rem;
    border-radius: 0.12rem;
    font-family: var(--hs-font-body);
    font-size: 0.5625rem;
    font-weight: 700;
    line-height: 1.2;
  }

  .hs-min-tag[data-kind='out'] {
    background: rgb(239 77 77 / 0.2);
    color: #fca5a5;
  }

  .hs-min-tag[data-kind='lock'] {
    background: var(--hs-rim-soft);
    color: var(--hs-rim-text);
  }

  /* hs-desktop-scale: desktop scale-up (>=1024px) — larger type, airier rows,
     and bigger player wells. Mobile keeps the compact sizes above. */
  @media (min-width: 1024px) {
    .hs-min-budget {
      gap: 0.488rem;
      padding: 0.793rem 0.915rem;
    }
    .hs-min-budget-head {
      gap: 0.61rem;
    }
    .hs-min-total {
      gap: 0.3904rem;
    }
    .hs-min-total span {
      font-size: 0.8731rem;
    }
    .hs-min-chip {
      padding: 0.244rem 0.5856rem;
      font-size: 0.7937rem;
    }
    .hs-min-groups {
      gap: 1.037rem;
    }
    .hs-min-row {
      gap: 0.549rem;
      padding: 0.61rem 0.671rem;
    }
    .hs-min-player {
      gap: 0.61rem;
    }
    .hs-min-control {
      gap: 0.427rem;
    }
    .hs-min-line {
      gap: 0.366rem;
    }
    .hs-min-step,
    .hs-min-lock {
      width: 2.79rem;
      height: 2.79rem;
      min-width: 2.79rem;
    }
    .hs-min-number-wrap {
      gap: 0.2684rem;
      padding: 0.183rem 0.427rem;
    }
    .hs-min-number {
      font-size: 1.0492rem;
    }
    .hs-min-unit {
      font-size: 0.7937rem;
    }
    .hs-min-slider::-webkit-slider-thumb {
      width: 1.178rem;
      height: 1.178rem;
    }
    .hs-min-slider::-moz-range-thumb {
      width: 1.178rem;
      height: 1.178rem;
    }
    .hs-min-tag {
      padding: 0.061rem 0.3172rem;
      font-size: 0.7425rem;
    }
  }
</style>
