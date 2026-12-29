<script lang="ts">
  import Meter from '#lib/components/ui/Meter.svelte';
  import type { MeterSegment } from '#lib/components/ui/Meter.svelte';

  let {
    payrollDollars,
    hardLimitDollars,
    capLineDollars,
    firstApronDollars,
    ariaLabel,
    valueText = undefined,
    size = 'lg',
    class: className = '',
  }: {
    payrollDollars: number;
    hardLimitDollars: number;
    capLineDollars: number;
    firstApronDollars: number;
    ariaLabel: string;
    valueText?: string;
    size?: 'sm' | 'md' | 'lg';
    class?: string;
  } = $props();

  const clampedPayroll = $derived(
    hardLimitDollars > 0 ? Math.min(Math.max(payrollDollars, 0), hardLimitDollars) : 0,
  );
  const pctOf = (dollars: number): number =>
    hardLimitDollars > 0 ? Math.min(100, Math.max(0, (dollars / hardLimitDollars) * 100)) : 0;
  const capPct = $derived(pctOf(capLineDollars));
  const firstApronPct = $derived(pctOf(firstApronDollars));
  const segments = $derived<readonly MeterSegment[]>([
    { widthPct: capPct, tone: 'positive' },
    { widthPct: Math.max(0, firstApronPct - capPct), tone: 'accent' },
    { widthPct: Math.max(0, 100 - firstApronPct), tone: 'primary' },
  ]);
  const markerPercent = $derived(
    payrollDollars > 0 && hardLimitDollars > 0 ? (clampedPayroll / hardLimitDollars) * 100 : null,
  );
</script>

<Meter
  value={clampedPayroll}
  min={0}
  max={hardLimitDollars}
  {ariaLabel}
  {valueText}
  {segments}
  {markerPercent}
  {size}
  class={className}
/>
