<script lang="ts">
  let {
    value,
    size = 'sm',
    layout = 'inline',
    align = 'right',
    variant = 'plain',
    class: className = '',
  }: {
    value: number;
    size?: 'sm' | 'md';
    layout?: 'inline' | 'stacked';
    align?: 'left' | 'right';
    variant?: 'plain' | 'framed';
    class?: string;
  } = $props();

  const numberClass = $derived(size === 'md' ? 'text-xl' : 'text-sm');
  const labelClass = $derived(size === 'md' ? 'text-[11px]' : 'text-[11px]');
</script>

<span
  class={['inline-flex', className]}
  class:flex-col={layout === 'stacked'}
  class:items-end={layout === 'stacked' && align === 'right'}
  class:items-start={layout === 'stacked' && align === 'left'}
  class:leading-none={layout === 'stacked'}
  class:items-baseline={layout === 'inline'}
  class:gap-1={layout === 'inline'}
  class:rounded-md={variant === 'framed'}
  class:border={variant === 'framed'}
  class:border-line-soft={variant === 'framed'}
  class:bg-surface-2={variant === 'framed'}
  class:px-1.5={variant === 'framed'}
  class:py-0.5={variant === 'framed'}
  class:text-right={align === 'right'}
  class:text-left={align === 'left'}
  aria-label={`Overall ${String(value)}`}
>
  {#if layout === 'inline'}
    <span class="font-mono text-[11px] font-bold tabular-nums text-foreground">{value}</span>
    <span class="font-mono text-[11px] font-bold tracking-[0.08em] text-muted-foreground uppercase">
      OVR
    </span>
  {:else}
    <span class="font-display font-extrabold tracking-tight tabular-nums {numberClass}">
      {value}
    </span>
    <span
      class="mt-0.5 font-mono font-bold tracking-[0.08em] text-muted-foreground uppercase {labelClass}"
    >
      OVR
    </span>
  {/if}
</span>
