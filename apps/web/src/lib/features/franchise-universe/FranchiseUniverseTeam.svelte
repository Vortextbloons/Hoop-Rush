<script lang="ts">
  import type { UniverseState } from '@hoop-rush/data-contracts';
  import TabPanelHost from '#lib/components/ui/TabPanelHost.svelte';
  import { useUniverseController } from './universe-context.js';
  import FranchiseUniverseCoaching from './FranchiseUniverseCoaching.svelte';
  import FranchiseUniverseLockerRoom from './FranchiseUniverseLockerRoom.svelte';
  import FranchiseUniverseRoster from './FranchiseUniverseRoster.svelte';
  import FranchiseUniverseStaff from './FranchiseUniverseStaff.svelte';
  import type { UniverseTeamSection } from './universe-presentation.js';

  let { run, destination = 'roster' }: { run: UniverseState; destination?: 'roster' | 'coaching' } = $props();

  const controller = useUniverseController();
  // Roster destination owns the players and locker room; Coaching owns the
  // rotation/game plan/development workspace and staff. One contextual
  // level under the primary navigation, never both at once.
  const sectionTabs: readonly { readonly value: UniverseTeamSection; readonly label: string }[] =
    destination === 'coaching'
      ? [
          { value: 'rotation', label: 'Coaching' },
          { value: 'staff', label: 'Staff' },
        ]
      : [
          { value: 'roster', label: 'Roster' },
          { value: 'locker-room', label: 'Locker Room' },
        ];
  const section = $derived(
    sectionTabs.some((tab) => tab.value === controller.teamSection) ? controller.teamSection : (sectionTabs[0]?.value ?? 'roster'),
  );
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
     grid instead of four squeezed cells with ragged wrap heights. The
     grid itself lives in universe-primitives.css (it must outrank the
     hub-tab flex rule there); this file owns the hairline joins. */
  @media (max-width: 639px) {
    :global(.hs-team-tabs.ui-tabs[data-variant='underline'] .ui-tab) {
      font-size: 0.88rem;
      letter-spacing: 0.01em;
    }
    :global(.hs-team-tabs.ui-tabs[data-variant='underline'] .ui-tab:nth-child(3)) {
      border-left: 0;
    }
    :global(.hs-team-tabs.ui-tabs[data-variant='underline'] .ui-tab:nth-child(n + 3)) {
      border-top: 1px solid var(--hs-line-soft);
    }
  }
</style>
