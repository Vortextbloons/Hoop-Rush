<script lang="ts">
  import Badge from '../ui/Badge.svelte';
  import Button from '../ui/Button.svelte';
  import EmptyState from '../ui/EmptyState.svelte';
  import LoadingState from '../ui/LoadingState.svelte';
  import Panel from '../ui/Panel.svelte';
  import TeamBadge from '../basketball/TeamBadge.svelte';
  import type { HistoryListItem } from './types.ts';

  let {
    items,
    loading = false,
    error = null,
    emptyTitle = 'No completed seasons yet',
    emptyMessage = 'Finished seasons will be kept here with their final record and result.',
    onView = undefined,
    onDelete = undefined,
    viewLabel = 'View',
    class: className = '',
  }: {
    items: readonly HistoryListItem[];
    loading?: boolean;
    error?: string | null;
    emptyTitle?: string;
    emptyMessage?: string;
    onView?: ((item: HistoryListItem) => void) | undefined;
    onDelete?: ((item: HistoryListItem) => void) | undefined;
    viewLabel?: string;
    class?: string;
  } = $props();
</script>

<section aria-label="Completed season history" class={className}>
  <h2 class="font-display shelf-title text-2xl font-bold tracking-tight uppercase">History</h2>

  {#if loading}
    <LoadingState title="Loading history" message="Gathering completed seasons." variant="text" />
  {:else if error !== null}
    <EmptyState title="History unavailable" message={error} kind="error" focusOnError={false} />
  {:else if items.length === 0}
    <EmptyState title={emptyTitle} message={emptyMessage} />
  {:else}
    <ul class="history-list">
      {#each items as item (item.id)}
        <li>
          <Panel as="article" padding="md" class="history-card" aria-label={`${item.modeLabel} history`}>
            <div class="history-main">
              <TeamBadge
                franchiseId={item.franchiseId ?? null}
                abbreviation={item.abbreviation ?? null}
                displayName={item.teamLabel}
                size="lg"
              />
              <div class="min-w-0 flex-1">
                <div class="history-head">
                  <p class="history-team font-display">{item.title ?? item.teamLabel}</p>
                  <Badge tone={item.resultLabel.toLowerCase().includes('champion') ? 'accent' : 'neutral'}>
                    {item.resultLabel}
                  </Badge>
                </div>
                <p class="history-meta">
                  {item.modeLabel}
                  {#if item.record}<span> · {item.record}</span>{/if}
                  {#if item.dateLabel}<span> · {item.dateLabel}</span>{/if}
                </p>
                <dl class="history-facts">
                  <div>
                    <dt>Team</dt>
                    <dd>{item.teamLabel}</dd>
                  </div>
                  {#if item.championLabel}<div>
                      <dt>Champion</dt>
                      <dd>{item.championLabel}</dd>
                    </div>{/if}
                  {#if item.finalsMvpLabel}<div>
                      <dt>Finals MVP</dt>
                      <dd>{item.finalsMvpLabel}</dd>
                    </div>{/if}
                  {#if item.awardsCount !== undefined && item.awardsCount !== null}
                    <div>
                      <dt>Awards</dt>
                      <dd>{item.awardsCount}</dd>
                    </div>
                  {/if}
                </dl>
              </div>
            </div>
            {#if onView !== undefined || onDelete !== undefined}
              <div class="history-actions">
                {#if onView !== undefined}
                  <Button tone="secondary" size="sm" aria-label={`${viewLabel} ${item.teamLabel} history`} onclick={() => onView?.(item)}>
                    {viewLabel}
                  </Button>
                {/if}
                {#if onDelete !== undefined}
                  <Button tone="danger" size="sm" aria-label={`Delete ${item.teamLabel} history`} onclick={() => onDelete?.(item)}>
                    Delete
                  </Button>
                {/if}
              </div>
            {/if}
          </Panel>
        </li>
      {/each}
    </ul>
  {/if}
</section>

<style>
  .shelf-title {
    margin: 0 0 1rem;
  }
  .history-list {
    display: grid;
    gap: 0.875rem;
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .history-main {
    display: flex;
    gap: 0.875rem;
    min-width: 0;
  }
  .history-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem 0.75rem;
  }
  .history-team {
    margin: 0;
    font-size: 1.375rem;
    font-weight: 800;
    line-height: 1.1;
    text-transform: uppercase;
  }
  .history-meta {
    margin: 0.25rem 0 0;
    color: var(--color-muted-foreground);
    font-size: 0.9375rem;
    font-variant-numeric: tabular-nums;
  }
  .history-facts {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem 1.5rem;
    margin: 0.75rem 0 0;
  }
  .history-facts dt {
    color: var(--color-muted-foreground);
    font-size: 0.75rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }
  .history-facts dd {
    margin: 0.125rem 0 0;
    font-weight: 600;
  }
  .history-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    margin-top: 1rem;
  }
</style>
