<script lang="ts">
  import { ArrowRight } from '@lucide/svelte';
  import { formatMoneyForScenario } from './hot-seat-presentation.js';
  import {
    formatSignedTradeMoney,
    salaryDeltaToneOf,
    type TradeCapLineDisplay,
  } from './hot-seat-trade.js';

  let {
    lines,
    scenarioId,
  }: {
    lines: readonly TradeCapLineDisplay[];
    scenarioId: string | undefined;
  } = $props();
</script>

{#if lines.length > 0}
  <div class="trade-cap-lines" aria-label="Payroll before and after this trade">
    <div class="trade-cap-lines-head" aria-hidden="true">
      <span>Payroll</span>
      <span>Before</span>
      <span>After trade</span>
    </div>
    {#each lines as line (line.label)}
      <div class="trade-cap-line">
        <strong class="trade-cap-line-team">{line.label}</strong>
        <span class="trade-cap-line-money">
          {formatMoneyForScenario(line.beforeDollars, scenarioId)}
        </span>
        <ArrowRight size={12} class="trade-cap-line-arrow" aria-hidden="true" />
        <span class="trade-cap-line-money trade-cap-line-after">
          {formatMoneyForScenario(line.afterDollars, scenarioId)}
        </span>
        <span
          class="trade-cap-line-delta"
          data-tone={salaryDeltaToneOf(line.deltaDollars)}
        >
          {formatSignedTradeMoney(line.deltaDollars, scenarioId)}
        </span>
      </div>
    {/each}
  </div>
{/if}

<style>
  .trade-cap-lines {
    display: grid;
    gap: 0.3rem;
    min-width: 0;
    padding: 0.55rem 0.7rem;
    border: 1px solid var(--hs-line-soft, rgb(243 241 235 / 0.08));
    border-radius: 0.4rem;
    background: rgb(6 8 12 / 0.5);
  }

  .trade-cap-lines-head,
  .trade-cap-line {
    display: grid;
    grid-template-columns: minmax(3.2rem, 0.8fr) auto auto auto auto;
    align-items: center;
    gap: 0.45rem;
    min-width: 0;
  }

  .trade-cap-lines-head {
    color: var(--hs-dim, #8b95a7);
    font-size: 0.58rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  /* Head labels sit over Team · Before · After; the arrow/delta columns
     in each row have no head label, so offset the After label past them. */
  .trade-cap-lines-head span:nth-child(3) {
    grid-column: 4;
  }

  .trade-cap-line-team {
    overflow: hidden;
    color: var(--hs-ink, #f3f1eb);
    font-size: 0.74rem;
    font-weight: 800;
    letter-spacing: 0.04em;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .trade-cap-line-money {
    color: var(--hs-muted, #a8b0be);
    font-family: var(--hs-font-mono, ui-monospace, monospace);
    font-size: 0.72rem;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .trade-cap-line-after {
    color: var(--hs-ink, #f3f1eb);
    font-weight: 700;
  }

  .trade-cap-line-arrow {
    color: var(--hs-dim, #8b95a7);
  }

  .trade-cap-line-delta {
    padding: 0.1rem 0.42rem;
    border-radius: 999px;
    background: rgb(243 241 235 / 0.08);
    color: var(--hs-muted, #a8b0be);
    font-family: var(--hs-font-mono, ui-monospace, monospace);
    font-size: 0.66rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .trade-cap-line-delta[data-tone='increase'] {
    background: rgb(239 77 77 / 0.16);
    color: #fca5a5;
  }

  .trade-cap-line-delta[data-tone='decrease'] {
    background: rgb(46 201 113 / 0.16);
    color: #86efac;
  }
</style>
