<script lang="ts">
  import Meter from '#lib/components/ui/Meter.svelte';
  import type { TradePartnerClosenessView } from './universe-trade.js';

  let {
    closeness,
    teamLabel,
  }: {
    closeness: TradePartnerClosenessView;
    /** Short team label (abbreviation or display name) for the rival GM. */
    teamLabel: string;
  } = $props();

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
  const band = $derived(
    closeness.accepted
      ? 'In'
      : closeness.hasVetoes
        ? 'Blocked'
        : closeness.pct >= 85
          ? 'Almost there'
          : closeness.pct >= 60
            ? 'Getting warmer'
            : closeness.pct > 0
              ? 'Early talks'
              : 'No traction',
  );
  const detail = $derived(
    closeness.accepted
      ? `${teamLabel} is in — the return meets their ask.`
      : closeness.hasVetoes
        ? `A front-office veto still blocks this package, whatever the return.`
        : closeness.pct >= 100
          ? `The return covers their ask.`
          : `Short on return — add a piece or sweeten the package to close the gap.`,
  );
</script>

<div class="trade-closeness">
  <div class="flex items-baseline justify-between gap-2">
    <span class="trade-closeness-label hs-type-micro font-bold uppercase">
      How close is {teamLabel}?
    </span>
    <strong class="trade-closeness-band hs-type-ui font-extrabold">{band}</strong>
  </div>
  <Meter
    value={closeness.pct}
    min={0}
    max={100}
    size="sm"
    {tone}
    ariaLabel={`${teamLabel} acceptance closeness`}
    valueText={`${band} — ${teamLabel} acceptance closeness`}
  />
  <p class="trade-closeness-detail">{detail}</p>
</div>

<style>
  .trade-closeness {
    display: grid;
    gap: 0.3rem;
    min-width: 0;
  }

  .trade-closeness-label {
    color: var(--hs-muted, #a8b0be);
    letter-spacing: 0.06em;
  }

  .trade-closeness-band {
    color: var(--hs-ink, #f3f1eb);
  }

  .trade-closeness-detail {
    margin: 0;
    color: var(--hs-muted, #a8b0be);
    font-size: 0.72rem;
    line-height: 1.4;
  }
</style>
