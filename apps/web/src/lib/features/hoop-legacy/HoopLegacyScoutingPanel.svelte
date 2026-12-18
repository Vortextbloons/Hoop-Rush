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
  import { initialsOf } from '#lib/branding.js';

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
</script>

{#snippet rangeBar(
  bar: { left: string; width: string },
  scale: readonly [string, string],
  potential: boolean,
)}
  <span
    class="relative mt-2 block h-2 overflow-hidden rounded-full bg-[var(--hl-surface-3)]"
    aria-hidden="true"
  >
    <span
      class="absolute top-0 h-full rounded-full {potential
        ? 'bg-[var(--hl-gold)]'
        : 'bg-[var(--hl-blue)]'}"
      style:left={bar.left}
      style:width={bar.width}
    ></span>
  </span>
  <span
    class="mt-1 flex justify-between font-mono text-[0.6rem] text-[var(--hl-muted)]"
    aria-hidden="true"><span>{scale[0]}</span><span>{scale[1]}</span></span
  >
{/snippet}

<section
  class="hl-card"
  aria-label="Live scouting report"
  aria-busy={scouting.status === 'pending' ? 'true' : undefined}
  data-status={scouting.status}
>
  <header class="hl-head">
    <div>
      <span class="hl-kick">Live scouting report</span>
      <h2 class="hl-title hl-title--sm">What the league sees</h2>
    </div>
    <Badge tone={badgeTone}>{statusLabel}</Badge>
  </header>

  {#if scouting.status === 'unavailable'}
    <div class="mt-4" role="alert">
      <p>{scouting.message ?? 'Scouting is unavailable for this build.'}</p>
      {#if onRetry}
        <div class="hl-actions">
          <Button tone="secondary" size="sm" onclick={onRetry}>
            <RefreshCw size={14} aria-hidden="true" />
            Refresh scouting
          </Button>
        </div>
      {/if}
    </div>
  {:else}
    {#if scouting.status === 'pending'}
      <p class="hl-note" role="status">
        {scouting.message ?? 'Rechecking the build against the draft board…'}
      </p>
    {/if}

    {#if scouting.path}
      <section class="mt-4 border-t border-[var(--hl-line)] pt-4" aria-label="Starting path">
        <span class="hl-kick">Starting path</span>
        <div class="mt-1 flex flex-wrap items-baseline gap-2">
          <strong class="font-display text-xl uppercase">{scouting.path.label}</strong>
          <span class="hl-est">{scouting.path.evidenceLabel}</span>
        </div>
        <p class="hl-copy">{scouting.path.readinessNote}</p>
        <dl class="hl-facts mt-3">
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
      <section
        class="mt-4 grid gap-4 border-t border-[var(--hl-line)] pt-4"
        aria-label="Pre-draft agent and showcase"
      >
        {#if scouting.agentPriority}
          <div>
            <span class="hl-kick">Agent priority</span>
            <p class="mt-1 font-bold">{scouting.agentPriority.label}</p>
            <p class="hl-note" style="margin-top:0.25rem">{scouting.agentPriority.note}</p>
          </div>
        {/if}
        {#if scouting.showcase}
          <div>
            <div class="flex flex-wrap items-baseline justify-between gap-2">
              <span class="hl-kick">{scouting.showcase.scenarioLabel}</span>
              <strong>
                {scouting.showcase.skipped ? 'Default' : scouting.showcase.choiceLabel}
              </strong>
            </div>
            <p class="hl-note" style="margin-top:0.25rem">{scouting.showcase.note}</p>
            <dl class="hl-facts mt-2">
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

    <div class="mt-4 grid gap-4 border-t border-[var(--hl-line)] pt-4">
      <div>
        <span class="hl-kick">Draft projection</span>
        {#if scouting.draftRange}
          <p class="mt-0.5 font-display text-2xl font-black text-[var(--hl-gold)]">
            {hoopLegacyDraftRangeLabel(scouting.draftRange)}
          </p>
        {:else}
          <p class="mt-0.5 font-display text-2xl font-black">No range yet</p>
        {/if}
        <span class="hl-est">Estimate</span>
        {#if draftBar !== null}
          {@render rangeBar(draftBar, ['Pick 1', '60'], false)}
        {/if}
      </div>
      <div>
        <span class="hl-kick">Potential range</span>
        {#if scouting.potentialRange}
          <p class="mt-0.5 font-display text-2xl font-black text-[var(--hl-gold)]">
            {hoopLegacyScoutRangeLabel(scouting.potentialRange)}
          </p>
        {:else}
          <p class="mt-0.5 font-display text-2xl font-black">No range yet</p>
        {/if}
        <span class="hl-est">Estimate</span>
        {#if potentialBar !== null}
          {@render rangeBar(potentialBar, ['0', '100'], true)}
        {/if}
      </div>
    </div>

    <div class="mt-4 grid gap-4 border-t border-[var(--hl-line)] pt-4 sm:grid-cols-2">
      <section aria-label="Strengths">
        <h3 class="font-display text-base font-extrabold uppercase text-[var(--hl-positive)]">
          Strengths
        </h3>
        {#if scouting.strengths.length > 0}
          <ul class="mt-2 grid list-none gap-1.5 p-0 text-sm">
            {#each scouting.strengths as strength (strength)}
              <li>{strength}</li>
            {/each}
          </ul>
        {:else}
          <p class="hl-note">No strengths reported yet.</p>
        {/if}
      </section>

      <section aria-label="Weaknesses">
        <h3 class="font-display text-base font-extrabold uppercase text-[var(--hl-negative)]">
          Weaknesses
        </h3>
        {#if scouting.weaknesses.length > 0}
          <ul class="mt-2 grid list-none gap-1.5 p-0 text-sm">
            {#each scouting.weaknesses as weakness (weakness)}
              <li>{weakness}</li>
            {/each}
          </ul>
        {:else}
          <p class="hl-note">No weaknesses reported.</p>
        {/if}
      </section>
    </div>

    <section class="mt-4 border-t border-[var(--hl-line)] pt-4" aria-label="Player comparisons">
      <h3 class="font-display text-base font-extrabold uppercase">Shades of</h3>
      {#if scouting.comparisons.length > 0}
        <ul class="hl-list mt-2">
          {#each scouting.comparisons as comparison (comparison.face.playerId + comparison.seasonLabel)}
            <li class="hl-row">
              {#if manifest}
                <PlayerFace
                  player={comparison.face}
                  {manifest}
                  size="md"
                  fallbackInitials={initialsOf(comparison.displayName)}
                />
              {:else}
                <span class="hl-face-fb h-12 w-12" aria-hidden="true"
                  >{initialsOf(comparison.displayName)}</span
                >
              {/if}
              <span class="grid min-w-0 gap-0.5">
                <span class="font-bold">{comparison.displayName}</span>
                <span class="hl-muted text-sm">
                  {comparison.seasonLabel}
                  {#if comparison.archetypeLabel}
                    · {comparison.archetypeLabel}
                  {/if}
                </span>
                <span class="hl-muted text-sm italic">{comparison.note}</span>
              </span>
            </li>
          {/each}
        </ul>
      {:else}
        <p class="hl-note">Comparisons appear once the build has a shape.</p>
      {/if}
    </section>

    {#if scouting.outlook}
      <section
        class="mt-4 border-t border-[var(--hl-line)] pt-4"
        aria-label="Projection and outlook"
      >
        <h3 class="font-display text-base font-extrabold uppercase">Projection and outlook</h3>
        <p class="hl-copy">{scouting.outlook}</p>
      </section>
    {/if}

    {#if scouting.updatedLabel}
      <p class="hl-note">{scouting.updatedLabel}</p>
    {/if}
  {/if}
</section>
