<script lang="ts">
  import { overallRingColor } from '#lib/components/basketball/player-hero.ts';
  import { TRADE_GOLD } from './hot-seat-trade.js';

  let {
    overall,
    size = 'md',
    accent = 'var(--hs-rim)',
    selected = false,
    class: className = '',
  }: {
    overall: number | null;
    size?: 'sm' | 'md' | 'lg';
    accent?: string;
    selected?: boolean;
    class?: string;
  } = $props();

  const radius = 42;
  const circumference = 2 * Math.PI * radius;

  const numeric = $derived(overall === null ? null : Math.round(overall));
  const pct = $derived(numeric === null ? 0 : Math.min(100, Math.max(0, numeric)));
  const dash = $derived((circumference * pct) / 100);
  // One overall color system across Hot Seat: tier color by rating, gold only
  // while the asset is selected in the Trade Room.
  const stroke = $derived(
    selected ? TRADE_GOLD : numeric === null ? accent : overallRingColor(numeric),
  );
</script>

<span
  class={['trade-ring', className]}
  data-size={size}
  data-selected={selected ? 'true' : undefined}
  role="img"
  aria-label={numeric === null ? 'No overall rating' : `${numeric} overall rating`}
  style={`--trade-ring-accent:${stroke};`}
>
  <svg viewBox="0 0 100 100" aria-hidden="true">
    <circle class="trade-ring-track" cx="50" cy="50" r={radius}></circle>
    <circle
      class="trade-ring-progress"
      cx="50"
      cy="50"
      r={radius}
      stroke-dasharray={`${dash} ${circumference}`}
    ></circle>
  </svg>
  <span class="trade-ring-copy">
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
    stroke: var(--trade-ring-accent);
    stroke-linecap: round;
    transition: stroke-dasharray 240ms ease;
  }

  .trade-ring-copy {
    display: grid;
    place-items: center;
    gap: 0;
    line-height: 1;
    text-align: center;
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
    background: radial-gradient(
      circle at 50% 44%,
      rgb(255 218 70 / 0.16) 0%,
      rgb(255 218 70 / 0.04) 56%,
      transparent 72%
    );
    border-radius: 999px;
    filter: drop-shadow(0 0 10px rgb(255 218 70 / 0.22));
  }

  .trade-ring[data-selected='true'] .trade-ring-track {
    stroke: rgb(255 218 70 / 0.2);
  }

  .trade-ring[data-selected='true'] .trade-ring-copy strong {
    color: #ffec9e;
  }

  @media (prefers-reduced-motion: reduce) {
    .trade-ring-progress {
      transition: none;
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
