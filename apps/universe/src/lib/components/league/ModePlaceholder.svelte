<script lang="ts">
  import type { Snippet } from 'svelte';
  import { resolve } from '$app/paths';
  import { staticAsset } from '#lib/asset-url.ts';
  import { resolveDynamicPath } from '#lib/paths.ts';
  import { ArrowLeft } from '@lucide/svelte';
  import type { EditionMode } from '#lib/modes/catalog.ts';
  import { modeAccentVar } from '#lib/modes/catalog.ts';
  import ActionLink from '../ui/ActionLink.svelte';
  import Badge from '../ui/Badge.svelte';
  import EmptyState from '../ui/EmptyState.svelte';
  import Panel from '../ui/Panel.svelte';
  import PageShell from '../ui/PageShell.svelte';
  import StatTile from '../ui/StatTile.svelte';

  let {
    mode,
    statusTitle = 'This mode is being rebuilt for the Universe edition',
    statusMessage = 'The mode shell is in place; its draft, season, and save systems land in the next integration tasks. Your legacy saves are untouched — this edition keeps its own separate storage.',
    children = undefined,
  }: { mode: EditionMode; statusTitle?: string; statusMessage?: string; children?: Snippet | undefined } = $props();

  const accent = $derived(modeAccentVar(mode.accent));
</script>

<PageShell as="section" width="xl" padding="lg" aria-label={`${mode.label} mode`}>
  <ActionLink href={resolve('/')} variant="chip" size="sm" class="mb-5" aria-label="Back to all modes">
    <ArrowLeft size={15} aria-hidden="true" /> All modes
  </ActionLink>

  <div class="mode-hero" style="--mode-accent: {accent}">
    <div class="mode-hero-copy">
      <Badge tone="accent">{mode.primary ? 'Universe edition' : 'Free-build entry'}</Badge>
      <h1 class="font-display mode-hero-title">{mode.label}</h1>
      <p class="mode-hero-desc">{mode.description}</p>
      <ul class="mode-hero-highlights" aria-label={`${mode.label} highlights`}>
        {#each mode.highlights as highlight (highlight)}
          <li>{highlight}</li>
        {/each}
      </ul>
      <div class="flex flex-wrap gap-2.5">
        <ActionLink href={resolveDynamicPath(mode.href)} tone="primary" aria-disabled="true" aria-current="page">
          {mode.cta}
        </ActionLink>
        {#if mode.secondary}
          <ActionLink href={resolveDynamicPath(mode.secondary.href)} tone="secondary">{mode.secondary.label}</ActionLink>
        {/if}
        <ActionLink href={resolve('/saves')} tone="ghost">View saves</ActionLink>
      </div>
    </div>
    <div class="mode-hero-art" aria-hidden="true">
      <img src={staticAsset(mode.heroArtwork)} alt="" fetchpriority="high" decoding="async" />
    </div>
  </div>

  <div class="mt-6 grid gap-4 lg:grid-cols-[minmax(0,1fr)_19rem]">
    <EmptyState title={statusTitle} message={statusMessage}>
      {#snippet actions()}
        <ActionLink href={resolve('/')} tone="secondary" size="sm">Back to all modes</ActionLink>
        <ActionLink href={resolve('/history')} tone="ghost" size="sm">Run history</ActionLink>
      {/snippet}
    </EmptyState>

    <Panel as="section" padding="md" aria-label={`${mode.label} at a glance`}>
      <h2 class="font-display text-xl font-bold tracking-tight uppercase">At a glance</h2>
      <dl class="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 lg:grid-cols-1">
        <StatTile label="Format" value={mode.highlights[0] ?? '—'} />
        <StatTile label="Length" value={mode.highlights[1] ?? '—'} />
        <StatTile label="Stakes" value={mode.highlights[2] ?? '—'} />
      </dl>
      <p class="mt-4 text-sm leading-relaxed text-muted-foreground">
        Saves created here live in the Universe edition's own storage namespace and never touch the legacy edition's saves.
      </p>
    </Panel>
  </div>

  {#if children !== undefined}
    <div class="mt-6">{@render children()}</div>
  {/if}
</PageShell>

<style>
  .mode-hero {
    --mode-accent: var(--color-primary);
    position: relative;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 1.25rem;
    padding: 1.5rem;
    border: 1px solid var(--color-line-soft);
    border-top: 3px solid var(--mode-accent);
    border-radius: var(--ui-panel-radius);
    background:
      radial-gradient(ellipse 60% 90% at 85% 10%, color-mix(in oklab, var(--mode-accent) 16%, transparent), transparent 65%),
      var(--color-surface-1);
    overflow: hidden;
  }
  @media (min-width: 900px) {
    .mode-hero {
      grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr);
      padding: 2rem;
    }
  }
  .mode-hero-copy {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 0.875rem;
    min-width: 0;
  }
  .mode-hero-title {
    font-size: clamp(2.75rem, 8vw, 4.75rem);
    font-weight: 800;
    line-height: 0.95;
    letter-spacing: -0.01em;
    text-transform: uppercase;
  }
  .mode-hero-desc {
    max-width: 34rem;
    font-size: 1.0625rem;
    line-height: 1.55;
    color: var(--color-muted-foreground);
  }
  .mode-hero-highlights {
    display: flex;
    flex-wrap: wrap;
    gap: 0.375rem 1.125rem;
    font-weight: 600;
    font-size: 0.9375rem;
    color: color-mix(in oklab, var(--mode-accent) 72%, white);
  }
  .mode-hero-art {
    min-height: 12rem;
    border-radius: var(--ui-control-radius);
    overflow: hidden;
    background: var(--color-surface-2);
  }
  .mode-hero-art img {
    width: 100%;
    height: 100%;
    min-height: 12rem;
    object-fit: cover;
    object-position: 58% 30%;
    display: block;
  }
</style>
