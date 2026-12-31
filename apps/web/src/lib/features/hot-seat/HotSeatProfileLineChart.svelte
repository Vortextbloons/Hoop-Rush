<script lang="ts">
  import type {
    PlayerProfileCareerChart,
    PlayerProfileChartPoint,
  } from './hot-seat-profile-charts.ts';

  let {
    chart,
    hero = false,
  }: {
    chart: PlayerProfileCareerChart;
    hero?: boolean;
  } = $props();

  const uid = $props.id();
  let activeIndex = $state<number | null>(null);

  const pointCount = $derived(chart.series[0]?.points.length ?? 0);
  const visibleSeries = $derived(
    chart.series.filter((series) => series.points.some((point) => point.value !== null)),
  );
  const hasData = $derived(visibleSeries.length > 0 && pointCount > 0 && chart.max > chart.min);
  const resolvedIndex = $derived(
    pointCount > 0
      ? activeIndex !== null && activeIndex >= 0 && activeIndex < pointCount
        ? activeIndex
        : pointCount - 1
      : -1,
  );
  const gradientId = $derived(`hs-line-fill-${chart.key}-${uid}`);

  function xPct(index: number): number {
    if (pointCount <= 1) return 50;
    return 2 + (index / (pointCount - 1)) * 96;
  }

  function yPct(value: number): number {
    const span = Math.max(0.0001, chart.max - chart.min);
    return Math.max(0, Math.min(100, 100 - ((value - chart.min) / span) * 100));
  }

  function formatAxis(value: number): string {
    return `${value.toFixed(chart.decimals)}${chart.suffix}`;
  }

  interface PlotPoint {
    readonly index: number;
    readonly x: number;
    readonly y: number;
    readonly point: PlayerProfileChartPoint;
  }

  interface PlotSegment {
    readonly points: readonly PlotPoint[];
    readonly polyline: string;
    readonly area: string;
  }

  interface PlotLayer {
    readonly key: string;
    readonly label: string;
    readonly color: string;
    readonly dashed: boolean;
    readonly fill: boolean;
    readonly isPrimary: boolean;
    readonly segments: readonly PlotSegment[];
    readonly dots: readonly PlotPoint[];
  }

  const layers = $derived.by((): PlotLayer[] => {
    if (!hasData) return [];
    return visibleSeries.map((series, seriesIndex) => {
      const dots: PlotPoint[] = [];
      const segments: PlotSegment[] = [];
      let current: PlotPoint[] = [];
      const flush = (): void => {
        if (current.length === 0) return;
        const polyline = current
          .map((entry) => `${entry.x.toFixed(2)},${entry.y.toFixed(2)}`)
          .join(' ');
        const first = current[0];
        const last = current[current.length - 1];
        const area =
          first !== undefined && last !== undefined && current.length > 1
            ? `${first.x.toFixed(2)},100 ${polyline} ${last.x.toFixed(2)},100`
            : '';
        segments.push({ points: current, polyline, area });
        current = [];
      };
      series.points.forEach((point, index) => {
        if (point.value === null) {
          flush();
          return;
        }
        const entry: PlotPoint = {
          index,
          x: xPct(index),
          y: yPct(point.value),
          point,
        };
        current.push(entry);
        dots.push(entry);
      });
      flush();
      return {
        key: series.key,
        label: series.label,
        color: series.color,
        dashed: series.dashed,
        fill: series.fill,
        isPrimary: seriesIndex === 0,
        segments,
        dots,
      };
    });
  });

  const activeSeason = $derived.by(() => {
    if (!hasData || resolvedIndex < 0) return null;
    const first = chart.series[0]?.points[resolvedIndex] ?? null;
    if (first === null) return null;
    return {
      seasonKey: first.seasonKey,
      isCurrent: first.isCurrent,
      x: xPct(resolvedIndex),
    };
  });

  const legendItems = $derived(
    visibleSeries.map((series) => {
      const point = resolvedIndex >= 0 ? series.points[resolvedIndex] : undefined;
      return {
        key: series.key,
        label: series.label,
        color: series.color,
        dashed: series.dashed,
        value: point === undefined || point.value === null ? '—' : point.display,
      };
    }),
  );

  const axisLabels = $derived.by(() => {
    if (!hasData || pointCount <= 0) return [];
    const points = chart.series[0]?.points ?? [];
    const step = Math.max(1, Math.ceil(pointCount / 6));
    return points
      .map((point, index) => ({
        index,
        seasonKey: point.seasonKey,
        label: point.label,
        x: xPct(index),
        isCurrent: point.isCurrent,
        show: index === 0 || index === pointCount - 1 || index % step === 0,
      }))
      .filter((entry) => entry.show);
  });

  const zeroLinePct = $derived(chart.zeroLine && chart.min < 0 && chart.max > 0 ? yPct(0) : null);
  const fillSeries = $derived(
    visibleSeries.find((series) => series.fill) ?? visibleSeries[0] ?? null,
  );

  function hitTitle(index: number): string {
    const season = chart.series[0]?.points[index];
    if (season === undefined) return '';
    const values = visibleSeries
      .map((series) => {
        const point = series.points[index];
        return `${series.label} ${point === undefined ? '—' : point.display}`;
      })
      .join(' · ');
    return `${season.seasonKey} — ${values}`;
  }
</script>

<figure class="hs-line-card" data-hero={hero ? 'true' : undefined} data-chart={chart.key}>
  <figcaption class="hs-line-head">
    <div class="hs-line-heading">
      <h4 class="hs-line-title">{chart.title}</h4>
      <span class="hs-line-subtitle">{chart.subtitle}</span>
    </div>
    {#if hasData}
      <div class="hs-line-legend-wrap">
        {#if activeSeason !== null}
          <span
            class="hs-line-season-pill"
            data-current={activeSeason.isCurrent ? 'true' : undefined}
          >
            {activeSeason.seasonKey}
          </span>
        {/if}
        <span class="hs-line-legend">
          {#each legendItems as item (item.key)}
            <span
              class="hs-line-legend-item"
              data-dashed={item.dashed ? 'true' : undefined}
              style={`--series-color:${item.color};`}
            >
              <i class="hs-line-swatch" aria-hidden="true"></i>
              {item.label}
              <strong>{item.value}</strong>
            </span>
          {/each}
        </span>
      </div>
    {/if}
  </figcaption>

  {#if hasData}
    <div class="hs-line-body" role="img" aria-label={chart.summary}>
      <div class="hs-line-yaxis" aria-hidden="true">
        <span>{formatAxis(chart.max)}</span>
        <span>{formatAxis((chart.min + chart.max) / 2)}</span>
        <span>{formatAxis(chart.min)}</span>
      </div>
      <div class="hs-line-main">
        <div class="hs-line-canvas" style={`--fill-color:${fillSeries?.color ?? '#f7d989'};`}>
          <span
            class="hs-line-zero"
            data-hidden={zeroLinePct === null ? 'true' : undefined}
            style={zeroLinePct === null ? undefined : `top:${zeroLinePct}%`}
            aria-hidden="true"
          ></span>
          {#if activeSeason !== null}
            <span class="hs-line-guide" style={`left:${activeSeason.x}%`} aria-hidden="true"></span>
          {/if}
          <svg
            class="hs-line-svg"
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stop-color={fillSeries?.color ?? '#f7d989'} stop-opacity="0.26" />
                <stop offset="100%" stop-color={fillSeries?.color ?? '#f7d989'} stop-opacity="0" />
              </linearGradient>
            </defs>
            {#each layers as layer (layer.key)}
              {#if layer.fill && chart.min >= 0}
                {#each layer.segments as segment, segmentIndex (segmentIndex)}
                  {#if segment.area !== ''}
                    <polygon points={segment.area} fill={`url(#${gradientId})`} />
                  {/if}
                {/each}
              {/if}
            {/each}
            {#each layers as layer (layer.key)}
              {#each layer.segments as segment, segmentIndex (segmentIndex)}
                {#if segment.points.length > 1}
                  <polyline
                    points={segment.polyline}
                    fill="none"
                    stroke={layer.color}
                    stroke-width={layer.isPrimary ? 2.4 : 1.8}
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    stroke-dasharray={layer.dashed ? '5 5' : undefined}
                    vector-effect="non-scaling-stroke"
                  />
                {/if}
              {/each}
            {/each}
          </svg>
          <div class="hs-line-dots" aria-hidden="true">
            {#each layers as layer (layer.key)}
              {#each layer.dots as dot, dotIndex (`${dotIndex}:${dot.point.seasonKey}`)}
                <span
                  class="hs-line-dot"
                  data-primary={layer.isPrimary ? 'true' : undefined}
                  data-dashed={layer.dashed ? 'true' : undefined}
                  data-current={dot.point.isCurrent ? 'true' : undefined}
                  data-active={dot.index === resolvedIndex ? 'true' : undefined}
                  style={`left:${dot.x}%;top:${dot.y}%;--dot-color:${layer.color};`}
                ></span>
              {/each}
            {/each}
          </div>
          <div class="hs-line-hits">
            {#each chart.series[0]?.points ?? [] as point, index (`${index}:${point.seasonKey}`)}
              <button
                type="button"
                tabindex="-1"
                aria-label={`Show ${point.seasonKey}`}
                class="hs-line-hit"
                style={`left:${(index / Math.max(1, pointCount)) * 100}%;width:${100 / Math.max(1, pointCount)}%;`}
                title={hitTitle(index)}
                onpointerenter={() => (activeIndex = index)}
                onpointerdown={() => (activeIndex = index)}
                onfocus={() => (activeIndex = index)}
                onclick={() => (activeIndex = index)}
              ></button>
            {/each}
          </div>
        </div>
        <div class="hs-line-xaxis" aria-hidden="true">
          {#each axisLabels as entry (`${entry.index}:${entry.seasonKey}`)}
            <span
              style={`left:${entry.x}%;`}
              data-current={entry.isCurrent ? 'true' : undefined}
              data-active={entry.index === resolvedIndex ? 'true' : undefined}
            >
              {entry.label}
            </span>
          {/each}
        </div>
      </div>
    </div>
  {:else}
    <p class="hs-line-empty">{chart.emptyMessage}</p>
  {/if}

  {#if chart.note !== null}
    <p class="hs-line-note">{chart.note}</p>
  {/if}
</figure>

<style>
  .hs-line-card {
    position: relative;
    display: grid;
    gap: 0.55rem;
    min-width: 0;
    margin: 0;
    padding: 0.85rem 0.95rem 0.8rem;
    border: 1px solid var(--hs-line);
    border-radius: var(--hs-radius);
    background:
      radial-gradient(
        120% 110% at 100% 0%,
        color-mix(in oklab, var(--hs-rim) 12%, transparent) 0%,
        transparent 62%
      ),
      linear-gradient(180deg, rgb(16 20 27 / 0.92) 0%, rgb(8 10 14 / 0.88) 100%);
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.05);
  }

  .hs-line-card[data-hero='true'] {
    padding: 1rem 1.1rem 0.9rem;
    border-color: color-mix(in oklab, var(--hs-gold) 34%, var(--hs-line));
    background:
      radial-gradient(
        110% 130% at 100% 0%,
        color-mix(in oklab, var(--hs-gold) 15%, transparent) 0%,
        transparent 62%
      ),
      linear-gradient(180deg, #11151d 0%, #090c11 100%);
  }

  .hs-line-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.45rem 1rem;
    min-width: 0;
  }

  .hs-line-heading {
    display: grid;
    gap: 0.16rem;
    min-width: 0;
  }

  .hs-line-title {
    margin: 0;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.2rem;
    font-weight: 800;
    line-height: 1;
    letter-spacing: 0.015em;
    text-transform: uppercase;
  }

  .hs-line-card[data-hero='true'] .hs-line-title {
    font-size: 1.48rem;
  }

  .hs-line-subtitle {
    color: var(--hs-muted);
    font-size: 0.84rem;
    line-height: 1.25;
  }

  .hs-line-legend-wrap {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 0.35rem 0.75rem;
    min-width: 0;
  }

  .hs-line-season-pill {
    display: inline-flex;
    align-items: center;
    padding: 0.16rem 0.48rem;
    border: 1px solid var(--hs-line-strong);
    border-radius: 999px;
    background: rgb(255 255 255 / 0.05);
    color: var(--hs-ink);
    font-family: var(--hs-font-mono);
    font-size: 0.76rem;
    font-weight: 700;
    line-height: 1.25;
  }

  .hs-line-season-pill[data-current='true'] {
    border-color: color-mix(in oklab, var(--hs-gold) 55%, transparent);
    background: color-mix(in oklab, var(--hs-gold) 16%, transparent);
    color: var(--hs-gold-bright);
  }

  .hs-line-legend {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 0.3rem 0.8rem;
  }

  .hs-line-legend-item {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    color: var(--hs-muted);
    font-size: 0.84rem;
    line-height: 1.2;
    white-space: nowrap;
  }

  .hs-line-legend-item strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-mono);
    font-size: 0.86rem;
    font-variant-numeric: tabular-nums;
  }

  .hs-line-swatch {
    display: inline-block;
    width: 1.05rem;
    height: 0;
    border-top: 2px solid var(--series-color);
    border-radius: 999px;
  }

  .hs-line-legend-item[data-dashed='true'] .hs-line-swatch {
    border-top-style: dashed;
  }

  .hs-line-body {
    display: grid;
    grid-template-columns: 2.75rem minmax(0, 1fr);
    align-items: stretch;
    column-gap: 0.45rem;
    min-width: 0;
  }

  .hs-line-yaxis {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    justify-content: space-between;
    padding: 0.12rem 0 0;
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.74rem;
    font-variant-numeric: tabular-nums;
    line-height: 1;
  }

  .hs-line-main {
    display: grid;
    gap: 0.25rem;
    min-width: 0;
  }

  .hs-line-canvas {
    position: relative;
    height: 8.6rem;
    margin: 0.2rem 0.35rem 0 0.25rem;
    touch-action: pan-y;
  }

  .hs-line-card[data-hero='true'] .hs-line-canvas {
    height: 11.6rem;
  }

  .hs-line-canvas::before {
    content: '';
    position: absolute;
    inset: 0;
    border-bottom: 1px solid rgb(243 241 235 / 0.12);
    background-image: linear-gradient(to bottom, rgb(243 241 235 / 0.08) 1px, transparent 1px);
    background-size: 100% 50%;
    pointer-events: none;
  }

  .hs-line-zero {
    position: absolute;
    right: 0;
    left: 0;
    border-top: 1px dashed rgb(247 217 137 / 0.42);
    pointer-events: none;
  }

  .hs-line-zero[data-hidden='true'] {
    display: none;
  }

  .hs-line-guide {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 0;
    border-left: 1px dashed rgb(243 241 235 / 0.22);
    pointer-events: none;
  }

  .hs-line-svg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    overflow: visible;
    pointer-events: none;
  }

  .hs-line-dots {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }

  .hs-line-dot {
    position: absolute;
    width: 0.44rem;
    height: 0.44rem;
    border-radius: 999px;
    background: var(--dot-color);
    transform: translate(-50%, -50%);
    box-shadow: 0 0 0 1.5px #0a0d12;
    transition:
      transform 140ms ease,
      box-shadow 140ms ease;
  }

  .hs-line-dot[data-primary='true'] {
    width: 0.54rem;
    height: 0.54rem;
  }

  .hs-line-dot[data-dashed='true'] {
    background: #0a0d12;
    border: 2px solid var(--dot-color);
  }

  .hs-line-dot[data-current='true'] {
    box-shadow:
      0 0 0 1.5px #0a0d12,
      0 0 0 3px color-mix(in oklab, var(--dot-color) 70%, transparent);
  }

  .hs-line-dot[data-active='true'] {
    transform: translate(-50%, -50%) scale(1.35);
    box-shadow:
      0 0 0 2px #0a0d12,
      0 0 0 4px var(--dot-color);
  }

  .hs-line-hits {
    position: absolute;
    inset: 0;
  }

  .hs-line-hit {
    position: absolute;
    top: 0;
    bottom: 0;
    height: 100%;
    margin: 0;
    padding: 0;
    border: 0;
    background: transparent;
    cursor: crosshair;
    touch-action: pan-y;
  }

  .hs-line-hit:focus-visible {
    outline: 1px solid var(--hs-line-strong);
    outline-offset: -1px;
  }

  .hs-line-xaxis {
    position: relative;
    height: 1.05rem;
    margin: 0 0.35rem 0 0.25rem;
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.74rem;
    font-variant-numeric: tabular-nums;
    line-height: 1;
  }

  .hs-line-xaxis span {
    position: absolute;
    top: 0;
    transform: translateX(-50%);
    white-space: nowrap;
    transition: color 140ms ease;
  }

  .hs-line-xaxis span[data-current='true'],
  .hs-line-xaxis span[data-active='true'] {
    color: var(--hs-ink);
    font-weight: 700;
  }

  .hs-line-xaxis span[data-active='true'] {
    color: var(--hs-gold-bright);
  }

  .hs-line-note,
  .hs-line-empty {
    margin: 0;
    color: var(--hs-muted);
    font-size: 0.82rem;
    line-height: 1.4;
  }

  .hs-line-empty {
    padding: 0.9rem;
    border: 1px dashed var(--hs-line);
    border-radius: var(--hs-radius-sm);
    background: rgb(8 10 14 / 0.45);
  }

  @media (max-width: 640px) {
    .hs-line-card {
      padding: 0.75rem 0.75rem 0.7rem;
    }

    .hs-line-card[data-hero='true'] {
      padding: 0.85rem 0.8rem 0.75rem;
    }

    .hs-line-title {
      font-size: 1.08rem;
    }

    .hs-line-card[data-hero='true'] .hs-line-title {
      font-size: 1.28rem;
    }

    .hs-line-canvas {
      height: 8.2rem;
    }

    .hs-line-card[data-hero='true'] .hs-line-canvas {
      height: 9.8rem;
    }

    .hs-line-legend-wrap {
      justify-content: flex-start;
    }

    .hs-line-legend {
      justify-content: flex-start;
    }

    .hs-line-body {
      grid-template-columns: 2.3rem minmax(0, 1fr);
      column-gap: 0.3rem;
    }

    .hs-line-yaxis,
    .hs-line-xaxis {
      font-size: 0.68rem;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .hs-line-dot,
    .hs-line-xaxis span {
      transition: none;
    }
  }
</style>
