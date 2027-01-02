<script lang="ts">
  import type { HTMLAttributes } from 'svelte/elements';
  import { ArrowRight } from '@lucide/svelte';
  import type { ModeAccent } from '../../modes/catalog.ts';
  import { modeAccentVar } from '../../modes/catalog.ts';

  let {
    href = null,
    title,
    description,
    imageSrc = null,
    highlights = [],
    cta,
    progress = null,
    disabled = false,
    selected = false,
    accent = null,
    imagePosition = '50% 40%',
    class: className = '',
    ...rest
  }: {
    href?: string | null;
    title: string;
    description: string;
    imageSrc?: string | null;
    highlights?: readonly string[];
    cta: string;
    progress?: string | null;
    disabled?: boolean;
    selected?: boolean;
    accent?: ModeAccent | null;
    imagePosition?: string;
  } & Omit<HTMLAttributes<HTMLElement>, 'title'> = $props();

  const accentStyle = $derived(accent !== null ? `--mode-accent: ${modeAccentVar(accent)}` : undefined);
</script>

{#snippet body()}
  {#if imageSrc !== null}
    <span class="mode-card-media">
      <img src={imageSrc} alt="" loading="lazy" style="object-position:{imagePosition}" />
    </span>
  {/if}
  <span class="mode-card-body">
    <span class="mode-card-title">{title}</span>
    <span class="mode-card-desc">{description}</span>
    {#if highlights.length > 0}
      <span class="mode-card-highlights">
        {#each highlights as highlight (highlight)}
          <span>{highlight}</span>
        {/each}
      </span>
    {/if}
    {#if progress !== null}
      <span class="mode-card-progress">{progress}</span>
    {/if}
  </span>
  <span class="mode-card-cta">
    <span>{cta}</span>
    <ArrowRight size={16} aria-hidden="true" />
  </span>
{/snippet}

{#if disabled}
  <div {...rest} style={accentStyle} class={['ui-panel mode-card', className]} data-disabled="true" aria-disabled="true">
    {@render body()}
  </div>
{:else if href !== null}
  <a {...rest} {href} style={accentStyle} class={['ui-panel mode-card', className]} data-selected={selected || undefined}>
    {@render body()}
  </a>
{:else}
  <div {...rest} style={accentStyle} class={['ui-panel mode-card', className]} data-selected={selected || undefined}>
    {@render body()}
  </div>
{/if}

<style>
  .mode-card {
    --mode-accent: var(--color-primary);
    display: flex;
    flex-direction: column;
    height: 100%;
    overflow: hidden;
    text-decoration: none;
    color: inherit;
    border-top: 3px solid var(--mode-accent);
    transition:
      border-color 150ms ease,
      background-color 150ms ease;
  }
  a.mode-card:hover {
    background: var(--color-surface-2);
  }
  .mode-card[data-disabled='true'] {
    opacity: 0.55;
  }
  .mode-card-media {
    display: block;
    aspect-ratio: 16 / 8;
    overflow: hidden;
    background: var(--color-surface-2);
    flex-shrink: 0;
  }
  .mode-card-media img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }
  .mode-card-body {
    display: flex;
    flex-direction: column;
    gap: 0.375rem;
    padding: 1rem 1.125rem 0.5rem;
    flex: 1;
  }
  .mode-card-title {
    font-family: var(--font-display);
    font-size: 1.625rem;
    font-weight: 800;
    line-height: 1.05;
    letter-spacing: -0.01em;
    text-transform: uppercase;
  }
  .mode-card-desc {
    font-size: 0.9375rem;
    line-height: 1.5;
    color: var(--color-muted-foreground);
  }
  .mode-card-highlights {
    display: flex;
    flex-wrap: wrap;
    gap: 0.375rem 0.875rem;
    margin-top: 0.375rem;
    font-size: 0.8125rem;
    font-weight: 600;
    color: color-mix(in oklab, var(--mode-accent) 70%, white);
  }
  .mode-card-progress {
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--color-positive);
  }
  .mode-card-cta {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.75rem 1.125rem 1rem;
    font-weight: 700;
    font-size: 0.9375rem;
    color: var(--mode-accent);
  }
</style>
