<script lang="ts">
  import { Dialog } from 'bits-ui';
  import type { HotSeatPlayer, HotSeatState } from '@hoop-rush/data-contracts';
  import DialogShell from '#lib/components/DialogShell.svelte';
  import HotSeatPlayerProfile from './HotSeatPlayerProfile.svelte';
  import { themeVarsForScenario } from './hot-seat-presentation.js';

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

  const scenarioId = $derived(run.header.scenarioId);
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
  contentClass="hs-theme hs-dialog hs-profile-dialog"
  overlayClass="hs-dialog-overlay"
  headerClass="hs-profile-dialog-head"
  closeClass="hs-profile-dialog-close"
>
  {#snippet header()}
    <Dialog.Title class="sr-only">{player?.displayName ?? 'Player profile'}</Dialog.Title>
    <Dialog.Description class="sr-only">
      Overall rating, full attribute ratings, season production, season-by-season development
      history, career outlook, and contract for the selected player.
    </Dialog.Description>
  {/snippet}
  {#if player !== null}
    {#key player.playerId}
      <div
        class="hs-profile-scope hs-enter-fast"
        data-scenario={scenarioId}
        style={themeVarsForScenario(scenarioId)}
      >
        <HotSeatPlayerProfile
          {run}
          {player}
          {patienceValue}
          {starter}
          {tierLabel}
          {tierHighlight}
        />
      </div>
    {/key}
  {/if}
</DialogShell>

<style>
  :global(.ui-dialog-center.hs-profile-dialog) {
    width: min(72rem, calc(100vw - 2rem)) !important;
    max-width: min(72rem, calc(100vw - 2rem)) !important;
    max-height: 92dvh;
    padding: 0 !important;
    overflow-x: hidden;
    overflow-y: auto;
    border-color: color-mix(
      in oklab,
      var(--hs-rim, #007ac1) 34%,
      rgb(243 241 235 / 0.22)
    ) !important;
    border-radius: 0.5rem;
    background: #090c11 !important;
    box-shadow:
      0 42px 110px -32px rgb(0 0 0 / 0.96),
      0 0 0 1px rgb(255 255 255 / 0.04);
  }

  @media (max-width: 640px) {
    :global(.ui-dialog-center.hs-profile-dialog) {
      width: calc(100vw - 0.75rem) !important;
      max-width: calc(100vw - 0.75rem) !important;
      max-height: 94dvh;
      border-radius: 0.4rem;
    }
  }

  :global(.hs-profile-dialog-head) {
    position: sticky;
    top: 0;
    z-index: 20;
    height: 0;
    margin: 0 !important;
    padding: 0;
    justify-content: flex-end !important;
    pointer-events: none;
  }

  :global(.hs-profile-dialog-close.ui-icon-btn) {
    pointer-events: auto;
    width: 2.1rem;
    height: 2.1rem;
    margin: 0.65rem 0.65rem 0 0;
    border: 1px solid rgb(243 241 235 / 0.24);
    border-radius: 999px;
    background: rgb(9 11 15 / 0.84);
    color: var(--hs-ink);
    box-shadow: 0 8px 18px -8px rgb(0 0 0 / 0.85);
    backdrop-filter: blur(8px);
  }

  :global(.hs-profile-dialog-close.ui-icon-btn:hover) {
    border-color: var(--hs-select);
    background: var(--hs-select);
    color: var(--hs-select-ink);
  }

  :global(.hs-profile-dialog-close.ui-icon-btn:focus-visible) {
    outline: 2px solid var(--hs-select);
    outline-offset: 2px;
  }

  .hs-profile-scope {
    min-width: 0;
  }

  /* hs-desktop-scale: desktop scale-up (>=1024px) — larger type, airier rows,
     and bigger player wells. Mobile keeps the compact sizes above. */
  @media (min-width: 1024px) {
    :global(.hs-profile-dialog-close.ui-icon-btn) {
      width: 2.604rem;
      height: 2.604rem;
    }
  }
</style>
