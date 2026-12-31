<script lang="ts">
  import type { HotSeatState } from '@hoop-rush/data-contracts';
  import TabPanelHost from '#lib/components/ui/TabPanelHost.svelte';
  import { useHotSeatController } from './hot-seat-context.js';
  import HotSeatCoaching from './HotSeatCoaching.svelte';
  import HotSeatLockerRoom from './HotSeatLockerRoom.svelte';
  import HotSeatRoster from './HotSeatRoster.svelte';
  import HotSeatStaff from './HotSeatStaff.svelte';
  import type { HotSeatTeamSection } from './hot-seat-presentation.js';

  let {
    run,
  }: {
    run: HotSeatState;
  } = $props();

  const controller = useHotSeatController();
  const section = $derived(controller.teamSection);
  const sectionTabs: readonly { readonly value: HotSeatTeamSection; readonly label: string }[] = [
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
      <HotSeatRoster {run} />
    {:else if section === 'rotation'}
      <HotSeatCoaching {run} />
    {:else if section === 'staff'}
      <HotSeatStaff {run} />
    {:else}
      <HotSeatLockerRoom {run} />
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

  @media (max-width: 520px) {
    :global(.hs-team-tabs) :global(.ui-tab) {
      padding-inline: 0.3rem;
      font-size: 0.86rem;
      letter-spacing: 0.01em;
    }
  }
</style>
