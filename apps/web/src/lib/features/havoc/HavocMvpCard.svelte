<script lang="ts">
  import { onMount } from 'svelte';
  import type { HavocComparison } from '@hoop-rush/data-contracts';
  import { faceEntryFor, loadSharedArt, type SharedArt } from '#lib/assets/shared-art.js';
  import { initialsOf } from '#lib/branding.js';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import { havocMvpFormulaLabel } from './havoc-presentation';
  import MvpCard from '#lib/components/screens/MvpCard.svelte';
  import Disclosure from '#lib/components/ui/Disclosure.svelte';
  import StatGrid from '#lib/components/ui/StatGrid.svelte';
  import StatTile from '#lib/components/ui/StatTile.svelte';

  let { comparison }: { comparison: HavocComparison } = $props();
  const mvp = $derived(comparison.mvp);
  const formula = $derived(havocMvpFormulaLabel(comparison.mvpIndexWeights));
  let sharedArt = $state.raw<SharedArt | null>(null);
  onMount(() => {
    let active = true;
    // Optional art: if shared art fails, keep the initials/no-photo
    // fallback slots below instead of blocking the card.
    void loadSharedArt()
      .then((loaded) => {
        if (active) sharedArt = loaded;
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  });
  const face = $derived(
    sharedArt === null
      ? null
      : faceEntryFor(sharedArt, {
          playerId: mvp.playerId,
          playerVersionId: mvp.playerVersionId,
          displayName: mvp.displayName,
        }),
  );
</script>

<MvpCard label="Your Havoc MVP" name={mvp.displayName} position={mvp.slot} data-havoc-mvp>
  {#snippet portrait()}
    {#if sharedArt !== null && face !== null}
      <PlayerPortrait
        player={face}
        manifest={sharedArt.manifest}
        size="fill"
        fallbackInitials={initialsOf(mvp.displayName)}
      />
    {:else}
      <span class="havoc-mvp-initials" aria-hidden="true">{initialsOf(mvp.displayName)}</span>
    {/if}
  {/snippet}
</MvpCard>
<Disclosure class="mt-4" summary="How the MVP earned the award">
  <StatGrid columns={3} mobile={2} gap="md">
    <StatTile
      label="Havoc index"
      size="md"
      valueClass="font-mono text-base break-words sm:text-xl"
      value={mvp.havocIndex}
      data-havoc-mvp-havoc-index
    />
    <StatTile
      label="Normal index"
      size="md"
      valueClass="font-mono text-base break-words sm:text-xl"
      value={mvp.normalIndex}
      data-havoc-mvp-normal-index
    />
    <StatTile
      label="Gain"
      size="md"
      valueClass="font-mono text-base break-words sm:text-xl"
      tone={mvp.gain < 0 ? 'negative' : 'primary'}
      value={`${mvp.gain >= 0 ? '+' : ''}${mvp.gain}`}
      data-havoc-mvp-gain
    />
  </StatGrid>
  <p class="mt-3 text-xs leading-relaxed text-muted-foreground">
    Index = {formula}. Each slot's starter, replacement, and clone totals are included; the highest
    gain wins. Ties use the mutated index, then draft order. The index is a transparent award rule,
    not exact causal value.
  </p>
</Disclosure>

<style>
  .havoc-mvp-initials {
    display: grid;
    place-items: center;
    width: 100%;
    height: 100%;
    font-family: var(--font-display);
    font-size: 1.25rem;
    font-weight: 900;
    opacity: 0.75;
  }
</style>
