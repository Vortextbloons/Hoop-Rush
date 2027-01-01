<script lang="ts">
  import type { UniverseState } from '@hoop-rush/data-contracts';
  import { Telescope } from '@lucide/svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import { useUniverseController } from './universe-context.js';
  import { buildRecordChases, buildUniverseCareerLeaders } from './universe-record-watch.ts';

  /**
   * Record watch: the closest live chases in the recorded career books.
   * Appears only when somebody is actually closing on a mark, so ordinary
   * weeks stay quiet and chases feel like events.
   */
  let { run }: { run: UniverseState } = $props();

  const controller = useUniverseController();
  const chases = $derived(buildRecordChases(run, buildUniverseCareerLeaders(run), 2));
</script>

{#if chases.length > 0}
  <Panel as="section" padding="md" class="hs-glass grid gap-2" aria-label="Record watch">
    <div class="flex items-center justify-between gap-2">
      <p class="hs-label m-0 inline-flex items-center gap-1.5">
        <Telescope size={14} aria-hidden="true" /> Record watch
      </p>
      <Button size="sm" tone="ghost" onclick={() => controller.requestStatsSection('records')}>Record book</Button>
    </div>
    {#each chases as chase (chase.playerId + chase.category)}
      <p class="m-0 text-sm text-[var(--hs-muted)]">
        <strong class="text-[var(--hs-ink)]">{chase.playerName}</strong>
        ({chase.teamAbbreviation}) is
        <strong class="text-[var(--hs-ink)]">{chase.gap.toLocaleString()}</strong>
        {chase.categoryLabel.split('·')[1]?.trim() ?? 'points'} behind {chase.aheadName} for the recorded {chase.categoryLabel
          .split('·')[0]
          ?.trim()
          .toLowerCase()} lead.
        {#if chase.gamesEstimate !== null}
          <span class="hs-type-label">At his current pace · ~{chase.gamesEstimate} games</span>
        {/if}
        <Button
          size="sm"
          tone="ghost"
          aria-label={`View the ${chase.categoryLabel} record chase in the record book`}
          onclick={() => controller.requestStatsSection('records', chase.category)}
        >
          View chase
        </Button>
      </p>
    {/each}
  </Panel>
{/if}
