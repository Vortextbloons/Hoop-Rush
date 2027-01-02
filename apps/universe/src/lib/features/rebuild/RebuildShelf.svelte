<script lang="ts">
  import { UNIVERSE_SETTING_DEFINITIONS, labelForUniverseSettingValue, type RebuildRushPersonalRecord } from '@hoop-rush/data-contracts';
  import { REBUILD_RUSH_SCENARIOS } from '@hoop-rush/engine';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SectionHeading from '#lib/components/ui/SectionHeading.svelte';
  import StatTile from '#lib/components/ui/StatTile.svelte';
  import TeamBadge from '#lib/components/basketball/TeamBadge.svelte';
  import SaveShelf from '#lib/components/league/SaveShelf.svelte';
  import type { SaveShelfItem } from '#lib/components/league/types.ts';
  import type { FranchiseController } from '#lib/franchise/app-controller.svelte.ts';
  import { filterSummaries, summariesToSaveShelfItems } from '#lib/saves/view-models.ts';
  import { rebuildCollectionProgress, scenarioCardModel, type ScenarioCardModel } from '#lib/features/franchise/view-models.ts';

  let { controller }: { controller: FranchiseController } = $props();

  const personalByScenario = $derived(
    new Map<string, RebuildRushPersonalRecord | null>(
      REBUILD_RUSH_SCENARIOS.map((definition) => [definition.id, controller.recordFor(definition.id)?.rebuildRush ?? null]),
    ),
  );
  const cards: ScenarioCardModel[] = $derived(
    REBUILD_RUSH_SCENARIOS.map((definition) => scenarioCardModel(definition, personalByScenario.get(definition.id) ?? null)),
  );
  const progress = $derived(rebuildCollectionProgress(REBUILD_RUSH_SCENARIOS, personalByScenario));
  const shelfItems = $derived(
    summariesToSaveShelfItems(filterSummaries(controller.summaries, { kind: 'rebuild-rush' }), {
      activeRunIds: new Set(controller.activeRunId === null ? [] : [controller.activeRunId]),
    }),
  );
  const selectedDefinition = $derived(REBUILD_RUSH_SCENARIOS.find((definition) => definition.id === selectedId) ?? null);
  const selectedCard = $derived(cards.find((card) => card.id === selectedId) ?? null);
  const selectedSlot = $derived(
    controller.summaries.find((summary) => summary.kind === 'rebuild-rush' && summary.scenarioId === selectedId) ?? null,
  );

  let selectedId = $state<string | null>(null);
  let saveName = $state('');

  $effect(() => {
    if (selectedId === null) {
      const first = cards[0];
      if (first !== undefined) selectedId = first.id;
    }
  });

  $effect(() => {
    if (selectedCard !== null) {
      saveName = `${selectedCard.title} rebuild`;
    }
  });

  function slotForScenario(scenarioId: string) {
    return controller.summaries.find((summary) => summary.kind === 'rebuild-rush' && summary.scenarioId === scenarioId) ?? null;
  }

  function stars(count: number): string {
    return '★'.repeat(count) + '☆'.repeat(Math.max(0, 5 - count));
  }

  function lockedValueLabel(key: string, value: number): string {
    const definition = UNIVERSE_SETTING_DEFINITIONS.find((entry) => entry.key === key);
    if (definition === undefined) return String(value);
    const stop = labelForUniverseSettingValue(definition, value);
    return stop === null ? String(value) : `${value} · ${stop}`;
  }

  async function resume(item: SaveShelfItem): Promise<void> {
    await controller.selectRun(item.runId);
  }
</script>

<div class="grid gap-6">
  <SectionHeading
    level={1}
    title="Rebuild Rush"
    description="Eight handcrafted franchise disasters. Custom rosters, locked rules, an open-ended clock — and a grade out of 100 when every objective lands at once."
  />

  {#if controller.error !== null}
    <Alert tone="danger" title="Something needs attention">{controller.error}</Alert>
  {/if}
  {#if controller.shelfError !== null}
    <Alert tone="warning" title="Saves could not be loaded">{controller.shelfError}</Alert>
  {/if}

  <dl class="grid grid-cols-2 gap-3 lg:grid-cols-4">
    <StatTile label="Scenarios completed" value={`${progress.completed}/${progress.totalScenarios}`} surface="tile" />
    <StatTile label="Bonus stars" value={`${progress.stars}/${progress.totalStars}`} surface="tile" />
    <StatTile label="Best grade" value={progress.bestGrade ?? '—'} surface="tile" />
    <StatTile label="Best score" value={progress.bestScore === null ? '—' : Math.round(progress.bestScore)} surface="tile" />
  </dl>

  {#if shelfItems.length > 0}
    <SaveShelf
      items={shelfItems}
      busyRunId={controller.activeActionRunId}
      newLabel="Pick a scenario"
      emptyTitle="No Rebuild Rush saves yet"
      emptyMessage="Start a scenario below and it will be saved here."
      onResume={(item) => void resume(item)}
      onSelect={(item) => void resume(item)}
      onRename={(item, name) => void controller.renameRun(item.runId, name)}
      onDelete={(item) => void controller.deleteRun(item.runId)}
    />
  {/if}

  <div class="scenario-grid" role="list" aria-label="Rebuild Rush scenarios">
    {#each cards as card (card.id)}
      {@const slot = slotForScenario(card.id)}
      <Panel as="article" padding="md" class="scenario-card">
        <button type="button" class="scenario-pick" aria-pressed={selectedId === card.id} onclick={() => (selectedId = card.id)}>
          <span class="flex items-center gap-2">
            <TeamBadge franchiseId={null} abbreviation={card.abbreviation} displayName={card.teamName} size="sm" />
            <span class="min-w-0">
              <span class="font-display block truncate text-xl font-bold tracking-tight uppercase">{card.title}</span>
              <span class="block text-sm text-muted-foreground">{card.teamName} · {card.seasonKey}</span>
            </span>
          </span>
          <span class="mt-1 block text-sm text-muted-foreground">{card.tagline}</span>
          <span class="mt-2 flex flex-wrap gap-1.5">
            <Badge tone="accent">{stars(card.difficultyStars)} {card.difficulty}</Badge>
            <Badge tone="neutral">{card.expectedLabel}</Badge>
            <Badge tone="neutral">{card.bonusCount} bonuses · +{card.bonusPoints}</Badge>
          </span>
          <ul class="objective-list">
            {#each card.objectives.slice(0, 3) as objective (objective)}
              <li>{objective}</li>
            {/each}
            {#if card.objectives.length > 3}
              <li class="text-muted-foreground">+{card.objectives.length - 3} more objectives…</li>
            {/if}
          </ul>
          <span class="mt-2 block text-sm text-muted-foreground">
            {#if card.attempts > 0}
              {card.attempts} attempt{card.attempts === 1 ? '' : 's'} · {card.completions} completed
              {#if card.bestGrade !== null}· best {card.bestGrade} ({Math.round(card.bestScore ?? 0)}){/if}
              {#if card.fastestSeasons !== null}· fastest {card.fastestSeasons} season{card.fastestSeasons === 1 ? '' : 's'}{/if}
              {#if card.earnedStars > 0}· {'★'.repeat(card.earnedStars)} earned{/if}
            {:else}
              Not attempted yet
            {/if}
          </span>
          {#if slot !== null}
            <span class="mt-2 block text-sm font-semibold">Save in progress: “{slot.name}”</span>
          {/if}
        </button>
      </Panel>
    {/each}
  </div>

  {#if selectedDefinition !== null && selectedCard !== null}
    <Panel as="section" padding="lg" aria-label="Scenario details">
      <div class="flex flex-wrap items-start justify-between gap-4">
        <div class="min-w-0 max-w-2xl">
          <h3 class="font-display text-3xl font-bold tracking-tight uppercase">{selectedDefinition.title}</h3>
          <p class="mt-1 text-muted-foreground">{selectedDefinition.premise}</p>
          <ul class="mt-3 grid gap-1">
            {#each selectedDefinition.presentation.startingSituation as line (line)}
              <li class="text-sm">• {line}</li>
            {/each}
          </ul>
          <p class="mt-3 text-sm text-muted-foreground">
            {selectedCard.teamName} · {selectedCard.rosterCount} players · Typical finish {selectedCard.expectedLabel} · {selectedCard.eliteLabel}
          </p>
        </div>
        <div class="flex flex-col gap-2">
          {#if selectedSlot !== null}
            <Button tone="primary" disabled={controller.isBusy} onclick={() => void controller.selectRun(selectedSlot.runId)}>
              Resume “{selectedSlot.name}”
            </Button>
          {/if}
          <Button
            tone={selectedSlot === null ? 'primary' : 'default'}
            variant={selectedSlot === null ? 'action' : 'surface'}
            loading={controller.isBusy}
            disabled={controller.isBusy}
            onclick={() =>
              void controller.startRebuildScenario(
                selectedDefinition.id,
                saveName.trim() === '' ? `${selectedDefinition.title} rebuild` : saveName.trim(),
              )}
          >
            Start this rebuild
          </Button>
        </div>
      </div>

      <label class="mt-4 grid max-w-md gap-1 text-sm font-semibold">
        Save name
        <input class="name-input" type="text" maxlength="64" bind:value={saveName} placeholder={`${selectedDefinition.title} rebuild`} />
      </label>

      <div class="detail-grid mt-5">
        <div>
          <h4 class="font-display text-lg font-bold tracking-tight uppercase">Objectives</h4>
          <ul class="detail-list">
            {#each selectedDefinition.objectives as objective (objective.id)}
              <li>
                <strong>{objective.label}</strong>
                <span class="block text-sm text-muted-foreground">{objective.description}</span>
              </li>
            {/each}
          </ul>
          <h4 class="font-display mt-4 text-lg font-bold tracking-tight uppercase">Bonuses (+{selectedCard.bonusPoints} pts)</h4>
          {#if selectedDefinition.bonuses.length === 0}
            <p class="mt-1 text-sm text-muted-foreground">No bonus objectives on this scenario.</p>
          {:else}
            <ul class="detail-list">
              {#each selectedDefinition.bonuses as bonus (bonus.id)}
                <li>
                  <strong>{bonus.label}</strong> <span class="text-muted-foreground">(+{bonus.points})</span>
                  <span class="block text-sm text-muted-foreground">{bonus.description}</span>
                </li>
              {/each}
            </ul>
          {/if}
        </div>
        <div>
          <h4 class="font-display text-lg font-bold tracking-tight uppercase">Locked rules</h4>
          <p class="mt-1 text-sm text-muted-foreground">
            Every Universe rule is frozen at these values for the whole challenge. The engine rejects changes.
          </p>
          <ul class="detail-list">
            {#each UNIVERSE_SETTING_DEFINITIONS as setting (setting.key)}
              <li class="flex items-baseline justify-between gap-3">
                <span>{setting.label}</span>
                <Badge tone="neutral">{lockedValueLabel(setting.key, selectedDefinition.lockedSettings[setting.key])}</Badge>
              </li>
            {/each}
          </ul>
          <h4 class="font-display mt-4 text-lg font-bold tracking-tight uppercase">How you're graded</h4>
          <ul class="detail-list">
            {#each selectedDefinition.grading.categories as category (category.id)}
              <li class="flex items-baseline justify-between gap-3">
                <span>{category.label}<span class="block text-sm text-muted-foreground">{category.description}</span></span>
                <span class="font-mono">{category.maxPoints} pts</span>
              </li>
            {/each}
          </ul>
        </div>
      </div>
    </Panel>
  {:else}
    <EmptyState title="Pick a scenario" message="Choose a disaster above to see its objectives, locked rules, and grading." />
  {/if}
</div>

<style>
  .scenario-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(17rem, 1fr));
    gap: 0.75rem;
  }
  .scenario-pick {
    display: block;
    width: 100%;
    border: 0;
    background: none;
    color: inherit;
    cursor: pointer;
    padding: 0;
    text-align: left;
  }
  .scenario-card:has(.scenario-pick[aria-pressed='true']) {
    outline: 2px solid var(--mode-rebuild, var(--color-primary));
    outline-offset: -2px;
  }
  .objective-list,
  .detail-list {
    display: grid;
    gap: 0.25rem;
    list-style: none;
    margin: 0.5rem 0 0;
    padding: 0;
    font-size: 0.9375rem;
  }
  .detail-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(17rem, 1fr));
    gap: 1.25rem;
  }
  .name-input {
    max-width: 100%;
  }
</style>
