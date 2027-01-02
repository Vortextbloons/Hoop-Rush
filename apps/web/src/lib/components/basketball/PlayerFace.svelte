<script lang="ts">
  import type { PeakPlayerSeason } from '@hoop-rush/data-contracts';
  import { faceEntryFor } from '#lib/assets/shared-art.js';
  import { useSharedArt } from '#lib/assets/use-shared-art.svelte.js';
  import { initialsOf } from '#lib/branding.js';
  import PlayerPortrait from './PlayerPortrait.svelte';
  import { type PlayerFaceSize } from '../player-face-size.js';
  import type { PlayerFaceLookupQuery } from '#lib/assets/player-face-lookup.js';

  let {
    query,
    size = 'md',
    fallbackClass = '',
  }: {
    query: PlayerFaceLookupQuery & { readonly playerExternalId?: string | null; readonly altIds?: PeakPlayerSeason['altIds'] | null };
    size?: PlayerFaceSize;
    fallbackClass?: string;
  } = $props();

  const sharedArtLoader = useSharedArt();
  const sharedArt = $derived(sharedArtLoader.current);
  const face = $derived(sharedArt === null ? null : faceEntryFor(sharedArt, query));
</script>

{#if sharedArt !== null && face !== null}
  <PlayerPortrait player={face} manifest={sharedArt.manifest} {size} fallbackInitials={initialsOf(query.displayName)} />
{:else}
  <span class={fallbackClass} aria-hidden="true">{initialsOf(query.displayName)}</span>
{/if}
