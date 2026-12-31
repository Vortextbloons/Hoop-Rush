<script lang="ts">
  import type { FranchiseUniverseTeam } from '@hoop-rush/data-contracts';
  import { ArrowLeftRight } from '@lucide/svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import FranchiseUniverseTradeAssetLine from './FranchiseUniverseTradeAssetLine.svelte';
  import { teamIdentityOf } from './universe-presentation.js';
  import type { TradeAssetLine } from './universe-trade.js';

  let {
    sent,
    received,
    compact = false,
    sentTeam = null,
    receivedTeam = null,
    seasonKey = undefined,
  }: {
    sent: readonly TradeAssetLine[];
    received: readonly TradeAssetLine[];
    compact?: boolean;
    /** Team logos for the side headers, when the caller knows both clubs. */
    sentTeam?: FranchiseUniverseTeam | null;
    receivedTeam?: FranchiseUniverseTeam | null;
    seasonKey?: string | undefined;
  } = $props();
</script>

<div
  class="trade-package"
  data-compact={compact ? 'true' : undefined}
  role="group"
  aria-label="Trade package"
>
  <section class="trade-package-side" aria-label="You send">
    <div class="trade-package-head flex justify-between gap-2">
      <span class="trade-package-side-id">
        {#if sentTeam !== null}
          <span class="trade-package-logo" aria-hidden="true">
            <TeamLogo team={teamIdentityOf(sentTeam)} {seasonKey} size="sm" />
          </span>
        {/if}
        <span class="trade-package-label hs-type-label font-extrabold uppercase">You send</span>
        {#if sentTeam !== null}
          <span class="trade-package-abbr">{sentTeam.abbreviation}</span>
        {/if}
      </span>
      <span class="trade-package-count">
        {sent.length} piece{sent.length === 1 ? '' : 's'}
      </span>
    </div>
    {#if sent.length === 0}
      <p class="trade-package-empty">No outgoing pieces</p>
    {:else}
      <ul class="trade-package-lines">
        {#each sent as line (`${line.kind}:${line.id}`)}
          <FranchiseUniverseTradeAssetLine {line} {compact} />
        {/each}
      </ul>
    {/if}
  </section>

  <span class="trade-package-exchange" aria-hidden="true"><ArrowLeftRight size={16} /></span>

  <section class="trade-package-side trade-package-side-receive" aria-label="You receive">
    <div class="trade-package-head flex justify-between gap-2">
      <span class="trade-package-side-id">
        {#if receivedTeam !== null}
          <span class="trade-package-logo" aria-hidden="true">
            <TeamLogo team={teamIdentityOf(receivedTeam)} {seasonKey} size="sm" />
          </span>
        {/if}
        <span class="trade-package-label hs-type-label font-extrabold uppercase">You receive</span>
        {#if receivedTeam !== null}
          <span class="trade-package-abbr">{receivedTeam.abbreviation}</span>
        {/if}
      </span>
      <span class="trade-package-count">
        {received.length} piece{received.length === 1 ? '' : 's'}
      </span>
    </div>
    {#if received.length === 0}
      <p class="trade-package-empty">No incoming pieces</p>
    {:else}
      <ul class="trade-package-lines">
        {#each received as line (`${line.kind}:${line.id}`)}
          <FranchiseUniverseTradeAssetLine {line} {compact} />
        {/each}
      </ul>
    {/if}
  </section>
</div>

<style>
  .trade-package {
    display: grid;
    gap: 0.55rem;
    align-items: stretch;
    min-width: 0;
  }

  .trade-package-side {
    display: grid;
    align-content: start;
    gap: 0.5rem;
    min-width: 0;
    padding: 0.7rem 0.72rem;
    border: 1px solid var(--hs-line-soft, rgb(243 241 235 / 0.065));
    border-radius: 0.4rem;
    background: rgb(8 11 15 / 0.52);
  }

  .trade-package-side-receive {
    border-color: rgb(255 218 70 / 0.22);
    background:
      radial-gradient(100% 120% at 0% 0%, rgb(255 218 70 / 0.07), transparent 62%),
      rgb(8 11 15 / 0.52);
  }

  .trade-package-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .trade-package-side-id {
    display: inline-flex;
    align-items: center;
    gap: 0.45rem;
    min-width: 0;
  }

  .trade-package-logo {
    display: grid;
    flex: none;
    place-items: center;
    width: 1.7rem;
    height: 1.7rem;
  }

  .trade-package-logo :global(.team-logo) {
    width: 100%;
    height: 100%;
  }

  .trade-package-abbr {
    color: var(--hs-muted, #a8b0be);
    font-family: var(--hs-font-mono, ui-monospace, monospace);
    font-size: 0.68rem;
    font-weight: 700;
    letter-spacing: 0.04em;
  }

  .trade-package-label {
    color: var(--hs-ink, #f3f1eb);
    letter-spacing: 0.06em;
  }

  .trade-package-side-receive .trade-package-label {
    color: #ffec9e;
  }

  .trade-package-count {
    color: var(--hs-muted, #a8b0be);
    font-size: 0.64rem;
    font-variant-numeric: tabular-nums;
  }

  .trade-package-empty {
    margin: 0;
    padding: 0.35rem 0;
    color: var(--hs-muted, #a8b0be);
    font-size: 0.72rem;
    font-style: italic;
  }

  .trade-package-lines {
    display: grid;
    gap: 0.6rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .trade-package-exchange {
    display: grid;
    place-items: center;
    min-height: 1.1rem;
    color: var(--trade-gold, #ffda46);
    opacity: 0.85;
  }

  .trade-package[data-compact='true'] {
    gap: 0.42rem;
  }

  .trade-package[data-compact='true'] .trade-package-side {
    gap: 0.5rem;
    padding: 0.7rem 0.75rem;
  }

  .trade-package[data-compact='true'] .trade-package-lines {
    gap: 0.55rem;
  }

  .trade-package-exchange :global(svg) {
    transform: rotate(90deg);
  }

  @media (min-width: 560px) {
    .trade-package {
      grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
      gap: 0.45rem;
    }
    .trade-package-exchange :global(svg) {
      transform: none;
    }
  }

  /* Offer cards are query containers: below ~31rem of card width the two
     sides stack (send over receive) instead of truncating asset lines. */
  @container (min-width: 31rem) {
    .trade-package {
      grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
      gap: 0.5rem;
    }
    .trade-package-exchange :global(svg) {
      transform: none;
    }
  }

  @container (max-width: 30.99rem) {
    .trade-package {
      grid-template-columns: minmax(0, 1fr);
    }
    .trade-package-exchange :global(svg) {
      transform: rotate(90deg);
    }
  }

  /* hs-desktop-scale: desktop scale-up (>=1024px) — larger type, airier rows,
     and bigger player wells. Mobile keeps the compact sizes above. */
  @media (min-width: 1024px) {
    .trade-package {
      gap: 0.671rem;
    }
    .trade-package-side {
      gap: 0.61rem;
      padding: 0.854rem 0.8784rem;
    }
    .trade-package-head {
      gap: 0.61rem;
    }
    .trade-package-label {
      font-size: 0.8636rem;
    }
    .trade-package-count {
      font-size: 0.8128rem;
    }
    .trade-package-empty {
      padding: 0.427rem 0;
      font-size: 0.9144rem;
    }
    .trade-package-lines {
      gap: 0.732rem;
    }
    .trade-package[data-compact='true'] {
      gap: 0.5124rem;
    }
    .trade-package[data-compact='true'] .trade-package-side {
      gap: 0.61rem;
      padding: 0.854rem 0.915rem;
    }
    .trade-package[data-compact='true'] .trade-package-lines {
      gap: 0.671rem;
    }
  }
</style>
