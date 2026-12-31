<script lang="ts">
  import { Activity, ClipboardCheck } from '@lucide/svelte';
  import {
    splitPlayerName,
    type RotationPreviewModel,
    type RotationPreviewRow,
  } from '#lib/ui/player-view.js';
  import Alert from '../ui/Alert.svelte';
  import Badge from '../ui/Badge.svelte';
  import Meter, { type MeterSegment } from '../ui/Meter.svelte';
  import PlayerPortrait from './PlayerPortrait.svelte';
  import RatingRing from './RatingRing.svelte';

  let {
    model,
    kicker = 'Game plan preview',
    title = 'What the sim will run',
    description = 'Mirrors game simulation logic. Injured or resting starters are auto-replaced, and returning players follow minutes limits.',
    targetTotal = 240,
    totalLabel = undefined,
    class: className = '',
  }: {
    model: RotationPreviewModel;
    kicker?: string;
    title?: string;
    description?: string;
    targetTotal?: number | null;
    totalLabel?: string | undefined;
    class?: string;
  } = $props();

  const balanced = $derived(targetTotal === null || model.totalMinutes === targetTotal);
  const allRows = $derived([...model.starters, ...model.reserves]);
  const maxMinutes = $derived(Math.max(36, ...allRows.map((row) => row.projectedMinutes)));
  const activeRows = $derived(allRows.filter((row) => row.projectedMinutes > 0));
  const activeCount = $derived(activeRows.length);
  const activeBenchCount = $derived(
    model.reserves.filter((row) => row.projectedMinutes > 0).length,
  );
  const dnpCount = $derived(allRows.length - activeCount);
  const starterMinutes = $derived(
    model.starters.reduce((sum, row) => sum + row.projectedMinutes, 0),
  );
  const benchMinutes = $derived(model.reserves.reduce((sum, row) => sum + row.projectedMinutes, 0));
  const starterSharePct = $derived(
    model.totalMinutes > 0 ? Math.round((starterMinutes / model.totalMinutes) * 100) : 0,
  );
  const benchSharePct = $derived(
    model.totalMinutes > 0 ? Math.round((benchMinutes / model.totalMinutes) * 100) : 0,
  );
  const avgStarterMinutes = $derived(
    model.starters.length > 0 ? starterMinutes / model.starters.length : 0,
  );
  const weightedOvr = $derived.by(() => {
    if (model.totalMinutes <= 0) return null;
    const sum = activeRows.reduce((acc, row) => acc + row.overall * row.projectedMinutes, 0);
    return sum / model.totalMinutes;
  });
  const avgFatigue = $derived.by(() => {
    const activeWithFatigue = activeRows.filter(
      (row) => row.fatigue !== null && row.fatigue !== undefined,
    );
    if (activeWithFatigue.length === 0) return null;
    const sum = activeWithFatigue.reduce((acc, row) => acc + (row.fatigue ?? 0), 0);
    return Math.round(sum / activeWithFatigue.length);
  });
  const peakRow = $derived.by(() => {
    if (activeRows.length === 0) return null;
    return activeRows.reduce((best, row) =>
      row.projectedMinutes > best.projectedMinutes ? row : best,
    );
  });
  const splitSegments = $derived.by((): ReadonlyArray<MeterSegment> | null => {
    const denom =
      targetTotal !== null && model.totalMinutes <= targetTotal ? targetTotal : model.totalMinutes;
    if (denom <= 0) return null;
    const over = targetTotal !== null && model.totalMinutes > targetTotal;
    return [
      { widthPct: (starterMinutes / denom) * 100, tone: over ? 'negative' : 'primary' },
      { widthPct: (benchMinutes / denom) * 100, tone: over ? 'warning' : 'accent' },
    ];
  });

  function flagClass(kind: 'out' | 'warn' | 'gold'): string {
    return `preview-flag-${kind}`;
  }
</script>

<section class={['rotation-preview', className]} aria-label="Game plan preview">
  <div class="preview-head">
    <div>
      <p class="preview-kicker">{kicker}</p>
      <h3 class="preview-title">{title}</h3>
    </div>
    <Badge tone={balanced ? 'positive' : 'accent'}>
      {totalLabel ?? `${model.totalMinutes} / ${targetTotal ?? model.totalMinutes}m`}
    </Badge>
  </div>

  <dl class="preview-telemetry" aria-label="Rotation telemetry">
    <div class="preview-stat preview-stat-hero">
      <dt>Weighted OVR</dt>
      <dd>
        {weightedOvr !== null ? weightedOvr.toFixed(1) : '—'}
        <small>ovr</small>
      </dd>
      <span class="preview-stat-sub">Minute-adjusted lineup</span>
    </div>

    <div class="preview-stat preview-stat-hero">
      <dt>Rotation depth</dt>
      <dd>{activeCount}<small>ply</small></dd>
      <span class="preview-stat-sub">
        {model.starters.length} starters · {activeBenchCount} bench{#if dnpCount > 0}
          · {dnpCount} DNP
        {/if}
      </span>
    </div>

    <div class="preview-stat" data-warn={avgStarterMinutes >= 35 ? 'true' : undefined}>
      <dt>Avg starter</dt>
      <dd>{avgStarterMinutes.toFixed(1)}<small>m</small></dd>
    </div>

    <div
      class="preview-stat"
      data-warn={peakRow !== null && peakRow.projectedMinutes >= 38 ? 'true' : undefined}
    >
      <dt>Peak load</dt>
      <dd>
        {#if peakRow !== null}
          {peakRow.projectedMinutes}<small>m</small>
        {:else}
          —
        {/if}
      </dd>
      {#if peakRow !== null}
        <span class="preview-stat-sub">
          {splitPlayerName(peakRow.name).lastName || peakRow.name}
        </span>
      {/if}
    </div>

    {#if avgFatigue !== null}
      <div class="preview-stat" data-warn={avgFatigue >= 55 ? 'true' : undefined}>
        <dt>
          <Activity size={10} aria-hidden="true" />
          Team fatigue
        </dt>
        <dd>{avgFatigue}<small>%</small></dd>
      </div>
    {/if}

    <div class="preview-stat">
      <dt>Bench share</dt>
      <dd>{benchSharePct}<small>%</small></dd>
      <span class="preview-stat-sub">{benchMinutes} min</span>
    </div>
  </dl>

  {#if splitSegments !== null}
    <div class="preview-split">
      <div class="preview-split-head">
        <span><i data-role="starter"></i>Starters {starterMinutes}m ({starterSharePct}%)</span>
        <span><i data-role="bench"></i>Bench {benchMinutes}m ({benchSharePct}%)</span>
      </div>
      <Meter
        value={Math.min(model.totalMinutes, targetTotal ?? model.totalMinutes)}
        min={0}
        max={targetTotal ?? Math.max(1, model.totalMinutes)}
        segments={splitSegments}
        size="md"
        class="preview-split-meter"
        ariaLabel="Starter and bench minute share"
      />
    </div>
  {/if}

  {#if description !== ''}
    <p class="preview-description">
      <ClipboardCheck size={14} class="preview-description-icon" aria-hidden="true" />
      <span>{description}</span>
    </p>
  {/if}

  {#if model.warnings.length > 0}
    <Alert tone="warning" title="Rotation notes">
      <ul class="preview-warnings">
        {#each model.warnings as warning (warning)}
          <li>{warning}</li>
        {/each}
      </ul>
    </Alert>
  {/if}

  {#snippet previewRow(row: RotationPreviewRow, starter: boolean)}
    {@const barPct = maxMinutes > 0 ? Math.min(100, (row.projectedMinutes / maxMinutes) * 100) : 0}
    {@const sharePct =
      model.totalMinutes > 0 ? Math.round((row.projectedMinutes / model.totalMinutes) * 100) : 0}
    {@const showFatigue =
      row.fatigue !== null && row.fatigue !== undefined && (row.fatigue >= 20 || !starter)}
    <div
      class="preview-row"
      data-starter={starter ? 'true' : undefined}
      data-zero={row.projectedMinutes === 0 ? 'true' : undefined}
      style={`--pv-pct:${barPct}%`}
    >
      <span class="preview-bar-bg" aria-hidden="true"></span>
      <span class="preview-avatar">
        <PlayerPortrait
          playerId={row.portraitId ?? row.id}
          descriptor={row.portrait}
          displayName={row.name}
          variant="circle"
        />
      </span>
      <div class="preview-row-text">
        <div class="preview-row-name-line">
          <strong class="preview-row-name">{row.name}</strong>
          <RatingRing overall={row.overall} size="sm" />
        </div>
        <span class="preview-row-meta">
          {#if starter && row.slotLabel}
            <span class="preview-slot">{row.slotLabel}</span>
          {:else}
            <span>{row.projectedMinutes === 0 ? 'DNP' : 'Bench'}</span>
          {/if}
          {#if row.projectedMinutes > 0}
            <span class="preview-share">{sharePct}% share</span>
          {/if}
          {#if row.injured}<b class={flagClass('out')}>Out</b>{/if}
          {#if row.resting}<b class={flagClass('warn')}>Rest</b>{/if}
          {#if (row.returnGamesRemaining ?? 0) > 0}
            <b class={flagClass('warn')}>Cap {row.minutesLimit ?? 0}m</b>
          {/if}
          {#if row.developmentFocus}<b class={flagClass('gold')}>Dev</b>{/if}
        </span>
        {#if showFatigue && row.projectedMinutes > 0}
          {@const f = Math.round(row.fatigue ?? 0)}
          <span class="preview-fatigue">
            <span class="preview-fatigue-label">Fatigue</span>
            <Meter
              value={f}
              min={0}
              max={100}
              size="sm"
              tone={f >= 70 ? 'negative' : f >= 45 ? 'warning' : 'positive'}
              ariaLabel={`Fatigue for ${row.name}`}
              class="preview-fatigue-meter"
            />
            <span class="preview-fatigue-value">{f}%</span>
          </span>
        {/if}
      </div>
      <span class="preview-min" data-zero={row.projectedMinutes === 0 ? 'true' : undefined}>
        {row.projectedMinutes}<small>m</small>
      </span>
    </div>
  {/snippet}

  <div class="preview-group" aria-label="Projected starters">
    <div class="preview-group-head">
      <p class="preview-group-label">Projected starters</p>
      <span class="preview-group-sum">{starterMinutes} min</span>
    </div>
    {#each model.starters as row (row.id)}
      {@render previewRow(row, true)}
    {/each}
  </div>

  {#if model.reserves.length > 0}
    <div class="preview-group" aria-label="Projected bench">
      <div class="preview-group-head">
        <p class="preview-group-label">Bench rotation</p>
        <span class="preview-group-sum">{benchMinutes} min</span>
      </div>
      {#each model.reserves as row (row.id)}
        {@render previewRow(row, false)}
      {/each}
    </div>
  {/if}
</section>

<style>
  .rotation-preview {
    display: grid;
    min-width: 0;
    align-content: start;
    gap: 0.85rem;
    padding: 1.05rem;
    border: 1px solid var(--ui-line, rgb(243 241 235 / 0.12));
    border-top: 3px solid var(--ui-accent);
    border-radius: var(--ui-radius, 0.5rem);
    background:
      radial-gradient(
        85% 55% at 10% 0%,
        color-mix(in oklab, var(--ui-accent) 18%, transparent) 0%,
        transparent 68%
      ),
      var(--ui-surface-1, #11141a);
    color: var(--ui-ink, #f3f1eb);
    box-shadow:
      inset 0 1px 0 rgb(243 241 235 / 0.06),
      0 18px 36px -26px rgb(0 0 0 / 0.9);
  }

  .preview-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .preview-kicker {
    margin: 0;
    color: var(--ui-accent-text, var(--ui-accent));
    font-family: var(--ui-font-mono, var(--font-mono));
    font-size: 0.7rem;
    font-weight: 800;
    letter-spacing: 0.09em;
    line-height: 1.2;
    text-transform: uppercase;
  }

  .preview-title {
    margin: 0.12rem 0 0;
    color: var(--ui-ink, #f3f1eb);
    font-family: var(--ui-font-display, var(--font-display));
    font-size: 1.85rem;
    font-weight: 800;
    line-height: 0.98;
    text-transform: uppercase;
  }

  /* Blown-up coaching telemetry grid */
  .preview-telemetry {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.48rem;
    margin: 0;
  }

  .preview-stat {
    display: grid;
    align-content: start;
    gap: 0.1rem;
    padding: 0.58rem 0.68rem;
    border: 1px solid var(--ui-line, rgb(243 241 235 / 0.09));
    border-radius: 0.38rem;
    background: color-mix(in oklab, var(--ui-surface-well, #080a0e) 76%, transparent);
  }

  .preview-stat-hero {
    border-top: 2px solid color-mix(in oklab, var(--ui-accent) 62%, transparent);
    background: linear-gradient(
      180deg,
      color-mix(in oklab, var(--ui-accent) 10%, var(--ui-surface-well, #080a0e)) 0%,
      color-mix(in oklab, var(--ui-surface-well, #080a0e) 82%, transparent) 100%
    );
  }

  .preview-stat dt {
    display: inline-flex;
    align-items: center;
    gap: 0.28rem;
    color: var(--ui-muted, #a8b0be);
    font-family: var(--ui-font-mono, var(--font-mono));
    font-size: 0.64rem;
    font-weight: 800;
    letter-spacing: 0.07em;
    text-transform: uppercase;
  }

  .preview-stat dd {
    margin: 0;
    color: var(--ui-ink, #f3f1eb);
    font-family: var(--ui-font-display, var(--font-display));
    font-size: 1.75rem;
    font-weight: 800;
    line-height: 0.98;
    font-variant-numeric: tabular-nums;
  }

  .preview-stat-hero dd {
    font-size: 2.05rem;
  }

  .preview-stat[data-warn='true'] dd {
    color: var(--ui-warn, #f0a83a);
  }

  .preview-stat dd small {
    margin-left: 0.14rem;
    color: var(--ui-dim, #818a9a);
    font-family: var(--ui-font-mono, var(--font-mono));
    font-size: 0.68rem;
    font-weight: 700;
    text-transform: uppercase;
  }

  .preview-stat-sub {
    color: var(--ui-dim, #818a9a);
    font-family: var(--ui-font-mono, var(--font-mono));
    font-size: 0.6rem;
    font-weight: 600;
    line-height: 1.2;
  }

  .preview-split {
    display: grid;
    gap: 0.34rem;
    padding: 0.58rem 0.68rem;
    border: 1px solid var(--ui-line-soft, rgb(243 241 235 / 0.08));
    border-radius: 0.36rem;
    background: color-mix(in oklab, var(--ui-surface-well, #080a0e) 62%, transparent);
  }

  .preview-split-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.35rem;
    color: var(--ui-muted, #a8b0be);
    font-family: var(--ui-font-mono, var(--font-mono));
    font-size: 0.68rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }

  .preview-split-head span {
    display: inline-flex;
    align-items: center;
    gap: 0.32rem;
  }

  .preview-split-head i {
    width: 0.5rem;
    height: 0.5rem;
    border-radius: 2px;
  }

  .preview-split-head i[data-role='starter'] {
    background: var(--ui-accent);
  }

  .preview-split-head i[data-role='bench'] {
    background: color-mix(in oklab, var(--ui-accent-2, #c8d0df) 88%, #f3f1eb);
  }

  .preview-split-meter :global(.ui-meter-segment[data-tone='primary']) {
    background: var(--ui-accent);
  }

  .preview-split-meter :global(.ui-meter-segment[data-tone='accent']) {
    background: color-mix(in oklab, var(--ui-accent-2, #c8d0df) 88%, #f3f1eb);
  }

  .preview-split-meter :global(.ui-meter-segment + .ui-meter-segment) {
    border-left: 2px solid var(--ui-surface-well, #080a0e);
  }

  .preview-description {
    display: flex;
    align-items: flex-start;
    gap: 0.4rem;
    margin: 0;
    color: var(--ui-muted, #a8b0be);
    font-size: 0.78rem;
    line-height: 1.4;
  }

  .preview-description :global(.preview-description-icon) {
    margin-top: 0.14rem;
    flex: none;
    color: var(--ui-accent-text, var(--ui-accent));
  }

  .preview-warnings {
    margin: 0;
    padding-left: 1rem;
    display: grid;
    gap: 0.25rem;
    font-size: 0.76rem;
  }

  .preview-group {
    display: grid;
    gap: 0.36rem;
  }

  .preview-group-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.5rem;
    padding-bottom: 0.2rem;
    border-bottom: 1px solid var(--ui-line-soft, rgb(243 241 235 / 0.09));
  }

  .preview-group-label {
    margin: 0;
    color: var(--ui-muted, #a8b0be);
    font-family: var(--ui-font-mono, var(--font-mono));
    font-size: 0.68rem;
    font-weight: 800;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .preview-group-sum {
    color: var(--ui-ink, #f3f1eb);
    font-family: var(--ui-font-mono, var(--font-mono));
    font-size: 0.72rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }

  .preview-row {
    position: relative;
    display: flex;
    min-width: 0;
    align-items: center;
    gap: 0.65rem;
    padding: 0.5rem 0.65rem;
    overflow: hidden;
    border: 1px solid var(--ui-line-soft, rgb(243 241 235 / 0.08));
    border-radius: 0.36rem;
    background: color-mix(in oklab, var(--ui-surface-well, #080a0e) 62%, transparent);
  }

  .preview-row[data-starter='true'] {
    border-left: 3px solid var(--ui-accent);
  }

  .preview-row[data-zero='true'] {
    opacity: 0.52;
  }

  .preview-bar-bg {
    position: absolute;
    inset-block: 0;
    left: 0;
    width: var(--pv-pct, 0%);
    background: linear-gradient(
      90deg,
      color-mix(in oklab, var(--ui-accent-2, #8a94a6) 13%, transparent) 0%,
      color-mix(in oklab, var(--ui-accent-2, #8a94a6) 4%, transparent) 100%
    );
    pointer-events: none;
    transition: width 200ms cubic-bezier(0.22, 1, 0.36, 1);
  }

  .preview-row[data-starter='true'] .preview-bar-bg {
    background: linear-gradient(
      90deg,
      color-mix(in oklab, var(--ui-accent) 20%, transparent) 0%,
      color-mix(in oklab, var(--ui-accent) 5%, transparent) 100%
    );
  }

  .preview-avatar {
    position: relative;
    z-index: 1;
    display: block;
    width: 2.65rem;
    height: 2.65rem;
    flex: none;
    overflow: hidden;
    border-radius: 999px;
    border: 1.5px solid var(--ui-line, rgb(243 241 235 / 0.16));
    background: var(--ui-surface-2, #171b23);
  }

  .preview-row[data-starter='true'] .preview-avatar {
    border-color: color-mix(in oklab, var(--ui-accent) 58%, transparent);
  }

  .preview-row-text {
    position: relative;
    z-index: 1;
    display: grid;
    min-width: 0;
    flex: 1;
    gap: 0.14rem;
  }

  .preview-row-name-line {
    display: flex;
    min-width: 0;
    align-items: center;
    gap: 0.42rem;
  }

  .preview-row-name {
    overflow: hidden;
    color: var(--ui-ink, #f3f1eb);
    font-family: var(--ui-font-display, var(--font-display));
    font-size: 1.16rem;
    font-weight: 800;
    line-height: 1.05;
    letter-spacing: 0.015em;
    text-transform: uppercase;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .preview-row-meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.25rem 0.42rem;
    color: var(--ui-muted, #a8b0be);
    font-family: var(--ui-font-mono, var(--font-mono));
    font-size: 0.68rem;
    line-height: 1.2;
  }

  .preview-slot {
    padding: 0.06rem 0.3rem;
    border-radius: 0.18rem;
    background: color-mix(in oklab, var(--ui-accent) 22%, transparent);
    color: var(--ui-accent-text, var(--ui-accent));
    font-weight: 800;
    letter-spacing: 0.05em;
  }

  .preview-share {
    color: var(--ui-dim, #818a9a);
    font-weight: 600;
  }

  .preview-row-meta b {
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }

  :global(.preview-flag-out) {
    color: color-mix(in oklab, var(--ui-bad, #ef4d4d) 55%, white);
  }

  :global(.preview-flag-warn) {
    color: var(--ui-warn, #f0a83a);
  }

  :global(.preview-flag-gold) {
    color: var(--ui-accent-text, var(--ui-accent));
  }

  .preview-fatigue {
    display: flex;
    align-items: center;
    gap: 0.38rem;
    margin-top: 0.12rem;
  }

  .preview-fatigue-label,
  .preview-fatigue-value {
    color: var(--ui-dim, #818a9a);
    font-family: var(--ui-font-mono, var(--font-mono));
    font-size: 0.62rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }

  .preview-fatigue-meter {
    max-width: 7.5rem;
  }

  .preview-min {
    position: relative;
    z-index: 1;
    flex: none;
    min-width: 2.8rem;
    color: var(--ui-ink, #f3f1eb);
    font-family: var(--ui-font-display, var(--font-display));
    font-size: 1.72rem;
    font-weight: 800;
    line-height: 1;
    text-align: right;
    font-variant-numeric: tabular-nums;
  }

  .preview-min small {
    margin-left: 0.06rem;
    color: var(--ui-dim, #818a9a);
    font-family: var(--ui-font-mono, var(--font-mono));
    font-size: 0.72rem;
    font-weight: 700;
  }

  .preview-min[data-zero='true'] {
    color: var(--ui-dim, #818a9a);
  }

  @media (prefers-reduced-motion: reduce) {
    .preview-bar-bg {
      transition: none;
    }
  }
</style>
