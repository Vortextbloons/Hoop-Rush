<script lang="ts">
  import type { UniverseState } from '@hoop-rush/data-contracts';
  import TabPanelHost from '#lib/components/ui/TabPanelHost.svelte';
  import { useUniverseController } from './universe-context.js';
  import FranchiseUniverseCoaching from './FranchiseUniverseCoaching.svelte';
  import FranchiseUniverseLockerRoom from './FranchiseUniverseLockerRoom.svelte';
  import FranchiseUniverseRoster from './FranchiseUniverseRoster.svelte';
  import FranchiseUniverseStaff from './FranchiseUniverseStaff.svelte';
  import type { UniverseTeamSection } from './universe-presentation.js';

  let {
    run,
  }: {
    run: UniverseState;
  } = $props();

  const controller = useUniverseController();
  const section = $derived(controller.teamSection);
  const sectionTabs: readonly { readonly value: UniverseTeamSection; readonly label: string }[] = [
    { value: 'roster', label: 'Roster' },
    { value: 'rotation', label: 'Coaching & War Room' },
    { value: 'locker-room', label: 'Locker Room' },
    { value: 'staff', label: 'Staff & Ops' },
  ];
</script>

<div class="hs-grid-safe grid w-full min-w-0 gap-4">
  <TabPanelHost
    label="Team sections"
    value={section}
    options={sectionTabs}
    onchange={(next) => controller.setTeamSection(next)}
    variant="underline"
    fullWidth
    idPrefix="hs-team"
    tabsClass="hs-team-tabs"
    panelClass="hs-tab-panel min-w-0"
    revealStickyOffset={12}
    revealWideStickyOffset={224}
    revealWideMinWidth={1080}
  >
    {#if section === 'roster'}
      <FranchiseUniverseRoster {run} />
    {:else if section === 'rotation'}
      <FranchiseUniverseCoaching {run} />
    {:else if section === 'staff'}
      <FranchiseUniverseStaff {run} />
    {:else}
      <FranchiseUniverseLockerRoom {run} />
    {/if}
  </TabPanelHost>
</div>

<style>
  :global(.hs-team-tabs) {
    min-width: 0;
    max-width: 100%;
    border-bottom: 1px solid var(--hs-line-soft);
    gap: 0;
  }

  /* One contiguous segmented bar: hairline dividers instead of floating
     gaps, square joins, and a bottom-bar focus ring (no outlined box). */
  :global(.hs-team-tabs .ui-tab) {
    border-radius: 0;
  }

  :global(.hs-team-tabs .ui-tab + .ui-tab) {
    border-left: 1px solid var(--hs-line-soft);
  }

  :global(.hs-team-tabs[data-variant='underline'] .ui-tab::after) {
    inset-inline: 0;
  }

  :global(.hs-team-tabs .ui-tab:focus-visible) {
    outline: none;
    box-shadow: inset 0 -3px 0 var(--hs-select);
  }

  /* Phones: four long labels ("Coaching & War Room" …) as an even 2×2
     grid instead of four squeezed cells with ragged wrap heights. */
  @media (max-width: 639px) {
    :global(.hs-team-tabs.ui-tabs[data-variant='underline']) {
      flex-wrap: wrap;
      overflow-x: visible;
    }
    :global(.hs-team-tabs.ui-tabs[data-variant='underline'] .ui-tab) {
      flex: 1 1 40%;
      padding-inline: 0.4rem;
      font-size: 0.88rem;
      letter-spacing: 0.01em;
    }
    :global(.hs-team-tabs.ui-tabs[data-variant='underline'] .ui-tab:nth-child(3)) {
      border-left: 0;
    }
  }
</style>
