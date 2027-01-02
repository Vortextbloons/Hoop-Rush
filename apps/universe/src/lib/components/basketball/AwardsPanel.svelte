<script lang="ts">
  import type { UniverseLeagueAward } from '@hoop-rush/data-contracts';
  import Badge from '../ui/Badge.svelte';
  import EmptyState from '../ui/EmptyState.svelte';
  import LoadingState from '../ui/LoadingState.svelte';
  import Panel from '../ui/Panel.svelte';
  import TeamBadge from './TeamBadge.svelte';

  let {
    awards,
    userTeamId = null,
    compact = false,
    loading = false,
    error = null,
    class: className = '',
  }: {
    awards: readonly UniverseLeagueAward[];
    userTeamId?: string | null;
    compact?: boolean;
    loading?: boolean;
    error?: string | null;
    class?: string;
  } = $props();
</script>

<Panel as="section" padding="md" class={className} aria-label="Season awards">
  <h3 class="font-display text-xl font-bold tracking-tight uppercase">Awards</h3>

  {#if loading}
    <LoadingState title="Loading awards" variant="text" />
  {:else if error !== null}
    <EmptyState title="Awards unavailable" message={error} kind="error" focusOnError={false} surface="none" />
  {:else if awards.length === 0}
    <EmptyState title="No awards yet" message="End-of-season awards are handed out once the season is complete." surface="none" />
  {:else}
    <ul class="award-list" data-compact={compact || undefined}>
      {#each awards as award (award.awardId)}
        <li class="award-row">
          <div class="award-head">
            <span class="award-title">{award.title}</span>
            {#if award.teamId !== null && award.teamId === userTeamId}<Badge tone="primary">Your team</Badge>{/if}
          </div>
          {#if award.displayName !== null}
            <p class="award-player">
              {#if award.teamId !== null}
                <TeamBadge franchiseId={award.teamId} displayName={award.teamDisplayName ?? undefined} size="sm" />
              {/if}
              <span class="award-name">{award.displayName}</span>
              {#if award.teamDisplayName !== null}<span class="award-team">{award.teamDisplayName}</span>{/if}
            </p>
          {:else}
            <p class="award-player award-undecided">To be decided</p>
          {/if}
          <p class="award-stat">{award.statLine}</p>
        </li>
      {/each}
    </ul>
  {/if}
</Panel>

<style>
  .award-list {
    display: grid;
    gap: 0;
    list-style: none;
    margin: 0.75rem 0 0;
    padding: 0;
  }
  .award-list:not([data-compact]) {
    grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr));
    gap: 0.875rem;
  }
  .award-row {
    padding: 0.75rem 0;
    border-bottom: 1px solid var(--color-line-soft);
  }
  .award-list:not([data-compact]) .award-row {
    padding: 0.875rem;
    border: 1px solid var(--color-line-soft);
    border-radius: var(--ui-panel-radius);
    background: var(--color-surface-2);
  }
  .award-list:not([data-compact]) .award-row:last-child {
    border-bottom: 1px solid var(--color-line-soft);
  }
  .award-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }
  .award-title {
    font-family: var(--font-display);
    font-size: 1.0625rem;
    font-weight: 700;
    text-transform: uppercase;
  }
  .award-player {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.5rem;
    margin: 0.5rem 0 0;
  }
  .award-name {
    font-weight: 700;
  }
  .award-team {
    color: var(--color-muted-foreground);
    font-size: 0.875rem;
  }
  .award-undecided {
    color: var(--color-muted-foreground);
  }
  .award-stat {
    margin: 0.375rem 0 0;
    color: var(--color-muted-foreground);
    font-size: 0.9375rem;
    font-variant-numeric: tabular-nums;
  }
</style>
