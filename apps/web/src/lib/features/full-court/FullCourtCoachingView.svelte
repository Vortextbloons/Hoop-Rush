<script lang="ts">
  import type { CapRushSourcePlayer } from '@hoop-rush/data-contracts';
  import type { SaveFullCourtBlueprintOptions } from '@hoop-rush/application/full-court';
  import type {
    FullCourtBlueprint,
    FullCourtCoachingPlan,
    FullCourtTactics,
    FullCourtTeamHealth,
    SimulationPlayer,
  } from '@hoop-rush/data-contracts';
  import { untrack } from 'svelte';
  import FullCourtCoachingHeader from './FullCourtCoachingHeader.svelte';
  import FullCourtCoachingPlanPanel from './FullCourtCoachingPlanPanel.svelte';
  import FullCourtCoachingRotationPanel from './FullCourtCoachingRotationPanel.svelte';
  import type { FullCourtArt } from './full-court-art.ts';
  import {
    FULL_COURT_MINUTE_TOTAL,
    clampFullCourtPlayerMinutes,
    defaultFullCourtCoachingDraft,
    firstFullCourtReadHandler,
    fullCourtBlueprintChanges,
    fullCourtCoachingDraft,
    fullCourtCoachingPlan,
    fullCourtCoachingSignature,
    fullCourtDisplayDraft,
    fullCourtMinuteGapMessage,
    fullCourtTeamMinutes,
    rebalanceFullCourtMinuteTargets,
    replaceFullCourtLineupSlot,
    validateFullCourtCoachingDraft,
    type FullCourtCoachingDraft,
    type FullCourtOffensiveHierarchyDraft,
    type FullCourtRotationMode,
  } from './full-court-coaching-presenter.ts';

  type Workspace = 'plan' | 'rotation';
  type WorkspaceProp = Workspace | 'situations';
  type PlaymakingRole = 'handler' | 'target0' | 'target1';

  let {
    roster,
    defaultRotation,
    scoutedRoster = null,
    plan,
    busy,
    onSave,
    onDirtyChange,
    onOpenPlayer,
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
    onOpenPlayer?: (playerId: string) => void;
    onDirtyChange?: (dirty: boolean) => void;
    workspace?: WorkspaceProp;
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

  const rosterIds = $derived(roster.map((player) => player.playerId));
  const initialDraft = untrack(() => fullCourtCoachingDraft(plan, defaultRotation, rosterIds));
  let draft = $state<FullCourtCoachingDraft>(initialDraft);
  let savedSignature = $state(untrack(() => fullCourtCoachingSignature(plan)));
  let readHandler = $state(
    untrack(() => firstFullCourtReadHandler(initialDraft.passingReads, rosterIds)),
  );
  let lockedMinutes = $state<string[]>([]);
  let saving = $state(false);
  let saveError = $state<string | null>(null);
  let savedMessage = $state<string | null>(null);
  let announcement = $state('');
  let lastMinutesEdit: string | null = null;
  // Bumped by every save and reseed, so a save that resolves after the roster
  // changed cannot write its signature or feedback into the new run's
  let saveGeneration = 0;

  function seed(): void {
    saveGeneration += 1;
    saving = false;
    draft = fullCourtCoachingDraft(plan, defaultRotation, rosterIds);
    savedSignature = fullCourtCoachingSignature(plan);
    readHandler = firstFullCourtReadHandler(draft.passingReads, rosterIds);
    lockedMinutes = [];
    lastMinutesEdit = null;
    saveError = null;
    savedMessage = null;
  }

  const validation = $derived(validateFullCourtCoachingDraft(draft, rosterIds));
  const activeWorkspace = $derived<Workspace>(workspace === 'rotation' ? 'rotation' : 'plan');
  const editingRotation = $derived(draft.rotationMode === 'custom');
  const minutes = $derived(
    fullCourtTeamMinutes(
      fullCourtDisplayDraft(draft, defaultRotation),
      roster,
      plan,
      health,
      dayOffset,
    ),
  );
  const displayedMinutes = $derived(minutes.starterMinutes + minutes.benchMinutes);
  const minutesGap = $derived(FULL_COURT_MINUTE_TOTAL - displayedMinutes);
  const dirty = $derived(
    fullCourtCoachingSignature(fullCourtCoachingPlan($state.snapshot(draft))) !== savedSignature,
  );
  const locked = $derived(readOnly || busy || saving);
  // The gap has its own total in the minutes board; keep it out of the issue list.
  const issues = $derived(
    validation.errors.filter((error) => error !== fullCourtMinuteGapMessage(minutesGap)),
  );
  const hierarchyRolesSet = $derived(
    Object.values(draft.hierarchy).filter((playerId) => playerId !== null).length,
  );
  const hasStaggerScorers = $derived(
    draft.hierarchy.primaryPlayerId !== null || draft.hierarchy.secondaryPlayerId !== null,
  );
  const saveLabel = $derived(saving ? 'Saving…' : dirty ? 'Save plan' : 'Saved');
  /** Applies a draft mutation and clears stale save feedback in one place. */
  function edit(mutate: () => void, announcementText?: string): void {
    mutate();
    saveError = null;
    savedMessage = null;
    if (announcementText !== undefined) announcement = announcementText;
  }

  const setPace = (value: string) =>
    edit(() => (draft.tactics.pace = value as FullCourtTactics['pace']));
  const setDefense = (value: string) =>
    edit(() => (draft.tactics.defense = value as FullCourtTactics['defense']));
  const setShotEmphasis = (value: string) =>
    edit(() => {
      if (draft.tactics.offense === 'ball-movement') draft.tactics.ballMovement = true;
      draft.tactics.offense = value as FullCourtTactics['offense'];
    });
  const setBallMovement = (enabled: boolean) =>
    edit(() => {
      if (draft.tactics.offense === 'ball-movement') draft.tactics.offense = 'balanced';
      if (enabled) draft.tactics.ballMovement = true;
      else delete draft.tactics.ballMovement;
    });
  const setStaggerStars = (enabled: boolean) => edit(() => (draft.staggerStars = enabled));
  const setRotationMode = (mode: FullCourtRotationMode) => edit(() => (draft.rotationMode = mode));
  const setStarter = (slot: number, playerId: string) =>
    edit(
      () => (draft.startingFive = replaceFullCourtLineupSlot(draft.startingFive, slot, playerId)),
    );
  const setMinutes = (playerId: string, minutes: number) =>
    edit(() => {
      draft.minuteTargets[playerId] = clampFullCourtPlayerMinutes(minutes);
      lastMinutesEdit = playerId;
    });
  function sitPlayer(playerId: string): void {
    edit(
      () => {
        draft.minuteTargets[playerId] = 0;
        lastMinutesEdit = playerId;
        lockedMinutes = lockedMinutes.filter((id) => id !== playerId);
      },
      `${playerNames.get(playerId) ?? 'Player'} moved out of the rotation. Save changes to use it.`,
    );
  }
  function toggleMinuteLock(playerId: string): void {
    lockedMinutes = lockedMinutes.includes(playerId)
      ? lockedMinutes.filter((id) => id !== playerId)
      : [...lockedMinutes, playerId];
  }
  function rebalanceMinutes(): void {
    edit(() => {
      draft.minuteTargets = rebalanceFullCourtMinuteTargets(
        draft,
        rosterIds,
        defaultRotation.minuteTargets,
        lastMinutesEdit,
        new Set(lockedMinutes),
      );
      lastMinutesEdit = null;
    }, 'Rotation minutes rebalanced.');
  }
  const autofillMinutes = () =>
    edit(() => {
      draft.minuteTargets = { ...defaultRotation.minuteTargets };
      lockedMinutes = [];
    }, 'Staff minutes copied. Save changes to use them.');
  const toggleClosingFive = (enabled: boolean) =>
    edit(() => (draft.closingFive = enabled ? [...draft.startingFive] : null));
  function setClosingFive(playerIds: string[]): void {
    if (draft.closingFive === null) return;
    edit(() => (draft.closingFive = playerIds));
  }
  const setHierarchyRole = (
    role: keyof FullCourtOffensiveHierarchyDraft,
    playerId: string | null,
  ) => edit(() => (draft.hierarchy[role] = playerId === null || playerId === '' ? null : playerId));
  const reads = $derived(draft.passingReads?.[readHandler] ?? []);
  function setPlaymakingRole(role: PlaymakingRole, playerId: string | null): void {
    if (role === 'handler') readHandler = playerId ?? '';
    else if (readHandler !== '') setRead(role === 'target0' ? 0 : 1, playerId ?? '');
  }
  function setRead(slot: number, target: string): void {
    edit(() => {
      const next = [...reads];
      if (target === '') next.splice(slot, 1);
      else next[slot] = target;
      draft.passingReads ??= {};
      if (next.length === 0) delete draft.passingReads[readHandler];
      else draft.passingReads[readHandler] = next;
    });
  }
  function applyTactics(tactics: FullCourtTactics, label: string): void {
    if (
      tactics.pace === draft.tactics.pace &&
      tactics.offense === draft.tactics.offense &&
      tactics.defense === draft.tactics.defense
    ) {
      announcement = `${label} tactics are already selected.`;
      return;
    }
    edit(
      () => (draft.tactics = { ...tactics }),
      `Applied ${label} tactics to draft. Save changes to use them.`,
    );
  }
  function applyBlueprint(blueprint: FullCourtBlueprint): void {
    const changes = fullCourtBlueprintChanges(draft, blueprint, roster, defaultRotation);
    if (!changes.changed) {
      announcement = `${blueprint.name} strategy is already selected.`;
      return;
    }
    edit(() => {
      draft.tactics = changes.tactics;
      draft.hierarchy = changes.hierarchy;
    });
    if (!changes.preview.hasHierarchy) {
      announcement = `Applied ${blueprint.name} tactics to draft. Save changes to use them.`;
      return;
    }
    const bindings = changes.preview.bindings;
    const boundCount = bindings.filter((binding) => binding.playerId !== null).length;
    const qualifiers = (['fallback', 'ambiguous', 'vacant'] as const).flatMap((status) => {
      const count = bindings.filter((binding) => binding.status === status).length;
      return count > 0 ? [`${String(count)} ${status}`] : [];
    });
    const roleLabel = `${String(boundCount)} scoring ${boundCount === 1 ? 'role' : 'roles'}`;
    announcement =
      qualifiers.length > 0
        ? `Applied ${blueprint.name} to draft (${roleLabel} bound; ${qualifiers.join(', ')}). Save changes to use them.`
        : `Applied ${blueprint.name} tactics and ${roleLabel} to draft. Save changes to use them.`;
  }
  function discard(): void {
    seed();
    announcement = 'Changes discarded.';
  }
  function reset(): void {
    seed();
    draft = defaultFullCourtCoachingDraft(defaultRotation, rosterIds);
    readHandler = '';
    announcement =
      'Reset to balanced tactics, automatic rotation, no scoring roles, and no star staggering.';
  }
  async function save(): Promise<void> {
    if (!validation.valid || locked) return;
    const generation = ++saveGeneration;
    saving = true;
    saveError = null;
    savedMessage = null;
    const submitted = fullCourtCoachingPlan($state.snapshot(draft));
    try {
      const saved = await onSave(submitted);
      if (generation !== saveGeneration) return;
      if (!saved) {
        saveError = 'The coaching plan could not be saved. Try again.';
        return;
      }
      savedSignature = fullCourtCoachingSignature(submitted);
      savedMessage = 'Coaching plan saved. It applies from your next game.';
      announcement = savedMessage;
    } catch (error) {
      if (generation !== saveGeneration) return;
      saveError =
        error instanceof Error ? error.message : 'The coaching plan could not be saved. Try again.';
    } finally {
      if (generation === saveGeneration) saving = false;
    }
  }

  // The Team tab keeps this editor mounted across runs, so a new roster has to
  // seed a new draft. An in-place plan change keeps local work; Discard reloads it.
  const rosterKey = $derived(roster.map((player) => player.playerId).join('\u0000'));
  let seededRoster = $state(untrack(() => rosterKey));
  $effect(() => {
    if (rosterKey === seededRoster) return;
    untrack(() => {
      seededRoster = rosterKey;
      seed();
    });
  });

  $effect(() => {
    const edited = dirty;
    const notify = onDirtyChange;
    untrack(() => notify?.(edited));
  });

  $effect(() => {
    if (workspace === 'plan' || workspace === 'rotation') return;
    untrack(() => {
      workspace = 'plan';
    });
  });

  const playerNames = $derived(
    new Map<string, string>(roster.map((player) => [player.playerId, player.displayName])),
  );
  const minutesTone = (under: 'accent' | 'neutral') =>
    displayedMinutes === FULL_COURT_MINUTE_TOTAL
      ? ('positive' as const)
      : displayedMinutes > FULL_COURT_MINUTE_TOTAL
        ? ('negative' as const)
        : under;
  const planPulse = $derived([
    {
      label: `${String(displayedMinutes)} / ${String(FULL_COURT_MINUTE_TOTAL)} min`,
      tone: minutesTone('accent'),
    },
    { label: `${String(hierarchyRolesSet)} roles`, tone: 'neutral' as const },
  ]);
  const planCheckHeadline = $derived(
    issues.length === 0
      ? 'Ready'
      : `${String(issues.length)} ${issues.length === 1 ? 'issue' : 'issues'}`,
  );
</script>

<div class="min-w-0 max-sm:[&_.ui-segmented_button]:min-h-10 sm:[&_.ui-segmented_button]:min-h-9">
  <p class="sr-only" role="status" aria-live="polite">{announcement}</p>

  <form
    onsubmit={(event) => {
      event.preventDefault();
      void save();
    }}
    novalidate
  >
    <FullCourtCoachingHeader
      {readOnly}
      {dirty}
      {savedMessage}
      {saveLabel}
      {saving}
      validationValid={validation.valid}
      {locked}
      onDiscard={discard}
      onReset={reset}
      {saveError}
      {opponent}
      {planPulse}
      {planCheckHeadline}
      issuesLength={issues.length}
      {hierarchyRolesSet}
      {displayedMinutes}
      {activeWorkspace}
      onWorkspaceChange={(next) => (workspace = next)}
    />

    <fieldset class="m-0 min-w-0 border-0 p-0" disabled={locked}>
      <legend class="sr-only">Coaching plan</legend>
      {#if issues.length > 0}
        <div
          class="mt-3 rounded-lg border border-negative/40 bg-negative/10 px-3 py-2"
          role="alert"
        >
          <ul class="space-y-0.5 text-xs font-semibold text-negative">
            {#each issues as error (error)}
              <li>{error}</li>
            {/each}
          </ul>
        </div>
      {/if}

      <FullCourtCoachingPlanPanel
        {draft}
        {roster}
        {defaultRotation}
        {art}
        {locked}
        {readOnly}
        {opponent}
        {leagueThreePointShare}
        {activeWorkspace}
        bind:readHandler
        {hasStaggerScorers}
        onPaceChange={setPace}
        onDefenseChange={setDefense}
        onShotEmphasisChange={setShotEmphasis}
        onBallMovementChange={setBallMovement}
        onApplyTactics={applyTactics}
        onApplyBlueprint={applyBlueprint}
        onHierarchyRoleChange={setHierarchyRole}
        onPlaymakingRoleChange={setPlaymakingRole}
        {onListBlueprints}
        {onSaveBlueprint}
        {onRemoveBlueprint}
      />
      <FullCourtCoachingRotationPanel
        {draft}
        {minutes}
        {displayedMinutes}
        {minutesTone}
        {minutesGap}
        {editingRotation}
        {readOnly}
        {locked}
        {hasStaggerScorers}
        {scoutedRoster}
        {lockedMinutes}
        {art}
        {roster}
        {onOpenPlayer}
        {activeWorkspace}
        onRotationModeChange={setRotationMode}
        onStaggerStarsChange={setStaggerStars}
        onMinutesChange={setMinutes}
        onToggleMinuteLock={toggleMinuteLock}
        onSitPlayer={sitPlayer}
        onSelectStarter={setStarter}
        onToggleClosingFive={editingRotation ? toggleClosingFive : undefined}
        onClosingFiveChange={setClosingFive}
        onAutofillMinutes={autofillMinutes}
        onRebalanceMinutes={rebalanceMinutes}
      />
    </fieldset>
  </form>
</div>
