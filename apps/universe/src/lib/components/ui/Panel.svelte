<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';

  type PanelTag = 'div' | 'section' | 'article' | 'li';

  let {
    as = 'div',
    padding = 'md',
    class: className = '',
    children,
    ...rest
  }: { as?: PanelTag; padding?: 'none' | 'sm' | 'md' | 'lg'; children?: Snippet } & HTMLAttributes<HTMLElement> = $props();
</script>

{#if as === 'section'}
  <section {...rest} data-padding={padding} class={['ui-panel', className]}>{@render children?.()}</section>
{:else if as === 'article'}
  <article {...rest} data-padding={padding} class={['ui-panel', className]}>{@render children?.()}</article>
{:else if as === 'li'}
  <li {...rest} data-padding={padding} class={['ui-panel', className]}>{@render children?.()}</li>
{:else}
  <div {...rest} data-padding={padding} class={['ui-panel', className]}>{@render children?.()}</div>
{/if}
