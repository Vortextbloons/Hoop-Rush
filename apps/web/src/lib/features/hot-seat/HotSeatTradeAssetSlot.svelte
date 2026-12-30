<script lang="ts">
  import type { HotSeatDraftAsset, HotSeatPlayer } from '@hoop-rush/data-contracts';
  import { Check, Plus, Ticket } from '@lucide/svelte';
  import { formatMoneyForScenario, assetShortLabel } from './hot-seat-presentation.js';
  import HotSeatOverallRing from './HotSeatOverallRing.svelte';
  import HotSeatPortrait from './HotSeatPortrait.svelte';

  let {
    kind,
    player = null,
    asset = null,
    selected,
    scenarioId,
    abbrOf,
    onToggle,
  }: {
    kind: 'player' | 'pick';
    player?: HotSeatPlayer | null;
    asset?: HotSeatDraftAsset | null;
    selected: boolean;
    scenarioId: string;
    abbrOf: (id: string) => string;
    onToggle: () => void;
  } = $props();

  const ovr = $derived(player === null ? null : Math.round(player.summaryRatings.overallRating));
  const salary = $derived(
    player === null ? '' : formatMoneyForScenario(player.contract.salaryDollars, scenarioId),
  );
  const pickLabel = $derived(asset === null ? '' : assetShortLabel(asset, abbrOf));
  const pickRound = $derived(asset === null ? '' : asset.round === 1 ? '1st' : '2nd');
  const pickMeta = $derived(
    asset === null
      ? ''
      : `${asset.kind === 'swap' ? 'Pick swap' : 'Draft pick'} · ${asset.protection}`,
  );
  const accessibleLabel = $derived.by(() => {
    if (kind === 'player' && player !== null) {
      return `${selected ? 'Remove' : 'Add'} ${player.displayName}, ${player.positions.primary}, ${ovr ?? 0} overall, ${salary} salary`;
    }
    if (kind === 'pick' && asset !== null) {
      return `${selected ? 'Remove' : 'Add'} ${pickLabel}, ${asset.protection}`;
    }
    return selected ? 'Remove asset' : 'Add asset';
  });
</script>

<button
  type="button"
  class="trade-slot"
  aria-pressed={selected}
  aria-label={accessibleLabel}
  onclick={onToggle}
>
  <span class="trade-slot-avatar" aria-hidden="true">
    {#if kind === 'player' && player !== null}
      <HotSeatPortrait
        playerId={player.playerId}
        displayName={player.displayName}
        variant="circle"
      />
    {:else}
      <Ticket size={19} strokeWidth={2.2} />
    {/if}
  </span>

  <span class="trade-slot-body">
    <strong class="trade-slot-name">
      {kind === 'player' && player !== null ? player.displayName : pickLabel}
    </strong>
    <span class="trade-slot-meta">
      {#if kind === 'player' && player !== null}
        {player.positions.primary} · {player.contract.yearsRemaining}y · {salary}
      {:else if asset !== null}
        {pickRound} · {pickMeta}
      {:else}
        Asset unavailable
      {/if}
    </span>
  </span>

  <span class="trade-slot-trailing">
    {#if kind === 'player' && ovr !== null}
      <HotSeatOverallRing overall={ovr} size="sm" />
    {/if}
    <span class="trade-slot-action" aria-hidden="true">
      {#if selected}
        <Check size={13} strokeWidth={3} />
      {:else}
        <Plus size={13} strokeWidth={2.6} />
      {/if}
    </span>
  </span>
</button>

<style>
  .trade-slot {
    display: flex;
    align-items: center;
    gap: 0.65rem;
    width: 100%;
    min-width: 0;
    min-height: 2.85rem;
    padding: 0.42rem 0.55rem;
    border: 1px solid var(--hs-line, rgb(243 241 235 / 0.11));
    border-radius: 0.3rem;
    background: linear-gradient(180deg, rgb(17 21 28 / 0.86) 0%, rgb(9 12 16 / 0.7) 100%);
    color: var(--hs-ink, #f3f1eb);
    font: inherit;
    text-align: left;
    cursor: pointer;
    outline: none;
    transition:
      border-color 140ms ease,
      background-color 140ms ease,
      color 140ms ease,
      box-shadow 140ms ease;
  }

  .trade-slot:hover {
    border-color: color-mix(in oklab, var(--trade-gold, #ffda46) 68%, var(--hs-line, #ffffff));
    background: linear-gradient(180deg, rgb(34 34 27 / 0.92) 0%, rgb(18 17 11 / 0.82) 100%);
  }

  .trade-slot:focus-visible {
    outline: 2px solid var(--trade-gold, #ffda46);
    outline-offset: 2px;
  }

  .trade-slot[aria-pressed='true'] {
    border-color: var(--trade-gold, #ffda46);
    background: linear-gradient(180deg, #ffe36e 0%, var(--trade-gold, #ffda46) 100%);
    color: var(--trade-gold-ink, #090b0f);
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.44),
      0 8px 20px -14px rgb(255 218 70 / 0.78);
  }

  .trade-slot[aria-pressed='true']:hover {
    border-color: #fff0ad;
    background: linear-gradient(180deg, #ffeb96 0%, #ffe15c 100%);
  }

  .trade-slot-avatar {
    display: grid;
    flex: none;
    place-items: center;
    width: 2.2rem;
    height: 2.2rem;
    overflow: hidden;
    border: 1px solid rgb(243 241 235 / 0.16);
    border-radius: 999px;
    background: #141922;
    color: var(--hs-muted, #a8b0be);
  }

  .trade-slot[aria-pressed='true'] .trade-slot-avatar {
    border-color: rgb(21 18 4 / 0.55);
    background: #171204;
    color: var(--trade-gold, #ffda46);
  }

  .trade-slot-body {
    display: grid;
    flex: 1 1 auto;
    min-width: 0;
    gap: 0.08rem;
  }

  .trade-slot-name {
    overflow: hidden;
    font-size: 0.8125rem;
    font-weight: 700;
    line-height: 1.18;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .trade-slot-meta {
    overflow: hidden;
    color: var(--hs-muted, #a8b0be);
    font-family: var(--hs-font-body, 'Inter', system-ui, sans-serif);
    font-size: 0.65rem;
    font-variant-numeric: tabular-nums;
    line-height: 1.25;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .trade-slot[aria-pressed='true'] .trade-slot-meta {
    color: rgb(21 18 4 / 0.78);
  }

  .trade-slot-trailing {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 0.5rem;
  }

  .trade-slot-action {
    display: grid;
    place-items: center;
    width: 1.55rem;
    height: 1.55rem;
    border: 1px solid rgb(243 241 235 / 0.18);
    border-radius: 999px;
    background: rgb(243 241 235 / 0.05);
    color: var(--hs-muted, #a8b0be);
  }

  .trade-slot[aria-pressed='true'] .trade-slot-action {
    border-color: #171204;
    background: #171204;
    color: var(--trade-gold, #ffda46);
  }

  @media (prefers-reduced-motion: reduce) {
    .trade-slot {
      transition: none;
    }
  }
</style>
