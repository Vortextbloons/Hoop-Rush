<script lang="ts">
  import type { Snippet } from 'svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import type { BadgeTone } from '#lib/components/ui/types.js';
  import './hoop-legacy-theme.css';

  let {
    kicker,
    kickerClass = 'hl-kick hl-kick--sans',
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

  const headingClass = $derived(
    titleClass ??
      (titleVariant === 'md' || titleVariant === 'camp' || titleVariant === 'recovery'
        ? 'hl-title'
        : 'hl-title hl-title--sm'),
  );
</script>

<div class={`hl-head ${roomy ? 'gap-3' : ''} ${headClass}`.trim()}>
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
