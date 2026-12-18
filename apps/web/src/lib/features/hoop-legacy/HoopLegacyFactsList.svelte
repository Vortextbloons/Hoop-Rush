<script lang="ts">
  let {
    items,
    variant,
  }: {
    readonly items: readonly { readonly label: string; readonly value: string }[];
    readonly variant: 'readout' | 'audition' | 'rail' | 'summary';
  } = $props();

  const rowLayout = $derived(variant === 'rail' || variant === 'summary');
</script>

<dl class={`hl-facts${rowLayout ? ' hl-facts--rows' : ''} ${variant === 'audition' ? 'mt-3' : ''}`}>
  {#each items as item (item.label)}
    <div>
      <dt>{item.label}</dt>
      <dd>{item.value}</dd>
    </div>
  {/each}
</dl>
