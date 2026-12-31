<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';

  let {
    as = 'div',
    padding = 'md',
    header = null,
    footer = null,
    class: className = '',
    children,
    ...rest
  }: {
    as?: 'div' | 'section' | 'article' | 'li';
    padding?: 'none' | 'sm' | 'md' | 'lg';
    header?: Snippet | null;
    footer?: Snippet | null;
    children?: Snippet;
  } & HTMLAttributes<HTMLElement> = $props();
</script>

<svelte:element
  this={as}
  {...rest}
  class={['ui-card', className]}
  data-padding={padding}
  data-has-footer={footer !== null ? 'true' : undefined}
>
  {#if header !== null}
    <div class="ui-card-header">{@render header()}</div>
  {/if}
  <div class="ui-card-body">
    {@render children?.()}
  </div>
  {#if footer !== null}
    <div class="ui-card-footer">{@render footer()}</div>
  {/if}
</svelte:element>
