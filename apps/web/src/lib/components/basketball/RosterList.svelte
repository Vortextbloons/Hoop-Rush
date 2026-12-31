<script lang="ts">
  import Button from '#lib/components/ui/Button.svelte';
  import type { Snippet } from 'svelte';
  import type { RosterListColumnLabels, RosterListRow } from '#lib/ui/player-view.js';
  import PlayerPortrait from './PlayerPortrait.svelte';
  import RatingRing from './RatingRing.svelte';

  let {
    rows,
    selectedId,
    onSelect,
    ariaLabel = 'Team roster',
    columns = {},
    showIndex = true,
    showMinutes = true,
    actions = null,
    disabled = false,
    rowAriaLabel = undefined,
    class: className = '',
  }: {
    rows: readonly RosterListRow[];
    selectedId: string | null;
    onSelect: (id: string) => void;
    ariaLabel?: string;
    columns?: RosterListColumnLabels;
    showIndex?: boolean;
    showMinutes?: boolean;
    actions?: Snippet<[RosterListRow]> | null;
    /** Disables every row (e.g. while a save is in flight in a picker). */
    disabled?: boolean;
    /** Overrides the default "Inspect …" row label for picker-style lists. */
    rowAriaLabel?: (row: RosterListRow, selected: boolean) => string;
    class?: string;
  } = $props();

  const labels = $derived({
    player: columns.player ?? 'Player',
    overall: columns.overall ?? 'OVR',
    minutes: columns.minutes ?? 'Min',
    actions: columns.actions ?? 'Move',
  });
</script>

<div
  class={['roster-list', className]}
  data-actions={actions !== null ? 'true' : undefined}
  data-index={showIndex ? 'true' : undefined}
  data-minutes={showMinutes ? 'true' : undefined}
>
  <div class="roster-head" aria-hidden="true">
    <span>{labels.player}</span>
    <span class="roster-cell-right">{labels.overall}</span>
    {#if showMinutes}<span class="roster-cell-right">{labels.minutes}</span>{/if}
    {#if actions !== null}<span class="roster-cell-right">{labels.actions}</span>{/if}
  </div>
  <ul class="roster-rows" aria-label={ariaLabel}>
    {#each rows as row, index (row.id)}
      {@const selected = selectedId === row.id}
      {@const badgeSummary = (row.badges ?? []).map((badge) => badge.label).join(', ')}
      <li
        class="roster-item"
        data-selected={selected ? 'true' : undefined}
        data-injured={row.injured || row.badges?.some((badge) => badge.kind === 'out')
          ? 'true'
          : undefined}
      >
        <Button
          variant="surface"
          class="roster-row"
          aria-pressed={selected}
          aria-label={rowAriaLabel?.(row, selected) ??
            `Inspect ${row.name}, ${row.overall} overall${badgeSummary ? `, ${badgeSummary}` : ''}${row.injured ? ', injured' : ''}`}
          {disabled}
          onclick={() => onSelect(row.id)}
        >
          <span class="roster-identity">
            {#if showIndex}
              <span class="roster-rank" aria-hidden="true">
                {String(index + 1).padStart(2, '0')}
              </span>
            {/if}
            <span class="roster-avatar">
              <PlayerPortrait
                playerId={row.portraitId ?? row.id}
                descriptor={row.portrait}
                displayName={row.name}
                variant="circle"
              />
            </span>
            <span class="roster-text">
              <span class="roster-name-line">
                <strong class="roster-name">{row.name}</strong>
                {#if row.badges !== undefined}
                  {#each row.badges as badge (badge.label)}
                    <span class="roster-badge" data-kind={badge.kind ?? 'neutral'}>
                      {badge.label}
                    </span>
                  {/each}
                {/if}
              </span>
              {#if row.meta !== undefined && row.meta !== ''}
                <span class="roster-meta">{row.meta}</span>
              {/if}
            </span>
          </span>
          <span class="roster-ovr">
            <RatingRing overall={row.overall} size="sm" />
          </span>
          {#if showMinutes}
            <span class="roster-min">
              {row.minutes ?? 0}<small>{row.minutesUnit ?? 'm'}</small>
            </span>
          {/if}
        </Button>
        {#if actions !== null}
          <span class="roster-row-actions">
            {@render actions(row)}
          </span>
        {/if}
      </li>
    {/each}
  </ul>
</div>

<style>
  .roster-list {
    overflow: hidden;
    border: 1px solid var(--ui-line, rgb(255 255 255 / 0.11));
    border-radius: 0.4rem;
    background: color-mix(in oklab, var(--ui-surface-well, #080a0e) 88%, transparent);
  }

  .roster-head {
    display: none;
    align-items: center;
    gap: 0.5rem;
    padding: 0.5rem 0.75rem;
    border-bottom: 1px solid var(--ui-line, rgb(255 255 255 / 0.11));
    background: color-mix(in oklab, var(--ui-surface-1, #11141a) 92%, transparent);
    color: var(--ui-muted, #a8b0be);
    font-family: var(--ui-font-mono, var(--font-mono));
    font-size: 0.625rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  /* Head and row columns must be identical or OVR/Min land off-center
     under their labels once the action buttons take their fixed width
     (two 2.35rem buttons + gap + padding = 5.2rem). */
  @media (min-width: 640px) {
    .roster-head {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 3rem 3.5rem;
    }
    .roster-list[data-actions='true'] .roster-head {
      grid-template-columns: minmax(0, 1fr) 3rem 3.5rem 5.2rem;
    }
    .roster-list:not([data-minutes='true']) .roster-head {
      grid-template-columns: minmax(0, 1fr) 3rem;
    }
    .roster-list:not([data-minutes='true'])[data-actions='true'] .roster-head {
      grid-template-columns: minmax(0, 1fr) 3rem 5.2rem;
    }
    :global(.roster-row) {
      grid-template-columns: minmax(0, 1fr) 3rem 3.5rem;
    }
    .roster-list:not([data-minutes='true']) :global(.roster-row) {
      grid-template-columns: minmax(0, 1fr) 3rem;
    }
  }

  .roster-cell-right {
    text-align: right;
  }

  .roster-rows {
    display: grid;
    gap: 0.375rem;
    margin: 0;
    padding: 0.375rem;
    list-style: none;
  }

  .roster-item {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    min-width: 0;
    border: 1px solid transparent;
    border-radius: 0.28rem;
    background: color-mix(in oklab, var(--ui-surface-2, #171b23) 72%, transparent);
    transition:
      background-color 120ms ease,
      border-color 120ms ease;
  }

  .roster-item:nth-child(even):not([data-selected='true']) {
    background: color-mix(in oklab, var(--ui-surface-1, #11141a) 78%, transparent);
  }

  .roster-item:hover:not([data-selected='true']) {
    border-color: var(--ui-line-strong, rgb(243 241 235 / 0.22));
    background: color-mix(in oklab, var(--ui-surface-3, #202530) 92%, transparent);
  }

  .roster-item[data-injured='true']:not([data-selected='true']) {
    border-color: color-mix(in oklab, var(--ui-bad, #ef4d4d) 28%, transparent);
    background: color-mix(in oklab, var(--ui-bad, #ef4d4d) 8%, transparent);
  }

  .roster-item[data-selected='true'] {
    border-color: var(--ui-select-bg, #ffda46);
    background: var(--ui-select-bg, #ffda46);
    color: var(--ui-select-fg, #13160b);
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.45),
      0 6px 18px -12px color-mix(in oklab, var(--ui-select-bg, #ffda46) 70%, transparent);
  }

  :global(.roster-row) {
    display: grid;
    width: 100%;
    min-width: 0;
    grid-template-columns: minmax(0, 1fr) auto auto;
    align-items: center;
    gap: 0.5rem;
    min-height: 3.9rem;
    padding: 0.5rem 0.4rem;
    border: 0;
    border-radius: 0.28rem;
    background: transparent;
    color: var(--ui-ink, #f3f1eb);
    cursor: pointer;
    outline: none;
    text-align: left;
  }

  .roster-list:not([data-minutes='true']) :global(.roster-row) {
    grid-template-columns: minmax(0, 1fr) auto;
  }

  :global(.roster-row:focus-visible) {
    outline: 2px solid var(--ui-select-bg, #ffda46);
    outline-offset: 2px;
  }

  :global(.roster-row:disabled) {
    cursor: wait;
    opacity: 0.55;
  }

  .roster-item[data-selected='true'] :global(.roster-row) {
    color: var(--ui-select-fg, #13160b);
  }

  .roster-item[data-selected='true'] :global(.roster-row:focus-visible) {
    outline-color: var(--ui-select-fg, #13160b);
    outline-offset: -3px;
  }

  .roster-identity {
    display: flex;
    min-width: 0;
    align-items: center;
    gap: 0.625rem;
  }

  .roster-rank {
    width: 1.15rem;
    flex: none;
    color: var(--ui-dim, #818a9a);
    font-family: var(--ui-font-mono, var(--font-mono));
    font-size: 0.625rem;
    font-weight: 700;
    text-align: right;
  }

  .roster-item[data-selected='true'] .roster-rank {
    color: color-mix(in oklab, var(--ui-select-fg, #13160b) 68%, transparent);
  }

  .roster-avatar {
    display: block;
    width: 2.85rem;
    height: 2.85rem;
    flex: none;
    overflow: hidden;
    border-radius: 999px;
    background: var(--ui-surface-2, #171b23);
  }

  .roster-text {
    min-width: 0;
    text-align: left;
  }

  .roster-name-line {
    display: flex;
    min-width: 0;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.125rem 0.375rem;
  }

  .roster-name {
    overflow: hidden;
    max-width: 100%;
    color: var(--ui-ink, #f3f1eb);
    font-family: var(--ui-font-body, var(--font-sans));
    font-size: 0.95rem;
    font-weight: 700;
    line-height: 1.15;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .roster-item[data-selected='true'] .roster-name {
    color: var(--ui-select-fg, #13160b);
  }

  .roster-meta {
    display: block;
    overflow: hidden;
    color: var(--ui-muted, #a8b0be);
    font-family: var(--ui-font-mono, var(--font-mono));
    font-size: 0.72rem;
    line-height: 1.3;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .roster-item[data-selected='true'] .roster-meta {
    color: color-mix(in oklab, var(--ui-select-fg, #13160b) 72%, transparent);
  }

  .roster-ovr {
    display: grid;
    place-items: center;
    min-width: 0;
  }
  .roster-ovr :global(.ui-rating-ring[data-size='sm']) {
    width: 2.85rem;
    height: 2.85rem;
  }

  .roster-min {
    min-width: 2.6rem;
    color: var(--ui-accent-text, var(--ui-ink, #f3f1eb));
    font-family: var(--ui-font-display, var(--font-display));
    font-size: 1.05rem;
    font-weight: 800;
    line-height: 1;
    text-align: right;
    font-variant-numeric: tabular-nums;
  }

  .roster-min small {
    margin-left: 0.08rem;
    color: var(--ui-muted, #a8b0be);
    font-family: var(--ui-font-body, var(--font-sans));
    font-size: 0.625rem;
    font-weight: 600;
  }

  .roster-item[data-selected='true'] .roster-min {
    color: var(--ui-select-fg, #13160b);
  }

  .roster-item[data-selected='true'] .roster-min small {
    color: color-mix(in oklab, var(--ui-select-fg, #13160b) 70%, transparent);
  }

  .roster-row-actions {
    display: inline-flex;
    align-items: center;
    gap: 0.15rem;
    padding-right: 0.35rem;
  }

  .roster-item :global(.roster-row-action) {
    display: grid;
    place-items: center;
    width: 2.35rem;
    height: 2.35rem;
    padding: 0;
    border: 1px solid transparent;
    border-radius: 0.2rem;
    background: transparent;
    color: var(--ui-muted, #a8b0be);
  }

  .roster-item :global(.roster-row-action:hover:not(:disabled)) {
    border-color: var(--ui-line-strong, rgb(243 241 235 / 0.22));
    background: color-mix(in oklab, var(--ui-ink, #f3f1eb) 8%, transparent);
    color: var(--ui-ink, #f3f1eb);
  }

  .roster-item[data-selected='true'] :global(.roster-row-action) {
    color: color-mix(in oklab, var(--ui-select-fg, #13160b) 78%, transparent);
  }

  .roster-item[data-selected='true'] :global(.roster-row-action:hover:not(:disabled)) {
    border-color: color-mix(in oklab, var(--ui-select-fg, #13160b) 28%, transparent);
    background: color-mix(in oklab, var(--ui-select-fg, #13160b) 12%, transparent);
    color: var(--ui-select-fg, #13160b);
  }

  .roster-badge {
    display: inline-flex;
    align-items: center;
    padding: 0.08rem 0.32rem;
    border-radius: 0.14rem;
    font-family: var(--ui-font-body, var(--font-sans));
    font-size: 0.5625rem;
    font-weight: 700;
    letter-spacing: 0.025em;
    line-height: 1.15;
    text-transform: none;
    white-space: nowrap;
  }

  .roster-badge[data-kind='neutral'] {
    background: color-mix(in oklab, var(--ui-ink, #f3f1eb) 9%, transparent);
    color: var(--ui-muted, #a8b0be);
  }

  .roster-badge[data-kind='starter'] {
    background: color-mix(in oklab, var(--ui-accent, #007ac1) 24%, transparent);
    color: var(--ui-accent-text, var(--ui-ink));
  }

  .roster-badge[data-kind='out'] {
    background: color-mix(in oklab, var(--ui-bad, #ef4d4d) 20%, transparent);
    color: color-mix(in oklab, var(--ui-bad, #ef4d4d) 45%, white);
  }

  .roster-badge[data-kind='return'] {
    background: color-mix(in oklab, var(--ui-warn, #f0a83a) 18%, transparent);
    color: var(--ui-warn, #f0a83a);
  }

  .roster-badge[data-kind='slot'] {
    background: color-mix(in oklab, var(--ui-accent-2, #ef3b24) 22%, transparent);
    color: var(--ui-accent-text, var(--ui-ink));
  }

  .roster-badge[data-kind='warn'] {
    background: color-mix(in oklab, var(--ui-warn, #f0a83a) 18%, transparent);
    color: var(--ui-warn, #f0a83a);
  }

  .roster-item[data-selected='true'] .roster-badge[data-kind='starter'],
  .roster-item[data-selected='true'] .roster-badge[data-kind='slot'] {
    background: var(--ui-select-fg, #13160b);
    color: var(--ui-select-bg, #ffda46);
  }

  .roster-item[data-selected='true'] .roster-badge[data-kind='neutral'] {
    background: color-mix(in oklab, var(--ui-select-fg, #13160b) 16%, transparent);
    color: var(--ui-select-fg, #13160b);
  }

  .roster-item[data-selected='true'] .roster-badge[data-kind='out'] {
    background: var(--ui-select-fg, #13160b);
    color: color-mix(in oklab, var(--ui-bad, #ef4d4d) 55%, white);
  }

  .roster-item[data-selected='true'] .roster-badge[data-kind='return'],
  .roster-item[data-selected='true'] .roster-badge[data-kind='warn'] {
    background: var(--ui-select-fg, #13160b);
    color: var(--ui-warn, #f0a83a);
  }

  @media (max-width: 479px) {
    :global(.roster-row) {
      grid-template-columns: minmax(0, 1fr) auto;
      grid-template-areas:
        'identity ovr'
        'identity min';
      row-gap: 0.15rem;
    }

    .roster-identity {
      grid-area: identity;
    }

    .roster-ovr {
      grid-area: ovr;
      align-self: end;
    }

    .roster-min {
      grid-area: min;
      align-self: start;
    }

    .roster-rank {
      display: none;
    }

    .roster-row-actions {
      padding-right: 0.25rem;
    }
  }

  /* Shared desktop scale-up (>=1024px) — keeps the Hot Seat density. */
  @media (min-width: 1024px) {
    .roster-list[data-actions='true'] .roster-head {
      grid-template-columns: minmax(0, 1fr) 3rem 3.5rem 5.85rem;
    }
    .roster-list:not([data-minutes='true'])[data-actions='true'] .roster-head {
      grid-template-columns: minmax(0, 1fr) 3rem 5.85rem;
    }
    :global(.roster-row) {
      gap: 0.61rem;
      padding: 0.549rem 0.427rem;
    }
    .roster-rank {
      font-size: 0.7937rem;
    }
    .roster-name {
      font-size: 0.9912rem;
    }
    .roster-meta {
      font-size: 0.7937rem;
    }
    .roster-min {
      font-size: 1.239rem;
    }
    .roster-min small {
      font-size: 0.7937rem;
    }
    .roster-row-actions {
      gap: 0.183rem;
      padding-right: 0.427rem;
    }
    .roster-item :global(.roster-row-action) {
      width: 2.604rem;
      height: 2.604rem;
    }
    .roster-badge {
      padding: 0.0976rem 0.3904rem;
      font-size: 0.7425rem;
    }
  }
</style>
