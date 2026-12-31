<script module lang="ts">
  // Per-instance gradient ids (url(#…) refs must be unique per ring). A module
  // counter keeps this independent of Svelte version `useId` availability;
  // each render only needs id + ref to agree within its own SVG.
  let tradeRingSeq = 0;
</script>

<script lang="ts">
  import { isFrozenOverall, isOverdriveOverall, isPerfectOverall, overallTierFor } from '#lib/components/basketball/player-hero.ts';
  import { TRADE_GOLD } from './universe-trade.js';

  let {
    overall,
    size = 'md',
    accent = 'var(--hs-rim)',
    selected = false,
    class: className = '',
  }: { overall: number | null; size?: 'sm' | 'md' | 'lg'; accent?: string; selected?: boolean; class?: string } = $props();

  const radius = 42;
  const circumference = 2 * Math.PI * radius;

  const numeric = $derived(overall === null ? null : Math.round(overall));
  const pct = $derived(numeric === null ? 0 : Math.min(100, Math.max(0, numeric)));
  const dash = $derived((circumference * pct) / 100);
  // One overall color system across Hot Seat: Rush Heat gradient by rating
  // (same tiers as RatingRing, see player-hero.ts), gold only while the
  // asset is selected in the Trade Room.
  const gradientId = `ovr-${++tradeRingSeq}`;
  const tier = $derived(numeric === null ? null : overallTierFor(numeric));
  const stops = $derived(selected ? { from: '#c9971c', to: TRADE_GOLD } : tier === null ? null : { from: tier.from, to: tier.to });
  const stroke = $derived(stops === null ? accent : `url(#${gradientId})`);
  // Overdrive (99–100): breathing glow to match RatingRing's molten spin
  // (an SVG gradient can't sweep conically, so the pulse carries it here).
  const overdrive = $derived(numeric !== null && isOverdriveOverall(numeric));
  const perfect = $derived(numeric !== null && isPerfectOverall(numeric));
  // Deep Freeze (≤50): cold dimming pulse, mirroring RatingRing.
  const frozen = $derived(numeric !== null && isFrozenOverall(numeric));
</script>

<span
  class={['trade-ring', className]}
  data-size={size}
  data-selected={selected ? 'true' : undefined}
  data-overdrive={overdrive ? 'true' : undefined}
  data-perfect={perfect ? 'true' : undefined}
  data-frozen={frozen ? 'true' : undefined}
  role="img"
  aria-label={numeric === null ? 'No overall rating' : `${numeric} overall rating`}
  style={`--trade-ring-accent:${stroke};`}
>
  <svg viewBox="0 0 100 100" aria-hidden="true">
    {#if stops !== null}
      <defs>
        <!-- Tail (top, where the -90° sweep starts) warming to the hot
             leading edge at the bottom of the bounding box. -->
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color={stops.from}></stop>
          <stop offset="100%" stop-color={stops.to}></stop>
        </linearGradient>
      </defs>
    {/if}
    <circle class="trade-ring-track" cx="50" cy="50" r={radius}></circle>
    <circle class="trade-ring-progress" cx="50" cy="50" r={radius} {stroke} stroke-dasharray={`${dash} ${circumference}`}></circle>
  </svg>
  <span class="trade-ring-copy grid place-items-center leading-none text-center">
    <strong>{numeric ?? '—'}</strong>
    <span>OVR</span>
  </span>
</span>

<style>
  .trade-ring {
    position: relative;
    display: inline-grid;
    flex: none;
    place-items: center;
    width: 4.5rem;
    height: 4.5rem;
    color: var(--hs-ink, #f3f1eb);
  }

  .trade-ring[data-size='sm'] {
    width: 2.75rem;
    height: 2.75rem;
  }

  .trade-ring[data-size='lg'] {
    width: 5.5rem;
    height: 5.5rem;
  }

  .trade-ring svg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    transform: rotate(-90deg);
  }

  .trade-ring circle {
    fill: none;
    stroke-width: 7;
  }

  .trade-ring-track {
    stroke: rgb(243 241 235 / 0.12);
  }

  .trade-ring-progress {
    /* Stroke paint (solid accent or url(#gradient)) comes from the SVG
       attribute so gradient references can't be dropped by var() timing. */
    stroke-linecap: round;
    transition: stroke-dasharray 240ms ease;
  }

  .trade-ring-copy {
    gap: 0;
  }

  .trade-ring-copy strong {
    font-family: var(--hs-font-display, 'Barlow Condensed', system-ui, sans-serif);
    font-size: 1.45rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
    letter-spacing: -0.02em;
  }

  .trade-ring-copy span {
    margin-top: 0.06rem;
    color: var(--hs-muted, #a8b0be);
    font-family: var(--hs-font-body, 'Inter', system-ui, sans-serif);
    font-size: 0.55rem;
    font-weight: 700;
    letter-spacing: 0.04em;
  }

  .trade-ring[data-size='sm'] .trade-ring-copy strong {
    font-size: 0.95rem;
  }

  .trade-ring[data-size='sm'] .trade-ring-copy span {
    font-size: 0.45rem;
  }

  .trade-ring[data-size='lg'] .trade-ring-copy strong {
    font-size: 1.85rem;
  }

  .trade-ring[data-size='lg'] .trade-ring-copy span {
    font-size: 0.62rem;
  }

  .trade-ring[data-selected='true'] {
    background: radial-gradient(circle at 50% 44%, rgb(255 218 70 / 0.16) 0%, rgb(255 218 70 / 0.04) 56%, transparent 72%);
    border-radius: 999px;
    filter: drop-shadow(0 0 10px rgb(255 218 70 / 0.22));
  }

  .trade-ring[data-selected='true'] .trade-ring-track {
    stroke: rgb(255 218 70 / 0.2);
  }

  .trade-ring[data-selected='true'] .trade-ring-copy strong {
    color: #ffec9e;
  }

  /* Overdrive (99–100): the progress stroke breathes hotter, echoing
     RatingRing's molten rotation. A perfect 100 pulses faster. */
  @keyframes trade-ring-overdrive-pulse {
    from {
      filter: brightness(1.12) saturate(1.15) drop-shadow(0 0 3px rgb(255 180 60 / 0.35));
    }
    to {
      filter: brightness(1.45) saturate(1.4) drop-shadow(0 0 7px rgb(255 190 70 / 0.65));
    }
  }

  .trade-ring[data-overdrive='true'] .trade-ring-progress {
    animation: trade-ring-overdrive-pulse 1.6s ease-in-out infinite alternate;
  }

  .trade-ring[data-perfect='true'] .trade-ring-progress {
    animation-duration: 0.9s;
  }

  /* Deep Freeze (≤50): the stroke slowly dims and drains toward slate with
     a faint cold rim — heat leaking out, mirroring RatingRing. */
  @keyframes trade-ring-freeze-pulse {
    from {
      filter: brightness(0.95) saturate(0.85) drop-shadow(0 0 2px rgb(140 180 255 / 0.18));
    }
    to {
      filter: brightness(0.68) saturate(0.5) drop-shadow(0 0 4px rgb(140 180 255 / 0.3));
    }
  }

  .trade-ring[data-frozen='true'] .trade-ring-progress {
    animation: trade-ring-freeze-pulse 2.8s ease-in-out infinite alternate;
  }

  @media (prefers-reduced-motion: reduce) {
    .trade-ring-progress {
      transition: none;
    }

    .trade-ring[data-overdrive='true'] .trade-ring-progress,
    .trade-ring[data-frozen='true'] .trade-ring-progress {
      animation: none;
    }
  }

  /* hs-desktop-scale: desktop scale-up (>=1024px) — larger type, airier rows,
     and bigger player wells. Mobile keeps the compact sizes above. */
  @media (min-width: 1024px) {
    .trade-ring {
      width: 5.58rem;
      height: 5.58rem;
    }
    .trade-ring[data-size='sm'] {
      width: 3.41rem;
      height: 3.41rem;
    }
    .trade-ring[data-size='lg'] {
      width: 6.82rem;
      height: 6.82rem;
    }
    .trade-ring-copy strong {
      font-size: 1.5515rem;
    }
    .trade-ring-copy span {
      font-size: 0.726rem;
    }
    .trade-ring[data-size='sm'] .trade-ring-copy strong {
      font-size: 1.121rem;
    }
    .trade-ring[data-size='sm'] .trade-ring-copy span {
      font-size: 0.594rem;
    }
    .trade-ring[data-size='lg'] .trade-ring-copy strong {
      font-size: 1.9795rem;
    }
    .trade-ring[data-size='lg'] .trade-ring-copy span {
      font-size: 0.8184rem;
    }
  }
</style>
