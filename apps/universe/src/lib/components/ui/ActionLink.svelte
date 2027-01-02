<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLAnchorAttributes } from 'svelte/elements';
  import type { ButtonSize, ButtonTone } from './types.ts';

  let {
    variant = 'action',
    tone = 'default',
    size = 'md',
    class: className = '',
    children,
    ...rest
  }: { variant?: 'action' | 'chip'; tone?: ButtonTone; size?: ButtonSize; children?: Snippet } & Omit<
    HTMLAnchorAttributes,
    'children'
  > = $props();
</script>

<a
  {...rest}
  data-tone={variant === 'action' ? tone : undefined}
  data-size={variant === 'action' ? size : undefined}
  class={[variant === 'action' ? 'ui-btn' : 'ui-chip', className]}
>
  {@render children?.()}
</a>
