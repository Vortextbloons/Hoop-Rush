<script lang="ts">
  import { tick } from 'svelte';
  import type { HotSeatState } from '@hoop-rush/data-contracts';
  import Tabs from '#lib/components/ui/Tabs.svelte';
  import HotSeatCoaching from './HotSeatCoaching.svelte';
  import HotSeatLockerRoom from './HotSeatLockerRoom.svelte';
  import HotSeatRoster from './HotSeatRoster.svelte';
  import type { HotSeatController } from './hot-seat-controller.svelte.js';
  import { revealTabPanel } from './hot-seat-motion.js';
  import type { HotSeatTeamSection } from './hot-seat-presentation.js';

  let {
    controller,
    run,
  }: {
    controller: HotSeatController;
    run: HotSeatState;
  } = $props();

  const section = $derived(controller.teamSection);
  const sectionTabs: readonly { readonly value: HotSeatTeamSection; readonly label: string }[] = [
    { value: 'roster', label: 'Roster' },
    { value: 'rotation', label: 'Rotation & Development' },
    { value: 'locker-room', label: 'Locker Room' },
  ];

  let lastSection = controller.teamSection;
  $effect(() => {
    const next = controller.teamSection;
    if (next === lastSection) return;
    lastSection = next;
    void tick().then(() => revealTabPanel(`hs-team-panel-${next}`));
  });
</script>

<div class="hs-grid-safe grid w-full min-w-0 gap-4">
  <div class="hs-team-tabs">
    <Tabs
      label="Team sections"
      value={section}
      onchange={(next) => controller.setTeamSection(next)}
      variant="underline"
      fullWidth
      idPrefix="hs-team"
      options={sectionTabs}
    />
  </div>

  <div
    role="tabpanel"
    id={`hs-team-panel-${section}`}
    aria-labelledby={`hs-team-tab-${section}`}
    class="hs-tab-panel min-w-0"
  >
    {#key section}
      <div class="hs-enter min-w-0">
        {#if section === 'roster'}
          <HotSeatRoster {controller} {run} />
        {:else if section === 'rotation'}
          <HotSeatCoaching {controller} {run} />
        {:else}
          <HotSeatLockerRoom {controller} {run} />
        {/if}
      </div>
    {/key}
  </div>
</div>

<style>
  .hs-team-tabs {
    min-width: 0;
    max-width: 100%;
    border-bottom: 1px solid var(--hs-line-soft);
  }

  @media (max-width: 520px) {
    .hs-team-tabs :global(.ui-tab) {
      padding-inline: 0.45rem;
      font-size: 0.82rem;
    }
  }
</style>
