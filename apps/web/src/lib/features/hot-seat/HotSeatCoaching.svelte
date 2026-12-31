<script lang="ts">
  import { untrack } from 'svelte';
  import type {
    HotSeatOffseasonProgram,
    HotSeatState,
    HotSeatTrainingFocus,
    HotSeatTrainingIntensity,
    PlayerId,
  } from '@hoop-rush/data-contracts';
  import { HOT_SEAT_MINUTE_TOTAL, HOT_SEAT_TWO_WAY_GAME_LIMIT } from '@hoop-rush/data-contracts';
  import { hotSeatRotationProjectionFor } from '@hoop-rush/engine';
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
  import Panel from '#lib/components/ui/Panel.svelte';
  import Tabs from '#lib/components/ui/Tabs.svelte';
  import TextField from '#lib/components/ui/TextField.svelte';
  import RosterList from '#lib/components/basketball/RosterList.svelte';
  import type { RosterListBadge, RosterListRow } from '#lib/ui/player-view.js';
  import { formatPositions } from '#lib/player-positions.js';
  import HotSeatMinutesBoard from './HotSeatMinutesBoard.svelte';
  import RatingRing from '#lib/components/basketball/RatingRing.svelte';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import HotSeatRotationPreview from './HotSeatRotationPreview.svelte';
  import HotSeatStartingFive from './HotSeatStartingFive.svelte';
  import HotSeatWarRoom from './HotSeatWarRoom.svelte';
  import { useHotSeatController } from './hot-seat-context.js';
  import {
    offseasonProgramHint,
    offseasonProgramLabel,
    trainingFocusHint,
    trainingFocusLabel,
    trainingIntensityHint,
    trainingIntensityLabel,
    userRosterOf,
  } from './hot-seat-presentation.js';
  import {
    applyRotationPreset,
    createHotSeatRotationDraft,
    rebalanceDraftMinutes,
    resetDraftToAuto,
    rotationDraftPayload,
    rotationDraftSignature,
    setDraftMinutes,
    setDraftStartingFiveSlot,
    toggleDraftLock,
    validateRotationDraft,
    type HotSeatRotationDraft,
    type HotSeatRotationPresetId,
  } from './hot-seat-rotation-draft.js';

  let {
    run,
  }: {
    run: HotSeatState;
  } = $props();

  const controller = useHotSeatController();

  const roster = $derived(userRosterOf(run));
  const health = $derived(run.season.health[run.userTeamId]);
  const injuredIds = $derived(
    new Set(
      roster
        .filter(
          (player) =>
            (health?.players[player.playerId]?.injuryGamesRemaining ?? 0) > 0 ||
            (run.phase === 'regular-season' &&
              player.rosterSlot === 'two-way' &&
              (health?.players[player.playerId]?.gamesPlayed ?? 0) >= HOT_SEAT_TWO_WAY_GAME_LIMIT),
        )
        .map((player) => player.playerId),
    ),
  );

  let draft = $state<HotSeatRotationDraft>(
    untrack(() =>
      createHotSeatRotationDraft(userRosterOf(run), run.coaching, {
        phase: run.phase,
        twoWayGamesPlayed: new Map(
          Object.entries(run.season.health[run.userTeamId]?.players ?? {}).map(
            ([playerId, entry]) => [playerId, entry.gamesPlayed],
          ),
        ),
      }),
    ),
  );
  let savedSignature = $state(untrack(() => rotationDraftSignature(draft)));
  let savedMinuteTargets = $state<Readonly<Record<string, number>>>(
    untrack(() => ({ ...draft.minuteTargets })),
  );
  let lastEditedId: string | null = null;
  let intensity = $state<HotSeatTrainingIntensity>(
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

  const rotationDirty = $derived(rotationDraftSignature(draft) !== savedSignature);
  const validation = $derived(validateRotationDraft(draft, roster));
  const coachingDirty = $derived(
    intensity !== (run.coaching.trainingIntensity ?? 'standard') ||
      devPlayerId !== (run.coaching.developmentPlayerId ?? '') ||
      trainingFocus !== (run.coaching.trainingFocus ?? '') ||
      offseasonProgram !== (run.coaching.offseasonProgram ?? ''),
  );
  const devPreviewMinutes = $derived.by(() => {
    if (devPlayerId === '') return null;
    return (
      preview.players.find((entry) => entry.playerId === devPlayerId)?.projectedMinutes ?? null
    );
  });
  const devTension = $derived(devPreviewMinutes !== null && devPreviewMinutes < 12);
  const preview = $derived(
    hotSeatRotationProjectionFor(
      roster,
      {
        ...run.coaching,
        trainingIntensity: intensity,
        trainingFocus: trainingFocus === '' ? null : (trainingFocus as HotSeatTrainingFocus),
        offseasonProgram:
          offseasonProgram === '' ? null : (offseasonProgram as HotSeatOffseasonProgram),
        developmentPlayerId: devPlayerId === '' ? null : (devPlayerId as PlayerId),
        startingFive: [...draft.startingFive],
        minuteTargets: { ...draft.minuteTargets },
      },
      health,
    ),
  );
  const devPlayer = $derived(
    devPlayerId === '' ? null : (roster.find((player) => player.playerId === devPlayerId) ?? null),
  );
  const devRows = $derived.by((): RosterListRow[] => {
    const query = devSearch.trim().toLowerCase();
    const minutesById = new Map(
      preview.players.map((entry) => [entry.playerId, entry.projectedMinutes]),
    );
    return roster
      .filter((player) => query === '' || player.displayName.toLowerCase().includes(query))
      .map((player) => {
        const overall = Math.round(player.summaryRatings.overallRating);
        const potential = Math.round(player.potentialOverall);
        const minutes = minutesById.get(player.playerId) ?? 0;
        const badges: RosterListBadge[] = [];
        if (draft.startingFive.includes(player.playerId)) {
          badges.push({ label: 'Starter', kind: 'starter' });
        }
        if (injuredIds.has(player.playerId)) {
          badges.push({ label: 'Out', kind: 'out' });
        } else if (minutes > 0 && minutes < 10) {
          badges.push({ label: 'Low mins', kind: 'warn' });
        }
        return {
          id: player.playerId,
          name: player.displayName,
          portraitId: player.playerId,
          portrait: player.portrait,
          meta: `${formatPositions(player.positions.playable)} · Age ${player.age} · Pot ${potential}`,
          overall,
          minutes,
          minutesUnit: 'm',
          injured: injuredIds.has(player.playerId),
          badges,
        };
      });
  });
  const planSummary = $derived([
    {
      label: 'Load',
      value: trainingIntensityLabel(intensity),
      changed: intensity !== (run.coaching.trainingIntensity ?? 'standard'),
    },
    {
      label: 'Dev focus',
      value: devPlayer?.displayName ?? 'Balanced',
      changed: devPlayerId !== (run.coaching.developmentPlayerId ?? ''),
    },
    {
      label: 'Skill focus',
      value:
        trainingFocus === ''
          ? 'Balanced'
          : trainingFocusLabel(trainingFocus as HotSeatTrainingFocus),
      changed: trainingFocus !== (run.coaching.trainingFocus ?? ''),
    },
    {
      label: 'Summer',
      value:
        offseasonProgram === ''
          ? 'No program'
          : offseasonProgramLabel(offseasonProgram as HotSeatOffseasonProgram),
      changed: offseasonProgram !== (run.coaching.offseasonProgram ?? ''),
    },
  ]);
  const coachingTabOptions = $derived([
    {
      value: 'rotation' as const,
      label: 'Rotation',
      badge: rotationDirty ? 'Unsaved' : null,
    },
    {
      value: 'warroom' as const,
      label: 'War room',
      badge: run.coaching.schemeId === undefined ? 'New' : null,
    },
    {
      value: 'methodology' as const,
      label: 'Methodology',
      badge: coachingDirty ? 'Unsaved' : null,
    },
  ]);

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

  function editIntensity(next: HotSeatTrainingIntensity): void {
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
        : `${trainingFocusLabel(next as HotSeatTrainingFocus)} training focus selected. Save plan to apply.`;
  }

  function editOffseasonProgram(next: string): void {
    offseasonProgram = next;
    clearCoachingFeedback();
    announcement =
      next === ''
        ? 'Offseason program cleared. Save plan to apply.'
        : `${offseasonProgramLabel(next as HotSeatOffseasonProgram)} program selected. Save plan to apply.`;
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
        trainingFocus: trainingFocus === '' ? null : (trainingFocus as HotSeatTrainingFocus),
        offseasonProgram:
          offseasonProgram === '' ? null : (offseasonProgram as HotSeatOffseasonProgram),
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
      ? `Minutes auto-balanced to ${HOT_SEAT_MINUTE_TOTAL}${lockedCount > 0 ? ` while keeping ${lockedCount} locked` : ''}.`
      : `Auto-balance reached ${nextValidation.totalMinutes} minutes. ${nextValidation.errors[0] ?? ''}`;
  }

  const rotationActiveCount = $derived(
    roster.filter((player) => (draft.minuteTargets[player.playerId] ?? 0) > 0).length,
  );
  const rotationPresetOptions: ReadonlyArray<{
    readonly id: HotSeatRotationPresetId;
    readonly label: string;
    readonly count: number;
    readonly hint: string;
  }> = [
    { id: 'tight-8', label: 'Tight 8', count: 8, hint: 'Playoff crunch · heavy starter load' },
    {
      id: 'balanced-9',
      label: 'Balanced 9',
      count: 9,
      hint: 'Standard rotation · even bench minutes',
    },
    { id: 'deep-10', label: 'Deep 10', count: 10, hint: 'Load management · deeper bench run' },
  ];

  function applyPreset(preset: HotSeatRotationPresetId): void {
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
    draft = createHotSeatRotationDraft(roster, run.coaching);
    lastEditedId = null;
    announcement = 'Unsaved rotation changes discarded.';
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
      <Panel as="section" padding="md" class="hs-glass hs-glass-rim grid content-start gap-4">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p class="hs-kicker">Game night plan</p>
            <h3 class="hs-coaching-block-title">Rotation and minutes</h3>
          </div>
          <div class="flex flex-wrap items-center justify-end gap-2">
            <div class="hs-rot-presets" role="group" aria-label="Rotation presets">
              {#each rotationPresetOptions as preset (preset.id)}
                <button
                  type="button"
                  class="hs-rot-preset"
                  data-active={rotationActiveCount === preset.count ? 'true' : undefined}
                  disabled={controller.busy}
                  title={preset.hint}
                  onclick={() => applyPreset(preset.id)}
                >
                  {preset.label}
                </button>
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
              onclick={resetAuto}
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
                onclick={discardDraft}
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
        </div>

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
            <HotSeatStartingFive
              {roster}
              startingFive={draft.startingFive}
              minutes={draft.minuteTargets}
              {injuredIds}
              disabled={controller.busy}
              onSwapSlot={editSlot}
            />
            <HotSeatMinutesBoard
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
            <HotSeatRotationPreview projection={preview} />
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
      <HotSeatWarRoom {run} />
    </div>
  {:else}
    <div
      role="tabpanel"
      id="hs-coaching-panel-methodology"
      aria-labelledby="hs-coaching-tab-methodology"
      class="hs-coaching-panel-methodology min-w-0"
      tabindex="0"
    >
      <Panel as="section" padding="md" class="hs-glass hs-glass-rim grid content-start gap-4">
        <div class="flex flex-wrap items-center justify-end gap-3">
          <h3 class="sr-only">Practice and development</h3>
          <div class="flex flex-wrap items-center gap-2">
            {#if coachingDirty}
              <Button
                size="sm"
                tone="ghost"
                class="hs-fade-enter"
                disabled={controller.busy}
                onclick={discardCoachingPlan}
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

        <dl class="hs-plan-strip" aria-label="Current coaching plan">
          {#each planSummary as cell (cell.label)}
            <div class="hs-plan-cell" data-changed={cell.changed ? 'true' : undefined}>
              <dt>
                {cell.label}{#if cell.changed}<span class="hs-plan-new">New</span>{/if}
              </dt>
              <dd>{cell.value}</dd>
            </div>
          {/each}
        </dl>

        {#if coachingError !== null}
          <Alert tone="danger" title="Coaching plan not saved">{coachingError}</Alert>
        {/if}

        <div class="hs-coaching-blocks">
          <section class="hs-coaching-block" aria-label="Training intensity">
            <div class="flex flex-wrap items-end justify-between gap-2">
              <div>
                <p class="hs-kicker">Weekly load</p>
                <h4 class="hs-coaching-block-title">Training intensity</h4>
              </div>
              <span class="text-[0.7rem] text-[var(--hs-muted)]">Applies team-wide</span>
            </div>

            <div class="hs-intensity-grid">
              {#each ['light', 'standard', 'heavy'] as const as option, index (option)}
                {@const selected = intensity === option}
                {@const level = index + 1}
                <button
                  type="button"
                  aria-pressed={selected}
                  disabled={controller.busy}
                  onclick={() => editIntensity(option)}
                  class="hs-intensity-card"
                  data-selected={selected ? 'true' : undefined}
                >
                  <span class="hs-intensity-top">
                    <strong>{trainingIntensityLabel(option)}</strong>
                    <span class="hs-intensity-pips" aria-hidden="true">
                      {#each [1, 2, 3] as const as pip (pip)}
                        <i data-on={pip <= level ? 'true' : undefined}></i>
                      {/each}
                    </span>
                  </span>
                  <span class="hs-intensity-hint">{trainingIntensityHint(option)}</span>
                  <span class="hs-intensity-state">{selected ? 'Selected' : 'Tap to select'}</span>
                </button>
              {/each}
            </div>

            <p class="hs-intensity-detail">
              <strong>{trainingIntensityLabel(intensity)}:</strong>
              {trainingIntensityHint(intensity)}
            </p>

            <p class="hs-coaching-note">
              Intensity shapes fatigue, recovery, and progression for the whole roster. Your
              development focus gets extra reps on top of the team load.
            </p>
          </section>

          <section class="hs-coaching-block" aria-label="Development focus">
            <div class="flex flex-wrap items-end justify-between gap-2">
              <div>
                <p class="hs-kicker">Extra reps</p>
                <h4 class="hs-coaching-block-title">Development focus</h4>
              </div>
              <span class="text-[0.7rem] text-[var(--hs-muted)]">One player · all season</span>
            </div>

            <div class="hs-dev-layout">
              <div class="hs-dev-picker">
                <button
                  type="button"
                  class="hs-option-row"
                  aria-pressed={devPlayerId === ''}
                  disabled={controller.busy}
                  onclick={() => editDevPlayer('')}
                >
                  <span class="hs-option-icon" aria-hidden="true">
                    <Scale size={16} />
                  </span>
                  <span class="hs-option-text">
                    <strong>Balanced development</strong>
                    <small>Extra reps spread across the young players — no single focus</small>
                  </span>
                  {#if devPlayerId === ''}
                    <span class="hs-option-check" aria-hidden="true"><Check size={14} /></span>
                  {/if}
                </button>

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
                  <div class="hs-dev-empty">
                    <span>No players match “{devSearch.trim()}”.</span>
                    <Button size="sm" tone="secondary" onclick={() => (devSearch = '')}>
                      Clear search
                    </Button>
                  </div>
                {/if}

                <p class="hs-dev-picker-hint">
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
                        <strong class="hs-dev-name">{devPlayer.displayName}</strong>
                        <span class="hs-dev-meta">
                          {formatPositions(devPlayer.positions.playable)} · Age {devPlayer.age}
                        </span>
                      </div>
                      <RatingRing {overall} size="md" />
                    </div>
                    <dl class="hs-dev-metrics">
                      <div>
                        <dt>Potential</dt>
                        <dd>{potential}</dd>
                      </div>
                      <div>
                        <dt>Growth room</dt>
                        <dd data-tone={potential - overall > 0 ? 'positive' : undefined}>
                          +{Math.max(0, potential - overall)}
                        </dd>
                      </div>
                      <div>
                        <dt>Trajectory</dt>
                        <dd>{devPlayer.trajectory}</dd>
                      </div>
                    </dl>
                    <div class="hs-dev-minutes" data-tone={devTension ? 'warn' : undefined}>
                      <div class="hs-dev-minutes-head">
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
            <div class="flex flex-wrap items-end justify-between gap-2">
              <div>
                <p class="hs-kicker">Skill plan</p>
                <h4 class="hs-coaching-block-title">Training focus &amp; summer program</h4>
              </div>
              <span class="text-[0.7rem] text-[var(--hs-muted)]">Optional — balanced is fine</span>
            </div>

            <div class="hs-skill-layout">
              <div class="hs-skill-sub">
                <div class="hs-skill-sub-head">
                  <h5>Training focus</h5>
                  <span>One skill family · all season</span>
                </div>

                <button
                  type="button"
                  class="hs-option-row"
                  aria-pressed={trainingFocus === ''}
                  disabled={controller.busy}
                  onclick={() => editTrainingFocus('')}
                >
                  <span class="hs-option-icon" aria-hidden="true"><Scale size={16} /></span>
                  <span class="hs-option-text">
                    <strong>Balanced practice</strong>
                    <small>No single skill family gets extra weight</small>
                  </span>
                  {#if trainingFocus === ''}
                    <span class="hs-option-check" aria-hidden="true"><Check size={14} /></span>
                  {/if}
                </button>

                <div class="hs-option-grid" role="group" aria-label="Training focus skills">
                  {#each trainingFocusOptions as option (option.value)}
                    {@const Icon = option.icon}
                    {@const selected = trainingFocus === option.value}
                    <button
                      type="button"
                      class="hs-option-tile"
                      aria-pressed={selected}
                      disabled={controller.busy}
                      onclick={() => editTrainingFocus(option.value)}
                    >
                      <Icon size={17} aria-hidden="true" />
                      <span>{trainingFocusLabel(option.value)}</span>
                    </button>
                  {/each}
                </div>

                <p class="hs-skill-detail">
                  {trainingFocus === ''
                    ? 'Balanced practice — every skill develops at the normal rate. Heavy loads grow faster and wear harder; light loads recover.'
                    : trainingFocusHint(trainingFocus as HotSeatTrainingFocus)}
                </p>
              </div>

              <div class="hs-skill-sub">
                <div class="hs-skill-sub-head">
                  <h5>Offseason program</h5>
                  <span>Applied each offseason</span>
                </div>

                <button
                  type="button"
                  class="hs-option-row"
                  aria-pressed={offseasonProgram === ''}
                  disabled={controller.busy}
                  onclick={() => editOffseasonProgram('')}
                >
                  <span class="hs-option-icon" aria-hidden="true"><Scale size={16} /></span>
                  <span class="hs-option-text">
                    <strong>No set program</strong>
                    <small>Normal offseason progression for everyone</small>
                  </span>
                  {#if offseasonProgram === ''}
                    <span class="hs-option-check" aria-hidden="true"><Check size={14} /></span>
                  {/if}
                </button>

                <div class="hs-option-grid" role="group" aria-label="Offseason programs">
                  {#each offseasonProgramOptions as option (option.value)}
                    {@const Icon = option.icon}
                    {@const selected = offseasonProgram === option.value}
                    <button
                      type="button"
                      class="hs-option-tile"
                      aria-pressed={selected}
                      disabled={controller.busy}
                      onclick={() => editOffseasonProgram(option.value)}
                    >
                      <Icon size={17} aria-hidden="true" />
                      <span>{offseasonProgramLabel(option.value)}</span>
                    </button>
                  {/each}
                </div>

                <p class="hs-skill-detail">
                  {offseasonProgram === ''
                    ? 'No summer program set — progression runs at the normal offseason rate.'
                    : offseasonProgramHint(offseasonProgram as HotSeatOffseasonProgram)}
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
                  : trainingFocusLabel(trainingFocus as HotSeatTrainingFocus)} · {offseasonProgram ===
                ''
                  ? 'No summer program'
                  : offseasonProgramLabel(offseasonProgram as HotSeatOffseasonProgram)}
              </span>
            </span>
            <span class="hs-plan-savebar-actions">
              <Button
                size="sm"
                tone="ghost"
                disabled={controller.busy}
                onclick={discardCoachingPlan}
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

  .hs-rot-preset {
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

  .hs-rot-preset:hover:not(:disabled) {
    color: var(--hs-ink, #f3f1eb);
    background: rgb(255 255 255 / 0.06);
  }

  .hs-rot-preset[data-active='true'] {
    border-color: var(--ui-accent-border, var(--ui-accent));
    background: var(--ui-accent-soft, color-mix(in oklab, var(--ui-accent) 18%, transparent));
    color: var(--ui-accent-text, var(--ui-accent));
  }

  .hs-rot-preset:focus-visible {
    outline: 2px solid var(--ui-select-bg, #ffda46);
    outline-offset: 2px;
  }

  .hs-rot-preset:disabled {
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
  .hs-plan-strip {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.5rem;
    margin: 0;
    padding: 0.6rem 0.7rem;
    border: 1px solid var(--hs-line);
    border-radius: var(--hs-radius-sm);
    background: rgb(9 12 17 / 0.55);
  }

  @media (min-width: 768px) {
    .hs-plan-strip {
      grid-template-columns: repeat(4, minmax(0, 1fr));
    }
  }

  .hs-plan-cell {
    min-width: 0;
    padding: 0.3rem 0.55rem;
    border-left: 2px solid var(--hs-line-soft);
  }

  .hs-plan-cell[data-changed='true'] {
    border-left-color: var(--hs-select);
  }

  .hs-plan-cell dt {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.5625rem;
    font-weight: 700;
    letter-spacing: 0.07em;
    text-transform: uppercase;
  }

  .hs-plan-new {
    padding: 0.05rem 0.3rem;
    border-radius: 0.14rem;
    background: var(--hs-select);
    color: var(--hs-select-ink, #171409);
    font-size: 0.5rem;
    letter-spacing: 0.05em;
  }

  .hs-plan-cell dd {
    margin: 0.15rem 0 0;
    overflow: hidden;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.05rem;
    font-weight: 800;
    line-height: 1.1;
    text-overflow: ellipsis;
    white-space: nowrap;
    text-transform: uppercase;
  }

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
    padding: 0.9rem;
    border: 1px solid var(--hs-line);
    border-radius: var(--hs-radius);
    background:
      radial-gradient(
        85% 110% at 0% 0%,
        color-mix(in oklab, var(--hs-rim) 10%, transparent) 0%,
        transparent 62%
      ),
      var(--hs-surface-well);
  }

  .hs-coaching-block-title {
    margin: 0.1rem 0 0;
    font-family: var(--hs-font-display);
    font-size: 1.35rem;
    font-weight: 800;
    line-height: 1;
    letter-spacing: 0.01em;
    text-transform: uppercase;
  }

  .hs-intensity-card {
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

  .hs-intensity-card:hover:not(:disabled) {
    border-color: var(--hs-line-strong);
    color: var(--hs-ink);
  }

  .hs-intensity-card:focus-visible {
    outline: 2px solid var(--hs-select);
    outline-offset: 2px;
  }

  .hs-intensity-card[data-selected='true'] {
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

  .hs-intensity-card:disabled {
    cursor: wait;
    opacity: 0.6;
  }

  .hs-intensity-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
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
    font-size: 0.72rem;
    line-height: 1.4;
    color: var(--hs-muted);
  }

  .hs-intensity-state {
    align-self: end;
    margin-top: auto;
    font-family: var(--hs-font-mono);
    font-size: 0.5625rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--hs-dim);
  }

  .hs-intensity-card[data-selected='true'] .hs-intensity-state {
    color: var(--hs-select);
  }

  .hs-coaching-note {
    margin: 0;
    padding-top: 0.65rem;
    border-top: 1px solid var(--hs-line-soft);
    color: var(--hs-muted);
    font-size: 0.72rem;
    line-height: 1.45;
  }

  .hs-option-row,
  .hs-option-tile {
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

  .hs-option-row:hover:not(:disabled),
  .hs-option-tile:hover:not(:disabled) {
    border-color: var(--hs-line-strong);
    color: var(--hs-ink);
  }

  .hs-option-row:focus-visible,
  .hs-option-tile:focus-visible {
    outline: 2px solid var(--hs-select);
    outline-offset: 2px;
  }

  .hs-option-row[aria-pressed='true'],
  .hs-option-tile[aria-pressed='true'] {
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

  .hs-option-row:disabled,
  .hs-option-tile:disabled {
    cursor: wait;
    opacity: 0.6;
  }

  .hs-option-row {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    width: 100%;
    min-height: 3rem;
    padding: 0.55rem 0.7rem;
    text-align: left;
  }

  .hs-option-icon {
    display: grid;
    place-items: center;
    width: 2rem;
    height: 2rem;
    flex: none;
    border-radius: 0.3rem;
    background: rgb(243 241 235 / 0.06);
    color: var(--hs-ink);
  }

  .hs-option-row[aria-pressed='true'] .hs-option-icon {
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

  .hs-option-tile {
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

  .hs-option-tile span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hs-option-tile[aria-pressed='true'] :global(svg) {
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
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    padding: 0.8rem;
    border: 1px dashed var(--hs-line);
    border-radius: var(--hs-radius-sm);
    color: var(--hs-muted);
    font-size: 0.78rem;
  }

  .hs-dev-picker-hint {
    margin: 0;
    color: var(--hs-muted);
    font-size: 0.72rem;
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
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.5rem;
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.5625rem;
    font-weight: 700;
    letter-spacing: 0.07em;
    text-transform: uppercase;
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
    }
  }

  .hs-skill-sub {
    display: grid;
    align-content: start;
    gap: 0.6rem;
    min-width: 0;
    padding: 0.75rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: var(--hs-radius-sm);
    background: rgb(9 12 17 / 0.4);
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
    margin: 0;
    min-height: 2.62rem;
    color: var(--hs-muted);
    font-size: 0.72rem;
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

  .hs-plan-savebar-actions {
    display: inline-flex;
    flex: none;
    flex-wrap: wrap;
    gap: 0.5rem;
  }

  .hs-dev-card {
    display: grid;
    gap: 0.7rem;
    padding: 0.75rem;
    border: 1px solid var(--hs-line);
    border-radius: var(--hs-radius-sm);
    background: rgb(9 12 17 / 0.62);
  }

  .hs-dev-card[data-active='true'] {
    border-color: var(--hs-rim-border);
    border-left: 3px solid var(--hs-rim);
    background:
      radial-gradient(
        90% 120% at 0% 0%,
        color-mix(in oklab, var(--hs-rim) 14%, transparent) 0%,
        transparent 68%
      ),
      rgb(9 12 17 / 0.68);
  }

  .hs-dev-card[data-empty='true'] {
    border-style: dashed;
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
    overflow: hidden;
    color: var(--hs-ink);
    font-size: 0.9rem;
    font-weight: 700;
    line-height: 1.2;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hs-dev-meta {
    display: block;
    overflow: hidden;
    margin-top: 0.1rem;
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.625rem;
    line-height: 1.3;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hs-dev-metrics {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.4rem;
    margin: 0;
  }

  .hs-dev-metrics > div {
    display: grid;
    gap: 0.12rem;
    min-width: 0;
    padding: 0.42rem 0.48rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 0.24rem;
    background: rgb(8 10 14 / 0.5);
  }

  .hs-dev-metrics dt {
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.5rem;
    font-weight: 700;
    letter-spacing: 0.07em;
    text-transform: uppercase;
  }

  .hs-dev-metrics dd {
    margin: 0;
    overflow: hidden;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.05rem;
    font-weight: 800;
    line-height: 1.05;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }

  .hs-dev-metrics dd[data-tone='positive'] {
    color: var(--hs-good);
  }

  @media (max-width: 639px) {
    /* Intensity tiles go compact: label + pips only, with the selected
       hint spelled out in the detail line below the row. */
    .hs-intensity-card {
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

  @media (max-width: 380px) {
    .hs-dev-metrics {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    .hs-dev-metrics > div:last-child {
      grid-column: 1 / -1;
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
      padding: 1.098rem;
    }
    .hs-coaching-block-title {
      font-size: 1.512rem;
    }
    .hs-intensity-card {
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
      padding: 0.915rem;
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
    .hs-dev-metrics {
      gap: 0.488rem;
    }
    .hs-dev-metrics > div {
      gap: 0.1464rem;
      padding: 0.5124rem 0.5856rem;
    }
    .hs-dev-metrics dt {
      font-size: 0.66rem;
    }
    .hs-dev-metrics dd {
      font-size: 1.239rem;
    }
    .hs-plan-cell dd {
      font-size: 1.239rem;
    }
    .hs-plan-cell dt {
      font-size: 0.66rem;
    }
    .hs-plan-new {
      font-size: 0.58rem;
    }
    .hs-option-row {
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
    .hs-option-tile {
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
