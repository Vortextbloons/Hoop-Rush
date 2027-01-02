<script lang="ts">
  import type { HTMLAttributes } from 'svelte/elements';

  let {
    title = 'Loading',
    message = null,
    variant = 'skeleton',
    lines = 3,
    class: className = '',
    ...rest
  }: { title?: string; message?: string | null; variant?: 'text' | 'skeleton'; lines?: number; class?: string } & Omit<
    HTMLAttributes<HTMLDivElement>,
    'title'
  > = $props();
</script>

<div {...rest} role="status" aria-live="polite" class={['ui-empty', className]} data-kind="loading">
  <p class="ui-empty-title">{title}</p>
  {#if message !== null}<p class="ui-empty-text">{message}</p>{/if}
  {#if variant === 'skeleton'}
    <div class="mt-3 flex w-full max-w-md flex-col gap-2" aria-hidden="true">
      {#each { length: lines } as _, i (i)}
        <div class="ui-skeleton-line" style="width: {96 - i * 18}%"></div>
      {/each}
    </div>
  {:else}
    <div class="ui-loading-bar mt-2" aria-hidden="true"></div>
  {/if}
</div>
