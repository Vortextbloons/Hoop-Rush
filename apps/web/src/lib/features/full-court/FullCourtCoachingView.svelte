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
  import { Check, GitBranch, Hand, Send, SlidersHorizontal, Target, Users } from '@lucide/svelte';
  import type { LucideIcon } from '@lucide/svelte';
  import { untrack } from 'svelte';
  import ActionRow from '#lib/components/ui/ActionRow.svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SectionHeading from '#lib/components/ui/SectionHeading.svelte';
  import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
  import StatGrid from '#lib/components/ui/StatGrid.svelte';
  import StatTile from '#lib/components/ui/StatTile.svelte';
  import Tabs from '#lib/components/ui/Tabs.svelte';
  import FullCourtBlueprintPicker from './FullCourtBlueprintPicker.svelte';
  import FullCourtCourtLineup from './FullCourtCourtLineup.svelte';
  import FullCourtHierarchyCards from './FullCourtHierarchyCards.svelte';
  import FullCourtLineupSlots from './FullCourtLineupSlots.svelte';
  import FullCourtMinutesBoard from './FullCourtMinutesBoard.svelte';
  import FullCourtSelect from './FullCourtSelect.svelte';
  import FullCourtRoleCards from './FullCourtRoleCards.svelte';
  import FullCourtRotationLadder from './FullCourtRotationLadder.svelte';
  import FullCourtRuleEditor from './FullCourtRuleEditor.svelte';
  import FullCourtUnitPlanner from './FullCourtUnitPlanner.svelte';
  import type { FullCourtArt } from './full-court-art.ts';
  import {
    FULL_COURT_DEFENSE_LABELS,
    FULL_COURT_MAX_UNITS,
    FULL_COURT_MINUTE_TOTAL,
    FULL_COURT_OFFENSE_LABELS,
    FULL_COURT_PACE_LABELS,
    FULL_COURT_STARTER_SLOTS,
    activeRotationForBlueprint,
    clampFullCourtPlayerMinutes,
    clampFullCourtUnitMinutes,
    defaultFullCourtCoachingDraft,
    firstFullCourtReadHandler,
    fullCourtBlueprintChanges,
    fullCourtCoachingDraft,
    fullCourtCoachingPlan,
    fullCourtCoachingSignature,
    fullCourtDisplayDraft,
    fullCourtMinuteGapMessage,
    fullCourtMinuteSummary,
    fullCourtPassingReadSummaries,
    fullCourtRotationSummary,
    fullCourtTacticsSummary,
    fullCourtTeamMinutes,
    fullCourtUnitRolesAfterLineupChange,
    fullCourtUnitRolesForLineup,
    fullCourtUnitRolesWithRole,
    historicalThreePointShare,
    newFullCourtClosingRule,
    newFullCourtFoulTroubleRule,
    nextFullCourtRuleId,
    nextFullCourtUnitName,
    rebalanceFullCourtMinuteTargets,
    replaceFullCourtLineupSlot,
    validateFullCourtCoachingDraft,
    type FullCourtCoachingDraft,
    type FullCourtNamedUnitDraft,
    type FullCourtOffensiveHierarchyDraft,
    type FullCourtRotationMode,
  } from './full-court-coaching-presenter.ts';
  import { LINEUP_FINDING_LABELS } from './full-court-scout-labels';

  type Workspace = 'plan' | 'rotation' | 'situations';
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
    workspace?: Workspace;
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
  const labelOptions = (labels: Readonly<Record<string, string>>) =>
    Object.entries(labels).map(([value, label]) => ({ value, label }));
  const PACE_OPTIONS = labelOptions(FULL_COURT_PACE_LABELS);
  const OFFENSE_OPTIONS = labelOptions(FULL_COURT_OFFENSE_LABELS).filter(
    (option) => option.value !== 'ball-movement',
  );
  const DEFENSE_OPTIONS = labelOptions(FULL_COURT_DEFENSE_LABELS);
  const HIERARCHY_ROLES = [
    { key: 'primaryPlayerId', label: 'Primary option' },
    { key: 'secondaryPlayerId', label: 'Second option' },
    { key: 'floorGeneralPlayerId', label: 'Floor general' },
  ] as const satisfies readonly {
    key: keyof FullCourtOffensiveHierarchyDraft;
    label: string;
  }[];
  const PLAYMAKING_ROLES = [
    {
      key: 'handler',
      label: 'Ball handler',
      hint: 'Runs the offense and looks for the first passing target.',
      icon: Hand,
      emptyText: 'Choose a player',
    },
    {
      key: 'target0',
      label: 'Top passing target',
      hint: 'Gets the strongest preference when the handler looks to pass.',
      disabledHint: 'Choose a ball handler first.',
      icon: Target,
      emptyText: 'Use player tendencies',
    },
    {
      key: 'target1',
      label: 'Second passing target',
      hint: 'The fallback read when the top target is covered.',
      disabledHint: 'Choose a top passing target first.',
      icon: Send,
      emptyText: 'Use player tendencies',
    },
  ] as const satisfies readonly {
    key: PlaymakingRole;
    label: string;
    hint: string;
    disabledHint?: string;
    icon: LucideIcon;
    emptyText: string;
  }[];
  const UNIT_ROLE_KEYS = ['floorGeneralPlayerId', 'primaryPlayerId'] as const;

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
  const rotationSummary = $derived(fullCourtRotationSummary(minutes));
  const minuteGroups = $derived([
    { label: 'Starters', rows: minutes.starters, total: minutes.starterMinutes },
    { label: 'Bench', rows: minutes.bench, total: minutes.benchMinutes },
  ]);
  const hierarchyRolesSet = $derived(
    Object.values(draft.hierarchy).filter((playerId) => playerId !== null).length,
  );
  const hasStaggerScorers = $derived(
    draft.hierarchy.primaryPlayerId !== null || draft.hierarchy.secondaryPlayerId !== null,
  );
  const situationsCount = $derived(draft.units.length + draft.rules.length);
  const ballMovementOn = $derived(
    draft.tactics.ballMovement === true || draft.tactics.offense === 'ball-movement',
  );
  const defenseHint = $derived(
    draft.tactics.defense === 'pressure'
      ? 'Force more steals at the cost of energy and defensive rebounds.'
      : draft.tactics.defense === 'protect-paint'
        ? 'Give up more outside shots to protect the rim and secure rebounds.'
        : 'Use each player’s usual defensive tendencies.',
  );
  const saveLabel = $derived(saving ? 'Saving…' : dirty ? 'Save plan' : 'Saved');
  const blueprintRotation = $derived(activeRotationForBlueprint(draft, defaultRotation));
  const passingReadSummaries = $derived(fullCourtPassingReadSummaries(draft, roster));
  const reads = $derived(draft.passingReads?.[readHandler] ?? []);
  const playmakingValues = $derived<Partial<Record<PlaymakingRole, string | null>>>({
    handler: readHandler === '' ? null : readHandler,
    target0: reads[0] ?? null,
    target1: reads[1] ?? null,
  });
  const playmakingDisabled = $derived<readonly PlaymakingRole[]>(
    readHandler === '' ? ['target0', 'target1'] : reads.length === 0 ? ['target1'] : [],
  );
  function passingExclusions(role: PlaymakingRole): readonly string[] {
    if (role === 'handler') return [];
    const other = reads[role === 'target0' ? 1 : 0];
    return [readHandler, other].filter((id): id is string => id !== undefined && id !== '');
  }
  function unitRoleValue(
    unit: FullCourtNamedUnitDraft,
    key: 'primaryPlayerId' | 'floorGeneralPlayerId',
  ): string {
    return fullCourtUnitRolesForLineup(draft.unitRoles, unit.playerIds)?.[key] ?? '';
  }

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
  function setUnitMinutes(index: number, minutes: number): void {
    const unit = draft.units[index];
    if (unit === undefined) return;
    edit(() => {
      const value = clampFullCourtUnitMinutes(minutes);
      if (value === 0) delete unit.plannedMinutes;
      else unit.plannedMinutes = value;
    });
  }
  function swapUnitMinutes(first: number, second: number): void {
    if (locked || first === second) return;
    const left = draft.units[first];
    const right = draft.units[second];
    if (left === undefined || right === undefined) return;
    const leftMinutes = left.plannedMinutes ?? 0;
    const rightMinutes = right.plannedMinutes ?? 0;
    setUnitMinutes(first, rightMinutes);
    setUnitMinutes(second, leftMinutes);
    announcement = 'Planned minutes swapped. Save changes to use them.';
  }
  function addUnit(): void {
    if (locked || draft.units.length >= FULL_COURT_MAX_UNITS) return;
    edit(() => {
      draft.units = [
        ...draft.units,
        {
          name: nextFullCourtUnitName(draft.units),
          playerIds:
            draft.startingFive.length === FULL_COURT_STARTER_SLOTS
              ? [...draft.startingFive]
              : rosterIds.slice(0, FULL_COURT_STARTER_SLOTS),
        },
      ];
    });
  }
  function renameUnit(index: number, name: string): void {
    const unit = draft.units[index];
    if (unit === undefined) return;
    edit(() => (unit.name = name));
  }
  function setUnitLineup(index: number, playerIds: string[]): void {
    const unit = draft.units[index];
    if (unit === undefined) return;
    const previousPlayerIds = [...unit.playerIds];
    edit(() => {
      unit.playerIds = [...playerIds];
      draft.unitRoles = fullCourtUnitRolesAfterLineupChange(
        draft.unitRoles,
        previousPlayerIds,
        playerIds,
      );
    });
  }
  function removeUnit(index: number): void {
    if (draft.units[index] === undefined) return;
    edit(() => (draft.units = draft.units.filter((_unit, position) => position !== index)));
  }
  function useUnitAsClosingFive(index: number): void {
    const unit = draft.units[index];
    if (unit === undefined) return;
    edit(
      () => {
        draft.rotationMode = 'custom';
        draft.closingFive = [...unit.playerIds];
      },
      `${unit.name || 'Named unit'} copied to the closing five. Save changes to use it.`,
    );
  }
  function setUnitRole(
    index: number,
    role: 'primaryPlayerId' | 'floorGeneralPlayerId',
    playerId: string,
  ): void {
    const unit = draft.units[index];
    if (unit === undefined) return;
    edit(
      () =>
        (draft.unitRoles = fullCourtUnitRolesWithRole(
          draft.unitRoles,
          unit.playerIds,
          role,
          playerId,
        )),
    );
  }
  function addRule(kind: FullCourtCoachingRule['kind']): void {
    const ruleId = nextFullCourtRuleId(draft.rules);
    edit(() => {
      draft.rules = [
        ...draft.rules,
        kind === 'closing-lineup'
          ? newFullCourtClosingRule(ruleId, rosterIds)
          : newFullCourtFoulTroubleRule(ruleId, rosterIds),
      ];
    });
  }
  function updateRule(index: number, rule: FullCourtCoachingRule): void {
    if (draft.rules[index] === undefined) return;
    edit(() => (draft.rules = draft.rules.with(index, rule)));
  }
  function removeRule(index: number): void {
    if (draft.rules[index] === undefined) return;
    edit(() => (draft.rules = draft.rules.toSpliced(index, 1)));
  }
  function moveRule(index: number, delta: number): void {
    const moved = draft.rules[index];
    const target = index + delta;
    if (moved === undefined || target < 0 || target >= draft.rules.length) return;
    edit(() => (draft.rules = draft.rules.toSpliced(index, 1).toSpliced(target, 0, moved)));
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
    const level = draft.interfaceLevel;
    seed();
    draft = defaultFullCourtCoachingDraft(defaultRotation, rosterIds);
    draft.interfaceLevel = level;
    readHandler = '';
    announcement =
      'Reset to balanced tactics, automatic rotation, no scoring roles, no star staggering, no named units, and no conditional rules.';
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

  const playerNames = $derived(
    new Map<string, string>(roster.map((player) => [player.playerId, player.displayName])),
  );
  const lineupNames = (ids: readonly string[]) =>
    ids.map((id) => playerNames.get(id) ?? 'Unavailable player').join(', ');
  const opponentThreePointShare = $derived(
    opponent === null ? null : historicalThreePointShare(opponent.roster),
  );
  const opponentThreePointRead = $derived(
    opponentThreePointShare === null || leagueThreePointShare === null
      ? null
      : Math.round(opponentThreePointShare) - Math.round(leagueThreePointShare),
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
    { label: `${String(draft.units.length)} units`, tone: 'neutral' as const },
  ]);
  const planCheckHeadline = $derived(
    issues.length === 0
      ? 'Ready'
      : `${String(issues.length)} ${issues.length === 1 ? 'issue' : 'issues'}`,
  );
  function lineupStrengths(playerIds: readonly string[]) {
    return scoutedRoster === null
      ? []
      : fullCourtLineupFitReport(
          scoutedRoster.filter((player) => playerIds.includes(player.playerId)),
        ).strengths;
  }
  const starterStrengths = $derived(lineupStrengths(draft.startingFive));
</script>

<div class="min-w-0 max-sm:[&_.ui-segmented_button]:min-h-10 sm:[&_.ui-segmented_button]:min-h-9">
  <p class="sr-only" role="status" aria-live="polite">{announcement}</p>

  {#snippet tacticRow(
    label: string,
    value: string,
    options: readonly { value: string; label: string }[],
    onchange: (value: string) => void,
    hint: string | null = null,
  )}
    <div
      class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2.5 first:pt-0 last:pb-0"
    >
      <div class="min-w-0">
        <span class="block text-sm font-semibold">{label}</span>
        {#if hint !== null}
          <span class="mt-0.5 block text-xs leading-snug text-muted-foreground">{hint}</span>
        {/if}
      </div>
      <SegmentedControl
        {label}
        {value}
        options={options.map((option) => ({ ...option, disabled: locked }))}
        {onchange}
      />
    </div>
  {/snippet}

  {#snippet tabIcon(Icon: LucideIcon)}
    <Icon size={14} strokeWidth={2} aria-hidden="true" />
  {/snippet}

  <form
    onsubmit={(event) => {
      event.preventDefault();
      void save();
    }}
    novalidate
  >
    {#if !readOnly}
      <div
        class="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border px-3.5 py-2 transition-colors {dirty
          ? 'sticky top-2 z-20 border-primary/45 bg-surface-1 shadow-[0_10px_28px_-14px_rgba(0,0,0,0.65)]'
          : 'border-line-soft bg-surface-1 lg:sticky lg:top-2 lg:z-20'}"
      >
        <p
          class="flex min-w-0 items-center gap-2 text-xs font-medium mr-auto {dirty
            ? 'text-foreground'
            : savedMessage !== null
              ? 'text-positive'
              : 'text-muted-foreground max-lg:w-full'}"
          role="status"
          aria-live="polite"
        >
          {#if dirty}
            <span
              class="inline-block h-2 w-2 shrink-0 rounded-full bg-primary animate-pulse motion-reduce:animate-none"
              aria-hidden="true"
            ></span>
            <span>Unsaved changes — save to apply next game.</span>
          {:else if savedMessage !== null}
            <Check size={14} class="shrink-0" aria-hidden="true" />
            <span>{savedMessage}</span>
          {:else}
            <span class="ui-micro">Saved plan is active from your next game.</span>
          {/if}
        </p>
        <ActionRow>
          {#snippet primary()}
            <Button
              type="submit"
              size="sm"
              tone={dirty ? 'primary' : 'secondary'}
              loading={saving}
              disabled={!validation.valid || locked || !dirty}
            >
              {saveLabel}
            </Button>
          {/snippet}
          {#snippet secondary()}
            <Button size="sm" tone="secondary" disabled={locked || !dirty} onclick={discard}>
              Discard
            </Button>
          {/snippet}
          {#snippet tertiary()}
            <Button size="sm" tone="ghost" disabled={locked} onclick={reset}>
              Reset to staff plan
            </Button>
          {/snippet}
        </ActionRow>
      </div>
    {/if}
    {#if saveError !== null}
      <Alert tone="danger" class="mb-3">{saveError}</Alert>
    {/if}

    <header
      class="overflow-hidden rounded-xl border border-line-soft border-l-[3px] border-l-primary bg-surface-1"
    >
      <div
        class="flex flex-wrap items-start justify-between gap-4 bg-[radial-gradient(80%_140%_at_0%_0%,color-mix(in_srgb,var(--color-primary)_10%,transparent),transparent_58%)] px-5 py-4"
      >
        <div class="min-w-0">
          <h3
            class="font-display text-[clamp(1.6rem,4vw,2.25rem)] leading-none font-extrabold tracking-tight"
          >
            Coaching Board
          </h3>
          <p class="mt-1.5 text-sm text-muted-foreground">
            {readOnly
              ? 'The plan used for this run.'
              : opponent === null
                ? 'Season game plan'
                : `Next game vs. ${opponent.displayName}`}
          </p>
        </div>
        <div
          class="flex max-w-[30rem] flex-wrap items-center justify-end gap-1.5"
          aria-label="Plan summary"
        >
          {#if !readOnly}
            {#each planPulse as pulse (pulse.label)}
              <Badge tone={pulse.tone}>{pulse.label}</Badge>
            {/each}
          {/if}
          <Badge tone={issues.length > 0 ? 'negative' : validation.valid ? 'positive' : 'accent'}>
            {planCheckHeadline}
          </Badge>
        </div>
      </div>

      <div class="border-t border-line-soft bg-surface-2/40 px-2 sm:px-3 [&_.ui-tabs]:border-b-0">
        {#snippet planIcon()}{@render tabIcon(SlidersHorizontal)}{/snippet}
        {#snippet rotationIcon()}{@render tabIcon(Users)}{/snippet}
        {#snippet situationsIcon()}{@render tabIcon(GitBranch)}{/snippet}
        <Tabs
          label="Coaching workspace"
          value={workspace}
          idPrefix="coaching"
          variant="underline"
          fullWidth
          onchange={(next) => (workspace = next)}
          options={[
            {
              value: 'plan',
              label: 'Game Plan',
              icon: planIcon,
              badge: !readOnly && hierarchyRolesSet > 0 ? hierarchyRolesSet : null,
            },
            {
              value: 'rotation',
              label: 'Rotation',
              icon: rotationIcon,
              badge: !readOnly ? `${displayedMinutes}'` : null,
            },
            {
              value: 'situations',
              label: 'Situations',
              icon: situationsIcon,
              badge: situationsCount > 0 ? situationsCount : null,
            },
          ]}
        />
      </div>
    </header>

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

      <div
        id="coaching-panel-plan"
        role="tabpanel"
        aria-labelledby="coaching-tab-plan"
        class={workspace === 'plan' ? 'mt-3 grid gap-3' : 'hidden'}
      >
        <Panel as="section" padding="md" class="flex flex-col" aria-label="Team tactics">
          <SectionHeading
            level={4}
            size="sm"
            title="Team tactics"
            description={fullCourtTacticsSummary(draft.tactics)}
          />
          <div class="mt-3 flex flex-col divide-y divide-line-soft">
            {@render tacticRow('Pace', draft.tactics.pace, PACE_OPTIONS, setPace)}
            {@render tacticRow(
              'Shot emphasis',
              draft.tactics.offense === 'ball-movement' ? 'balanced' : draft.tactics.offense,
              OFFENSE_OPTIONS,
              setShotEmphasis,
            )}
            <label
              class="flex cursor-pointer items-center justify-between gap-4 py-2.5 select-none {locked
                ? 'cursor-not-allowed opacity-60'
                : ''}"
            >
              <span class="min-w-0">
                <span class="block text-sm font-semibold">Move the ball</span>
                <span class="mt-0.5 block text-xs leading-snug text-muted-foreground">
                  More passing and assists, with slightly more turnover risk.
                </span>
              </span>
              <span class="relative inline-flex h-6 w-11 shrink-0 items-center">
                <input
                  type="checkbox"
                  class="peer sr-only"
                  disabled={locked}
                  checked={ballMovementOn}
                  onchange={(event) => setBallMovement(event.currentTarget.checked)}
                />
                <span
                  class="h-6 w-11 rounded-full border border-line-strong bg-surface-3 transition-colors peer-checked:border-primary peer-checked:bg-primary peer-focus-visible:ring-2 peer-focus-visible:ring-ring"
                  aria-hidden="true"
                ></span>
                <span
                  class="pointer-events-none absolute left-0.5 h-5 w-5 rounded-full bg-foreground shadow transition-transform peer-checked:translate-x-5 peer-checked:bg-primary-foreground"
                  aria-hidden="true"
                ></span>
              </span>
            </label>
            {@render tacticRow(
              'Defense',
              draft.tactics.defense,
              DEFENSE_OPTIONS,
              setDefense,
              defenseHint,
            )}
          </div>
          {#if !readOnly && opponent !== null && opponentThreePointShare !== null}
            <p class="mt-2 border-t border-line-soft pt-2 text-xs text-muted-foreground">
              {opponent.displayName} &middot; {Math.round(opponentThreePointShare)}% historical
              three-point share
              {#if opponentThreePointRead !== null}
                {#if opponentThreePointRead === 0}
                  &middot; matches the league average
                {:else}
                  &middot; {Math.abs(opponentThreePointRead)} pts
                  {opponentThreePointRead > 0 ? 'above' : 'below'} the league average
                {/if}
              {/if}
            </p>
          {/if}
          {#if !readOnly}
            <div class="mt-4 border-t border-line-soft pt-4">
              <FullCourtBlueprintPicker
                tactics={draft.tactics}
                {roster}
                rotation={blueprintRotation}
                hierarchy={draft.hierarchy}
                disabled={locked}
                onApplyTactics={applyTactics}
                onApplyBlueprint={applyBlueprint}
                {onListBlueprints}
                {onSaveBlueprint}
                {onRemoveBlueprint}
              />
            </div>
          {/if}
        </Panel>
        {#if !readOnly}
          <Panel as="section" padding="md" aria-label="Scoring hierarchy">
            <SectionHeading
              level={4}
              size="sm"
              title="Scoring hierarchy"
              description="Choose who the offense plays through, in order."
            />
            <FullCourtHierarchyCards
              hierarchy={draft.hierarchy}
              {roster}
              {art}
              {locked}
              onChange={setHierarchyRole}
            />
          </Panel>
          <Panel as="section" padding="md" aria-label="Playmaking">
            <SectionHeading
              level={4}
              size="sm"
              title="Playmaking"
              description="Choose the ball handler, then the reads he looks for."
            />
            <FullCourtRoleCards
              roles={PLAYMAKING_ROLES}
              values={playmakingValues}
              {roster}
              {art}
              {locked}
              disabledKeys={playmakingDisabled}
              excludedIds={passingExclusions}
              onChange={setPlaymakingRole}
            />
            <div class="mt-3 flex flex-wrap items-center justify-between gap-2">
              <p class="text-xs text-muted-foreground">
                The top target gets the strongest preference. Players still follow their tendencies.
              </p>
              {#if passingReadSummaries.length > 0}
                <div class="flex flex-wrap items-center gap-1.5" aria-label="Saved passing reads">
                  <span class="ui-micro">Saved reads</span>
                  {#each passingReadSummaries as entry (entry.handler)}
                    <button
                      type="button"
                      class="min-h-8 rounded-full border px-3 py-1 text-xs font-medium transition-colors {readHandler ===
                      entry.handler
                        ? 'border-primary bg-primary/12 text-primary'
                        : 'border-line-soft bg-surface-2 text-muted-foreground hover:border-line-strong hover:text-foreground'}"
                      aria-pressed={readHandler === entry.handler}
                      onclick={() => (readHandler = entry.handler)}
                    >
                      {entry.handlerName} &rarr; {entry.targetNames.join(', ')}
                    </button>
                  {/each}
                </div>
              {/if}
            </div>
            {#each draft.units as unit, index (index)}
              <fieldset class="mt-4 grid gap-2 md:grid-cols-2">
                <legend class="text-sm font-semibold">{unit.name}</legend>
                {#if scoutedRoster !== null}
                  {@const strengths = lineupStrengths(unit.playerIds)}
                  {#if strengths.length}
                    <p class="text-xs text-muted-foreground md:col-span-2">
                      {strengths.map((strength) => LINEUP_FINDING_LABELS[strength.code]).join(', ')}
                    </p>
                  {/if}
                {/if}
                {#each UNIT_ROLE_KEYS as role (role)}
                  <FullCourtSelect
                    label={role === 'primaryPlayerId' ? 'Scoring priority' : 'Initiator'}
                    value={unitRoleValue(unit, role)}
                    disabled={locked}
                    onchange={(playerId) => setUnitRole(index, role, playerId)}
                  >
                    <option value="">Use team role</option>
                    {#each unit.playerIds as id (id)}
                      <option value={id}>{playerNames.get(id)}</option>
                    {/each}
                  </FullCourtSelect>
                {/each}
              </fieldset>
            {/each}
          </Panel>
        {/if}
      </div>
      <div
        id="coaching-panel-rotation"
        role="tabpanel"
        aria-labelledby="coaching-tab-rotation"
        class={workspace === 'rotation' ? 'mt-3 grid gap-3' : 'hidden'}
      >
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
                  options={ROTATION_OPTIONS.map((option) => ({
                    ...option,
                    disabled: locked,
                  }))}
                  onchange={setRotationMode}
                />
              {/if}
            {/snippet}
          </SectionHeading>

          <StatGrid columns={4} mobile={2} class="mt-3">
            {#each [{ label: 'Players used', value: rotationSummary.rows.length, note: `${displayedMinutes} planned minutes` }, { label: 'Heavy-minute players', value: rotationSummary.heavyCount, note: '40 or more planned minutes' }, { label: 'Fatigue-capped', value: rotationSummary.cappedCount, note: rotationSummary.cappedCount === 0 ? 'Targets hold up' : 'Projected 3+ min below target' }, { label: 'Availability', value: rotationSummary.headline, note: rotationSummary.note }] as tile (tile.label)}
              <StatTile
                label={tile.label}
                size="sm"
                surface="tile"
                value={tile.value}
                note={tile.note}
              />
            {/each}
          </StatGrid>

          {#if !readOnly}
            <label class="flex items-start gap-2">
              <input
                type="checkbox"
                class="mt-0.5 size-4 shrink-0 accent-primary"
                checked={draft.staggerStars}
                disabled={locked}
                onchange={(event) => setStaggerStars(event.currentTarget.checked)}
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

          <div class="mt-3 grid gap-3 min-[900px]:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
            <section
              class="min-w-0 rounded-xl border border-line-soft bg-surface-1 p-3"
              aria-label="Starting five"
            >
              <div class="mb-2 flex items-baseline justify-between gap-2">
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

            <section
              class="min-w-0 rounded-xl border border-line-soft bg-surface-1 p-3"
              aria-label="Rotation share"
            >
              <div class="mb-2 flex items-baseline justify-between gap-2">
                <p class="ui-label">Rotation share</p>
                <p class="ui-micro">0–48 minutes</p>
              </div>
              <FullCourtRotationLadder rows={rotationSummary.rows} {art} {onOpenPlayer} />
            </section>
          </div>

          <div class="mt-4 border-t border-line-soft pt-3" aria-label="Minutes" role="group">
            <SectionHeading level={4} size="sm" title="Minutes">
              {#snippet actions()}
                {#if !readOnly && editingRotation}
                  <Button tone="secondary" size="sm" disabled={locked} onclick={autofillMinutes}>
                    Autofill minutes
                  </Button>
                  <Button
                    tone="secondary"
                    size="sm"
                    disabled={locked || minutesGap === 0}
                    onclick={() => {
                      rebalanceMinutes();
                    }}
                  >
                    Rebalance minutes
                  </Button>
                {/if}
                <Badge tone={minutesTone('neutral')}>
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
              {onOpenPlayer}
              onMinutes={setMinutes}
              onToggleLock={toggleMinuteLock}
              onSit={sitPlayer}
            />
          </div>

          {#if editingRotation}
            <div class="mt-4 border-t border-line-soft pt-3">
              <label class="flex items-center gap-2 text-sm font-semibold">
                <input
                  type="checkbox"
                  class="size-4 accent-primary"
                  checked={draft.closingFive !== null}
                  disabled={locked}
                  onchange={(event) => toggleClosingFive(event.currentTarget.checked)}
                />
                Set a closing five
              </label>
              <p class="mt-1 text-[11px] leading-snug text-muted-foreground">
                Optional. Used in late, close games.
              </p>
              {#if draft.closingFive !== null}
                <div class="mt-2">
                  <FullCourtLineupSlots
                    playerIds={draft.closingFive}
                    {roster}
                    labelPrefix="Closer"
                    layout="fixed"
                    disabled={locked}
                    onChange={setClosingFive}
                  />
                </div>
              {/if}
            </div>
          {/if}
        </Panel>
      </div>
      <div
        id="coaching-panel-situations"
        role="tabpanel"
        aria-labelledby="coaching-tab-situations"
        class={workspace === 'situations' ? 'mt-3 grid gap-3' : 'hidden'}
      >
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
                onSwapMinutes={swapUnitMinutes}
                onLineup={setUnitLineup}
                onUseAsClosingFive={useUnitAsClosingFive}
              />
            </div>
          </Panel>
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
          <Panel as="section" padding="sm" aria-label="Saved situations and roles">
            <SectionHeading level={4} size="sm" title="Game plan" />
            <dl class="mt-3 grid gap-3 text-sm sm:grid-cols-2">
              {#each HIERARCHY_ROLES as role (role.key)}
                {@const id = draft.hierarchy[role.key]}
                <div>
                  <dt class="text-muted-foreground">{role.label}</dt>
                  <dd class="font-semibold">{id === null ? 'Staff choice' : lineupNames([id])}</dd>
                </div>
              {/each}
              <div>
                <dt class="text-muted-foreground">Star rotation</dt>
                <dd>
                  {draft.staggerStars && hasStaggerScorers
                    ? 'Keep a leading scorer on the floor when possible'
                    : 'Normal substitutions'}
                </dd>
              </div>
            </dl>
            <details class="mt-3 rounded-lg border border-line-soft bg-surface-1 p-3">
              <summary class="flex min-h-11 cursor-pointer items-center text-sm font-semibold">
                Lineup groups and game situations
              </summary>
              <ul class="mt-2 grid gap-2 text-sm">
                {#each draft.units as unit, index (index)}
                  <li><strong>{unit.name}</strong> · {lineupNames(unit.playerIds)}</li>
                {:else}
                  <li class="text-muted-foreground">No saved lineup groups.</li>
                {/each}
                {#each draft.rules as rule (rule.ruleId)}
                  {#if rule.kind === 'closing-lineup'}
                    <li>
                      With {Math.floor(rule.secondsRemainingMax / 60)}:{String(
                        rule.secondsRemainingMax % 60,
                      ).padStart(2, '0')} or less left and the score within {rule.scoreMarginMax} points,
                      use {lineupNames(rule.lineup)}.
                    </li>
                  {:else}
                    <li>
                      At {rule.foulLimit} fouls, replace {lineupNames([rule.playerId])} with {rule.replacementPlayerId ==
                      null
                        ? 'a staff-selected substitute'
                        : lineupNames([rule.replacementPlayerId])}.
                    </li>
                  {/if}
                {:else}
                  <li class="text-muted-foreground">The staff handles in-game adjustments.</li>
                {/each}
              </ul>
            </details>
          </Panel>
        {/if}
      </div>
    </fieldset>
  </form>
</div>
