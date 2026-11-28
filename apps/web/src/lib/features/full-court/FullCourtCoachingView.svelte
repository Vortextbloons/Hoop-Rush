<script lang="ts">
  import type { CapRushSourcePlayer } from '@hoop-rush/data-contracts';
  import { fullCourtLineupFitReport } from '@hoop-rush/engine';
  import type { SaveFullCourtBlueprintOptions } from '@hoop-rush/application/full-court';
  import type {
    FullCourtBlueprint,
    FullCourtCoachingPlan,
    FullCourtCoachingRule,
    FullCourtTactics,
    FullCourtTeamHealth,
    SimulationPlayer,
  } from '@hoop-rush/data-contracts';
  import type { FullCourtBlueprintBindingPreview } from '@hoop-rush/engine';
  import { untrack } from 'svelte';
  import ActionRow from '#lib/components/ui/ActionRow.svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SectionHeading from '#lib/components/ui/SectionHeading.svelte';
  import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
  import FullCourtBlueprintPicker from './FullCourtBlueprintPicker.svelte';
  import FullCourtClosingFiveEditor from './FullCourtClosingFiveEditor.svelte';
  import FullCourtCourtLineup from './FullCourtCourtLineup.svelte';
  import FullCourtMinutesBoard from './FullCourtMinutesBoard.svelte';
  import FullCourtPlaymakingPanel from './FullCourtPlaymakingPanel.svelte';
  import FullCourtReadOnlyGamePlan from './FullCourtReadOnlyGamePlan.svelte';
  import FullCourtRotationLadder from './FullCourtRotationLadder.svelte';
  import FullCourtRuleEditor from './FullCourtRuleEditor.svelte';
  import FullCourtTacticsPanel from './FullCourtTacticsPanel.svelte';
  import FullCourtUnitPlanner from './FullCourtUnitPlanner.svelte';
  import type { FullCourtArt } from './full-court-art.ts';
  import {
    FULL_COURT_MAX_UNITS,
    FULL_COURT_MINUTE_TOTAL,
    activeRotationForBlueprint,
    applyFullCourtBlueprintToDraft,
    fullCourtCoachingPlan,
    fullCourtCoachingSignature,
    fullCourtMinuteGapMessage,
    fullCourtMinuteSummary,
    fullCourtRotationPreviewDraft,
    fullCourtTeamMinutes,
    validateFullCourtCoachingDraft,
    type FullCourtCoachingDraft,
    type FullCourtOffensiveHierarchyDraft,
    type FullCourtRotationMode,
  } from './full-court-coaching-presenter.ts';
  import {
    addFullCourtRule,
    addFullCourtUnit,
    copyFullCourtStaffMinutes,
    defaultFullCourtCoachingEditorSnapshot,
    fullCourtCoachingEditorSnapshot,
    moveFullCourtRule,
    rebalanceFullCourtDraftMinutes,
    removeFullCourtRule,
    removeFullCourtUnit,
    renameFullCourtUnit,
    replaceFullCourtTactics,
    setFullCourtBallMovement,
    setFullCourtClosingFive,
    setFullCourtHierarchyRole,
    setFullCourtMinutes,
    setFullCourtPlaymakingRole,
    setFullCourtRotationMode,
    setFullCourtShotEmphasis,
    setFullCourtStarter,
    setFullCourtUnitLineup,
    setFullCourtUnitMinutes,
    setFullCourtUnitRole,
    toggleFullCourtClosingFive,
    toggleFullCourtMinuteLock,
    updateFullCourtRule,
    updateFullCourtTactics,
    useFullCourtUnitAsClosingFive,
    type FullCourtCoachingEditorSnapshot,
    type FullCourtPlaymakingRole,
  } from './full-court-coaching-editor.ts';

  import { LINEUP_FINDING_LABELS } from './full-court-scout-labels';

  let {
    roster,
    defaultRotation,
    scoutedRoster = null,
    plan,
    busy,
    onSave,
    onDirtyChange,
    workspace = $bindable('plan'),
    onListBlueprints,
    onSaveBlueprint,
    onRemoveBlueprint,
    readOnly = false,
    opponent = null,
    leagueThreePointShare = null,
    health = null,
    dayOffset = null,
    art = null,
  }: {
    roster: readonly SimulationPlayer[];
    scoutedRoster?: readonly CapRushSourcePlayer[] | null;
    defaultRotation: NonNullable<FullCourtCoachingPlan['rotation']>;
    plan: FullCourtCoachingPlan;
    busy: boolean;
    onSave: (plan: FullCourtCoachingPlan) => Promise<boolean>;
    onDirtyChange?: (dirty: boolean) => void;
    workspace?: (typeof WORKSPACES)[number]['id'];
    onListBlueprints?: () => Promise<FullCourtBlueprint[]>;
    onSaveBlueprint?: (
      name: string,
      tactics: FullCourtTactics,
      options?: SaveFullCourtBlueprintOptions,
    ) => Promise<FullCourtBlueprint>;
    onRemoveBlueprint?: (name: string) => Promise<void>;
    readOnly?: boolean;
    leagueThreePointShare?: number | null;
    opponent?: { displayName: string; roster: readonly SimulationPlayer[] } | null;
    health?: FullCourtTeamHealth | null;
    dayOffset?: number | null;
    art?: FullCourtArt | null;
  } = $props();

  const ROTATION_OPTIONS = [
    { value: 'automatic', label: 'Staff plan' },
    { value: 'custom', label: 'My plan' },
  ] as const satisfies readonly { value: FullCourtRotationMode; label: string }[];

  const rosterIds = $derived(roster.map((player) => player.playerId));
  const initialEditor = untrack(() =>
    fullCourtCoachingEditorSnapshot(plan, defaultRotation, rosterIds),
  );
  let draft = $state<FullCourtCoachingDraft>(initialEditor.draft);
  let savedSignature = $state(initialEditor.savedSignature);
  let readHandler = $state(initialEditor.readHandler);
  let lockedMinutes = $state<string[]>([]);
  let saving = $state(false);
  let saveError = $state<string | null>(null);
  let savedMessage = $state<string | null>(null);
  let announcement = $state('');

  // The Team tab keeps this editor mounted across runs, so a new roster has to
  // seed a new draft. An in-place plan change keeps local work; Discard reloads it.
  const rosterKey = $derived(rosterIds.join('\u0000'));
  let seededRoster = $state(untrack(() => rosterKey));
  $effect(() => {
    if (rosterKey === seededRoster) return;
    untrack(() => {
      seededRoster = rosterKey;
      applySnapshot(fullCourtCoachingEditorSnapshot(plan, defaultRotation, rosterIds));
    });
  });

  const validation = $derived(validateFullCourtCoachingDraft(draft, rosterIds));
  const locked = $derived(readOnly || busy || saving);
  const editingRotation = $derived(draft.rotationMode === 'custom');
  const minutes = $derived(
    fullCourtTeamMinutes(
      fullCourtRotationPreviewDraft(draft, defaultRotation),
      roster,
      plan,
      health,
      dayOffset,
    ),
  );
  const displayedMinutes = $derived(minutes.starterMinutes + minutes.benchMinutes);
  const dirty = $derived(
    fullCourtCoachingSignature(fullCourtCoachingPlan(draft)) !== savedSignature,
  );
  $effect(() => {
    const edited = dirty;
    const notify = onDirtyChange;
    untrack(() => notify?.(edited));
  });
  const saveLabel = $derived(saving ? 'Saving…' : dirty ? 'Save plan' : 'Saved');
  const minuteGroups = $derived([
    { label: 'Starters', rows: minutes.starters, total: minutes.starterMinutes },
    { label: 'Bench', rows: minutes.bench, total: minutes.benchMinutes },
  ]);
  const blueprintRotation = $derived(activeRotationForBlueprint(draft, defaultRotation));
  const playerNames = $derived(
    new Map<string, string>(roster.map((player) => [player.playerId, player.displayName])),
  );
  const lineupNames = (ids: readonly string[]) =>
    ids.map((id) => playerNames.get(id) ?? 'Unavailable player').join(', ');
  const hasStaggerScorers = $derived(
    draft.hierarchy.primaryPlayerId !== null || draft.hierarchy.secondaryPlayerId !== null,
  );
  const rotationRows = $derived([
    ...minutes.starters,
    ...minutes.bench.filter((row) => row.minutes > 0),
  ]);
  const unavailableRotation = $derived(
    rotationRows.filter((row) => row.health?.tone === 'unavailable'),
  );
  const fatiguedRotation = $derived(rotationRows.filter((row) => row.health?.tone === 'fatigued'));
  const playersUsed = $derived(
    minutes.starters.length + minutes.bench.filter((row) => row.minutes > 0).length,
  );
  const hasHealthData = $derived(rotationRows.some((row) => row.health !== null));
  const availabilityHeadline = $derived(
    unavailableRotation.length > 0
      ? `${String(unavailableRotation.length)} unavailable`
      : fatiguedRotation.length > 0
        ? `${String(fatiguedRotation.length)} heavy load`
        : hasHealthData
          ? 'All available'
          : 'No health flags',
  );
  const availabilityNote = $derived(
    unavailableRotation.length > 0
      ? unavailableRotation.map((row) => row.player.displayName).join(', ')
      : fatiguedRotation.length > 0
        ? 'Manage minutes or rest them on game day.'
        : hasHealthData
          ? 'Rotation cleared to play.'
          : 'Availability appears once the season starts.',
  );
  const minutesGap = $derived(FULL_COURT_MINUTE_TOTAL - displayedMinutes);
  const lockedMinuteSet = $derived(new Set(lockedMinutes));
  const hierarchyRolesSet = $derived(
    [
      draft.hierarchy.primaryPlayerId,
      draft.hierarchy.secondaryPlayerId,
      draft.hierarchy.floorGeneralPlayerId,
    ].filter((playerId): playerId is string => playerId !== null).length,
  );
  const planPulse = $derived([
    {
      label: `${String(displayedMinutes)} / ${String(FULL_COURT_MINUTE_TOTAL)} min`,
      tone:
        displayedMinutes === FULL_COURT_MINUTE_TOTAL
          ? ('positive' as const)
          : displayedMinutes > FULL_COURT_MINUTE_TOTAL
            ? ('negative' as const)
            : ('accent' as const),
    },
    { label: `${String(hierarchyRolesSet)} roles`, tone: 'neutral' as const },
    { label: `${String(draft.units.length)} units`, tone: 'neutral' as const },
  ]);
  const planCheckHeadline = $derived(
    validation.valid
      ? 'Ready'
      : `${String(validation.errors.length)} ${validation.errors.length === 1 ? 'issue' : 'issues'}`,
  );
  function markEdited(): void {
    saveError = null;
    savedMessage = null;
  }

  function applyDraft(next: FullCourtCoachingDraft): void {
    if (next === draft) return;
    draft = next;
    markEdited();
  }

  function applySnapshot(snapshot: FullCourtCoachingEditorSnapshot): void {
    draft = snapshot.draft;
    savedSignature = snapshot.savedSignature;
    readHandler = snapshot.readHandler;
    lockedMinutes = [];
    saveError = null;
    savedMessage = null;
  }

  function addRule(kind: FullCourtCoachingRule['kind']): void {
    applyDraft(addFullCourtRule(draft, kind, rosterIds));
  }

  function updateRule(index: number, rule: FullCourtCoachingRule): void {
    applyDraft(updateFullCourtRule(draft, index, rule));
  }

  function removeRule(index: number): void {
    applyDraft(removeFullCourtRule(draft, index));
  }

  function moveRule(index: number, delta: number): void {
    applyDraft(moveFullCourtRule(draft, index, delta));
  }

  function applyStrategyTactics(tactics: FullCourtTactics, label: string): void {
    if (
      tactics.pace === draft.tactics.pace &&
      tactics.offense === draft.tactics.offense &&
      tactics.defense === draft.tactics.defense
    ) {
      announcement = `${label} tactics are already selected.`;
      return;
    }
    applyDraft(replaceFullCourtTactics(draft, tactics));
    announcement = `Applied ${label} tactics to draft. Save changes to use them.`;
  }

  function applyStrategyBlueprint(
    blueprint: FullCourtBlueprint,
    _preview: FullCourtBlueprintBindingPreview,
  ): void {
    const result = applyFullCourtBlueprintToDraft(draft, blueprint, roster, defaultRotation);
    if (!result.changed) {
      announcement = `${blueprint.name} strategy is already selected.`;
      return;
    }
    draft.tactics = result.draft.tactics;
    draft.hierarchy = result.draft.hierarchy;
    markEdited();
    if (!result.preview.hasHierarchy) {
      announcement = `Applied ${blueprint.name} tactics to draft. Save changes to use them.`;
      return;
    }
    const boundCount = result.preview.bindings.filter(
      (binding) => binding.playerId !== null,
    ).length;
    const fallbackCount = result.preview.bindings.filter(
      (binding) => binding.status === 'fallback',
    ).length;
    const ambiguousCount = result.preview.bindings.filter(
      (binding) => binding.status === 'ambiguous',
    ).length;
    const vacantCount = result.preview.bindings.filter(
      (binding) => binding.status === 'vacant',
    ).length;
    const qualifiers: string[] = [];
    if (fallbackCount > 0) qualifiers.push(`${String(fallbackCount)} fallback`);
    if (ambiguousCount > 0) qualifiers.push(`${String(ambiguousCount)} ambiguous`);
    if (vacantCount > 0) qualifiers.push(`${String(vacantCount)} vacant`);
    const roleLabel = `${String(boundCount)} scoring ${boundCount === 1 ? 'role' : 'roles'}`;
    announcement =
      qualifiers.length > 0
        ? `Applied ${blueprint.name} to draft (${roleLabel} bound; ${qualifiers.join(', ')}). Save changes to use them.`
        : `Applied ${blueprint.name} tactics and ${roleLabel} to draft. Save changes to use them.`;
  }

  function setRotationMode(mode: FullCourtRotationMode): void {
    applyDraft(setFullCourtRotationMode(draft, mode));
  }

  function setStarter(slot: number, playerId: string): void {
    applyDraft(setFullCourtStarter(draft, slot, playerId));
  }

  function setMinutes(playerId: string, minutes: number): void {
    draft = setFullCourtMinutes(draft, playerId, minutes);
    lastMinutesEdit = playerId;
    markEdited();
  }

  function sitPlayer(playerId: string): void {
    setMinutes(playerId, 0);
    lockedMinutes = lockedMinutes.filter((id) => id !== playerId);
    announcement = `${playerNames.get(playerId) ?? 'Player'} moved out of the rotation. Save changes to use it.`;
  }

  function toggleMinuteLock(playerId: string): void {
    lockedMinutes = toggleFullCourtMinuteLock(lockedMinutes, playerId);
  }

  function rebalanceMinutes(): void {
    draft = rebalanceFullCourtDraftMinutes(
      draft,
      rosterIds,
      defaultRotation.minuteTargets,
      lastMinutesEdit,
      lockedMinuteSet,
    );
    lastMinutesEdit = null;
    markEdited();
    announcement = 'Rotation minutes rebalanced.';
  }

  function autofillMinutes(): void {
    applyDraft(copyFullCourtStaffMinutes(draft, defaultRotation.minuteTargets));
    lockedMinutes = [];
    announcement = 'Staff minutes copied. Save changes to use them.';
  }

  function setUnitMinutes(index: number, minutes: number): void {
    applyDraft(setFullCourtUnitMinutes(draft, index, minutes));
  }

  function addUnit(): void {
    if (locked || draft.units.length >= FULL_COURT_MAX_UNITS) return;
    applyDraft(addFullCourtUnit(draft, rosterIds));
  }

  function renameUnit(index: number, name: string): void {
    applyDraft(renameFullCourtUnit(draft, index, name));
  }

  function setUnitLineup(index: number, playerIds: string[]): void {
    applyDraft(setFullCourtUnitLineup(draft, index, playerIds));
  }

  function removeUnit(index: number): void {
    applyDraft(removeFullCourtUnit(draft, index));
  }

  function useUnitAsClosingFive(index: number): void {
    const unit = draft.units[index];
    if (unit === undefined) return;
    applyDraft(useFullCourtUnitAsClosingFive(draft, index));
    announcement = `${unit.name || 'Named unit'} copied to the closing five. Save changes to use it.`;
  }

  function setHierarchyRole(
    role: keyof FullCourtOffensiveHierarchyDraft,
    playerId: string | null,
  ): void {
    applyDraft(setFullCourtHierarchyRole(draft, role, playerId));
  }

  function setPlaymakingRole(role: FullCourtPlaymakingRole, playerId: string | null): void {
    const selection = setFullCourtPlaymakingRole(draft, readHandler, role, playerId);
    readHandler = selection.readHandler;
    applyDraft(selection.draft);
  }

  function setUnitRole(
    index: number,
    role: 'primaryPlayerId' | 'floorGeneralPlayerId',
    playerId: string,
  ): void {
    applyDraft(setFullCourtUnitRole(draft, index, role, playerId));
  }

  function toggleClosingFive(enabled: boolean): void {
    applyDraft(toggleFullCourtClosingFive(draft, enabled));
  }

  function setClosingFive(playerIds: string[]): void {
    applyDraft(setFullCourtClosingFive(draft, playerIds));
  }

  function cancel(): void {
    applySnapshot(fullCourtCoachingEditorSnapshot(plan, defaultRotation, rosterIds));
    announcement = 'Changes discarded.';
  }

  function reset(): void {
    const level = draft.interfaceLevel;
    applySnapshot(defaultFullCourtCoachingEditorSnapshot(plan, defaultRotation, rosterIds, level));
    announcement =
      'Reset to balanced tactics, automatic rotation, no scoring roles, no star staggering, no named units, and no conditional rules.';
  }

  const WORKSPACES = [
    { id: 'plan', label: 'Game Plan' },
    { id: 'rotation', label: 'Rotation' },
    { id: 'situations', label: 'Game Situations' },
  ] as const;
  let lastMinutesEdit: string | null = null;
  const starterStrengths = $derived(
    scoutedRoster === null
      ? []
      : fullCourtLineupFitReport(
          scoutedRoster.filter((player) => draft.startingFive.includes(player.playerId)),
        ).strengths,
  );

  async function save(): Promise<void> {
    if (!validation.valid || locked) return;
    saving = true;
    saveError = null;
    savedMessage = null;
    const submitted = fullCourtCoachingPlan(draft);
    try {
      const saved = await onSave(submitted);
      if (!saved) {
        saveError = 'The coaching plan could not be saved. Try again.';
        return;
      }
      savedSignature = fullCourtCoachingSignature(submitted);
      savedMessage = 'Coaching plan saved. It applies from your next game.';
      announcement = savedMessage;
    } catch (error) {
      saveError =
        error instanceof Error ? error.message : 'The coaching plan could not be saved. Try again.';
    } finally {
      saving = false;
    }
  }
</script>

<div class="coaching-view min-w-0 p-3 sm:p-5">
  <p class="sr-only" role="status" aria-live="polite">{announcement}</p>

  <form
    onsubmit={(event) => {
      event.preventDefault();
      void save();
    }}
    novalidate
  >
    {#if !readOnly}
      <div class="save-bar mb-3 rounded-lg border border-line-soft px-3 py-2" class:dirty>
        <p class="save-state" aria-live="polite">
          {#if dirty}
            Unsaved changes — save to use them next game.
          {:else}
            Saved plan is active from your next game.
          {/if}
        </p>
        <ActionRow>
          {#snippet primary()}
            <Button
              type="submit"
              tone={dirty ? 'primary' : 'secondary'}
              loading={saving}
              disabled={!validation.valid || locked || !dirty}
            >
              {saveLabel}
            </Button>
          {/snippet}
          {#snippet secondary()}
            <Button tone="secondary" disabled={locked || !dirty} onclick={cancel}
              >Discard changes</Button
            >
          {/snippet}
          {#snippet tertiary()}
            <Button tone="ghost" disabled={locked} onclick={reset}>Reset to staff plan</Button>
          {/snippet}
        </ActionRow>
      </div>
    {/if}
    {#if saveError !== null}
      <Alert tone="danger" class="mb-3">{saveError}</Alert>
    {/if}
    {#if savedMessage !== null}
      <p class="mb-3 text-xs font-semibold text-positive" role="status">{savedMessage}</p>
    {/if}
    <header class="board-header">
      <div>
        <h3>Coaching Board</h3>
        <p>
          {readOnly
            ? 'The plan used for this run.'
            : opponent === null
              ? 'Season game plan'
              : `Next game vs. ${opponent.displayName}`}
        </p>
      </div>
      <div class="plan-pulse" aria-label="Plan summary">
        {#if !readOnly}
          {#each planPulse as pulse (pulse.label)}
            <Badge tone={pulse.tone}>{pulse.label}</Badge>
          {/each}
        {/if}
        <Badge tone={validation.valid ? 'positive' : 'negative'}>
          {validation.valid ? 'Ready' : planCheckHeadline}
        </Badge>
      </div>
    </header>
    {#if minutes.starters.length > 0}
      <div
        class="mb-3 flex flex-wrap items-baseline gap-x-2 gap-y-1 rounded-lg border border-line-soft bg-surface-1 px-3 py-2"
      >
        <span class="ui-label"
          >{editingRotation ? 'Custom starting five' : 'Staff starting five'}</span
        >
        <span class="text-xs"
          >{lineupNames(minutes.starters.map((row) => row.player.playerId))}</span
        >
      </div>
    {/if}
    <nav class="workspace-nav" aria-label="Coaching workspace">
      {#each WORKSPACES as item (item.id)}
        <button
          type="button"
          aria-current={workspace === item.id ? 'true' : undefined}
          onclick={() => (workspace = item.id)}
        >
          {item.label}
        </button>
      {/each}
    </nav>

    <fieldset class="m-0 min-w-0 border-0 p-0" disabled={locked}>
      <legend class="sr-only">Coaching plan</legend>
      {#if !validation.valid}
        <div
          class="mt-3 rounded-lg border border-negative/40 bg-negative/10 px-3 py-2"
          role="alert"
        >
          <ul class="space-y-0.5 text-xs font-semibold text-negative">
            {#each validation.errors as error (error)}
              <li>{error}</li>
            {/each}
          </ul>
        </div>
      {/if}

      <div class="workspace-content" hidden={workspace !== 'plan'}>
        <div class="plan-grid" class:read-only={readOnly}>
          {#if !readOnly}
            <Panel as="section" padding="sm" aria-label="Strategy presets">
              <FullCourtBlueprintPicker
                tactics={draft.tactics}
                {roster}
                rotation={blueprintRotation}
                hierarchy={draft.hierarchy}
                disabled={locked}
                onApplyTactics={applyStrategyTactics}
                onApplyBlueprint={applyStrategyBlueprint}
                {onListBlueprints}
                {onSaveBlueprint}
                {onRemoveBlueprint}
              />
            </Panel>
          {/if}
          <FullCourtTacticsPanel
            tactics={draft.tactics}
            {opponent}
            {leagueThreePointShare}
            {readOnly}
            {locked}
            onPace={(pace) => applyDraft(updateFullCourtTactics(draft, { pace }))}
            onShotEmphasis={(offense) => applyDraft(setFullCourtShotEmphasis(draft, offense))}
            onBallMovement={(enabled) => applyDraft(setFullCourtBallMovement(draft, enabled))}
            onDefense={(defense) => applyDraft(updateFullCourtTactics(draft, { defense }))}
          />
        </div>
        {#if !readOnly}
          <FullCourtPlaymakingPanel
            hierarchy={draft.hierarchy}
            passingReads={draft.passingReads}
            {readHandler}
            units={draft.units}
            unitRoles={draft.unitRoles}
            {roster}
            {scoutedRoster}
            {art}
            {locked}
            onHierarchyRole={setHierarchyRole}
            onPlaymakingRole={setPlaymakingRole}
            onSelectHandler={(handler) => (readHandler = handler)}
            onUnitRole={setUnitRole}
          />
        {/if}
      </div>
      <div class="workspace-content" hidden={workspace !== 'rotation'}>
        {#if !readOnly && editingRotation && minutesGap !== 0}
          <div
            class="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-accent/40 bg-accent/10 px-3 py-2"
          >
            <p class="text-xs font-semibold text-accent">
              {fullCourtMinuteGapMessage(minutesGap)}
            </p>
            <Button
              size="sm"
              tone="secondary"
              disabled={locked}
              onclick={() => {
                rebalanceMinutes();
              }}
            >
              Rebalance minutes
            </Button>
          </div>
        {/if}

        <Panel as="section" padding="sm" aria-label="Lineup and minutes">
          <SectionHeading level={4} size="sm" title="Lineup and minutes">
            {#snippet actions()}
              {#if readOnly}
                <Badge tone={editingRotation ? 'primary' : 'neutral'}>
                  {editingRotation ? 'My plan' : 'Staff plan'}
                </Badge>
              {:else}
                <SegmentedControl
                  label="Rotation source"
                  value={draft.rotationMode}
                  options={ROTATION_OPTIONS.map((option) => ({ ...option, disabled: locked }))}
                  onchange={setRotationMode}
                />
              {/if}
            {/snippet}
          </SectionHeading>

          <div class="rotation-brief">
            <div>
              <strong>{playersUsed} players</strong>
              <span>{displayedMinutes} planned minutes</span>
            </div>
            <div>
              <strong
                >{rotationRows.filter((row) => row.minutes >= 40).length} heavy-minute players</strong
              >
              <span>40 or more planned minutes</span>
            </div>
            <div>
              <strong>{availabilityHeadline}</strong>
              <span>{availabilityNote}</span>
            </div>
          </div>

          {#if !readOnly}
            <label class="flex items-start gap-2">
              <input
                type="checkbox"
                class="mt-0.5 size-4 shrink-0 accent-primary"
                checked={draft.staggerStars}
                disabled={locked}
                onchange={(event) => {
                  draft.staggerStars = event.currentTarget.checked;
                  markEdited();
                }}
              />
              <span class="min-w-0">
                <span class="block text-sm font-semibold">Stagger stars</span>
                <span class="mt-0.5 block text-[11px] leading-snug text-muted-foreground">
                  Keep at least one primary or secondary option on the floor when available.
                  Foul-outs, injuries, exhaustion, and explicit rules still take priority.
                </span>
                {#if !hasStaggerScorers}
                  <span class="mt-1 block text-[11px] font-semibold text-accent">
                    Assign a primary or secondary option to use this preference.
                  </span>
                {/if}
              </span>
            </label>
          {/if}
          {#if starterStrengths.length > 0}
            <div class="mt-3 flex flex-wrap gap-1.5" aria-label="Starting five strengths">
              {#each starterStrengths as strength (strength.code)}
                <Badge tone="neutral">
                  Starting five · {LINEUP_FINDING_LABELS[strength.code]}
                </Badge>
              {/each}
            </div>
          {/if}

          <div class="rotation-room">
            <section class="rotation-room-column" aria-label="Starting five">
              <div class="rotation-room-head">
                <p class="ui-label">Starting five</p>
                <p class="ui-micro">Tap a court slot to swap</p>
              </div>
              <FullCourtCourtLineup
                starters={minutes.starters}
                bench={minutes.bench}
                {roster}
                {art}
                locked={locked || !editingRotation}
                onSelectStarter={setStarter}
              />
            </section>

            <section class="rotation-room-column" aria-label="Rotation share">
              <div class="rotation-room-head">
                <p class="ui-label">Rotation share</p>
                <p class="ui-micro">0–48 minutes</p>
              </div>
              <FullCourtRotationLadder rows={rotationRows} {art} />
            </section>
          </div>

          <div class="mt-4 border-t border-line-soft pt-3" aria-label="Minutes" role="group">
            <SectionHeading level={4} size="sm" title="Minutes">
              {#snippet actions()}
                {#if !readOnly && editingRotation}
                  <Button tone="secondary" size="sm" disabled={locked} onclick={autofillMinutes}>
                    Autofill minutes
                  </Button>
                {/if}
                <Badge
                  tone={displayedMinutes === FULL_COURT_MINUTE_TOTAL
                    ? 'positive'
                    : displayedMinutes > FULL_COURT_MINUTE_TOTAL
                      ? 'negative'
                      : 'neutral'}
                >
                  {displayedMinutes} / {FULL_COURT_MINUTE_TOTAL} min
                </Badge>
              {/snippet}
            </SectionHeading>
            {#if !editingRotation && !readOnly}
              <p class="mt-1 text-[11px] leading-snug text-muted-foreground">
                The staff plan is active. Switch to <strong>My plan</strong> to edit starters, minutes,
                and the closing five.
              </p>
            {/if}
            <FullCourtMinutesBoard
              groups={minuteGroups}
              summary={fullCourtMinuteSummary(displayedMinutes)}
              {displayedMinutes}
              locked={locked || !editingRotation}
              readOnly={readOnly || !editingRotation}
              lockedIds={lockedMinutes}
              {art}
              onMinutes={setMinutes}
              onToggleLock={toggleMinuteLock}
              onSit={sitPlayer}
            />
          </div>

          {#if editingRotation}
            <FullCourtClosingFiveEditor
              enabled={draft.closingFive !== null}
              playerIds={draft.closingFive ?? []}
              {roster}
              {locked}
              onToggle={toggleClosingFive}
              onLineup={setClosingFive}
            />
          {/if}
        </Panel>
      </div>
      <div class="workspace-content" hidden={workspace !== 'situations'}>
        {#if !readOnly}
          <Panel as="section" padding="sm" aria-label="Named units">
            <SectionHeading level={4} size="sm" title="Lineup groups">
              {#snippet actions()}
                <Badge tone="neutral">{draft.units.length} / {FULL_COURT_MAX_UNITS}</Badge>
              {/snippet}
            </SectionHeading>
            <p class="mt-2 text-xs text-muted-foreground">
              Plan up to 12 minutes across units at the start of the second quarter, in the order
              shown. Fatigue, availability, and substitution rules can shorten their time.
            </p>
            <div class="mt-3">
              <FullCourtUnitPlanner
                units={draft.units}
                {roster}
                closingFive={draft.closingFive}
                {art}
                {locked}
                onAdd={addUnit}
                onRemove={removeUnit}
                onRename={renameUnit}
                onMinutes={setUnitMinutes}
                onLineup={setUnitLineup}
                onUseAsClosingFive={useUnitAsClosingFive}
              />
            </div>
          </Panel>
        {/if}
        {#if !readOnly}
          <Panel as="section" padding="sm" aria-label="Coaching rules">
            <SectionHeading level={4} size="sm" title="Automatic substitutions">
              {#snippet actions()}
                <Badge tone="neutral">{draft.rules.length} configured</Badge>
              {/snippet}
            </SectionHeading>
            <p class="mt-2 text-xs text-muted-foreground">
              Rules run in priority order and respond to the score, clock, or foul trouble.
            </p>

            <div class="mt-3">
              <FullCourtRuleEditor
                rules={draft.rules}
                {roster}
                units={draft.units}
                {locked}
                onAdd={addRule}
                onUpdate={updateRule}
                onRemove={removeRule}
                onMove={moveRule}
              />
            </div>
          </Panel>
        {/if}
        {#if readOnly}
          <FullCourtReadOnlyGamePlan
            hierarchy={draft.hierarchy}
            units={draft.units}
            rules={draft.rules}
            staggerStars={draft.staggerStars}
            {hasStaggerScorers}
            {lineupNames}
          />
        {/if}
      </div>
    </fieldset>
  </form>
</div>

<style>
  .save-bar {
    position: sticky;
    top: 0.5rem;
    z-index: 20;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem 1rem;
    background: var(--color-surface-1);
  }
  .save-state {
    margin: 0 auto 0 0;
    color: var(--color-muted-foreground);
    font-family: var(--font-mono);
    font-size: 0.625rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }
  .board-header {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: flex-start;
    gap: 1rem;
    padding: 1.1rem 1.25rem;
    border: 1px solid var(--color-line-soft);
    border-inline-start: 3px solid var(--color-accent);
    border-radius: 0.75rem;
    background: var(--color-surface-1);
  }
  .board-header h3 {
    font: 800 clamp(1.5rem, 4vw, 2.25rem) / 1 var(--font-display);
  }
  .board-header p {
    margin-top: 0.4rem;
    font-size: 0.875rem;
    color: var(--color-muted-foreground);
  }
  .plan-pulse {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 0.3rem;
    max-width: 30rem;
  }
  .rotation-room {
    display: grid;
    gap: 0.75rem;
    margin-top: 0.85rem;
    grid-template-columns: minmax(0, 1fr);
  }
  @media (min-width: 900px) {
    .rotation-room {
      grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr);
    }
  }
  .rotation-room-column {
    min-width: 0;
    padding: 0.65rem 0.7rem;
    border: 1px solid var(--color-line-soft);
    border-radius: 0.8rem;
    background: var(--color-surface-1);
  }
  .rotation-room-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.5rem;
    margin-bottom: 0.5rem;
  }
  .workspace-nav {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    margin: 0.75rem 0 0;
    border-bottom: 1px solid var(--color-line-soft);
  }
  .workspace-nav button {
    min-height: 2.75rem;
    padding: 0.5rem 0.375rem;
    border-bottom: 2px solid transparent;
    color: var(--color-muted-foreground);
    font-size: 0.875rem;
    font-weight: 700;
    cursor: pointer;
  }
  .workspace-nav button:hover,
  .workspace-nav button[aria-current='true'] {
    color: var(--color-foreground);
  }
  .workspace-nav button[aria-current='true'] {
    border-bottom-color: var(--color-accent);
  }
  .workspace-content:not([hidden]) {
    display: grid;
    gap: 0.75rem;
    margin-top: 0.75rem;
  }
  .plan-grid {
    display: grid;
    align-items: start;
    gap: 0.75rem;
  }
  @media (min-width: 960px) {
    .plan-grid:not(.read-only) {
      grid-template-columns: minmax(15rem, 2fr) minmax(0, 3fr);
    }
  }
  .rotation-brief {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 11rem), 1fr));
    gap: 0.5rem;
    margin-block: 0.75rem;
  }
  .rotation-brief div {
    display: grid;
    gap: 0.2rem;
    padding: 0.65rem 0.75rem;
    border-inline-start: 2px solid var(--color-line-soft);
    background: var(--color-surface-1);
  }
  .rotation-brief span {
    color: var(--color-muted-foreground);
    font-size: 0.75rem;
  }
  @media (max-width: 639px) {
    .save-bar:not(.dirty) {
      position: static;
    }
    .save-state {
      flex-basis: 100%;
    }
    .coaching-view :global(.ui-segmented button) {
      min-height: 2.75rem;
    }
  }
</style>
