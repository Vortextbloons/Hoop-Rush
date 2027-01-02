<script lang="ts">
  import { onMount } from 'svelte';
  import { goto } from '$app/navigation';
  import { resolve } from '$app/paths';
  import type { StoredUniverseEditionSummary, UniverseEditionSaveKind } from '@hoop-rush/persistence';
  import SaveShelf from '#lib/components/league/SaveShelf.svelte';
  import type { SaveShelfItem } from '#lib/components/league/types.ts';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import PageShell from '#lib/components/ui/PageShell.svelte';
  import SectionHeading from '#lib/components/ui/SectionHeading.svelte';
  import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
  import { getUniversePersistence, listActiveRunIds, persistenceErrorMessage, universeEditionScopeOfKind } from '#lib/persistence.ts';
  import { filterSummaries, isSaveKind, kindLabel, resumeHrefForKind, summariesToSaveShelfItems } from '#lib/saves/view-models.ts';

  let summaries = $state<StoredUniverseEditionSummary[]>([]);
  let activeRunIds = $state<Set<string>>(new Set());
  let loading = $state(true);
  let loadError = $state<string | null>(null);
  let actionError = $state<string | null>(null);
  let busyRunId = $state<string | null>(null);
  let kindFilter = $state<string>('all');

  const presentKinds = $derived([...new Set(summaries.map((summary) => summary.kind))]);
  const filterOptions = $derived([
    { value: 'all', label: 'All modes' },
    ...presentKinds.map((kind) => ({ value: kind, label: kindLabel(kind) })),
  ]);
  const items = $derived(
    summariesToSaveShelfItems(filterSummaries(summaries, { kind: kindFilter === 'all' ? null : (kindFilter as UniverseEditionSaveKind) }), {
      activeRunIds,
    }),
  );

  async function loadSaves(): Promise<void> {
    loading = true;
    loadError = null;
    try {
      const { repository } = getUniversePersistence();
      const [rows, activeIds] = await Promise.all([repository.listSummaries(), listActiveRunIds()]);
      summaries = rows;
      activeRunIds = activeIds;
    } catch (error) {
      loadError = persistenceErrorMessage(error);
    } finally {
      loading = false;
    }
  }

  onMount(() => {
    void loadSaves();
  });

  async function resumeItem(item: SaveShelfItem): Promise<void> {
    if (!isSaveKind(item.presetId)) {
      actionError = `“${item.name}” uses a mode this build can’t open yet.`;
      return;
    }
    const kind = item.presetId;
    busyRunId = item.runId;
    actionError = null;
    try {
      const { repository } = getUniversePersistence();
      await repository.selectActiveRun(universeEditionScopeOfKind(kind), item.runId);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- dynamic resume href; typed-routes resolve() has no string overload.
      await goto(resolve(resumeHrefForKind(kind, item.runId) as any));
    } catch (error) {
      actionError = persistenceErrorMessage(error);
      busyRunId = null;
    }
  }

  async function renameItem(item: SaveShelfItem, name: string): Promise<void> {
    busyRunId = item.runId;
    actionError = null;
    try {
      const { repository } = getUniversePersistence();
      await repository.renameRun(item.runId, name);
      await loadSaves();
    } catch (error) {
      actionError = persistenceErrorMessage(error);
    } finally {
      busyRunId = null;
    }
  }

  async function deleteItem(item: SaveShelfItem): Promise<void> {
    busyRunId = item.runId;
    actionError = null;
    try {
      const { repository } = getUniversePersistence();
      await repository.deleteRun(item.runId);
      await loadSaves();
    } catch (error) {
      actionError = persistenceErrorMessage(error);
    } finally {
      busyRunId = null;
    }
  }

  async function startNew(): Promise<void> {
    await goto(resolve('/'));
  }
</script>

<PageShell as="section" width="lg" padding="lg" aria-label="Saves">
  <SectionHeading
    level={1}
    title="Saves"
    description="Every save slot in this edition, across all modes. Only shelf summaries are read here — opening a mode loads its full run."
  />

  {#if actionError !== null}
    <Alert tone="danger" title="That didn’t work" class="mt-5">{actionError}</Alert>
  {/if}

  {#if !loading && loadError === null && presentKinds.length > 1}
    <SegmentedControl
      class="mt-5"
      label="Filter saves by mode"
      value={kindFilter}
      onchange={(next) => (kindFilter = next)}
      options={filterOptions}
    />
  {/if}

  <div class="mt-6">
    <SaveShelf
      {items}
      {loading}
      error={loadError}
      {busyRunId}
      emptyTitle="No saves in this edition yet"
      emptyMessage="When a mode creates its first save here, it will land in the Universe edition’s own storage — separate from your legacy saves, which this app never reads or changes."
      onResume={resumeItem}
      onRename={renameItem}
      onDelete={deleteItem}
      onNew={startNew}
    />
  </div>

  {#if loadError !== null}
    <div class="mt-4">
      <Button tone="secondary" size="sm" onclick={() => void loadSaves()}>Try loading saves again</Button>
    </div>
  {/if}

  <Panel as="section" padding="md" class="mt-6" aria-label="Save storage note">
    <h2 class="font-display text-xl font-bold tracking-tight uppercase">Storage, kept apart</h2>
    <p class="mt-2 text-[0.9375rem] leading-relaxed text-muted-foreground">
      This edition stores its saves in its own database (`hoop-rush-universe-v1`), so a fresh start here can’t overwrite a legacy run.
      Resuming a save makes it the active run for its mode, then opens that mode’s page.
    </p>
  </Panel>
</PageShell>
