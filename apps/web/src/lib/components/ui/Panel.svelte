<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';

  let {
    as = 'div',
    padding = 'none',
    variant = 'default',
    class: className = '',
    children,
    ...rest
  }: {
    as?: 'div' | 'section' | 'article' | 'li';
    padding?: 'none' | 'sm' | 'md' | 'lg' | 'xl' | 'roomy' | 'dossier';
    variant?: 'default' | 'dossier';
    children?: Snippet;
  } & HTMLAttributes<HTMLElement> = $props();
</script>

<svelte:element
  this={as}
  {...rest}
  class={['ui-panel', className]}
  data-padding={padding}
  data-variant={variant === 'default' ? undefined : variant}
>
  {@render children?.()}
</svelte:element>
