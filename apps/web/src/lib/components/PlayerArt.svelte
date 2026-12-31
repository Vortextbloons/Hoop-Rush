<script lang="ts">
  import { onMount } from 'svelte';
  import type { HoopRushManifest } from '@hoop-rush/data-contracts';
  import {
    playerFaces,
    resolvePlayerFace,
    type PlayerFaceIndex,
  } from '#lib/assets/player-face-lookup.js';
  import { getManifest } from '#lib/data.js';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import { initialsOf } from '#lib/branding.js';

  let {
    playerId,
    playerVersionId,
    displayName,
    franchiseId,
    seasonKey,
    large = false,
    compact = false,
    fill = false,
  }: {
    playerId?: string;
    playerVersionId?: string | null;
    displayName: string;
    franchiseId?: string | null;
    seasonKey?: string | null;
    large?: boolean;
    compact?: boolean;
    fill?: boolean;
  } = $props();
  let manifest = $state.raw<HoopRushManifest | null>(null);
  let faceIndex = $state.raw<PlayerFaceIndex | null>(null);
  const player = $derived(
    faceIndex
      ? resolvePlayerFace(
          faceIndex,
          { playerId, playerVersionId, displayName, franchiseId, seasonKey },
          { fallbackToDisplayName: true },
        )
      : null,
  );
  const team = $derived(
    manifest?.modernFranchiseSlots.find(
      (slot) => slot.franchiseId === (franchiseId ?? player?.franchiseId),
    ),
  );
  onMount(() => {
    let mounted = true;
    void Promise.allSettled([getManifest(), playerFaces.load()]).then(([branding, players]) => {
      if (!mounted) return;
      if (branding.status === 'fulfilled') manifest = branding.value;
      if (players.status === 'fulfilled') faceIndex = players.value;
    });
    return () => {
      mounted = false;
    };
  });
</script>

<div
  class="h-player-art"
  class:large
  class:compact
  class:fill
  data-player-version={playerVersionId}
>
  {#if manifest && player}
    <PlayerPortrait
      {manifest}
      {player}
      size={fill ? 'fill' : compact ? 'sm' : 'xl'}
      fallbackInitials={initialsOf(displayName)}
    />
  {:else}
    <span class="h-initials" aria-hidden="true">{initialsOf(displayName)}</span>
  {/if}
  {#if manifest && team && !compact && !fill}
    <span class="h-team-crest">
      <TeamLogo
        {manifest}
        franchiseId={team.franchiseId}
        teamExternalId={team.teamExternalId}
        alt={team.displayName}
        className="h-5 w-5"
      />
    </span>
  {/if}
</div>

<style>
  .h-player-art {
    position: relative;
    display: grid;
    place-items: center;
    width: 88px;
    height: 88px;
    flex-shrink: 0;
  }
  .h-player-art :global(> div) {
    width: 100%;
    height: 100%;
    background: transparent;
    border-radius: 0;
  }
  .large {
    width: 100%;
    height: 160px;
  }
  .compact {
    width: 36px;
    height: 36px;
  }
  .fill {
    width: 100%;
    height: 100%;
    overflow: hidden;
    border-radius: 9999px;
  }
  .fill :global(> div) {
    border-radius: 9999px;
  }
  .fill .h-initials {
    font-size: 1.25rem;
    opacity: 0.75;
  }
  .compact .h-initials {
    font-size: 0.875rem;
  }
  .large :global(img) {
    object-fit: contain;
    transform: none;
  }
  .h-initials {
    font-family: var(--font-display);
    font-size: 3rem;
    font-weight: 900;
    opacity: 0.5;
  }
  .h-team-crest {
    position: absolute;
    right: 0;
    bottom: 0;
    padding: 3px;
    background: var(--color-foreground);
    border-radius: 7px;
  }
  .large .h-team-crest {
    right: 16px;
    bottom: 12px;
  }
</style>
