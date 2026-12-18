<script lang="ts">
  import type { Snippet } from 'svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import type { BadgeTone } from '#lib/components/ui/types.js';
  import './hoop-legacy-theme.css';

  let {
    kicker,
    kickerClass = 'hl-kicker hl-kicker--sans',
    title,
    level = 3,
    titleVariant = 'md',
    titleClass = undefined,
    roomy = false,
    headClass = '',
    focusable = false,
    heading = $bindable(),
    badgeTone = undefined,
    badgeLabel = undefined,
    trailing = undefined,
    children = undefined,
  }: {
    readonly kicker: string;
    readonly kickerClass?: string;
    readonly title: string;
    readonly level?: 2 | 3 | 4;
    readonly titleVariant?: 'md' | 'sm' | 'sm800' | 'h4' | 'camp' | 'recovery';
    readonly titleClass?: string;
    readonly roomy?: boolean;
    readonly headClass?: string;
    readonly focusable?: boolean;
    readonly heading?: HTMLHeadingElement;
    readonly badgeTone?: BadgeTone;
    readonly badgeLabel?: string;
    readonly trailing?: Snippet;
    readonly children?: Snippet;
  } = $props();

  const headingClass = $derived(titleClass ?? `hl-panel-title--${titleVariant}`);
</script>

<div class={`hl-panel-head${roomy ? ' hl-panel-head--roomy' : ''} ${headClass}`.trim()}>
  <div>
    <p class={kickerClass}>{kicker}</p>
    {#if level === 2}
      <h2 class={headingClass} {...focusable ? { tabindex: -1 } : {}} bind:this={heading}>
        {title}
      </h2>
    {:else if level === 4}
      <h4 class={headingClass} {...focusable ? { tabindex: -1 } : {}} bind:this={heading}>
        {title}
      </h4>
    {:else}
      <h3 class={headingClass} {...focusable ? { tabindex: -1 } : {}} bind:this={heading}>
        {title}
      </h3>
    {/if}
    {@render children?.()}
  </div>
  {#if trailing !== undefined}
    {@render trailing()}
  {:else if badgeLabel !== undefined}
    <Badge tone={badgeTone}>{badgeLabel}</Badge>
  {/if}
</div>

<style>
  .hl-panel-title--md,
  .hl-panel-title--sm,
  .hl-panel-title--sm800,
  .hl-panel-title--h4,
  .hl-panel-title--camp,
  .hl-panel-title--recovery {
    color: var(--hl-paper);
    font-family: var(--font-display);
    text-transform: uppercase;
  }

  .hl-panel-title--md {
    margin: 0.2rem 0 0;
    font-size: 1.5rem;
    font-weight: 800;
    line-height: 1;
  }

  .hl-panel-title--sm {
    margin: 0.15rem 0 0;
    font-size: 1.35rem;
    font-weight: 900;
    letter-spacing: -0.01em;
    line-height: 1;
  }

  .hl-panel-title--sm800 {
    margin: 0.2rem 0 0;
    font-size: 1.35rem;
    font-weight: 800;
    line-height: 1;
  }

  .hl-panel-title--h4 {
    margin: 0.15rem 0 0;
    font-size: 1.3rem;
    font-weight: 800;
    line-height: 1;
  }

  .hl-panel-title--camp {
    margin: 0.2rem 0 0;
    font-size: clamp(1.6rem, 3.2vw, 2.2rem);
    font-weight: 900;
    letter-spacing: -0.01em;
    line-height: 0.98;
  }

  .hl-panel-title--recovery {
    margin: 0.2rem 0 0;
    font-size: clamp(1.5rem, 3vw, 2rem);
    font-weight: 900;
    line-height: 1;
    overflow-wrap: anywhere;
  }

  .hl-panel-head--recovery :global(p) {
    max-width: 58ch;
    margin: 0.4rem 0 0;
    color: var(--hl-muted);
    font-size: 0.82rem;
    line-height: 1.5;
  }
</style>
