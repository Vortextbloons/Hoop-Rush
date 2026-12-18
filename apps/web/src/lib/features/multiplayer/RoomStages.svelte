<script lang="ts">
  import { Check } from '@lucide/svelte';

  let {
    labels,
    current,
    class: className = 'room-stages',
    checkSize = 13,
  }: {
    labels: readonly string[];
    current: number;
    class?: string;
    checkSize?: number;
  } = $props();
</script>

<ol class={className} aria-label="Match progress">
  {#each labels as label, i (label)}
    <li
      class:current={i === current}
      class:finished={i < current}
      aria-current={i === current ? 'step' : undefined}
    >
      <span
        >{#if i < current}<Check size={checkSize} aria-hidden="true" />{:else}{i + 1}{/if}</span
      >{label}
    </li>
  {/each}
</ol>
