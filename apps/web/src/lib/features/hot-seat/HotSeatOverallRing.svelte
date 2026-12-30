<script lang="ts">
  import { clampRating, overallRingColor } from '#lib/components/basketball/player-hero.ts';

  let {
    overall,
    size = 'sm',
    label = true,
    class: className = '',
  }: {
    overall: number;
    size?: 'xs' | 'sm' | 'md' | 'lg';
    /** Show the tiny OVR caption inside the ring (auto-off at xs in callers' intent). */
    label?: boolean;
    class?: string;
  } = $props();

  const value = $derived(clampRating(overall));
  const pct = $derived(Math.min(100, Math.max(12, value)));
  const color = $derived(overallRingColor(value));
  const showLabel = $derived(label && size !== 'xs');
</script>

<span
  class={['hs-ovr-ring', className]}
  data-size={size}
  style={`--hs-ovr-color:${color};--hs-ovr-pct:${pct}%`}
  role="img"
  aria-label={`Overall rating ${value}`}
>
  <span class="hs-ovr-ring-inner">
    {#if showLabel}<span class="hs-ovr-ring-caption">OVR</span>{/if}
    <strong>{value}</strong>
  </span>
</span>

<style>
  .hs-ovr-ring {
    display: inline-grid;
    flex: none;
    place-items: center;
    width: 2.5rem;
    height: 2.5rem;
    padding: 0.22rem;
    border-radius: 999px;
    background: conic-gradient(
      var(--hs-ovr-color) 0 var(--hs-ovr-pct),
      #2a2d3a var(--hs-ovr-pct) 100%
    );
    box-shadow:
      0 6px 16px -10px rgb(0 0 0 / 0.85),
      inset 0 0 0 1px rgb(255 255 255 / 0.08);
    /* Sweep + recolor smoothly when the rating changes (--hs-ovr-pct and
       --hs-ovr-color are registered properties, see hot-seat.css). */
    transition:
      --hs-ovr-pct 320ms cubic-bezier(0.22, 1, 0.36, 1),
      --hs-ovr-color 320ms ease;
  }

  .hs-ovr-ring[data-size='xs'] {
    width: 1.6rem;
    height: 1.6rem;
    padding: 0.16rem;
    box-shadow: none;
  }

  .hs-ovr-ring[data-size='md'] {
    width: 3.5rem;
    height: 3.5rem;
    padding: 0.28rem;
  }

  .hs-ovr-ring[data-size='lg'] {
    width: 5rem;
    height: 5rem;
    padding: 0.32rem;
  }

  .hs-ovr-ring-inner {
    display: grid;
    width: 100%;
    height: 100%;
    place-items: center;
    align-content: center;
    border-radius: 999px;
    background: #12131a;
    line-height: 1;
  }

  .hs-ovr-ring-caption {
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.5rem;
    font-weight: 800;
    letter-spacing: 0.12em;
  }

  .hs-ovr-ring strong {
    font-family: var(--hs-font-display);
    font-size: 1.05rem;
    font-weight: 800;
    letter-spacing: -0.01em;
    font-variant-numeric: tabular-nums;
    color: var(--hs-ink);
  }

  .hs-ovr-ring[data-size='xs'] strong {
    font-size: 0.68rem;
  }

  .hs-ovr-ring[data-size='md'] strong {
    font-size: 1.35rem;
  }

  .hs-ovr-ring[data-size='md'] .hs-ovr-ring-caption {
    font-size: 0.55rem;
  }

  .hs-ovr-ring[data-size='lg'] strong {
    font-size: 1.9rem;
  }

  .hs-ovr-ring[data-size='lg'] .hs-ovr-ring-caption {
    font-size: 0.5625rem;
  }

  /* hs-desktop-scale: desktop scale-up (>=1024px) — larger type, airier rows,
     and bigger player wells. Mobile keeps the compact sizes above. */
  @media (min-width: 1024px) {
    .hs-ovr-ring {
      width: 3.1rem;
      height: 3.1rem;
      padding: 0.2684rem;
    }
    .hs-ovr-ring[data-size='xs'] {
      width: 1.984rem;
      height: 1.984rem;
      padding: 0.1952rem;
    }
    .hs-ovr-ring[data-size='md'] {
      width: 4.34rem;
      height: 4.34rem;
      padding: 0.3416rem;
    }
    .hs-ovr-ring[data-size='lg'] {
      width: 6.2rem;
      height: 6.2rem;
      padding: 0.3904rem;
    }
    .hs-ovr-ring-caption {
      font-size: 0.66rem;
    }
    .hs-ovr-ring strong {
      font-size: 1.239rem;
    }
    .hs-ovr-ring[data-size='xs'] strong {
      font-size: 0.8636rem;
    }
    .hs-ovr-ring[data-size='md'] strong {
      font-size: 1.512rem;
    }
    .hs-ovr-ring[data-size='md'] .hs-ovr-ring-caption {
      font-size: 0.726rem;
    }
    .hs-ovr-ring[data-size='lg'] strong {
      font-size: 2.033rem;
    }
    .hs-ovr-ring[data-size='lg'] .hs-ovr-ring-caption {
      font-size: 0.7425rem;
    }
  }
</style>
