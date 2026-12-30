<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';
  import Panel from '#lib/components/ui/Panel.svelte';

  /**
   * The repeated Hot Seat panel header: glass panel + kicker / heading /
   * description + right-aligned actions (badge, note, or controls). Modes
   * pass plain strings; anything richer goes through the `actions` snippet.
   */
  let {
    eyebrow = null,
    title,
    description = null,
    actions = null,
    class: className = '',
    padding = 'md',
    children = null,
    ...rest
  }: {
    eyebrow?: string | null;
    title: string;
    description?: string | null;
    actions?: Snippet | null;
    padding?: 'sm' | 'md' | 'lg';
    children?: Snippet | null;
  } & Omit<HTMLAttributes<HTMLElement>, 'title' | 'children'> = $props();
</script>

<Panel as="section" {padding} class={className} {...rest}>
  <header class="flex flex-wrap items-start justify-between gap-2">
    <div class="min-w-0">
      {#if eyebrow !== null}
        <p class="hs-kicker">{eyebrow}</p>
      {/if}
      <h3 class="hs-heading m-0 mt-0.5">{title}</h3>
      {#if description !== null}
        <p class="m-0 mt-1 max-w-prose text-xs text-[var(--hs-muted)]">{description}</p>
      {/if}
    </div>
    {#if actions !== null}
      <div class="flex shrink-0 flex-wrap items-center gap-2">
        {@render actions()}
      </div>
    {/if}
  </header>
  {@render children?.()}
</Panel>
