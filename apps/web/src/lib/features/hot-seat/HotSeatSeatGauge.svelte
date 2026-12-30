<script lang="ts">
  import type { HotSeatSeatStatus } from '@hoop-rush/data-contracts';
  import { seatHeatMeta } from './hot-seat-presentation.js';

  let {
    status,
    ungraded = false,
    expectation = null,
    variant = 'compact',
    class: className = '',
  }: {
    status: HotSeatSeatStatus;
    ungraded?: boolean;
    expectation?: string | null;
    variant?: 'compact' | 'panel';
    class?: string;
  } = $props();

  const meta = $derived(seatHeatMeta(status, ungraded));
  const meterLabel = $derived(
    ungraded ? 'Seat pressure: ungraded continued play' : `Seat pressure: ${meta.label}`,
  );
  const shortStatus = $derived.by(() => {
    if (ungraded) return 'Ungraded';
    switch (status) {
      case 'safe':
        return 'Safe';
      case 'warm':
        return 'Warm';
      case 'hot':
        return 'Hot';
      case 'final-warning':
        return 'Critical';
      case 'fired':
        return 'Fired';
    }
  });
</script>

<div
  class={['hs-gauge', className]}
  data-variant={variant}
  data-level={meta.level}
  role="meter"
  aria-label={meterLabel}
  aria-valuemin={1}
  aria-valuemax={4}
  aria-valuenow={meta.level}
  aria-valuetext={meta.label}
  style={`--gauge-color:${meta.color};--gauge-bg:${meta.bg};--gauge-border:${meta.border};`}
>
  {#if variant === 'panel'}
    <div class="hs-gauge-head">
      <span class="hs-gauge-title">Seat temperature</span>
      <strong class="hs-gauge-status">{meta.label}</strong>
    </div>
    <div class="hs-gauge-bars" aria-hidden="true">
      {#each meta.pipColors as pipColor, idx (pipColor)}
        <span
          class="hs-gauge-bar"
          data-lit={idx < meta.level ? 'true' : undefined}
          style={`--bar-color:${pipColor};`}
        ></span>
      {/each}
    </div>
    {#if expectation}
      <p class="hs-gauge-note">{expectation}</p>
    {/if}
  {:else}
    <div class="hs-gauge-bars" aria-hidden="true">
      {#each meta.pipColors as pipColor, idx (pipColor)}
        <span
          class="hs-gauge-bar"
          data-lit={idx < meta.level ? 'true' : undefined}
          style={`--bar-color:${pipColor};`}
        ></span>
      {/each}
    </div>
    <span class="hs-gauge-compact-label">{shortStatus}</span>
  {/if}
</div>

<style>
  .hs-gauge {
    min-width: 0;
  }

  .hs-gauge[data-variant='compact'] {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.34rem 0.62rem;
    border: 1px solid var(--gauge-border);
    border-radius: 0.28rem;
    background: var(--gauge-bg);
    white-space: nowrap;
  }

  .hs-gauge[data-variant='panel'] {
    display: grid;
    gap: 0.5rem;
    padding: 0.72rem 0.85rem;
    border: 1px solid var(--gauge-border);
    border-radius: 0.32rem;
    background: linear-gradient(
      180deg,
      var(--gauge-bg) 0%,
      color-mix(in oklab, var(--gauge-bg) 42%, rgb(12 15 20 / 0.9)) 100%
    );
  }

  .hs-gauge-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .hs-gauge-title {
    color: var(--hs-muted, #a8b0be);
    font-family: var(--hs-font-body, var(--font-sans));
    font-size: 0.75rem;
    font-weight: 500;
  }

  .hs-gauge-status {
    color: var(--gauge-color);
    font-family: var(--hs-font-display, var(--font-display));
    font-size: 1.08rem;
    font-weight: 800;
    letter-spacing: 0.01em;
    line-height: 1;
    text-transform: uppercase;
  }

  .hs-gauge-compact-label {
    color: var(--gauge-color);
    font-family: var(--hs-font-body, var(--font-sans));
    font-size: 0.75rem;
    font-weight: 700;
    line-height: 1;
  }

  .hs-gauge-bars {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 0.22rem;
    align-items: center;
  }

  .hs-gauge[data-variant='compact'] .hs-gauge-bars {
    width: 2.35rem;
  }

  .hs-gauge-bar {
    height: 0.42rem;
    border-radius: 1.5px;
    background: rgb(243 241 235 / 0.14);
    transform: skewX(-16deg);
    transition:
      background-color 180ms ease,
      box-shadow 180ms ease;
  }

  .hs-gauge[data-variant='panel'] .hs-gauge-bar {
    height: 0.5rem;
  }

  .hs-gauge-bar[data-lit='true'] {
    background: var(--bar-color);
    box-shadow: 0 0 8px color-mix(in oklab, var(--bar-color) 60%, transparent);
  }

  .hs-gauge-note {
    margin: 0;
    color: var(--hs-ink, #f3f1eb);
    font-family: var(--hs-font-body, var(--font-sans));
    font-size: 0.75rem;
    line-height: 1.35;
    opacity: 0.88;
  }

  @media (prefers-reduced-motion: reduce) {
    .hs-gauge-bar {
      transition: none;
    }
  }

  /* hs-desktop-scale: desktop scale-up (>=1024px) — larger type, airier rows,
     and bigger player wells. Mobile keeps the compact sizes above. */
  @media (min-width: 1024px) {
    .hs-gauge[data-variant='compact'] {
      gap: 0.61rem;
      padding: 0.4148rem 0.7564rem;
    }
    .hs-gauge[data-variant='panel'] {
      gap: 0.61rem;
      padding: 0.8784rem 1.037rem;
    }
    .hs-gauge-head {
      gap: 0.61rem;
    }
    .hs-gauge-title {
      font-size: 0.915rem;
    }
    .hs-gauge-status {
      font-size: 1.2096rem;
    }
    .hs-gauge-compact-label {
      font-size: 0.915rem;
    }
    .hs-gauge-bars {
      gap: 0.2684rem;
    }
    .hs-gauge-note {
      font-size: 0.915rem;
    }
  }
</style>
