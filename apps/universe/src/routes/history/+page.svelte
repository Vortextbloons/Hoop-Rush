<script lang="ts">
  import { onMount } from 'svelte';
  import type { StoredUniverseEditionHistory } from '@hoop-rush/persistence';
  import HistoryList from '#lib/components/league/HistoryList.svelte';
  import type { HistoryListItem } from '#lib/components/league/types.ts';
  import ActionLink from '#lib/components/ui/ActionLink.svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import DialogShell from '#lib/components/ui/DialogShell.svelte';
  import PageShell from '#lib/components/ui/PageShell.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SectionHeading from '#lib/components/ui/SectionHeading.svelte';
  import { formatCompactDateTime } from '#lib/format.ts';
  import { resolveDynamicPath } from '#lib/paths.ts';
  import { getUniversePersistence, persistenceErrorMessage } from '#lib/persistence.ts';
  import { checkpointLabel, historyRowsToHistoryListItems, kindLabel, recordLabel, resumeHrefForKind } from '#lib/saves/view-models.ts';

  let rows = $state<StoredUniverseEditionHistory[]>([]);
  let loading = $state(true);
  let loadError = $state<string | null>(null);
  let detailOpen = $state(false);
  let detailRow = $state<StoredUniverseEditionHistory | null>(null);

  const items = $derived(historyRowsToHistoryListItems(rows));

  async function loadHistory(): Promise<void> {
    loading = true;
    loadError = null;
    try {
      const { repository } = getUniversePersistence();
      rows = await repository.listHistory(100);
    } catch (error) {
      loadError = persistenceErrorMessage(error);
    } finally {
      loading = false;
    }
  }

  onMount(() => {
    void loadHistory();
  });

  function viewItem(item: HistoryListItem): void {
    detailRow = rows.find((row) => row.runId === item.id) ?? null;
    detailOpen = detailRow !== null;
  }

  const detailRecord = $derived(detailRow === null ? null : recordLabel(detailRow.userRecord));
</script>

<PageShell as="section" width="lg" padding="lg" aria-label="History">
  <SectionHeading
    level={1}
    title="History"
    description="Completed runs in this edition, newest first. History starts empty here — finished campaigns from this edition will be kept as they complete."
  />

  {#if loadError !== null}
    <Alert tone="danger" title="History couldn’t be loaded" class="mt-5">
      {loadError}
      <span class="block mt-2">
        <Button tone="secondary" size="sm" onclick={() => void loadHistory()}>Try again</Button>
      </span>
    </Alert>
  {/if}

  <div class="mt-6">
    <HistoryList
      {items}
      {loading}
      error={loadError}
      emptyTitle="No completed runs yet"
      emptyMessage="Finished campaigns from this edition will be listed here with their mode, team, and final record. This edition starts with an empty history; legacy run history stays in the legacy edition."
      viewLabel="Details"
      onView={viewItem}
    />
  </div>

  <Panel as="section" padding="md" class="mt-6" aria-label="History storage note">
    <h2 class="font-display text-xl font-bold tracking-tight uppercase">Kept in this edition</h2>
    <p class="mt-2 text-[0.9375rem] leading-relaxed text-muted-foreground">
      Completed runs are recorded in the Universe edition’s own database when a mode finishes a season. Nothing here reads or changes your
      legacy history.
    </p>
  </Panel>
</PageShell>

<DialogShell bind:open={detailOpen} title="Completed run" size="md">
  {#if detailRow !== null}
    <dl class="history-detail">
      <div>
        <dt>Save</dt>
        <dd>{detailRow.name}</dd>
      </div>
      <div>
        <dt>Mode</dt>
        <dd>{kindLabel(detailRow.kind)}</dd>
      </div>
      <div>
        <dt>Team</dt>
        <dd>{detailRow.teamDisplayName ?? detailRow.userTeamId ?? '—'}</dd>
      </div>
      {#if detailRow.seasonKey}<div>
          <dt>Season</dt>
          <dd>{detailRow.seasonKey}</dd>
        </div>{/if}
      {#if detailRecord}<div>
          <dt>Final record</dt>
          <dd>{detailRecord}</dd>
        </div>{/if}
      <div>
        <dt>Result</dt>
        <dd>{checkpointLabel(detailRow.checkpoint)}</dd>
      </div>
      {#if detailRow.headline}<div>
          <dt>Headline</dt>
          <dd>{detailRow.headline}</dd>
        </div>{/if}
      <div>
        <dt>Completed</dt>
        <dd>{formatCompactDateTime(detailRow.completedAtIso)}</dd>
      </div>
      <div>
        <dt>Final revision</dt>
        <dd>{detailRow.revision}</dd>
      </div>
    </dl>
    <p class="history-detail-hint">
      These details come from the saved history row for run <code>{detailRow.runId}</code>. Opening the mode resumes the matching save slot
      when it still exists.
    </p>
  {/if}
  {#snippet footer()}
    {#if detailRow !== null}
      <ActionLink href={resolveDynamicPath(resumeHrefForKind(detailRow.kind, detailRow.runId))} tone="primary" size="sm">
        Open {kindLabel(detailRow.kind)}
      </ActionLink>
    {/if}
    <Button tone="ghost" size="sm" onclick={() => (detailOpen = false)}>Close</Button>
  {/snippet}
</DialogShell>

<style>
  .history-detail {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(10rem, 1fr));
    gap: 0.75rem 1.25rem;
    margin: 0;
  }
  .history-detail dt {
    color: var(--color-muted-foreground);
    font-size: 0.75rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }
  .history-detail dd {
    margin: 0.125rem 0 0;
    font-weight: 600;
  }
  .history-detail-hint {
    margin: 1rem 0 0;
    color: var(--color-muted-foreground);
    font-size: 0.875rem;
    line-height: 1.55;
  }
  .history-detail-hint code {
    font-size: 0.8125rem;
    overflow-wrap: anywhere;
  }
</style>
