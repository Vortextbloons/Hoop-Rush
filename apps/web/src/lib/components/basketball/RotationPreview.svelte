<script lang="ts">
  import { ClipboardCheck } from '@lucide/svelte';
  import type { RotationPreviewModel, RotationPreviewRow } from '#lib/ui/player-view.js';
  import Alert from '../ui/Alert.svelte';
  import Badge from '../ui/Badge.svelte';
  import Meter from '../ui/Meter.svelte';
  import PlayerPortrait from './PlayerPortrait.svelte';
  import RatingRing from './RatingRing.svelte';

  let {
    model,
    kicker = 'Game plan preview',
    title = 'What the sim will run',
    description = 'Uses the same minute and starting-five logic as game simulation. Injured or resting starters are auto-replaced, and returning players respect their minutes limits.',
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
      {totalLabel ?? `${model.totalMinutes} min total`}
    </Badge>
  </div>

  {#if description !== ''}
    <p class="preview-description">
      <ClipboardCheck size={13} class="preview-description-icon" aria-hidden="true" />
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
    <div class="preview-row" data-starter={starter ? 'true' : undefined}>
      <span class="preview-avatar">
        <PlayerPortrait
          playerId={row.portraitId ?? row.id}
          descriptor={row.portrait}
          displayName={row.name}
          variant="circle"
        />
      </span>
      <div class="preview-row-text">
        <strong class="preview-row-name">{row.name}</strong>
        <span class="preview-row-meta">
          {starter ? 'Starter' : 'Reserve'}
          <RatingRing overall={row.overall} size="sm" />
          {#if row.injured}· <b class={flagClass('out')}>Out</b>{/if}
          {#if row.resting}· <b class={flagClass('warn')}>Rest</b>{/if}
          {#if (row.returnGamesRemaining ?? 0) > 0}
            · <b class={flagClass('warn')}>Return {row.minutesLimit ?? 0}m</b>
          {/if}
          {#if row.developmentFocus}· <b class={flagClass('gold')}>Focus</b>{/if}
        </span>
        {#if !starter && row.fatigue !== null && row.fatigue !== undefined}
          <span class="preview-fatigue">
            <span class="preview-fatigue-label">Fatigue</span>
            <Meter
              value={row.fatigue}
              min={0}
              max={100}
              size="sm"
              tone={row.fatigue >= 70 ? 'negative' : row.fatigue >= 45 ? 'warning' : 'positive'}
              ariaLabel={`Fatigue for ${row.name}`}
              class="preview-fatigue-meter"
            />
            <span class="preview-fatigue-value">{Math.round(row.fatigue)}</span>
          </span>
        {/if}
      </div>
      <span class="preview-min" data-zero={row.projectedMinutes === 0 ? 'true' : undefined}>
        {row.projectedMinutes}<small>m</small>
      </span>
    </div>
  {/snippet}

  <div class="preview-group" aria-label="Projected starters">
    <p class="preview-kicker">Projected starters</p>
    {#each model.starters as row (row.id)}
      {@render previewRow(row, true)}
    {/each}
  </div>

  {#if model.reserves.length > 0}
    <div class="preview-group" aria-label="Projected reserves">
      <p class="preview-kicker">Reserve rotation</p>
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
    gap: 0.75rem;
    padding: 0.75rem;
    border: 1px solid var(--ui-line, rgb(243 241 235 / 0.11));
    border-top: 2px solid color-mix(in oklab, var(--ui-accent) 82%, #f3f1eb);
    border-radius: var(--ui-radius, 0.375rem);
    background:
      radial-gradient(
        85% 70% at 8% 0%,
        color-mix(in oklab, var(--ui-accent) 14%, transparent) 0%,
        transparent 66%
      ),
      var(--ui-surface-1, #11141a);
    color: var(--ui-ink, #f3f1eb);
    box-shadow: inset 0 1px 0 rgb(243 241 235 / 0.05);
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
    color: var(--ui-muted, #a8b0be);
    font-family: var(--ui-font-body, var(--font-sans));
    font-size: var(--ui-text-label, 0.75rem);
    font-weight: 600;
    line-height: 1.3;
  }

  .preview-head .preview-kicker {
    color: var(--ui-accent-text, var(--ui-accent));
  }

  .preview-title {
    margin: 0;
    color: var(--ui-ink, #f3f1eb);
    font-family: var(--ui-font-display, var(--font-display));
    font-size: 1.6rem;
    font-weight: 800;
    line-height: 1;
    text-transform: uppercase;
  }

  .preview-description {
    display: flex;
    align-items: flex-start;
    gap: 0.375rem;
    margin: 0;
    color: var(--ui-muted, #a8b0be);
    font-size: 0.85rem;
    line-height: 1.4;
  }

  .preview-description-icon {
    margin-top: 0.1rem;
    flex: none;
    color: var(--ui-accent-text, var(--ui-accent));
  }

  .preview-warnings {
    margin: 0;
    padding-left: 1rem;
    display: grid;
    gap: 0.25rem;
    font-size: 0.75rem;
  }

  .preview-group {
    display: grid;
    gap: 0.375rem;
  }

  .preview-row {
    display: flex;
    min-width: 0;
    align-items: center;
    gap: 0.65rem;
    padding: 0.55rem 0.65rem;
    border: 1px solid var(--ui-line-soft, rgb(243 241 235 / 0.065));
    border-radius: 0.35rem;
    background: color-mix(in oklab, var(--ui-surface-well, #080a0e) 55%, transparent);
  }

  .preview-row[data-starter='true'] {
    border-left: 3px solid var(--ui-accent);
    background: color-mix(
      in oklab,
      var(--ui-accent) 7%,
      color-mix(in oklab, var(--ui-surface-well, #080a0e) 62%, transparent)
    );
  }

  .preview-avatar {
    display: block;
    width: 2.5rem;
    height: 2.5rem;
    flex: none;
    overflow: hidden;
    border-radius: 999px;
    background: var(--ui-surface-2, #171b23);
  }

  .preview-row-text {
    display: grid;
    min-width: 0;
    flex: 1;
    gap: 0.125rem;
  }

  .preview-row-name {
    overflow: hidden;
    color: var(--ui-ink, #f3f1eb);
    font-family: var(--ui-font-display, var(--font-display));
    font-size: 1.02rem;
    font-weight: 800;
    line-height: 1.15;
    letter-spacing: 0.01em;
    text-transform: uppercase;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .preview-row-meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem;
    color: var(--ui-muted, #a8b0be);
    font-family: var(--ui-font-mono, var(--font-mono));
    font-size: 0.75rem;
  }

  .preview-row-meta b {
    font-weight: 700;
  }

  :global(.preview-flag-out) {
    color: color-mix(in oklab, var(--ui-bad, #ef4d4d) 45%, white);
  }

  :global(.preview-flag-warn) {
    color: var(--ui-warn, #f0a83a);
  }

  :global(.preview-flag-gold) {
    color: var(--ui-warn, #f0a83a);
  }

  .preview-fatigue {
    display: flex;
    align-items: center;
    gap: 0.375rem;
    margin-top: 0.25rem;
  }

  .preview-fatigue-label,
  .preview-fatigue-value {
    color: var(--ui-muted, #a8b0be);
    font-family: var(--ui-font-mono, var(--font-mono));
    font-size: 0.5625rem;
  }

  .preview-fatigue-meter {
    max-width: 6rem;
  }

  .preview-min {
    flex: none;
    min-width: 2.4rem;
    color: var(--ui-ink, #f3f1eb);
    font-family: var(--ui-font-display, var(--font-display));
    font-size: 1.6rem;
    font-weight: 800;
    line-height: 1;
    text-align: right;
    font-variant-numeric: tabular-nums;
  }

  .preview-min small {
    margin-left: 0.05rem;
    color: var(--ui-muted, #a8b0be);
    font-family: var(--ui-font-body, var(--font-sans));
    font-size: 0.7rem;
    font-weight: 600;
  }

  .preview-min[data-zero='true'] {
    color: var(--ui-dim, #818a9a);
  }

  /* Desktop scale-up (>=1024px): one more step up from the chunky base. */
  @media (min-width: 1024px) {
    .preview-row {
      gap: 0.75rem;
      padding: 0.65rem 0.75rem;
    }
    .preview-avatar {
      width: 2.9rem;
      height: 2.9rem;
    }
    .preview-row-name {
      font-size: 1.15rem;
    }
    .preview-min {
      font-size: 1.85rem;
    }
    .preview-min small {
      font-size: 0.8rem;
    }
  }
</style>
