<script lang="ts">
  import { onMount } from 'svelte';
  import type { HavocMultiplayerDraftPick } from '@hoop-rush/data-contracts';
  import { faceEntryFor, loadSharedArt, type SharedArt } from '#lib/assets/shared-art.js';
  import { initialsOf } from '#lib/branding.js';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import RarityTierBadge from '#lib/components/RarityTierBadge.svelte';
  import { havocLineupSlotsFromPicks } from '@hoop-rush/application/havoc';
  import { mutationEntriesSummary } from '#lib/features/havoc/havoc-presentation.js';
  import Panel from '#lib/components/ui/Panel.svelte';

  let {
    picks,
    title,
    eyebrow,
    active = false,
    collapsible = false,
    side = '',
    emptyLabel = 'No picks yet.',
  }: {
    picks: readonly HavocMultiplayerDraftPick[];
    title: string;
    eyebrow: string;
    active?: boolean;
    collapsible?: boolean;
    side?: string;
    emptyLabel?: string;
  } = $props();

  const slots = $derived(havocLineupSlotsFromPicks(picks));
  let sharedArt = $state.raw<SharedArt | null>(null);
  onMount(() => {
    let active = true;
    void loadSharedArt()
      .then((loaded) => {
        if (active) sharedArt = loaded;
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  });
</script>

{#snippet body()}
  {#if slots.length === 0}
    <p class="h-copy hm-rail-empty">{emptyLabel}</p>
  {:else}
    <ul class="hm-rail-list">
      {#each slots as slot (slot.slot)}
        {@const face =
          sharedArt === null
            ? null
            : faceEntryFor(sharedArt, {
                playerId: slot.playerId,
                playerVersionId: slot.playerVersionId,
                displayName: slot.displayName,
                franchiseId: slot.franchiseId,
                seasonKey: slot.seasonKey,
              })}
        <li data-havoc-lineup-slot={slot.slot} data-havoc-lineup-side={side}>
          <span class="hm-rail-art">
            {#if sharedArt !== null && face !== null}
              <PlayerPortrait
                player={face}
                manifest={sharedArt.manifest}
                size="sm"
                fallbackInitials={initialsOf(slot.displayName)}
              />
            {:else}
              <span class="hm-rail-initials" aria-hidden="true">
                {initialsOf(slot.displayName)}
              </span>
            {/if}
          </span>
          <div class="hm-rail-body">
            <div class="hm-rail-meta">
              <span class="hm-rail-slot">{slot.slot}</span><RarityTierBadge
                tier={slot.tier}
                size="sm"
              />
            </div>
            <span class="hm-rail-name">{slot.displayName}</span>
            <span class="hm-rail-mutations">
              {mutationEntriesSummary(slot.mutations)}
            </span>
          </div>
        </li>
      {/each}
    </ul>
  {/if}
{/snippet}

{#if collapsible}
  <details class="ui-panel hm-rail" data-padding="md" data-active={active}>
    <summary>
      <span class="h-eyebrow">{eyebrow}</span>
      <span class="hm-rail-title">{title}</span>
      <span class="hm-rail-count">{picks.length}/5</span>
    </summary>
    {@render body()}
  </details>
{:else}
  <Panel as="section" padding="md" class="hm-rail" data-active={active} aria-label={title}>
    <header class="hm-rail-head">
      <p class="h-eyebrow">{eyebrow}</p>
      <div class="hm-rail-title-row">
        <h2 class="h-subtitle">{title}</h2>
        <span class="hm-rail-count">{picks.length}/5</span>
      </div>
    </header>
    {@render body()}
  </Panel>
{/if}

<style>
  .hm-rail {
    padding: 16px;
  }
  .hm-rail[data-active='true'] {
    border-color: var(--h-gold);
    box-shadow: 0 0 0 1px var(--h-gold) inset;
  }
  .hm-rail-head {
    display: grid;
    gap: 4px;
  }
  .hm-rail-title-row {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px;
  }
  .hm-rail-title-row .h-subtitle {
    font-size: 1.25rem;
  }
  .hm-rail-count {
    font-family: var(--font-mono);
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.1em;
    color: var(--h-muted-soft);
  }
  summary {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: center;
    gap: 8px;
    min-height: 2.75rem;
    padding: 0.5rem 0;
    cursor: pointer;
  }
  .hm-rail-title {
    font-family: var(--font-display);
    font-size: 1.1rem;
    font-weight: 800;
    text-transform: uppercase;
  }
  .hm-rail-list {
    display: grid;
    gap: 8px;
    margin: 12px 0 0;
    padding: 0;
    list-style: none;
  }
  .hm-rail-list li {
    display: grid;
    grid-template-columns: 44px minmax(0, 1fr);
    align-items: center;
    gap: 10px;
    padding: 8px;
    border: 1px solid var(--h-line-soft);
    border-radius: 12px;
    background: var(--h-ink);
  }
  .hm-rail-art {
    display: grid;
    place-items: center;
    width: 44px;
    height: 44px;
  }
  .hm-rail-art :global(.player-face) {
    width: 100%;
    height: 100%;
    background: transparent;
    border-radius: 0;
  }
  .hm-rail-initials {
    font-family: var(--font-display);
    font-size: 0.875rem;
    font-weight: 900;
    opacity: 0.5;
  }
  .hm-rail-body {
    display: grid;
    min-width: 0;
    gap: 1px;
  }
  .hm-rail-slot {
    font-family: var(--font-mono);
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.12em;
    color: var(--h-muted-soft);
  }
  .hm-rail-meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 4px;
  }
  .hm-rail-name {
    overflow: hidden;
    font-family: var(--font-display);
    font-size: 14px;
    font-weight: 800;
    line-height: 1.1;
    overflow-wrap: anywhere;
  }
  .hm-rail-mutations {
    overflow: hidden;
    font-size: 11px;
    line-height: 1.3;
    color: var(--h-muted);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .hm-rail-empty {
    margin-top: 10px;
    font-size: 12px;
  }
</style>
