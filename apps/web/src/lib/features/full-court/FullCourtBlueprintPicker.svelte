<script lang="ts">
  import {
    FULL_COURT_HISTORICAL_PRESETS,
    type SaveFullCourtBlueprintOptions,
  } from '@hoop-rush/application/full-court';
  import {
    FULL_COURT_BLUEPRINT_MAX_NAME_LENGTH,
    fullCourtBlueprintNameKey,
    fullCourtBlueprintNameSchema,
    type FullCourtBlueprint,
    type FullCourtBlueprintHierarchy,
    type FullCourtBlueprintRoleKey,
    type FullCourtTactics,
    type SimulationPlayer,
  } from '@hoop-rush/data-contracts';
  import {
    buildFullCourtBlueprintHierarchy,
    resolveFullCourtBlueprintHierarchy,
    type FullCourtBlueprintBindingPreview,
    type FullCourtBlueprintRotationRef,
  } from '@hoop-rush/engine';
  import { onMount } from 'svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import { formatPositions } from '#lib/player-positions.js';
  import { FULL_COURT_SELECT_CLASS } from './full-court-controls.ts';
  import {
    fullCourtOffensiveHierarchy,
    fullCourtTacticsSummary,
    type FullCourtOffensiveHierarchyDraft,
  } from './full-court-coaching-presenter.ts';

  const CONTROL_CLASS = FULL_COURT_SELECT_CLASS.replace('mt-1 ', '');
  const DEFAULT_PRESET_KEY = `historical:${FULL_COURT_HISTORICAL_PRESETS[0].id}`;

  const ROLE_LABELS: Record<FullCourtBlueprintRoleKey, string> = {
    primary: 'Primary',
    secondary: 'Second option',
    floorGeneral: 'Floor general',
  };

  let {
    tactics,
    roster = undefined,
    rotation = undefined,
    hierarchy = undefined,
    disabled = false,
    onApplyTactics,
    onApplyBlueprint = undefined,
    onListBlueprints,
    onSaveBlueprint,
    onRemoveBlueprint,
  }: {
    tactics: FullCourtTactics;
    roster?: readonly SimulationPlayer[];
    rotation?: FullCourtBlueprintRotationRef;
    hierarchy?: FullCourtOffensiveHierarchyDraft;
    disabled?: boolean;
    onApplyTactics: (tactics: FullCourtTactics, label: string) => void;
    onApplyBlueprint?: (
      blueprint: FullCourtBlueprint,
      preview: FullCourtBlueprintBindingPreview,
    ) => void;
    onListBlueprints?: () => Promise<FullCourtBlueprint[]>;
    onSaveBlueprint?: (
      name: string,
      tactics: FullCourtTactics,
      options?: SaveFullCourtBlueprintOptions,
    ) => Promise<FullCourtBlueprint>;
    onRemoveBlueprint?: (name: string) => Promise<void>;
  } = $props();

  let blueprints = $state.raw<FullCourtBlueprint[]>([]);
  let selectedKey = $state(DEFAULT_PRESET_KEY);
  let blueprintName = $state('');
  let libraryLoading = $state(false);
  let libraryBusy = $state(false);
  let libraryError = $state<string | null>(null);
  let libraryMessage = $state<string | null>(null);
  let confirmingRemoveName = $state<string | null>(null);
  let mounted = false;

  const selectedHistorical = $derived(
    selectedKey.startsWith('historical:')
      ? (FULL_COURT_HISTORICAL_PRESETS.find(
          (preset) => preset.id === selectedKey.slice('historical:'.length),
        ) ?? null)
      : null,
  );
  const selectedBlueprint = $derived(
    selectedKey.startsWith('blueprint:')
      ? (blueprints.find((item) => item.name === selectedKey.slice('blueprint:'.length)) ?? null)
      : null,
  );
  const selectedPreview = $derived.by((): FullCourtBlueprintBindingPreview | null => {
    if (selectedBlueprint?.hierarchy === undefined || roster === undefined || roster.length < 5) {
      return null;
    }
    try {
      return resolveFullCourtBlueprintHierarchy({ blueprint: selectedBlueprint, roster, rotation });
    } catch {
      return null;
    }
  });
  /** One plain line: who the saved roles would set on this roster. */
  const roleSummary = $derived.by((): string | null => {
    if (selectedPreview === null) {
      return selectedBlueprint?.hierarchy === undefined
        ? null
        : 'Includes scoring roles matched to your roster when applied.';
    }
    const parts = selectedPreview.bindings.map((binding) =>
      binding.player === null
        ? `${ROLE_LABELS[binding.role]}: no fit`
        : `${ROLE_LABELS[binding.role]}: ${binding.player.displayName} (${formatPositions(binding.player.positions)})`,
    );
    return parts.length === 0 ? null : `Scoring roles — ${parts.join(' · ')}`;
  });
  /** Roles worth saving with the tactics, when the draft has valid assignments. */
  const draftHierarchy = $derived.by((): FullCourtBlueprintHierarchy | undefined => {
    if (hierarchy === undefined || roster === undefined || roster.length < 5) return undefined;
    const contractHierarchy = fullCourtOffensiveHierarchy(hierarchy);
    if (contractHierarchy === undefined) return undefined;
    try {
      return buildFullCourtBlueprintHierarchy({ hierarchy: contractHierarchy, roster, rotation });
    } catch {
      return undefined;
    }
  });

  const parsedName = $derived(fullCourtBlueprintNameSchema.safeParse(blueprintName));
  const duplicateName = $derived(
    blueprintName.trim().length > 0 &&
      blueprints.some(
        (item) => fullCourtBlueprintNameKey(item.name) === fullCourtBlueprintNameKey(blueprintName),
      ),
  );
  const selectedTactics = $derived(selectedHistorical?.tactics ?? selectedBlueprint?.tactics);
  const tacticChips = $derived(
    selectedTactics === undefined
      ? []
      : fullCourtTacticsSummary(selectedTactics, true).split(' · '),
  );

  async function loadBlueprints(): Promise<void> {
    if (onListBlueprints === undefined) return;
    libraryLoading = true;
    libraryError = null;
    try {
      const loaded = await onListBlueprints();
      if (mounted) blueprints = loaded;
    } catch (error) {
      if (mounted) {
        libraryError =
          error instanceof Error ? error.message : 'Saved strategies could not be loaded.';
      }
    } finally {
      if (mounted) libraryLoading = false;
    }
  }

  onMount(() => {
    mounted = true;
    if (onListBlueprints !== undefined) void loadBlueprints();
    return () => {
      mounted = false;
    };
  });

  function clearNotices(): void {
    confirmingRemoveName = null;
    libraryError = null;
    libraryMessage = null;
  }

  /** Applies the preset in one step: tactics, plus saved scoring roles when matched. */
  function applySelected(): void {
    if (disabled || libraryBusy) return;
    if (selectedHistorical !== null) {
      onApplyTactics({ ...selectedHistorical.tactics }, selectedHistorical.name);
      clearNotices();
      return;
    }
    if (selectedBlueprint !== null) {
      if (onApplyBlueprint !== undefined && selectedPreview !== null) {
        onApplyBlueprint(selectedBlueprint, selectedPreview);
      } else {
        onApplyTactics({ ...selectedBlueprint.tactics }, selectedBlueprint.name);
      }
      clearNotices();
    }
  }

  async function saveBlueprint(): Promise<void> {
    if (onSaveBlueprint === undefined || disabled || libraryBusy || libraryLoading) return;
    if (!parsedName.success || duplicateName) return;
    libraryBusy = true;
    clearNotices();
    try {
      const created = await onSaveBlueprint(
        parsedName.data,
        { ...tactics },
        draftHierarchy === undefined ? undefined : { hierarchy: draftHierarchy },
      );
      if (!mounted) return;
      const key = fullCourtBlueprintNameKey(created.name);
      const index = blueprints.findIndex((item) => fullCourtBlueprintNameKey(item.name) > key);
      blueprints =
        index === -1
          ? [...blueprints, created]
          : [...blueprints.slice(0, index), created, ...blueprints.slice(index)];
      selectedKey = `blueprint:${created.name}`;
      blueprintName = '';
      libraryMessage =
        created.hierarchy === undefined
          ? `Saved "${created.name}".`
          : `Saved "${created.name}" with its scoring roles.`;
    } catch (error) {
      if (mounted) {
        libraryError = error instanceof Error ? error.message : 'The strategy could not be saved.';
      }
    } finally {
      if (mounted) libraryBusy = false;
    }
  }

  async function confirmRemove(): Promise<void> {
    if (
      onRemoveBlueprint === undefined ||
      confirmingRemoveName === null ||
      disabled ||
      libraryBusy
    ) {
      return;
    }
    const targetName = confirmingRemoveName;
    libraryBusy = true;
    clearNotices();
    try {
      await onRemoveBlueprint(targetName);
      if (!mounted) return;
      blueprints = blueprints.filter((item) => item.name !== targetName);
      confirmingRemoveName = null;
      selectedKey = DEFAULT_PRESET_KEY;
      libraryMessage = `Removed "${targetName}".`;
    } catch (error) {
      if (mounted) {
        libraryError =
          error instanceof Error ? error.message : 'The strategy could not be removed.';
      }
    } finally {
      if (mounted) libraryBusy = false;
    }
  }

  function handleNameKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Enter' || event.isComposing) return;
    event.preventDefault();
    event.stopPropagation();
    void saveBlueprint();
  }
</script>

<div class="flex flex-col gap-3" data-testid="full-court-strategy-presets">
  <div
    class="grid gap-4 {onSaveBlueprint !== undefined
      ? 'lg:grid-cols-2 lg:items-start lg:gap-6'
      : ''}"
  >
    <div class="min-w-0">
      <div class="flex flex-wrap items-baseline justify-between gap-1">
        <label class="ui-label" for="full-court-strategy-preset">Strategy preset</label>
        {#if libraryLoading}
          <span class="ui-micro" role="status">Loading saved…</span>
        {/if}
      </div>

      <div class="mt-2 flex flex-col gap-2 sm:flex-row sm:items-center">
        <select
          id="full-court-strategy-preset"
          class="{CONTROL_CLASS} sm:flex-1"
          value={selectedKey}
          disabled={disabled || libraryBusy}
          onchange={(event) => {
            selectedKey = event.currentTarget.value;
            clearNotices();
          }}
        >
          <optgroup label="Historical presets">
            {#each FULL_COURT_HISTORICAL_PRESETS as preset (preset.id)}
              <option value="historical:{preset.id}">{preset.name}</option>
            {/each}
          </optgroup>
          {#if blueprints.length > 0}
            <optgroup label="Saved strategies">
              {#each blueprints as blueprint (blueprint.name)}
                <option value="blueprint:{blueprint.name}">{blueprint.name}</option>
              {/each}
            </optgroup>
          {/if}
        </select>

        <div class="flex shrink-0 flex-wrap items-center gap-1.5">
          <Button
            type="button"
            tone="primary"
            size="sm"
            disabled={disabled || libraryBusy || selectedTactics === undefined}
            onclick={applySelected}
          >
            Apply preset
          </Button>
          {#if selectedBlueprint !== null && onRemoveBlueprint !== undefined}
            <Button
              type="button"
              tone="ghost"
              size="sm"
              disabled={disabled || libraryBusy}
              onclick={() => {
                confirmingRemoveName = selectedBlueprint.name;
                libraryError = null;
                libraryMessage = null;
              }}
            >
              Remove
            </Button>
          {/if}
        </div>
      </div>

      {#if selectedHistorical !== null}
        <p class="mt-2 text-xs leading-relaxed text-muted-foreground">
          {selectedHistorical.description}
        </p>
      {/if}
      {#if tacticChips.length > 0}
        <div class="mt-2 flex flex-wrap gap-1.5" aria-label="Preset tactics">
          {#each tacticChips as part (part)}
            <span
              class="rounded-md border border-line-soft bg-surface-2 px-2 py-0.5 font-mono text-[10px] font-semibold tracking-wide text-muted-foreground uppercase"
            >
              {part}
            </span>
          {/each}
        </div>
      {/if}
      {#if roleSummary !== null}
        <p class="ui-micro mt-1.5 text-muted-foreground" role="status">{roleSummary}</p>
      {/if}
      {#if selectedBlueprint !== null}
        <p class="ui-micro mt-1 text-muted-foreground">
          Applying keeps your starters, closing lineup and minute targets.
        </p>
      {/if}
    </div>

    {#if onSaveBlueprint !== undefined}
      <div class="min-w-0 max-lg:border-t max-lg:border-line-soft max-lg:pt-3">
        <label class="ui-label block" for="full-court-blueprint-name">Save current tactics</label>
        <div class="mt-2 flex flex-col gap-2 sm:flex-row sm:items-center">
          <input
            id="full-court-blueprint-name"
            type="text"
            maxlength={FULL_COURT_BLUEPRINT_MAX_NAME_LENGTH}
            placeholder="Name this strategy…"
            class="{CONTROL_CLASS} sm:flex-1"
            bind:value={blueprintName}
            disabled={disabled || libraryBusy || libraryLoading}
            oninput={() => {
              libraryError = null;
              libraryMessage = null;
            }}
            onkeydown={handleNameKeydown}
          />
          <Button
            type="button"
            tone="secondary"
            size="sm"
            class="shrink-0"
            loading={libraryBusy}
            disabled={disabled ||
              libraryBusy ||
              libraryLoading ||
              !parsedName.success ||
              duplicateName}
            onclick={() => void saveBlueprint()}
          >
            Save strategy
          </Button>
        </div>
        <p class="ui-micro mt-1.5 text-muted-foreground">
          {draftHierarchy === undefined
            ? 'Saves the tactic settings shown above.'
            : 'Saves the tactic settings and your scoring roles.'}
        </p>
        {#if duplicateName}
          <p class="mt-1 text-xs font-semibold text-negative">
            A strategy with this name already exists. Choose another name.
          </p>
        {/if}
      </div>
    {:else if onListBlueprints !== undefined && !libraryLoading && blueprints.length === 0}
      <p class="ui-micro">No saved strategies yet.</p>
    {/if}
  </div>

  {#if confirmingRemoveName !== null}
    <div
      class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-negative/40 bg-negative/10 px-3 py-2"
      role="region"
      aria-label="Confirm strategy removal"
    >
      <p class="text-xs font-semibold text-foreground">
        Remove "{confirmingRemoveName}" from saved strategies?
      </p>
      <div class="flex items-center gap-2">
        <Button
          type="button"
          tone="danger"
          size="sm"
          loading={libraryBusy}
          disabled={disabled || libraryBusy}
          onclick={() => void confirmRemove()}
        >
          Confirm remove
        </Button>
        <Button
          type="button"
          tone="ghost"
          size="sm"
          disabled={disabled || libraryBusy}
          onclick={() => (confirmingRemoveName = null)}
        >
          Cancel
        </Button>
      </div>
    </div>
  {/if}

  {#if libraryError !== null}
    <Alert tone="danger">{libraryError}</Alert>
  {/if}
  {#if libraryMessage !== null}
    <p class="text-xs font-semibold text-positive" role="status">{libraryMessage}</p>
  {/if}
</div>
