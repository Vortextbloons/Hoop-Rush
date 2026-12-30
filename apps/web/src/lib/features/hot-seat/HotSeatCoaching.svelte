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
  import { RefreshCw, RotateCcw, Save, Undo2 } from '@lucide/svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import Select from '#lib/components/ui/Select.svelte';
  import Tabs from '#lib/components/ui/Tabs.svelte';
  import { formatPositions } from '#lib/player-positions.js';
  import HotSeatMinutesBoard from './HotSeatMinutesBoard.svelte';
  import RatingRing from '#lib/components/basketball/RatingRing.svelte';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import HotSeatRotationPreview from './HotSeatRotationPreview.svelte';
  import HotSeatStartingFive from './HotSeatStartingFive.svelte';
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
  let lastEditedId: string | null = null;
  let intensity = $state<HotSeatTrainingIntensity>(
    untrack(() => run.coaching.trainingIntensity ?? 'standard'),
  );
  let devPlayerId = $state<string>(untrack(() => run.coaching.developmentPlayerId ?? ''));
  let trainingFocus = $state<string>(untrack(() => run.coaching.trainingFocus ?? ''));
  let offseasonProgram = $state<string>(untrack(() => run.coaching.offseasonProgram ?? ''));
  let announcement = $state('');
  let coachingTab = $state<'rotation' | 'methodology'>('rotation');
  let rotationError = $state<string | null>(null);
  let rotationNotice = $state<string | null>(null);
  let coachingError = $state<string | null>(null);
  let coachingNotice = $state<string | null>(null);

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
  const coachingTabOptions = $derived([
    {
      value: 'rotation' as const,
      label: 'Rotation & minutes',
      badge: rotationDirty ? 'Unsaved' : null,
    },
    {
      value: 'methodology' as const,
      label: 'Coaching methodology',
      badge: coachingDirty ? 'Unsaved' : null,
    },
  ]);

  function selectCoachingTab(next: 'rotation' | 'methodology'): void {
    coachingTab = next;
    announcement =
      next === 'rotation'
        ? 'Rotation and minutes tab selected.'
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

  <header class="min-w-0">
    <p class="hs-kicker">Team &amp; game plan</p>
    <h2 class="hs-title m-0 mt-0.5">Rotation &amp; development</h2>
    <p class="m-0 mt-1 max-w-prose text-sm text-[var(--hs-muted)]">
      Set the rotation the sim runs, then shape practice load and player development.
    </p>
  </header>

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
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p class="hs-kicker">Game plan</p>
            <h3 class="m-0 font-display text-2xl leading-none font-extrabold uppercase">
              Rotation &amp; minutes
            </h3>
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

        <div class="flex flex-wrap items-center gap-2 text-xs text-[var(--hs-muted)]">
          <span
            class={[
              'inline-flex items-center gap-1.5 rounded-[0.2rem] border px-2 py-1 font-mono text-[0.625rem] font-bold tracking-[0.04em] uppercase transition-colors duration-200',
              rotationDirty
                ? 'border-[rgb(255_218_70/0.45)] bg-[rgb(255_218_70/0.1)] text-[#ffda46]'
                : 'border-[var(--hs-line)] bg-[rgb(18_22_29/0.7)] text-[var(--hs-muted)]',
            ]}
            role="status"
          >
            {rotationDirty ? 'Unsaved changes' : 'Saved rotation'}
          </span>
          {#if rotationNotice !== null}
            <span class="text-[var(--hs-good)]">{rotationNotice}</span>
          {:else if !rotationDirty}
            <span>Changes apply from your next game.</span>
          {:else}
            <span>Auto-balance respects locked players and keeps the 240-minute total.</span>
          {/if}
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

        <div class="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1fr)_20.5rem] xl:items-start">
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
          <div class="min-w-0 xl:sticky xl:top-4">
            <HotSeatRotationPreview projection={preview} />
          </div>
        </div>
      </Panel>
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
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p class="hs-kicker">Practice &amp; development</p>
            <h3 class="m-0 font-display text-2xl leading-none font-extrabold uppercase">
              Practice &amp; development
            </h3>
            <p class="mt-1 mb-0 max-w-[58ch] text-xs leading-snug text-[var(--hs-muted)]">
              Set the team's weekly practice load and the player who receives extra development
              reps. Save the plan to apply it from your next game.
            </p>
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

        <div class="flex flex-wrap items-center gap-2 text-xs text-[var(--hs-muted)]">
          <span
            class={[
              'inline-flex items-center gap-1.5 rounded-[0.2rem] border px-2 py-1 font-mono text-[0.625rem] font-bold tracking-[0.04em] uppercase transition-colors duration-200',
              coachingDirty
                ? 'border-[rgb(255_218_70/0.45)] bg-[rgb(255_218_70/0.1)] text-[#ffda46]'
                : 'border-[var(--hs-line)] bg-[rgb(18_22_29/0.7)] text-[var(--hs-muted)]',
            ]}
            role="status"
          >
            {coachingDirty ? 'Unsaved changes' : 'Saved plan'}
          </span>
          {#if coachingNotice !== null}
            <span class="text-[var(--hs-good)]">{coachingNotice}</span>
          {:else if !coachingDirty}
            <span>Changes apply from your next game.</span>
          {:else}
            <span>Save to apply training intensity and development focus.</span>
          {/if}
        </div>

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

            <div class="grid gap-2 sm:grid-cols-3">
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
              </div>
            {:else}
              <div class="hs-dev-card" data-empty="true">
                <strong>Balanced development</strong>
                <span>
                  No single focus selected. Extra reps are spread across the roster's young players.
                </span>
              </div>
            {/if}
          </section>

          <section class="hs-coaching-block" aria-label="Training focus and offseason program">
            <div class="flex flex-wrap items-end justify-between gap-2">
              <div>
                <p class="hs-kicker">Skill plan</p>
                <h4 class="hs-coaching-block-title">Training focus &amp; summer program</h4>
              </div>
            </div>

            <Select
              label="Training focus"
              value={trainingFocus}
              disabled={controller.busy}
              hint="The skill family practice emphasizes all season. Heavy loads grow faster and wear harder; light loads recover."
              onchange={(event) =>
                editTrainingFocus((event.currentTarget as HTMLSelectElement).value)}
            >
              <option value="">Balanced (no single focus)</option>
              {#each ['shooting', 'defense', 'playmaking', 'rebounding', 'athleticism', 'iq'] as const as focus (focus)}
                <option value={focus}>{trainingFocusLabel(focus)}</option>
              {/each}
            </Select>
            {#if trainingFocus !== ''}
              <p class="hs-coaching-note">
                {trainingFocusHint(trainingFocus as HotSeatTrainingFocus)}
              </p>
            {/if}

            <Select
              label="Offseason program"
              value={offseasonProgram}
              disabled={controller.busy}
              hint="Applied during progression each offseason."
              onchange={(event) =>
                editOffseasonProgram((event.currentTarget as HTMLSelectElement).value)}
            >
              <option value="">No set program</option>
              {#each ['skills', 'strength', 'recovery', 'chemistry'] as const as program (program)}
                <option value={program}>{offseasonProgramLabel(program)}</option>
              {/each}
            </Select>
            {#if offseasonProgram !== ''}
              <p class="hs-coaching-note">
                {offseasonProgramHint(offseasonProgram as HotSeatOffseasonProgram)}
              </p>
            {/if}

            {#if devTension}
              <Alert tone="warning" title="Development minutes tension">
                Your development focus is projected for {devPreviewMinutes} minutes. Development reps
                only pay off at 10+ minutes — raise his rotation spot or pick a focus who plays.
              </Alert>
            {/if}
          </section>
        </div>
      </Panel>
    </div>
  {/if}
</div>

<style>
  .hs-coaching-tabs {
    border-bottom: 1px solid var(--hs-line-soft);
  }

  .hs-coaching-panel-rotation:focus-visible,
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

  @media (min-width: 1024px) {
    .hs-coaching-blocks {
      grid-template-columns: minmax(0, 1.18fr) minmax(17rem, 0.82fr);
    }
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
    .hs-intensity-card {
      min-height: 0;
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
  }
</style>
