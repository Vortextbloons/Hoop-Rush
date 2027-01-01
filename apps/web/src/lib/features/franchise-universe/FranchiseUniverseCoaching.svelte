<script lang="ts">
  import { appearanceWithTeamJersey } from './universe-presentation.js';
  import { untrack } from 'svelte';
  import './styles/coaching.css';
  import type {
    UniverseOffseasonProgram,
    UniverseState,
    UniverseTrainingFocus,
    UniverseTrainingIntensity,
    PlayerId,
  } from '@hoop-rush/data-contracts';
  import { UNIVERSE_MINUTE_TOTAL } from '@hoop-rush/data-contracts';
  import {
    Brain,
    Check,
    Crosshair,
    Dumbbell,
    GraduationCap,
    Hand,
    HeartPulse,
    RefreshCw,
    RotateCcw,
    Save,
    Scale,
    Search,
    Shield,
    Undo2,
    Users,
    Waypoints,
    Zap,
  } from '@lucide/svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import { trackStickyControlHeight } from '#lib/actions/bottom-chrome.js';
  import Button from '#lib/components/ui/Button.svelte';
  import ConfirmDialog from '#lib/components/ui/ConfirmDialog.svelte';
  import Meter from '#lib/components/ui/Meter.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SectionHeading from '#lib/components/ui/SectionHeading.svelte';
  import StatGrid from '#lib/components/ui/StatGrid.svelte';
  import StatTile from '#lib/components/ui/StatTile.svelte';
  import Tabs from '#lib/components/ui/Tabs.svelte';
  import TextField from '#lib/components/ui/TextField.svelte';
  import RosterList from '#lib/components/basketball/RosterList.svelte';
  import type { RosterListRow } from '#lib/ui/player-view.js';
  import { formatPositions } from '#lib/player-positions.js';
  import FranchiseUniverseMinutesBoard from './FranchiseUniverseMinutesBoard.svelte';
  import RatingRing from '#lib/components/basketball/RatingRing.svelte';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import FranchiseUniverseRotationPreview from './FranchiseUniverseRotationPreview.svelte';
  import FranchiseUniverseStartingFive from './FranchiseUniverseStartingFive.svelte';
  import FranchiseUniverseWarRoom from './FranchiseUniverseWarRoom.svelte';
  import { useUniverseController } from './universe-context.js';
  import {
    offseasonProgramHint,
    offseasonProgramLabel,
    trainingFocusHint,
    trainingFocusLabel,
    trainingIntensityHint,
    trainingIntensityLabel,
    userRosterOf,
  } from './universe-presentation.js';
  import {
    UNIVERSE_ROTATION_PRESET_OPTIONS,
    buildUniverseCoachingModel,
    buildUniverseDevelopmentRows,
    universeTwoWayGamesPlayedOf,
  } from './universe-coaching-model.js';
  import { promiseBadgeForRow, promiseTrackerForRun } from './universe-promise-tracker.js';
  import { developmentSpotlightForRun } from './universe-development-spotlight.ts';
  import { _loadNamedRotationPresets, _saveNamedRotationPresets, type NamedRotationPreset } from './universe-controller-storage.ts';
  import {
    applyDraftMinutesEdit,
    applyRotationPreset,
    createUniverseRotationDraft,
    rebalanceDraftMinutes,
    resetDraftToAuto,
    rotationDraftPayload,
    rotationDraftSignature,
    setDraftStartingFiveSlot,
    toggleDraftLock,
    validateRotationDraft,
    type UniverseRotationDraft,
    type UniverseRotationPresetId,
  } from './universe-rotation-draft.js';

  let { run }: { run: UniverseState } = $props();

  const controller = useUniverseController();

  const roster = $derived(userRosterOf(run));
  const health = $derived(run.season.health[run.userTeamId]);

  let draft = $state<UniverseRotationDraft>(
    untrack(() =>
      createUniverseRotationDraft(userRosterOf(run), run.coaching, {
        phase: run.phase,
        twoWayGamesPlayed: universeTwoWayGamesPlayedOf(run),
      }),
    ),
  );
  let savedSignature = $state(untrack(() => rotationDraftSignature(draft)));
  let savedMinuteTargets = $state<Readonly<Record<string, number>>>(untrack(() => ({ ...draft.minuteTargets })));
  let lastEditedId: string | null = null;
  let intensity = $state<UniverseTrainingIntensity>(untrack(() => run.coaching.trainingIntensity ?? 'standard'));
  let devPlayerId = $state<string>(untrack(() => run.coaching.developmentPlayerId ?? ''));
  let trainingFocus = $state<string>(untrack(() => run.coaching.trainingFocus ?? ''));
  let offseasonProgram = $state<string>(untrack(() => run.coaching.offseasonProgram ?? ''));
  let announcement = $state('');
  let coachingTab = $state<'rotation' | 'warroom' | 'methodology'>('rotation');
  let rotationError = $state<string | null>(null);
  let rotationNotice = $state<string | null>(null);
  let coachingError = $state<string | null>(null);
  let coachingNotice = $state<string | null>(null);
  let devSearch = $state('');
  let devUnder25 = $state(false);
  let devSortPotential = $state(false);
  let pendingAction = $state<'discard-rotation' | 'discard-coaching' | 'reset-rotation' | null>(null);

  const trainingFocusOptions = [
    { value: 'shooting', icon: Crosshair },
    { value: 'defense', icon: Shield },
    { value: 'playmaking', icon: Waypoints },
    { value: 'rebounding', icon: Hand },
    { value: 'athleticism', icon: Zap },
    { value: 'iq', icon: Brain },
  ] as const;
  const offseasonProgramOptions = [
    { value: 'skills', icon: GraduationCap },
    { value: 'strength', icon: Dumbbell },
    { value: 'recovery', icon: HeartPulse },
    { value: 'chemistry', icon: Users },
  ] as const;

  const {
    injuredIds,
    rotationDirty,
    validation,
    coachingDirty,
    preview,
    devPreviewMinutes,
    devTension,
    devPlayer,
    planSummary,
    coachingTabOptions,
    rotationActiveCount,
  } = $derived(
    buildUniverseCoachingModel({ run, roster, health, draft, savedSignature, intensity, devPlayerId, trainingFocus, offseasonProgram }),
  );
  const devRows = $derived(
    buildUniverseDevelopmentRows({
      roster: devUnder25 ? roster.filter((player) => player.age < 25) : roster,
      preview,
      draft,
      injuredIds,
      devSearch,
    }),
  );
  const visibleDevRows = $derived.by(() => {
    const rows = [...devRows];
    if (devSortPotential) {
      const potentialById = new Map<string, number>(roster.map((player) => [String(player.playerId), player.potentialOverall]));
      rows.sort((left, right) => (potentialById.get(right.id) ?? 0) - (potentialById.get(left.id) ?? 0));
    }
    return rows;
  });
  // Featured growth target: the saved focus player, or — with none picked —
  // the young player with the most realistic headroom left.
  const recommendedDevPlayer = $derived.by(() => {
    const candidates = roster
      .filter((player) => player.age <= 24)
      .sort(
        (left, right) =>
          right.potentialOverall - right.summaryRatings.overallRating - (left.potentialOverall - left.summaryRatings.overallRating),
      );
    return candidates[0] ?? null;
  });
  const featuredDevPlayer = $derived(devPlayer ?? recommendedDevPlayer);
  const featuredDevSkills = $derived.by(() => {
    if (featuredDevPlayer === null) return [];
    return Object.entries(featuredDevPlayer.detailedRatings)
      .filter((entry): entry is [string, number] => typeof entry[1] === 'number')
      .sort((left, right) => right[1] - left[1])
      .slice(0, 3)
      .map(([key, value]) => ({ label: key.replace(/([a-z])([A-Z])/g, '$1 $2'), value: Math.round(value) }));
  });
  // If the focus player is traded or waived, fall back to balanced instead
  // of pointing the plan at a player who is no longer here.
  $effect(() => {
    if (devPlayerId !== '' && !roster.some((player) => player.playerId === devPlayerId)) {
      devPlayerId = '';
    }
  });
  const devSpotlight = $derived(developmentSpotlightForRun(run));
  const promiseBadges = $derived.by(() => {
    const map = new Map<string, { label: string; kind: 'warn' | 'accent' | 'muted' }>();
    for (const row of promiseTrackerForRun(run)) map.set(row.playerId, promiseBadgeForRow(row));
    return map;
  });

  function selectCoachingTab(next: 'rotation' | 'warroom' | 'methodology'): void {
    coachingTab = next;
    announcement =
      next === 'rotation'
        ? 'Rotation and minutes tab selected.'
        : next === 'warroom'
          ? 'Game plan tab selected.'
          : 'Development tab selected.';
  }
  function clearRotationFeedback(): void {
    rotationError = null;
    rotationNotice = null;
  }

  function clearCoachingFeedback(): void {
    coachingError = null;
    coachingNotice = null;
  }

  function playerName(playerId: string): string {
    return roster.find((player) => player.playerId === playerId)?.displayName ?? playerId;
  }

  function editIntensity(next: UniverseTrainingIntensity): void {
    intensity = next;
    clearCoachingFeedback();
    announcement = `${trainingIntensityLabel(next)} training selected. Save plan to apply.`;
  }

  function editTrainingFocus(next: string): void {
    trainingFocus = next;
    clearCoachingFeedback();
    announcement =
      next === ''
        ? 'Training focus cleared. Save plan to apply.'
        : `${trainingFocusLabel(next as UniverseTrainingFocus)} training focus selected. Save plan to apply.`;
  }

  function editOffseasonProgram(next: string): void {
    offseasonProgram = next;
    clearCoachingFeedback();
    announcement =
      next === ''
        ? 'Offseason program cleared. Save plan to apply.'
        : `${offseasonProgramLabel(next as UniverseOffseasonProgram)} program selected. Save plan to apply.`;
  }

  function editDevPlayer(next: string): void {
    devPlayerId = next;
    clearCoachingFeedback();
    announcement =
      next === '' ? 'Development focus cleared. Save plan to apply.' : `${playerName(next)} set as development focus. Save plan to apply.`;
  }

  function discardCoachingPlan(): void {
    if (controller.busy) return;
    intensity = run.coaching.trainingIntensity ?? 'standard';
    devPlayerId = run.coaching.developmentPlayerId ?? '';
    trainingFocus = run.coaching.trainingFocus ?? '';
    offseasonProgram = run.coaching.offseasonProgram ?? '';
    devSearch = '';
    clearCoachingFeedback();
    announcement = 'Unsaved coaching changes discarded.';
  }

  function devRowAriaLabel(row: RosterListRow, selected: boolean): string {
    const minutes = row.minutes ?? 0;
    return selected
      ? `${row.name} is the development focus, ${row.overall} overall, projected ${minutes} minutes`
      : `Set ${row.name} as development focus, ${row.overall} overall, projected ${minutes} minutes`;
  }

  async function saveCoachingPlan(): Promise<void> {
    if (controller.busy || !coachingDirty) return;
    clearCoachingFeedback();
    const ok = await controller.dispatch(
      {
        type: 'set-hot-seat-coaching',
        trainingIntensity: intensity,
        trainingFocus: trainingFocus === '' ? null : (trainingFocus as UniverseTrainingFocus),
        offseasonProgram: offseasonProgram === '' ? null : (offseasonProgram as UniverseOffseasonProgram),
        developmentPlayerId: devPlayerId === '' ? null : (devPlayerId as PlayerId),
      },
      { busyLabel: 'Saving coaching plan…', successPrefix: 'Coaching saved.' },
    );
    if (ok) {
      coachingNotice = 'Coaching plan saved. It applies from your next game.';
      announcement = coachingNotice;
    } else {
      coachingError = controller.error ?? controller.notice?.text ?? 'Coaching plan could not be saved. Try again.';
    }
  }

  function editSlot(slot: number, playerId: string): void {
    if (controller.busy) return;
    clearRotationFeedback();
    let next = setDraftStartingFiveSlot(draft, roster, slot, playerId);
    if ((next.minuteTargets[playerId] ?? 0) < 1) {
      next = applyDraftMinutesEdit(next, roster, playerId, 1, { developmentPlayerId: devPlayerId === '' ? null : devPlayerId, injuredIds });
      announcement = `${playerName(playerId)} moved into the starting five at 1 minute; untouched minutes were auto-balanced.`;
    } else {
      announcement = `${playerName(playerId)} moved into the starting five.`;
    }
    draft = next;
    lastEditedId = null;
  }

  function editMinutes(playerId: string, minutes: number): void {
    if (controller.busy) return;
    clearRotationFeedback();
    // Live auto-balance: the edited player keeps his new number, players
    // already touched or locked this session keep theirs, and the
    // untouched pool absorbs the difference so the board holds 240.
    draft = applyDraftMinutesEdit(draft, roster, playerId, minutes, {
      developmentPlayerId: devPlayerId === '' ? null : devPlayerId,
      injuredIds,
    });
    lastEditedId = playerId;
  }

  function toggleLock(playerId: string): void {
    if (controller.busy) return;
    clearRotationFeedback();
    const locked = draft.lockedIds.includes(playerId);
    draft = toggleDraftLock(draft, playerId);
    announcement = locked ? `${playerName(playerId)} minutes unlocked.` : `${playerName(playerId)} minutes locked.`;
  }

  function autoBalance(): void {
    if (controller.busy) return;
    clearRotationFeedback();
    const next = rebalanceDraftMinutes(draft, roster, { lastEditedId, developmentPlayerId: devPlayerId === '' ? null : devPlayerId });
    draft = next;
    lastEditedId = null;
    const lockedCount = next.lockedIds.length;
    const nextValidation = validateRotationDraft(next, roster);
    announcement = nextValidation.valid
      ? `Minutes auto-balanced to ${UNIVERSE_MINUTE_TOTAL}${lockedCount > 0 ? ` while keeping ${lockedCount} locked` : ''}.`
      : `Auto-balance reached ${nextValidation.totalMinutes} minutes. ${nextValidation.errors[0] ?? ''}`;
  }

  const rotationPresetOptions = UNIVERSE_ROTATION_PRESET_OPTIONS;

  // User-named rotation presets (per run): save the current draft shape,
  // reapply it after trades/injuries reshuffle the roster.
  let namedPresets = $state<readonly NamedRotationPreset[]>(untrack(() => _loadNamedRotationPresets(run.runId)));
  let namedPresetName = $state('');
  let lastPresetRunId = run.runId;
  $effect(() => {
    if (run.runId === lastPresetRunId) return;
    lastPresetRunId = run.runId;
    namedPresets = _loadNamedRotationPresets(run.runId);
    namedPresetName = '';
  });

  function saveNamedPreset(): void {
    const name = namedPresetName.trim().slice(0, 40);
    if (name === '' || controller.busy) return;
    const next: NamedRotationPreset[] = [
      ...namedPresets.filter((preset) => preset.name !== name),
      { name, startingFive: [...draft.startingFive], minuteTargets: { ...draft.minuteTargets }, lockedIds: [...draft.lockedIds] },
    ].slice(-12);
    namedPresets = next;
    _saveNamedRotationPresets(run.runId, next);
    namedPresetName = '';
    clearRotationFeedback();
    announcement = `Rotation preset “${name}” saved.`;
  }

  function applyNamedPreset(preset: NamedRotationPreset): void {
    if (controller.busy) return;
    clearRotationFeedback();
    const rosterIds = new Set<string>(roster.map((player) => player.playerId));
    const minuteTargets: Record<string, number> = {};
    for (const [playerId, minutes] of Object.entries(preset.minuteTargets)) {
      if (rosterIds.has(playerId)) minuteTargets[playerId] = minutes;
    }
    draft = {
      startingFive: preset.startingFive.filter((id) => rosterIds.has(id)) as unknown as typeof draft.startingFive,
      minuteTargets,
      lockedIds: preset.lockedIds.filter((id) => rosterIds.has(id)),
      editedIds: [],
    };
    lastEditedId = null;
    announcement = `Applied rotation preset “${preset.name}”. Review minutes, then save rotation.`;
  }

  function deleteNamedPreset(name: string): void {
    namedPresets = namedPresets.filter((preset) => preset.name !== name);
    _saveNamedRotationPresets(run.runId, namedPresets);
  }

  function applyPreset(preset: UniverseRotationPresetId): void {
    if (controller.busy) return;
    clearRotationFeedback();
    const limits = new Map<string, number>();
    for (const player of roster) {
      const entry = health?.players[player.playerId];
      if (entry !== undefined && (entry.returnGamesRemaining ?? 0) > 0 && entry.minutesLimit !== null && entry.minutesLimit !== undefined) {
        limits.set(player.playerId, entry.minutesLimit);
      }
    }
    draft = applyRotationPreset(draft, roster, preset, {
      injuredIds,
      developmentPlayerId: devPlayerId === '' ? null : devPlayerId,
      minutesLimits: limits,
    });
    lastEditedId = null;
    const label = preset === 'tight-8' ? 'Tight 8' : preset === 'balanced-9' ? 'Balanced 9' : 'Deep 10';
    announcement = `${label} rotation preset applied. Save rotation to confirm.`;
  }

  function resetAuto(): void {
    if (controller.busy) return;
    clearRotationFeedback();
    draft = resetDraftToAuto(roster, { developmentPlayerId: devPlayerId === '' ? null : devPlayerId });
    lastEditedId = null;
    announcement = 'Rotation reset to an automatic five and minute plan. Save to apply.';
  }

  function discardDraft(): void {
    if (controller.busy) return;
    clearRotationFeedback();
    draft = createUniverseRotationDraft(roster, run.coaching);
    lastEditedId = null;
    announcement = 'Unsaved rotation changes discarded.';
  }

  function requestResetAuto(): void {
    if (rotationDirty) pendingAction = 'reset-rotation';
    else resetAuto();
  }

  function confirmPendingAction(): void {
    const action = pendingAction;
    pendingAction = null;
    if (action === 'discard-rotation') discardDraft();
    else if (action === 'discard-coaching') discardCoachingPlan();
    else if (action === 'reset-rotation') resetAuto();
  }

  async function saveRotation(): Promise<void> {
    if (controller.busy || !rotationDirty || !validation.valid) return;
    clearRotationFeedback();
    const payload = rotationDraftPayload(draft, roster);
    const ok = await controller.dispatch(
      { type: 'set-hot-seat-rotation', startingFive: payload.startingFive, minuteTargets: payload.minuteTargets },
      { busyLabel: 'Saving rotation…', successPrefix: 'Rotation saved.' },
    );
    if (ok) {
      savedSignature = rotationDraftSignature(draft);
      savedMinuteTargets = { ...draft.minuteTargets };
      rotationNotice = 'Rotation saved. It applies from your next game.';
      announcement = rotationNotice;
    } else {
      rotationError = controller.error ?? controller.notice?.text ?? 'Rotation could not be saved. Try again.';
    }
  }
</script>

<div class="hs-grid-safe grid w-full min-w-0 gap-4">
  <p class="sr-only" role="status" aria-live="polite">{announcement}</p>

  <h2 class="sr-only">Coaching</h2>

  <div class="hs-coaching-tabs min-w-0">
    <Tabs
      label="Coaching workspace"
      value={coachingTab}
      options={coachingTabOptions}
      onchange={selectCoachingTab}
      variant="underline"
      fullWidth
      idPrefix="hs-coaching"
    />
  </div>

  {#if coachingTab === 'rotation'}
    <div
      role="tabpanel"
      id="hs-coaching-panel-rotation"
      aria-labelledby="hs-coaching-tab-rotation"
      class="hs-coaching-panel-rotation min-w-0"
      tabindex="0"
    >
      <Panel as="section" padding="roomy" class="hs-glass hs-glass-rim grid content-start gap-4">
        <SectionHeading level={3} size="roomy" title="Rotation">
          {#snippet actions()}
            <div class="flex flex-wrap items-center justify-end gap-2">
              <div class="hs-rot-presets" role="group" aria-label="Rotation presets">
                {#each rotationPresetOptions as preset (preset.id)}
                  <Button
                    variant="surface"
                    class="hs-rot-preset"
                    data-active={rotationActiveCount === preset.count ? 'true' : undefined}
                    disabled={controller.busy}
                    title={preset.hint}
                    onclick={() => applyPreset(preset.id)}
                  >
                    {preset.label}
                  </Button>
                {/each}
              </div>
              <span class="hs-rot-sep" aria-hidden="true"></span>
              <Button size="sm" tone="secondary" disabled={controller.busy} onclick={autoBalance} title="Auto-balance minutes to 240">
                <RefreshCw size={14} aria-hidden="true" /> Balance
              </Button>
              <Button size="sm" tone="ghost" disabled={controller.busy} onclick={requestResetAuto} title="Reset rotation to auto">
                <RotateCcw size={14} aria-hidden="true" /> Reset
              </Button>
              {#if rotationDirty}
                <Button
                  size="sm"
                  tone="ghost"
                  class="hs-fade-enter"
                  disabled={controller.busy}
                  onclick={() => (pendingAction = 'discard-rotation')}
                >
                  <Undo2 size={14} aria-hidden="true" /> Discard
                </Button>
              {/if}
              <Button
                size="sm"
                tone={rotationDirty ? 'primary' : 'secondary'}
                disabled={controller.busy || !rotationDirty || !validation.valid}
                onclick={() => void saveRotation()}
              >
                <Save size={14} aria-hidden="true" /> Save rotation
              </Button>
            </div>
          {/snippet}
        </SectionHeading>

        {#if rotationError !== null}
          <Alert tone="danger" title="Rotation not saved">{rotationError}</Alert>
        {/if}

        {#if validation.errors.length > 0}
          <Alert tone="warning" title="Fix rotation before saving">
            <ul class="m-0 list-disc space-y-1 pl-4 text-xs">
              {#each validation.errors as error (error)}
                <li>{error}</li>
              {/each}
            </ul>
          </Alert>
        {/if}

        <div class="flex flex-wrap items-end gap-2" aria-label="Saved rotation presets">
          <details class="hs-preset-save">
            <summary>Save current as preset</summary>
            <div class="mt-2 flex flex-wrap items-end gap-2">
              <TextField
                label="Preset name"
                size="sm"
                placeholder="e.g. Healthy rotation"
                bind:value={namedPresetName}
                onkeydown={(event: KeyboardEvent) => {
                  if (event.key === 'Enter') saveNamedPreset();
                }}
              />
              <Button size="sm" tone="secondary" disabled={controller.busy || namedPresetName.trim() === ''} onclick={saveNamedPreset}>
                Save preset
              </Button>
            </div>
          </details>
          {#each namedPresets as preset (preset.name)}
            <span class="inline-flex items-center gap-1">
              <Button
                size="sm"
                variant="surface"
                disabled={controller.busy}
                title={`Apply “${preset.name}”`}
                onclick={() => applyNamedPreset(preset)}
              >
                {preset.name}
              </Button>
              <Button
                size="sm"
                tone="ghost"
                disabled={controller.busy}
                aria-label={`Delete preset ${preset.name}`}
                onclick={() => deleteNamedPreset(preset.name)}
              >
                ✕
              </Button>
            </span>
          {/each}
        </div>

        <div class="grid min-w-0 gap-5 xl:grid-cols-[minmax(0,1fr)_26rem] xl:items-start 2xl:grid-cols-[minmax(0,1fr)_29rem]">
          <div class="grid min-w-0 content-start gap-3">
            <FranchiseUniverseStartingFive
              {roster}
              startingFive={draft.startingFive}
              minutes={draft.minuteTargets}
              {injuredIds}
              disabled={controller.busy}
              onSwapSlot={editSlot}
            />
            <FranchiseUniverseMinutesBoard
              {roster}
              startingFive={draft.startingFive}
              minuteTargets={draft.minuteTargets}
              {savedMinuteTargets}
              lockedIds={draft.lockedIds}
              {injuredIds}
              {health}
              developmentPlayerId={devPlayerId === '' ? null : devPlayerId}
              {promiseBadges}
              disabled={controller.busy}
              onMinutes={editMinutes}
              onToggleLock={toggleLock}
              onAutoBalance={autoBalance}
            />
          </div>
          <div class="min-w-0 xl:sticky xl:top-4">
            <FranchiseUniverseRotationPreview projection={preview} />
          </div>
        </div>
      </Panel>
    </div>
  {:else if coachingTab === 'warroom'}
    <div
      role="tabpanel"
      id="hs-coaching-panel-warroom"
      aria-labelledby="hs-coaching-tab-warroom"
      class="hs-coaching-panel-warroom min-w-0"
      tabindex="0"
    >
      <FranchiseUniverseWarRoom {run} />
    </div>
  {:else}
    <div
      role="tabpanel"
      id="hs-coaching-panel-methodology"
      aria-labelledby="hs-coaching-tab-methodology"
      class="hs-coaching-panel-methodology min-w-0"
      tabindex="0"
    >
      <Panel as="section" padding="roomy" class="hs-glass hs-glass-rim grid content-start gap-4">
        <div class="flex flex-wrap items-center justify-end gap-3">
          <h3 class="sr-only">Practice and development</h3>
          <div class="flex flex-wrap items-center gap-2">
            {#if coachingDirty}
              <Button
                size="sm"
                tone="ghost"
                class="hs-fade-enter"
                disabled={controller.busy}
                onclick={() => (pendingAction = 'discard-coaching')}
              >
                <Undo2 size={14} aria-hidden="true" /> Discard
              </Button>
            {/if}
            <Button
              size="sm"
              tone={coachingDirty ? 'primary' : 'secondary'}
              disabled={controller.busy || !coachingDirty}
              onclick={() => void saveCoachingPlan()}
            >
              <Save size={14} aria-hidden="true" /> Save plan
            </Button>
          </div>
        </div>

        <Panel as="div" padding="sm" class="hs-plan-strip">
          <StatGrid columns={4} mobile={2} gap="sm" aria-label="Current coaching plan">
            {#each planSummary as cell (cell.label)}
              <StatTile
                label={cell.label}
                value={cell.value}
                note={cell.changed ? 'New' : null}
                tone={cell.changed ? 'accent' : 'default'}
                variant="compact"
              />
            {/each}
          </StatGrid>
        </Panel>

        {#if coachingError !== null}
          <Alert tone="danger" title="Coaching plan not saved">{coachingError}</Alert>
        {/if}

        <div class="hs-coaching-blocks">
          <section class="hs-coaching-block" aria-label="Training intensity">
            <SectionHeading level={4} size="roomy" title="Training intensity">
              {#snippet actions()}
                <span class="hs-type-label text-[var(--hs-muted)]">Applies team-wide</span>
              {/snippet}
            </SectionHeading>

            <div class="hs-intensity-grid">
              {#each ['light', 'standard', 'heavy'] as const as option, index (option)}
                {@const selected = intensity === option}
                {@const level = index + 1}
                <Button
                  variant="surface"
                  aria-pressed={selected}
                  disabled={controller.busy}
                  onclick={() => editIntensity(option)}
                  class="hs-intensity-card"
                  data-selected={selected ? 'true' : undefined}
                >
                  <span class="hs-intensity-top flex items-center justify-between gap-2">
                    <strong>{trainingIntensityLabel(option)}</strong>
                    <span class="hs-intensity-pips" aria-hidden="true">
                      {#each [1, 2, 3] as const as pip (pip)}
                        <i data-on={pip <= level ? 'true' : undefined}></i>
                      {/each}
                    </span>
                  </span>
                  <span class="hs-intensity-hint hs-type-label text-[var(--hs-muted)]">{trainingIntensityHint(option)}</span>
                  <span class="hs-intensity-rows" aria-hidden="true">
                    {#each ['Workload', 'Risk', 'Growth'] as label (label)}
                      <span class="hs-intensity-row">
                        <span>{label}</span>
                        <span class="hs-intensity-dots">
                          {#each [1, 2, 3] as pip (pip)}
                            <i data-on={pip <= level ? 'true' : undefined}></i>
                          {/each}
                        </span>
                      </span>
                    {/each}
                  </span>
                  <span class="hs-intensity-state font-mono font-bold uppercase text-[var(--hs-dim)]"
                    >{selected ? 'Selected' : 'Tap to select'}</span
                  >
                </Button>
              {/each}
            </div>

            <p class="hs-intensity-detail">
              <strong>{trainingIntensityLabel(intensity)}:</strong>
              {trainingIntensityHint(intensity)}
            </p>

            <p class="hs-coaching-note m-0 text-[var(--hs-muted)] hs-type-label">
              Intensity shapes fatigue, recovery, and progression for the whole roster. Your development focus gets extra reps on top of the
              team load.
            </p>
          </section>

          <section class="hs-coaching-block" aria-label="Development focus">
            <SectionHeading level={4} size="roomy" title="Development focus">
              {#snippet actions()}
                <span class="hs-type-label text-[var(--hs-muted)]">One player · all season</span>
              {/snippet}
            </SectionHeading>

            {#if devSpotlight.length > 0}
              <div class="grid gap-1.5" aria-label="Development watch">
                <p class="hs-label m-0 text-[var(--hs-good)]">Development watch</p>
                {#each devSpotlight as line (line.playerId)}
                  <p class="m-0 text-sm text-[var(--hs-muted)]">
                    <strong class="text-[var(--hs-ink)]">{line.playerName}</strong>
                    {#if line.teamName !== null}
                      · {line.teamName}{/if}
                    · {line.headline} — {line.detail}
                  </p>
                {/each}
              </div>
            {/if}

            {#if featuredDevPlayer !== null}
              {@const fOverall = Math.round(featuredDevPlayer.summaryRatings.overallRating)}
              {@const fPotential = Math.round(featuredDevPlayer.potentialOverall)}
              <div class="hs-dev-featured">
                <span class="hs-dev-featured-art" aria-hidden="true">
                  <PlayerPortrait
                    playerId={featuredDevPlayer.playerId}
                    displayName={featuredDevPlayer.displayName}
                    appearance={appearanceWithTeamJersey(featuredDevPlayer)}
                    variant="cutout"
                    frame="hero"
                  />
                </span>
                <div class="hs-dev-featured-body">
                  <span class="hs-dev-featured-label">{devPlayer !== null ? 'Development focus' : 'Recommended growth target'}</span>
                  <strong class="hs-dev-featured-name">{featuredDevPlayer.displayName}</strong>
                  <span class="hs-dev-featured-meta">
                    {formatPositions(featuredDevPlayer.positions.playable)} · Age {featuredDevPlayer.age} · {featuredDevPlayer.trajectory}
                  </span>
                  {#if featuredDevSkills.length > 0}
                    <div class="hs-dev-featured-skills">
                      {#each featuredDevSkills as skill (skill.label)}
                        <span class="hs-dev-skill">
                          <span class="hs-dev-skill-label">{skill.label} <strong>{skill.value}</strong></span>
                          <Meter
                            value={skill.value}
                            min={0}
                            max={100}
                            size="sm"
                            tone="primary"
                            ariaLabel={`${skill.label} for ${featuredDevPlayer.displayName}`}
                            valueText={`${skill.value} out of 100`}
                          />
                        </span>
                      {/each}
                    </div>
                  {/if}
                  {#if devPlayer === null}
                    <span>
                      <Button size="sm" tone="primary" disabled={controller.busy} onclick={() => editDevPlayer(featuredDevPlayer.playerId)}>
                        Set as focus
                      </Button>
                    </span>
                  {/if}
                </div>
                <div class="hs-dev-featured-pot" aria-label={`${fOverall} overall, ${fPotential} potential`}>
                  <span><strong>{fOverall}</strong><small>OVR</small></span>
                  <span class="hs-dev-featured-arrow" aria-hidden="true">→</span>
                  <span><strong>{fPotential}</strong><small>POT</small></span>
                </div>
              </div>
            {/if}

            <div class="hs-dev-layout">
              <div class="hs-dev-picker">
                <Button
                  variant="surface"
                  class="hs-option-row"
                  aria-pressed={devPlayerId === ''}
                  disabled={controller.busy}
                  onclick={() => editDevPlayer('')}
                >
                  <span class="hs-option-icon grid place-items-center flex-none text-[var(--hs-ink)]" aria-hidden="true">
                    <Scale size={16} />
                  </span>
                  <span class="hs-option-text">
                    <strong>Balanced development</strong>
                    <small>Extra reps spread across the young players — no single focus</small>
                  </span>
                  {#if devPlayerId === ''}
                    <span class="hs-option-check" aria-hidden="true"><Check size={14} /></span>
                  {/if}
                </Button>

                <TextField
                  label="Search roster for development focus"
                  type="search"
                  size="sm"
                  hideLabel
                  placeholder="Find a player…"
                  autocomplete="off"
                  disabled={controller.busy}
                  bind:value={devSearch}
                >
                  {#snippet leading()}
                    <Search size={15} aria-hidden="true" />
                  {/snippet}
                </TextField>

                <div class="hs-dev-filterchips" role="group" aria-label="Development picker filters">
                  <Button
                    variant="chip"
                    data-active={devUnder25 ? 'true' : undefined}
                    aria-pressed={devUnder25}
                    disabled={controller.busy}
                    onclick={() => (devUnder25 = !devUnder25)}
                  >
                    Under 25 only
                  </Button>
                  <Button
                    variant="chip"
                    data-active={devSortPotential ? 'true' : undefined}
                    aria-pressed={devSortPotential}
                    disabled={controller.busy}
                    onclick={() => (devSortPotential = !devSortPotential)}
                  >
                    Sort by potential
                  </Button>
                </div>

                {#if visibleDevRows.length > 0}
                  <div class="hs-dev-list">
                    <RosterList
                      rows={visibleDevRows}
                      selectedId={devPlayerId === '' ? null : devPlayerId}
                      onSelect={editDevPlayer}
                      ariaLabel="Development focus roster"
                      columns={{ player: 'Player', overall: 'OVR', minutes: 'Proj' }}
                      disabled={controller.busy}
                      rowAriaLabel={devRowAriaLabel}
                    />
                  </div>
                {:else}
                  <div class="hs-dev-empty flex flex-wrap items-center justify-between gap-2 text-[var(--hs-muted)] hs-type-ui">
                    <span>No players match “{devSearch.trim()}”.</span>
                    <Button size="sm" tone="secondary" onclick={() => (devSearch = '')}>Clear search</Button>
                  </div>
                {/if}

                <p class="hs-dev-picker-hint m-0 text-[var(--hs-muted)] hs-type-label">
                  The focus player gets extra reps and progression priority. Projected minutes come from the rotation above — reps only pay
                  off at 10+ minutes a game.
                </p>
              </div>

              <div class="hs-dev-side">
                {#if devPlayer !== null}
                  {@const overall = Math.round(devPlayer.summaryRatings.overallRating)}
                  {@const potential = Math.round(devPlayer.potentialOverall)}
                  <div class="hs-dev-card" data-active="true">
                    <div class="hs-dev-card-head">
                      <span class="hs-dev-portrait">
                        <PlayerPortrait
                          playerId={devPlayer.playerId}
                          displayName={devPlayer.displayName}
                          appearance={appearanceWithTeamJersey(devPlayer)}
                          variant="circle"
                        />
                      </span>
                      <div class="min-w-0 flex-1">
                        <strong class="hs-dev-name text-[var(--hs-ink)] hs-type-body font-bold truncate">{devPlayer.displayName}</strong>
                        <span class="hs-dev-meta text-[var(--hs-muted)] font-mono hs-type-micro truncate">
                          {formatPositions(devPlayer.positions.playable)} · Age {devPlayer.age}
                        </span>
                      </div>
                      <RatingRing {overall} size="md" />
                    </div>
                    <StatGrid columns={3} mobile={3} gap="sm" class="hs-dev-metrics">
                      <StatTile label="Potential" value={potential} surface="tile" variant="compact" />
                      <StatTile
                        label="Growth room"
                        value={`+${Math.max(0, potential - overall)}`}
                        tone="positive"
                        surface="tile"
                        variant="compact"
                      />
                      <StatTile label="Trajectory" value={devPlayer.trajectory} surface="tile" variant="compact" />
                    </StatGrid>
                    <div class="hs-dev-minutes" data-tone={devTension ? 'warn' : undefined}>
                      <div
                        class="hs-dev-minutes-head flex items-baseline justify-between gap-2 text-[var(--hs-dim)] font-mono font-bold uppercase"
                      >
                        <span>Projected minutes</span>
                        <strong>{devPreviewMinutes ?? 0} / game</strong>
                      </div>
                      <Meter
                        value={devPreviewMinutes ?? 0}
                        max={48}
                        size="md"
                        tone={devTension ? 'warning' : 'primary'}
                        markerPercent={20.83}
                        ariaLabel="Projected minutes per game"
                        valueText={`${String(devPreviewMinutes ?? 0)} of 48 minutes`}
                      />
                      <p>
                        {devTension
                          ? 'Under 10 minutes, development reps barely count — raise their rotation spot or pick a focus who plays.'
                          : 'At 10+ minutes a game, the extra reps turn into real progression.'}
                      </p>
                    </div>
                  </div>
                {:else}
                  <div class="hs-dev-card" data-empty="true">
                    <strong>Balanced development</strong>
                    <span> No single focus selected. Extra reps are spread across the roster's young players. </span>
                  </div>
                {/if}
              </div>
            </div>
          </section>

          <section class="hs-coaching-block" aria-label="Training focus and offseason program">
            <SectionHeading level={4} size="roomy" title="Training focus & summer program">
              {#snippet actions()}
                <span class="hs-type-label text-[var(--hs-muted)]"> Optional — balanced is fine </span>
              {/snippet}
            </SectionHeading>

            <div class="hs-skill-layout">
              <div class="hs-skill-sub">
                <div class="hs-skill-sub-head">
                  <h5>Training focus</h5>
                  <span>One skill family · all season</span>
                </div>

                <Button
                  variant="surface"
                  class="hs-option-row"
                  aria-pressed={trainingFocus === ''}
                  disabled={controller.busy}
                  onclick={() => editTrainingFocus('')}
                >
                  <span class="hs-option-icon grid place-items-center flex-none text-[var(--hs-ink)]" aria-hidden="true"
                    ><Scale size={16} /></span
                  >
                  <span class="hs-option-text">
                    <strong>Balanced practice</strong>
                    <small>No single skill family gets extra weight</small>
                  </span>
                  {#if trainingFocus === ''}
                    <span class="hs-option-check" aria-hidden="true"><Check size={14} /></span>
                  {/if}
                </Button>

                <div class="hs-option-grid" role="group" aria-label="Training focus skills">
                  {#each trainingFocusOptions as option (option.value)}
                    {@const Icon = option.icon}
                    {@const selected = trainingFocus === option.value}
                    <Button
                      variant="surface"
                      class="hs-option-tile"
                      aria-pressed={selected}
                      disabled={controller.busy}
                      onclick={() => editTrainingFocus(option.value)}
                    >
                      <Icon size={17} aria-hidden="true" />
                      <span>{trainingFocusLabel(option.value)}</span>
                    </Button>
                  {/each}
                </div>

                <p class="hs-skill-detail m-0 text-[var(--hs-muted)] hs-type-label">
                  {trainingFocus === ''
                    ? 'Balanced practice — every skill develops at the normal rate. Heavy loads grow faster and wear harder; light loads recover.'
                    : trainingFocusHint(trainingFocus as UniverseTrainingFocus)}
                </p>
              </div>

              <div class="hs-skill-sub">
                <div class="hs-skill-sub-head">
                  <h5>Offseason program</h5>
                  <span>Applied each offseason</span>
                </div>

                <Button
                  variant="surface"
                  class="hs-option-row"
                  aria-pressed={offseasonProgram === ''}
                  disabled={controller.busy}
                  onclick={() => editOffseasonProgram('')}
                >
                  <span class="hs-option-icon grid place-items-center flex-none text-[var(--hs-ink)]" aria-hidden="true"
                    ><Scale size={16} /></span
                  >
                  <span class="hs-option-text">
                    <strong>No set program</strong>
                    <small>Normal offseason progression for everyone</small>
                  </span>
                  {#if offseasonProgram === ''}
                    <span class="hs-option-check" aria-hidden="true"><Check size={14} /></span>
                  {/if}
                </Button>

                <div class="hs-option-grid" role="group" aria-label="Offseason programs">
                  {#each offseasonProgramOptions as option (option.value)}
                    {@const Icon = option.icon}
                    {@const selected = offseasonProgram === option.value}
                    <Button
                      variant="surface"
                      class="hs-option-tile"
                      aria-pressed={selected}
                      disabled={controller.busy}
                      onclick={() => editOffseasonProgram(option.value)}
                    >
                      <Icon size={17} aria-hidden="true" />
                      <span>{offseasonProgramLabel(option.value)}</span>
                    </Button>
                  {/each}
                </div>

                <p class="hs-skill-detail m-0 text-[var(--hs-muted)] hs-type-label">
                  {offseasonProgram === ''
                    ? 'No summer program set — progression runs at the normal offseason rate.'
                    : offseasonProgramHint(offseasonProgram as UniverseOffseasonProgram)}
                </p>
              </div>
            </div>
          </section>
        </div>

        {#if coachingDirty}
          <div class="hs-plan-savebar hs-fade-enter" role="region" aria-label="Unsaved coaching plan" use:trackStickyControlHeight>
            <span class="hs-plan-savebar-text">
              <strong>Unsaved plan</strong>
              <span>
                {trainingIntensityLabel(intensity)} · {devPlayer?.displayName ?? 'Balanced'} · {trainingFocus === ''
                  ? 'Balanced focus'
                  : trainingFocusLabel(trainingFocus as UniverseTrainingFocus)} · {offseasonProgram === ''
                  ? 'No summer program'
                  : offseasonProgramLabel(offseasonProgram as UniverseOffseasonProgram)}
              </span>
            </span>
            <span class="hs-plan-savebar-actions inline-flex flex-none flex-wrap gap-2">
              <Button size="sm" tone="ghost" disabled={controller.busy} onclick={() => (pendingAction = 'discard-coaching')}>
                <Undo2 size={14} aria-hidden="true" /> Discard
              </Button>
              <Button size="sm" tone="primary" disabled={controller.busy} onclick={() => void saveCoachingPlan()}>
                <Save size={14} aria-hidden="true" /> Save plan
              </Button>
            </span>
          </div>
        {/if}
      </Panel>
    </div>
  {/if}
</div>

<ConfirmDialog
  open={pendingAction !== null}
  onOpenChange={(open) => {
    if (!open) pendingAction = null;
  }}
  title={pendingAction === 'reset-rotation'
    ? 'Reset rotation to auto?'
    : pendingAction === 'discard-coaching'
      ? 'Discard coaching changes?'
      : 'Discard rotation changes?'}
  description={pendingAction === 'reset-rotation'
    ? 'Your current rotation draft will be replaced with an automatic five and minute plan. Save to apply it.'
    : pendingAction === 'discard-coaching'
      ? 'Unsaved coaching changes will revert to your saved plan. This cannot be undone.'
      : 'Unsaved rotation changes will revert to your saved rotation. This cannot be undone.'}
  confirmLabel={pendingAction === 'reset-rotation'
    ? 'Reset rotation'
    : pendingAction === 'discard-coaching'
      ? 'Discard changes'
      : 'Discard changes'}
  cancelLabel="Keep changes"
  busy={controller.busy}
  onConfirm={confirmPendingAction}
/>
