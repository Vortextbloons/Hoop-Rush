<script lang="ts">
  import { UNIVERSE_EDITION_FRANCHISES, type FranchiseId } from '@hoop-rush/data-contracts';
  import Button from '../../components/ui/Button.svelte';
  import Panel from '../../components/ui/Panel.svelte';
  import Alert from '../../components/ui/Alert.svelte';
  import { SaveShelf, HistoryList } from '../../components/league/index.ts';
  import type { HistoryListItem } from '../../components/league/types.ts';
  import { formatCompactDate } from '../../format.ts';
  import type { ArcadeController } from './arcade-controller.svelte.ts';
  import { franchiseIdentity, presetLabel, saveSummaryToShelfItem } from './arcade-view-models.ts';

  let { controller, title, blurb }: { controller: ArcadeController; title: string; blurb: string } = $props();

  let runName = $state('');
  let teamChoice = $state(''); // '' = seeded franchise

  const shelfItems = $derived(controller.slots.map((s) => saveSummaryToShelfItem(s, controller.state?.runId ?? null)));
  const historyItems = $derived<HistoryListItem[]>(
    controller.history.map((h) => ({
      id: h.runId,
      modeLabel: presetLabel(h.kind),
      title: h.name,
      teamLabel: h.teamDisplayName ?? (h.userTeamId ? franchiseIdentity(h.userTeamId).displayName : 'Team'),
      franchiseId: h.userTeamId ?? null,
      abbreviation: h.userTeamId ? franchiseIdentity(h.userTeamId).abbreviation : null,
      record: h.userRecord ? `${h.userRecord.wins}-${h.userRecord.losses}` : undefined,
      resultLabel: h.headline ?? 'Complete',
      dateLabel: formatCompactDate(h.completedAtIso),
    })),
  );

  function start(): void {
    const name = runName.trim();
    void controller.attempt(() =>
      controller.start({
        presetId: controller.preset,
        ...(teamChoice ? { userTeamId: teamChoice as FranchiseId } : {}),
        ...(name ? { name } : {}),
      }),
    );
  }
</script>

<Panel as="section" padding="lg" aria-label={title}>
  <h2 class="font-display text-2xl font-bold uppercase">{title}</h2>
  <p class="blurb">{blurb}</p>

  {#if controller.actionError}
    <Alert tone="danger" title="Couldn't start">{controller.actionError}</Alert>
  {/if}

  <form
    class="start-form"
    onsubmit={(e) => {
      e.preventDefault();
      start();
    }}
  >
    <label>
      <span>Save name (optional)</span>
      <input
        type="text"
        bind:value={runName}
        maxlength="64"
        placeholder={controller.preset === 'classic'
          ? 'e.g. My Classic five'
          : controller.preset === 'havoc'
            ? 'e.g. Mutant season'
            : 'e.g. Peak-season chaos'}
        autocomplete="off"
      />
    </label>
    <label>
      <span>Your franchise</span>
      <select bind:value={teamChoice}>
        <option value="">Seeded for me (random franchise)</option>
        {#each UNIVERSE_EDITION_FRANCHISES as f (f.franchiseId)}
          <option value={f.franchiseId}>{f.displayName} ({f.abbreviation})</option>
        {/each}
      </select>
    </label>
    <Button type="submit" tone="primary" loading={controller.busy} disabled={controller.busy}>
      {controller.preset === 'classic'
        ? 'Start Classic draft'
        : controller.preset === 'havoc'
          ? 'Start Havoc draft'
          : 'Start Sandbox build'}
    </Button>
  </form>
  <p class="muted">A fresh seed is rolled for every run. The CPU season precomputes in the background while you draft.</p>
</Panel>

<SaveShelf
  items={shelfItems}
  loading={controller.busy && shelfItems.length === 0}
  newLabel={controller.preset === 'classic'
    ? 'Start a new Classic run'
    : controller.preset === 'havoc'
      ? 'Start a new Havoc run'
      : 'Start a new Sandbox build'}
  emptyTitle="No saved runs yet"
  emptyMessage="Start your first run above — it will be saved here automatically."
  onResume={(item) => controller.attempt(() => controller.openRun(item.runId))}
  onSelect={(item) => controller.attempt(() => controller.selectRun(item.runId))}
  onRename={(item, name) => controller.attempt(() => controller.renameSlot(item.runId, name))}
  onDelete={(item) => controller.attempt(() => controller.deleteSlot(item.runId))}
  onNew={start}
/>

<HistoryList items={historyItems} onView={(item) => controller.attempt(() => controller.openRun(item.id))} />

<style>
  .blurb {
    color: var(--color-muted-foreground);
    max-width: 42rem;
  }
  .start-form {
    display: flex;
    flex-wrap: wrap;
    align-items: end;
    gap: 0.75rem;
    margin-top: 1rem;
  }
  .start-form label {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    font-weight: 600;
    font-size: 0.875rem;
  }
  .start-form input,
  .start-form select {
    min-height: var(--ui-control-height-sm);
    min-width: 13rem;
    padding: 0.3125rem 0.625rem;
    border: 1px solid var(--color-line-strong);
    border-radius: var(--ui-control-radius);
    background: var(--color-surface-2);
    color: var(--color-foreground);
    font-size: 0.9375rem;
  }
  .muted {
    color: var(--color-muted-foreground);
    font-size: 0.875rem;
  }
</style>
