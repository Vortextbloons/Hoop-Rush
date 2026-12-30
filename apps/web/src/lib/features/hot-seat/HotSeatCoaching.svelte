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
  import Tabs from '#lib/components/ui/Tabs.svelte';
  import { formatPositions } from '#lib/player-positions.js';
  import HotSeatMinutesBoard from './HotSeatMinutesBoard.svelte';
  import HotSeatOverallRing from './HotSeatOverallRing.svelte';
  import HotSeatPortrait from './HotSeatPortrait.svelte';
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

  type CoachingSection = 'rotation' | 'methodology';
  let section = $state<CoachingSection>('rotation');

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
  let rotationError = $state<string | null>(null);
  let rotationNotice = $state<string | null>(null);
  let coachingError = $state<string | null>(null);
  let coachingNotice = $state<string | null>(null);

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
  const devPlayer = $derived(
    devPlayerId === '' ? null : (roster.find((player) => player.playerId === devPlayerId) ?? null),
  );
  const sectionTabs = $derived([
    { value: 'rotation' as const, label: 'Rotation & minutes' },
    { value: 'methodology' as const, label: 'Coaching methodology' },
  ]);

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
    <p class="hs-kicker">Staff &amp; game plan</p>
    <h2 class="hs-title m-0 mt-0.5">Coaching</h2>
    <p class="m-0 mt-1 max-w-prose text-sm text-[var(--hs-muted)]">
      Set the rotation the sim runs, then shape practice load and player development.
    </p>
  </header>

  <div class="hs-coaching-tabs">
    <Tabs
      label="Coaching sections"
      value={section}
      onchange={(next) => (section = next)}
      variant="underline"
      fullWidth
      idPrefix="hs-coaching"
      options={sectionTabs}
    />
  </div>

  {#if section === 'rotation'}
    <div
      role="tabpanel"
      id="hs-coaching-panel-rotation"
      aria-labelledby="hs-coaching-tab-rotation"
      class="min-w-0"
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
      class="min-w-0"
    >
      <Panel as="section" padding="md" class="hs-glass hs-glass-rim grid content-start gap-4">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p class="hs-kicker">Practice &amp; development</p>
            <h3 class="m-0 font-display text-2xl leading-none font-extrabold uppercase">
              Coaching methodology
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
                    <HotSeatPortrait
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
                  <HotSeatOverallRing {overall} size="md" />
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
        </div>
      </Panel>
    </div>
  {/if}
</div>

<style>
  .hs-coaching-tabs {
    min-width: 0;
    max-width: 100%;
    border-bottom: 1px solid var(--hs-line-soft);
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
    .hs-coaching-tabs :global(.ui-tab) {
      padding-inline: 0.4rem;
      font-size: 0.8rem;
      letter-spacing: 0.01em;
    }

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
</style>
