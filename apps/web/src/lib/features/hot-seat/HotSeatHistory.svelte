<script lang="ts">
  import { tick } from 'svelte';
  import type { HotSeatState } from '@hoop-rush/data-contracts';
  import Tabs from '#lib/components/ui/Tabs.svelte';
  import HotSeatAwards from './HotSeatAwards.svelte';
  import HotSeatLegacy from './HotSeatLegacy.svelte';
  import { revealTabPanel } from './hot-seat-motion.js';
  import { defaultHistorySection, type HistorySection } from './hot-seat-league.ts';

  /**
   * The single History tab: individual awards plus the franchise ledger
   * (archive, honors, moves timeline, and record book inside Legacy).
   * Controlled via `section`/`onSectionChange` when the shell deep-links;
   * uncontrolled (internal state) otherwise.
   */
  let {
    run,
    section: sectionProp = null,
    onSectionChange = null,
  }: {
    run: HotSeatState;
    section?: HistorySection | null;
    onSectionChange?: ((section: HistorySection) => void) | null;
  } = $props();

  let internalSection = $state<HistorySection>(defaultHistorySection(run));
  const section = $derived(sectionProp ?? internalSection);

  let lastSection = section;
  $effect(() => {
    if (section === lastSection) return;
    lastSection = section;
    void tick().then(() => revealTabPanel(`hs-history-panel-${section}`));
  });

  function setSection(next: HistorySection): void {
    internalSection = next;
    onSectionChange?.(next);
  }

  const historyTabOptions = [
    { value: 'awards' as const, label: 'Awards', badge: null },
    { value: 'legacy' as const, label: 'Legacy', badge: null },
  ];
</script>

<div class="hs-grid-safe grid w-full min-w-0 max-w-full gap-4">
  <header class="min-w-0">
    <p class="hs-kicker">Franchise history · {run.seasonKey}</p>
    <h2 class="hs-title m-0 mt-0.5">History</h2>
    <p class="m-0 mt-1 max-w-prose text-sm text-[var(--hs-muted)]">
      Every honor, banner, and front-office move of this era — awards night, archived seasons, the
      transaction timeline, and the record book in one place.
    </p>
  </header>

  <div class="hs-history-tabs">
    <Tabs
      label="History view"
      value={section}
      onchange={setSection}
      variant="underline"
      fullWidth
      idPrefix="hs-history"
      options={historyTabOptions}
    />
  </div>

  <div
    role="tabpanel"
    id={`hs-history-panel-${section}`}
    aria-labelledby={`hs-history-tab-${section}`}
    class="hs-tab-panel min-w-0"
  >
    {#key section}
      <div class="hs-enter min-w-0">
        {#if section === 'awards'}
          <HotSeatAwards {run} />
        {:else}
          <HotSeatLegacy {run} />
        {/if}
      </div>
    {/key}
  </div>
</div>

<style>
  .hs-history-tabs {
    min-width: 0;
    max-width: 100%;
    border-bottom: 1px solid var(--hs-line-soft);
  }

  @media (max-width: 480px) {
    .hs-history-tabs :global(.ui-tab) {
      padding-inline: 0.4rem;
    }
  }
</style>
