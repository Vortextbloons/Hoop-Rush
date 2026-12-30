<script lang="ts">
  import { Ticket } from '@lucide/svelte';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import type { TradeAssetLine } from './hot-seat-trade.js';

  let {
    line,
    compact = false,
  }: {
    line: TradeAssetLine;
    compact?: boolean;
  } = $props();
</script>

<li class="trade-asset-line" data-compact={compact ? 'true' : undefined}>
  {#if line.kind === 'player' && line.playerId !== null}
    <span class="trade-asset-avatar" aria-hidden="true">
      <PlayerPortrait playerId={line.playerId} displayName={line.label} variant="circle" />
    </span>
  {:else}
    <span class="trade-asset-avatar trade-asset-avatar-pick" aria-hidden="true">
      <Ticket size={compact ? 14 : 16} />
    </span>
  {/if}
  <span class="trade-asset-copy">
    <strong>{line.label}</strong>
    <span>{line.meta}</span>
  </span>
  {#if line.kind === 'player' && line.overall !== null}
    <span class="trade-asset-ovr">{line.overall}<small>OVR</small></span>
  {/if}
</li>

<style>
  .trade-asset-line {
    display: flex;
    align-items: center;
    gap: 0.55rem;
    min-width: 0;
  }

  .trade-asset-avatar {
    display: grid;
    flex: none;
    place-items: center;
    width: 2.15rem;
    height: 2.15rem;
    overflow: hidden;
    border: 1px solid rgb(243 241 235 / 0.16);
    border-radius: 999px;
    background: radial-gradient(circle at 38% 26%, #2a3344 0%, #12161e 86%);
    box-shadow: 0 6px 14px -10px rgb(0 0 0 / 0.9);
  }

  .trade-asset-avatar-pick {
    border-radius: 0.32rem;
    border-style: dashed;
    border-color: rgb(255 218 70 / 0.42);
    background: linear-gradient(180deg, rgb(255 218 70 / 0.12), rgb(18 16 10 / 0.86));
    color: var(--trade-gold, #ffda46);
  }

  .trade-asset-copy {
    display: grid;
    flex: 1 1 auto;
    gap: 0.08rem;
    min-width: 0;
  }

  .trade-asset-copy strong {
    overflow: hidden;
    color: var(--hs-ink, #f3f1eb);
    font-size: 0.82rem;
    font-weight: 700;
    line-height: 1.2;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .trade-asset-copy span {
    overflow: hidden;
    color: var(--hs-muted, #a8b0be);
    font-size: 0.65rem;
    font-variant-numeric: tabular-nums;
    line-height: 1.25;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .trade-asset-ovr {
    display: grid;
    flex: none;
    justify-items: end;
    font-family: var(--hs-font-display, 'Barlow Condensed', system-ui, sans-serif);
    font-size: 1.15rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
    line-height: 0.9;
  }

  .trade-asset-ovr small {
    margin-top: 0.14rem;
    color: var(--hs-muted, #a8b0be);
    font-family: var(--hs-font-body, 'Inter', system-ui, sans-serif);
    font-size: 0.46rem;
    font-weight: 700;
    letter-spacing: 0.05em;
  }

  .trade-asset-line[data-compact='true'] {
    gap: 0.45rem;
  }

  .trade-asset-line[data-compact='true'] .trade-asset-avatar {
    width: 1.85rem;
    height: 1.85rem;
  }

  .trade-asset-line[data-compact='true'] .trade-asset-copy strong {
    font-size: 0.76rem;
  }

  .trade-asset-line[data-compact='true'] .trade-asset-ovr {
    font-size: 1rem;
  }

  /* hs-desktop-scale: desktop scale-up (>=1024px) — larger type, airier rows,
     and bigger player wells. Mobile keeps the compact sizes above. */
  @media (min-width: 1024px) {
    .trade-asset-line {
      gap: 0.671rem;
    }
    .trade-asset-avatar {
      width: 2.666rem;
      height: 2.666rem;
    }
    .trade-asset-copy {
      gap: 0.0976rem;
    }
    .trade-asset-copy strong {
      font-size: 1.0004rem;
    }
    .trade-asset-copy span {
      font-size: 0.8255rem;
    }
    .trade-asset-ovr {
      font-size: 1.288rem;
    }
    .trade-asset-ovr small {
      font-size: 0.6072rem;
    }
    .trade-asset-line[data-compact='true'] {
      gap: 0.549rem;
    }
    .trade-asset-line[data-compact='true'] .trade-asset-avatar {
      width: 2.294rem;
      height: 2.294rem;
    }
    .trade-asset-line[data-compact='true'] .trade-asset-copy strong {
      font-size: 0.9272rem;
    }
    .trade-asset-line[data-compact='true'] .trade-asset-ovr {
      font-size: 1.18rem;
    }
  }
</style>
