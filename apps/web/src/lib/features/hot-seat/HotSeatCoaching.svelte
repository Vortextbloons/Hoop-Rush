<script lang="ts">
  import { untrack } from 'svelte';
  import type { HotSeatState, HotSeatTrainingIntensity, PlayerId } from '@hoop-rush/data-contracts';
  import { HOT_SEAT_MINUTE_TOTAL } from '@hoop-rush/data-contracts';
  import { hotSeatRotationProjectionFor } from '@hoop-rush/engine';
  import { RefreshCw, RotateCcw, Save, Undo2 } from '@lucide/svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import Select from '#lib/components/ui/Select.svelte';
  import HotSeatMinutesBoard from './HotSeatMinutesBoard.svelte';
  import HotSeatRotationPreview from './HotSeatRotationPreview.svelte';
  import HotSeatStartingFive from './HotSeatStartingFive.svelte';
  import type { HotSeatController } from './hot-seat-controller.svelte.js';
  import {
    trainingIntensityHint,
    trainingIntensityLabel,
    userRosterOf,
  } from './hot-seat-presentation.js';
  import {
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
  } from './hot-seat-rotation-draft.js';

  let {
    controller,
    run,
  }: {
    controller: HotSeatController;
    run: HotSeatState;
  } = $props();

  const roster = $derived(userRosterOf(run));
  const health = $derived(run.season.health[run.userTeamId]);
  const injuredIds = $derived(
    new Set(
      roster
        .filter((player) => (health?.players[player.playerId]?.injuryGamesRemaining ?? 0) > 0)
        .map((player) => player.playerId),
    ),
  );

  let draft = $state<HotSeatRotationDraft>(
    untrack(() => createHotSeatRotationDraft(userRosterOf(run), run.coaching)),
  );
  let savedSignature = $state(untrack(() => rotationDraftSignature(draft)));
  let lastEditedId: string | null = null;
  let intensity = $state<HotSeatTrainingIntensity>(
    untrack(() => run.coaching.trainingIntensity ?? 'standard'),
  );
  let devPlayerId = $state<string>(untrack(() => run.coaching.developmentPlayerId ?? ''));
  let announcement = $state('');
  let saveError = $state<string | null>(null);
  let savedNotice = $state<string | null>(null);

  const rotationDirty = $derived(rotationDraftSignature(draft) !== savedSignature);
  const validation = $derived(validateRotationDraft(draft, roster));
  const coachingDirty = $derived(
    intensity !== (run.coaching.trainingIntensity ?? 'standard') ||
      devPlayerId !== (run.coaching.developmentPlayerId ?? ''),
  );
  const preview = $derived(
    hotSeatRotationProjectionFor(
      roster,
      {
        ...run.coaching,
        trainingIntensity: intensity,
        developmentPlayerId: devPlayerId === '' ? null : (devPlayerId as PlayerId),
        startingFive: [...draft.startingFive],
        minuteTargets: { ...draft.minuteTargets },
      },
      health,
    ),
  );

  function clearFeedback(): void {
    saveError = null;
    savedNotice = null;
  }

  function playerName(playerId: string): string {
    return roster.find((player) => player.playerId === playerId)?.displayName ?? playerId;
  }

  function editIntensity(next: HotSeatTrainingIntensity): void {
    intensity = next;
    clearFeedback();
    announcement = `${trainingIntensityLabel(next)} training selected. Save plan to apply.`;
  }

  function editDevPlayer(next: string): void {
    devPlayerId = next;
    clearFeedback();
    announcement =
      next === ''
        ? 'Development focus cleared. Save plan to apply.'
        : `${playerName(next)} set as development focus. Save plan to apply.`;
  }

  async function saveCoachingPlan(): Promise<void> {
    if (controller.busy || !coachingDirty) return;
    clearFeedback();
    const ok = await controller.dispatch(
      {
        type: 'set-hot-seat-coaching',
        trainingIntensity: intensity,
        developmentPlayerId: devPlayerId === '' ? null : (devPlayerId as PlayerId),
      },
      { busyLabel: 'Saving coaching plan…', successPrefix: 'Coaching saved.' },
    );
    if (ok) {
      savedNotice = 'Coaching plan saved.';
      announcement = savedNotice;
    } else {
      saveError =
        controller.error ??
        controller.notice?.text ??
        'Coaching plan could not be saved. Try again.';
    }
  }

  function editSlot(slot: number, playerId: string): void {
    if (controller.busy) return;
    clearFeedback();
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
    clearFeedback();
    draft = setDraftMinutes(draft, roster, playerId, minutes);
    lastEditedId = playerId;
  }

  function toggleLock(playerId: string): void {
    if (controller.busy) return;
    clearFeedback();
    const locked = draft.lockedIds.includes(playerId);
    draft = toggleDraftLock(draft, playerId);
    announcement = locked
      ? `${playerName(playerId)} minutes unlocked.`
      : `${playerName(playerId)} minutes locked.`;
  }

  function autoBalance(): void {
    if (controller.busy) return;
    clearFeedback();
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

  function resetAuto(): void {
    if (controller.busy) return;
    clearFeedback();
    draft = resetDraftToAuto(roster, {
      developmentPlayerId: devPlayerId === '' ? null : devPlayerId,
    });
    lastEditedId = null;
    announcement = 'Rotation reset to an automatic five and minute plan. Save to apply.';
  }

  function discardDraft(): void {
    if (controller.busy) return;
    clearFeedback();
    draft = createHotSeatRotationDraft(roster, run.coaching);
    lastEditedId = null;
    announcement = 'Unsaved rotation changes discarded.';
  }

  async function saveRotation(): Promise<void> {
    if (controller.busy || !rotationDirty || !validation.valid) return;
    clearFeedback();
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
      savedNotice = 'Rotation saved. It applies from your next game.';
      announcement = savedNotice;
    } else {
      saveError =
        controller.error ?? controller.notice?.text ?? 'Rotation could not be saved. Try again.';
    }
  }
</script>

<div class="hs-grid-safe grid w-full min-w-0 gap-4">
  <p class="sr-only" role="status" aria-live="polite">{announcement}</p>

  <Panel as="section" padding="md" class="hs-glass hs-glass-rim grid content-start gap-4">
    <div class="flex flex-wrap items-start justify-between gap-2">
      <div>
        <p class="hs-kicker">Practice &amp; development</p>
        <h2 class="m-0 font-display text-2xl leading-none font-extrabold uppercase">
          Coaching plan
        </h2>
      </div>
      <Button
        size="sm"
        tone={coachingDirty ? 'primary' : 'secondary'}
        disabled={controller.busy || !coachingDirty}
        onclick={() => void saveCoachingPlan()}
      >
        <Save size={14} aria-hidden="true" /> Save plan
      </Button>
    </div>

    <div class="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(17rem,1.15fr)]">
      <div class="grid gap-2">
        <span class="hs-kicker">Training intensity</span>
        <div class="grid gap-2 sm:grid-cols-3">
          {#each ['light', 'standard', 'heavy'] as const as option (option)}
            {@const selected = intensity === option}
            <button
              type="button"
              aria-pressed={selected}
              disabled={controller.busy}
              onclick={() => editIntensity(option)}
              class={[
                'grid min-h-14 cursor-pointer content-start gap-0.5 rounded-[0.35rem] border p-3 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-[var(--hs-rim)]',
                selected
                  ? 'border-[var(--hs-rim)] bg-[var(--hs-rim-soft)] text-[var(--hs-ink)]'
                  : 'border-[var(--hs-line)] bg-[rgb(10_12_16/0.5)] text-[var(--hs-muted)] hover:border-[var(--hs-line-strong)]',
              ]}
            >
              <strong class="font-display text-lg leading-none font-extrabold uppercase">
                {trainingIntensityLabel(option)}
              </strong>
              <span class="text-[0.6875rem] leading-snug">{trainingIntensityHint(option)}</span>
            </button>
          {/each}
        </div>
      </div>

      <Select
        label="Development focus player"
        value={devPlayerId}
        disabled={controller.busy}
        hint="Receives extra reps and progression priority during the season."
        onchange={(event) => editDevPlayer((event.currentTarget as HTMLSelectElement).value)}
      >
        <option value="">Balanced (no single focus)</option>
        {#each roster as player (player.playerId)}
          <option value={player.playerId}>
            {player.displayName} (Age {player.age} · {Math.round(
              player.summaryRatings.overallRating,
            )} OVR · Pot {Math.round(player.potentialOverall)})
          </option>
        {/each}
      </Select>
    </div>
  </Panel>

  <Panel as="section" padding="md" class="hs-glass hs-glass-rim grid content-start gap-4">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div>
        <p class="hs-kicker">Game plan</p>
        <h2 class="m-0 font-display text-2xl leading-none font-extrabold uppercase">
          Rotation &amp; minutes
        </h2>
        <p class="mt-1 mb-0 max-w-[58ch] text-xs leading-snug text-[var(--hs-muted)]">
          Choose your starting five first, then spread the 240-minute budget across starters and
          reserves. A reserve can play more minutes than a starter.
        </p>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <Button size="sm" tone="secondary" disabled={controller.busy} onclick={autoBalance}>
          <RefreshCw size={14} aria-hidden="true" /> Auto-balance
        </Button>
        <Button size="sm" tone="ghost" disabled={controller.busy} onclick={resetAuto}>
          <RotateCcw size={14} aria-hidden="true" /> Reset to auto
        </Button>
        {#if rotationDirty}
          <Button size="sm" tone="ghost" disabled={controller.busy} onclick={discardDraft}>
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

    <div class="flex flex-wrap items-center gap-2 text-xs text-[var(--hs-muted)]">
      <span
        class={[
          'inline-flex items-center gap-1.5 rounded-[0.2rem] border px-2 py-1 font-mono text-[0.625rem] font-bold tracking-[0.04em] uppercase',
          rotationDirty
            ? 'border-[rgb(255_218_70/0.45)] bg-[rgb(255_218_70/0.1)] text-[#ffda46]'
            : 'border-[var(--hs-line)] bg-[rgb(18_22_29/0.7)] text-[var(--hs-muted)]',
        ]}
        role="status"
      >
        {rotationDirty ? 'Unsaved changes' : 'Saved rotation'}
      </span>
      {#if savedNotice !== null}
        <span class="text-[var(--hs-good)]">{savedNotice}</span>
      {:else if !rotationDirty}
        <span>Changes apply from your next game.</span>
      {:else}
        <span>Auto-balance respects locked players and keeps the 240-minute total.</span>
      {/if}
    </div>

    {#if saveError !== null}
      <Alert tone="danger" title="Rotation not saved">{saveError}</Alert>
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

    <div class="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1fr)_21rem] xl:items-start">
      <div class="grid min-w-0 content-start gap-4">
        <HotSeatStartingFive
          {roster}
          startingFive={draft.startingFive}
          minutes={draft.minuteTargets}
          {injuredIds}
          disabled={controller.busy}
          onSwapSlot={editSlot}
        />
        <div class="border-t border-[var(--hs-line-soft)] pt-4">
          <HotSeatMinutesBoard
            {roster}
            startingFive={draft.startingFive}
            minuteTargets={draft.minuteTargets}
            lockedIds={draft.lockedIds}
            {injuredIds}
            disabled={controller.busy}
            onMinutes={editMinutes}
            onToggleLock={toggleLock}
          />
        </div>
      </div>
      <HotSeatRotationPreview projection={preview} />
    </div>
  </Panel>
</div>
