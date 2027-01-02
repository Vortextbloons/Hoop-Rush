<script lang="ts">
  import type { Snippet } from 'svelte';

  let {
    label,
    value = null,
    note = null,
    tone = 'default',
    surface = 'plain',
    class: className = '',
    children,
  }: {
    label: string;
    value?: string | number | null;
    note?: string | null;
    tone?: 'default' | 'positive' | 'negative';
    surface?: 'plain' | 'tile';
    class?: string;
    children?: Snippet;
  } = $props();
</script>

<div class={['ui-stat-tile', className]} data-surface={surface === 'tile' ? 'tile' : undefined}>
  <dt class="ui-stat-label">{label}</dt>
  <dd class="ui-stat-value" data-tone={tone === 'default' ? undefined : tone}>
    {#if children !== undefined}{@render children()}{:else}{value}{/if}
  </dd>
  {#if note !== null}<dd class="ui-stat-note">{note}</dd>{/if}
</div>
