<script lang="ts">
  import type { FullCourtImpactRow } from '@hoop-rush/engine';
  import { formatImpact } from './full-court-impact-view.ts';

  let {
    index,
    offense,
    defense,
    components,
    factors,
    form,
  }: Pick<FullCourtImpactRow, 'index' | 'offense' | 'defense' | 'components' | 'factors' | 'form'> =
    $props();

  const bands = $derived([
    { label: 'Impact', value: index },
    { label: 'Offense', value: offense },
    { label: 'Defense', value: defense },
  ]);
  const limit = $derived(Math.max(8, ...bands.map((band) => Math.abs(band.value))));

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
</script>

<div class="grid gap-4">
  <dl class="grid gap-2 rounded-lg border border-line-soft px-3 py-3">
    {#each bands as band (band.label)}
      {@const width = (Math.abs(band.value) / limit) * 50}
      <div class="impact-band">
        <dt class={{ 'font-bold': band.label === 'Impact' }}>{band.label}</dt>
        <dd class="contents">
          <span class="impact-track" aria-hidden="true">
            <span
              class={['impact-fill', band.value < 0 ? 'bg-negative' : 'bg-positive']}
              style:left={`${band.value < 0 ? 50 - width : 50}%`}
              style:width={`${width}%`}
            ></span>
          </span>
          <span
            class={[
              'text-right tabular-nums',
              { 'text-negative': band.value < 0, 'text-positive': band.value > 0 },
            ]}
          >
            {formatImpact(band.value)}
          </span>
        </dd>
      </div>
    {/each}
  </dl>

  {#if components.length > 0}
    <section aria-label="Impact model breakdown">
      <h4 class="text-sm font-semibold">Model breakdown</h4>
      <p class="text-xs text-muted-foreground">Equal average of three complementary metrics</p>
      <dl class="mt-2 grid gap-2 sm:grid-cols-3">
        {#each components as component (component.key)}
          <div class="rounded-lg border border-line-soft bg-surface-1 px-3 py-2.5">
            <div class="flex items-baseline justify-between gap-2">
              <dt class="text-xs font-semibold tracking-wide text-muted-foreground">
                {component.label}
              </dt>
              <dd
                class={[
                  'text-base font-bold tabular-nums',
                  {
                    'text-positive': component.index > 0,
                    'text-negative': component.index < 0,
                  },
                ]}
              >
                {formatImpact(component.index)}
              </dd>
            </div>
            <p class="mt-1 text-xs tabular-nums text-muted-foreground">
              OFF {formatImpact(component.offense)} · DEF {formatImpact(component.defense)}
            </p>
            <p class="mt-1 text-[11px] leading-snug text-muted-foreground">
              {component.description}
            </p>
          </div>
        {/each}
      </dl>
    </section>
  {/if}

  {#if factors.length > 0}
    <section>
      <h4 class="text-sm font-semibold">Box-score production</h4>
      <p class="text-xs text-muted-foreground">Percentile among league rotation players</p>
      <dl class="mt-2 grid gap-x-5 gap-y-1 sm:grid-cols-2">
        {#each factors as factor (factor.key)}
          <div class="flex justify-between gap-2 text-sm">
            <dt>{factor.label}</dt>
            <dd class="tabular-nums text-muted-foreground">{Math.round(factor.percentile)}%</dd>
          </div>
        {/each}
      </dl>
    </section>
  {/if}

  {#if form.length > 1}
    <div class="grid gap-1">
      <div class="flex items-baseline justify-between gap-2">
        <h4 class="impact-chart-title">On-court net rating by game</h4>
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
        <polyline class="impact-spark-line" points={sparkLine} />
      </svg>
    </div>
  {/if}
</div>

<style>
  .impact-band {
    display: grid;
    grid-template-columns: 4rem minmax(0, 1fr) 3.5rem;
    align-items: center;
    gap: 0.5rem;
    font-size: 0.875rem;
  }

  .impact-track {
    position: relative;
    height: 0.75rem;
    border-radius: 0.2rem;
    background: var(--color-surface-2);
  }

  .impact-track::after {
    position: absolute;
    inset-block: 0;
    left: 50%;
    border-left: 1px solid currentColor;
    opacity: 0.55;
    content: '';
  }

  .impact-fill {
    position: absolute;
    inset-block: 2px;
    border-radius: 0.15rem;
  }

  .impact-chart-title {
    font-size: 0.875rem;
    font-weight: 600;
  }

  .impact-spark {
    display: block;
    width: 100%;
    height: 3.5rem;
    margin-top: 0.5rem;
  }

  .impact-spark-zero {
    stroke: var(--color-muted-foreground);
    stroke-dasharray: 3 3;
  }

  .impact-spark-line {
    fill: none;
    stroke: var(--color-accent);
    stroke-width: 2;
    vector-effect: non-scaling-stroke;
  }
</style>
