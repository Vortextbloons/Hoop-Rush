<script lang="ts">
  import Meter from '#lib/components/ui/Meter.svelte';
  import type { TradePartnerClosenessView } from './hot-seat-trade.js';

  let {
    closeness,
    teamLabel,
  }: {
    closeness: TradePartnerClosenessView;
    /** Short team label (abbreviation or display name) for the rival GM. */
    teamLabel: string;
  } = $props();

  const pct = $derived(Math.round(closeness.pct));
  const tone = $derived(
    closeness.accepted
      ? 'positive'
      : closeness.hasVetoes
        ? 'negative'
        : closeness.pct >= 75
          ? 'accent'
          : closeness.pct >= 40
            ? 'warning'
            : 'primary',
  );
  const wantValue = $derived(closeness.requiredIncomingValue.toFixed(1));
  const giveValue = $derived(closeness.incomingValue.toFixed(1));
  const shortfall = $derived(closeness.shortfallValue.toFixed(1));
  const detail = $derived(
    closeness.accepted
      ? `${teamLabel} is in — the return meets their ask.`
      : closeness.hasVetoes
        ? `Value is ${pct}% of their ask, but a veto still blocks this package.`
        : closeness.shortfallValue > 0
          ? `You give ${giveValue} of the ${wantValue} in value they want — ${shortfall} more closes the gap.`
          : `You give ${giveValue} of the ${wantValue} in value they want.`,
  );
</script>

<div class="trade-closeness">
  <div class="trade-closeness-head">
    <span class="trade-closeness-label">
      How close is {teamLabel}?
    </span>
    <strong class="trade-closeness-pct">{pct}%</strong>
  </div>
  <Meter
    value={closeness.pct}
    min={0}
    max={100}
    size="sm"
    {tone}
    ariaLabel={`${teamLabel} acceptance closeness`}
    valueText={`${pct}% of the value ${teamLabel} wants`}
  />
  <p class="trade-closeness-detail">{detail}</p>
</div>

<style>
  .trade-closeness {
    display: grid;
    gap: 0.3rem;
    min-width: 0;
  }

  .trade-closeness-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .trade-closeness-label {
    color: var(--hs-muted, #a8b0be);
    font-size: 0.64rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .trade-closeness-pct {
    color: var(--hs-ink, #f3f1eb);
    font-family: var(--hs-font-mono, ui-monospace, monospace);
    font-size: 0.82rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
  }

  .trade-closeness-detail {
    margin: 0;
    color: var(--hs-muted, #a8b0be);
    font-size: 0.72rem;
    line-height: 1.4;
  }
</style>
