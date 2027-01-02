<script lang="ts">
  import type { Snippet } from 'svelte';

  let {
    title,
    description = null,
    level = 2,
    actions = null,
    class: className = '',
  }: { title: string; description?: string | null; level?: 1 | 2 | 3 | 4; actions?: Snippet | null; class?: string } = $props();

  const titleClass = $derived(
    level === 1 ? 'text-4xl sm:text-5xl' : level === 2 ? 'text-3xl sm:text-4xl' : level === 3 ? 'text-2xl' : 'text-xl',
  );
</script>

<div class={['flex flex-wrap items-end justify-between gap-3', className]}>
  <div class="min-w-0">
    {#if level === 1}
      <h1 class={['font-display font-extrabold tracking-tight uppercase', titleClass]}>{title}</h1>
    {:else if level === 2}
      <h2 class={['font-display font-extrabold tracking-tight uppercase', titleClass]}>{title}</h2>
    {:else if level === 3}
      <h3 class={['font-display font-bold tracking-tight uppercase', titleClass]}>{title}</h3>
    {:else}
      <h4 class={['font-display font-bold tracking-tight uppercase', titleClass]}>{title}</h4>
    {/if}
    {#if description !== null}
      <p class="mt-1.5 max-w-2xl text-[0.9375rem] leading-relaxed text-muted-foreground">{description}</p>
    {/if}
  </div>
  {#if actions !== null}
    <div class="flex flex-wrap items-center gap-2">{@render actions()}</div>
  {/if}
</div>
