<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLButtonAttributes } from 'svelte/elements';

  let {
    label,
    class: className = '',
    children,
    ...rest
  }: { label: string; class?: string; children?: Snippet } & Omit<HTMLButtonAttributes, 'children' | 'aria-label'> = $props();
</script>

<button {...rest} type="button" aria-label={label} title={label} class={['ui-dialog-close', className]}>
  {@render children?.()}
</button>
