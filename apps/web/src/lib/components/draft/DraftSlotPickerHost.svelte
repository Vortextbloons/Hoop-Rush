<script lang="ts">
  import type { HoopRushManifest, PlayersIndexEntry } from '@hoop-rush/data-contracts';
  import type { DraftPresentation } from '#lib/draft-presentation.js';
  import { loadSlotPickerDialog } from '#lib/draft-setup.svelte.js';

  let {
    player,
    slots,
    manifest,
    presentation,
    onplace,
    onclose,
  }: {
    player: PlayersIndexEntry | null;
    slots: (PlayersIndexEntry | null)[];
    manifest: HoopRushManifest;
    presentation: DraftPresentation;
    onplace: (player: PlayersIndexEntry, slotIndex: number) => void;
    onclose: () => void;
  } = $props();
</script>

{#if player !== null}
  {#await loadSlotPickerDialog() then { default: SlotPickerDialog }}
    <p class="px-4 py-3 font-mono text-xs text-muted-foreground">Opening lineup picker…</p>
    <SlotPickerDialog
      {player}
      {slots}
      {manifest}
      {presentation}
      allowDisplacement
      {onplace}
      {onclose}
    />
  {/await}
{/if}
