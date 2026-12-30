<script lang="ts">
  import type { CapRushDraftView } from '@hoop-rush/application/cap-rush';
  import {
    CAP_RUSH_CAP_LINE_DOLLARS,
    CAP_RUSH_FIRST_APRON_DOLLARS,
  } from '@hoop-rush/data-contracts';
  import Panel from '#lib/components/ui/Panel.svelte';
  import CapBar from '#lib/components/CapBar.svelte';
  import CapStatusBadge from '#lib/components/CapStatusBadge.svelte';
  import {
    apronPenaltyRows,
    apronPenaltyTitle,
    apronPressurePercent,
  } from './cap-rush-presentation.ts';
  import { formatMillions } from '#lib/format.js';
  import StatGrid from '#lib/components/ui/StatGrid.svelte';
  import StatTile from '#lib/components/ui/StatTile.svelte';

  let { view }: { view: CapRushDraftView } = $props();

  const payroll = $derived(view.payrollDollars);
  const capPct = $derived((CAP_RUSH_CAP_LINE_DOLLARS / view.hardLimitDollars) * 100);
  const firstApronPct = $derived((CAP_RUSH_FIRST_APRON_DOLLARS / view.hardLimitDollars) * 100);
  const penaltyRows = $derived(apronPenaltyRows(view.payrollDollars));
  const target = $derived(view.slots.find((slot) => slot.highestPaid) ?? null);
</script>

<Panel as="section" class="px-4 py-2.5 sm:px-5 sm:py-3" aria-label="Payroll and apron status">
  <div
    class="grid gap-3 lg:grid-cols-[minmax(170px,210px)_minmax(0,1fr)_minmax(250px,auto)] lg:items-center lg:gap-5"
  >
    <div class="flex items-center justify-between gap-3 lg:block">
      <div>
        <p class="ui-label text-muted-foreground">Player payroll</p>
        <p class="font-display mt-0.5 text-3xl font-extrabold tracking-tight tabular-nums">
          {formatMillions(payroll)}
        </p>
      </div>
      <CapStatusBadge status={view.status} class="shrink-0 px-2.5 py-1 text-[11px] lg:mt-1" />
    </div>

    <div class="min-w-0">
      <CapBar
        payrollDollars={payroll}
        hardLimitDollars={view.hardLimitDollars}
        capLineDollars={CAP_RUSH_CAP_LINE_DOLLARS}
        firstApronDollars={CAP_RUSH_FIRST_APRON_DOLLARS}
        ariaLabel="Player payroll"
        valueText={`${formatMillions(payroll)} of ${formatMillions(view.hardLimitDollars)} hard limit`}
        size="lg"
      />
      <div
        class="mt-1.5 flex font-mono text-[11px] tracking-[0.04em] text-muted-foreground uppercase sm:text-[11px]"
      >
        <span class="flex justify-between" style:width={`${capPct}%`}>
          <span>$0</span><span>{formatMillions(CAP_RUSH_CAP_LINE_DOLLARS)}</span>
        </span>
        <span class="invisible text-center sm:visible" style:width={`${firstApronPct - capPct}%`}>
          {formatMillions(CAP_RUSH_FIRST_APRON_DOLLARS)}
        </span>
        <span class="text-right" style:width={`${100 - firstApronPct}%`}>
          {formatMillions(view.hardLimitDollars)}
        </span>
      </div>
    </div>

    <StatGrid columns={3} mobile={2}>
      <StatTile
        label="Room"
        size="sm"
        surface="tile"
        valueClass="font-sans text-[11px] font-extrabold sm:text-xs"
        tone={view.remainingRoomDollars < 0 ? 'negative' : 'default'}
        value={formatMillions(view.remainingRoomDollars)}
      />
      <StatTile
        label="Limit"
        size="sm"
        surface="tile"
        valueClass="font-sans text-[11px] font-extrabold sm:text-xs"
        value={formatMillions(view.hardLimitDollars)}
      />
      <StatTile
        label="Target"
        size="sm"
        surface="tile"
        valueClass="font-sans text-[11px] leading-tight font-extrabold sm:text-xs"
        value={target?.player?.displayName ?? '—'}
      />
    </StatGrid>
  </div>

  <div class="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line-soft pt-2.5">
    {#if view.status === 'illegal'}
      <p class="text-[11px] font-bold text-negative">
        Over the hard limit. Reduce salaries below {formatMillions(view.hardLimitDollars)}.
      </p>
    {:else}
      <p class="text-[11px] font-bold">{apronPenaltyTitle(view.status)}</p>
      {#if view.status === 'first-apron' || view.status === 'second-apron'}
        <span class="font-mono text-[11px] text-muted-foreground">
          {apronPressurePercent(view.payrollDollars)}% pressure
        </span>
      {/if}
      {#if penaltyRows.length > 0}
        <details class="text-[11px] text-muted-foreground">
          <summary
            class="flex min-h-11 cursor-pointer items-center font-mono tracking-[0.08em] uppercase outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            View rating cuts
          </summary>
          <ul class="mt-1 flex flex-wrap gap-1.5">
            {#each penaltyRows as row (row.label)}
              <li
                class="rounded border border-line-soft bg-surface-1 px-1.5 py-0.5 font-mono text-[11px] font-semibold"
              >
                {row.label} <span class="text-primary">−{row.reduction}</span>
              </li>
            {/each}
          </ul>
        </details>
      {:else}
        <p class="hidden text-[11px] text-muted-foreground sm:block">
          Every player keeps their original ratings.
        </p>
      {/if}
    {/if}
  </div>
</Panel>
