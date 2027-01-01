<script lang="ts">
  import TradeSalaryTotals from '#lib/components/basketball/trade/TradeSalaryTotals.svelte';
  import { formatMoneyForScenario } from './universe-presentation.js';
  import { formatSignedTradeMoney } from './universe-trade-pieces.ts';
  import { salaryDeltaToneOf } from '#lib/components/basketball/trade/trade-view.ts';
  import { type TradeCapLineDisplay } from './universe-trade-verdict.ts';

  /**
   * FU adapter over the shared TradeSalaryTotals multi-line mode: maps
   * domain cap lines to plain labels inside the dialog surface box.
   */
  let { lines, scenarioId }: { lines: readonly TradeCapLineDisplay[]; scenarioId: string | undefined } = $props();

  const rows = $derived(
    lines.map((line) => ({
      label: line.label,
      currentLabel: formatMoneyForScenario(line.beforeDollars, scenarioId),
      projectedLabel: formatMoneyForScenario(line.afterDollars, scenarioId),
      deltaLabel: formatSignedTradeMoney(line.deltaDollars, scenarioId),
      deltaTone: salaryDeltaToneOf(line.deltaDollars),
    })),
  );
</script>

{#if lines.length > 0}
  <div class="trade-cap-lines">
    <TradeSalaryTotals {rows} ariaLabel="Payroll before and after this trade" />
  </div>
{/if}

<style>
  .trade-cap-lines {
    display: grid;
    gap: 0.3rem;
    min-width: 0;
    padding: 0.55rem 0.7rem;
    border: 1px solid var(--hs-line-soft, rgb(243 241 235 / 0.08));
    border-radius: var(--hs-radius);
    background: rgb(6 8 12 / 0.5);
  }
</style>
