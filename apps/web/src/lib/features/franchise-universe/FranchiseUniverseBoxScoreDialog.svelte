<script lang="ts">
  import type { UniverseState } from '@hoop-rush/data-contracts';
  import DialogShell from '#lib/components/DialogShell.svelte';
  import FranchiseUniverseBoxScore from './FranchiseUniverseBoxScore.svelte';
  import type { UniverseBoxScoreModalPayload } from './universe-box-score.js';

  let {
    run,
    boxModal,
    onClose,
    animate = false,
  }: {
    run: UniverseState;
    boxModal: UniverseBoxScoreModalPayload | null;
    onClose: () => void;
    animate?: boolean;
  } = $props();
</script>

<DialogShell
  open={boxModal !== null}
  onOpenChange={(open) => {
    if (!open) onClose();
  }}
  layout="center"
  size="xl"
  contentClass="hs-dialog hs-theme"
  overlayClass="hs-dialog-overlay"
  closeLabel="Close box score"
>
  {#snippet header()}
    {#if boxModal !== null}
      <div>
        <p class="m-0 text-xs font-semibold text-[var(--hs-muted)]">{boxModal.gameLabel}</p>
        <h3 class="m-0 font-display text-2xl font-extrabold uppercase">
          {boxModal.awayTeam.displayName} @ {boxModal.homeTeam.displayName}
        </h3>
      </div>
    {/if}
  {/snippet}
  {#if boxModal !== null}
    {#if animate}
      {#key `${boxModal.gameLabel}:${boxModal.awayTeam.teamId}@${boxModal.homeTeam.teamId}`}
        <div class="hs-enter-fast min-w-0">
          <FranchiseUniverseBoxScore
            awayTeam={boxModal.awayTeam}
            homeTeam={boxModal.homeTeam}
            awayPoints={boxModal.awayPoints}
            homePoints={boxModal.homePoints}
            overtimePeriods={boxModal.overtimePeriods}
            userTeamId={run.userTeamId}
            seasonKey={run.seasonKey}
            gameLabel={boxModal.gameLabel}
            boxScore={boxModal.boxScore}
          />
        </div>
      {/key}
    {:else}
      <FranchiseUniverseBoxScore
        awayTeam={boxModal.awayTeam}
        homeTeam={boxModal.homeTeam}
        awayPoints={boxModal.awayPoints}
        homePoints={boxModal.homePoints}
        overtimePeriods={boxModal.overtimePeriods}
        userTeamId={run.userTeamId}
        seasonKey={run.seasonKey}
        gameLabel={boxModal.gameLabel}
        boxScore={boxModal.boxScore}
      />
    {/if}
  {/if}
</DialogShell>
