<script lang="ts">
  import { UNIVERSE_EDITION_FRANCHISES, type FranchiseId } from '@hoop-rush/data-contracts';
  import Button from '../../components/ui/Button.svelte';
  import Panel from '../../components/ui/Panel.svelte';
  import Alert from '../../components/ui/Alert.svelte';
  import { SaveShelf, HistoryList } from '../../components/league/index.ts';
  import type { HistoryListItem } from '../../components/league/types.ts';
  import { formatCompactDate } from '../../format.ts';
  import { franchiseIdentity, presetLabel, saveSummaryToShelfItem } from '../arcade/arcade-view-models.ts';
  import type { HavocController } from './havoc-controller.svelte.ts';
  import { normalizeSeedInput, seedInputError } from './havoc-view-models.ts';

  let { controller }: { controller: HavocController } = $props();

  let runName = $state('');
  let seedText = $state('');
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
  const seedError = $derived(seedInputError(seedText));

  function start(): void {
    if (seedError) return;
    const name = runName.trim();
    const runSeed = normalizeSeedInput(seedText);
    void controller.attempt(() =>
      controller.start({
        presetId: 'havoc',
        ...(runSeed ? { runSeed } : {}),
        ...(teamChoice ? { userTeamId: teamChoice as FranchiseId } : {}),
        ...(name ? { name } : {}),
      }),
    );
  }
</script>

<Panel as="section" padding="lg" aria-label="Start a Havoc run">
  <h2 class="font-display text-2xl font-bold uppercase">Draft five mutants</h2>
  <p class="blurb">
    Five rounds, one mutated offer per position. Each card bends a real player-season with up to three mutations — growth spurts, curses,
    one-man events. One reroll for the whole draft. Lock the five, play 82 games, then replay the season with the powers stripped away.
  </p>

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
      <input type="text" bind:value={runName} maxlength="64" placeholder="e.g. Mutant season" autocomplete="off" />
    </label>
    <label>
      <span>Seed (optional)</span>
      <input
        type="text"
        bind:value={seedText}
        maxlength="64"
        placeholder="Blank rolls a fresh seed"
        autocomplete="off"
        spellcheck="false"
        aria-invalid={seedError !== null}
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
    <Button type="submit" tone="primary" loading={controller.busy} disabled={controller.busy || seedError !== null}>Start Havoc</Button>
  </form>
  {#if seedError}
    <p class="seed-error" role="alert">{seedError}</p>
  {:else}
    <p class="muted">Same seed, same league — rerun your exact chaos later with “Run same seed again” from the recap.</p>
  {/if}
</Panel>

<SaveShelf
  items={shelfItems}
  loading={controller.busy && shelfItems.length === 0}
  newLabel="Start a new Havoc run"
  emptyTitle="No saved Havoc runs yet"
  emptyMessage="Start your first run above — it will be saved here automatically, mid-draft included."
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
  .muted,
  .seed-error {
    font-size: 0.875rem;
  }
  .muted {
    color: var(--color-muted-foreground);
  }
  .seed-error {
    color: var(--color-danger, var(--color-muted-foreground));
    font-weight: 600;
  }
</style>
