<script lang="ts">
  import { traitChipsOf, type PlayerProfileView } from '#lib/players/player-profile.js';

  let {
    profile,
    limitPerTone = 3,
  }: {
    profile: PlayerProfileView;
    limitPerTone?: number;
  } = $props();

  const chips = $derived(traitChipsOf(profile, limitPerTone));
</script>

{#if chips.length > 0}
  <div class="flex flex-wrap items-start gap-1">
    {#each chips as chip (chip.label)}
      <span
        class="shrink-0 rounded border px-1.5 py-0.5 font-mono text-[11px] leading-tight font-bold tracking-[0.04em] uppercase {chip.tone ===
        'good'
          ? 'border-positive/40 bg-positive/10 text-positive'
          : 'border-negative/45 bg-negative/10 text-negative'}"
      >
        {chip.label}
      </span>
    {/each}
  </div>
{/if}
