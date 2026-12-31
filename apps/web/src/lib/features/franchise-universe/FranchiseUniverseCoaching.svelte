<script lang="ts">
  import { untrack } from 'svelte';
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
  import Button from '#lib/components/ui/Button.svelte';
  import ConfirmDialog from '#lib/components/ui/ConfirmDialog.svelte';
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
  import {
    applyRotationPreset,
    createUniverseRotationDraft,
    rebalanceDraftMinutes,
    resetDraftToAuto,
    rotationDraftPayload,
    rotationDraftSignature,
    setDraftMinutes,
    setDraftStartingFiveSlot,
    toggleDraftLock,
    validateRotationDraft,
    type UniverseRotationDraft,
    type UniverseRotationPresetId,
  } from './universe-rotation-draft.js';

  let {
    run,
  }: {
    run: UniverseState;
  } = $props();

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
  let savedMinuteTargets = $state<Readonly<Record<string, number>>>(
    untrack(() => ({ ...draft.minuteTargets })),
  );
  let lastEditedId: string | null = null;
  let intensity = $state<UniverseTrainingIntensity>(
    untrack(() => run.coaching.trainingIntensity ?? 'standard'),
  );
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
  let pendingAction = $state<'discard-rotation' | 'discard-coaching' | 'reset-rotation' | null>(
    null,
  );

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
    buildUniverseCoachingModel({
      run,
      roster,
      health,
      draft,
      savedSignature,
      intensity,
      devPlayerId,
      trainingFocus,
      offseasonProgram,
    }),
  );
  const devRows = $derived(
    buildUniverseDevelopmentRows({
      roster,
      preview,
      draft,
      injuredIds,
      devSearch,
    }),
  );

  function selectCoachingTab(next: 'rotation' | 'warroom' | 'methodology'): void {
    coachingTab = next;
    announcement =
      next === 'rotation'
        ? 'Rotation and minutes tab selected.'
        : next === 'warroom'
          ? 'War room tab selected.'
          : 'Coaching methodology tab selected.';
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
      next === ''
        ? 'Development focus cleared. Save plan to apply.'
        : `${playerName(next)} set as development focus. Save plan to apply.`;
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
        offseasonProgram:
          offseasonProgram === '' ? null : (offseasonProgram as UniverseOffseasonProgram),
        developmentPlayerId: devPlayerId === '' ? null : (devPlayerId as PlayerId),
      },
      { busyLabel: 'Saving coaching plan…', successPrefix: 'Coaching saved.' },
    );
    if (ok) {
      coachingNotice = 'Coaching plan saved. It applies from your next game.';
      announcement = coachingNotice;
    } else {
      coachingError =
        controller.error ??
        controller.notice?.text ??
        'Coaching plan could not be saved. Try again.';
    }
  }

  function editSlot(slot: number, playerId: string): void {
    if (controller.busy) return;
    clearRotationFeedback();
    let next = setDraftStartingFiveSlot(draft, roster, slot, playerId);
    if ((next.minuteTargets[playerId] ?? 0) < 1) {
      next = setDraftMinutes(next, roster, playerId, 1);
      next = rebalanceDraftMinutes(next, roster, {
        lastEditedId: playerId,
        developmentPlayerId: devPlayerId === '' ? null : devPlayerId,
      });
      announcement = `${playerName(playerId)} moved into the starting five at 1 minute; unlocked minutes were auto-balanced.`;
    } else {
      announcement = `${playerName(playerId)} moved into the starting five.`;
    }
    draft = next;
    lastEditedId = null;
  }

  function editMinutes(playerId: string, minutes: number): void {
    if (controller.busy) return;
    clearRotationFeedback();
    draft = setDraftMinutes(draft, roster, playerId, minutes);
    lastEditedId = playerId;
  }

  function toggleLock(playerId: string): void {
    if (controller.busy) return;
    clearRotationFeedback();
    const locked = draft.lockedIds.includes(playerId);
    draft = toggleDraftLock(draft, playerId);
    announcement = locked
      ? `${playerName(playerId)} minutes unlocked.`
      : `${playerName(playerId)} minutes locked.`;
  }

  function autoBalance(): void {
    if (controller.busy) return;
    clearRotationFeedback();
    const next = rebalanceDraftMinutes(draft, roster, {
      lastEditedId,
      developmentPlayerId: devPlayerId === '' ? null : devPlayerId,
    });
    draft = next;
    lastEditedId = null;
    const lockedCount = next.lockedIds.length;
    const nextValidation = validateRotationDraft(next, roster);
    announcement = nextValidation.valid
      ? `Minutes auto-balanced to ${UNIVERSE_MINUTE_TOTAL}${lockedCount > 0 ? ` while keeping ${lockedCount} locked` : ''}.`
      : `Auto-balance reached ${nextValidation.totalMinutes} minutes. ${nextValidation.errors[0] ?? ''}`;
  }

  const rotationPresetOptions = UNIVERSE_ROTATION_PRESET_OPTIONS;

  function applyPreset(preset: UniverseRotationPresetId): void {
    if (controller.busy) return;
    clearRotationFeedback();
    const limits = new Map<string, number>();
    for (const player of roster) {
      const entry = health?.players[player.playerId];
      if (
        entry !== undefined &&
        (entry.returnGamesRemaining ?? 0) > 0 &&
        entry.minutesLimit !== null &&
        entry.minutesLimit !== undefined
      ) {
        limits.set(player.playerId, entry.minutesLimit);
      }
    }
    draft = applyRotationPreset(draft, roster, preset, {
      injuredIds,
      developmentPlayerId: devPlayerId === '' ? null : devPlayerId,
      minutesLimits: limits,
    });
    lastEditedId = null;
    const label =
      preset === 'tight-8' ? 'Tight 8' : preset === 'balanced-9' ? 'Balanced 9' : 'Deep 10';
    announcement = `${label} rotation preset applied. Save rotation to confirm.`;
  }

  function resetAuto(): void {
    if (controller.busy) return;
    clearRotationFeedback();
    draft = resetDraftToAuto(roster, {
      developmentPlayerId: devPlayerId === '' ? null : devPlayerId,
    });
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
      {
        type: 'set-hot-seat-rotation',
        startingFive: payload.startingFive,
        minuteTargets: payload.minuteTargets,
      },
      { busyLabel: 'Saving rotation…', successPrefix: 'Rotation saved.' },
    );
    if (ok) {
      savedSignature = rotationDraftSignature(draft);
      savedMinuteTargets = { ...draft.minuteTargets };
      rotationNotice = 'Rotation saved. It applies from your next game.';
      announcement = rotationNotice;
    } else {
      rotationError =
        controller.error ?? controller.notice?.text ?? 'Rotation could not be saved. Try again.';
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
        <SectionHeading
          level={3}
          size="roomy"
          eyebrow="Game night plan"
          title="Rotation and minutes"
        >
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
              <Button
                size="sm"
                tone="secondary"
                disabled={controller.busy}
                onclick={autoBalance}
                title="Auto-balance minutes to 240"
              >
                <RefreshCw size={14} aria-hidden="true" /> Balance
              </Button>
              <Button
                size="sm"
                tone="ghost"
                disabled={controller.busy}
                onclick={requestResetAuto}
                title="Reset rotation to auto"
              >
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

        <div
          class="grid min-w-0 gap-5 xl:grid-cols-[minmax(0,1fr)_26rem] xl:items-start 2xl:grid-cols-[minmax(0,1fr)_29rem]"
        >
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
            <SectionHeading level={4} size="roomy" eyebrow="Weekly load" title="Training intensity">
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
                  <span class="hs-intensity-hint hs-type-label text-[var(--hs-muted)]"
                    >{trainingIntensityHint(option)}</span
                  >
                  <span
                    class="hs-intensity-state font-mono font-bold uppercase text-[var(--hs-dim)]"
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
              Intensity shapes fatigue, recovery, and progression for the whole roster. Your
              development focus gets extra reps on top of the team load.
            </p>
          </section>

          <section class="hs-coaching-block" aria-label="Development focus">
            <SectionHeading level={4} size="roomy" eyebrow="Extra reps" title="Development focus">
              {#snippet actions()}
                <span class="hs-type-label text-[var(--hs-muted)]">One player · all season</span>
              {/snippet}
            </SectionHeading>

            <div class="hs-dev-layout">
              <div class="hs-dev-picker">
                <Button
                  variant="surface"
                  class="hs-option-row"
                  aria-pressed={devPlayerId === ''}
                  disabled={controller.busy}
                  onclick={() => editDevPlayer('')}
                >
                  <span
                    class="hs-option-icon grid place-items-center flex-none text-[var(--hs-ink)]"
                    aria-hidden="true"
                  >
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

                {#if devRows.length > 0}
                  <div class="hs-dev-list">
                    <RosterList
                      rows={devRows}
                      selectedId={devPlayerId === '' ? null : devPlayerId}
                      onSelect={editDevPlayer}
                      ariaLabel="Development focus roster"
                      columns={{ player: 'Player', overall: 'OVR', minutes: 'Proj' }}
                      disabled={controller.busy}
                      rowAriaLabel={devRowAriaLabel}
                    />
                  </div>
                {:else}
                  <div
                    class="hs-dev-empty flex flex-wrap items-center justify-between gap-2 text-[var(--hs-muted)] hs-type-ui"
                  >
                    <span>No players match “{devSearch.trim()}”.</span>
                    <Button size="sm" tone="secondary" onclick={() => (devSearch = '')}>
                      Clear search
                    </Button>
                  </div>
                {/if}

                <p class="hs-dev-picker-hint m-0 text-[var(--hs-muted)] hs-type-label">
                  The focus player gets extra reps and progression priority. Projected minutes come
                  from the rotation above — reps only pay off at 10+ minutes a game.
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
                          variant="circle"
                        />
                      </span>
                      <div class="min-w-0 flex-1">
                        <strong
                          class="hs-dev-name text-[var(--hs-ink)] hs-type-body font-bold truncate"
                          >{devPlayer.displayName}</strong
                        >
                        <span
                          class="hs-dev-meta text-[var(--hs-muted)] font-mono hs-type-micro truncate"
                        >
                          {formatPositions(devPlayer.positions.playable)} · Age {devPlayer.age}
                        </span>
                      </div>
                      <RatingRing {overall} size="md" />
                    </div>
                    <StatGrid columns={3} mobile={3} gap="sm" class="hs-dev-metrics">
                      <StatTile
                        label="Potential"
                        value={potential}
                        surface="tile"
                        variant="compact"
                      />
                      <StatTile
                        label="Growth room"
                        value={`+${Math.max(0, potential - overall)}`}
                        tone="positive"
                        surface="tile"
                        variant="compact"
                      />
                      <StatTile
                        label="Trajectory"
                        value={devPlayer.trajectory}
                        surface="tile"
                        variant="compact"
                      />
                    </StatGrid>
                    <div class="hs-dev-minutes" data-tone={devTension ? 'warn' : undefined}>
                      <div
                        class="hs-dev-minutes-head flex items-baseline justify-between gap-2 text-[var(--hs-dim)] font-mono font-bold uppercase"
                      >
                        <span>Projected minutes</span>
                        <strong>{devPreviewMinutes ?? 0} / game</strong>
                      </div>
                      <div class="hs-dev-meter" aria-hidden="true">
                        <i style:width={`${Math.min(100, ((devPreviewMinutes ?? 0) / 48) * 100)}%`}
                        ></i>
                        <b class="hs-dev-meter-mark"></b>
                      </div>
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
                    <span>
                      No single focus selected. Extra reps are spread across the roster's young
                      players.
                    </span>
                  </div>
                {/if}
              </div>
            </div>
          </section>

          <section class="hs-coaching-block" aria-label="Training focus and offseason program">
            <SectionHeading
              level={4}
              size="roomy"
              eyebrow="Skill plan"
              title="Training focus & summer program"
            >
              {#snippet actions()}
                <span class="hs-type-label text-[var(--hs-muted)]">
                  Optional — balanced is fine
                </span>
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
                  <span
                    class="hs-option-icon grid place-items-center flex-none text-[var(--hs-ink)]"
                    aria-hidden="true"><Scale size={16} /></span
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
                  <span
                    class="hs-option-icon grid place-items-center flex-none text-[var(--hs-ink)]"
                    aria-hidden="true"><Scale size={16} /></span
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
          <div
            class="hs-plan-savebar hs-fade-enter"
            role="region"
            aria-label="Unsaved coaching plan"
          >
            <span class="hs-plan-savebar-text">
              <strong>Unsaved plan</strong>
              <span>
                {trainingIntensityLabel(intensity)} · {devPlayer?.displayName ?? 'Balanced'} · {trainingFocus ===
                ''
                  ? 'Balanced focus'
                  : trainingFocusLabel(trainingFocus as UniverseTrainingFocus)} · {offseasonProgram ===
                ''
                  ? 'No summer program'
                  : offseasonProgramLabel(offseasonProgram as UniverseOffseasonProgram)}
              </span>
            </span>
            <span class="hs-plan-savebar-actions inline-flex flex-none flex-wrap gap-2">
              <Button
                size="sm"
                tone="ghost"
                disabled={controller.busy}
                onclick={() => (pendingAction = 'discard-coaching')}
              >
                <Undo2 size={14} aria-hidden="true" /> Discard
              </Button>
              <Button
                size="sm"
                tone="primary"
                disabled={controller.busy}
                onclick={() => void saveCoachingPlan()}
              >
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

<style>
  .hs-coaching-tabs {
    max-width: min(100%, 52rem);
    border-bottom: 1px solid var(--hs-line-soft);
  }

  @media (max-width: 620px) {
    .hs-coaching-tabs :global(.ui-tab) {
      padding-inline: 0.35rem;
      font-size: 0.76rem;
      letter-spacing: 0.01em;
      white-space: nowrap;
    }
  }

  .hs-rot-presets {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.25rem;
    padding: 0.2rem;
    border: 1px solid var(--hs-line, rgb(243 241 235 / 0.14));
    border-radius: 999px;
    background: color-mix(in oklab, var(--hs-surface-well, #080a0e) 82%, transparent);
  }

  :global(.hs-rot-preset) {
    min-height: 2rem;
    padding: 0.22rem 0.78rem;
    border: 1px solid transparent;
    border-radius: 999px;
    background: transparent;
    color: var(--hs-muted, #a8b0be);
    font-family: var(--hs-font-mono, var(--font-mono));
    font-size: 0.74rem;
    font-weight: 700;
    letter-spacing: 0.03em;
    line-height: 1.2;
    cursor: pointer;
    white-space: nowrap;
    transition:
      border-color 140ms ease,
      background-color 140ms ease,
      color 140ms ease;
  }

  :global(.hs-rot-preset:hover:not(:disabled)) {
    color: var(--hs-ink, #f3f1eb);
    background: rgb(255 255 255 / 0.06);
  }

  :global(.hs-rot-preset[data-active='true']) {
    border-color: var(--ui-accent-border, var(--ui-accent));
    background: var(--ui-accent-soft, color-mix(in oklab, var(--ui-accent) 18%, transparent));
    color: var(--ui-accent-text, var(--ui-accent));
  }

  :global(.hs-rot-preset:focus-visible) {
    outline: 2px solid var(--ui-select-bg, #ffda46);
    outline-offset: 2px;
  }

  :global(.hs-rot-preset:disabled) {
    cursor: not-allowed;
    opacity: 0.45;
  }

  .hs-rot-sep {
    width: 1px;
    height: 1.25rem;
    background: var(--hs-line, rgb(243 241 235 / 0.14));
  }

  .hs-coaching-panel-rotation:focus-visible,
  .hs-coaching-panel-warroom:focus-visible,
  .hs-coaching-panel-methodology:focus-visible {
    outline: 2px solid var(--hs-select);
    outline-offset: 2px;
    border-radius: var(--hs-radius-sm);
  }

  .hs-coaching-blocks {
    display: grid;
    gap: 1rem;
    min-width: 0;
    align-items: start;
  }

  /* Blocks stack in reading order — load, dev focus, skill plan — so nothing
     is stranded in an empty second column. */
  .hs-intensity-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.5rem;
  }

  .hs-intensity-detail {
    display: none;
  }

  .hs-coaching-block {
    display: grid;
    align-content: start;
    gap: 0.85rem;
    min-width: 0;
    padding: 0.9rem 0 0;
    border-top: 1px solid var(--hs-line-soft);
  }

  .hs-coaching-block:first-child {
    padding-top: 0;
    border-top: 0;
  }

  :global(.hs-intensity-card) {
    display: grid;
    align-content: start;
    gap: 0.45rem;
    min-height: 8.5rem;
    padding: 0.7rem 0.75rem;
    border: 1px solid var(--hs-line);
    border-radius: var(--hs-radius-sm);
    background: linear-gradient(180deg, rgb(23 28 37 / 0.88) 0%, rgb(11 14 19 / 0.94) 100%);
    color: var(--hs-muted);
    text-align: left;
    cursor: pointer;
    outline: none;
    transition:
      border-color 120ms ease,
      background-color 120ms ease,
      transform 120ms ease;
  }

  :global(.hs-intensity-card:hover:not(:disabled)) {
    border-color: var(--hs-line-strong);
    color: var(--hs-ink);
  }

  :global(.hs-intensity-card:focus-visible) {
    outline: 2px solid var(--hs-select);
    outline-offset: 2px;
  }

  :global(.hs-intensity-card[data-selected='true']) {
    border-color: var(--hs-select);
    background:
      radial-gradient(
        90% 120% at 0% 0%,
        color-mix(in oklab, var(--hs-rim) 22%, transparent) 0%,
        transparent 68%
      ),
      linear-gradient(180deg, rgb(26 32 42 / 0.96) 0%, rgb(12 15 21 / 0.98) 100%);
    color: var(--hs-ink);
    box-shadow:
      inset 0 0 0 1px color-mix(in oklab, var(--hs-select) 46%, transparent),
      0 12px 24px -18px rgb(255 218 70 / 0.65);
  }

  :global(.hs-intensity-card:disabled) {
    cursor: wait;
    opacity: 0.6;
  }

  .hs-intensity-top strong {
    font-family: var(--hs-font-display);
    font-size: 1.4rem;
    font-weight: 800;
    line-height: 1;
    letter-spacing: 0.015em;
    text-transform: uppercase;
    color: var(--hs-ink);
  }

  .hs-intensity-pips {
    display: inline-flex;
    align-items: flex-end;
    gap: 0.16rem;
  }

  .hs-intensity-pips i {
    display: block;
    width: 0.28rem;
    height: 0.55rem;
    border-radius: 1px;
    background: rgb(243 241 235 / 0.14);
  }

  .hs-intensity-pips i:nth-child(2) {
    height: 0.75rem;
  }

  .hs-intensity-pips i:nth-child(3) {
    height: 0.95rem;
  }

  .hs-intensity-pips i[data-on='true'] {
    background: var(--hs-select);
  }

  .hs-intensity-hint {
    line-height: 1.4;
  }

  .hs-intensity-state {
    align-self: end;
    margin-top: auto;
    font-size: 0.5625rem;
    letter-spacing: 0.06em;
  }

  :global(.hs-intensity-card[data-selected='true']) .hs-intensity-state {
    color: var(--hs-select);
  }

  .hs-coaching-note {
    padding-top: 0.65rem;
    border-top: 1px solid var(--hs-line-soft);
    line-height: 1.45;
  }

  :global(.hs-option-row),
  :global(.hs-option-tile) {
    border: 1px solid var(--hs-line);
    border-radius: var(--hs-radius-sm);
    background: linear-gradient(180deg, rgb(23 28 37 / 0.88) 0%, rgb(11 14 19 / 0.94) 100%);
    color: var(--hs-muted);
    cursor: pointer;
    outline: none;
    transition:
      border-color 120ms ease,
      background-color 120ms ease,
      color 120ms ease;
  }

  :global(.hs-option-row:hover:not(:disabled)),
  :global(.hs-option-tile:hover:not(:disabled)) {
    border-color: var(--hs-line-strong);
    color: var(--hs-ink);
  }

  :global(.hs-option-row:focus-visible),
  :global(.hs-option-tile:focus-visible) {
    outline: 2px solid var(--hs-select);
    outline-offset: 2px;
  }

  :global(.hs-option-row[aria-pressed='true']),
  :global(.hs-option-tile[aria-pressed='true']) {
    border-color: var(--hs-select);
    background:
      radial-gradient(
        90% 120% at 0% 0%,
        color-mix(in oklab, var(--hs-rim) 20%, transparent) 0%,
        transparent 68%
      ),
      linear-gradient(180deg, rgb(26 32 42 / 0.96) 0%, rgb(12 15 21 / 0.98) 100%);
    color: var(--hs-ink);
    box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--hs-select) 46%, transparent);
  }

  :global(.hs-option-row:disabled),
  :global(.hs-option-tile:disabled) {
    cursor: wait;
    opacity: 0.6;
  }

  :global(.hs-option-row) {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    width: 100%;
    min-height: 3rem;
    padding: 0.55rem 0.7rem;
    text-align: left;
  }

  .hs-option-icon {
    width: 2rem;
    height: 2rem;
    border-radius: 0.3rem;
    background: rgb(243 241 235 / 0.06);
  }

  :global(.hs-option-row[aria-pressed='true']) .hs-option-icon {
    color: var(--hs-select);
  }

  .hs-option-text {
    display: grid;
    flex: 1;
    gap: 0.08rem;
    min-width: 0;
  }

  .hs-option-text strong {
    font-size: 0.85rem;
    font-weight: 700;
    line-height: 1.2;
    color: var(--hs-ink);
  }

  .hs-option-text small {
    font-size: 0.7rem;
    line-height: 1.35;
    color: var(--hs-muted);
  }

  .hs-option-check {
    display: grid;
    place-items: center;
    width: 1.4rem;
    height: 1.4rem;
    flex: none;
    border-radius: 999px;
    background: var(--hs-select);
    color: var(--hs-select-ink, #171409);
  }

  .hs-option-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.5rem;
  }

  @media (min-width: 640px) {
    .hs-option-grid {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
  }

  :global(.hs-option-tile) {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    min-width: 0;
    min-height: 2.75rem;
    padding: 0.5rem 0.65rem;
    font-size: 0.82rem;
    font-weight: 700;
    text-align: left;
  }

  :global(.hs-option-tile) span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  :global(.hs-option-tile[aria-pressed='true']) :global(svg) {
    color: var(--hs-select);
  }

  .hs-dev-layout {
    display: grid;
    align-items: start;
    gap: 1rem;
    min-width: 0;
  }

  @media (min-width: 1024px) {
    .hs-dev-layout {
      grid-template-columns: minmax(0, 1.15fr) minmax(16rem, 0.85fr);
    }
  }

  .hs-dev-picker {
    display: grid;
    gap: 0.6rem;
    min-width: 0;
  }

  .hs-dev-list {
    max-height: 20rem;
    overflow-y: auto;
    overscroll-behavior: contain;
    border-radius: 0.4rem;
  }

  .hs-dev-empty {
    padding: 0.8rem;
    border: 1px dashed var(--hs-line);
    border-radius: var(--hs-radius-sm);
  }

  .hs-dev-picker-hint {
    line-height: 1.45;
  }

  .hs-dev-side {
    display: grid;
    align-content: start;
    gap: 0.75rem;
    min-width: 0;
  }

  .hs-dev-minutes {
    display: grid;
    gap: 0.4rem;
    padding-top: 0.65rem;
    border-top: 1px solid var(--hs-line-soft);
  }

  .hs-dev-minutes-head {
    font-size: 0.5625rem;
    letter-spacing: 0.07em;
  }

  .hs-dev-minutes-head strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 0.85rem;
    letter-spacing: 0;
    text-transform: none;
    font-variant-numeric: tabular-nums;
  }

  .hs-dev-minutes[data-tone='warn'] .hs-dev-minutes-head strong {
    color: var(--hs-warn);
  }

  .hs-dev-meter {
    position: relative;
    height: 0.5rem;
    overflow: hidden;
    border-radius: 999px;
    background: rgb(243 241 235 / 0.09);
  }

  .hs-dev-meter i {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: var(--hs-rim);
    transition: width 160ms ease;
  }

  .hs-dev-minutes[data-tone='warn'] .hs-dev-meter i {
    background: var(--hs-warn);
  }

  .hs-dev-meter-mark {
    position: absolute;
    top: 0;
    left: 20.83%;
    width: 2px;
    height: 100%;
    background: var(--hs-ink);
    opacity: 0.75;
  }

  .hs-dev-minutes p {
    margin: 0;
    color: var(--hs-muted);
    font-size: 0.72rem;
    line-height: 1.45;
  }

  .hs-skill-layout {
    display: grid;
    align-items: start;
    gap: 1rem;
    min-width: 0;
  }

  @media (min-width: 1024px) {
    .hs-skill-layout {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 1.25rem;
    }
    .hs-skill-sub + .hs-skill-sub {
      padding-left: 1.25rem;
      border-left: 1px solid var(--hs-line-soft);
    }
  }

  .hs-skill-sub {
    display: grid;
    align-content: start;
    gap: 0.6rem;
    min-width: 0;
  }

  .hs-skill-sub-head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.35rem 0.6rem;
  }

  .hs-skill-sub-head h5 {
    margin: 0;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.05rem;
    font-weight: 800;
    line-height: 1.1;
    text-transform: uppercase;
  }

  .hs-skill-sub-head span {
    color: var(--hs-muted);
    font-size: 0.68rem;
  }

  .hs-skill-detail {
    min-height: 2.62rem;
    line-height: 1.45;
  }

  .hs-plan-savebar {
    position: sticky;
    bottom: calc(var(--bottom-chrome-height, 0px) + 0.6rem);
    z-index: 20;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.6rem;
    padding: 0.65rem 0.75rem;
    border: 1px solid color-mix(in oklab, var(--hs-select) 55%, transparent);
    border-radius: var(--hs-radius-sm);
    background: color-mix(in oklab, #12151c 90%, transparent);
    box-shadow: 0 18px 34px -18px rgb(0 0 0 / 0.85);
    backdrop-filter: blur(10px);
    -webkit-backdrop-filter: blur(10px);
  }

  .hs-plan-savebar-text {
    display: grid;
    flex: 1;
    gap: 0.08rem;
    min-width: 12rem;
  }

  .hs-plan-savebar-text strong {
    color: var(--hs-select);
    font-family: var(--hs-font-mono);
    font-size: 0.5625rem;
    font-weight: 700;
    letter-spacing: 0.07em;
    text-transform: uppercase;
  }

  .hs-plan-savebar-text span {
    color: var(--hs-ink);
    font-size: 0.75rem;
    line-height: 1.35;
  }

  .hs-dev-card {
    display: grid;
    gap: 0.7rem;
    padding-top: 0.75rem;
    border-top: 1px solid var(--hs-line-soft);
  }

  .hs-dev-card[data-active='true'] {
    border-top-color: var(--hs-rim);
  }

  .hs-dev-card[data-empty='true'] {
    border-top-style: dashed;
    color: var(--hs-muted);
  }

  .hs-dev-card[data-empty='true'] strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.2rem;
    font-weight: 800;
    letter-spacing: 0.015em;
    text-transform: uppercase;
  }

  .hs-dev-card[data-empty='true'] span {
    font-size: 0.75rem;
    line-height: 1.45;
  }

  .hs-dev-card-head {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    min-width: 0;
  }

  .hs-dev-portrait {
    display: block;
    width: 2.75rem;
    height: 2.75rem;
    flex: none;
    overflow: hidden;
    border: 1px solid var(--hs-line);
    border-radius: 999px;
    background: var(--hs-surface-2);
  }

  .hs-dev-name {
    display: block;
    line-height: 1.2;
  }

  .hs-dev-meta {
    display: block;
    margin-top: 0.1rem;
    line-height: 1.3;
  }

  @media (max-width: 639px) {
    /* Intensity tiles go compact: label + pips only, with the selected
       hint spelled out in the detail line below the row. */
    :global(.hs-intensity-card) {
      min-height: 3.25rem;
      gap: 0.3rem;
      padding: 0.55rem 0.5rem;
    }

    .hs-intensity-top strong {
      font-size: 1rem;
    }

    .hs-intensity-pips i {
      height: 0.4rem;
    }

    .hs-intensity-pips i:nth-child(2) {
      height: 0.55rem;
    }

    .hs-intensity-pips i:nth-child(3) {
      height: 0.7rem;
    }

    .hs-intensity-hint,
    .hs-intensity-state {
      display: none;
    }

    .hs-intensity-detail {
      display: block;
      margin: 0;
      color: var(--hs-muted);
      font-size: 0.72rem;
      line-height: 1.45;
    }

    .hs-intensity-detail strong {
      color: var(--hs-ink);
      text-transform: uppercase;
    }

    .hs-dev-list {
      /* ~4 rows visible; the well scrolls the rest of the roster. */
      max-height: 17.5rem;
    }

    .hs-skill-detail {
      min-height: 0;
    }

    .hs-plan-savebar {
      padding: 0.6rem;
    }

    .hs-plan-savebar-text {
      min-width: 0;
    }

    .hs-plan-savebar-actions {
      flex: 1;
      justify-content: flex-end;
    }

    /* Compact phone bar: one-line summary + Save only (Discard lives in
       the panel header so the bar never grows tall enough to hide rows). */
    .hs-plan-savebar-text span {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .hs-plan-savebar-actions > :first-child {
      display: none;
    }
  }

  /* hs-desktop-scale: desktop scale-up (>=1024px) — larger type, airier rows,
     and bigger player wells. Mobile keeps the compact sizes above. */
  @media (min-width: 1024px) {
    .hs-coaching-blocks {
      gap: 1.22rem;
    }
    .hs-coaching-block {
      gap: 1.037rem;
      padding: 1.098rem 0 0;
    }
    .hs-coaching-block:first-child {
      padding-top: 0;
    }
    :global(.hs-intensity-card) {
      gap: 0.549rem;
      padding: 0.854rem 0.915rem;
    }
    .hs-intensity-top {
      gap: 0.61rem;
    }
    .hs-intensity-top strong {
      font-size: 1.498rem;
    }
    .hs-intensity-pips {
      gap: 0.1952rem;
    }
    .hs-intensity-hint {
      font-size: 0.9144rem;
    }
    .hs-intensity-state {
      font-size: 0.7425rem;
    }
    .hs-coaching-note {
      padding-top: 0.793rem;
      font-size: 0.9144rem;
    }
    .hs-dev-card {
      gap: 0.854rem;
      padding-top: 0.915rem;
    }
    .hs-dev-card[data-empty='true'] strong {
      font-size: 1.344rem;
    }
    .hs-dev-card[data-empty='true'] span {
      font-size: 0.915rem;
    }
    .hs-dev-card-head {
      gap: 0.732rem;
    }
    .hs-dev-portrait {
      width: 3.41rem;
      height: 3.41rem;
    }
    .hs-dev-name {
      font-size: 1.062rem;
    }
    .hs-dev-meta {
      font-size: 0.7937rem;
    }
    /* Compact tiles re-grow through the shared type-scale token. */
    :global(.hs-dev-metrics),
    :global(.hs-plan-strip) {
      --ui-type-scale: 1.18;
    }
    :global(.hs-option-row) {
      min-height: 3.36rem;
      gap: 0.67rem;
      padding: 0.616rem 0.782rem;
    }
    .hs-option-icon {
      width: 2.24rem;
      height: 2.24rem;
    }
    .hs-option-text strong {
      font-size: 0.952rem;
    }
    .hs-option-text small {
      font-size: 0.8064rem;
    }
    :global(.hs-option-tile) {
      min-height: 3.08rem;
      padding: 0.56rem 0.728rem;
      font-size: 0.9184rem;
    }
    .hs-dev-list {
      max-height: 22.4rem;
    }
    .hs-dev-picker-hint,
    .hs-dev-minutes p,
    .hs-skill-detail {
      font-size: 0.8064rem;
    }
    .hs-dev-minutes-head {
      font-size: 0.66rem;
    }
    .hs-dev-minutes-head strong {
      font-size: 0.952rem;
    }
    .hs-skill-sub-head h5 {
      font-size: 1.176rem;
    }
    .hs-skill-sub-head span {
      font-size: 0.7616rem;
    }
    .hs-plan-savebar-text span {
      font-size: 0.84rem;
    }
    .hs-plan-savebar-text strong {
      font-size: 0.66rem;
    }
  }
</style>
