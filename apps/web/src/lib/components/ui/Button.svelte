<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLButtonAttributes } from 'svelte/elements';
  import type { ButtonSize, ButtonTone } from './types';

  let {
    ref = $bindable(),
    variant = 'action',
    tone = 'default',
    size = 'md',
    type = 'button',
    loading = false,
    disabled = false,
    'aria-busy': ariaBusy = undefined,
    'aria-disabled': ariaDisabled = undefined,
    class: className = '',
    children,
    ...rest
  }: {
    ref?: HTMLButtonElement | undefined;
    variant?: 'action' | 'surface' | 'chip';
    tone?: ButtonTone;
    size?: ButtonSize;
    loading?: boolean;
    'aria-busy'?: HTMLButtonAttributes['aria-busy'];
    'aria-disabled'?: HTMLButtonAttributes['aria-disabled'];
    children?: Snippet;
  } & Omit<HTMLButtonAttributes, 'children' | 'aria-busy' | 'aria-disabled'> = $props();
</script>

<button
  bind:this={ref}
  {...rest}
  {type}
  disabled={disabled || loading}
  aria-busy={loading ? true : ariaBusy}
  aria-disabled={loading ? true : ariaDisabled}
  data-tone={variant === 'action' ? tone : undefined}
  data-size={variant === 'action' ? size : undefined}
  class={[
    variant === 'action' ? 'ui-btn' : variant === 'chip' ? 'ui-chip' : 'ui-surface-action',
    className,
  ]}
>
  {@render children?.()}
</button>
