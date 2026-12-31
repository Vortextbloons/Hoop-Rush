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

  const pointCount = $derived(chart.series[0]?.points.length ?? 0);
  const visibleSeries = $derived(
    chart.series.filter((series) => series.points.some((point) => point.value !== null)),
  );
  const hasData = $derived(visibleSeries.length > 0 && pointCount > 0 && chart.max > chart.min);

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

  interface PlotSeries {
    readonly key: string;
    readonly color: string;
    readonly dashed: boolean;
    readonly segments: readonly string[];
    readonly points: readonly PlotPoint[];
  }

  const plotted = $derived.by((): PlotSeries[] => {
    if (!hasData) return [];
    return visibleSeries.map((series) => {
      const points: PlotPoint[] = [];
      const segments: string[] = [];
      let current: string[] = [];
      const flush = (): void => {
        if (current.length > 1) segments.push(current.join(' '));
        current = [];
      };
      series.points.forEach((point, index) => {
        if (point.value === null) {
          flush();
          return;
        }
        const x = xPct(index);
        const y = yPct(point.value);
        points.push({ index, x, y, point });
        current.push(`${x.toFixed(2)},${y.toFixed(2)}`);
      });
      flush();
      return {
        key: series.key,
        color: series.color,
        dashed: series.dashed,
        segments,
        points,
      };
    });
  });

  const legend = $derived(
    visibleSeries.map((series) => ({
      key: series.key,
      label: series.label,
      color: series.color,
      dashed: series.dashed,
      value: series.latestDisplay ?? '—',
    })),
  );

  const xLabels = $derived.by(() => {
    if (!hasData || pointCount <= 0) return [];
    const points = chart.series[0]?.points ?? [];
    const step = Math.max(1, Math.ceil(pointCount / 6));
    return points
      .map((point, index) => ({
        index,
        label: point.label,
        seasonKey: point.seasonKey,
        x: xPct(index),
        isCurrent: point.isCurrent,
        show: index === 0 || index === pointCount - 1 || index % step === 0,
      }))
      .filter((entry) => entry.show);
  });

  const zeroLinePct = $derived(chart.zeroLine && chart.min < 0 && chart.max > 0 ? yPct(0) : null);

  const singleSeason = $derived.by(() => {
    if (!hasData) return null;
    const points = chart.series[0]?.points ?? [];
    const recorded = points
      .map((point, index) => ({ point, index }))
      .filter(({ index }) => visibleSeries.some((series) => series.points[index]?.value !== null));
    if (recorded.length !== 1) return null;
    return recorded[0] ?? null;
  });
</script>

<figure class="hs-simple-chart" data-hero={hero ? 'true' : undefined} data-chart={chart.key}>
  <figcaption class="hs-simple-head">
    <div class="hs-simple-heading">
      <h4 class="hs-simple-title">{chart.title}</h4>
      <span class="hs-simple-subtitle">{chart.subtitle}</span>
    </div>
    {#if hasData && singleSeason === null}
      <div class="hs-simple-legend">
        {#each legend as item (item.key)}
          <span
            class="hs-simple-legend-item"
            data-dashed={item.dashed ? 'true' : undefined}
            style={`--series-color:${item.color};`}
          >
            <i aria-hidden="true"></i>
            {item.label}
            <strong>{item.value}</strong>
          </span>
        {/each}
      </div>
    {/if}
  </figcaption>

  {#if hasData && singleSeason !== null}
    <div class="hs-simple-single" role="img" aria-label={chart.summary}>
      <p class="hs-simple-single-copy">
        {singleSeason.point.isCurrent
          ? `Tracking starts ${singleSeason.point.seasonKey} — the trend line appears after another season is completed.`
          : `Only ${singleSeason.point.seasonKey} is on record — another season adds the trend line.`}
      </p>
      <div class="hs-simple-legend hs-simple-legend-single">
        {#each visibleSeries as series (series.key)}
          {@const point = series.points[singleSeason.index]}
          <span
            class="hs-simple-legend-item"
            data-dashed={series.dashed ? 'true' : undefined}
            style={`--series-color:${series.color};`}
          >
            <i aria-hidden="true"></i>
            {series.label}
            <strong>{point === undefined || point.value === null ? '—' : point.display}</strong>
          </span>
        {/each}
      </div>
    </div>
  {:else if hasData}
    <div class="hs-simple-body" role="img" aria-label={chart.summary}>
      <div class="hs-simple-yaxis" aria-hidden="true">
        <span>{formatAxis(chart.max)}</span>
        <span>{formatAxis((chart.min + chart.max) / 2)}</span>
        <span>{formatAxis(chart.min)}</span>
      </div>
      <div class="hs-simple-main">
        <div class="hs-simple-canvas">
          {#if zeroLinePct !== null}
            <span class="hs-simple-zero" style={`top:${zeroLinePct}%`} aria-hidden="true"></span>
          {/if}
          <svg
            class="hs-simple-svg"
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            {#each plotted as series (series.key)}
              {#each series.segments as segment, segmentIndex (segmentIndex)}
                <polyline
                  points={segment}
                  fill="none"
                  stroke={series.color}
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  stroke-dasharray={series.dashed ? '4 4' : undefined}
                  vector-effect="non-scaling-stroke"
                />
              {/each}
            {/each}
          </svg>
          <div class="hs-simple-dots" aria-hidden="true">
            {#each plotted as series (series.key)}
              {#each series.points as entry, pointIndex (`${pointIndex}:${entry.point.seasonKey}`)}
                <span
                  class="hs-simple-dot"
                  data-dashed={series.dashed ? 'true' : undefined}
                  style={`left:${entry.x}%;top:${entry.y}%;--dot-color:${series.color};`}
                ></span>
              {/each}
            {/each}
          </div>
        </div>
        <div class="hs-simple-xaxis" aria-hidden="true">
          {#each xLabels as entry (`${entry.index}:${entry.seasonKey}`)}
            <span style={`left:${entry.x}%;`} data-current={entry.isCurrent ? 'true' : undefined}>
              {entry.label}
            </span>
          {/each}
        </div>
      </div>
    </div>
  {:else}
    <p class="hs-simple-empty">{chart.emptyMessage}</p>
  {/if}

  {#if chart.note !== null}
    <p class="hs-simple-note">{chart.note}</p>
  {/if}
</figure>

<style>
  .hs-simple-chart {
    display: grid;
    gap: 0.65rem;
    min-width: 0;
    margin: 0;
    padding: 0.9rem 1rem 0.85rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: var(--hs-radius-sm);
    background: rgb(8 10 14 / 0.35);
  }

  .hs-simple-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.4rem 0.9rem;
    min-width: 0;
  }

  .hs-simple-heading {
    display: grid;
    gap: 0.1rem;
    min-width: 0;
  }

  .hs-simple-title {
    margin: 0;
    color: var(--hs-ink);
    font-family: var(--hs-font-body);
    font-size: 1.02rem;
    font-weight: 700;
    line-height: 1.25;
  }

  .hs-simple-chart[data-hero='true'] .hs-simple-title {
    font-size: 1.08rem;
  }

  .hs-simple-subtitle {
    color: var(--hs-muted);
    font-size: 0.84rem;
    line-height: 1.3;
  }

  .hs-simple-legend {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.25rem 0.75rem;
  }

  .hs-simple-legend-item {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    color: var(--hs-muted);
    font-size: 0.82rem;
    line-height: 1.2;
    white-space: nowrap;
  }

  .hs-simple-legend-item i {
    display: inline-block;
    width: 1rem;
    height: 0;
    border-top: 2px solid var(--series-color);
  }

  .hs-simple-legend-item[data-dashed='true'] i {
    border-top-style: dashed;
  }

  .hs-simple-legend-item strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-mono);
    font-size: 0.82rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }

  .hs-simple-body {
    display: grid;
    grid-template-columns: 2.75rem minmax(0, 1fr);
    column-gap: 0.45rem;
    min-width: 0;
  }

  .hs-simple-single {
    display: grid;
    gap: 0.5rem;
    padding: 0.65rem 0.7rem;
    border: 1px dashed var(--hs-line);
    border-radius: var(--hs-radius-sm);
  }

  .hs-simple-single-copy {
    margin: 0;
    color: var(--hs-muted);
    font-size: 0.8rem;
    line-height: 1.4;
  }

  .hs-simple-legend-single {
    justify-content: flex-start;
  }

  .hs-simple-yaxis {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    justify-content: space-between;
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.72rem;
    font-variant-numeric: tabular-nums;
    line-height: 1;
  }

  .hs-simple-main {
    display: grid;
    gap: 0.3rem;
    min-width: 0;
  }

  .hs-simple-canvas {
    position: relative;
    height: 10.5rem;
    margin: 0 0.35rem 0 0.2rem;
  }

  .hs-simple-chart[data-hero='true'] .hs-simple-canvas {
    height: 13rem;
  }

  .hs-simple-canvas::before {
    content: '';
    position: absolute;
    inset: 0;
    border-bottom: 1px solid rgb(243 241 235 / 0.12);
    background-image: linear-gradient(to bottom, rgb(243 241 235 / 0.08) 1px, transparent 1px);
    background-size: 100% 50%;
    pointer-events: none;
  }

  .hs-simple-zero {
    position: absolute;
    right: 0;
    left: 0;
    border-top: 1px dashed rgb(243 241 235 / 0.25);
    pointer-events: none;
  }

  .hs-simple-svg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    overflow: visible;
    pointer-events: none;
  }

  .hs-simple-dots {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }

  .hs-simple-dot {
    position: absolute;
    width: 0.36rem;
    height: 0.36rem;
    border-radius: 999px;
    background: var(--dot-color);
    transform: translate(-50%, -50%);
  }

  .hs-simple-dot[data-dashed='true'] {
    background: #0a0d12;
    border: 1.5px solid var(--dot-color);
  }

  .hs-simple-xaxis {
    position: relative;
    height: 1.05rem;
    margin: 0 0.35rem 0 0.2rem;
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.72rem;
    font-variant-numeric: tabular-nums;
    line-height: 1;
  }

  .hs-simple-xaxis span {
    position: absolute;
    top: 0;
    transform: translateX(-50%);
    white-space: nowrap;
  }

  .hs-simple-xaxis span[data-current='true'] {
    color: var(--hs-muted);
    font-weight: 700;
  }

  .hs-simple-note,
  .hs-simple-empty {
    margin: 0;
    color: var(--hs-muted);
    font-size: 0.8rem;
    line-height: 1.4;
  }

  .hs-simple-empty {
    padding: 0.75rem 0.8rem;
    border: 1px dashed var(--hs-line);
    border-radius: var(--hs-radius-sm);
  }

  @media (max-width: 640px) {
    .hs-simple-chart {
      padding: 0.75rem 0.75rem 0.7rem;
    }

    .hs-simple-legend {
      justify-content: flex-start;
    }

    .hs-simple-body {
      grid-template-columns: 2.3rem minmax(0, 1fr);
      column-gap: 0.3rem;
    }

    .hs-simple-canvas {
      height: 9rem;
    }

    .hs-simple-chart[data-hero='true'] .hs-simple-canvas {
      height: 11.25rem;
    }

    .hs-simple-yaxis,
    .hs-simple-xaxis {
      font-size: 0.66rem;
    }
  }
</style>
