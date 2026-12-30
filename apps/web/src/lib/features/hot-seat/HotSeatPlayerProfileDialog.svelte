<script lang="ts">
  import { Dialog } from 'bits-ui';
  import type { HotSeatPlayer, HotSeatState } from '@hoop-rush/data-contracts';
  import DialogShell from '#lib/components/DialogShell.svelte';
  import HotSeatPlayerProfile from './HotSeatPlayerProfile.svelte';

  let {
    run,
    player,
    onClose,
    patienceValue = null,
    starter = null,
    tierLabel = null,
    tierHighlight = false,
    zLayer = 'default',
  }: {
    run: HotSeatState;
    player: HotSeatPlayer | null;
    onClose: () => void;
    patienceValue?: number | null;
    starter?: boolean | null;
    tierLabel?: string | null;
    tierHighlight?: boolean;
    /** Use 'top' when opening from inside another dialog (e.g. the team sheet). */
    zLayer?: 'default' | 'top';
  } = $props();
</script>

<DialogShell
  open={player !== null}
  onOpenChange={(open) => {
    if (!open) onClose();
  }}
  size="xl"
  layout="center"
  {zLayer}
  closeLabel={player !== null ? `Close ${player.displayName} profile` : 'Close player profile'}
  contentClass="hs-theme hs-dialog"
>
  {#snippet header()}
    <Dialog.Title class="sr-only">{player?.displayName ?? 'Player profile'}</Dialog.Title>
    <Dialog.Description class="sr-only">
      Overall rating, key attributes, season production, contract, and vitals for the selected
      player.
    </Dialog.Description>
  {/snippet}
  {#if player !== null}
    <div class="mt-2">
      {#key player.playerId}
        <HotSeatPlayerProfile
          {run}
          {player}
          {patienceValue}
          {starter}
          {tierLabel}
          {tierHighlight}
        />
      {/key}
    </div>
  {/if}
</DialogShell>
