<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';
  import type { BadgeTone } from './types.ts';

  let {
    tone = 'neutral',
    class: className = '',
    children,
    ...rest
  }: { tone?: BadgeTone; children?: Snippet } & Omit<HTMLAttributes<HTMLSpanElement>, 'children'> = $props();
</script>

<span {...rest} data-tone={tone} class={['ui-badge', className]}>
  {@render children?.()}
</span>
