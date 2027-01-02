<script lang="ts">
  import {
    UNIVERSE_AUTOMATION_PRESETS,
    UNIVERSE_DEFAULT_AUTOMATION_SETTINGS,
    UNIVERSE_TRAINING_STAFF_QUALITIES,
    universeAutomationPresetIdOf,
    type UniverseAutomationSettings,
    type UniverseSettings,
    type UniverseTrainingStaffQuality,
  } from '@hoop-rush/data-contracts';
  import { rebuildRushDefinitionForState, resolveUniverseSettings } from '@hoop-rush/engine';
  // Effective-rules bridge: locked rule ids decide which of the nine
  // settings this run may retune (Rebuild Rush locks all nine).
  import { fullRosterLockedRuleIdsForState } from '@hoop-rush/application/universe';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import DialogShell from '#lib/components/ui/DialogShell.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import type { FranchiseController } from '#lib/franchise/app-controller.svelte.ts';
  import { settingRows } from './view-models.ts';

  let { controller }: { controller: FranchiseController } = $props();

  const run = $derived(controller.state);
  const resolved = $derived(run === null ? null : resolveUniverseSettings(run));
  const values: UniverseSettings | null = $derived(resolved?.values ?? null);
  const definition = $derived(run === null ? null : rebuildRushDefinitionForState(run));
  const isRebuild = $derived(run?.challenge !== undefined);
  // Setting key -> shared rule id (mirror of the bridge's mapping).
  const settingRuleIds: Record<string, string> = {
    historyDrift: 'progression.historyDrift',
    injuryFrequency: 'health.injuryFrequency',
    injurySeverity: 'health.injurySeverity',
    injuryDuration: 'health.injuryDuration',
    fatigueAccumulation: 'health.fatigueAccumulation',
    incomingTradeOffers: 'economy.incomingTradeOffers',
    draftClassQuality: 'progression.draftClassQuality',
    playerGrowth: 'progression.playerGrowth',
    rivalTradeStandards: 'economy.rivalTradeStandards',
  };
  const lockedSettingKeys = $derived.by((): ReadonlySet<string> => {
    const current = controller.state;
    if (current === null) return new Set<string>();
    const lockedRuleIds = fullRosterLockedRuleIdsForState(current) as readonly string[];
    return new Set(
      Object.entries(settingRuleIds)
        .filter(([, ruleId]) => lockedRuleIds.includes(ruleId))
        .map(([key]) => key),
    );
  });
  const rows = $derived(
    values === null
      ? []
      : settingRows(values, {
          lockedKeys: lockedSettingKeys,
          lockReason: isRebuild
            ? definition === null
              ? 'Locked by this Rebuild Rush scenario.'
              : `${definition.title} locks every rule for this challenge.`
            : undefined,
        }),
  );
  const editableRows = $derived(rows.filter((row) => !row.locked));
  const lockedRows = $derived(rows.filter((row) => row.locked));
  const automation: UniverseAutomationSettings = $derived({ ...UNIVERSE_DEFAULT_AUTOMATION_SETTINGS, ...(run?.automation ?? {}) });
  const currentPreset = $derived(universeAutomationPresetIdOf(automation));
  const staffQuality: UniverseTrainingStaffQuality = $derived(run?.healthSettings?.trainingStaffQuality ?? 'standard');
  const saveName = $derived(controller.summaries.find((summary) => summary.runId === run?.runId)?.name ?? '');

  let renameDraft = $state('');
  let renameSeededFor = $state<string | null>(null);
  let deleteOpen = $state(false);

  $effect(() => {
    const runId = controller.state?.runId;
    if (runId !== undefined && renameSeededFor !== runId) {
      renameSeededFor = runId;
      renameDraft = saveName;
    }
  });

  async function applySetting(key: string, value: number): Promise<void> {
    await controller.dispatch({ type: 'set-hot-seat-universe-settings', settings: { [key]: value } as never }, 'Saving rules');
  }

  async function applyAutomation(patch: Partial<UniverseAutomationSettings>): Promise<void> {
    await controller.dispatch({ type: 'set-hot-seat-automation-settings', settings: { ...automation, ...patch } }, 'Saving staff policy');
  }

  async function applyStaffQuality(quality: UniverseTrainingStaffQuality): Promise<void> {
    await controller.dispatch({ type: 'set-hot-seat-health-settings', trainingStaffQuality: quality }, 'Saving health settings');
  }
</script>

{#if run !== null && values !== null}
  <div class="grid gap-4">
    <Panel as="section" padding="md" aria-label="Universe settings">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div class="min-w-0">
          <h3 class="font-display text-xl font-bold tracking-tight uppercase">Universe rules</h3>
          <p class="mt-1 max-w-2xl text-sm text-muted-foreground">
            These nine rules live in your save and drive the simulation — injury rates, trade appetite, growth, draft quality, and how far
            history can drift. Editable rules apply from the next game or market check; creation-only rules and Rebuild Rush scenario locks
            stay fixed, and the engine enforces both.
          </p>
        </div>
        {#if isRebuild}
          <Badge tone="accent">Scenario-locked</Badge>
        {:else}
          <Badge tone="neutral">{editableRows.length} editable · {lockedRows.length} fixed</Badge>
        {/if}
      </div>

      <div class="settings-list mt-4">
        {#each rows as row (row.key)}
          <div class="setting-row" data-locked={row.locked || undefined}>
            <div class="min-w-0 flex-1">
              <p class="flex flex-wrap items-center gap-2 font-semibold">
                {row.label}
                {#if row.locked}<Badge tone="accent">Locked</Badge>{/if}
                {#if row.stopLabel !== null}<Badge tone="neutral">{row.stopLabel}</Badge>{/if}
              </p>
              <p class="mt-0.5 text-sm text-muted-foreground">{row.help}</p>
              {#if row.lockReason !== null}
                <p class="mt-0.5 text-sm text-muted-foreground">{row.lockReason}</p>
              {/if}
              <p class="mt-0.5 text-sm text-muted-foreground">
                {row.minLabel} → {row.maxLabel}
              </p>
            </div>
            <div class="setting-control">
              <label class="sr-only" for={`setting-${row.key}`}>{row.label} value</label>
              <input
                id={`setting-${row.key}`}
                type="range"
                min={row.min}
                max={row.max}
                step={row.step}
                value={row.value}
                disabled={row.locked || controller.isBusy}
                onchange={(event) => void applySetting(row.key, Number((event.currentTarget as HTMLInputElement).value))}
              />
              <span class="setting-value" aria-live="polite">
                {row.value}{row.unit ?? ''}
              </span>
            </div>
          </div>
        {/each}
      </div>
    </Panel>

    <Panel as="section" padding="md" aria-label="Health settings">
      <h3 class="font-display text-xl font-bold tracking-tight uppercase">Health staff</h3>
      <p class="mt-1 max-w-2xl text-sm text-muted-foreground">
        Injury frequency follows the Universe rules slider above and stays in sync with it. Training staff quality shapes recovery — unless
        your hired performance staff already sets it.
      </p>
      <label class="mt-3 grid max-w-xs gap-1 text-sm font-semibold">
        Training staff quality
        <select
          class="sel-input"
          value={staffQuality}
          disabled={controller.isBusy}
          onchange={(event) => void applyStaffQuality((event.currentTarget as HTMLSelectElement).value as UniverseTrainingStaffQuality)}
        >
          {#each UNIVERSE_TRAINING_STAFF_QUALITIES as quality (quality)}
            <option value={quality}>{quality}</option>
          {/each}
        </select>
      </label>
    </Panel>

    <Panel as="section" padding="md" aria-label="Automation settings">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div class="min-w-0">
          <h3 class="font-display text-xl font-bold tracking-tight uppercase">Staff automation</h3>
          <p class="mt-1 max-w-2xl text-sm text-muted-foreground">
            Delegate routine work to your staff. Presets are bundles of the same individual duties below — tweaking one duty simply reads
            back as a custom mix.
          </p>
        </div>
        <Badge tone="neutral">Current: {currentPreset.replaceAll('-', ' ')}</Badge>
      </div>

      <div class="mt-3 flex flex-wrap gap-2">
        {#each UNIVERSE_AUTOMATION_PRESETS as preset (preset.id)}
          <Button
            size="sm"
            variant={currentPreset === preset.id ? 'action' : 'surface'}
            tone={currentPreset === preset.id ? 'primary' : 'default'}
            disabled={controller.isBusy}
            onclick={() => void applyAutomation({ ...preset.settings })}
          >
            {preset.label}
          </Button>
        {/each}
      </div>
      <p class="mt-2 text-sm text-muted-foreground">
        {UNIVERSE_AUTOMATION_PRESETS.find((preset) => preset.id === currentPreset)?.description ?? 'A custom mix of staff duties.'}
      </p>

      <div class="auto-grid mt-4">
        <label
          ><input
            type="checkbox"
            checked={automation.autoDraft}
            disabled={controller.isBusy}
            onchange={(e) => void applyAutomation({ autoDraft: (e.currentTarget as HTMLInputElement).checked })}
          /> Staff runs the lottery &amp; draft</label
        >
        <label
          ><input
            type="checkbox"
            checked={automation.autoRotation}
            disabled={controller.isBusy}
            onchange={(e) => void applyAutomation({ autoRotation: (e.currentTarget as HTMLInputElement).checked })}
          /> Staff keeps rotation &amp; minutes in sync</label
        >
        <label
          ><input
            type="checkbox"
            checked={automation.autoHealth}
            disabled={controller.isBusy}
            onchange={(e) => void applyAutomation({ autoHealth: (e.currentTarget as HTMLInputElement).checked })}
          /> Staff manages rest &amp; fatigued players</label
        >
        <label
          ><input
            type="checkbox"
            checked={automation.autoProgression}
            disabled={controller.isBusy}
            onchange={(e) => void applyAutomation({ autoProgression: (e.currentTarget as HTMLInputElement).checked })}
          /> Staff runs progression &amp; retirements</label
        >
        <label
          ><input
            type="checkbox"
            checked={automation.autoNextSeason}
            disabled={controller.isBusy}
            onchange={(e) => void applyAutomation({ autoNextSeason: (e.currentTarget as HTMLInputElement).checked })}
          /> Staff rolls into the next season</label
        >
        <label
          ><input
            type="checkbox"
            checked={automation.autoCompleteOffseason}
            disabled={controller.isBusy}
            onchange={(e) => void applyAutomation({ autoCompleteOffseason: (e.currentTarget as HTMLInputElement).checked })}
          /> Staff completes the offseason desk</label
        >
        <label
          ><input
            type="checkbox"
            checked={automation.pauseOnLiveOffer}
            disabled={controller.isBusy}
            onchange={(e) => void applyAutomation({ pauseOnLiveOffer: (e.currentTarget as HTMLInputElement).checked })}
          /> Pause sim batches for new offers</label
        >
        <label
          ><input
            type="checkbox"
            checked={automation.autoDevelopmentFocus}
            disabled={controller.isBusy}
            onchange={(e) => void applyAutomation({ autoDevelopmentFocus: (e.currentTarget as HTMLInputElement).checked })}
          /> Staff picks the development focus</label
        >
        <label>
          Incoming offers
          <select
            class="sel-input"
            value={automation.incomingOffers}
            disabled={controller.isBusy}
            onchange={(e) => void applyAutomation({ incomingOffers: (e.currentTarget as HTMLSelectElement).value as never })}
          >
            <option value="review">Review every offer</option>
            <option value="decline-unneeded">Decline unneeded</option>
            <option value="decline-all">Decline all</option>
            <option value="auto-accept">Auto-accept bargains</option>
          </select>
        </label>
        <label>
          Staff aggressiveness
          <select
            class="sel-input"
            value={automation.aggressiveness}
            disabled={controller.isBusy}
            onchange={(e) => void applyAutomation({ aggressiveness: (e.currentTarget as HTMLSelectElement).value as never })}
          >
            <option value="conservative">Conservative</option>
            <option value="balanced">Balanced</option>
            <option value="aggressive">Aggressive</option>
          </select>
        </label>
      </div>
    </Panel>

    <Panel as="section" padding="md" aria-label="Save management">
      <h3 class="font-display text-xl font-bold tracking-tight uppercase">This save</h3>
      <div class="mt-3 flex flex-wrap items-end gap-2">
        <label class="grid gap-1 text-sm font-semibold">
          Save name
          <input class="name-input" type="text" maxlength="64" bind:value={renameDraft} />
        </label>
        <Button
          variant="surface"
          disabled={controller.isBusy || renameDraft.trim() === '' || renameDraft.trim() === saveName}
          onclick={() => void controller.renameRun(run.runId, renameDraft.trim())}
        >
          Rename save
        </Button>
        <Button variant="surface" disabled={controller.isBusy} onclick={() => controller.backToShelf()}>Back to saves</Button>
        <Button tone="danger" disabled={controller.isBusy} onclick={() => (deleteOpen = true)}>Delete save</Button>
      </div>
      <p class="mt-2 text-sm text-muted-foreground">
        Every move auto-saves to this device before it shows on screen. Deleting a save keeps your Rebuild Rush scenario records.
      </p>
    </Panel>

    <DialogShell bind:open={deleteOpen} title="Delete this save?" size="sm">
      <p>“{saveName || 'This save'}” will be permanently deleted from this device. Your scenario records are kept.</p>
      {#snippet footer()}
        <Button variant="surface" onclick={() => (deleteOpen = false)}>Keep save</Button>
        <Button
          tone="danger"
          onclick={() => {
            deleteOpen = false;
            void controller.deleteRun(run.runId);
          }}
        >
          Delete save
        </Button>
      {/snippet}
    </DialogShell>
  </div>
{/if}

<style>
  .sel-input,
  .name-input {
    max-width: 100%;
  }
  .name-input {
    min-width: 16rem;
  }
  .settings-list {
    display: grid;
    gap: 0.5rem;
  }
  .setting-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.75rem 1.25rem;
    border: 1px solid var(--color-line-soft);
    border-radius: var(--ui-control-radius-sm);
    padding: 0.625rem 0.75rem;
  }
  .setting-row[data-locked] {
    opacity: 0.75;
  }
  .setting-control {
    display: flex;
    align-items: center;
    gap: 0.625rem;
    margin-left: auto;
  }
  .setting-control input[type='range'] {
    width: 11rem;
    max-width: 42vw;
  }
  .setting-value {
    min-width: 3.25rem;
    font-family: var(--font-mono);
    font-size: 0.875rem;
    text-align: right;
  }
  .auto-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(15rem, 1fr));
    gap: 0.5rem 1rem;
  }
  .auto-grid label {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 0.9375rem;
  }
</style>
