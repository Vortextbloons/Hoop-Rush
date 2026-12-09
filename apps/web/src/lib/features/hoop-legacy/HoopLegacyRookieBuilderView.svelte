<script lang="ts">
  import { ArrowLeft, ArrowRight, CircleAlert, RefreshCw, RotateCcw, Trophy } from '@lucide/svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Disclosure from '#lib/components/ui/Disclosure.svelte';
  import PageHeader from '#lib/components/ui/PageHeader.svelte';
  import PageShell from '#lib/components/ui/PageShell.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import PortraitFace from '#lib/components/PortraitFace.svelte';
  import PortraitPicker from '#lib/components/basketball/PortraitPicker.svelte';
  import HoopLegacyCourtLines from './HoopLegacyCourtLines.svelte';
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
    type HoopLegacyAssessmentReadView,
    type HoopLegacyBuilderViewProps,
    type HoopLegacyMeasurementInputView,
    type HoopLegacyRatingKey,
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

<div class="hl-world hl-builder-world" aria-busy={busy ? 'true' : undefined}>
  <PageShell
    as="section"
    width="full"
    padding="lg"
    aria-label={`Hoop Legacy ${entry?.modeLabel ?? 'The Rise'} rookie builder`}
  >
    <PageHeader
      eyebrow={`Hoop Legacy · ${entry?.modeLabel ?? 'The Rise'}`}
      title="Build your prospect"
      description="Four decisions take an unknown name to draft night. Every change is graded by live scouting."
    >
      {#snippet actions()}
        {#if leagueLabel}
          <Badge tone="accent">{leagueLabel}</Badge>
        {/if}
      {/snippet}
    </PageHeader>

    {#if entry}
      <section class="hl-entry" aria-label="Career entry path">
        <div class="hl-entry-head">
          <span class="hl-entry-mode">{entry.modeLabel}</span>
          <span
            class="hl-entry-classification"
            data-classification={entry.classificationLabel === 'Custom league'
              ? 'custom'
              : 'standard'}
          >
            {entry.classificationLabel}
          </span>
          <span class="hl-entry-budget">{entry.budgetLabel}</span>
        </div>
        <p class="hl-entry-summary">{entry.summary}</p>
        {#if entry.story}
          <div class="hl-entry-story">
            <h2>{entry.story.title}</h2>
            <p>{entry.story.circumstances}</p>
            {#if entry.story.objectives.length > 0}
              <ul aria-label="Your objectives">
                {#each entry.story.objectives as objective (objective.id)}
                  <li>
                    <strong>{objective.label}</strong>
                    {#if objective.note}
                      <span>{objective.note}</span>
                    {/if}
                  </li>
                {/each}
              </ul>
            {:else}
              <p class="hl-entry-objectives-empty">No optional objectives selected.</p>
            {/if}
          </div>
        {/if}
      </section>
    {/if}

    <nav class="hl-stepper" aria-label="Builder stages">
      <ol>
        {#each HOOP_LEGACY_BUILDER_STAGES as entry, index (entry.id)}
          <li>
            <button
              type="button"
              class="hl-step"
              data-current={entry.id === stage}
              aria-current={entry.id === stage ? 'step' : undefined}
              disabled={busy}
              onclick={() => onStageChange(entry.id)}
            >
              <span class="hl-step-number">{index + 1}</span>
              <span class="hl-step-copy">
                <span class="hl-step-label">{entry.label}</span>
                <span class="hl-step-summary">{entry.summary}</span>
              </span>
            </button>
          </li>
        {/each}
      </ol>
    </nav>

    <div class="hl-builder-grid">
      <div class="hl-editor">
        {#if error}
          <Alert tone="danger" title="Build could not be saved" class="hl-builder-error">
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
          <Panel
            as="section"
            padding="lg"
            class="hl-stage-card"
            aria-labelledby="hl-stage-player-title"
          >
            <div class="hl-stage-head">
              <span class="hl-kicker">Step {stageIndex + 1} of 4 · {stageView.summary}</span>
              <h2 id="hl-stage-player-title">{stageView.label}</h2>
              <p>
                This name follows you through the draft, your first season, and your career record.
              </p>
            </div>

            <div class="hl-form-grid">
              <label class="hl-field">
                <span class="hl-field-label">First name</span>
                <input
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
                  <span class="hl-field-error" id="hl-player-first-name-error"
                    >{firstNameIssue.message}</span
                  >
                {/if}
              </label>

              <label class="hl-field">
                <span class="hl-field-label">Last name</span>
                <input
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
                  <span class="hl-field-error" id="hl-player-last-name-error"
                    >{lastNameIssue.message}</span
                  >
                {/if}
              </label>

              <label class="hl-field hl-field--short">
                <span class="hl-field-label">Age</span>
                <input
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
                  <span class="hl-field-error" id="hl-player-age-error">{ageIssue.message}</span>
                {/if}
              </label>
            </div>

            {#if path}
              <fieldset class="hl-fieldset hl-path-chooser">
                <legend class="hl-fieldset-title">Where you are coming from</legend>
                <p class="hl-path-intro">
                  Your background sets the ratings you start with and the cap each skill can grow
                  toward. Every point you spend above that starting profile comes out of the same
                  budget.
                </p>
                <div class="hl-path-grid">
                  {#each path.options as option (option.id)}
                    <button
                      type="button"
                      class="hl-path-option"
                      data-width={option.note.length > 96 ? 'wide' : 'normal'}
                      aria-pressed={option.id === path.selectedId}
                      disabled={busy || !option.available}
                      onclick={() => onBackgroundChange?.(option.id)}
                    >
                      <span class="hl-path-option-head">
                        <span class="hl-path-option-label">{option.label}</span>
                        {#if option.id === scouting.path?.backgroundId}
                          <span class="hl-path-option-tag">
                            {scouting.path.evidenceLabel}
                          </span>
                        {/if}
                      </span>
                      <span class="hl-path-option-note">{option.note}</span>
                      {#if option.noteLimit}
                        <span class="hl-path-option-limit">{option.noteLimit}</span>
                      {/if}
                    </button>
                  {/each}
                </div>
                <p class="hl-path-age-note" data-state={pathAgeError === null ? 'ok' : 'warn'}>
                  {path.ageNote}
                  {#if pathAgeError}
                    <span class="hl-path-age-warning">{pathAgeError}</span>
                  {/if}
                </p>
              </fieldset>
            {/if}

            <div class="hl-picker-block">
              <PortraitPicker
                library={portraitLibrary}
                selectedId={portrait.id ?? null}
                {busy}
                onSelect={onPortraitSelect}
              />
            </div>

            <p class="hl-stage-note">
              Scouts read the name, frame, position, and rating sheet together. No single rating
              decides a draft range.
            </p>
          </Panel>
        {:else if stage === 'body'}
          <Panel
            as="section"
            padding="lg"
            class="hl-stage-card"
            aria-labelledby="hl-stage-body-title"
          >
            <div class="hl-stage-head">
              <span class="hl-kicker">Step {stageIndex + 1} of 4 · {stageView.summary}</span>
              <h2 id="hl-stage-body-title">{stageView.label}</h2>
              <p>
                Choose the position you want scouts to evaluate and set the frame they will measure.
              </p>
            </div>

            <fieldset class="hl-fieldset">
              <legend class="hl-fieldset-title">Primary position</legend>
              <div class="hl-position-grid">
                {#each body.positions as position (position.id)}
                  <button
                    type="button"
                    class="hl-position"
                    aria-pressed={position.id === body.selectedPositionId}
                    disabled={busy || !position.available}
                    onclick={() => onPositionChange(position.id)}
                  >
                    <span class="hl-position-label">{position.label}</span>
                    {#if position.note}
                      <span class="hl-position-note">{position.note}</span>
                    {/if}
                  </button>
                {/each}
              </div>
            </fieldset>

            {#if body.secondaryPositions && body.secondaryPositions.length > 0}
              <fieldset class="hl-fieldset">
                <legend class="hl-fieldset-title">Secondary position (optional)</legend>
                <p class="hl-stage-note">
                  One more spot you can cover. It does not change your primary position, frame, or
                  caps, and a coach will only ask for it when the rotation has a real need there.
                </p>
                <label class="hl-standout-label" for="hl-secondary-position">
                  Secondary position
                </label>
                <select
                  id="hl-secondary-position"
                  class="hl-select"
                  disabled={busy || onSecondaryPositionChange === undefined}
                  value={body.selectedSecondaryPositionId ?? ''}
                  onchange={(event) => onSecondaryPositionChange?.(event.currentTarget.value)}
                >
                  <option value="">Primary only</option>
                  {#each body.secondaryPositions as position (position.id)}
                    <option value={position.id}>{position.id} · {position.label}</option>
                  {/each}
                </select>
              </fieldset>
            {/if}

            <div class="hl-measure-grid">
              {#each body.measurements as measurement (measurement.id)}
                <div class="hl-measure">
                  <div class="hl-measure-head">
                    <span class="hl-measure-label">{measurement.label}</span>
                    <strong>{measurement.valueLabel}</strong>
                  </div>
                  {#if measurement.input}
                    {@const input = measurement.input}
                    <input
                      class="hl-range ui-range"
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
                    <p class="hl-measure-fixed">Set by the build.</p>
                  {/if}
                </div>
              {/each}
            </div>

            {#if body.tradeoffNote}
              <p class="hl-body-note">{body.tradeoffNote}</p>
            {/if}

            {#if body.bodyTypeLabel}
              <p class="hl-stage-note">Body type: {body.bodyTypeLabel}.</p>
            {/if}
          </Panel>
        {:else if stage === 'game'}
          <Panel
            as="section"
            padding="lg"
            class="hl-stage-card"
            aria-labelledby="hl-stage-game-title"
          >
            <div class="hl-stage-head">
              <span class="hl-kicker">Step {stageIndex + 1} of 4 · {stageView.summary}</span>
              <h2 id="hl-stage-game-title">{stageView.label}</h2>
              <p>
                Spend the build budget on the 18 ratings that shape your role. Live scouting updates
                beside the board.
              </p>
            </div>

            <div class="hl-budget" aria-label="Attribute budget">
              <div class="hl-budget-metric hl-budget-metric--primary">
                <span>Remaining budget</span>
                {#if budget.unlimited}
                  <strong>No limit <small>Lab build</small></strong>
                {:else}
                  <strong>{budget.remaining} <small>/ {budget.total} pts</small></strong>
                {/if}
              </div>
              <div class="hl-budget-metric">
                <span>Total spent</span>
                <strong>{budget.spent} <small>pts</small></strong>
              </div>
              <div class="hl-budget-metric">
                <span>{budget.ratingCap === null ? 'Caps' : 'Attribute cap'}</span>
                <strong>{budget.ratingCap ?? capRangeLabel}<small>per rating</small></strong>
              </div>
              <div class="hl-budget-metric">
                <span>Base range</span>
                <strong>{budget.ratingRange.min}–{budget.ratingRange.max}</strong>
              </div>
              {#if !budget.unlimited}
                <div class="hl-budget-bar" aria-hidden="true">
                  <span style:width={budgetProgress}></span>
                </div>
              {/if}
            </div>
            <p class="hl-budget-note">{budget.note}</p>

            {#if hasRatingCaps}
              <p class="hl-meter-legend" aria-label="Rating meter legend">
                <span class="hl-meter-legend-item">
                  <span class="hl-meter-swatch hl-meter-swatch--now" aria-hidden="true"></span>
                  Blue bar is today's rating
                </span>
                <span class="hl-meter-legend-item">
                  <span class="hl-meter-swatch hl-meter-swatch--cap" aria-hidden="true"></span>
                  Gold tick is the development cap
                </span>
                <span>"To cap" counts the points still available to grow.</span>
              </p>
            {/if}

            {#if notice}
              <p class="hl-build-notice" role="status">{notice}</p>
            {/if}

            {#if path && scouting.path}
              {@const pathSummary = scouting.path}
              <section class="hl-path" aria-labelledby="hl-path-title">
                <header class="hl-path-head">
                  <span class="hl-kicker">Your path</span>
                  <h3 id="hl-path-title">{pathSummary.label}</h3>
                  <Badge tone="accent">{pathSummary.evidenceLabel}</Badge>
                </header>
                <p class="hl-path-note">{pathSummary.readinessNote}</p>
                <dl class="hl-path-facts">
                  <div>
                    <dt>Standout tool</dt>
                    <dd>{pathSummary.standoutToolLabel}</dd>
                  </div>
                  <div>
                    <dt>Most room to grow</dt>
                    <dd>{pathSummary.growthFocusLabel}</dd>
                  </div>
                  <div>
                    <dt>Age</dt>
                    <dd>{identity.age}</dd>
                  </div>
                </dl>
                <p class="hl-path-runway">{pathSummary.runwayNote}</p>

                {#if pathSummary.breakers.standoutOptions.length > 1}
                  <div class="hl-standout">
                    <label class="hl-standout-label" for="hl-standout-tool">
                      Skill to emphasize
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
                    <p class="hl-standout-note">
                      Scouts lean on this tool when they project your role. It does not spend
                      budget.
                    </p>
                  </div>
                {/if}

                <fieldset class="hl-breakers">
                  <legend class="hl-fieldset-title">
                    {`Cap breakers · ${String(pathSummary.breakers.remaining)} of ${String(pathSummary.breakers.total)} unspent`}
                  </legend>
                  <p class="hl-breakers-intro">
                    Each breaker adds one point to one skill's cap. Your current ratings stay where
                    they are, so the point shows up as room to grow — not as a rating you already
                    have. Two or three breakers can stack on the same skill.
                  </p>
                  <div class="hl-breaker-slots">
                    {#each pathSummary.breakers.slots as slot (slot.index)}
                      <label class="hl-breaker-slot">
                        <span class="hl-breaker-slot-label">Breaker {slot.index + 1}</span>
                        <select
                          class="hl-select"
                          disabled={busy || onCapBreakerChange === undefined}
                          aria-label={`Cap breaker ${String(slot.index + 1)} attribute`}
                          value={slot.rating ?? ''}
                          onchange={(event) => {
                            const value = event.currentTarget.value;
                            onCapBreakerChange?.(
                              slot.index,
                              value === '' ? null : (value as HoopLegacyRatingKey),
                            );
                          }}
                        >
                          <option value="">Unassigned</option>
                          {#each ratingRows as row (row.key)}
                            <option value={row.key}>{row.label}</option>
                          {/each}
                        </select>
                        <span class="hl-breaker-slot-cap">
                          {#if slot.rating === null}
                            No cap change
                          {:else}
                            {ratingLabelOf(slot.rating)} cap {slot.capLabel}
                          {/if}
                        </span>
                      </label>
                    {/each}
                  </div>
                </fieldset>
              </section>
            {/if}

            {#if story}
              <section class="hl-path hl-story-caps" aria-labelledby="hl-story-caps-title">
                <header class="hl-path-head">
                  <span class="hl-kicker">Your origin story</span>
                  <h3 id="hl-story-caps-title">Starting cap breakers</h3>
                  <Badge tone="accent">Standard story</Badge>
                </header>
                <dl class="hl-path-facts">
                  {#if story.standoutToolLabel}
                    <div>
                      <dt>Story standout</dt>
                      <dd>{story.standoutToolLabel}</dd>
                    </div>
                  {/if}
                  <div>
                    <dt>Development caps</dt>
                    <dd>{story.capRange.min}–{story.capRange.max}</dd>
                  </div>
                  <div>
                    <dt>Current OVR</dt>
                    <dd>{identity.overall ?? '—'}</dd>
                  </div>
                </dl>
                <p class="hl-path-note">{story.note}</p>

                <fieldset class="hl-breakers">
                  <legend class="hl-fieldset-title">
                    {`Cap breakers · ${String(story.breakers.remaining)} of ${String(story.breakers.total)} unspent`}
                  </legend>
                  <div class="hl-breaker-slots">
                    {#each story.breakers.slots as slot (slot.index)}
                      <label class="hl-breaker-slot">
                        <span class="hl-breaker-slot-label">Breaker {slot.index + 1}</span>
                        <select
                          class="hl-select"
                          disabled={busy || onStoryCapBreakerChange === undefined}
                          aria-label={`Story cap breaker ${String(slot.index + 1)} attribute`}
                          value={slot.rating ?? ''}
                          onchange={(event) => {
                            const value = event.currentTarget.value;
                            onStoryCapBreakerChange?.(
                              slot.index,
                              value === '' ? null : (value as HoopLegacyRatingKey),
                            );
                          }}
                        >
                          <option value="">Unassigned</option>
                          {#each ratingRows as row (row.key)}
                            <option value={row.key}>{row.label}</option>
                          {/each}
                        </select>
                        <span class="hl-breaker-slot-cap">
                          {#if slot.rating === null}
                            No cap change
                          {:else}
                            {ratingLabelOf(slot.rating)} cap {slot.capLabel}
                            {#if slot.currentLabel}
                              · now {slot.currentLabel}
                            {/if}
                          {/if}
                        </span>
                      </label>
                    {/each}
                  </div>
                </fieldset>
              </section>
            {/if}

            <div class="hl-rating-groups">
              {#each ratingGroups as group (group.id)}
                <section class="hl-rating-group" aria-labelledby={`hl-rating-group-${group.id}`}>
                  <header class="hl-rating-group-head">
                    <h3 id={`hl-rating-group-${group.id}`}>{group.label}</h3>
                    <span>
                      {group.spent}
                      {#if group.cap != null}
                        / {group.cap}
                      {/if}
                      pts
                    </span>
                  </header>
                  {#if group.cap != null && group.cap > 0}
                    <div class="hl-group-spent" aria-hidden="true">
                      <span
                        style:width={`${String(Math.min(100, Math.max(0, (group.spent / group.cap) * 100)))}%`}
                      ></span>
                    </div>
                  {/if}
                  {#if group.readiness != null}
                    <div class="hl-readiness">
                      <span class="hl-readiness-label">Readiness</span>
                      <span class="hl-readiness-track" aria-hidden="true">
                        <span style:width={`${String(group.readiness)}%`}></span>
                      </span>
                      <span class="hl-readiness-value">{group.readiness}%</span>
                    </div>
                  {/if}
                  <div class="hl-rating-list">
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
              <section class="hl-playstyle" aria-labelledby="hl-playstyle-title">
                <div class="hl-playstyle-head">
                  <span class="hl-kicker">Play style</span>
                  <h3 id="hl-playstyle-title">How you play the game</h3>
                  <Badge tone="accent">Free · no budget</Badge>
                </div>
                <p class="hl-playstyle-note">{playstyle.note}</p>
                <HoopLegacyPlaystyleControls
                  controls={playstyle.controls}
                  idPrefix="hl-builder-playstyle"
                  disabled={busy || onPlaystyleChange === undefined}
                  onchange={(key, value) => onPlaystyleChange?.({ key, value })}
                  onclear={(key) => onPlaystyleChange?.({ key, value: null })}
                />
              </section>
            {/if}

            {#if tradeoff}
              <Alert tone="warning" title={tradeoff.title} class="hl-tradeoff">
                {#snippet icon()}
                  <CircleAlert size={20} aria-hidden="true" />
                {/snippet}
                {tradeoff.message}
              </Alert>
            {/if}
          </Panel>
        {:else}
          <Panel
            as="section"
            padding="lg"
            class="hl-stage-card"
            aria-labelledby="hl-stage-future-title"
          >
            <div class="hl-stage-head">
              <span class="hl-kicker">Step {stageIndex + 1} of 4 · {stageView.summary}</span>
              <h2 id="hl-stage-future-title">{stageView.label}</h2>
              <p>
                {#if assessment}
                  Set your agent priority, pick or skip the path showcase, then grade a workout and
                  make your case for a role. Your choices change which teams take a close look; your
                  ratings stay the same.
                {:else}
                  Your build is on the board. Draft range and potential are estimates; team needs
                  and the order decide the rest.
                {/if}
              </p>
            </div>

            {#if assessment}
              <section
                class="hl-assessment"
                aria-labelledby="hl-stage-assessment-title"
                aria-busy={assessment.status === 'pending' ? 'true' : undefined}
              >
                <header class="hl-assessment-head">
                  <div>
                    <span class="hl-kicker">Pre-draft assessment</span>
                    <h3 id="hl-stage-assessment-title">Combine, workout, and interview</h3>
                  </div>
                  <Badge tone={assessmentStatusTone}>{assessmentStatusLabel}</Badge>
                </header>

                <p class="hl-assessment-intro">
                  Your choices change how teams read the same build. They do not change your
                  ratings, and every projection here is an estimate.
                </p>

                {#if assessment.status === 'pending'}
                  <p class="hl-assessment-status" role="status">
                    {assessment.message ?? 'Running the combine, workout, and interview…'}
                  </p>
                {:else if assessment.status === 'unavailable'}
                  <Alert tone="warning" title="Assessment unavailable">
                    {assessment.message ?? 'The workout and interview results could not be read.'}
                  </Alert>
                {:else if assessment.message}
                  <p class="hl-assessment-status">{assessment.message}</p>
                {/if}

                <div class="hl-assessment-choices">
                  {#if assessment.agentPriority}
                    <fieldset class="hl-fieldset hl-assessment-fieldset">
                      <legend class="hl-fieldset-title">Agent priority</legend>
                      <div class="hl-assessment-options">
                        {#each assessment.agentPriority.options as option (option.id)}
                          <button
                            type="button"
                            class="hl-assessment-option"
                            aria-pressed={option.id === assessment.agentPriority.selected}
                            disabled={assessmentLocked || onAgentPriorityChange === undefined}
                            onclick={() => onAgentPriorityChange?.(option.id)}
                          >
                            <span class="hl-assessment-option-label">{option.label}</span>
                            {#if option.note}
                              <span class="hl-assessment-option-note">{option.note}</span>
                            {/if}
                          </button>
                        {/each}
                      </div>
                      {#if assessment.agentPriority.note}
                        <p class="hl-assessment-option-note">{assessment.agentPriority.note}</p>
                      {/if}
                    </fieldset>
                  {/if}

                  {#if assessment.showcase}
                    <fieldset class="hl-fieldset hl-assessment-fieldset">
                      <legend class="hl-fieldset-title">{assessment.showcase.scenarioLabel}</legend>
                      <p class="hl-assessment-option-note">
                        {assessment.showcase.scenarioNote}
                      </p>
                      <div class="hl-assessment-options">
                        {#each assessment.showcase.options as option (option.id)}
                          <button
                            type="button"
                            class="hl-assessment-option"
                            aria-pressed={option.id === assessment.showcase.selectedId}
                            disabled={assessmentLocked || onShowcaseChange === undefined}
                            onclick={() => onShowcaseChange?.(option.id)}
                          >
                            <span class="hl-assessment-option-label">{option.label}</span>
                            {#if option.note}
                              <span class="hl-assessment-option-note">{option.note}</span>
                            {/if}
                          </button>
                        {/each}
                      </div>
                      <button
                        type="button"
                        class="hl-assessment-skip"
                        aria-pressed={assessment.showcase.skipped}
                        disabled={assessmentLocked || onShowcaseSkip === undefined}
                        onclick={() => onShowcaseSkip?.()}
                      >
                        Skip the showcase
                        <span
                          >Use the sensible {assessment.showcase.defaultLabel} default for this position.</span
                        >
                      </button>
                    </fieldset>
                  {/if}

                  <fieldset class="hl-fieldset hl-assessment-fieldset">
                    <legend class="hl-fieldset-title">Workout focus</legend>
                    <div class="hl-assessment-options">
                      {#each assessment.workoutFocus.options as option (option.id)}
                        <button
                          type="button"
                          class="hl-assessment-option"
                          aria-pressed={option.id === assessment.workoutFocus.selected}
                          disabled={assessmentLocked}
                          onclick={() => onWorkoutFocusChange?.(option.id)}
                        >
                          <span class="hl-assessment-option-label">{option.label}</span>
                          {#if option.note}
                            <span class="hl-assessment-option-note">{option.note}</span>
                          {/if}
                        </button>
                      {/each}
                    </div>
                  </fieldset>

                  <fieldset class="hl-fieldset hl-assessment-fieldset">
                    <legend class="hl-fieldset-title">Interview role</legend>
                    {#if assessment.interviewRole.prompt}
                      <p class="hl-assessment-option-note">{assessment.interviewRole.prompt}</p>
                    {/if}
                    <div class="hl-assessment-options">
                      {#each assessment.interviewRole.options as option (option.id)}
                        <button
                          type="button"
                          class="hl-assessment-option"
                          aria-pressed={option.id === assessment.interviewRole.selected}
                          disabled={assessmentLocked}
                          onclick={() => onInterviewRoleChange?.(option.id)}
                        >
                          <span class="hl-assessment-option-label">{option.label}</span>
                          {#if option.note}
                            <span class="hl-assessment-option-note">{option.note}</span>
                          {/if}
                        </button>
                      {/each}
                    </div>
                  </fieldset>
                </div>

                {#if assessmentReads.length > 0}
                  <div class="hl-assessment-reads">
                    {#each assessmentReads as entry (entry.key)}
                      {@const read = entry.read}
                      <article class="hl-assessment-read" aria-label={read.label}>
                        <div class="hl-assessment-read-head">
                          <span class="hl-kicker">{read.label}</span>
                          <span class="hl-assessment-estimate">Estimate</span>
                        </div>
                        <strong class="hl-assessment-read-value">{read.valueLabel}</strong>
                        {#if read.note}
                          <p class="hl-assessment-read-note">{read.note}</p>
                        {/if}
                        {#if read.metrics.length > 0}
                          <dl class="hl-assessment-metrics">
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
                  <div class="hl-assessment-update">
                    <div class="hl-assessment-update-copy">
                      <span class="hl-kicker">Scouting update · Estimate</span>
                      <p>
                        {assessment.scouting.label ??
                          'How the assessment moved the league-wide read.'}
                      </p>
                      {#if assessment.scouting.note}
                        <p class="hl-assessment-update-note">{assessment.scouting.note}</p>
                      {/if}
                    </div>
                    <div class="hl-assessment-adjustment">
                      <strong
                        >{hoopLegacyAssessmentAdjustmentLabel(
                          assessment.scouting.scoutingAdjustment,
                        )}</strong
                      >
                      <span>board points</span>
                    </div>
                    {#if assessment.scouting.draftRange}
                      <div class="hl-assessment-projection">
                        <span class="hl-scout-range-label">Updated projection</span>
                        <strong>{hoopLegacyDraftRangeLabel(assessment.scouting.draftRange)}</strong>
                        <span class="hl-assessment-estimate">Estimate</span>
                      </div>
                    {/if}
                  </div>
                {/if}

                {#if assessment.teamFits && assessment.teamFits.length > 0}
                  <section class="hl-assessment-fits" aria-labelledby="hl-assessment-fits-title">
                    <header class="hl-assessment-fits-head">
                      <h4 id="hl-assessment-fits-title">Team fit</h4>
                      <span class="hl-assessment-estimate">Estimate</span>
                    </header>
                    <ul>
                      {#each assessment.teamFits as fit (fit.franchiseId)}
                        <li class:hl-close-look={fit.closeLook}>
                          <span class="hl-team-fit-name">
                            {fit.teamLabel}
                            {#if fit.abbreviation}
                              <span class="hl-team-fit-abbreviation">{fit.abbreviation}</span>
                            {/if}
                            {#if fit.closeLook}
                              <span class="hl-team-fit-close-look">Close look</span>
                            {/if}
                          </span>
                          <span class="hl-team-fit-stats">
                            <span>Need <strong>{fit.roleNeed}</strong></span>
                            <span>Fit <strong>{fit.roleFit}</strong></span>
                            {#if fit.priorityFit !== null && fit.priorityFit !== undefined}
                              <span>Priority <strong>{fit.priorityFit}</strong></span>
                            {/if}
                            <span
                              >Board
                              <strong
                                >{hoopLegacyAssessmentAdjustmentLabel(fit.draftAdjustment)}</strong
                              ></span
                            >
                          </span>
                          {#if fit.reason}
                            <span class="hl-team-fit-reason">{fit.reason}</span>
                          {/if}
                        </li>
                      {/each}
                    </ul>
                  </section>
                {/if}

                {#if assessment.updatedLabel}
                  <p class="hl-assessment-updated">{assessment.updatedLabel}</p>
                {/if}
              </section>

              <p class="hl-draft-reminder">
                Draft night still follows team needs, readiness, and the order. Your range and team
                fit are estimates, not a promise.
              </p>
            {:else}
              <ol class="hl-draft-steps">
                <li>
                  <span class="hl-draft-step-number">01</span>
                  <div>
                    <h3>Scouts finalize the range</h3>
                    <p>Potential and draft projection stay labelled as estimates.</p>
                  </div>
                </li>
                <li>
                  <span class="hl-draft-step-number">02</span>
                  <div>
                    <h3>The commissioner calls the picks</h3>
                    <p>Your frame, ratings, and scouting report go on the board.</p>
                  </div>
                </li>
                <li>
                  <span class="hl-draft-step-number">03</span>
                  <div>
                    <h3>Sign if your name waits</h3>
                    <p>Undrafted players can still sign and earn a role.</p>
                  </div>
                </li>
              </ol>
            {/if}

            <div class="hl-future-summary">
              <div>
                <span class="hl-kicker">Build identity</span>
                <strong>{identity.archetypeLabel ?? 'Unclassified'}</strong>
              </div>
              <div>
                <span class="hl-kicker">Position</span>
                <strong>{identity.positionLabel ?? 'Not set'}</strong>
              </div>
              <div>
                <span class="hl-kicker">Overall</span>
                <strong>{identity.overall ?? '—'}</strong>
              </div>
            </div>
          </Panel>
        {/if}

        {#if validation.issues.length > 0}
          <Alert
            tone={validation.valid ? 'info' : 'warning'}
            title={validation.valid ? 'Build notes' : 'Finish these before continuing'}
            class="hl-validation"
          >
            <ul class="hl-issue-list" id="hl-builder-issues">
              {#each validation.issues as issue (issue.id)}
                <li data-blocking={issue.blocking}>
                  <span class="hl-issue-state">{issue.blocking ? 'Blocks progress' : 'Note'}</span>
                  <span>{issue.message}</span>
                </li>
              {/each}
            </ul>
          </Alert>
        {/if}

        <Disclosure summary="Advanced build controls" meta="Reset scope">
          <div class="hl-reset-grid">
            <div class="hl-reset-block">
              <h3>Reset {stageView.label}</h3>
              <p>Clears only the changes in this stage. The other three stages stay as they are.</p>
              <Button tone="secondary" disabled={busy} onclick={() => run(onResetStage)}>
                <RotateCcw size={15} aria-hidden="true" />
                Reset this stage
              </Button>
            </div>
            <div class="hl-reset-block">
              <h3>Reset entire build</h3>
              <p>Clears all four stages and returns to the start of the builder.</p>
              <Button tone="danger" disabled={busy} onclick={() => run(onResetBuild)}>
                <RotateCcw size={15} aria-hidden="true" />
                Reset entire build
              </Button>
            </div>
          </div>
        </Disclosure>
      </div>

      <aside class="hl-athlete" aria-label="Player summary">
        <div class="hl-athlete-visual">
          <span class="hl-athlete-court"><HoopLegacyCourtLines /></span>
          {#if portrait.id}
            <PortraitFace
              portraitId={portrait.id}
              size="fill"
              class="hl-athlete-photo"
              enhance
              fallbackInitials={portrait.initials || '—'}
            />
          {:else}
            <div class="hl-athlete-fallback" aria-hidden="true">
              <span class="hl-athlete-initials">{portrait.initials || '—'}</span>
              <span class="hl-athlete-role">Prospect</span>
            </div>
          {/if}
          <span class="hl-athlete-overall">
            <strong>{identity.overall ?? '—'}</strong>
            <span>OVR</span>
          </span>
          {#if portrait.jerseyNumber}
            <span class="hl-athlete-jersey">#{portrait.jerseyNumber}</span>
          {/if}
        </div>

        <div class="hl-athlete-copy">
          <span class="hl-kicker">{identity.positionLabel ?? 'Position open'}</span>
          <h2>{displayName}</h2>
          <div class="hl-athlete-meta">
            <span>{identity.age > 0 ? `Age ${String(identity.age)}` : 'Age not set'}</span>
            {#if body.bodyTypeLabel}
              <span>{body.bodyTypeLabel}</span>
            {/if}
          </div>
          {#if identity.archetypeLabel}
            <Badge tone="primary">{identity.archetypeLabel}</Badge>
          {/if}
          {#if identity.badgeLabel}
            <span class="hl-athlete-badge">{identity.badgeLabel}</span>
          {/if}
        </div>

        <dl class="hl-athlete-facts">
          {#each body.measurements as measurement (measurement.id)}
            <div>
              <dt>{measurement.label}</dt>
              <dd>{measurement.valueLabel}</dd>
            </div>
          {/each}
        </dl>
      </aside>

      <aside class="hl-scout-column" aria-label="Scouting column">
        <HoopLegacyScoutingPanel {scouting} {manifest} onRetry={onRetryScouting} />
      </aside>
    </div>

    <div class="hl-actionbar">
      <div class="hl-action-copy">
        <span class="hl-kicker">{stageView.label}</span>
        <strong class="hl-action-name">{displayName}</strong>
        <span
          class="hl-builder-action-note"
          id="hl-builder-action-note"
          role="status"
          aria-live="polite"
        >
          {actionNote}
        </span>
      </div>

      {#if stage === 'game'}
        <div class="hl-action-budget" role="group" aria-label={budgetLiveLabel}>
          <span class="hl-action-budget-main">
            {#if budget.unlimited}
              <strong>No limit</strong>
              <span>Lab · {budget.spent} spent</span>
            {:else}
              <strong>{budget.remaining}<small> pts left</small></strong>
              <span>{budget.spent} of {budget.total} spent</span>
            {/if}
          </span>
          {#if !budget.unlimited}
            <span class="hl-action-budget-bar" aria-hidden="true">
              <span style:width={budgetProgress}></span>
            </span>
          {/if}
          {#if identity.overall != null}
            <span class="hl-action-ovr" aria-label={`Overall ${String(identity.overall)}`}>
              <strong>{identity.overall}</strong>
              <span>OVR</span>
            </span>
          {/if}
        </div>
      {/if}

      <div class="hl-action-buttons">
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

<style>
  .hl-builder-world {
    padding-bottom: calc(8.5rem + env(safe-area-inset-bottom));
  }

  .hl-kicker {
    color: var(--hl-focus);
    font-family: var(--font-mono);
    font-size: 0.6rem;
    letter-spacing: 0.11em;
    line-height: 1.4;
    text-transform: uppercase;
  }

  .hl-entry {
    display: grid;
    gap: 0.45rem;
    margin-top: 1.15rem;
    padding: 0.9rem 1rem;
    border: 1px solid var(--hl-line-strong);
    border-radius: 0.85rem;
    background:
      linear-gradient(150deg, color-mix(in srgb, var(--hl-gold) 5%, transparent), transparent 50%),
      color-mix(in srgb, var(--hl-panel) 92%, var(--hl-navy));
  }

  .hl-entry-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.45rem;
  }

  .hl-entry-mode {
    color: var(--hl-paper);
    font-family: var(--font-display);
    font-size: 1.05rem;
    font-weight: 900;
    letter-spacing: 0.03em;
    line-height: 1;
    text-transform: uppercase;
  }

  .hl-entry-classification,
  .hl-entry-budget {
    padding: 0.16rem 0.45rem;
    border: 1px solid color-mix(in srgb, var(--hl-focus) 45%, var(--hl-line));
    border-radius: 999px;
    color: var(--hl-focus);
    font-family: var(--font-mono);
    font-size: 0.52rem;
    letter-spacing: 0.05em;
    line-height: 1.3;
    text-transform: uppercase;
  }

  .hl-entry-classification[data-classification='custom'] {
    border-color: color-mix(in srgb, var(--hl-gold) 55%, var(--hl-line));
    color: var(--hl-gold);
  }

  .hl-entry-budget {
    border-color: var(--hl-line-strong);
    color: var(--hl-muted);
  }

  .hl-entry-summary {
    max-width: 78ch;
    margin: 0;
    color: var(--hl-muted);
    font-size: 0.74rem;
    line-height: 1.5;
  }

  .hl-entry-story {
    display: grid;
    gap: 0.25rem;
    padding-top: 0.55rem;
    border-top: 1px solid var(--hl-line);
  }

  .hl-entry-story h2 {
    margin: 0;
    color: var(--hl-paper);
    font-family: var(--font-display);
    font-size: 1.05rem;
    font-weight: 800;
    letter-spacing: 0.02em;
    line-height: 1.05;
    text-transform: uppercase;
  }

  .hl-entry-story p {
    margin: 0;
    color: var(--hl-muted);
    font-size: 0.7rem;
    line-height: 1.5;
  }

  .hl-entry-story ul {
    display: grid;
    gap: 0.2rem;
    margin: 0.35rem 0 0;
    padding: 0;
    list-style: none;
  }

  .hl-entry-story li {
    display: flex;
    flex-wrap: wrap;
    gap: 0.2rem 0.5rem;
    color: var(--hl-muted);
    font-size: 0.68rem;
    line-height: 1.4;
  }

  .hl-entry-story strong {
    color: var(--hl-gold);
    font-weight: 600;
  }

  .hl-entry-objectives-empty {
    font-style: italic;
  }

  .hl-stepper {
    margin-top: 1.25rem;
    padding: 0.4rem;
    border: 1px solid var(--hl-line);
    border-radius: 0.9rem;
    background: color-mix(in srgb, var(--hl-panel) 88%, var(--hl-navy));
  }

  .hl-stepper ol {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 0.25rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .hl-step {
    display: flex;
    width: 100%;
    min-height: 3.4rem;
    align-items: center;
    gap: 0.55rem;
    padding: 0.55rem 0.65rem;
    border: 1px solid transparent;
    border-radius: 0.65rem;
    background: transparent;
    color: var(--hl-muted);
    cursor: pointer;
    outline: none;
    text-align: left;
    transition:
      background-color 150ms ease,
      border-color 150ms ease,
      color 150ms ease;
  }

  .hl-step:hover:not(:disabled) {
    background: color-mix(in srgb, var(--hl-blue) 10%, transparent);
    color: var(--hl-paper);
  }

  .hl-step:focus-visible {
    outline: 3px solid var(--hl-focus);
    outline-offset: -2px;
  }

  .hl-step:disabled {
    cursor: not-allowed;
    opacity: 0.55;
  }

  .hl-step[data-current='true'] {
    border-color: color-mix(in srgb, var(--hl-gold) 55%, var(--hl-line));
    background: color-mix(in srgb, var(--hl-gold) 9%, transparent);
    color: var(--hl-paper);
  }

  .hl-step-number {
    display: grid;
    width: 1.7rem;
    height: 1.7rem;
    flex: none;
    place-items: center;
    border: 1px solid var(--hl-line-strong);
    border-radius: 999px;
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.66rem;
    font-weight: 700;
  }

  .hl-step[data-current='true'] .hl-step-number {
    border-color: var(--hl-gold);
    color: var(--hl-gold);
  }

  .hl-step-copy {
    display: grid;
    min-width: 0;
    gap: 0.05rem;
  }

  .hl-step-label {
    font-family: var(--font-display);
    font-size: 0.92rem;
    font-weight: 800;
    letter-spacing: 0.01em;
    line-height: 1.1;
    text-transform: uppercase;
  }

  .hl-step-summary {
    overflow: hidden;
    font-size: 0.62rem;
    line-height: 1.3;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hl-builder-grid {
    display: grid;
    grid-template-areas: 'athlete editor scout';
    grid-template-columns: minmax(14rem, 16rem) minmax(0, 1fr) minmax(17rem, 20rem);
    align-items: start;
    gap: 1rem;
    margin-top: 1rem;
  }

  .hl-editor {
    display: grid;
    grid-area: editor;
    min-width: 0;
    gap: 0.85rem;
  }

  .hl-athlete {
    display: grid;
    grid-area: athlete;
    min-width: 0;
    overflow: hidden;
    border: 1px solid var(--hl-line-strong);
    border-radius: 0.9rem;
    background: var(--hl-panel);
  }

  .hl-scout-column {
    min-width: 0;
    grid-area: scout;
  }

  .hl-athlete-visual {
    position: relative;
    display: grid;
    min-height: 15rem;
    place-items: end center;
    overflow: hidden;
    border-bottom: 1px solid var(--hl-line);
    background:
      radial-gradient(
        ellipse 70% 60% at 50% 12%,
        color-mix(in srgb, var(--hl-blue) 30%, transparent),
        transparent 70%
      ),
      linear-gradient(180deg, var(--hl-surface-3), var(--hl-panel));
  }

  .hl-athlete-court {
    position: absolute;
    right: -3rem;
    bottom: -3.5rem;
    width: 15rem;
    color: var(--hl-focus);
    opacity: 0.14;
    pointer-events: none;
  }

  :global(.hl-athlete-photo) {
    position: relative;
    z-index: 1;
    width: 100%;
    height: 100%;
    min-height: 15rem;
  }

  .hl-athlete-fallback {
    position: relative;
    z-index: 1;
    display: grid;
    align-self: end;
    justify-items: center;
    gap: 0.1rem;
    padding-bottom: 1.2rem;
  }

  .hl-athlete-initials {
    color: var(--hl-paper);
    font-family: var(--font-display);
    font-size: 5.2rem;
    font-weight: 900;
    letter-spacing: -0.04em;
    line-height: 0.85;
    text-shadow: 0 0.25rem 1.5rem color-mix(in srgb, var(--hl-navy) 70%, transparent);
  }

  .hl-athlete-role {
    color: var(--hl-focus);
    font-family: var(--font-mono);
    font-size: 0.58rem;
    letter-spacing: 0.18em;
    text-transform: uppercase;
  }

  .hl-athlete-overall {
    position: absolute;
    right: 0.65rem;
    bottom: 0.65rem;
    z-index: 2;
    display: grid;
    justify-items: center;
    padding: 0.35rem 0.55rem;
    border: 1px solid color-mix(in srgb, var(--hl-gold) 60%, var(--hl-line));
    border-radius: 0.55rem;
    background: color-mix(in srgb, var(--hl-navy) 82%, transparent);
  }

  .hl-athlete-overall strong {
    color: var(--hl-gold);
    font-family: var(--font-display);
    font-size: 1.5rem;
    font-weight: 900;
    line-height: 0.9;
  }

  .hl-athlete-overall span {
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.5rem;
    letter-spacing: 0.1em;
  }

  .hl-athlete-jersey {
    position: absolute;
    top: 0.55rem;
    left: 0.65rem;
    z-index: 2;
    padding: 0.2rem 0.4rem;
    border: 1px solid color-mix(in srgb, var(--hl-line-strong) 80%, transparent);
    border-radius: 0.35rem;
    background: color-mix(in srgb, var(--hl-navy) 70%, transparent);
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.62rem;
  }

  .hl-athlete-copy {
    display: grid;
    gap: 0.3rem;
    padding: 0.85rem 0.9rem;
  }

  .hl-athlete-copy h2 {
    margin: 0;
    font-family: var(--font-display);
    font-size: 1.45rem;
    font-weight: 900;
    letter-spacing: 0.01em;
    line-height: 0.95;
    overflow-wrap: anywhere;
    text-transform: uppercase;
  }

  .hl-athlete-meta {
    display: flex;
    flex-wrap: wrap;
    gap: 0.15rem 0.65rem;
    color: var(--hl-muted);
    font-size: 0.68rem;
    line-height: 1.4;
  }

  .hl-athlete-badge {
    color: var(--hl-gold);
    font-family: var(--font-mono);
    font-size: 0.58rem;
    letter-spacing: 0.04em;
    line-height: 1.4;
    text-transform: uppercase;
  }

  .hl-athlete-facts {
    display: grid;
    gap: 0.4rem;
    margin: 0;
    padding: 0.75rem 0.9rem 0.9rem;
    border-top: 1px solid var(--hl-line);
  }

  .hl-athlete-facts > div {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .hl-athlete-facts dt {
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.56rem;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .hl-athlete-facts dd {
    margin: 0;
    color: var(--hl-paper);
    font-size: 0.7rem;
    font-weight: 600;
    text-align: right;
  }

  :global(.hl-stage-card) {
    border-color: var(--hl-line-strong);
    background:
      linear-gradient(150deg, color-mix(in srgb, var(--hl-blue) 7%, transparent), transparent 42%),
      var(--hl-panel);
  }

  .hl-stage-head {
    display: grid;
    gap: 0.3rem;
  }

  .hl-stage-head h2 {
    margin: 0;
    font-family: var(--font-display);
    font-size: clamp(1.7rem, 3vw, 2.2rem);
    font-weight: 900;
    letter-spacing: 0.01em;
    line-height: 0.95;
    text-transform: uppercase;
  }

  .hl-stage-head p {
    max-width: 60ch;
    margin: 0;
    color: var(--hl-muted);
    font-size: 0.82rem;
    line-height: 1.55;
  }

  .hl-form-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.85rem;
    margin-top: 1.15rem;
  }

  .hl-field {
    display: grid;
    gap: 0.3rem;
    min-width: 0;
  }

  .hl-field--short {
    max-width: 9rem;
  }

  .hl-field-label {
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.6rem;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .hl-field input {
    width: 100%;
    min-height: 2.85rem;
    padding: 0.55rem 0.65rem;
    border: 1px solid var(--hl-line-strong);
    border-radius: 0.55rem;
    background: color-mix(in srgb, var(--hl-navy) 55%, var(--hl-panel));
    color: var(--hl-paper);
    font-family: var(--font-sans);
    font-size: 0.95rem;
    outline: none;
  }

  .hl-field input:focus-visible {
    border-color: var(--hl-focus);
    outline: 3px solid var(--hl-focus);
    outline-offset: 1px;
  }

  .hl-field input[aria-invalid='true'] {
    border-color: var(--hl-negative);
  }

  .hl-field-error {
    color: var(--hl-negative);
    font-size: 0.66rem;
    line-height: 1.4;
  }

  .hl-body-note {
    margin: 1rem 0 0;
    padding: 0.6rem 0.7rem;
    border: 1px solid color-mix(in srgb, var(--hl-gold) 35%, var(--hl-line));
    border-radius: 0.55rem;
    background: color-mix(in srgb, var(--hl-gold) 6%, transparent);
    color: var(--hl-muted);
    font-size: 0.72rem;
    line-height: 1.5;
  }

  .hl-picker-block {
    margin-top: 1.25rem;
    padding-top: 1.1rem;
    border-top: 1px solid var(--hl-line);
  }

  .hl-path-chooser {
    margin-top: 1.35rem;
    padding-top: 1.1rem;
    border-top: 1px solid var(--hl-line);
  }

  .hl-path-intro {
    max-width: 62ch;
    margin: 0.35rem 0 0;
    color: var(--hl-muted);
    font-size: 0.72rem;
    line-height: 1.5;
  }

  .hl-path-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.45rem;
    margin-top: 0.65rem;
  }

  .hl-path-option {
    display: grid;
    min-height: 4.6rem;
    align-content: start;
    gap: 0.2rem;
    padding: 0.6rem 0.7rem;
    border: 1px solid var(--hl-line-strong);
    border-radius: 0.6rem;
    background: color-mix(in srgb, var(--hl-navy) 40%, transparent);
    color: var(--hl-paper);
    cursor: pointer;
    outline: none;
    text-align: left;
    transition:
      border-color 150ms ease,
      background-color 150ms ease;
  }

  .hl-path-option:hover:not(:disabled) {
    border-color: var(--hl-focus);
  }

  .hl-path-option:focus-visible {
    outline: 3px solid var(--hl-focus);
    outline-offset: 2px;
  }

  .hl-path-option[aria-pressed='true'] {
    border-color: var(--hl-gold);
    background: color-mix(in srgb, var(--hl-gold) 12%, transparent);
  }

  .hl-path-option:disabled {
    cursor: not-allowed;
    opacity: 0.45;
  }

  .hl-path-option-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.4rem;
  }

  .hl-path-option-label {
    font-family: var(--font-display);
    font-size: 1rem;
    font-weight: 800;
    line-height: 1.1;
    text-transform: uppercase;
  }

  .hl-path-option-tag {
    color: var(--hl-focus);
    font-family: var(--font-mono);
    font-size: 0.5rem;
    letter-spacing: 0.06em;
    line-height: 1.3;
    text-align: right;
    text-transform: uppercase;
  }

  .hl-path-option-note {
    color: var(--hl-muted);
    font-size: 0.64rem;
    line-height: 1.35;
  }

  .hl-path-option-limit {
    color: var(--hl-gold);
    font-family: var(--font-mono);
    font-size: 0.54rem;
    letter-spacing: 0.03em;
    line-height: 1.3;
  }

  .hl-path-age-note {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem 0.5rem;
    margin: 0.55rem 0 0;
    color: var(--hl-muted);
    font-size: 0.66rem;
    line-height: 1.4;
  }

  .hl-path-age-note[data-state='warn'] {
    color: var(--hl-gold);
  }

  .hl-path-age-warning {
    color: var(--hl-gold);
  }

  .hl-build-notice {
    margin: 0.65rem 0 0;
    padding: 0.55rem 0.65rem;
    border: 1px solid color-mix(in srgb, var(--hl-gold) 40%, var(--hl-line));
    border-radius: 0.55rem;
    background: color-mix(in srgb, var(--hl-gold) 7%, transparent);
    color: var(--hl-paper);
    font-size: 0.7rem;
    line-height: 1.45;
  }

  .hl-path {
    display: grid;
    gap: 0.7rem;
    margin-top: 0.9rem;
    padding: 0.8rem;
    border: 1px solid var(--hl-line-strong);
    border-radius: 0.7rem;
    background:
      linear-gradient(150deg, color-mix(in srgb, var(--hl-gold) 6%, transparent), transparent 50%),
      color-mix(in srgb, var(--hl-panel) 88%, var(--hl-navy));
  }

  .hl-path-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.3rem 0.6rem;
  }

  .hl-path-head h3 {
    margin: 0;
    color: var(--hl-paper);
    font-family: var(--font-display);
    font-size: 1.3rem;
    font-weight: 900;
    letter-spacing: 0.01em;
    line-height: 1.05;
    text-transform: uppercase;
  }

  .hl-path-note,
  .hl-path-runway {
    max-width: 66ch;
    margin: 0;
    color: var(--hl-muted);
    font-size: 0.7rem;
    line-height: 1.5;
  }

  .hl-path-runway {
    color: var(--hl-paper);
  }

  .hl-path-facts {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.5rem;
    margin: 0;
  }

  .hl-path-facts > div {
    display: grid;
    gap: 0.1rem;
    min-width: 0;
    padding: 0.5rem 0.55rem;
    border: 1px solid var(--hl-line);
    border-radius: 0.5rem;
    background: color-mix(in srgb, var(--hl-navy) 30%, transparent);
  }

  .hl-path-facts dt {
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.52rem;
    letter-spacing: 0.06em;
    line-height: 1.3;
    text-transform: uppercase;
  }

  .hl-path-facts dd {
    margin: 0;
    color: var(--hl-paper);
    font-size: 0.72rem;
    font-weight: 600;
    line-height: 1.3;
    overflow-wrap: anywhere;
  }

  .hl-standout {
    display: grid;
    gap: 0.25rem;
    padding-top: 0.6rem;
    border-top: 1px solid var(--hl-line);
  }

  .hl-standout-label {
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.58rem;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .hl-standout-note {
    margin: 0;
    color: var(--hl-muted);
    font-size: 0.64rem;
    line-height: 1.4;
  }

  .hl-select {
    width: 100%;
    min-height: 2.75rem;
    padding: 0.4rem 0.55rem;
    border: 1px solid var(--hl-line-strong);
    border-radius: 0.5rem;
    background: color-mix(in srgb, var(--hl-navy) 55%, var(--hl-panel));
    color: var(--hl-paper);
    font-family: var(--font-sans);
    font-size: 0.82rem;
    outline: none;
  }

  .hl-select:focus-visible {
    border-color: var(--hl-focus);
    outline: 3px solid var(--hl-focus);
    outline-offset: 1px;
  }

  .hl-select:disabled {
    cursor: not-allowed;
    opacity: 0.55;
  }

  .hl-breakers {
    min-width: 0;
    margin: 0;
    padding: 0.7rem 0 0;
    border: 0;
    border-top: 1px solid var(--hl-line);
  }

  .hl-breakers-intro {
    max-width: 66ch;
    margin: 0.35rem 0 0;
    color: var(--hl-muted);
    font-size: 0.66rem;
    line-height: 1.45;
  }

  .hl-breaker-slots {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.45rem;
    margin-top: 0.55rem;
  }

  .hl-breaker-slot {
    display: grid;
    min-width: 0;
    align-content: start;
    gap: 0.25rem;
  }

  .hl-breaker-slot-label {
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.54rem;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }

  .hl-breaker-slot-cap {
    color: var(--hl-gold);
    font-family: var(--font-mono);
    font-size: 0.55rem;
    letter-spacing: 0.02em;
    line-height: 1.3;
    overflow-wrap: anywhere;
  }

  .hl-readiness {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    margin-top: -0.1rem;
    padding-bottom: 0.35rem;
  }

  .hl-readiness-label {
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.5rem;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }

  .hl-readiness-track {
    display: block;
    height: 0.3rem;
    flex: 1 1 auto;
    overflow: hidden;
    border-radius: 999px;
    background: color-mix(in srgb, var(--hl-navy) 72%, var(--hl-line));
  }

  .hl-readiness-track span {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: linear-gradient(90deg, var(--hl-blue), var(--hl-focus));
  }

  .hl-readiness-value {
    color: var(--hl-paper);
    font-family: var(--font-mono);
    font-size: 0.55rem;
    font-variant-numeric: tabular-nums;
  }

  .hl-stage-note {
    margin: 1rem 0 0;
    padding-top: 0.85rem;
    border-top: 1px solid var(--hl-line);
    color: var(--hl-muted);
    font-size: 0.72rem;
    line-height: 1.5;
  }

  .hl-fieldset {
    min-width: 0;
    margin: 1.15rem 0 0;
    padding: 0;
    border: 0;
  }

  .hl-fieldset-title {
    padding: 0;
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.6rem;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .hl-position-grid {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: 0.45rem;
    margin-top: 0.5rem;
  }

  .hl-position {
    display: grid;
    min-height: 4.2rem;
    align-content: center;
    gap: 0.2rem;
    padding: 0.5rem;
    border: 1px solid var(--hl-line-strong);
    border-radius: 0.6rem;
    background: color-mix(in srgb, var(--hl-navy) 40%, transparent);
    color: var(--hl-paper);
    cursor: pointer;
    outline: none;
    text-align: center;
    transition:
      border-color 150ms ease,
      background-color 150ms ease;
  }

  .hl-position:hover:not(:disabled) {
    border-color: var(--hl-focus);
  }

  .hl-position:focus-visible {
    outline: 3px solid var(--hl-focus);
    outline-offset: 2px;
  }

  .hl-position[aria-pressed='true'] {
    border-color: var(--hl-gold);
    background: color-mix(in srgb, var(--hl-gold) 12%, transparent);
  }

  .hl-position:disabled {
    cursor: not-allowed;
    opacity: 0.45;
  }

  .hl-position-label {
    font-family: var(--font-display);
    font-size: 0.95rem;
    font-weight: 800;
    line-height: 1.1;
    text-transform: uppercase;
  }

  .hl-position-note {
    color: var(--hl-muted);
    font-size: 0.56rem;
    line-height: 1.3;
  }

  .hl-measure-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.75rem;
    margin-top: 1rem;
  }

  .hl-measure {
    display: grid;
    align-content: start;
    gap: 0.35rem;
    padding: 0.7rem;
    border: 1px solid var(--hl-line);
    border-radius: 0.6rem;
    background: color-mix(in srgb, var(--hl-navy) 30%, transparent);
  }

  .hl-measure-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .hl-measure-label {
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.58rem;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .hl-measure-head strong {
    color: var(--hl-paper);
    font-family: var(--font-mono);
    font-size: 0.78rem;
    font-variant-numeric: tabular-nums;
  }

  .hl-measure-fixed {
    margin: 0;
    color: var(--hl-muted);
    font-size: 0.66rem;
    line-height: 1.4;
  }

  .hl-range {
    width: 100%;
    min-height: 1.4rem;
  }

  .hl-budget {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 0.55rem;
    margin-top: 1rem;
    padding: 0.75rem;
    border: 1px solid var(--hl-line-strong);
    border-radius: 0.7rem;
    background: color-mix(in srgb, var(--hl-navy) 38%, transparent);
  }

  .hl-budget-metric {
    display: grid;
    gap: 0.1rem;
    min-width: 0;
  }

  .hl-budget-metric > span {
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.55rem;
    letter-spacing: 0.05em;
    line-height: 1.3;
    text-transform: uppercase;
  }

  .hl-budget-metric strong {
    color: var(--hl-paper);
    font-family: var(--font-display);
    font-size: 1.4rem;
    font-weight: 900;
    letter-spacing: 0.01em;
    line-height: 1;
  }

  .hl-budget-metric--primary strong {
    color: var(--hl-focus);
  }

  .hl-budget-metric small {
    color: var(--hl-muted);
    font-family: var(--font-sans);
    font-size: 0.6rem;
    font-weight: 500;
    letter-spacing: 0;
  }

  .hl-budget-bar {
    grid-column: 1 / -1;
    height: 0.4rem;
    overflow: hidden;
    border-radius: 999px;
    background: color-mix(in srgb, var(--hl-navy) 72%, var(--hl-line));
  }

  .hl-budget-bar span {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: linear-gradient(90deg, var(--hl-blue), var(--hl-focus));
  }

  .hl-budget-note {
    margin: 0.55rem 0 0;
    color: var(--hl-muted);
    font-size: 0.7rem;
    line-height: 1.5;
  }

  .hl-rating-groups {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.65rem;
    margin-top: 0.9rem;
  }

  .hl-rating-group {
    min-width: 0;
    padding: 0.7rem 0.75rem;
    border: 1px solid var(--hl-line);
    border-radius: 0.7rem;
    background: color-mix(in srgb, var(--hl-panel) 82%, var(--hl-navy));
  }

  .hl-rating-group-head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.3rem 0.6rem;
    padding-bottom: 0.4rem;
  }

  .hl-rating-group-head h3 {
    margin: 0;
    color: var(--hl-paper);
    font-family: var(--font-display);
    font-size: 0.92rem;
    font-weight: 800;
    letter-spacing: 0.03em;
    text-transform: uppercase;
  }

  .hl-rating-group-head span {
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.55rem;
    letter-spacing: 0.03em;
  }

  .hl-rating-list {
    display: grid;
  }

  .hl-playstyle {
    margin-top: 0.9rem;
    padding: 0.9rem;
    border: 1px solid var(--hl-line-strong);
    border-radius: 0.75rem;
    background: color-mix(in srgb, var(--hl-navy) 30%, transparent);
  }

  .hl-playstyle-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.4rem 0.7rem;
  }

  .hl-playstyle-head h3 {
    margin: 0;
    color: var(--hl-paper);
    font-family: var(--font-display);
    font-size: 1.05rem;
    font-weight: 800;
    letter-spacing: 0.02em;
    text-transform: uppercase;
  }

  .hl-playstyle-note {
    margin: 0.45rem 0 0;
    color: var(--hl-muted);
    font-size: 0.72rem;
    line-height: 1.5;
  }

  :global(.hl-tradeoff) {
    margin-top: 0.85rem;
  }

  .hl-assessment {
    display: grid;
    gap: 0.85rem;
    margin-top: 1.15rem;
    padding: 0.9rem;
    border: 1px solid var(--hl-line-strong);
    border-radius: 0.75rem;
    background: color-mix(in srgb, var(--hl-navy) 30%, transparent);
  }

  .hl-assessment-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.75rem;
    padding-bottom: 0.7rem;
    border-bottom: 1px solid var(--hl-line);
  }

  .hl-assessment-head h3 {
    margin: 0.12rem 0 0;
    color: var(--hl-paper);
    font-family: var(--font-display);
    font-size: 1.2rem;
    font-weight: 800;
    letter-spacing: 0.01em;
    line-height: 1.05;
    text-transform: uppercase;
  }

  .hl-assessment-intro {
    margin: 0;
    color: var(--hl-muted);
    font-size: 0.72rem;
    line-height: 1.5;
  }

  .hl-assessment-status {
    margin: 0;
    padding: 0.55rem 0.65rem;
    border: 1px solid color-mix(in srgb, var(--hl-focus) 30%, var(--hl-line));
    border-radius: 0.55rem;
    background: color-mix(in srgb, var(--hl-blue) 10%, transparent);
    color: var(--hl-paper);
    font-size: 0.72rem;
    line-height: 1.45;
  }

  .hl-assessment-choices {
    display: grid;
    gap: 0.85rem;
  }

  .hl-assessment-fieldset {
    margin-top: 0;
  }

  .hl-assessment-options {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.4rem;
    margin-top: 0.5rem;
  }

  .hl-assessment-option {
    display: grid;
    min-height: 3.1rem;
    align-content: center;
    gap: 0.15rem;
    padding: 0.5rem 0.55rem;
    border: 1px solid var(--hl-line-strong);
    border-radius: 0.55rem;
    background: color-mix(in srgb, var(--hl-navy) 45%, transparent);
    color: var(--hl-paper);
    cursor: pointer;
    outline: none;
    text-align: left;
    transition:
      border-color 150ms ease,
      background-color 150ms ease;
  }

  .hl-assessment-option:hover:not(:disabled) {
    border-color: var(--hl-focus);
  }

  .hl-assessment-option:focus-visible {
    outline: 3px solid var(--hl-focus);
    outline-offset: 2px;
  }

  .hl-assessment-option[aria-pressed='true'] {
    border-color: var(--hl-gold);
    background: color-mix(in srgb, var(--hl-gold) 12%, transparent);
  }

  .hl-assessment-option:disabled {
    cursor: not-allowed;
    opacity: 0.5;
  }

  .hl-assessment-option-label {
    font-family: var(--font-display);
    font-size: 0.82rem;
    font-weight: 800;
    letter-spacing: 0.02em;
    line-height: 1.15;
    text-transform: uppercase;
  }

  .hl-assessment-option-note {
    color: var(--hl-muted);
    font-size: 0.56rem;
    line-height: 1.3;
  }

  .hl-assessment-skip {
    display: grid;
    gap: 0.1rem;
    margin-top: 0.45rem;
    padding: 0.45rem 0.55rem;
    border: 1px dashed var(--hl-line-strong);
    border-radius: 0.55rem;
    background: transparent;
    color: var(--hl-paper);
    cursor: pointer;
    font-family: var(--font-display);
    font-size: 0.72rem;
    font-weight: 700;
    letter-spacing: 0.02em;
    line-height: 1.2;
    text-align: left;
    text-transform: uppercase;
  }

  .hl-assessment-skip span {
    color: var(--hl-muted);
    font-family: var(--font-sans);
    font-size: 0.56rem;
    font-weight: 400;
    letter-spacing: 0;
    line-height: 1.3;
    text-transform: none;
  }

  .hl-assessment-skip:hover:not(:disabled),
  .hl-assessment-skip[aria-pressed='true'] {
    border-color: var(--hl-gold);
    background: color-mix(in srgb, var(--hl-gold) 8%, transparent);
  }

  .hl-assessment-skip:focus-visible {
    outline: 3px solid var(--hl-focus);
    outline-offset: 2px;
  }

  .hl-assessment-skip:disabled {
    cursor: not-allowed;
    opacity: 0.5;
  }

  .hl-assessment-estimate {
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.5rem;
    letter-spacing: 0.08em;
    line-height: 1.3;
    text-transform: uppercase;
  }

  .hl-assessment-reads {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.6rem;
  }

  .hl-assessment-read {
    display: grid;
    gap: 0.25rem;
    align-content: start;
    padding: 0.7rem;
    border: 1px solid var(--hl-line);
    border-radius: 0.6rem;
    background: color-mix(in srgb, var(--hl-panel) 82%, var(--hl-navy));
  }

  .hl-assessment-read-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .hl-assessment-read-value {
    color: var(--hl-gold);
    font-family: var(--font-display);
    font-size: 1.9rem;
    font-weight: 900;
    letter-spacing: 0.01em;
    line-height: 0.9;
  }

  .hl-assessment-read-note {
    margin: 0;
    color: var(--hl-muted);
    font-size: 0.64rem;
    line-height: 1.4;
  }

  .hl-assessment-metrics {
    display: grid;
    gap: 0.22rem;
    margin: 0.2rem 0 0;
    padding-top: 0.4rem;
    border-top: 1px solid var(--hl-line);
  }

  .hl-assessment-metrics > div {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.4rem;
  }

  .hl-assessment-metrics dt {
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.55rem;
    letter-spacing: 0.04em;
    line-height: 1.35;
    text-transform: uppercase;
  }

  .hl-assessment-metrics dd {
    margin: 0;
    color: var(--hl-paper);
    font-family: var(--font-mono);
    font-size: 0.68rem;
    font-variant-numeric: tabular-nums;
  }

  .hl-assessment-update {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    gap: 0.6rem;
    padding: 0.7rem;
    border: 1px solid color-mix(in srgb, var(--hl-gold) 30%, var(--hl-line));
    border-radius: 0.6rem;
    background: color-mix(in srgb, var(--hl-gold) 5%, transparent);
  }

  .hl-assessment-update-copy p {
    margin: 0.15rem 0 0;
    color: var(--hl-paper);
    font-size: 0.72rem;
    line-height: 1.45;
  }

  .hl-assessment-update-copy .hl-assessment-update-note {
    color: var(--hl-muted);
    font-size: 0.64rem;
  }

  .hl-assessment-adjustment {
    display: grid;
    justify-items: center;
    padding: 0.35rem 0.55rem;
    border: 1px solid var(--hl-line-strong);
    border-radius: 0.5rem;
    background: color-mix(in srgb, var(--hl-navy) 55%, transparent);
  }

  .hl-assessment-adjustment strong {
    color: var(--hl-gold);
    font-family: var(--font-display);
    font-size: 1.35rem;
    font-weight: 900;
    line-height: 1;
  }

  .hl-assessment-adjustment span {
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.5rem;
    letter-spacing: 0.06em;
    white-space: nowrap;
    text-transform: uppercase;
  }

  .hl-assessment-projection {
    display: flex;
    grid-column: 1 / -1;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.25rem 0.6rem;
    padding-top: 0.55rem;
    border-top: 1px solid var(--hl-line);
  }

  .hl-scout-range-label {
    color: var(--hl-muted);
    font-size: 0.62rem;
    font-weight: 600;
    line-height: 1.3;
  }

  .hl-assessment-projection strong {
    color: var(--hl-gold);
    font-family: var(--font-display);
    font-size: 1.1rem;
    font-weight: 900;
    line-height: 1.1;
    text-transform: uppercase;
  }

  .hl-assessment-fits {
    display: grid;
    gap: 0.45rem;
    padding-top: 0.75rem;
    border-top: 1px solid var(--hl-line);
  }

  .hl-assessment-fits-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .hl-assessment-fits h4 {
    margin: 0;
    color: var(--hl-paper);
    font-family: var(--font-display);
    font-size: 0.9rem;
    font-weight: 800;
    letter-spacing: 0.03em;
    line-height: 1.2;
    text-transform: uppercase;
  }

  .hl-assessment-fits ul {
    display: grid;
    gap: 0.3rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .hl-assessment-fits li {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.25rem 0.6rem;
    padding: 0.45rem 0.55rem;
    border: 1px solid var(--hl-line);
    border-radius: 0.5rem;
    background: color-mix(in srgb, var(--hl-navy) 26%, transparent);
  }

  .hl-team-fit-name {
    min-width: 0;
    color: var(--hl-paper);
    font-size: 0.72rem;
    font-weight: 700;
    line-height: 1.3;
    overflow-wrap: anywhere;
  }

  .hl-team-fit-abbreviation {
    margin-left: 0.3rem;
    color: var(--hl-focus);
    font-family: var(--font-mono);
    font-size: 0.56rem;
    font-weight: 400;
    letter-spacing: 0.04em;
  }

  .hl-team-fit-close-look {
    margin-left: 0.35rem;
    padding: 0.05rem 0.3rem;
    border: 1px solid color-mix(in srgb, var(--hl-gold) 55%, var(--hl-line));
    border-radius: 999px;
    color: var(--hl-gold);
    font-family: var(--font-mono);
    font-size: 0.5rem;
    font-weight: 600;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .hl-team-fit-reason {
    flex-basis: 100%;
    color: var(--hl-muted);
    font-size: 0.6rem;
    line-height: 1.35;
  }

  .hl-assessment-fits li.hl-close-look {
    border-color: color-mix(in srgb, var(--hl-gold) 35%, var(--hl-line));
  }

  .hl-team-fit-stats {
    display: flex;
    flex-wrap: wrap;
    gap: 0.2rem 0.6rem;
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.56rem;
    letter-spacing: 0.02em;
    line-height: 1.35;
    text-transform: uppercase;
  }

  .hl-team-fit-stats strong {
    color: var(--hl-paper);
    font-size: 0.62rem;
    font-variant-numeric: tabular-nums;
  }

  .hl-assessment-updated {
    margin: 0;
    color: var(--hl-muted);
    font-size: 0.6rem;
    line-height: 1.4;
  }

  .hl-draft-reminder {
    margin: 1rem 0 0;
    padding: 0.6rem 0.7rem;
    border: 1px solid color-mix(in srgb, var(--hl-gold) 35%, var(--hl-line));
    border-radius: 0.55rem;
    background: color-mix(in srgb, var(--hl-gold) 6%, transparent);
    color: var(--hl-muted);
    font-size: 0.72rem;
    line-height: 1.5;
  }

  .hl-draft-steps {
    display: grid;
    gap: 0.55rem;
    margin: 1.15rem 0 0;
    padding: 0;
    list-style: none;
  }

  .hl-draft-steps li {
    display: flex;
    align-items: flex-start;
    gap: 0.75rem;
    padding: 0.7rem 0.8rem;
    border: 1px solid var(--hl-line);
    border-radius: 0.65rem;
    background: color-mix(in srgb, var(--hl-navy) 28%, transparent);
  }

  .hl-draft-step-number {
    color: var(--hl-gold);
    font-family: var(--font-display);
    font-size: 1.5rem;
    font-weight: 900;
    line-height: 0.9;
  }

  .hl-draft-steps h3 {
    margin: 0;
    color: var(--hl-paper);
    font-size: 0.82rem;
    font-weight: 700;
    line-height: 1.3;
  }

  .hl-draft-steps p {
    margin: 0.15rem 0 0;
    color: var(--hl-muted);
    font-size: 0.7rem;
    line-height: 1.45;
  }

  .hl-future-summary {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.6rem;
    margin-top: 1rem;
    padding-top: 0.9rem;
    border-top: 1px solid var(--hl-line);
  }

  .hl-future-summary > div {
    display: grid;
    gap: 0.15rem;
    min-width: 0;
  }

  .hl-future-summary strong {
    color: var(--hl-paper);
    font-family: var(--font-display);
    font-size: 1.15rem;
    font-weight: 800;
    line-height: 1.05;
    overflow-wrap: anywhere;
    text-transform: uppercase;
  }

  :global(.hl-validation) {
    margin-top: 0;
  }

  .hl-issue-list {
    display: grid;
    gap: 0.35rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .hl-issue-list li {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.3rem 0.5rem;
    font-size: 0.75rem;
    line-height: 1.45;
  }

  .hl-issue-state {
    padding: 0.1rem 0.35rem;
    border: 1px solid color-mix(in srgb, var(--hl-negative) 40%, transparent);
    border-radius: 0.3rem;
    color: var(--hl-negative);
    font-family: var(--font-mono);
    font-size: 0.52rem;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .hl-issue-list li[data-blocking='false'] .hl-issue-state {
    border-color: color-mix(in srgb, var(--hl-focus) 40%, transparent);
    color: var(--hl-focus);
  }

  .hl-reset-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.85rem;
  }

  .hl-reset-block {
    display: grid;
    align-content: start;
    gap: 0.35rem;
    min-width: 0;
  }

  .hl-reset-block h3 {
    margin: 0;
    font-family: var(--font-display);
    font-size: 1rem;
    font-weight: 800;
    line-height: 1.1;
    text-transform: uppercase;
  }

  .hl-reset-block p {
    margin: 0;
    color: var(--hl-muted);
    font-size: 0.7rem;
    line-height: 1.45;
  }

  .hl-reset-block :global(.ui-btn) {
    justify-self: start;
    margin-top: 0.2rem;
  }

  .hl-actionbar {
    position: fixed;
    z-index: 30;
    right: 0.75rem;
    bottom: calc(0.75rem + env(safe-area-inset-bottom));
    left: 0.75rem;
    display: flex;
    max-width: 87rem;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.85rem;
    margin-inline: auto;
    padding: 0.85rem 1rem;
    border: 1px solid var(--hl-line-strong);
    border-radius: 0.9rem;
    background: color-mix(in srgb, var(--hl-panel) 97%, var(--hl-navy));
    box-shadow: 0 1rem 2.5rem color-mix(in srgb, var(--hl-navy) 72%, transparent);
  }

  @media (min-width: 640px) {
    .hl-actionbar {
      right: 1.5rem;
      left: 1.5rem;
    }
  }

  .hl-action-copy {
    display: grid;
    gap: 0.1rem;
    min-width: 0;
  }

  .hl-action-name {
    color: var(--hl-paper);
    font-family: var(--font-display);
    font-size: 1.25rem;
    font-weight: 900;
    line-height: 1;
    overflow-wrap: anywhere;
    text-transform: uppercase;
  }

  .hl-builder-action-note {
    color: var(--hl-muted);
    font-size: 0.68rem;
    line-height: 1.4;
  }

  .hl-action-buttons {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
  }

  .hl-action-buttons :global(.ui-btn[data-tone='primary']) {
    min-width: 14rem;
  }

  :global(.hl-stage-card) {
    animation: hl-stage-in 200ms ease-out;
  }

  @keyframes hl-stage-in {
    from {
      opacity: 0;
      transform: translateY(6px);
    }
    to {
      opacity: 1;
      transform: none;
    }
  }

  .hl-meter-legend {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.3rem 0.85rem;
    margin: 0.55rem 0 0;
    color: var(--hl-muted);
    font-size: 0.66rem;
    line-height: 1.45;
  }

  .hl-meter-legend-item {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
  }

  .hl-meter-swatch {
    display: inline-block;
    width: 1.1rem;
    height: 0.3rem;
    flex: none;
    border-radius: 999px;
  }

  .hl-meter-swatch--now {
    background: linear-gradient(90deg, var(--hl-blue), var(--hl-focus));
  }

  .hl-meter-swatch--cap {
    position: relative;
    background: color-mix(in srgb, var(--hl-navy) 72%, var(--hl-line));
  }

  .hl-meter-swatch--cap::after {
    position: absolute;
    top: -0.14rem;
    bottom: -0.14rem;
    left: 62%;
    width: 2px;
    margin-left: -1px;
    border-radius: 1px;
    background: var(--hl-gold);
    content: '';
  }

  .hl-group-spent {
    height: 0.25rem;
    overflow: hidden;
    border-radius: 999px;
    background: color-mix(in srgb, var(--hl-navy) 72%, var(--hl-line));
  }

  .hl-group-spent span {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: var(--hl-gold);
    transition: width 180ms ease;
  }

  .hl-budget-bar span,
  .hl-action-budget-bar span {
    transition: width 180ms ease;
  }

  .hl-action-budget {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    min-width: 0;
  }

  .hl-action-budget-main {
    display: grid;
    gap: 0.05rem;
    min-width: 0;
  }

  .hl-action-budget-main strong {
    color: var(--hl-focus);
    font-family: var(--font-display);
    font-size: 1.3rem;
    font-weight: 900;
    line-height: 1;
    white-space: nowrap;
  }

  .hl-action-budget-main strong small {
    color: var(--hl-muted);
    font-family: var(--font-sans);
    font-size: 0.6rem;
    font-weight: 500;
  }

  .hl-action-budget-main > span {
    color: var(--hl-muted);
    font-size: 0.62rem;
    line-height: 1.3;
    white-space: nowrap;
  }

  .hl-action-budget-bar {
    display: block;
    width: 6.5rem;
    height: 0.4rem;
    flex: none;
    overflow: hidden;
    border-radius: 999px;
    background: color-mix(in srgb, var(--hl-navy) 72%, var(--hl-line));
  }

  .hl-action-budget-bar > span {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: linear-gradient(90deg, var(--hl-blue), var(--hl-focus));
  }

  .hl-action-ovr {
    display: grid;
    flex: none;
    justify-items: center;
    padding: 0.25rem 0.45rem;
    border: 1px solid color-mix(in srgb, var(--hl-gold) 60%, var(--hl-line));
    border-radius: 0.5rem;
    background: color-mix(in srgb, var(--hl-navy) 82%, transparent);
  }

  .hl-action-ovr strong {
    color: var(--hl-gold);
    font-family: var(--font-display);
    font-size: 1.05rem;
    font-weight: 900;
    line-height: 0.9;
  }

  .hl-action-ovr span {
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.45rem;
    letter-spacing: 0.1em;
  }

  @media (max-width: 1200px) {
    .hl-rating-groups {
      grid-template-columns: 1fr;
    }
  }

  @media (max-width: 760px) {
    .hl-breaker-slots {
      grid-template-columns: 1fr;
    }
  }

  @media (max-width: 1100px) {
    .hl-builder-grid {
      grid-template-areas:
        'editor athlete'
        'editor scout';
      grid-template-columns: minmax(0, 1fr) minmax(17rem, 20rem);
    }

    .hl-athlete {
      align-self: start;
    }
  }

  @media (max-width: 900px) {
    .hl-builder-grid {
      grid-template-areas:
        'editor'
        'athlete'
        'scout';
      grid-template-columns: minmax(0, 1fr);
    }

    .hl-step-summary {
      display: none;
    }

    .hl-step {
      min-height: 3rem;
      gap: 0.35rem;
      padding: 0.45rem 0.4rem;
    }

    .hl-step-label {
      font-size: 0.76rem;
    }

    .hl-step-number {
      width: 1.45rem;
      height: 1.45rem;
      font-size: 0.58rem;
    }

    .hl-athlete {
      grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr);
    }

    .hl-athlete-visual {
      min-height: 13rem;
      border-right: 1px solid var(--hl-line);
      border-bottom: 0;
    }

    :global(.hl-athlete-photo) {
      min-height: 13rem;
    }

    .hl-athlete-copy {
      align-content: start;
    }

    .hl-athlete-facts {
      grid-column: 1 / -1;
      border-top: 1px solid var(--hl-line);
    }
  }

  @media (max-width: 560px) {
    .hl-builder-world {
      padding-bottom: calc(11.5rem + env(safe-area-inset-bottom));
    }

    .hl-entry {
      padding: 0.8rem;
    }

    .hl-stepper {
      padding: 0.3rem;
    }

    .hl-stepper ol {
      gap: 0.1rem;
    }

    .hl-step {
      display: grid;
      justify-items: center;
      padding: 0.4rem 0.2rem;
      text-align: center;
    }

    .hl-step-copy {
      justify-items: center;
    }

    .hl-step-label {
      font-size: 0.64rem;
      line-height: 1.15;
    }

    .hl-form-grid {
      grid-template-columns: 1fr;
    }

    .hl-field--short {
      max-width: none;
    }

    .hl-position-grid {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }

    .hl-path-grid,
    .hl-breaker-slots {
      grid-template-columns: 1fr;
    }

    .hl-path-facts {
      grid-template-columns: 1fr;
    }

    .hl-measure-grid {
      grid-template-columns: 1fr;
    }

    .hl-budget {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    .hl-assessment {
      padding: 0.75rem;
    }

    .hl-assessment-options {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    .hl-assessment-reads,
    .hl-assessment-update {
      grid-template-columns: 1fr;
    }

    .hl-assessment-adjustment {
      grid-auto-flow: column;
      align-items: baseline;
      justify-items: start;
      justify-self: start;
      gap: 0.35rem;
    }

    .hl-future-summary {
      grid-template-columns: 1fr;
    }

    .hl-athlete {
      grid-template-columns: minmax(0, 1fr);
    }

    .hl-athlete-visual {
      min-height: 12rem;
      border-right: 0;
      border-bottom: 1px solid var(--hl-line);
    }

    :global(.hl-athlete-photo) {
      min-height: 12rem;
    }

    .hl-athlete-facts {
      border-top: 0;
    }

    .hl-reset-grid {
      grid-template-columns: 1fr;
    }

    .hl-actionbar {
      align-items: center;
      gap: 0.5rem;
      padding: 0.65rem 0.7rem;
    }

    .hl-action-copy {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      gap: 0.15rem 0.5rem;
    }

    .hl-action-budget {
      flex: 1 1 100%;
      min-width: 0;
    }

    .hl-action-budget-bar {
      flex: 1 1 auto;
      width: auto;
      min-width: 3rem;
    }

    .hl-action-name {
      display: none;
    }

    .hl-action-buttons {
      display: flex;
      width: 100%;
      align-items: center;
      gap: 0.4rem;
    }

    .hl-action-buttons :global(.ui-btn) {
      width: auto;
    }

    .hl-action-buttons :global(.ui-btn[data-tone='primary']) {
      min-width: 0;
      flex: 1 1 auto;
    }
  }

  @media (max-width: 380px) {
    .hl-assessment-options {
      grid-template-columns: 1fr;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .hl-step,
    .hl-position,
    .hl-assessment-option,
    .hl-budget-bar span,
    .hl-action-budget-bar > span,
    .hl-group-spent span {
      transition: none;
    }

    :global(.hl-stage-card) {
      animation: none;
    }
  }
</style>
