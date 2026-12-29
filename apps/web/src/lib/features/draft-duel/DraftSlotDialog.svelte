<script lang="ts">
  import type { DraftDuelCard, HoopRushManifest } from '@hoop-rush/data-contracts';
  import SlotPickerDialog from '#lib/components/draft/SlotPickerDialog.svelte';

  let {
    card,
    manifest,
    roster,
    legalSlots,
    moving = false,
    moveLabels = {},
    onplace,
    onclose,
  }: {
    card: DraftDuelCard | null;
    manifest: HoopRushManifest | null;
    roster: (DraftDuelCard | null)[];
    legalSlots: number[];
    moving?: boolean;
    moveLabels?: Record<number, string>;
    onplace: (slotIndex: number) => void;
    onclose: () => void;
  } = $props();
</script>

<SlotPickerDialog
  {card}
  {manifest}
  {roster}
  {legalSlots}
  {moving}
  {moveLabels}
  onplaceSlot={onplace}
  {onclose}
/>
