<script lang="ts">
  export interface MeterSegment {
    readonly widthPct: number;
    readonly tone: 'positive' | 'accent' | 'warning' | 'negative' | 'muted' | 'primary';
  }

  let {
    value,
    min = 0,
    max = 100,
    ariaLabel = undefined,
    valueText = undefined,
    tone = 'primary',
    size = 'md',
    segments = null,
    markerPercent = null,
    class: className = '',
  }: {
    value: number;
    min?: number;
    max?: number;
    ariaLabel?: string;
    valueText?: string;
    tone?: 'primary' | 'accent' | 'positive' | 'warning' | 'negative' | 'muted';
    size?: 'sm' | 'md' | 'lg';
    segments?: readonly MeterSegment[] | null;
    markerPercent?: number | null;
    class?: string;
  } = $props();

  const clampedPct = $derived(
    max <= min ? 0 : Math.min(100, Math.max(0, ((value - min) / (max - min)) * 100)),
  );
  const clampedMarker = $derived(
    markerPercent === null ? null : Math.min(100, Math.max(0, markerPercent)),
  );
</script>

<div
  class={['ui-meter', className]}
  data-size={size}
  role={ariaLabel ? 'meter' : undefined}
  aria-label={ariaLabel}
  aria-valuemin={ariaLabel ? min : undefined}
  aria-valuemax={ariaLabel ? max : undefined}
  aria-valuenow={ariaLabel ? value : undefined}
  aria-valuetext={ariaLabel ? valueText : undefined}
>
  <div class="ui-meter-track">
    {#if segments !== null}
      <div class="ui-meter-segments">
        {#each segments as segment, index (index)}
          <span
            class="ui-meter-segment"
            data-tone={segment.tone}
            style:width={`${Math.max(0, segment.widthPct)}%`}
          ></span>
        {/each}
      </div>
    {:else}
      <span class="ui-meter-fill" data-tone={tone} style:width={`${clampedPct}%`}></span>
    {/if}
  </div>
  {#if clampedMarker !== null}
    <span class="ui-meter-marker" style:left={`${clampedMarker}%`} aria-hidden="true"></span>
  {/if}
</div>

<style>
  .ui-meter {
    position: relative;
    width: 100%;
    min-width: 0;
  }

  .ui-meter-track {
    position: relative;
    width: 100%;
    height: 0.5rem;
    overflow: hidden;
    border-radius: 999px;
    background: var(--color-surface-3);
  }

  .ui-meter[data-size='sm'] .ui-meter-track {
    height: 0.375rem;
  }

  .ui-meter[data-size='lg'] .ui-meter-track {
    height: 0.6875rem;
  }

  .ui-meter-segments {
    display: flex;
    width: 100%;
    height: 100%;
  }

  .ui-meter-fill,
  .ui-meter-segment {
    display: block;
    height: 100%;
    transition: width var(--duration-base, 220ms) var(--ease-out, ease-out);
  }

  .ui-meter-fill {
    border-radius: 999px;
  }

  .ui-meter-fill[data-tone='primary'],
  .ui-meter-segment[data-tone='primary'] {
    background: var(--color-primary);
  }

  .ui-meter-fill[data-tone='accent'],
  .ui-meter-segment[data-tone='accent'] {
    background: var(--color-accent);
  }

  .ui-meter-fill[data-tone='positive'],
  .ui-meter-segment[data-tone='positive'] {
    background: var(--color-positive);
  }

  .ui-meter-fill[data-tone='warning'],
  .ui-meter-segment[data-tone='warning'] {
    background: color-mix(in oklab, var(--color-accent) 72%, var(--color-negative));
  }

  .ui-meter-fill[data-tone='negative'],
  .ui-meter-segment[data-tone='negative'] {
    background: var(--color-negative);
  }

  .ui-meter-fill[data-tone='muted'],
  .ui-meter-segment[data-tone='muted'] {
    background: var(--color-muted-foreground);
  }

  .ui-meter-marker {
    position: absolute;
    top: 50%;
    width: 0.25rem;
    height: 1rem;
    border: 1px solid var(--color-card);
    border-radius: 999px;
    background: var(--color-foreground);
    box-shadow: 0 0 0 2px color-mix(in oklab, var(--color-background) 70%, transparent);
    transform: translate(-50%, -50%);
    transition: left 240ms var(--ease-out, ease-out);
  }

  @media (prefers-reduced-motion: reduce) {
    .ui-meter-fill,
    .ui-meter-segment,
    .ui-meter-marker {
      transition: none;
    }
  }
</style>
