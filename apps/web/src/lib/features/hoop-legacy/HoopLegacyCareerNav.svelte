<script lang="ts">
  import type {
    HoopLegacyCareerDestination,
    HoopLegacyCareerNavItemView,
  } from './hoop-legacy-view.js';

  let {
    destination,
    items,
    onselect,
  }: {
    readonly destination: HoopLegacyCareerDestination;
    readonly items: readonly HoopLegacyCareerNavItemView[];
    readonly onselect: (destination: HoopLegacyCareerDestination) => void;
  } = $props();
</script>

<nav class="hl-tabs" aria-label="Career sections">
  {#each items as item (item.id)}
    <button
      type="button"
      class="hl-tab"
      aria-current={destination === item.id ? 'page' : undefined}
      onclick={() => onselect(item.id)}
    >
      <span class="hl-tab-label">{item.label}</span>
      <span class="hl-tab-note">{item.note}</span>
    </button>
  {/each}
</nav>
