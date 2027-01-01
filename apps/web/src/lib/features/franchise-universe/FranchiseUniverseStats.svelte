<script lang="ts">
  import type { UniverseState } from '@hoop-rush/data-contracts';
  import Tabs from '#lib/components/ui/Tabs.svelte';
  import FranchiseUniverseAwards from './FranchiseUniverseAwards.svelte';
  import FranchiseUniverseLeaders from './FranchiseUniverseLeaders.svelte';
  import FranchiseUniverseRecordBook from './FranchiseUniverseRecordBook.svelte';
  import FranchiseUniverseRecordWatch from './FranchiseUniverseRecordWatch.svelte';
  import { useUniverseController } from './universe-context.js';

  /**
   * The single Stats destination: current leaders, the unified record book,
   * and award races. Records live here only — Legacy no longer carries a
   * second record book.
   */
  let { run }: { run: UniverseState } = $props();

  const controller = useUniverseController();
  let section = $state<'leaders' | 'records' | 'awards'>('leaders');
  let recordCategory = $state<string | null>(null);

  // Deep links (Record Watch chases) land directly on the Record Book,
  // optionally highlighting one category board.
  $effect(() => {
    const request = controller.consumeStatsSectionRequest();
    if (request !== null) {
      if (request.section === 'records' || request.section === 'leaders' || request.section === 'awards') {
        section = request.section;
      }
      recordCategory = request.category;
    }
  });
</script>

<div class="hs-grid-safe grid w-full min-w-0 max-w-full gap-4">
  <header class="min-w-0">
    <p class="hs-kicker">League performance · {run.seasonKey}</p>
    <h2 class="hs-title m-0 mt-0.5">Stats</h2>
  </header>

  <FranchiseUniverseRecordWatch {run} />

  <div class="hs-stats-tabs">
    <Tabs
      label="Stats view"
      value={section}
      onchange={(next) => (section = next)}
      variant="underline"
      fullWidth
      idPrefix="hs-stats"
      options={[
        { value: 'leaders', label: 'Leaders', badge: null },
        { value: 'records', label: 'Record book', badge: null },
        { value: 'awards', label: 'Award races', badge: null },
      ]}
    />
  </div>

  <div role="tabpanel" id={`hs-stats-panel-${section}`} aria-labelledby={`hs-stats-tab-${section}`} class="hs-tab-panel min-w-0">
    {#key section}
      <div class="hs-enter min-w-0">
        {#if section === 'leaders'}
          <FranchiseUniverseLeaders
            {run}
            onTeamSelect={(teamId) => {
              controller.setTab('league');
              controller.requestTeamSheet(teamId);
            }}
          />
        {:else if section === 'records'}
          <FranchiseUniverseRecordBook {run} highlightCategory={recordCategory} />
        {:else}
          <FranchiseUniverseAwards {run} />
        {/if}
      </div>
    {/key}
  </div>
</div>

<style>
  .hs-stats-tabs {
    min-width: 0;
    max-width: 100%;
    border-bottom: 1px solid var(--hs-line-soft);
  }
  @media (max-width: 480px) {
    .hs-stats-tabs :global(.ui-tab) {
      padding-inline: 0.4rem;
    }
  }
</style>
