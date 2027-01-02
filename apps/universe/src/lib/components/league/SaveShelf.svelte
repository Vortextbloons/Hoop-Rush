<script lang="ts">
  import Badge from '../ui/Badge.svelte';
  import Button from '../ui/Button.svelte';
  import DialogShell from '../ui/DialogShell.svelte';
  import EmptyState from '../ui/EmptyState.svelte';
  import LoadingState from '../ui/LoadingState.svelte';
  import Panel from '../ui/Panel.svelte';
  import { clampProgress } from '../../format.ts';
  import type { SaveShelfItem } from './types.ts';

  let {
    items,
    loading = false,
    error = null,
    busyRunId = null,
    newLabel = 'New season',
    emptyTitle = 'No saved seasons yet',
    emptyMessage = 'Start a new season and it will be saved here.',
    onResume = undefined,
    onSelect = undefined,
    onRename = undefined,
    onDelete = undefined,
    onNew = undefined,
    class: className = '',
  }: {
    items: readonly SaveShelfItem[];
    loading?: boolean;
    error?: string | null;
    busyRunId?: string | null;
    newLabel?: string;
    emptyTitle?: string;
    emptyMessage?: string;
    onResume?: ((item: SaveShelfItem) => void) | undefined;
    onSelect?: ((item: SaveShelfItem) => void) | undefined;
    onRename?: ((item: SaveShelfItem, name: string) => void) | undefined;
    onDelete?: ((item: SaveShelfItem) => void) | undefined;
    onNew?: (() => void) | undefined;
    class?: string;
  } = $props();

  let editingRunId = $state<string | null>(null);
  let draftName = $state('');
  let deleteOpen = $state(false);
  let pendingDelete = $state<SaveShelfItem | null>(null);

  const hasActions = $derived(onResume !== undefined || onSelect !== undefined);
  const anyBusy = $derived(busyRunId !== null);

  function startRename(item: SaveShelfItem): void {
    editingRunId = item.runId;
    draftName = item.name;
  }

  function cancelRename(): void {
    editingRunId = null;
    draftName = '';
  }

  function commitRename(item: SaveShelfItem): void {
    const name = draftName.trim();
    if (name === '' || name === item.name) {
      cancelRename();
      return;
    }
    onRename?.(item, name);
    cancelRename();
  }

  function askDelete(item: SaveShelfItem): void {
    pendingDelete = item;
    deleteOpen = true;
  }

  function confirmDelete(): void {
    if (pendingDelete !== null) onDelete?.(pendingDelete);
    deleteOpen = false;
    pendingDelete = null;
  }
</script>

{#snippet newAction()}
  <Button tone="primary" size="sm" disabled={anyBusy} onclick={() => onNew?.()}>{newLabel}</Button>
{/snippet}

<section aria-label="Saved seasons" class={className}>
  <div class="shelf-head">
    <h2 class="font-display text-2xl font-bold tracking-tight uppercase">Saved seasons</h2>
    {#if onNew !== undefined}
      <Button tone="primary" size="sm" disabled={anyBusy} onclick={() => onNew?.()}>{newLabel}</Button>
    {/if}
  </div>

  {#if loading}
    <LoadingState title="Loading saves" message="Opening your saved seasons." variant="text" />
  {:else if error !== null}
    <EmptyState title="Saves unavailable" message={error} kind="error" focusOnError={false} />
  {:else if items.length === 0}
    <EmptyState title={emptyTitle} message={emptyMessage} actions={onNew !== undefined ? newAction : null} />
  {:else}
    <ul class="shelf-list">
      {#each items as item (item.runId)}
        {@const busy = busyRunId === item.runId}
        {@const editing = editingRunId === item.runId}
        <li>
          <Panel as="article" padding="md" class="save-card" aria-label={`Save ${item.name}`}>
            <div class="save-head">
              <div class="min-w-0">
                {#if editing}
                  <form
                    class="rename-form"
                    onsubmit={(event) => {
                      event.preventDefault();
                      commitRename(item);
                    }}
                  >
                    <label class="sr-only" for={`rename-${item.runId}`}>Save name</label>
                    <input id={`rename-${item.runId}`} type="text" bind:value={draftName} maxlength="64" autocomplete="off" />
                    <Button type="submit" size="sm" tone="primary" disabled={draftName.trim() === ''}>Save name</Button>
                    <Button size="sm" tone="ghost" onclick={cancelRename}>Cancel</Button>
                  </form>
                {:else}
                  <p class="save-name font-display">{item.name}</p>
                {/if}
                <p class="save-meta">
                  {item.kind} · {item.phaseLabel}
                  {#if item.seasonLabel}<span> · {item.seasonLabel}</span>{/if}
                </p>
              </div>
              <div class="save-badges">
                {#if item.isActive}<Badge tone="positive">Active</Badge>{/if}
                <Badge tone="neutral">{item.presetId}</Badge>
              </div>
            </div>

            <dl class="save-facts">
              {#if item.teamLabel}<div>
                  <dt>Team</dt>
                  <dd>{item.teamLabel}</dd>
                </div>{/if}
              {#if item.record}<div>
                  <dt>Record</dt>
                  <dd>{item.record}</dd>
                </div>{/if}
              {#if item.checkpoint}<div>
                  <dt>Checkpoint</dt>
                  <dd>{item.checkpoint}</dd>
                </div>{/if}
              <div>
                <dt>Last played</dt>
                <dd>{item.updatedAtLabel}</dd>
              </div>
            </dl>

            {#if item.progress !== undefined && item.progress !== null}
              {@const pct = Math.round(clampProgress(item.progress) * 100)}
              <div class="progress-wrap">
                <div class="progress-meta"><span>Season progress</span><span>{pct}%</span></div>
                <div
                  class="progress-track"
                  role="progressbar"
                  aria-valuenow={pct}
                  aria-valuemin="0"
                  aria-valuemax="100"
                  aria-label="Season progress"
                >
                  <div class="progress-fill" style="width: {pct}%"></div>
                </div>
              </div>
            {/if}

            <div class="save-actions">
              {#if onResume !== undefined}
                <Button tone="primary" size="sm" loading={busy} disabled={anyBusy && !busy} onclick={() => onResume?.(item)}>
                  {item.isActive ? 'Continue' : 'Resume'}
                </Button>
              {:else if onSelect !== undefined}
                <Button tone="primary" size="sm" loading={busy} disabled={anyBusy && !busy} onclick={() => onSelect?.(item)}>Open</Button>
              {/if}
              {#if onRename !== undefined && !editing}
                <Button tone="ghost" size="sm" disabled={anyBusy} aria-label={`Rename ${item.name}`} onclick={() => startRename(item)}
                  >Rename</Button
                >
              {/if}
              {#if onDelete !== undefined}
                <Button tone="danger" size="sm" disabled={anyBusy} aria-label={`Delete ${item.name}`} onclick={() => askDelete(item)}
                  >Delete</Button
                >
              {/if}
              {#if !hasActions && onRename === undefined && onDelete === undefined}
                <span class="save-note">Saved {item.updatedAtLabel}</span>
              {/if}
            </div>
          </Panel>
        </li>
      {/each}
    </ul>
  {/if}

  <DialogShell
    bind:open={deleteOpen}
    title="Delete this save?"
    size="sm"
    onOpenChange={(open) => {
      if (!open) pendingDelete = null;
    }}
  >
    {#if pendingDelete !== null}
      <p class="delete-copy">
        “{pendingDelete.name}” ({pendingDelete.kind}, {pendingDelete.phaseLabel}) will be permanently deleted. This cannot be undone.
      </p>
    {/if}
    {#snippet footer()}
      <Button tone="ghost" size="sm" onclick={() => (deleteOpen = false)}>Keep save</Button>
      <Button tone="danger" size="sm" onclick={confirmDelete}>Delete save</Button>
    {/snippet}
  </DialogShell>
</section>

<style>
  .shelf-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    margin-bottom: 1rem;
  }
  .shelf-list {
    display: grid;
    gap: 0.875rem;
    list-style: none;
    margin: 0;
    padding: 0;
  }
  @media (min-width: 760px) {
    .shelf-list {
      grid-template-columns: repeat(auto-fit, minmax(19rem, 1fr));
    }
  }
  .save-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.5rem 1rem;
  }
  .save-name {
    margin: 0;
    overflow: hidden;
    font-size: 1.375rem;
    font-weight: 800;
    line-height: 1.1;
    text-overflow: ellipsis;
    white-space: nowrap;
    text-transform: uppercase;
  }
  .save-meta {
    margin: 0.25rem 0 0;
    color: var(--color-muted-foreground);
    font-size: 0.9375rem;
  }
  .save-badges {
    display: flex;
    flex-wrap: wrap;
    gap: 0.375rem;
  }
  .rename-form {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
  }
  .rename-form input {
    min-height: var(--ui-control-height-sm);
    min-width: 10rem;
    padding: 0.3125rem 0.625rem;
    border: 1px solid var(--color-line-strong);
    border-radius: var(--ui-control-radius);
    background: var(--color-surface-2);
    color: var(--color-foreground);
    font-size: 0.9375rem;
  }
  .save-facts {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(7.5rem, 1fr));
    gap: 0.5rem 1rem;
    margin: 0.875rem 0 0;
  }
  .save-facts dt {
    color: var(--color-muted-foreground);
    font-size: 0.75rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }
  .save-facts dd {
    margin: 0.125rem 0 0;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }
  .progress-wrap {
    margin-top: 0.875rem;
  }
  .progress-meta {
    display: flex;
    justify-content: space-between;
    color: var(--color-muted-foreground);
    font-size: 0.8125rem;
    font-weight: 600;
  }
  .progress-track {
    height: 0.4375rem;
    margin-top: 0.3125rem;
    border-radius: 999px;
    background: var(--color-surface-3);
    overflow: hidden;
  }
  .progress-fill {
    height: 100%;
    border-radius: inherit;
    background: var(--mode-accent, var(--color-primary));
  }
  .save-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
    margin-top: 1rem;
  }
  .save-note {
    color: var(--color-muted-foreground);
    font-size: 0.875rem;
  }
  .delete-copy {
    margin: 0;
    color: var(--color-muted-foreground);
    line-height: 1.55;
  }
</style>
