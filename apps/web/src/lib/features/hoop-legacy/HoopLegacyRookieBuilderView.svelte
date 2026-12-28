<script lang="ts">
  import { ArrowLeft, ArrowRight, CircleAlert, RefreshCw, RotateCcw, Trophy } from '@lucide/svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Disclosure from '#lib/components/ui/Disclosure.svelte';
  import PageShell from '#lib/components/ui/PageShell.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import PortraitFace from '#lib/components/PortraitFace.svelte';
  import PortraitPicker from '#lib/components/basketball/PortraitPicker.svelte';
  import HoopLegacyCourtLines from './HoopLegacyCourtLines.svelte';
  import HoopLegacyOverallChip from './HoopLegacyOverallChip.svelte';
  import HoopLegacyPlaystyleControls from './HoopLegacyPlaystyleControls.svelte';
  import HoopLegacyRatingControl from './HoopLegacyRatingControl.svelte';
  import HoopLegacyScoutingPanel from './HoopLegacyScoutingPanel.svelte';
  import {
    HOOP_LEGACY_BUILDER_STAGES,
    hoopLegacyAssessmentAdjustmentLabel,
    hoopLegacyBlockingIssues,
    hoopLegacyBuilderStage,
    hoopLegacyDraftRangeLabel,
    hoopLegacyIssueForField,
    hoopLegacyNextBuilderStage,
    hoopLegacyPreviousBuilderStage,
    hoopLegacyStageIndex,
    type HoopLegacyAgentPriority,
    type HoopLegacyAssessmentChoiceView,
    type HoopLegacyAssessmentReadView,
    type HoopLegacyBuilderViewProps,
    type HoopLegacyCapBreakerSlotView,
    type HoopLegacyInterviewRole,
    type HoopLegacyMeasurementInputView,
    type HoopLegacyRatingKey,
    type HoopLegacyShowcaseChoice,
    type HoopLegacyWorkoutFocus,
  } from './hoop-legacy-builder-view.js';
  import './hoop-legacy-theme.css';

  let {
    stage,
    identity,
    portrait,
    portraitLibrary,
    body,
    budget,
    ratingGroups,
    scouting,
    validation,
    path = null,
    story = null,
    assessment = null,
    playstyle = null,
    entry = null,
    notice = null,
    tradeoff = null,
    busy = false,
    busyLabel = 'Saving your prospect…',
    error = null,
    leagueLabel = null,
    finalActionLabel = 'Enter the draft',
    manifest,
    onStageChange,
    onIdentityChange,
    onPositionChange,
    onSecondaryPositionChange,
    onMeasurementChange,
    onRatingChange,
    onPlaystyleChange,
    onPortraitSelect,
    onBackgroundChange,
    onStandoutToolChange,
    onCapBreakerChange,
    onStoryCapBreakerChange,
    onWorkoutFocusChange,
    onInterviewRoleChange,
    onAgentPriorityChange,
    onShowcaseChange,
    onShowcaseSkip,
    onResetStage,
    onResetBuild,
    onComplete,
    onRetry,
    onRetryScouting,
  }: HoopLegacyBuilderViewProps = $props();
  const stageView = $derived(hoopLegacyBuilderStage(stage));
  const stageIndex = $derived(hoopLegacyStageIndex(stage));
  const previousStage = $derived(hoopLegacyPreviousBuilderStage(stage));
  const nextStage = $derived(hoopLegacyNextBuilderStage(stage));
  const blockingIssues = $derived(hoopLegacyBlockingIssues(validation));
  const displayName = $derived(identity.displayName.trim() || 'Unnamed prospect');
  const primaryLabel = $derived(
    nextStage === null ? finalActionLabel : `Continue to ${nextStage.label}`,
  );
  const actionNote = $derived.by(() => {
    if (busy) return busyLabel;
    if (!validation.valid) {
      if (blockingIssues.length === 0) return 'Finish this stage before you continue.';
      return `${String(blockingIssues.length)} ${blockingIssues.length === 1 ? 'item needs' : 'items need'} attention before you continue.`;
    }
    if (stage === 'game') {
      return budget.unlimited
        ? `${String(budget.spent)} build points spent. No budget limit in The Lab.`
        : `${String(budget.remaining)} of ${String(budget.total)} build points remaining.`;
    }
    if (stage === 'future') {
      if (assessment !== null) {
        if (assessment.status === 'pending') return 'Reading the workout and interview…';
        if (assessment.status === 'unavailable') {
          return 'Enter the draft when ready; assessment results are unavailable.';
        }
        if (assessment.status === 'idle') {
          return 'Choose an agent priority, showcase, workout focus, and interview role, then enter the draft.';
        }
        return 'Assessment estimates are in. Enter the draft when ready.';
      }
      return 'Your draft estimates are set. Enter the draft when ready.';
    }
    return stageView.summary;
  });
  const actionDescription = $derived(
    !validation.valid && blockingIssues.length > 0
      ? 'hl-builder-issues hl-builder-action-note'
      : 'hl-builder-action-note',
  );
  const budgetProgress = $derived(
    budget.total === null || budget.total <= 0
      ? '0%'
      : `${String(Math.min(100, Math.max(0, (budget.spent / budget.total) * 100)))}%`,
  );
  const assessmentStatusLabel = $derived(
    assessment === null
      ? ''
      : (assessment.statusLabel ??
          (assessment.status === 'idle'
            ? 'Not run'
            : assessment.status === 'pending'
              ? 'Running'
              : assessment.status === 'complete'
                ? 'Complete'
                : 'Unavailable')),
  );
  const assessmentStatusTone = $derived.by((): 'neutral' | 'accent' | 'positive' | 'negative' => {
    if (assessment === null) return 'neutral';
    if (assessment.status === 'complete') return 'positive';
    if (assessment.status === 'pending') return 'accent';
    if (assessment.status === 'unavailable') return 'negative';
    return 'neutral';
  });
  const assessmentLocked = $derived(
    busy ||
      assessment?.status === 'pending' ||
      onWorkoutFocusChange === undefined ||
      onInterviewRoleChange === undefined,
  );
  const assessmentReads = $derived(
    assessment === null
      ? []
      : [
          assessment.workout == null ? null : { key: 'workout', read: assessment.workout },
          assessment.interview == null ? null : { key: 'interview', read: assessment.interview },
          assessment.showcase?.result == null
            ? null
            : { key: 'showcase', read: assessment.showcase.result },
        ].filter(
          (entry): entry is { key: string; read: HoopLegacyAssessmentReadView } => entry !== null,
        ),
  );
  /** Every attribute row, for the standout-tool and breaker pickers. */
  const ratingRows = $derived(ratingGroups.flatMap((group) => group.ratings));
  const pathAgeError = $derived(
    path === null
      ? null
      : identity.age < path.ageRange.min || identity.age > path.ageRange.max
        ? `Age ${String(identity.age)} is outside ${path.label}'s ${String(path.ageRange.min)} to ${String(path.ageRange.max)} window.`
        : null,
  );
  const capRangeLabel = $derived(
    budget.capRange.min === budget.capRange.max
      ? String(budget.capRange.min)
      : `${String(budget.capRange.min)}–${String(budget.capRange.max)}`,
  );
  const hasRatingCaps = $derived(ratingRows.some((row) => row.cap != null));
  const budgetLiveLabel = $derived(
    budget.unlimited
      ? `Build points spent ${String(budget.spent)}. No budget limit in The Lab.`
      : `${String(budget.remaining)} of ${String(budget.total)} build points remaining, ${String(budget.spent)} spent.`,
  );

  function ratingLabelOf(key: HoopLegacyRatingKey | null): string {
    return key === null ? 'Unassigned' : (ratingRows.find((row) => row.key === key)?.label ?? key);
  }

  function run(action: (() => void | Promise<void>) | undefined): void {
    if (action !== undefined) void action();
  }

  function goNext(): void {
    if (nextStage === null) {
      void onComplete();
      return;
    }
    onStageChange(nextStage.id);
  }

  function rangeFill(input: HoopLegacyMeasurementInputView): string {
    const span = input.max - input.min;
    const ratio = span <= 0 ? 0 : (input.value - input.min) / span;
    return `--ui-range-progress: ${String(Math.min(100, Math.max(0, ratio * 100)))}%`;
  }
</script>

{#snippet stageHead(titleId: string, description: string)}
  <div>
    <span class="hl-kick">Step {stageIndex + 1} of 4 · {stageView.summary}</span>
    <h2 id={titleId} class="hl-title hl-title--sm">{stageView.label}</h2>
    <p class="hl-copy">{description}</p>
  </div>
{/snippet}

{#snippet assessmentOptions(
  options: readonly HoopLegacyAssessmentChoiceView<string>[],
  selectedId: string | null,
  disabled: boolean,
  onSelect: (id: string) => void,
)}
  {#each options as option (option.id)}
    <button
      type="button"
      class="hl-press"
      aria-pressed={option.id === selectedId}
      {disabled}
      onclick={() => onSelect(option.id)}
    >
      <strong>{option.label}</strong>
      {#if option.note}
        <span class="hl-sub">{option.note}</span>
      {/if}
    </button>
  {/each}
{/snippet}

{#snippet breakerSlots(
  slots: readonly HoopLegacyCapBreakerSlotView[],
  ariaPrefix: string,
  disabled: boolean,
  showCurrent: boolean,
  onChange: (slotIndex: number, rating: HoopLegacyRatingKey | null) => void,
)}
  {#each slots as slot (slot.index)}
    <label class="hl-field">
      <span class="hl-field-label">Breaker {slot.index + 1}</span>
      <select
        class="hl-select"
        {disabled}
        aria-label={`${ariaPrefix} ${String(slot.index + 1)} attribute`}
        value={slot.rating ?? ''}
        onchange={(event) => {
          const value = event.currentTarget.value;
          onChange(slot.index, value === '' ? null : (value as HoopLegacyRatingKey));
        }}
      >
        <option value="">Unassigned</option>
        {#each ratingRows as row (row.key)}
          <option value={row.key}>{row.label}</option>
        {/each}
      </select>
      <span class="hl-muted text-sm">
        {#if slot.rating === null}
          No cap change
        {:else}
          {ratingLabelOf(slot.rating)} cap {slot.capLabel}{#if showCurrent && slot.currentLabel}
            · now {slot.currentLabel}
          {/if}
        {/if}
      </span>
    </label>
  {/each}
{/snippet}

{#snippet pathFacts(items: readonly { label: string; value: string }[])}
  <dl class="hl-facts">
    {#each items as item (item.label)}
      <div>
        <dt>{item.label}</dt>
        <dd>{item.value}</dd>
      </div>
    {/each}
  </dl>
{/snippet}

<div class="hl-world" aria-busy={busy ? 'true' : undefined}>
  <PageShell
    as="section"
    width="full"
    padding="lg"
    aria-label={`Hoop Legacy ${entry?.modeLabel ?? 'The Rise'} rookie builder`}
  >
    <header class="flex flex-wrap items-end justify-between gap-3">
      <div class="hl-masthead">
        <p class="hl-kick">MyCAREER / {entry?.modeLabel ?? 'The Rise'} Builder</p>
        <h1 class="hl-masthead-title">Build your prospect</h1>
        <p class="hl-masthead-desc">
          Four decisions take an unknown name to draft night. Every change is graded by live
          scouting.
        </p>
      </div>
      {#if leagueLabel}
        <Badge tone="accent">{leagueLabel}</Badge>
      {/if}
    </header>

    {#if entry}
      <section class="hl-card mt-4" aria-label="Career entry path">
        <div class="flex flex-wrap items-center gap-2">
          <span class="font-display text-lg font-extrabold uppercase">{entry.modeLabel}</span>
          <span
            data-classification={entry.classificationLabel === 'Custom league'
              ? 'custom'
              : 'standard'}
          >
            <Badge tone={entry.classificationLabel === 'Custom league' ? 'accent' : 'neutral'}>
              {entry.classificationLabel}
            </Badge>
          </span>
          <span class="hl-muted font-mono text-xs font-bold uppercase tracking-widest">
            {entry.budgetLabel}
          </span>
        </div>
        <p class="hl-copy">{entry.summary}</p>
        {#if entry.story}
          <div class="mt-3 border-t border-[var(--hl-line)] pt-3">
            <h2 class="font-display text-lg font-extrabold uppercase">{entry.story.title}</h2>
            <p class="hl-copy">{entry.story.circumstances}</p>
            {#if entry.story.objectives.length > 0}
              <ul class="hl-list mt-2" aria-label="Your objectives">
                {#each entry.story.objectives as objective (objective.id)}
                  <li class="hl-row">
                    <strong>{objective.label}</strong>
                    {#if objective.note}
                      <span class="hl-muted text-sm">{objective.note}</span>
                    {/if}
                  </li>
                {/each}
              </ul>
            {:else}
              <p class="hl-note">No optional objectives selected.</p>
            {/if}
          </div>
        {/if}
      </section>
    {/if}

    <nav class="mt-4" aria-label="Builder stages">
      <ol class="grid list-none grid-cols-2 gap-2 p-0 sm:grid-cols-4">
        {#each HOOP_LEGACY_BUILDER_STAGES as stageEntry, index (stageEntry.id)}
          <li>
            <button
              type="button"
              class="hl-stage-card"
              data-current={stageEntry.id === stage}
              data-done={stageIndex > index && stageEntry.id !== stage ? 'true' : undefined}
              aria-current={stageEntry.id === stage ? 'step' : undefined}
              disabled={busy}
              onclick={() => onStageChange(stageEntry.id)}
            >
              <span class="hl-stage-num" aria-hidden="true">{index + 1}</span>
              <span class="grid min-w-0">
                <span class="hl-stage-title">{stageEntry.label}</span>
                <span class="hl-stage-sub">{stageEntry.summary}</span>
              </span>
            </button>
          </li>
        {/each}
      </ol>
    </nav>

    <div class="mt-4 grid items-start gap-4 min-[1040px]:grid-cols-[minmax(0,1fr)_22rem]">
      <div class="grid min-w-0 gap-4">
        {#if error}
          <Alert tone="danger" title="Build could not be saved">
            {error.message}
            {#snippet actions()}
              {#if error.recoverable && onRetry}
                <Button tone="secondary" onclick={() => run(onRetry)}>
                  <RefreshCw size={15} aria-hidden="true" />
                  Try again
                </Button>
              {/if}
            {/snippet}
          </Alert>
        {/if}

        {#if stage === 'player'}
          {@const firstNameIssue = hoopLegacyIssueForField(validation, 'firstName')}
          {@const lastNameIssue = hoopLegacyIssueForField(validation, 'lastName')}
          {@const ageIssue = hoopLegacyIssueForField(validation, 'age')}
          <Panel as="section" padding="lg" class="hl-enter" aria-labelledby="hl-stage-player-title">
            {@render stageHead(
              'hl-stage-player-title',
              'This name follows you through the draft, your first season, and your career record.',
            )}

            <div class="mt-5 grid gap-4 sm:grid-cols-2">
              <label class="hl-field">
                <span class="hl-field-label">First name</span>
                <input
                  class="hl-in"
                  type="text"
                  autocomplete="given-name"
                  value={identity.firstName}
                  disabled={busy}
                  aria-invalid={firstNameIssue !== null ? 'true' : undefined}
                  aria-describedby={firstNameIssue !== null
                    ? 'hl-player-first-name-error'
                    : undefined}
                  oninput={(event) => onIdentityChange({ firstName: event.currentTarget.value })}
                />
                {#if firstNameIssue}
                  <span class="hl-field-err" id="hl-player-first-name-error"
                    >{firstNameIssue.message}</span
                  >
                {/if}
              </label>

              <label class="hl-field">
                <span class="hl-field-label">Last name</span>
                <input
                  class="hl-in"
                  type="text"
                  autocomplete="family-name"
                  value={identity.lastName}
                  disabled={busy}
                  aria-invalid={lastNameIssue !== null ? 'true' : undefined}
                  aria-describedby={lastNameIssue !== null
                    ? 'hl-player-last-name-error'
                    : undefined}
                  oninput={(event) => onIdentityChange({ lastName: event.currentTarget.value })}
                />
                {#if lastNameIssue}
                  <span class="hl-field-err" id="hl-player-last-name-error"
                    >{lastNameIssue.message}</span
                  >
                {/if}
              </label>

              <label class="hl-field sm:max-w-40">
                <span class="hl-field-label">Age</span>
                <input
                  class="hl-in"
                  type="number"
                  inputmode="numeric"
                  step="1"
                  min={path?.ageRange.min}
                  max={path?.ageRange.max}
                  value={identity.age}
                  disabled={busy}
                  aria-invalid={ageIssue !== null ? 'true' : undefined}
                  aria-describedby={ageIssue !== null ? 'hl-player-age-error' : undefined}
                  oninput={(event) => {
                    const age = event.currentTarget.valueAsNumber;
                    if (Number.isFinite(age)) onIdentityChange({ age });
                  }}
                />
                {#if ageIssue}
                  <span class="hl-field-err" id="hl-player-age-error">{ageIssue.message}</span>
                {/if}
              </label>
            </div>

            {#if path}
              <fieldset class="hl-fset mt-6">
                <legend class="hl-legend">Where you are coming from</legend>
                <p class="hl-copy">
                  Your background sets the ratings you start with and the cap each skill can grow
                  toward. Every point you spend above that starting profile comes out of the same
                  budget.
                </p>
                <div class="grid gap-2.5 md:grid-cols-2">
                  {#each path.options as option (option.id)}
                    <button
                      type="button"
                      class="hl-press"
                      data-width={option.note.length > 96 ? 'wide' : 'normal'}
                      aria-pressed={option.id === path.selectedId}
                      disabled={busy || !option.available}
                      onclick={() => onBackgroundChange?.(option.id)}
                    >
                      <span class="flex flex-wrap items-center gap-2">
                        <strong>{option.label}</strong>
                        {#if option.id === scouting.path?.backgroundId}
                          <span class="hl-est">{scouting.path.evidenceLabel}</span>
                        {/if}
                      </span>
                      <span class="hl-sub">{option.note}</span>
                      {#if option.noteLimit}
                        <span class="hl-muted text-sm">{option.noteLimit}</span>
                      {/if}
                    </button>
                  {/each}
                </div>
                <p class="hl-note" data-state={pathAgeError === null ? 'ok' : 'warn'}>
                  {path.ageNote}
                  {#if pathAgeError}
                    <span class="font-semibold text-[var(--hl-negative)]"> {pathAgeError}</span>
                  {/if}
                </p>
              </fieldset>
            {/if}

            <div class="mt-6">
              <PortraitPicker
                library={portraitLibrary}
                selectedId={portrait.id ?? null}
                {busy}
                onSelect={onPortraitSelect}
              />
            </div>

            <p class="hl-note">
              Scouts read the name, frame, position, and rating sheet together. No single rating
              decides a draft range.
            </p>
          </Panel>
        {:else if stage === 'body'}
          <Panel as="section" padding="lg" class="hl-enter" aria-labelledby="hl-stage-body-title">
            {@render stageHead(
              'hl-stage-body-title',
              'Choose the position you want scouts to evaluate and set the frame they will measure.',
            )}

            <fieldset class="hl-fset mt-5">
              <legend class="hl-legend">Primary position</legend>
              <div class="grid gap-2.5 grid-cols-2 sm:grid-cols-3 lg:grid-cols-5">
                {#each body.positions as position (position.id)}
                  <button
                    type="button"
                    class="hl-press"
                    aria-pressed={position.id === body.selectedPositionId}
                    disabled={busy || !position.available}
                    onclick={() => onPositionChange(position.id)}
                  >
                    <strong class="font-display text-lg uppercase">{position.label}</strong>
                    {#if position.note}
                      <span class="hl-sub">{position.note}</span>
                    {/if}
                  </button>
                {/each}
              </div>
            </fieldset>

            {#if body.secondaryPositions && body.secondaryPositions.length > 0}
              <fieldset class="hl-fset mt-5">
                <legend class="hl-legend">Secondary position (optional)</legend>
                <p class="hl-copy">
                  One more spot you can cover. It does not change your primary position, frame, or
                  caps, and a coach will only ask for it when the rotation has a real need there.
                </p>
                <label class="hl-field max-w-sm">
                  <span class="hl-field-label" id="hl-secondary-position-label"
                    >Secondary position</span
                  >
                  <select
                    id="hl-secondary-position"
                    class="hl-select"
                    aria-labelledby="hl-secondary-position-label"
                    disabled={busy || onSecondaryPositionChange === undefined}
                    value={body.selectedSecondaryPositionId ?? ''}
                    onchange={(event) => onSecondaryPositionChange?.(event.currentTarget.value)}
                  >
                    <option value="">Primary only</option>
                    {#each body.secondaryPositions as position (position.id)}
                      <option value={position.id}>{position.id} · {position.label}</option>
                    {/each}
                  </select>
                </label>
              </fieldset>
            {/if}

            <div class="mt-5 grid gap-4 sm:grid-cols-3">
              {#each body.measurements as measurement (measurement.id)}
                <div class="hl-card !p-3.5">
                  <div class="flex items-baseline justify-between gap-2">
                    <span class="hl-field-label">{measurement.label}</span>
                    <strong class="font-display text-lg">{measurement.valueLabel}</strong>
                  </div>
                  {#if measurement.input}
                    {@const input = measurement.input}
                    <input
                      class="ui-range mt-2 w-full"
                      type="range"
                      min={input.min}
                      max={input.max}
                      step={input.step}
                      value={input.value}
                      disabled={busy}
                      style={rangeFill(input)}
                      aria-label={`${measurement.label} for ${displayName}`}
                      aria-valuetext={measurement.valueLabel}
                      oninput={(event) =>
                        onMeasurementChange({
                          id: measurement.id,
                          value: event.currentTarget.valueAsNumber,
                        })}
                    />
                  {:else}
                    <p class="hl-note">Set by the build.</p>
                  {/if}
                </div>
              {/each}
            </div>

            {#if body.tradeoffNote}
              <p class="hl-note">{body.tradeoffNote}</p>
            {/if}

            {#if body.bodyTypeLabel}
              <p class="hl-note">Body type: {body.bodyTypeLabel}.</p>
            {/if}
          </Panel>
        {:else if stage === 'game'}
          <Panel as="section" padding="lg" class="hl-enter" aria-labelledby="hl-stage-game-title">
            {@render stageHead(
              'hl-stage-game-title',
              'Spend the build budget on the 18 ratings that shape your role. Live scouting updates beside the board.',
            )}

            <dl class="hl-stat-strip mt-5" aria-label="Attribute budget">
              <div>
                <dt class="hl-field-label">Remaining budget</dt>
                {#if budget.unlimited}
                  <dd class="mt-1 font-display text-2xl font-black text-[var(--hl-gold)]">
                    No limit <small class="hl-muted text-sm">Lab build</small>
                  </dd>
                {:else}
                  <dd class="mt-1 font-display text-2xl font-black text-[var(--hl-gold)]">
                    {budget.remaining} <small class="hl-muted text-sm">/ {budget.total} pts</small>
                  </dd>
                {/if}
              </div>
              <div>
                <dt class="hl-field-label">Total spent</dt>
                <dd class="mt-1 font-display text-2xl font-black">
                  {budget.spent} <small class="hl-muted text-sm">pts</small>
                </dd>
              </div>
              <div>
                <dt class="hl-field-label">
                  {budget.ratingCap === null ? 'Caps' : 'Attribute cap'}
                </dt>
                <dd class="mt-1 font-display text-2xl font-black">
                  {budget.ratingCap ?? capRangeLabel}<small class="hl-muted text-sm">
                    per rating</small
                  >
                </dd>
              </div>
              <div>
                <dt class="hl-field-label">Base range</dt>
                <dd class="mt-1 font-display text-2xl font-black">
                  {budget.ratingRange.min}–{budget.ratingRange.max}
                </dd>
              </div>
            </dl>
            {#if !budget.unlimited}
              <div class="hl-bar mt-3" aria-hidden="true">
                <span style:width={budgetProgress}></span>
              </div>
            {/if}
            <p class="hl-note">{budget.note}</p>

            {#if hasRatingCaps}
              <p class="hl-note flex flex-wrap gap-x-4" aria-label="Rating meter legend">
                <span class="inline-flex items-center gap-1.5">
                  <span
                    class="inline-block h-2 w-4 rounded-full bg-[var(--hl-blue)]"
                    aria-hidden="true"
                  ></span>
                  Blue bar is today's rating
                </span>
                <span class="inline-flex items-center gap-1.5">
                  <span class="inline-block h-3 w-0.5 bg-[var(--hl-gold)]" aria-hidden="true"
                  ></span>
                  Gold tick is the development cap
                </span>
                <span>"To cap" counts the points still available to grow.</span>
              </p>
            {/if}

            {#if notice}
              <p class="mt-3 font-semibold text-[var(--hl-gold)]" role="status">{notice}</p>
            {/if}

            {#if path && scouting.path}
              {@const pathSummary = scouting.path}
              <section class="hl-card mt-5" aria-labelledby="hl-path-title">
                <header class="hl-head gap-2">
                  <div>
                    <span class="hl-kick">Your path</span>
                    <h3 id="hl-path-title" class="hl-title hl-title--sm">{pathSummary.label}</h3>
                  </div>
                  <Badge tone="accent">{pathSummary.evidenceLabel}</Badge>
                </header>
                <p class="hl-copy">{pathSummary.readinessNote}</p>
                <div class="mt-3">
                  {@render pathFacts([
                    { label: 'Standout tool', value: pathSummary.standoutToolLabel },
                    { label: 'Most room to grow', value: pathSummary.growthFocusLabel },
                    { label: 'Age', value: String(identity.age) },
                  ])}
                </div>
                <p class="hl-note">{pathSummary.runwayNote}</p>

                {#if pathSummary.breakers.standoutOptions.length > 1}
                  <div class="mt-4 max-w-sm">
                    <label class="hl-field" for="hl-standout-tool">
                      <span class="hl-field-label">Skill to emphasize</span>
                    </label>
                    <select
                      id="hl-standout-tool"
                      class="hl-select"
                      disabled={busy || onStandoutToolChange === undefined}
                      value={pathSummary.standoutTool}
                      onchange={(event) => {
                        onStandoutToolChange?.(
                          (event.currentTarget.value as HoopLegacyRatingKey) || null,
                        );
                      }}
                    >
                      {#each pathSummary.breakers.standoutOptions as key (key)}
                        <option value={key}>
                          {ratingRows.find((row) => row.key === key)?.label ?? key}
                        </option>
                      {/each}
                    </select>
                    <p class="hl-note">
                      Scouts lean on this tool when they project your role. It does not spend
                      budget.
                    </p>
                  </div>
                {/if}

                <fieldset class="hl-fset mt-4">
                  <legend class="hl-legend">
                    {`Cap breakers · ${String(pathSummary.breakers.remaining)} of ${String(pathSummary.breakers.total)} unspent`}
                  </legend>
                  <p class="hl-copy">
                    Each breaker adds one point to one skill's cap. Your current ratings stay where
                    they are, so the point shows up as room to grow — not as a rating you already
                    have. Two or three breakers can stack on the same skill.
                  </p>
                  <div class="grid gap-3 sm:grid-cols-3">
                    {@render breakerSlots(
                      pathSummary.breakers.slots,
                      'Cap breaker',
                      busy || onCapBreakerChange === undefined,
                      false,
                      (slotIndex, rating) => onCapBreakerChange?.(slotIndex, rating),
                    )}
                  </div>
                </fieldset>
              </section>
            {/if}

            {#if story}
              <section class="hl-card mt-4" aria-labelledby="hl-story-caps-title">
                <header class="hl-head gap-2">
                  <div>
                    <span class="hl-kick">Your origin story</span>
                    <h3 id="hl-story-caps-title" class="hl-title hl-title--sm">
                      Starting cap breakers
                    </h3>
                  </div>
                  <Badge tone="accent">Standard story</Badge>
                </header>
                <div class="mt-3">
                  {@render pathFacts([
                    ...(story.standoutToolLabel
                      ? [{ label: 'Story standout', value: story.standoutToolLabel }]
                      : []),
                    {
                      label: 'Development caps',
                      value: `${story.capRange.min}–${story.capRange.max}`,
                    },
                    { label: 'Current OVR', value: String(identity.overall ?? '—') },
                  ])}
                </div>
                <p class="hl-note">{story.note}</p>

                <fieldset class="hl-fset mt-3">
                  <legend class="hl-legend">
                    {`Cap breakers · ${String(story.breakers.remaining)} of ${String(story.breakers.total)} unspent`}
                  </legend>
                  <div class="grid gap-3 sm:grid-cols-3">
                    {@render breakerSlots(
                      story.breakers.slots,
                      'Story cap breaker',
                      busy || onStoryCapBreakerChange === undefined,
                      true,
                      (slotIndex, rating) => onStoryCapBreakerChange?.(slotIndex, rating),
                    )}
                  </div>
                </fieldset>
              </section>
            {/if}

            <div class="mt-5 grid gap-5">
              {#if ratingGroups.length > 1}
                <nav class="hl-attrs-nav" aria-label="Attribute categories">
                  {#each ratingGroups as group (group.id)}
                    <a href={`#hl-rating-group-${group.id}`}>{group.label}</a>
                  {/each}
                </nav>
              {/if}
              {#each ratingGroups as group (group.id)}
                <section
                  id={`hl-rating-group-${group.id}`}
                  class="hl-anchor"
                  aria-labelledby={`hl-rating-group-${group.id}-title`}
                >
                  <header class="hl-head gap-2">
                    <h3 id={`hl-rating-group-${group.id}-title`} class="hl-title hl-title--sm">
                      {group.label}
                    </h3>
                    <span class="hl-muted font-mono text-sm font-bold">
                      {group.spent}
                      {#if group.cap != null}
                        / {group.cap}
                      {/if}
                      pts
                    </span>
                  </header>
                  {#if group.cap != null && group.cap > 0}
                    <div class="hl-bar mt-2" aria-hidden="true">
                      <span
                        style:width={`${String(Math.min(100, Math.max(0, (group.spent / group.cap) * 100)))}%`}
                      ></span>
                    </div>
                  {/if}
                  {#if group.readiness != null}
                    <div class="mt-2 flex items-center gap-2">
                      <span class="hl-field-label">Readiness</span>
                      <span class="hl-bar hl-bar--blue min-w-0 flex-1" aria-hidden="true">
                        <span style:width={`${String(group.readiness)}%`}></span>
                      </span>
                      <span class="font-mono text-sm font-bold">{group.readiness}%</span>
                    </div>
                  {/if}
                  <div class="mt-1">
                    {#each group.ratings as rating (rating.key)}
                      <HoopLegacyRatingControl
                        {rating}
                        athleteName={displayName}
                        disabled={busy}
                        onchange={onRatingChange}
                      />
                    {/each}
                  </div>
                </section>
              {/each}
            </div>

            {#if playstyle !== null}
              <section class="mt-5" aria-labelledby="hl-playstyle-title">
                <div class="hl-head gap-2">
                  <div>
                    <span class="hl-kick">Play style</span>
                    <h3 id="hl-playstyle-title" class="hl-title hl-title--sm">
                      How you play the game
                    </h3>
                  </div>
                  <Badge tone="accent">Free · no budget</Badge>
                </div>
                <p class="hl-copy">{playstyle.note}</p>
                <div class="mt-3">
                  <HoopLegacyPlaystyleControls
                    controls={playstyle.controls}
                    idPrefix="hl-builder-playstyle"
                    disabled={busy || onPlaystyleChange === undefined}
                    onchange={(key, value) => onPlaystyleChange?.({ key, value })}
                    onclear={(key) => onPlaystyleChange?.({ key, value: null })}
                  />
                </div>
              </section>
            {/if}

            {#if tradeoff}
              <Alert tone="warning" title={tradeoff.title} class="mt-4">
                {#snippet icon()}
                  <CircleAlert size={20} aria-hidden="true" />
                {/snippet}
                {tradeoff.message}
              </Alert>
            {/if}
          </Panel>
        {:else}
          <Panel as="section" padding="lg" class="hl-enter" aria-labelledby="hl-stage-future-title">
            {@render stageHead(
              'hl-stage-future-title',
              assessment
                ? 'Set your agent priority, pick or skip the path showcase, then grade a workout and make your case for a role. Your choices change which teams take a close look; your ratings stay the same.'
                : 'Your build is on the board. Draft range and potential are estimates; team needs and the order decide the rest.',
            )}

            {#if assessment}
              <section
                class="mt-5"
                aria-labelledby="hl-stage-assessment-title"
                aria-busy={assessment.status === 'pending' ? 'true' : undefined}
              >
                <header class="hl-head gap-2">
                  <div>
                    <span class="hl-kick">Pre-draft assessment</span>
                    <h3 id="hl-stage-assessment-title" class="hl-title hl-title--sm">
                      Combine, workout, and interview
                    </h3>
                  </div>
                  <Badge tone={assessmentStatusTone}>{assessmentStatusLabel}</Badge>
                </header>

                <p class="hl-copy">
                  Your choices change how teams read the same build. They do not change your
                  ratings, and every projection here is an estimate.
                </p>

                {#if assessment.status === 'pending'}
                  <p class="hl-note" role="status">
                    {assessment.message ?? 'Running the combine, workout, and interview…'}
                  </p>
                {:else if assessment.status === 'unavailable'}
                  <Alert tone="warning" title="Assessment unavailable">
                    {assessment.message ?? 'The workout and interview results could not be read.'}
                  </Alert>
                {:else if assessment.message}
                  <p class="hl-note">{assessment.message}</p>
                {/if}

                <div class="mt-4 grid gap-5">
                  {#if assessment.agentPriority}
                    <fieldset class="hl-fset">
                      <legend class="hl-legend">Agent priority</legend>
                      <div class="grid gap-2.5 sm:grid-cols-3">
                        {@render assessmentOptions(
                          assessment.agentPriority.options,
                          assessment.agentPriority.selected,
                          assessmentLocked || onAgentPriorityChange === undefined,
                          (id) => onAgentPriorityChange?.(id as HoopLegacyAgentPriority),
                        )}
                      </div>
                      {#if assessment.agentPriority.note}
                        <p class="hl-note">{assessment.agentPriority.note}</p>
                      {/if}
                    </fieldset>
                  {/if}

                  {#if assessment.showcase}
                    <fieldset class="hl-fset">
                      <legend class="hl-legend">{assessment.showcase.scenarioLabel}</legend>
                      <p class="hl-copy">{assessment.showcase.scenarioNote}</p>
                      <div class="grid gap-2.5 sm:grid-cols-3">
                        {@render assessmentOptions(
                          assessment.showcase.options,
                          assessment.showcase.selectedId,
                          assessmentLocked || onShowcaseChange === undefined,
                          (id) => onShowcaseChange?.(id as HoopLegacyShowcaseChoice),
                        )}
                      </div>
                      <button
                        type="button"
                        class="hl-press"
                        aria-pressed={assessment.showcase.skipped}
                        disabled={assessmentLocked || onShowcaseSkip === undefined}
                        onclick={() => onShowcaseSkip?.()}
                      >
                        <strong>Skip the showcase</strong>
                        <span class="hl-sub"
                          >Use the sensible {assessment.showcase.defaultLabel} default for this position.</span
                        >
                      </button>
                    </fieldset>
                  {/if}

                  <fieldset class="hl-fset">
                    <legend class="hl-legend">Workout focus</legend>
                    <div class="grid gap-2.5 sm:grid-cols-3">
                      {@render assessmentOptions(
                        assessment.workoutFocus.options,
                        assessment.workoutFocus.selected,
                        assessmentLocked,
                        (id) => onWorkoutFocusChange?.(id as HoopLegacyWorkoutFocus),
                      )}
                    </div>
                  </fieldset>

                  <fieldset class="hl-fset">
                    <legend class="hl-legend">Interview role</legend>
                    {#if assessment.interviewRole.prompt}
                      <p class="hl-copy">{assessment.interviewRole.prompt}</p>
                    {/if}
                    <div class="grid gap-2.5 sm:grid-cols-3">
                      {@render assessmentOptions(
                        assessment.interviewRole.options,
                        assessment.interviewRole.selected,
                        assessmentLocked,
                        (id) => onInterviewRoleChange?.(id as HoopLegacyInterviewRole),
                      )}
                    </div>
                  </fieldset>
                </div>

                {#if assessmentReads.length > 0}
                  <div class="mt-5 grid gap-3 md:grid-cols-3">
                    {#each assessmentReads as entry (entry.key)}
                      {@const read = entry.read}
                      <article class="hl-card" aria-label={read.label}>
                        <div class="hl-head gap-2">
                          <span class="hl-kick">{read.label}</span>
                          <span class="hl-est">Estimate</span>
                        </div>
                        <strong class="mt-1 block font-display text-xl font-black"
                          >{read.valueLabel}</strong
                        >
                        {#if read.note}
                          <p class="hl-note">{read.note}</p>
                        {/if}
                        {#if read.metrics.length > 0}
                          <dl class="hl-facts hl-facts--rows mt-2">
                            {#each read.metrics as metric (metric.id)}
                              <div>
                                <dt>{metric.label}</dt>
                                <dd>{metric.valueLabel}</dd>
                              </div>
                            {/each}
                          </dl>
                        {/if}
                      </article>
                    {/each}
                  </div>
                {/if}

                {#if assessment.scouting}
                  <div class="hl-card mt-4 flex flex-wrap items-center gap-4">
                    <div class="min-w-0 flex-1">
                      <span class="hl-kick">Scouting update · Estimate</span>
                      <p class="mt-1">
                        {assessment.scouting.label ??
                          'How the assessment moved the league-wide read.'}
                      </p>
                      {#if assessment.scouting.note}
                        <p class="hl-note">{assessment.scouting.note}</p>
                      {/if}
                    </div>
                    <div class="grid justify-items-center">
                      <strong class="font-display text-3xl font-black text-[var(--hl-gold)]"
                        >{hoopLegacyAssessmentAdjustmentLabel(
                          assessment.scouting.scoutingAdjustment,
                        )}</strong
                      >
                      <span class="hl-muted text-xs">board points</span>
                    </div>
                    {#if assessment.scouting.draftRange}
                      <div class="grid justify-items-center gap-0.5">
                        <span class="hl-field-label">Updated projection</span>
                        <strong class="font-display text-xl"
                          >{hoopLegacyDraftRangeLabel(assessment.scouting.draftRange)}</strong
                        >
                        <span class="hl-est">Estimate</span>
                      </div>
                    {/if}
                  </div>
                {/if}

                {#if assessment.teamFits && assessment.teamFits.length > 0}
                  <section class="mt-5" aria-labelledby="hl-assessment-fits-title">
                    <header class="hl-head gap-2">
                      <h4 id="hl-assessment-fits-title" class="hl-title hl-title--sm">Team fit</h4>
                      <span class="hl-est">Estimate</span>
                    </header>
                    <ul class="hl-list mt-2">
                      {#each assessment.teamFits as fit (fit.franchiseId)}
                        <li
                          class="hl-row"
                          class:border-l-2={fit.closeLook}
                          class:border-[var(--hl-gold)]={fit.closeLook}
                          class:pl-3={fit.closeLook}
                        >
                          <span class="grid min-w-0 flex-1 gap-0.5">
                            <strong>
                              {fit.teamLabel}
                              {#if fit.abbreviation}
                                <span class="hl-muted font-mono text-xs">{fit.abbreviation}</span>
                              {/if}
                              {#if fit.closeLook}
                                <span class="hl-est ml-1">Close look</span>
                              {/if}
                            </strong>
                            {#if fit.reason}
                              <span class="hl-muted text-sm">{fit.reason}</span>
                            {/if}
                          </span>
                          <span class="hl-muted flex flex-wrap gap-x-3 text-sm">
                            <span
                              >Need <strong class="text-[var(--hl-paper)]">{fit.roleNeed}</strong
                              ></span
                            >
                            <span
                              >Fit <strong class="text-[var(--hl-paper)]">{fit.roleFit}</strong
                              ></span
                            >
                            {#if fit.priorityFit !== null && fit.priorityFit !== undefined}
                              <span
                                >Priority <strong class="text-[var(--hl-paper)]"
                                  >{fit.priorityFit}</strong
                                ></span
                              >
                            {/if}
                            <span
                              >Board
                              <strong class="text-[var(--hl-gold)]"
                                >{hoopLegacyAssessmentAdjustmentLabel(fit.draftAdjustment)}</strong
                              ></span
                            >
                          </span>
                        </li>
                      {/each}
                    </ul>
                  </section>
                {/if}

                {#if assessment.updatedLabel}
                  <p class="hl-note">{assessment.updatedLabel}</p>
                {/if}
              </section>

              <p class="hl-note">
                Draft night still follows team needs, readiness, and the order. Your range and team
                fit are estimates, not a promise.
              </p>
            {:else}
              <ol class="mt-5 grid list-none gap-3 p-0 sm:grid-cols-3">
                <li class="hl-card">
                  <span class="font-display text-2xl font-black text-[var(--hl-gold)]">01</span>
                  <h3 class="mt-1 font-display text-lg font-extrabold uppercase">
                    Scouts finalize the range
                  </h3>
                  <p class="hl-note">Potential and draft projection stay labelled as estimates.</p>
                </li>
                <li class="hl-card">
                  <span class="font-display text-2xl font-black text-[var(--hl-gold)]">02</span>
                  <h3 class="mt-1 font-display text-lg font-extrabold uppercase">
                    The commissioner calls the picks
                  </h3>
                  <p class="hl-note">Your frame, ratings, and scouting report go on the board.</p>
                </li>
                <li class="hl-card">
                  <span class="font-display text-2xl font-black text-[var(--hl-gold)]">03</span>
                  <h3 class="mt-1 font-display text-lg font-extrabold uppercase">
                    Sign if your name waits
                  </h3>
                  <p class="hl-note">Undrafted players can still sign and earn a role.</p>
                </li>
              </ol>
            {/if}

            <dl class="mt-5 grid grid-cols-3 gap-3">
              <div class="hl-card !p-3.5">
                <dt class="hl-field-label">Build identity</dt>
                <dd class="mt-1 font-display text-lg font-extrabold uppercase">
                  {identity.archetypeLabel ?? 'Unclassified'}
                </dd>
              </div>
              <div class="hl-card !p-3.5">
                <dt class="hl-field-label">Position</dt>
                <dd class="mt-1 font-display text-lg font-extrabold uppercase">
                  {identity.positionLabel ?? 'Not set'}
                </dd>
              </div>
              <div class="hl-card !p-3.5">
                <dt class="hl-field-label">Overall</dt>
                <dd class="mt-1 font-display text-lg font-extrabold uppercase">
                  {identity.overall ?? '—'}
                </dd>
              </div>
            </dl>
          </Panel>
        {/if}

        {#if validation.issues.length > 0}
          <Alert
            tone={validation.valid ? 'info' : 'warning'}
            title={validation.valid ? 'Build notes' : 'Finish these before continuing'}
          >
            <ul class="hl-list" id="hl-builder-issues">
              {#each validation.issues as issue (issue.id)}
                <li class="hl-row" data-blocking={issue.blocking}>
                  <span class="hl-est" data-blocking={issue.blocking}
                    >{issue.blocking ? 'Blocks progress' : 'Note'}</span
                  >
                  <span>{issue.message}</span>
                </li>
              {/each}
            </ul>
          </Alert>
        {/if}

        <Disclosure summary="Advanced build controls" meta="Reset scope">
          <div class="grid gap-4 sm:grid-cols-2">
            <div class="hl-card">
              <h3 class="font-display text-lg font-extrabold uppercase">Reset {stageView.label}</h3>
              <p class="hl-copy">
                Clears only the changes in this stage. The other three stages stay as they are.
              </p>
              <div class="hl-actions">
                <Button tone="secondary" disabled={busy} onclick={() => run(onResetStage)}>
                  <RotateCcw size={15} aria-hidden="true" />
                  Reset this stage
                </Button>
              </div>
            </div>
            <div class="hl-card">
              <h3 class="font-display text-lg font-extrabold uppercase">Reset entire build</h3>
              <p class="hl-copy">Clears all four stages and returns to the start of the builder.</p>
              <div class="hl-actions">
                <Button tone="danger" disabled={busy} onclick={() => run(onResetBuild)}>
                  <RotateCcw size={15} aria-hidden="true" />
                  Reset entire build
                </Button>
              </div>
            </div>
          </div>
        </Disclosure>
      </div>

      <aside
        aria-label="Player summary and scouting"
        class="grid min-w-0 content-start gap-4 min-[1040px]:sticky min-[1040px]:top-4 min-[1040px]:max-h-[calc(100svh-5.5rem)] min-[1040px]:overflow-y-auto"
      >
        <div class="hl-visual relative aspect-[5/4]">
          <span class="hl-visual-court"><HoopLegacyCourtLines /></span>
          {#if portrait.id}
            <PortraitFace
              portraitId={portrait.id}
              size="fill"
              class="absolute inset-0 h-full w-full"
              enhance
              fallbackInitials={portrait.initials || '—'}
            />
          {:else}
            <div class="hl-visual-fb" aria-hidden="true">
              <strong>{portrait.initials || '—'}</strong>
              <span>Prospect</span>
            </div>
          {/if}
          <HoopLegacyOverallChip overall={identity.overall ?? '—'} variant="athlete" />
          {#if portrait.jerseyNumber}
            <span class="hl-visual-jersey">#{portrait.jerseyNumber}</span>
          {/if}
        </div>

        <div class="grid gap-1.5 px-1">
          <span class="hl-kick">{identity.positionLabel ?? 'Position open'}</span>
          <h2 class="hl-title hl-title--sm" style="margin-top:0">{displayName}</h2>
          <p class="hl-muted text-sm">
            <span>{identity.age > 0 ? `Age ${String(identity.age)}` : 'Age not set'}</span>
            {#if body.bodyTypeLabel}
              <span> · {body.bodyTypeLabel}</span>
            {/if}
          </p>
          {#if identity.archetypeLabel}
            <div><Badge tone="primary">{identity.archetypeLabel}</Badge></div>
          {/if}
          {#if identity.badgeLabel}
            <span class="hl-est">{identity.badgeLabel}</span>
          {/if}
        </div>

        <dl class="hl-facts hl-facts--rows px-1">
          {#each body.measurements as measurement (measurement.id)}
            <div>
              <dt>{measurement.label}</dt>
              <dd>{measurement.valueLabel}</dd>
            </div>
          {/each}
        </dl>

        <HoopLegacyScoutingPanel {scouting} {manifest} onRetry={onRetryScouting} />
      </aside>
    </div>

    <div
      class="mt-4 flex flex-wrap items-center gap-3 border border-[var(--hl-line-strong)] border-t-2 border-t-[var(--hl-gold)] bg-[#080c13]/95 p-3 shadow-2xl backdrop-blur-md sticky bottom-3 z-20"
      style="border-radius: var(--hl-radius)"
    >
      <div class="grid min-w-0 flex-1 gap-0.5">
        <span class="hl-kick">{stageView.label}</span>
        <strong class="truncate font-display text-lg uppercase leading-none">{displayName}</strong>
        <span
          class="hl-builder-action-note hl-note"
          style="margin-top:0.15rem"
          id="hl-builder-action-note"
          role="status"
          aria-live="polite"
        >
          {actionNote}
        </span>
      </div>

      {#if stage === 'game'}
        <div class="flex items-center gap-3" role="group" aria-label={budgetLiveLabel}>
          <span class="grid">
            {#if budget.unlimited}
              <strong class="font-display text-lg leading-none">No limit</strong>
              <span class="hl-muted text-xs">Lab · {budget.spent} spent</span>
            {:else}
              <strong class="font-display text-lg leading-none"
                >{budget.remaining}<small class="hl-muted text-xs"> pts left</small></strong
              >
              <span class="hl-muted text-xs">{budget.spent} of {budget.total} spent</span>
            {/if}
          </span>
          {#if !budget.unlimited}
            <span class="hl-bar w-24" aria-hidden="true">
              <span style:width={budgetProgress}></span>
            </span>
          {/if}
          {#if identity.overall != null}
            <HoopLegacyOverallChip
              overall={identity.overall}
              variant="action"
              ariaLabel={`Overall ${String(identity.overall)}`}
            />
          {/if}
        </div>
      {/if}

      <div class="hl-actions" style="margin-top:0">
        {#if previousStage}
          <Button
            tone="secondary"
            disabled={busy}
            aria-label={`Back to ${previousStage.label}`}
            onclick={() => onStageChange(previousStage.id)}
          >
            <ArrowLeft size={16} aria-hidden="true" />
            Back
          </Button>
        {/if}
        <Button
          tone="primary"
          loading={busy}
          disabled={busy || !validation.valid}
          aria-describedby={actionDescription}
          onclick={goNext}
        >
          {busy ? busyLabel : primaryLabel}
          {#if nextStage === null}
            <Trophy size={16} aria-hidden="true" />
          {:else}
            <ArrowRight size={16} aria-hidden="true" />
          {/if}
        </Button>
      </div>
    </div>
  </PageShell>
</div>
