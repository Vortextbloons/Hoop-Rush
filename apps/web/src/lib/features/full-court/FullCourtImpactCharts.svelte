<script lang="ts">
  import type { ImpactFactorView } from './full-court-impact-view.ts';

  let {
    index,
    offense,
    defense,
    twoWay,
    factors,
    form,
  }: {
    index: number;
    offense: number;
    defense: number;
    twoWay: number;
    factors: readonly ImpactFactorView[];
    form: readonly number[];
  } = $props();

  const gaugeRadius = 52;
  const gaugeLength = 2 * Math.PI * gaugeRadius;
  const gaugeDash = $derived(`${(index / 100) * gaugeLength} ${gaugeLength}`);

  const radarCenter = { x: 120, y: 108 };
  const radarRadius = 72;
  const rings = [25, 50, 75, 100];

  function radarPoint(slot: number, value: number): string {
    const angle = (Math.PI * 2 * slot) / Math.max(1, factors.length) - Math.PI / 2;
    const distance = (value / 100) * radarRadius;
    return `${(radarCenter.x + Math.cos(angle) * distance).toFixed(1)},${(radarCenter.y + Math.sin(angle) * distance).toFixed(1)}`;
  }

  const radarShape = $derived(
    factors.map((factor, slot) => radarPoint(slot, factor.percentile)).join(' '),
  );

  function labelAnchor(slot: number): 'start' | 'middle' | 'end' {
    const angle = (Math.PI * 2 * slot) / Math.max(1, factors.length) - Math.PI / 2;
    const horizontal = Math.cos(angle);
    if (horizontal > 0.25) return 'start';
    if (horizontal < -0.25) return 'end';
    return 'middle';
  }

  function labelPosition(slot: number): { x: number; y: number } {
    const angle = (Math.PI * 2 * slot) / Math.max(1, factors.length) - Math.PI / 2;
    return {
      x: radarCenter.x + Math.cos(angle) * (radarRadius + 16),
      y: radarCenter.y + Math.sin(angle) * (radarRadius + 16) + 3,
    };
  }

  const sparkWidth = 232;
  const sparkHeight = 52;
  const sparkMin = $derived(Math.min(0, ...form));
  const sparkMax = $derived(Math.max(0, ...form));
  const sparkRange = $derived(Math.max(1, sparkMax - sparkMin));
  const baseline = $derived(sparkHeight - ((0 - sparkMin) / sparkRange) * sparkHeight);

  function sparkY(value: number): number {
    return sparkHeight - ((value - sparkMin) / sparkRange) * sparkHeight;
  }

  const sparkLine = $derived(
    form
      .map((value, slot) => {
        const x = form.length <= 1 ? 0 : (slot / (form.length - 1)) * sparkWidth;
        return `${x.toFixed(1)},${sparkY(value).toFixed(1)}`;
      })
      .join(' '),
  );
  const sparkArea = $derived(
    form.length === 0
      ? ''
      : `M0,${baseline.toFixed(1)} L${sparkLine.replaceAll(' ', ' L')} L${sparkWidth},${baseline.toFixed(1)} Z`,
  );
</script>

<div class="impact-charts">
  <div class="impact-charts-hero">
    <svg
      class="impact-gauge"
      viewBox="0 0 128 128"
      role="img"
      aria-label={`Impact index ${String(index)} out of 100`}
    >
      <circle class="impact-gauge-track" cx="64" cy="64" r={gaugeRadius} />
      <circle
        class="impact-gauge-fill"
        cx="64"
        cy="64"
        r={gaugeRadius}
        stroke-dasharray={gaugeDash}
        transform="rotate(-90 64 64)"
      />
      <text class="impact-gauge-value" x="64" y="62" text-anchor="middle">{index}</text>
      <text class="impact-gauge-caption" x="64" y="82" text-anchor="middle">IMPACT</text>
    </svg>
    <div class="impact-charts-bands">
      {#each [{ label: 'Offense', value: offense }, { label: 'Defense', value: defense }, { label: 'Two-way', value: twoWay }] as band (band.label)}
        <div class="impact-band">
          <span class="impact-band-label">{band.label}</span>
          <span class="impact-band-track">
            <span class="impact-band-fill" style:width={`${band.value}%`}></span>
          </span>
          <span class="impact-band-value">{band.value}</span>
        </div>
      {/each}
    </div>
  </div>

  {#if factors.length > 0}
    <div class="impact-charts-grid">
      <div class="impact-chart-block">
        <h4 class="impact-chart-title">Impact profile</h4>
        <svg
          class="impact-radar"
          viewBox="0 0 240 216"
          role="img"
          aria-label={factors
            .map((factor) => `${factor.label} ${String(factor.percentile)} percentile`)
            .join(', ')}
        >
          {#each rings as ring (ring)}
            <polygon
              class="impact-radar-ring"
              points={factors.map((_, slot) => radarPoint(slot, ring)).join(' ')}
            />
          {/each}
          {#each factors as factor, slot (factor.key)}
            <line
              class="impact-radar-axis"
              x1={radarCenter.x}
              y1={radarCenter.y}
              x2={radarPoint(slot, 100).split(',')[0]}
              y2={radarPoint(slot, 100).split(',')[1]}
            />
          {/each}
          <polygon class="impact-radar-shape" points={radarShape} />
          {#each factors as factor, slot (factor.key)}
            {@const position = labelPosition(slot)}
            <text
              class="impact-radar-label"
              x={position.x}
              y={position.y}
              text-anchor={labelAnchor(slot)}
            >
              {factor.label}
            </text>
          {/each}
        </svg>
      </div>

      <div class="impact-chart-block">
        <h4 class="impact-chart-title">Six factors vs league</h4>
        <ul class="impact-factor-list">
          {#each factors as factor (factor.key)}
            <li class="impact-factor">
              <span class="impact-factor-label">{factor.label}</span>
              <span class="impact-factor-track">
                <span class="impact-factor-mid"></span>
                <span
                  class:is-positive={factor.delta >= 0}
                  class:is-negative={factor.delta < 0}
                  class="impact-factor-bar"
                  style:left={`${factor.delta >= 0 ? 50 : 50 + Math.max(-50, factor.delta)}%`}
                  style:width={`${Math.min(50, Math.abs(factor.delta))}%`}
                ></span>
              </span>
              <span
                class="impact-factor-value"
                class:is-positive={factor.delta >= 0}
                class:is-negative={factor.delta < 0}
              >
                {factor.delta >= 0 ? '+' : ''}{factor.delta.toFixed(1)}
              </span>
            </li>
          {/each}
        </ul>
      </div>
    </div>
  {/if}

  {#if form.length > 1}
    <div class="impact-chart-block impact-form">
      <div class="flex items-baseline justify-between gap-2">
        <h4 class="impact-chart-title">Game-by-game net rating</h4>
        <span class="ui-micro text-muted-foreground">{form.length} games</span>
      </div>
      <svg
        class="impact-spark"
        viewBox={`0 0 ${sparkWidth} ${sparkHeight}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={`Net rating by game, from ${form[0]?.toFixed(1) ?? '0'} to ${form[form.length - 1]?.toFixed(1) ?? '0'} points per 100 possessions`}
      >
        <line class="impact-spark-zero" x1="0" y1={baseline} x2={sparkWidth} y2={baseline} />
        <path class="impact-spark-area" d={sparkArea} />
        <polyline class="impact-spark-line" points={sparkLine} />
      </svg>
    </div>
  {/if}
</div>

<style>
  .impact-charts {
    display: grid;
    gap: 1rem;
  }

  .impact-charts-hero {
    display: flex;
    align-items: center;
    gap: 1.25rem;
    padding: 0.5rem 0.25rem;
  }

  .impact-gauge {
    width: 128px;
    height: 128px;
    flex: 0 0 auto;
  }

  .impact-gauge-track,
  .impact-gauge-fill {
    fill: none;
    stroke-width: 10;
  }

  .impact-gauge-track {
    stroke: var(--color-surface-3);
  }

  .impact-gauge-fill {
    stroke: var(--color-primary);
    stroke-linecap: round;
    transition: stroke-dasharray 240ms ease-out;
  }

  .impact-gauge-value {
    fill: var(--color-foreground);
    font-size: 2.5rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    letter-spacing: -0.04em;
  }

  .impact-gauge-caption {
    fill: var(--color-muted-foreground);
    font-size: 0.625rem;
    letter-spacing: 0.14em;
  }

  .impact-charts-bands {
    display: grid;
    flex: 1 1 auto;
    gap: 0.75rem;
    min-width: 0;
  }

  .impact-band {
    display: grid;
    grid-template-columns: 4.5rem 1fr 2rem;
    align-items: center;
    gap: 0.5rem;
    font-size: 0.8125rem;
  }

  .impact-band-label {
    color: var(--color-muted-foreground);
  }

  .impact-band-track {
    height: 6px;
    border-radius: 999px;
    background: var(--color-surface-3);
    overflow: hidden;
  }

  .impact-band-fill {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: var(--color-chart-3, var(--color-primary));
  }

  .impact-band-value {
    text-align: right;
    font-variant-numeric: tabular-nums;
    font-weight: 650;
  }

  .impact-charts-grid {
    display: grid;
    gap: 1rem;
    grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
  }

  .impact-chart-block {
    min-width: 0;
    padding: 0.75rem;
    border: 1px solid var(--color-line-soft);
    border-radius: 8px;
    background: var(--color-surface-1);
  }

  .impact-chart-title {
    margin: 0 0 0.5rem;
    font-size: 0.8125rem;
    font-weight: 650;
  }

  .impact-radar {
    display: block;
    width: 100%;
    height: auto;
  }

  .impact-radar-ring {
    fill: none;
    stroke: var(--color-line-soft);
    stroke-width: 1;
  }

  .impact-radar-axis {
    stroke: var(--color-line-soft);
    stroke-width: 1;
  }

  .impact-radar-shape {
    fill: color-mix(in srgb, var(--color-primary) 18%, transparent);
    stroke: var(--color-primary);
    stroke-width: 2;
    stroke-linejoin: round;
  }

  .impact-radar-label {
    fill: var(--color-muted-foreground);
    font-size: 9px;
  }

  .impact-factor-list {
    display: grid;
    gap: 0.5rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .impact-factor {
    display: grid;
    grid-template-columns: 6.5rem 1fr 3rem;
    align-items: center;
    gap: 0.5rem;
    font-size: 0.75rem;
  }

  .impact-factor-label {
    color: var(--color-muted-foreground);
  }

  .impact-factor-track {
    position: relative;
    height: 8px;
    border-radius: 2px;
    background: var(--color-surface-2);
  }

  .impact-factor-mid {
    position: absolute;
    left: 50%;
    top: -2px;
    bottom: -2px;
    width: 1px;
    background: var(--color-line);
  }

  .impact-factor-bar {
    position: absolute;
    top: 0;
    bottom: 0;
    border-radius: 2px;
    background: var(--color-positive);
  }

  .impact-factor-bar.is-negative {
    background: var(--color-negative);
  }

  .impact-factor-value {
    text-align: right;
    font-variant-numeric: tabular-nums;
    color: var(--color-positive);
  }

  .impact-factor-value.is-negative {
    color: var(--color-negative);
  }

  .impact-form {
    padding-bottom: 0.5rem;
  }

  .impact-spark {
    display: block;
    width: 100%;
    height: 52px;
  }

  .impact-spark-zero {
    stroke: var(--color-line);
    stroke-width: 1;
    stroke-dasharray: 4 4;
  }

  .impact-spark-area {
    fill: color-mix(in srgb, var(--color-primary) 12%, transparent);
  }

  .impact-spark-line {
    fill: none;
    stroke: var(--color-primary);
    stroke-width: 1.5;
    stroke-linejoin: round;
    vector-effect: non-scaling-stroke;
  }

  @media (max-width: 560px) {
    .impact-charts-hero {
      gap: 0.75rem;
    }

    .impact-gauge {
      width: 104px;
      height: 104px;
    }

    .impact-band {
      grid-template-columns: 4rem 1fr 2rem;
      font-size: 0.75rem;
    }

    .impact-factor {
      grid-template-columns: 5.5rem 1fr 2.75rem;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .impact-gauge-fill {
      transition: none;
    }
  }
</style>
