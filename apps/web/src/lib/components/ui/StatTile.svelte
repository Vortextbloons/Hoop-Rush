<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';

  let {
    label,
    labelHidden = false,
    value = null,
    note = null,
    size = 'md',
    tone = 'default',
    surface = 'none',
    variant = 'default',
    valueClass = '',
    class: className = '',
    children,
    ...rest
  }: {
    label: string;
    labelHidden?: boolean;
    value?: string | number | null;
    note?: string | null;
    size?: 'sm' | 'md' | 'lg' | 'xl' | 'roomy' | 'dossier';
    tone?: 'default' | 'muted' | 'primary' | 'accent' | 'negative' | 'positive';
    surface?: 'none' | 'tile';
    variant?: 'default' | 'compact';
    valueClass?: string;
    children?: Snippet;
  } & HTMLAttributes<HTMLDivElement> = $props();
</script>

<div
  {...rest}
  class={['ui-stat', className]}
  data-surface={surface}
  data-variant={variant === 'default' ? undefined : variant}
>
  <dt class={['ui-micro', labelHidden && 'sr-only']}>{label}</dt>
  <dd class={['ui-stat-value', valueClass]} data-size={size} data-tone={tone}>
    {#if children !== undefined}
      {@render children()}
    {:else}
      {value}
    {/if}
  </dd>
  {#if note !== null}
    <dd class="ui-stat-note">{note}</dd>
  {/if}
</div>
