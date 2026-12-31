<script lang="ts">
  import Button from '#lib/components/ui/Button.svelte';
  import type { HoopRushManifest, PlayersIndexEntry } from '@hoop-rush/data-contracts';
  import type { DraftPresentation } from '#lib/draft-presentation.js';

  let {
    player,
    slots,
    manifest,
    presentation,
    allowDisplacement = true,
    onplace,
    onclose,
  }: {
    player: PlayersIndexEntry | null;
    slots: (PlayersIndexEntry | null)[];
    manifest: HoopRushManifest;
    presentation: DraftPresentation;
    allowDisplacement?: boolean;
    onplace: (player: PlayersIndexEntry, slotIndex: number) => void;
    onclose: () => void;
  } = $props();
</script>

{#if player !== null}
  {#await import('./SlotPickerDialog.svelte')}
    <p role="status" class="px-4 py-3 font-mono text-xs text-muted-foreground">
      Opening lineup picker…
    </p>
  {:then { default: SlotPickerDialog }}
    <SlotPickerDialog
      {player}
      {slots}
      {manifest}
      {presentation}
      {allowDisplacement}
      {onplace}
      {onclose}
    />
  {:catch}
    <p role="alert" class="px-4 py-3 text-sm text-negative">
      The lineup picker failed to load. Check your connection and select the player again.
      <Button variant="surface" class="underline" onclick={onclose}>Dismiss</Button>
    </p>
  {/await}
{/if}
