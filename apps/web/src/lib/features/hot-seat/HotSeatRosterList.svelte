<script lang="ts">
  import type { HotSeatPlayer, HotSeatPlayerHealth } from '@hoop-rush/data-contracts';
  import { ArrowLeftRight, IdCard } from '@lucide/svelte';
  import IconButton from '#lib/components/ui/IconButton.svelte';
  import { formatPositions } from '#lib/player-positions.js';
  import { rosterSlotLabelOf, tenDayGamesRemainingOf } from './hot-seat-roster-presenter.js';
  import HotSeatOverallRing from './HotSeatOverallRing.svelte';
  import HotSeatPortrait from './HotSeatPortrait.svelte';

  interface RosterProjectionInfo {
    readonly starter: boolean;
    readonly projectedMinutes: number;
  }

  let {
    players,
    projectionByPlayerId,
    healthPlayers = {},
    completedRegularSlots = 0,
    selectedPlayerId,
    shopEnabled,
    shopLockReason = null,
    onSelect,
    onOpenProfile,
    onShop,
  }: {
    players: readonly HotSeatPlayer[];
    projectionByPlayerId: ReadonlyMap<string, RosterProjectionInfo>;
    healthPlayers?: Readonly<Record<string, HotSeatPlayerHealth>>;
    completedRegularSlots?: number;
    selectedPlayerId: string | null;
    shopEnabled: boolean;
    shopLockReason?: string | null;
    onSelect: (playerId: string) => void;
    onOpenProfile: (playerId: string) => void;
    onShop: (playerId: string) => void;
  } = $props();
</script>

<div class="overflow-hidden rounded-[0.4rem] border border-[var(--hs-line)] bg-[rgb(8_10_14/0.55)]">
  <div
    class="hidden items-center gap-2 border-b border-[var(--hs-line)] bg-[rgb(10_12_17/0.92)] px-3 py-2 font-mono text-[0.625rem] font-bold tracking-[0.08em] text-[var(--hs-muted)] uppercase sm:grid sm:grid-cols-[minmax(0,1fr)_3.25rem_3.5rem_2.5rem]"
    aria-hidden="true"
  >
    <span>Player</span>
    <span class="text-right">OVR</span>
    <span class="text-right">Min</span>
    <span class="text-right">Move</span>
  </div>
  <ul class="m-0 grid list-none gap-1 p-1.5" aria-label="Team roster">
    {#each players as player, index (player.playerId)}
      {@const selected = selectedPlayerId === player.playerId}
      {@const info = projectionByPlayerId.get(player.playerId)}
      {@const health = healthPlayers[player.playerId]}
      {@const injured = (health?.injuryGamesRemaining ?? 0) > 0}
      <li
        class="hs-roster-item"
        data-selected={selected ? 'true' : undefined}
        data-injured={injured ? 'true' : undefined}
      >
        <button
          type="button"
          class="hs-roster-row"
          aria-pressed={selected}
          aria-label={`Inspect ${player.displayName}, ${Math.round(player.summaryRatings.overallRating)} overall${info?.starter ? ', starter' : ', reserve'}${injured ? ', injured' : ''}`}
          onclick={() => onSelect(player.playerId)}
        >
          <span class="flex min-w-0 items-center gap-2.5">
            <span class="hs-roster-rank" aria-hidden="true"
              >{String(index + 1).padStart(2, '0')}</span
            >
            <span class="h-10 w-10 shrink-0 overflow-hidden rounded-full bg-[var(--hs-surface-2)]">
              <HotSeatPortrait
                playerId={player.playerId}
                displayName={player.displayName}
                variant="circle"
              />
            </span>
            <span class="min-w-0 text-left">
              <span class="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
                <strong class="hs-roster-name">{player.displayName}</strong>
                {#if info?.starter}
                  <span class="hs-row-badge" data-kind="starter">Starter</span>
                {/if}
                {#if injured}
                  <span class="hs-row-badge" data-kind="out">
                    {health?.injurySeverity === 'season-ending'
                      ? 'Season-ending'
                      : `Out ${health?.injuryGamesRemaining ?? 0}G`}
                  </span>
                {/if}
                {#if (health?.returnGamesRemaining ?? 0) > 0}
                  <span class="hs-row-badge" data-kind="return">
                    Return {health?.minutesLimit ?? 0}m
                  </span>
                {/if}
                {#if rosterSlotLabelOf(player) === 'Two-Way'}
                  <span class="hs-row-badge" data-kind="slot">Two-Way</span>
                {:else if rosterSlotLabelOf(player) === '10-Day'}
                  {@const remaining = tenDayGamesRemainingOf(player, completedRegularSlots)}
                  <span class="hs-row-badge" data-kind="slot">
                    10-Day{remaining !== null ? ` · ${remaining}G left` : ''}
                  </span>
                {/if}
              </span>
              <span class="hs-roster-meta">
                {formatPositions(player.positions.playable)} · Age {player.age}
                {#if player.contract.optionType !== 'none'}
                  · {player.contract.optionType === 'team' ? 'TO' : 'PO'}
                {/if}
                {#if player.contract.birdRights}· Bird{/if}
              </span>
            </span>
          </span>
          <span class="hs-roster-ovr">
            <HotSeatOverallRing overall={player.summaryRatings.overallRating} size="sm" />
          </span>
          <span class="hs-roster-min">
            {info?.projectedMinutes ?? 0}<small>m</small>
          </span>
        </button>
        <span class="hs-roster-row-actions">
          <IconButton
            label={`View profile for ${player.displayName}`}
            size="sm"
            class="hs-row-action"
            onclick={() => onOpenProfile(player.playerId)}
          >
            <IdCard size={15} aria-hidden="true" />
          </IconButton>
          <IconButton
            label={shopEnabled
              ? `Shop ${player.displayName} in Trade Room`
              : `Shop ${player.displayName} disabled: ${shopLockReason ?? 'shopping unavailable'}`}
            size="sm"
            class="hs-row-action"
            disabled={!shopEnabled}
            title={shopLockReason ?? `Shop ${player.displayName} in Trade Room`}
            onclick={() => onShop(player.playerId)}
          >
            <ArrowLeftRight size={15} aria-hidden="true" />
          </IconButton>
        </span>
      </li>
    {/each}
  </ul>
</div>

<style>
  .hs-roster-item {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    min-width: 0;
    border: 1px solid transparent;
    border-radius: 0.28rem;
    background: rgb(18 22 29 / 0.72);
    transition:
      background-color 120ms ease,
      border-color 120ms ease;
  }

  .hs-roster-item:nth-child(even):not([data-selected='true']) {
    background: rgb(14 17 23 / 0.78);
  }

  .hs-roster-item:hover:not([data-selected='true']) {
    border-color: var(--hs-line-strong);
    background: rgb(29 34 44 / 0.92);
  }

  .hs-roster-item[data-injured='true']:not([data-selected='true']) {
    border-color: rgb(239 77 77 / 0.28);
    background: rgb(239 77 77 / 0.08);
  }

  .hs-roster-item[data-selected='true'] {
    border-color: #ffda46;
    background: #ffda46;
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.45),
      0 6px 18px -12px rgb(255 218 70 / 0.7);
  }

  .hs-roster-row {
    display: grid;
    width: 100%;
    min-width: 0;
    grid-template-columns: minmax(0, 1fr) auto auto;
    align-items: center;
    gap: 0.5rem;
    padding: 0.45rem 0.35rem 0.45rem 0.35rem;
    border: 0;
    border-radius: 0.28rem;
    background: transparent;
    color: var(--hs-ink);
    cursor: pointer;
    outline: none;
    text-align: left;
  }

  .hs-roster-row:focus-visible {
    outline: 2px solid var(--hs-rim);
    outline-offset: 2px;
  }

  .hs-roster-item[data-selected='true'] .hs-roster-row {
    color: #13160b;
  }

  .hs-roster-item[data-selected='true'] .hs-roster-row:focus-visible {
    outline-color: #13160b;
    outline-offset: -3px;
  }

  .hs-roster-rank {
    width: 1.15rem;
    flex: none;
    font-family: var(--hs-font-mono);
    font-size: 0.625rem;
    font-weight: 700;
    color: var(--hs-dim);
    text-align: right;
  }

  .hs-roster-item[data-selected='true'] .hs-roster-rank {
    color: rgb(19 22 11 / 0.68);
  }

  .hs-roster-name {
    overflow: hidden;
    max-width: 100%;
    color: var(--hs-ink);
    font-family: var(--hs-font-body);
    font-size: 0.8125rem;
    font-weight: 700;
    line-height: 1.15;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hs-roster-item[data-selected='true'] .hs-roster-name {
    color: #13160b;
  }

  .hs-roster-meta {
    display: block;
    overflow: hidden;
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.625rem;
    line-height: 1.3;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hs-roster-item[data-selected='true'] .hs-roster-meta {
    color: rgb(19 22 11 / 0.72);
  }

  .hs-roster-ovr {
    display: grid;
    place-items: center;
    min-width: 2.5rem;
  }

  .hs-roster-min {
    min-width: 2.6rem;
    font-family: var(--hs-font-display);
    font-size: 1.05rem;
    font-weight: 800;
    line-height: 1;
    text-align: right;
    color: var(--hs-rim-text);
    font-variant-numeric: tabular-nums;
  }

  .hs-roster-min small {
    margin-left: 0.08rem;
    font-family: var(--hs-font-body);
    font-size: 0.625rem;
    font-weight: 600;
    color: var(--hs-muted);
  }

  .hs-roster-item[data-selected='true'] .hs-roster-min {
    color: #13160b;
  }

  .hs-roster-item[data-selected='true'] .hs-roster-min small {
    color: rgb(19 22 11 / 0.7);
  }

  .hs-roster-row-actions {
    display: inline-flex;
    align-items: center;
    gap: 0.15rem;
    padding-right: 0.35rem;
  }

  .hs-roster-item :global(.hs-row-action) {
    display: grid;
    place-items: center;
    width: 2.1rem;
    height: 2.1rem;
    padding: 0;
    border: 1px solid transparent;
    border-radius: 0.2rem;
    background: transparent;
    color: var(--hs-muted);
  }

  .hs-roster-item :global(.hs-row-action:hover:not(:disabled)) {
    border-color: var(--hs-line-strong);
    background: rgb(243 241 235 / 0.08);
    color: var(--hs-ink);
  }

  .hs-roster-item[data-selected='true'] :global(.hs-row-action) {
    color: rgb(19 22 11 / 0.78);
  }

  .hs-roster-item[data-selected='true'] :global(.hs-row-action:hover:not(:disabled)) {
    border-color: rgb(19 22 11 / 0.28);
    background: rgb(19 22 11 / 0.12);
    color: #13160b;
  }

  .hs-row-badge {
    display: inline-flex;
    align-items: center;
    padding: 0.08rem 0.32rem;
    border-radius: 0.14rem;
    font-family: var(--hs-font-body);
    font-size: 0.5625rem;
    font-weight: 700;
    letter-spacing: 0.025em;
    line-height: 1.15;
    text-transform: none;
  }

  .hs-row-badge[data-kind='starter'] {
    background: color-mix(in oklab, var(--hs-rim) 24%, transparent);
    color: var(--hs-rim-text);
  }

  .hs-row-badge[data-kind='out'] {
    background: rgb(239 77 77 / 0.2);
    color: #fca5a5;
  }

  .hs-row-badge[data-kind='slot'] {
    background: color-mix(in oklab, var(--hs-rim-2) 22%, transparent);
    color: var(--hs-rim-text);
  }

  .hs-roster-item[data-selected='true'] .hs-row-badge[data-kind='starter'] {
    background: #13160b;
    color: #ffda46;
  }

  .hs-roster-item[data-selected='true'] .hs-row-badge[data-kind='slot'] {
    background: #13160b;
    color: #ffda46;
  }

  .hs-roster-item[data-selected='true'] .hs-row-badge[data-kind='out'] {
    background: #13160b;
    color: #ff8a8a;
  }

  @media (max-width: 479px) {
    .hs-roster-row {
      grid-template-columns: minmax(0, 1fr) auto;
      grid-template-areas:
        'identity ovr'
        'identity min';
      row-gap: 0.15rem;
    }

    .hs-roster-row > :first-child {
      grid-area: identity;
    }

    .hs-roster-ovr {
      grid-area: ovr;
      align-self: end;
    }

    .hs-roster-min {
      grid-area: min;
      align-self: start;
    }

    .hs-roster-rank {
      display: none;
    }

    .hs-roster-row-actions {
      padding-right: 0.25rem;
    }
  }

  /* hs-desktop-scale: desktop scale-up (>=1024px) — larger type, airier rows,
     and bigger player wells. Mobile keeps the compact sizes above. */
  @media (min-width: 1024px) {
    .hs-roster-row {
      gap: 0.61rem;
      padding: 0.549rem 0.427rem 0.549rem 0.427rem;
    }
    .hs-roster-rank {
      font-size: 0.7937rem;
    }
    .hs-roster-name {
      font-size: 0.9912rem;
    }
    .hs-roster-meta {
      font-size: 0.7937rem;
    }
    .hs-roster-min {
      font-size: 1.239rem;
    }
    .hs-roster-min small {
      font-size: 0.7937rem;
    }
    .hs-roster-row-actions {
      gap: 0.183rem;
      padding-right: 0.427rem;
    }
    .hs-roster-item :global(.hs-row-action) {
      width: 2.604rem;
      height: 2.604rem;
    }
    .hs-row-badge {
      padding: 0.0976rem 0.3904rem;
      font-size: 0.7425rem;
    }
  }
</style>
