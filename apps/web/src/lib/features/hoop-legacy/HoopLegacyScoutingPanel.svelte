<script lang="ts">
  import { RefreshCw } from '@lucide/svelte';
  import PlayerFace from '#lib/components/PlayerFace.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import {
    hoopLegacyDraftRangeLabel,
    hoopLegacyScoutRangeLabel,
    type HoopLegacyBuilderViewProps,
    type HoopLegacyScoutingView,
  } from './hoop-legacy-builder-view.js';

  let {
    scouting,
    manifest,
    onRetry,
  }: {
    scouting: HoopLegacyScoutingView;
    manifest: HoopLegacyBuilderViewProps['manifest'];
    onRetry?: () => void;
  } = $props();

  const statusLabel = $derived(
    scouting.statusLabel ??
      (scouting.status === 'live'
        ? 'Live'
        : scouting.status === 'pending'
          ? 'Updating'
          : 'Unavailable'),
  );
  const badgeTone = $derived(
    scouting.status === 'live' ? 'positive' : scouting.status === 'pending' ? 'accent' : 'negative',
  );

  const draftBar = $derived.by(() => {
    const range = scouting.draftRange;
    if (range === null) return null;
    const scale = Math.max(60, range.high);
    return {
      left: `${String(Math.min(100, Math.max(0, ((range.low - 1) / scale) * 100)))}%`,
      width: `${String(Math.min(100, Math.max(1.5, ((range.high - range.low + 1) / scale) * 100)))}%`,
    };
  });
  const potentialBar = $derived.by(() => {
    const range = scouting.potentialRange;
    if (range === null) return null;
    return {
      left: `${String(Math.min(100, Math.max(0, range.low)))}%`,
      width: `${String(Math.min(100, Math.max(1.5, range.high - range.low)))}%`,
    };
  });

  function initialsOf(displayName: string): string {
    return displayName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0] ?? '')
      .join('')
      .toUpperCase();
  }
</script>

<section
  class="hl-scout"
  aria-label="Live scouting report"
  aria-busy={scouting.status === 'pending' ? 'true' : undefined}
  data-status={scouting.status}
>
  <header class="hl-scout-head">
    <div class="hl-scout-title">
      <span class="hl-kicker">Live scouting report</span>
      <h2>What the league sees</h2>
    </div>
    <Badge tone={badgeTone}>{statusLabel}</Badge>
  </header>

  {#if scouting.status === 'unavailable'}
    <div class="hl-scout-message" role="alert">
      <p>{scouting.message ?? 'Scouting is unavailable for this build.'}</p>
      {#if onRetry}
        <Button tone="secondary" size="sm" onclick={onRetry}>
          <RefreshCw size={14} aria-hidden="true" />
          Refresh scouting
        </Button>
      {/if}
    </div>
  {:else}
    {#if scouting.status === 'pending'}
      <p class="hl-scout-message" role="status">
        {scouting.message ?? 'Rechecking the build against the draft board…'}
      </p>
    {/if}

    {#if scouting.path}
      <section class="hl-scout-path" aria-label="Starting path">
        <span class="hl-kicker">Starting path</span>
        <div class="hl-scout-path-head">
          <strong>{scouting.path.label}</strong>
          <span class="hl-scout-path-evidence">{scouting.path.evidenceLabel}</span>
        </div>
        <p class="hl-scout-path-note">{scouting.path.readinessNote}</p>
        <dl class="hl-scout-path-facts">
          <div>
            <dt>Age</dt>
            <dd>{scouting.path.ageRange.min}–{scouting.path.ageRange.max} window</dd>
          </div>
          <div>
            <dt>Standout tool</dt>
            <dd>{scouting.path.standoutToolLabel}</dd>
          </div>
          <div>
            <dt>Cap breakers</dt>
            <dd>{scouting.path.breakers.used} of {scouting.path.breakers.total} spent</dd>
          </div>
        </dl>
      </section>
    {/if}

    {#if scouting.agentPriority || scouting.showcase}
      <section class="hl-scout-pre-draft" aria-label="Pre-draft agent and showcase">
        {#if scouting.agentPriority}
          <div class="hl-scout-priority">
            <span class="hl-kicker">Agent priority</span>
            <strong>{scouting.agentPriority.label}</strong>
            <p>{scouting.agentPriority.note}</p>
          </div>
        {/if}
        {#if scouting.showcase}
          <div class="hl-scout-showcase">
            <div class="hl-scout-showcase-head">
              <span class="hl-kicker">{scouting.showcase.scenarioLabel}</span>
              <strong>
                {scouting.showcase.skipped ? 'Default' : scouting.showcase.choiceLabel}
              </strong>
            </div>
            <p>{scouting.showcase.note}</p>
            <dl class="hl-scout-showcase-facts">
              <div>
                <dt>Showcase read</dt>
                <dd>{scouting.showcase.score} / 100</dd>
              </div>
              {#each scouting.showcase.evidence as metric (metric.id)}
                <div>
                  <dt>{metric.label}</dt>
                  <dd>{metric.valueLabel}</dd>
                </div>
              {/each}
            </dl>
          </div>
        {/if}
      </section>
    {/if}

    <div class="hl-scout-ranges">
      <div class="hl-scout-range">
        <span class="hl-scout-range-label">Draft projection</span>
        {#if scouting.draftRange}
          <strong>{hoopLegacyDraftRangeLabel(scouting.draftRange)}</strong>
        {:else}
          <strong class="hl-scout-range-empty">No range yet</strong>
        {/if}
        <span class="hl-scout-estimate">Estimate</span>
        {#if draftBar !== null}
          <span class="hl-scout-bar" aria-hidden="true">
            <span class="hl-scout-bar-fill" style:left={draftBar.left} style:width={draftBar.width}
            ></span>
          </span>
          <span class="hl-scout-bar-scale" aria-hidden="true"
            ><span>Pick 1</span><span>60</span></span
          >
        {/if}
      </div>
      <div class="hl-scout-range">
        <span class="hl-scout-range-label">Potential range</span>
        {#if scouting.potentialRange}
          <strong>{hoopLegacyScoutRangeLabel(scouting.potentialRange)}</strong>
        {:else}
          <strong class="hl-scout-range-empty">No range yet</strong>
        {/if}
        <span class="hl-scout-estimate">Estimate</span>
        {#if potentialBar !== null}
          <span class="hl-scout-bar" aria-hidden="true">
            <span
              class="hl-scout-bar-fill hl-scout-bar-fill--potential"
              style:left={potentialBar.left}
              style:width={potentialBar.width}
            ></span>
          </span>
          <span class="hl-scout-bar-scale" aria-hidden="true"><span>0</span><span>100</span></span>
        {/if}
      </div>
    </div>

    <div class="hl-scout-lists">
      <section class="hl-scout-list" aria-label="Strengths">
        <h3 class="hl-scout-list-title hl-scout-list-title--up">Strengths</h3>
        {#if scouting.strengths.length > 0}
          <ul>
            {#each scouting.strengths as strength (strength)}
              <li>{strength}</li>
            {/each}
          </ul>
        {:else}
          <p class="hl-scout-empty">No strengths reported yet.</p>
        {/if}
      </section>

      <section class="hl-scout-list" aria-label="Weaknesses">
        <h3 class="hl-scout-list-title hl-scout-list-title--down">Weaknesses</h3>
        {#if scouting.weaknesses.length > 0}
          <ul>
            {#each scouting.weaknesses as weakness (weakness)}
              <li>{weakness}</li>
            {/each}
          </ul>
        {:else}
          <p class="hl-scout-empty">No weaknesses reported.</p>
        {/if}
      </section>
    </div>

    <section class="hl-comparisons" aria-label="Player comparisons">
      <h3 class="hl-comparisons-title">Shades of</h3>
      {#if scouting.comparisons.length > 0}
        <ul>
          {#each scouting.comparisons as comparison (comparison.face.playerId + comparison.seasonLabel)}
            <li class="hl-comparison">
              {#if manifest}
                <PlayerFace
                  player={comparison.face}
                  {manifest}
                  size="md"
                  fallbackInitials={initialsOf(comparison.displayName)}
                />
              {:else}
                <span class="hl-comparison-fallback" aria-hidden="true"
                  >{initialsOf(comparison.displayName)}</span
                >
              {/if}
              <span class="hl-comparison-copy">
                <span class="hl-comparison-name">{comparison.displayName}</span>
                <span class="hl-comparison-meta">
                  {comparison.seasonLabel}
                  {#if comparison.archetypeLabel}
                    · {comparison.archetypeLabel}
                  {/if}
                </span>
                <span class="hl-comparison-note">{comparison.note}</span>
              </span>
            </li>
          {/each}
        </ul>
      {:else}
        <p class="hl-scout-empty">Comparisons appear once the build has a shape.</p>
      {/if}
    </section>

    {#if scouting.outlook}
      <section class="hl-outlook" aria-label="Projection and outlook">
        <h3>Projection and outlook</h3>
        <p>{scouting.outlook}</p>
      </section>
    {/if}

    {#if scouting.updatedLabel}
      <p class="hl-scout-updated">{scouting.updatedLabel}</p>
    {/if}
  {/if}
</section>

<style>
  .hl-scout {
    display: grid;
    gap: 1rem;
    align-content: start;
    padding: 1rem;
    border: 1px solid var(--hl-line);
    border-radius: 0.9rem;
    background:
      linear-gradient(160deg, color-mix(in srgb, var(--hl-blue) 8%, transparent), transparent 38%),
      var(--hl-panel);
  }

  .hl-scout[data-status='unavailable'] {
    border-color: color-mix(in srgb, var(--hl-negative) 35%, var(--hl-line));
  }

  .hl-scout-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.75rem;
    padding-bottom: 0.85rem;
    border-bottom: 1px solid var(--hl-line);
  }

  .hl-scout-title {
    display: grid;
    gap: 0.2rem;
    min-width: 0;
  }

  .hl-kicker {
    color: var(--hl-focus);
    font-family: var(--font-mono);
    font-size: 0.58rem;
    letter-spacing: 0.12em;
    text-transform: uppercase;
  }

  .hl-scout-title h2 {
    margin: 0;
    font-family: var(--font-display);
    font-size: 1.25rem;
    font-weight: 800;
    letter-spacing: 0.01em;
    line-height: 1.05;
    text-transform: uppercase;
  }

  .hl-scout-message {
    display: grid;
    gap: 0.6rem;
    padding: 0.75rem;
    border: 1px solid color-mix(in srgb, var(--hl-focus) 30%, var(--hl-line));
    border-radius: 0.65rem;
    background: color-mix(in srgb, var(--hl-blue) 10%, transparent);
    color: var(--hl-paper);
    font-size: 0.75rem;
    line-height: 1.45;
  }

  .hl-scout-message p {
    margin: 0;
  }

  .hl-scout-path {
    display: grid;
    gap: 0.35rem;
    padding: 0.7rem;
    border: 1px solid color-mix(in srgb, var(--hl-gold) 30%, var(--hl-line));
    border-radius: 0.65rem;
    background: color-mix(in srgb, var(--hl-gold) 5%, transparent);
  }

  .hl-scout-path-head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.25rem 0.5rem;
  }

  .hl-scout-path-head strong {
    color: var(--hl-paper);
    font-family: var(--font-display);
    font-size: 1.05rem;
    font-weight: 900;
    line-height: 1.05;
    text-transform: uppercase;
  }

  .hl-scout-path-evidence {
    color: var(--hl-gold);
    font-family: var(--font-mono);
    font-size: 0.52rem;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .hl-scout-path-note {
    margin: 0;
    color: var(--hl-muted);
    font-size: 0.68rem;
    line-height: 1.45;
  }

  .hl-scout-path-facts {
    display: grid;
    gap: 0.22rem;
    margin: 0.15rem 0 0;
    padding-top: 0.4rem;
    border-top: 1px solid var(--hl-line);
  }

  .hl-scout-path-facts > div {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.4rem;
  }

  .hl-scout-path-facts dt {
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.52rem;
    letter-spacing: 0.04em;
    line-height: 1.35;
    text-transform: uppercase;
  }

  .hl-scout-path-facts dd {
    margin: 0;
    color: var(--hl-paper);
    font-size: 0.66rem;
    font-weight: 600;
    line-height: 1.3;
    text-align: right;
  }

  .hl-scout-pre-draft {
    display: grid;
    gap: 0.55rem;
    padding: 0.7rem;
    border: 1px solid color-mix(in srgb, var(--hl-focus) 28%, var(--hl-line));
    border-radius: 0.65rem;
    background: color-mix(in srgb, var(--hl-blue) 6%, transparent);
  }

  .hl-scout-priority,
  .hl-scout-showcase {
    display: grid;
    gap: 0.2rem;
  }

  .hl-scout-priority strong,
  .hl-scout-showcase-head strong {
    color: var(--hl-paper);
    font-family: var(--font-display);
    font-size: 0.95rem;
    font-weight: 900;
    line-height: 1.05;
    text-transform: uppercase;
  }

  .hl-scout-priority p,
  .hl-scout-showcase p {
    margin: 0;
    color: var(--hl-muted);
    font-size: 0.68rem;
    line-height: 1.45;
  }

  .hl-scout-showcase {
    padding-top: 0.5rem;
    border-top: 1px solid var(--hl-line);
  }

  .hl-scout-showcase-head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.25rem 0.5rem;
  }

  .hl-scout-showcase-facts {
    display: grid;
    gap: 0.2rem;
    margin: 0.1rem 0 0;
  }

  .hl-scout-showcase-facts > div {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.4rem;
  }

  .hl-scout-showcase-facts dt {
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.52rem;
    letter-spacing: 0.04em;
    line-height: 1.35;
    text-transform: uppercase;
  }

  .hl-scout-showcase-facts dd {
    margin: 0;
    color: var(--hl-paper);
    font-size: 0.66rem;
    font-weight: 600;
    line-height: 1.3;
    text-align: right;
  }

  .hl-scout-ranges {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.6rem;
  }

  .hl-scout-range {
    display: grid;
    gap: 0.12rem;
    padding: 0.65rem;
    border: 1px solid var(--hl-line-strong);
    border-radius: 0.65rem;
    background: color-mix(in srgb, var(--hl-navy) 35%, transparent);
  }

  .hl-scout-range-label {
    color: var(--hl-muted);
    font-size: 0.62rem;
    font-weight: 600;
    line-height: 1.3;
  }

  .hl-scout-range strong {
    color: var(--hl-gold);
    font-family: var(--font-display);
    font-size: 1.2rem;
    font-weight: 900;
    letter-spacing: 0.01em;
    line-height: 1.05;
    text-transform: uppercase;
  }

  .hl-scout-range strong.hl-scout-range-empty {
    color: var(--hl-muted);
    font-family: var(--font-sans);
    font-size: 0.74rem;
    font-weight: 600;
    text-transform: none;
  }

  .hl-scout-bar {
    position: relative;
    display: block;
    height: 0.4rem;
    margin-top: 0.3rem;
    overflow: hidden;
    border-radius: 999px;
    background: color-mix(in srgb, var(--hl-navy) 72%, var(--hl-line));
  }

  .hl-scout-bar-fill {
    position: absolute;
    top: 0;
    bottom: 0;
    border-radius: inherit;
    background: linear-gradient(90deg, var(--hl-blue), var(--hl-focus));
  }

  .hl-scout-bar-fill--potential {
    background: linear-gradient(90deg, var(--hl-focus), var(--hl-gold));
  }

  .hl-scout-bar-scale {
    display: flex;
    justify-content: space-between;
    margin-top: 0.15rem;
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.5rem;
    font-variant-numeric: tabular-nums;
  }

  .hl-scout-estimate {
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.53rem;
    letter-spacing: 0.08em;
    line-height: 1.3;
    text-transform: uppercase;
  }

  .hl-scout-lists {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.6rem;
  }

  .hl-scout-list {
    min-width: 0;
    padding: 0.65rem;
    border: 1px solid var(--hl-line);
    border-radius: 0.65rem;
  }

  .hl-scout-list ul {
    display: grid;
    gap: 0.28rem;
    margin: 0.35rem 0 0;
    padding-left: 1rem;
    color: var(--hl-paper);
    font-size: 0.7rem;
    line-height: 1.4;
  }

  .hl-scout-list-title {
    margin: 0;
    font-family: var(--font-mono);
    font-size: 0.58rem;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .hl-scout-list-title--up {
    color: var(--hl-positive);
  }

  .hl-scout-list-title--down {
    color: var(--hl-negative);
  }

  .hl-scout-empty {
    margin: 0.35rem 0 0;
    color: var(--hl-muted);
    font-size: 0.68rem;
    line-height: 1.4;
  }

  .hl-comparisons {
    display: grid;
    gap: 0.5rem;
    padding-top: 0.85rem;
    border-top: 1px solid var(--hl-line);
  }

  .hl-comparisons-title {
    margin: 0;
    color: var(--hl-focus);
    font-family: var(--font-mono);
    font-size: 0.58rem;
    letter-spacing: 0.1em;
    text-transform: uppercase;
  }

  .hl-comparisons ul {
    display: grid;
    gap: 0.55rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .hl-comparison {
    display: flex;
    min-width: 0;
    align-items: flex-start;
    gap: 0.55rem;
  }

  .hl-comparison-fallback {
    display: grid;
    width: 3rem;
    height: 3rem;
    flex: none;
    place-items: center;
    border: 1px solid var(--hl-line-strong);
    border-radius: 0.55rem;
    background: var(--hl-surface-3);
    color: var(--hl-focus);
    font-family: var(--font-display);
    font-size: 0.9rem;
    font-weight: 900;
  }

  .hl-comparison-copy {
    display: grid;
    min-width: 0;
    gap: 0.05rem;
  }

  .hl-comparison-name {
    font-size: 0.76rem;
    font-weight: 700;
    line-height: 1.25;
  }

  .hl-comparison-meta {
    color: var(--hl-focus);
    font-family: var(--font-mono);
    font-size: 0.56rem;
    letter-spacing: 0.02em;
    line-height: 1.3;
  }

  .hl-comparison-note {
    color: var(--hl-muted);
    font-size: 0.65rem;
    line-height: 1.35;
  }

  .hl-outlook {
    padding-top: 0.85rem;
    border-top: 1px solid var(--hl-line);
  }

  .hl-outlook h3 {
    margin: 0;
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.58rem;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .hl-outlook p {
    margin: 0.35rem 0 0;
    color: var(--hl-paper);
    font-size: 0.72rem;
    line-height: 1.5;
  }

  .hl-scout-updated {
    margin: 0;
    color: var(--hl-muted);
    font-size: 0.6rem;
    line-height: 1.4;
  }

  @media (max-width: 900px) {
    .hl-scout {
      padding: 0.9rem;
    }
  }

  @media (max-width: 380px) {
    .hl-scout-ranges,
    .hl-scout-lists {
      grid-template-columns: 1fr;
    }
  }
</style>
