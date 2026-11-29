<script lang="ts">
  import type { FullCourtDraftState } from '@hoop-rush/data-contracts';
  import type { FullCourtCatalogIndex } from '@hoop-rush/engine';
  import PlayerProfileDialog from '#lib/components/PlayerProfileDialog.svelte';
  import type { ProfileTab } from '#lib/components/PlayerProfileSheet.svelte';
  import type { PlayerProfileStats } from '#lib/players/player-profile.js';
  import type { FullCourtArt } from './full-court-art.ts';
  import FullCourtScoutReport from './FullCourtScoutReport.svelte';
  import {
    fullCourtPlayerById,
    fullCourtScoutProfile,
    fullCourtScoutingOwned,
  } from './full-court-scout-profile.ts';

  let {
    draft = null,
    index,
    playerId,
    playerVersionId = null,
    ownRosterPlayer = false,
    stats = null,
    art = null,
    onOpenChange,
  }: {
    draft?: FullCourtDraftState | null;
    index: FullCourtCatalogIndex;
    playerId: string | null;
    playerVersionId?: string | null;
    ownRosterPlayer?: boolean;
    stats?: PlayerProfileStats | null;
    art?: FullCourtArt | null;
    onOpenChange: (open: boolean) => void;
  } = $props();

  let tab = $state<ProfileTab>('details');

  const player = $derived(
    playerId === null ? null : fullCourtPlayerById(index, playerId, playerVersionId),
  );
  const scoutingOwned = $derived(draft !== null && fullCourtScoutingOwned(draft));
  const scout = $derived.by(() => {
    if (player === null) return null;
    return {
      ...fullCourtScoutProfile(index, player, art?.manifest ?? null, stats),
      face: art?.faceFor(player) ?? null,
    };
  });
  const tabs = $derived<ProfileTab[]>([
    'details',
    ...(stats === null ? [] : (['production'] as const)),
    ...(scoutingOwned || (ownRosterPlayer && draft?.stage === 'complete')
      ? (['tendencies', 'ratings', 'scouting'] as const)
      : []),
  ]);

  $effect(() => {
    if (playerId === null) tab = 'details';
  });
</script>

{#if scout !== null}
  <PlayerProfileDialog
    profile={scout.profile}
    face={scout.face}
    manifest={art?.manifest ?? null}
    {tabs}
    bind:tab
    open={playerId !== null}
    {onOpenChange}
  >
    {#snippet scouting()}
      <FullCourtScoutReport report={scout.report} />
    {/snippet}
  </PlayerProfileDialog>
{/if}
