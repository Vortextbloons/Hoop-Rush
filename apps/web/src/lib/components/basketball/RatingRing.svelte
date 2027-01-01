<script lang="ts">
  import {
    clampRating,
    isFrozenOverall,
    isOverdriveOverall,
    isPerfectOverall,
    overallTierFor,
  } from '#lib/components/basketball/player-hero.ts';

  let {
    overall,
    size = 'sm',
    label = true,
    selected = false,
    class: className = '',
  }: {
    overall: number | null;
    size?: 'xs' | 'sm' | 'md' | 'lg';
    /** Show the tiny OVR caption inside the ring (auto-off at xs in callers' intent). */
    label?: boolean;
    /** Gold treatment while the rated asset is the active selection (trade rooms). */
    selected?: boolean;
    class?: string;
  } = $props();

  const value = $derived(overall === null ? null : clampRating(overall));
  const pct = $derived(value === null ? 0 : Math.min(100, Math.max(12, value)));
  // Rush Heat tier (see player-hero.ts): the arc is a heat trail — dim tail
  // at the top warming to a bright leading tip — instead of a flat color.
  const tier = $derived(
    value === null
      ? { min: 0, label: 'No rating', from: '#232634', to: '#232634', tip: '#232634', solid: '#232634' }
      : overallTierFor(value),
  );
  const color = $derived(tier.solid);
  const ringVars = $derived(
    selected
      ? `--ui-ring-color:#ffda46;--ui-ring-from:#c9971c;--ui-ring-to:#ffda46;--ui-ring-tip:#fff3c9;--ui-ring-pct:${pct}%;--ui-ring-spin:0deg`
      : `--ui-ring-color:${color};--ui-ring-from:${tier.from};--ui-ring-to:${tier.to};--ui-ring-tip:${tier.tip};--ui-ring-pct:${pct}%;--ui-ring-spin:0deg`,
  );
  // Overdrive (99+): slow molten rotation + breathing glow. A perfect 100
  // runs both faster/brighter. Rare by design — see player-hero.ts.
  const overdrive = $derived(value !== null && isOverdriveOverall(value));
  const perfect = $derived(value !== null && isPerfectOverall(value));
  // Deep Freeze (≤50): Overdrive's cold mirror — slow reverse creep plus a
  // dimming pulse toward slate. See player-hero.ts.
  const frozen = $derived(value !== null && isFrozenOverall(value));
  const showLabel = $derived(label && size !== 'xs');
</script>

<span
  class={['ui-rating-ring', className]}
  data-size={size}
  data-tier={tier.label}
  data-overdrive={overdrive ? 'true' : undefined}
  data-perfect={perfect ? 'true' : undefined}
  data-frozen={frozen ? 'true' : undefined}
  data-selected={selected ? 'true' : undefined}
  style={ringVars}
  role="img"
  aria-label={value === null ? 'No overall rating' : `Overall rating ${value} (${tier.label})`}
>
  <span class="ui-rating-ring-inner">
    {#if showLabel}<span class="ui-rating-ring-caption">OVR</span>{/if}
    <strong>{value ?? '—'}</strong>
  </span>
</span>

<style>
  .ui-rating-ring {
    display: inline-grid;
    flex: none;
    place-items: center;
    width: 2.5rem;
    height: 2.5rem;
    padding: 0.22rem;
    border-radius: 999px;
    /* Heat trail: tail color at the top warming along the sweep to the hot
       leading edge, capped by a short near-white tip segment. */
    background: conic-gradient(
      from var(--ui-ring-spin, 0deg),
      var(--ui-ring-from) 0%,
      var(--ui-ring-to) calc(var(--ui-ring-pct) - 3.5%),
      var(--ui-ring-tip) var(--ui-ring-pct),
      #232634 var(--ui-ring-pct) 100%
    );
    box-shadow:
      0 6px 16px -10px rgb(0 0 0 / 0.85),
      inset 0 0 0 1px rgb(255 255 255 / 0.08);
    /* Sweep + recolor smoothly when the rating changes (--ui-ring-pct,
       --ui-ring-from/to/tip and --ui-ring-color are registered properties,
       see foundations-motion.css). */
    transition:
      --ui-ring-pct 320ms cubic-bezier(0.22, 1, 0.36, 1),
      --ui-ring-color 320ms ease,
      --ui-ring-from 320ms ease,
      --ui-ring-to 320ms ease,
      --ui-ring-tip 320ms ease;
  }

  .ui-rating-ring[data-selected='true'] {
    background: radial-gradient(circle at 50% 44%, rgb(255 218 70 / 0.16) 0%, rgb(255 218 70 / 0.04) 56%, transparent 72%);
    filter: drop-shadow(0 0 10px rgb(255 218 70 / 0.22));
  }

  .ui-rating-ring[data-selected='true'] strong {
    color: #ffda46;
  }

  /* Larger rings carry a soft heat glow in their tier color; xs/sm stay flat
     so dense rows don't bloom. */
  .ui-rating-ring[data-size='md'] {
    box-shadow:
      0 6px 16px -10px rgb(0 0 0 / 0.85),
      0 0 1.1rem -0.4rem var(--ui-ring-to),
      inset 0 0 0 1px rgb(255 255 255 / 0.08);
  }

  .ui-rating-ring[data-size='lg'] {
    box-shadow:
      0 10px 24px -12px rgb(0 0 0 / 0.9),
      0 0 1.6rem -0.45rem var(--ui-ring-to),
      inset 0 0 0 1px rgb(255 255 255 / 0.1);
  }

  /* Overdrive (99–100): the whole heat trail slowly rotates like molten
     metal cooling around the ring, while the glow breathes. The tip segment
     rotates rigidly with the arc, so the leading edge stays white-hot.
     Rotation animates the registered --ui-ring-spin angle; browsers without
     @property keep the static (already white-hot) arc. */
  @keyframes ui-ring-overdrive-spin {
    to {
      --ui-ring-spin: 360deg;
    }
  }

  @keyframes ui-ring-overdrive-pulse {
    from {
      filter: brightness(1.07) saturate(1.12);
    }
    to {
      filter: brightness(1.28) saturate(1.35);
    }
  }

  .ui-rating-ring[data-overdrive='true'] {
    animation:
      ui-ring-overdrive-spin 7s linear infinite,
      ui-ring-overdrive-pulse 1.6s ease-in-out infinite alternate;
  }

  /* A perfect 100: noticeably faster churn, hotter pulse. */
  .ui-rating-ring[data-perfect='true'] {
    animation:
      ui-ring-overdrive-spin 3.2s linear infinite,
      ui-ring-overdrive-pulse 0.9s ease-in-out infinite alternate;
  }

  /* Deep Freeze (≤50): the cold mirror — the trail creeps backward at half
     a frozen pace (14s, reverse) while the ring slowly dims and drains
     toward slate, as if the heat is leaking out. Deliberately gentle: these
     rings are common enough (every end-of-bench row) that anything flickery
     would read as a rendering bug. */
  @keyframes ui-ring-freeze-pulse {
    from {
      filter: brightness(0.92) saturate(0.75);
    }
    to {
      filter: brightness(0.68) saturate(0.45);
    }
  }

  .ui-rating-ring[data-frozen='true'] {
    animation:
      ui-ring-overdrive-spin 14s linear infinite reverse,
      ui-ring-freeze-pulse 2.8s ease-in-out infinite alternate;
  }

  .ui-rating-ring[data-size='xs'] {
    width: 1.6rem;
    height: 1.6rem;
    padding: 0.16rem;
    box-shadow: none;
  }

  .ui-rating-ring[data-size='md'] {
    width: 3.5rem;
    height: 3.5rem;
    padding: 0.28rem;
  }

  .ui-rating-ring[data-size='lg'] {
    width: 5rem;
    height: 5rem;
    padding: 0.32rem;
  }

  .ui-rating-ring-inner {
    display: grid;
    width: 100%;
    height: 100%;
    place-items: center;
    align-content: center;
    border-radius: 999px;
    /* Faint tier wash from the top so the well itself warms/cools with the
       arc instead of reading as a flat black disc. */
    background: radial-gradient(circle at 50% 36%, color-mix(in oklab, var(--ui-ring-to) 15%, #12131a) 0%, #12131a 68%);
    line-height: 1;
  }

  .ui-rating-ring-caption {
    color: var(--ui-muted);
    font-family: var(--ui-font-mono);
    font-size: 0.5rem;
    font-weight: 800;
    letter-spacing: 0.12em;
  }

  .ui-rating-ring strong {
    font-family: var(--ui-font-display);
    font-size: 1.05rem;
    font-weight: 800;
    letter-spacing: -0.01em;
    font-variant-numeric: tabular-nums;
    color: var(--ui-ink);
  }

  .ui-rating-ring[data-size='xs'] strong {
    font-size: 0.68rem;
  }

  .ui-rating-ring[data-size='md'] strong {
    font-size: 1.35rem;
  }

  .ui-rating-ring[data-size='md'] .ui-rating-ring-caption {
    font-size: 0.55rem;
  }

  .ui-rating-ring[data-size='lg'] strong {
    font-size: 1.9rem;
  }

  .ui-rating-ring[data-size='lg'] .ui-rating-ring-caption {
    font-size: 0.5625rem;
  }

  @media (prefers-reduced-motion: reduce) {
    .ui-rating-ring {
      transition: none;
    }

    .ui-rating-ring[data-overdrive='true'],
    .ui-rating-ring[data-perfect='true'],
    .ui-rating-ring[data-frozen='true'] {
      animation: none;
    }
  }

  /* hs-desktop-scale: desktop scale-up (>=1024px) — larger type, airier rows,
     and bigger player wells. Mobile keeps the compact sizes above. */
  @media (min-width: 1024px) {
    .ui-rating-ring {
      width: 3.1rem;
      height: 3.1rem;
      padding: 0.2684rem;
    }
    .ui-rating-ring[data-size='xs'] {
      width: 1.984rem;
      height: 1.984rem;
      padding: 0.1952rem;
    }
    .ui-rating-ring[data-size='md'] {
      width: 4.34rem;
      height: 4.34rem;
      padding: 0.3416rem;
    }
    .ui-rating-ring[data-size='lg'] {
      width: 6.2rem;
      height: 6.2rem;
      padding: 0.3904rem;
    }
    .ui-rating-ring-caption {
      font-size: 0.66rem;
    }
    .ui-rating-ring strong {
      font-size: 1.239rem;
    }
    .ui-rating-ring[data-size='xs'] strong {
      font-size: 0.8636rem;
    }
    .ui-rating-ring[data-size='md'] strong {
      font-size: 1.512rem;
    }
    .ui-rating-ring[data-size='md'] .ui-rating-ring-caption {
      font-size: 0.726rem;
    }
    .ui-rating-ring[data-size='lg'] strong {
      font-size: 2.033rem;
    }
    .ui-rating-ring[data-size='lg'] .ui-rating-ring-caption {
      font-size: 0.7425rem;
    }
  }
</style>
