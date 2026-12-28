<script lang="ts">
  import { CalendarDays, House, Trophy, UserRound } from '@lucide/svelte';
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

  const icons = {
    home: House,
    player: UserRound,
    season: CalendarDays,
    playoffs: Trophy,
  } satisfies Record<HoopLegacyCareerDestination, typeof House>;
</script>

<nav class="hl-tabs" aria-label="Career sections">
  {#each items as item (item.id)}
    {@const Icon = icons[item.id]}
    <button
      type="button"
      class="hl-tab"
      aria-current={destination === item.id ? 'page' : undefined}
      onclick={() => onselect(item.id)}
    >
      <span class="hl-tab-icon" aria-hidden="true"><Icon size={18} /></span>
      <span class="grid min-w-0">
        <span class="hl-tab-label">{item.label}</span>
        <span class="hl-tab-note">{item.note}</span>
      </span>
    </button>
  {/each}
</nav>
