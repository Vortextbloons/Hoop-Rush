<script lang="ts">
  import type { HotSeatDraftAsset, HotSeatPlayer } from '@hoop-rush/data-contracts';
  import { Check, Lock, Plus, Ticket } from '@lucide/svelte';
  import { formatMoneyForScenario, assetShortLabel } from './hot-seat-presentation.js';
  import RatingRing from '#lib/components/basketball/RatingRing.svelte';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import { tradeBlockTagLabel } from './hot-seat-trade.js';

  let {
    kind,
    player = null,
    asset = null,
    selected,
    scenarioId,
    abbrOf,
    tags = [],
    frozen = false,
    onToggle,
  }: {
    kind: 'player' | 'pick';
    player?: HotSeatPlayer | null;
    asset?: HotSeatDraftAsset | null;
    selected: boolean;
    scenarioId: string;
    abbrOf: (id: string) => string;
    tags?: readonly string[];
    frozen?: boolean;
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
      return `${selected ? 'Remove' : 'Add'} ${pickLabel}, ${asset.protection}${
        frozen ? ', frozen by the second-apron penalty and cannot be traded' : ''
      }`;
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
      <PlayerPortrait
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
    {#if frozen}
      <span class="trade-slot-frozen">
        <Lock size={11} strokeWidth={2.4} aria-hidden="true" />
        Frozen · 2nd apron penalty
      </span>
    {/if}
    {#if tags.length > 0}
      <span
        class="trade-slot-tags"
        aria-label={`Market tags: ${tags.map(tradeBlockTagLabel).join(', ')}`}
      >
        {#each tags.slice(0, 2) as tag (tag)}
          <span class="trade-slot-tag" data-tag={tag}>{tradeBlockTagLabel(tag)}</span>
        {/each}
      </span>
    {/if}
  </span>

  <span class="trade-slot-trailing">
    {#if kind === 'player' && ovr !== null}
      <RatingRing overall={ovr} size="sm" />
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

  .trade-slot-tags {
    display: flex;
    flex-wrap: wrap;
    gap: 0.28rem;
    margin-top: 0.18rem;
  }

  .trade-slot-tag {
    padding: 0.08rem 0.38rem;
    border: 1px solid color-mix(in oklab, var(--trade-gold, #ffda46) 45%, transparent);
    border-radius: 999px;
    background: rgb(255 218 70 / 0.12);
    color: #ffec9e;
    font-size: 0.6rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    line-height: 1.3;
    text-transform: uppercase;
  }

  .trade-slot-frozen {
    display: inline-flex;
    align-items: center;
    gap: 0.28rem;
    margin-top: 0.18rem;
    width: fit-content;
    padding: 0.08rem 0.38rem;
    border: 1px solid rgb(120 192 240 / 0.5);
    border-radius: 999px;
    background: rgb(120 192 240 / 0.14);
    color: #bfe3fb;
    font-size: 0.6rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    line-height: 1.3;
    text-transform: uppercase;
  }

  .trade-slot[aria-pressed='true'] .trade-slot-frozen {
    border-color: rgb(21 18 4 / 0.4);
    background: rgb(21 18 4 / 0.14);
    color: #171204;
  }

  .trade-slot-tag[data-tag='untouchable'],
  .trade-slot-tag[data-tag='franchise-core'] {
    border-color: rgb(120 192 240 / 0.5);
    background: rgb(120 192 240 / 0.14);
    color: #bfe3fb;
  }

  .trade-slot-tag[data-tag='rival-interest'] {
    border-color: rgb(240 168 58 / 0.55);
    background: rgb(240 168 58 / 0.16);
    color: #ffd9a3;
  }

  .trade-slot[aria-pressed='true'] .trade-slot-tag {
    border-color: rgb(21 18 4 / 0.4);
    background: rgb(21 18 4 / 0.14);
    color: #171204;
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

  /* hs-desktop-scale: desktop scale-up (>=1024px) — larger type, airier rows,
     and bigger player wells. Mobile keeps the compact sizes above. */
  @media (min-width: 1024px) {
    .trade-slot {
      gap: 0.793rem;
      padding: 0.5124rem 0.671rem;
    }
    .trade-slot-avatar {
      width: 2.728rem;
      height: 2.728rem;
    }
    .trade-slot-body {
      gap: 0.0976rem;
    }
    .trade-slot-name {
      font-size: 0.9912rem;
    }
    .trade-slot-meta {
      font-size: 0.8255rem;
    }
    .trade-slot-trailing {
      gap: 0.61rem;
    }
    .trade-slot-action {
      width: 1.922rem;
      height: 1.922rem;
    }
  }
</style>
