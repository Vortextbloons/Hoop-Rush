<script lang="ts">
  import { ArrowRight } from '@lucide/svelte';
  import type { TradeSalaryDeltaTone } from './trade-view.ts';

  export interface TradeSalaryRow {
    readonly label: string;
    readonly currentLabel: string;
    readonly projectedLabel: string;
    readonly deltaLabel: string;
    readonly deltaTone: TradeSalaryDeltaTone;
  }

  let {
    currentLabel = '',
    projectedLabel = '',
    deltaLabel = '',
    deltaTone = 'flat',
    heading = null,
    ariaLabel = 'Salary impact',
    rows = null,
  }: {
    currentLabel?: string;
    projectedLabel?: string;
    deltaLabel?: string;
    deltaTone?: TradeSalaryDeltaTone;
    heading?: string | null;
    ariaLabel?: string;
    /** Multi-team before→after lines (confirm/offer dialogs); wins over the single-line props. */
    rows?: readonly TradeSalaryRow[] | null;
  } = $props();
</script>

<div class="trade-totals" aria-label={ariaLabel}>
  {#if rows !== null}
    <div class="trade-totals-rows-head" aria-hidden="true">
      <span>Payroll</span>
      <span>Before</span>
      <span>After trade</span>
    </div>
    {#each rows as row (row.label)}
      <div class="trade-totals-row">
        <strong class="trade-totals-row-label">{row.label}</strong>
        <span class="trade-totals-row-money">{row.currentLabel}</span>
        <span class="trade-totals-arrow" aria-hidden="true"><ArrowRight size={12} /></span>
        <span class="trade-totals-row-money trade-totals-after-strong">{row.projectedLabel}</span>
        <span class="trade-totals-delta" data-tone={row.deltaTone}>{row.deltaLabel}</span>
      </div>
    {/each}
  {:else if heading !== null}
    <div class="trade-totals-head">
      <span class="trade-totals-heading">{heading}</span>
      <span class="trade-totals-delta" data-tone={deltaTone}>{deltaLabel}</span>
    </div>
    <div class="trade-totals-flow">
      <div class="trade-totals-cell">
        <span>Before</span>
        <strong>{currentLabel}</strong>
      </div>
      <span class="trade-totals-arrow" aria-hidden="true"><ArrowRight size={15} /></span>
      <div class="trade-totals-cell">
        <span>After trade</span>
        <strong class="trade-totals-after">{projectedLabel}</strong>
      </div>
    </div>
  {:else}
    <div class="trade-totals-flow">
      <div class="trade-totals-cell">
        <span>Current payroll</span>
        <strong>{currentLabel}</strong>
      </div>
      <span class="trade-totals-arrow" aria-hidden="true"><ArrowRight size={15} /></span>
      <div class="trade-totals-cell">
        <span>Projected after trade</span>
        <strong class="trade-totals-after">{projectedLabel}</strong>
      </div>
      <span class="trade-totals-delta" data-tone={deltaTone}>({deltaLabel})</span>
    </div>
  {/if}
</div>

<style>
  .trade-totals {
    display: grid;
    gap: 0.35rem;
    min-width: 0;
  }
  .trade-totals-head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.4rem;
  }
  .trade-totals-heading {
    color: var(--trade-muted, var(--hs-muted, #a8b0be));
    font-size: 0.6rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }
  .trade-totals-flow {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr) auto;
    align-items: center;
    gap: 0.45rem;
    min-width: 0;
  }
  .trade-totals-flow:has(> :nth-child(3):last-child) {
    grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  }
  .trade-totals-cell {
    display: grid;
    gap: 0.06rem;
    min-width: 0;
  }
  .trade-totals-cell span {
    color: var(--trade-dim, var(--hs-dim, #8a93a3));
    font-size: 0.55rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }
  .trade-totals-cell strong {
    color: var(--trade-ink, var(--hs-ink, #f3f1eb));
    font-family: var(--hs-font-mono, ui-monospace, monospace);
    font-size: 0.7rem;
    font-variant-numeric: tabular-nums;
  }
  .trade-totals-after {
    padding: 0.28rem 0.35rem;
    border: 1px solid var(--trade-line-soft, var(--hs-line-soft, rgb(243 241 235 / 0.065)));
    border-radius: var(--trade-radius, 0.3rem);
    background: rgb(243 241 235 / 0.03);
  }
  .trade-totals-arrow {
    color: var(--trade-dim, var(--hs-dim, #8a93a3));
  }
  .trade-totals-delta {
    display: inline-flex;
    align-items: center;
    padding: 0.14rem 0.4rem;
    border-radius: 999px;
    font-family: var(--hs-font-mono, ui-monospace, monospace);
    font-size: 0.6rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .trade-totals-delta[data-tone='increase'] {
    background: rgb(239 77 77 / 0.15);
    color: #fca5a5;
  }
  .trade-totals-delta[data-tone='decrease'] {
    background: rgb(46 201 113 / 0.14);
    color: #86efac;
  }
  .trade-totals-delta[data-tone='flat'] {
    background: rgb(243 241 235 / 0.06);
    color: var(--trade-muted, var(--hs-muted, #a8b0be));
  }
  /* Multi-line rows mode (confirm/offer dialogs): compact per-team lines
     sharing the single-line delta pill above. */
  .trade-totals-rows-head,
  .trade-totals-row {
    display: grid;
    grid-template-columns: minmax(3.2rem, 0.8fr) auto auto auto auto;
    align-items: center;
    gap: 0.45rem;
    min-width: 0;
  }
  .trade-totals-rows-head {
    color: var(--trade-dim, var(--hs-dim, #8a93a3));
    font-size: 0.6rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }
  /* Head labels sit over Team · Before · After; arrow/delta columns have
     no head label, so offset After past them (matches the FU wrapper). */
  .trade-totals-rows-head span:nth-child(3) {
    grid-column: 4;
  }
  .trade-totals-row-label {
    overflow: hidden;
    color: var(--trade-ink, var(--hs-ink, #f3f1eb));
    font-size: 0.75rem;
    font-weight: 800;
    letter-spacing: 0.04em;
    text-overflow: ellipsis;
    text-transform: uppercase;
    white-space: nowrap;
  }
  .trade-totals-row-money {
    color: var(--trade-muted, var(--hs-muted, #a8b0be));
    font-family: var(--hs-font-mono, ui-monospace, monospace);
    font-size: 0.72rem;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .trade-totals-after-strong {
    color: var(--trade-ink, var(--hs-ink, #f3f1eb));
    font-weight: 700;
  }
</style>
