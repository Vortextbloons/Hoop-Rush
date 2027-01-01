<script lang="ts">
  import type { UniverseState } from '@hoop-rush/data-contracts';
  import DialogShell from '#lib/components/DialogShell.svelte';
  import SectionHeading from '#lib/components/ui/SectionHeading.svelte';
  import FranchiseUniverseBoxScore from './FranchiseUniverseBoxScore.svelte';
  import type { UniverseBoxScoreModalPayload } from './universe-box-score.js';

  let {
    run,
    boxModal,
    onClose,
    animate = false,
  }: { run: UniverseState; boxModal: UniverseBoxScoreModalPayload | null; onClose: () => void; animate?: boolean } = $props();
</script>

<DialogShell
  open={boxModal !== null}
  onOpenChange={(open) => {
    if (!open) onClose();
  }}
  layout="sheet"
  grabHandle
  size="xl"
  contentClass="hs-dialog hs-theme"
  overlayClass="hs-dialog-overlay"
  closeLabel="Close box score"
>
  {#snippet header()}
    {#if boxModal !== null}
      <SectionHeading
        level={3}
        eyebrow={boxModal.gameLabel}
        eyebrowTone="muted"
        title={`${boxModal.awayTeam.displayName} @ ${boxModal.homeTeam.displayName}`}
      />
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
            coachingNotes={boxModal.coachingNotes ?? []}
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
        coachingNotes={boxModal.coachingNotes ?? []}
      />
    {/if}
  {/if}
</DialogShell>
