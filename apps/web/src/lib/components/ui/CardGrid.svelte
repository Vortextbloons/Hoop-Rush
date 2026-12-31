<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';

  let {
    columns = 3,
    mobile = 1,
    gap = 'md',
    class: className = '',
    children,
    ...rest
  }: {
    columns?: 1 | 2 | 3 | 4;
    mobile?: 1 | 2;
    gap?: 'sm' | 'md' | 'lg';
    children?: Snippet;
  } & HTMLAttributes<HTMLDivElement> = $props();
</script>

<div
  {...rest}
  class={['ui-card-grid', className]}
  data-columns={columns}
  data-mobile={mobile}
  data-gap={gap}
>
  {@render children?.()}
</div>
