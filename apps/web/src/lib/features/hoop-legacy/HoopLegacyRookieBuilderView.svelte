<script lang="ts">
  import { ArrowLeft, ArrowRight, CircleAlert, RefreshCw, RotateCcw, Trophy } from '@lucide/svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Disclosure from '#lib/components/ui/Disclosure.svelte';
  import PageHeader from '#lib/components/ui/PageHeader.svelte';
  import PageShell from '#lib/components/ui/PageShell.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import PortraitPicker from '#lib/components/basketball/PortraitPicker.svelte';
  import HoopLegacyCourtLines from './HoopLegacyCourtLines.svelte';
  import HoopLegacyRatingControl from './HoopLegacyRatingControl.svelte';
  import HoopLegacyScoutingPanel from './HoopLegacyScoutingPanel.svelte';
  import {
    HOOP_LEGACY_BUILDER_STAGES,
    hoopLegacyBlockingIssues,
    hoopLegacyBuilderStage,
    hoopLegacyIssueForField,
    hoopLegacyNextBuilderStage,
    hoopLegacyPreviousBuilderStage,
    hoopLegacyStageIndex,
    type HoopLegacyBuilderViewProps,
    type HoopLegacyMeasurementInputView,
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
    onMeasurementChange,
    onRatingChange,
    onPortraitSelect,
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
  const portraitAlt = $derived(portrait.alt ?? `Portrait of ${displayName}`);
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
      return `${String(budget.remaining)} of ${String(budget.total)} build points remaining.`;
    }
    if (stage === 'future') return 'Your draft estimates are set. Enter the draft when ready.';
    return stageView.summary;
  });
  const actionDescription = $derived(
    !validation.valid && blockingIssues.length > 0
      ? 'hl-builder-issues hl-builder-action-note'
      : 'hl-builder-action-note',
  );
  const budgetProgress = $derived(
    budget.total <= 0
      ? '0%'
      : `${String(Math.min(100, Math.max(0, (budget.spent / budget.total) * 100)))}%`,
  );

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
  <PageShell as="section" width="full" padding="lg" aria-label="The Rise rookie builder">
    <PageHeader
      eyebrow="Hoop Legacy · The Rise"
      title="Build your prospect"
      description="Four decisions take an unknown name to draft night. Every change is graded by live scouting."
    >
      {#snippet actions()}
        {#if leagueLabel}
          <Badge tone="accent">{leagueLabel}</Badge>
        {/if}
      {/snippet}
    </PageHeader>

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
                <strong>{budget.remaining} <small>/ {budget.total} pts</small></strong>
              </div>
              <div class="hl-budget-metric">
                <span>Total spent</span>
                <strong>{budget.spent} <small>pts</small></strong>
              </div>
              <div class="hl-budget-metric">
                <span>Attribute cap</span>
                <strong>{budget.ratingCap} <small>per rating</small></strong>
              </div>
              <div class="hl-budget-metric">
                <span>Base range</span>
                <strong>{budget.ratingRange.min}–{budget.ratingRange.max}</strong>
              </div>
              <div class="hl-budget-bar" aria-hidden="true">
                <span style:width={budgetProgress}></span>
              </div>
            </div>
            <p class="hl-budget-note">{budget.note}</p>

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
                Your build is on the board. Draft range and potential are estimates; team needs and
                the order decide the rest.
              </p>
            </div>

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
          {#if portrait.src}
            <img
              class="hl-athlete-photo"
              src={portrait.src}
              alt={portraitAlt}
              loading="eager"
              fetchpriority="high"
              decoding="async"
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

  .hl-athlete-photo {
    position: relative;
    z-index: 1;
    width: 100%;
    height: 100%;
    min-height: 15rem;
    object-fit: cover;
    object-position: top center;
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

  :global(.hl-tradeoff) {
    margin-top: 0.85rem;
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

  @media (max-width: 1200px) {
    .hl-rating-groups {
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

    .hl-athlete-photo {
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
      padding-bottom: calc(9rem + env(safe-area-inset-bottom));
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

    .hl-measure-grid {
      grid-template-columns: 1fr;
    }

    .hl-budget {
      grid-template-columns: repeat(2, minmax(0, 1fr));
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

    .hl-athlete-photo {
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

  @media (prefers-reduced-motion: reduce) {
    .hl-step,
    .hl-position {
      transition: none;
    }
  }
</style>
