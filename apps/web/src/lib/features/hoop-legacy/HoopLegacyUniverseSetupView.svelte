<script lang="ts">
  import { ArrowRight, Check, RefreshCw } from '@lucide/svelte';
  import PlayerFace from '#lib/components/PlayerFace.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import PageHeader from '#lib/components/ui/PageHeader.svelte';
  import PageShell from '#lib/components/ui/PageShell.svelte';
  import HoopLegacyCourtLines from './HoopLegacyCourtLines.svelte';
  import {
    hoopLegacyCareerModeLabel,
    hoopLegacyEraSeasonCountLabel,
    hoopLegacyEraSeasonRange,
    hoopLegacySelectedEra,
    type HoopLegacyCareerModeId,
    type HoopLegacyEraOptionView,
    type HoopLegacySetupAction,
    type HoopLegacyUniverseSetupViewProps,
  } from './hoop-legacy-setup-view.js';
  import './hoop-legacy-theme.css';

  let {
    eras,
    selectedEraId,
    manifest,
    careerModes = [],
    selectedCareerMode = 'rise',
    stories = [],
    selectedStoryId = null,
    selectedObjectiveIds = [],
    busy = false,
    busyLabel = 'Preparing the league snapshot…',
    error = null,
    onSelectEra,
    onSelectCareerMode,
    onSelectStory,
    onToggleObjective,
    onContinue,
    onRetry,
    onBack,
  }: HoopLegacyUniverseSetupViewProps = $props();

  const selected = $derived(hoopLegacySelectedEra(eras, selectedEraId));
  const selectedMode = $derived(careerModes.find((mode) => mode.id === selectedCareerMode) ?? null);
  const selectedStory = $derived(stories.find((story) => story.id === selectedStoryId) ?? null);
  const needsStory = $derived(selectedCareerMode === 'origin-stories' && selectedStory === null);
  const canContinue = $derived(
    selected !== null && selected.available !== false && !needsStory && !busy,
  );
  const statusMessage = $derived.by(() => {
    if (busy) return busyLabel;
    if (selected === null) return 'Choose an era to continue.';
    if (selected.available === false) {
      return 'This era is unavailable. Choose another era to continue.';
    }
    if (needsStory) return 'Choose an origin story to continue.';
    return '';
  });
  const modeLabel = $derived(hoopLegacyCareerModeLabel(selectedCareerMode));

  function selectMode(mode: HoopLegacyCareerModeId): void {
    if (busy) return;
    onSelectCareerMode?.(mode);
  }

  function selectStory(storyId: string): void {
    if (busy || onSelectStory === undefined) return;
    onSelectStory(storyId as Parameters<NonNullable<typeof onSelectStory>>[0]);
  }

  function toggleObjective(objectiveId: string): void {
    if (busy) return;
    onToggleObjective?.(objectiveId);
  }

  function run(action: HoopLegacySetupAction | undefined): void {
    if (action !== undefined) void action();
  }

  function initialsOf(displayName: string): string {
    return displayName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0] ?? '')
      .join('')
      .toUpperCase();
  }
</script>

<div class="hl-world hl-setup-world">
  <PageShell as="section" width="xl" padding="lg" aria-label="Hoop Legacy universe setup">
    <PageHeader
      eyebrow="Hoop Legacy · Universe setup"
      title="Set up your universe"
      description="Pick the career path and the season that begin your run. Every universe opens on a draft boundary."
    >
      {#snippet actions()}
        <Badge tone="primary">30-team league</Badge>
      {/snippet}
    </PageHeader>

    {#if careerModes.length > 0}
      <section class="hl-path" aria-labelledby="hl-path-title">
        <div class="hl-path-head">
          <span class="hl-kicker">Career path</span>
          <h2 id="hl-path-title">Choose how you enter the league</h2>
          <p>
            The Rise is the standard path. The Lab saves a custom league with no budget limit.
            Origin Stories begin from a fictional prospect with a written backstory.
          </p>
        </div>

        <div class="hl-path-grid" role="radiogroup" aria-label="Career path">
          {#each careerModes as mode (mode.id)}
            {@const isSelected = mode.id === selectedCareerMode}
            <label class="hl-path-card" data-selected={isSelected} data-mode={mode.id}>
              <input
                class="hl-path-input"
                type="radio"
                name="hoop-legacy-career-mode"
                value={mode.id}
                checked={isSelected}
                disabled={busy}
                onchange={() => selectMode(mode.id)}
              />
              <span class="hl-path-top">
                <span class="hl-path-label">{mode.label}</span>
                <span
                  class="hl-path-classification"
                  data-classification={mode.id === 'lab' ? 'custom' : 'standard'}
                >
                  {mode.classificationLabel}
                </span>
                {#if isSelected}
                  <span class="hl-path-selected" aria-hidden="true">Selected</span>
                {/if}
              </span>
              <span class="hl-path-description">{mode.description}</span>
              <span class="hl-path-detail">{mode.detail}</span>
            </label>
          {/each}
        </div>

        {#if selectedCareerMode === 'origin-stories'}
          <div class="hl-story-block">
            <div class="hl-story-head">
              <h3>Fictional origin stories</h3>
              <p>Pick the backstory that starts your build. You can still edit the prospect.</p>
            </div>
            <div class="hl-story-grid" role="group" aria-label="Origin story">
              {#each stories as story (story.id)}
                {@const isSelected = story.id === selectedStoryId}
                <button
                  type="button"
                  class="hl-story"
                  aria-pressed={isSelected}
                  disabled={busy}
                  onclick={() => selectStory(story.id)}
                >
                  <span class="hl-story-top">
                    <span class="hl-story-title">{story.title}</span>
                    <span
                      class="hl-path-classification"
                      data-classification={story.classificationLabel === 'Custom league'
                        ? 'custom'
                        : 'standard'}
                    >
                      {story.classificationLabel}
                    </span>
                  </span>
                  <span class="hl-story-circumstances">{story.circumstances}</span>
                </button>
              {/each}
            </div>

            {#if selectedStory}
              <fieldset class="hl-objectives">
                <legend>Optional objectives</legend>
                <p class="hl-objectives-intro">
                  Each objective is supported by the career record; leave any you do not want to
                  chase unchecked.
                </p>
                {#each selectedStory.objectives as objective (objective.id)}
                  <label
                    class="hl-objective"
                    data-selected={selectedObjectiveIds.includes(objective.id)}
                  >
                    <input
                      type="checkbox"
                      checked={selectedObjectiveIds.includes(objective.id)}
                      disabled={busy}
                      onchange={() => toggleObjective(objective.id)}
                    />
                    <span class="hl-objective-copy">
                      <span class="hl-objective-label">{objective.label}</span>
                      <span class="hl-objective-description">{objective.description}</span>
                    </span>
                  </label>
                {/each}
              </fieldset>
            {/if}
          </div>
        {/if}
      </section>
    {/if}

    <div class="hl-era-heading">
      <span class="hl-kicker">Starting era</span>
      <h2>Pick the season your league begins</h2>
    </div>

    <div class="hl-era-grid" role="radiogroup" aria-label="Starting era">
      {#each eras as option, index (option.id)}
        {@const isSelected = option.id === selectedEraId}
        {@const unavailable = option.available === false}
        <label
          class="hl-era"
          data-selected={isSelected}
          data-unavailable={unavailable}
          data-index={index}
        >
          <input
            class="hl-era-input"
            type="radio"
            name="hoop-legacy-era"
            value={option.id}
            checked={isSelected}
            disabled={busy || unavailable}
            onchange={() => onSelectEra(option.id)}
          />

          {#if option.artwork}
            <img
              class="hl-era-art"
              src={option.artwork.src}
              alt={option.artwork.alt}
              loading="lazy"
              decoding="async"
            />
          {/if}
          <span class="hl-era-court"><HoopLegacyCourtLines /></span>

          <span class="hl-era-body">
            <span class="hl-era-top">
              <span class="hl-era-heading">
                <span class="hl-era-name">{option.label}</span>
                <span class="hl-era-description">{option.description}</span>
              </span>

              {#if option.teams.length > 0}
                <span
                  class="hl-era-teams"
                  role="group"
                  aria-label={`Featured teams: ${option.teams.map((team) => team.label).join(', ')}`}
                >
                  {#each option.teams as team (team.franchiseId)}
                    <span class="hl-era-team" aria-hidden="true" title={team.label}>
                      {#if team.neutral}
                        <span class="hl-team-neutral">30</span>
                      {:else if manifest}
                        <TeamLogo
                          {manifest}
                          franchiseId={team.franchiseId}
                          teamExternalId={team.teamExternalId}
                          logoCandidates={[...(team.logoCandidates ?? [])]}
                          className="hl-team-logo"
                        />
                      {:else}
                        <span class="hl-team-fallback">{team.abbreviation}</span>
                      {/if}
                      <span class="hl-team-abbr">{team.abbreviation}</span>
                    </span>
                  {/each}
                </span>
              {/if}
            </span>

            <span class="hl-era-seasonrow">
              <span class="hl-era-start">Starts <strong>{option.startingSeasonLabel}</strong></span>
              <span class="hl-era-seasons">{hoopLegacyEraSeasonCountLabel(option)}</span>
            </span>

            <span class="hl-season-tape" role="list" aria-label="Seasons in this era">
              {#each option.seasonLabels as season, seasonIndex (season)}
                <span class="hl-season" role="listitem" data-start={seasonIndex === 0}>
                  {season}
                </span>
              {/each}
            </span>

            {#if option.supplementalNote}
              <span class="hl-era-supplement">{option.supplementalNote}</span>
            {/if}

            <span class="hl-era-foot">
              {#if option.player}
                {@const player = option.player}
                <span class="hl-era-player">
                  {#if manifest}
                    <PlayerFace
                      {player}
                      {manifest}
                      size="md"
                      eager
                      fallbackInitials={initialsOf(player.displayName)}
                    />
                  {:else}
                    <span class="hl-era-player-fallback" aria-hidden="true"
                      >{initialsOf(player.displayName)}</span
                    >
                  {/if}
                  <span class="hl-era-player-copy">
                    <span class="hl-era-player-name">{player.displayName}</span>
                    <span class="hl-era-player-meta">{player.seasonLabel} · {player.note}</span>
                  </span>
                </span>
              {:else}
                <span class="hl-era-range">{hoopLegacyEraSeasonRange(option)}</span>
              {/if}

              {#if unavailable}
                <span class="hl-era-unavailable">
                  <Badge tone="negative">Unavailable</Badge>
                  {#if option.unavailableReason}
                    <span class="hl-era-unavailable-reason">{option.unavailableReason}</span>
                  {/if}
                </span>
              {:else}
                <span class="hl-era-state" data-selected={isSelected}>
                  {#if isSelected}
                    <Check size={14} aria-hidden="true" />
                    Selected
                  {:else}
                    Select era
                  {/if}
                </span>
              {/if}
            </span>
          </span>
        </label>
      {/each}
    </div>

    {#if error}
      <Alert tone="danger" title="Universe setup stopped" class="hl-setup-error">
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

    <div class="hl-setup-action">
      <div class="hl-setup-choice" aria-live="polite">
        {#if selected}
          <span class="hl-choice-label">
            {modeLabel} · {selectedMode?.classificationLabel ?? 'Standard league'}
          </span>
          <span class="hl-choice-value">
            {selected.label} · starts {selected.startingSeasonLabel}
            {#if selected.available !== false}
              <span class="hl-choice-range">{hoopLegacyEraSeasonRange(selected)}</span>
            {/if}
          </span>
          {#if selectedStory}
            <span class="hl-choice-story">{selectedStory.title}</span>
          {/if}
        {:else}
          <span class="hl-choice-label">{modeLabel}</span>
          <span class="hl-choice-value">Pick the season your league begins.</span>
        {/if}
      </div>

      <div class="hl-setup-buttons">
        {#if onBack}
          <Button tone="secondary" disabled={busy} onclick={() => run(onBack)}>Back</Button>
        {/if}
        <Button
          tone="primary"
          loading={busy}
          disabled={!canContinue}
          aria-describedby="hl-setup-status"
          onclick={() => run(onContinue)}
        >
          {busy ? busyLabel : 'Continue to player builder'}
          <ArrowRight size={16} aria-hidden="true" />
        </Button>
      </div>
    </div>

    <p class="hl-setup-status" id="hl-setup-status" role="status" aria-live="polite">
      {statusMessage}
    </p>
    <p class="hl-setup-note">
      The career path, league classification, era, starting season, and roster provenance are pinned
      with the universe when it is created.
    </p>
  </PageShell>
</div>

<style>
  .hl-setup-world {
    padding-bottom: 2rem;
  }

  .hl-kicker {
    color: var(--hl-focus);
    font-family: var(--font-mono);
    font-size: 0.6rem;
    letter-spacing: 0.11em;
    line-height: 1.4;
    text-transform: uppercase;
  }

  .hl-path {
    display: grid;
    gap: 0.9rem;
    margin-top: 1.5rem;
    padding: 1.1rem;
    border: 1px solid var(--hl-line-strong);
    border-radius: 1rem;
    background:
      linear-gradient(150deg, color-mix(in srgb, var(--hl-gold) 5%, transparent), transparent 46%),
      color-mix(in srgb, var(--hl-panel) 92%, var(--hl-navy));
  }

  .hl-path-head {
    display: grid;
    gap: 0.25rem;
  }

  .hl-path-head h2,
  .hl-era-heading h2 {
    margin: 0;
    font-family: var(--font-display);
    font-size: clamp(1.35rem, 2.4vw, 1.8rem);
    font-weight: 900;
    letter-spacing: 0.01em;
    line-height: 1;
    text-transform: uppercase;
  }

  .hl-path-head p {
    max-width: 72ch;
    margin: 0;
    color: var(--hl-muted);
    font-size: 0.76rem;
    line-height: 1.5;
  }

  .hl-path-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.6rem;
  }

  .hl-path-card {
    position: relative;
    display: grid;
    gap: 0.4rem;
    align-content: start;
    padding: 0.85rem;
    border: 1px solid var(--hl-line);
    border-radius: 0.75rem;
    background: color-mix(in srgb, var(--hl-navy) 40%, transparent);
    color: var(--hl-paper);
    cursor: pointer;
    outline: none;
    transition:
      border-color 150ms ease,
      background-color 150ms ease;
  }

  .hl-path-card:hover {
    border-color: var(--hl-line-strong);
  }

  .hl-path-card:has(.hl-path-input:focus-visible) {
    outline: 3px solid var(--hl-focus);
    outline-offset: 2px;
  }

  .hl-path-card[data-selected='true'] {
    border-color: color-mix(in srgb, var(--hl-gold) 62%, var(--hl-line));
    background:
      linear-gradient(150deg, color-mix(in srgb, var(--hl-gold) 10%, transparent), transparent 60%),
      color-mix(in srgb, var(--hl-navy) 34%, transparent);
  }

  .hl-path-input {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    opacity: 0;
    pointer-events: none;
  }

  .hl-path-top,
  .hl-story-top {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.4rem;
  }

  .hl-path-label {
    font-family: var(--font-display);
    font-size: 1.2rem;
    font-weight: 900;
    letter-spacing: 0.02em;
    line-height: 1;
    text-transform: uppercase;
  }

  .hl-path-classification {
    padding: 0.16rem 0.4rem;
    border: 1px solid color-mix(in srgb, var(--hl-focus) 45%, var(--hl-line));
    border-radius: 999px;
    color: var(--hl-focus);
    font-family: var(--font-mono);
    font-size: 0.52rem;
    letter-spacing: 0.05em;
    line-height: 1.3;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .hl-path-classification[data-classification='custom'] {
    border-color: color-mix(in srgb, var(--hl-gold) 55%, var(--hl-line));
    color: var(--hl-gold);
  }

  .hl-path-selected {
    color: var(--hl-gold);
    font-family: var(--font-mono);
    font-size: 0.52rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    line-height: 1.3;
    text-transform: uppercase;
  }

  .hl-path-description {
    color: var(--hl-paper);
    font-size: 0.74rem;
    line-height: 1.45;
  }

  .hl-path-detail {
    color: var(--hl-muted);
    font-size: 0.66rem;
    line-height: 1.45;
  }

  .hl-story-block {
    display: grid;
    gap: 0.65rem;
    padding-top: 0.9rem;
    border-top: 1px solid var(--hl-line);
  }

  .hl-story-head h3 {
    margin: 0;
    font-family: var(--font-display);
    font-size: 1rem;
    font-weight: 800;
    letter-spacing: 0.03em;
    text-transform: uppercase;
  }

  .hl-story-head p {
    margin: 0.2rem 0 0;
    color: var(--hl-muted);
    font-size: 0.7rem;
    line-height: 1.45;
  }

  .hl-story-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.5rem;
  }

  .hl-story {
    display: grid;
    gap: 0.35rem;
    align-content: start;
    padding: 0.75rem;
    border: 1px solid var(--hl-line);
    border-radius: 0.7rem;
    background: color-mix(in srgb, var(--hl-navy) 45%, transparent);
    color: var(--hl-paper);
    cursor: pointer;
    outline: none;
    text-align: left;
    transition:
      border-color 150ms ease,
      background-color 150ms ease;
  }

  .hl-story:hover:not(:disabled) {
    border-color: var(--hl-line-strong);
  }

  .hl-story:focus-visible {
    outline: 3px solid var(--hl-focus);
    outline-offset: 2px;
  }

  .hl-story[aria-pressed='true'] {
    border-color: color-mix(in srgb, var(--hl-gold) 62%, var(--hl-line));
    background:
      linear-gradient(150deg, color-mix(in srgb, var(--hl-gold) 10%, transparent), transparent 60%),
      color-mix(in srgb, var(--hl-navy) 34%, transparent);
  }

  .hl-story:disabled {
    cursor: not-allowed;
    opacity: 0.55;
  }

  .hl-story-title {
    font-family: var(--font-display);
    font-size: 1rem;
    font-weight: 800;
    letter-spacing: 0.02em;
    line-height: 1.05;
    text-transform: uppercase;
  }

  .hl-story-circumstances {
    color: var(--hl-muted);
    font-size: 0.68rem;
    line-height: 1.45;
  }

  .hl-objectives {
    display: grid;
    gap: 0.45rem;
    margin: 0;
    padding: 0.75rem;
    border: 1px solid var(--hl-line);
    border-radius: 0.7rem;
    background: color-mix(in srgb, var(--hl-navy) 30%, transparent);
  }

  .hl-objectives legend {
    padding: 0 0.3rem;
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.58rem;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .hl-objectives-intro {
    margin: 0;
    color: var(--hl-muted);
    font-size: 0.66rem;
    line-height: 1.45;
  }

  .hl-objective {
    display: flex;
    align-items: flex-start;
    gap: 0.55rem;
    padding: 0.5rem 0.55rem;
    border: 1px solid transparent;
    border-radius: 0.55rem;
    cursor: pointer;
  }

  .hl-objective[data-selected='true'] {
    border-color: color-mix(in srgb, var(--hl-gold) 40%, var(--hl-line));
    background: color-mix(in srgb, var(--hl-gold) 6%, transparent);
  }

  .hl-objective input {
    width: 1.05rem;
    height: 1.05rem;
    margin-top: 0.15rem;
    accent-color: var(--hl-gold);
    flex: none;
  }

  .hl-objective-copy {
    display: grid;
    gap: 0.12rem;
  }

  .hl-objective-label {
    color: var(--hl-paper);
    font-size: 0.76rem;
    font-weight: 600;
    line-height: 1.3;
  }

  .hl-objective-description {
    color: var(--hl-muted);
    font-size: 0.66rem;
    line-height: 1.4;
  }

  .hl-era-heading {
    display: grid;
    gap: 0.25rem;
    margin-top: 1.5rem;
  }

  .hl-choice-story {
    color: var(--hl-gold);
    font-family: var(--font-mono);
    font-size: 0.68rem;
    letter-spacing: 0.02em;
  }

  .hl-era-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 1rem;
    margin-top: 1.75rem;
  }

  .hl-era {
    position: relative;
    display: block;
    overflow: hidden;
    border: 1px solid var(--hl-line);
    border-radius: 1rem;
    background:
      linear-gradient(145deg, color-mix(in srgb, var(--hl-blue) 12%, transparent), transparent 46%),
      var(--hl-panel);
    color: var(--hl-paper);
    cursor: pointer;
    outline: none;
    transition:
      border-color 150ms ease,
      background-color 150ms ease,
      transform 150ms ease;
  }

  .hl-era:hover:not([data-unavailable='true']) {
    border-color: var(--hl-line-strong);
    transform: translateY(-2px);
  }

  .hl-era:has(.hl-era-input:focus-visible) {
    outline: 3px solid var(--hl-focus);
    outline-offset: 3px;
  }

  .hl-era[data-selected='true'] {
    border-color: color-mix(in srgb, var(--hl-gold) 62%, var(--hl-line));
    background:
      linear-gradient(145deg, color-mix(in srgb, var(--hl-gold) 10%, transparent), transparent 52%),
      var(--hl-panel);
  }

  .hl-era[data-unavailable='true'] {
    cursor: not-allowed;
    opacity: 0.68;
  }

  .hl-era-input {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    opacity: 0;
    pointer-events: none;
  }

  .hl-era-art {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    opacity: 0.2;
    filter: saturate(0.8);
    pointer-events: none;
  }

  .hl-era-court {
    position: absolute;
    right: -2.5rem;
    bottom: -3.5rem;
    width: 17rem;
    color: var(--hl-focus);
    opacity: 0.1;
    pointer-events: none;
  }

  .hl-era[data-selected='true'] .hl-era-court {
    color: var(--hl-gold);
    opacity: 0.16;
  }

  .hl-era-body {
    position: relative;
    z-index: 1;
    display: grid;
    gap: 0.9rem;
    padding: 1.2rem;
  }

  .hl-era-top {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
  }

  .hl-era-heading {
    display: grid;
    min-width: 0;
    gap: 0.25rem;
  }

  .hl-era-name {
    font-family: var(--font-display);
    font-size: clamp(2rem, 4vw, 2.8rem);
    font-weight: 900;
    letter-spacing: -0.01em;
    line-height: 0.95;
    text-transform: uppercase;
  }

  .hl-era-description {
    max-width: 32ch;
    color: var(--hl-muted);
    font-size: 0.8rem;
    line-height: 1.45;
  }

  .hl-era-teams {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 0.4rem;
  }

  .hl-era-team {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    padding: 0.28rem 0.45rem;
    border: 1px solid var(--hl-line);
    border-radius: 0.55rem;
    background: color-mix(in srgb, var(--hl-navy) 40%, transparent);
  }

  .hl-era-team :global(.hl-team-logo) {
    height: 1.25rem;
    width: 1.25rem;
  }

  .hl-team-fallback {
    display: grid;
    width: 1.25rem;
    height: 1.25rem;
    place-items: center;
    border-radius: 999px;
    background: var(--hl-surface-3);
    color: var(--hl-focus);
    font-family: var(--font-display);
    font-size: 0.65rem;
    font-weight: 900;
  }

  .hl-team-neutral {
    display: grid;
    width: 1.25rem;
    height: 1.25rem;
    place-items: center;
    border: 1px dashed color-mix(in srgb, var(--hl-muted) 65%, transparent);
    border-radius: 0.25rem;
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.5rem;
    font-weight: 700;
    letter-spacing: 0.02em;
  }

  .hl-team-abbr {
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.58rem;
    letter-spacing: 0.06em;
  }

  .hl-era-seasonrow {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.35rem 0.75rem;
    padding-top: 0.8rem;
    border-top: 1px solid var(--hl-line);
  }

  .hl-era-start {
    color: var(--hl-muted);
    font-size: 0.72rem;
    font-weight: 600;
    letter-spacing: 0.02em;
  }

  .hl-era-start strong {
    color: var(--hl-gold);
    font-family: var(--font-mono);
    font-size: 0.82rem;
    font-weight: 700;
  }

  .hl-era-seasons {
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.62rem;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .hl-season-tape {
    display: flex;
    flex-wrap: wrap;
    gap: 0.28rem;
  }

  .hl-season {
    padding: 0.2rem 0.35rem;
    border: 1px solid color-mix(in srgb, var(--hl-line) 80%, transparent);
    border-radius: 0.35rem;
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.62rem;
    letter-spacing: 0.02em;
    line-height: 1.2;
  }

  .hl-season[data-start='true'] {
    border-color: color-mix(in srgb, var(--hl-gold) 55%, var(--hl-line));
    background: color-mix(in srgb, var(--hl-gold) 10%, transparent);
    color: var(--hl-gold);
  }

  .hl-era-foot {
    display: flex;
    min-height: 2.7rem;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.6rem;
  }

  .hl-era-supplement {
    color: var(--hl-muted);
    font-size: 0.65rem;
    line-height: 1.45;
  }

  .hl-era-player {
    display: inline-flex;
    min-width: 0;
    align-items: center;
    gap: 0.6rem;
  }

  .hl-era-player-fallback {
    display: grid;
    width: 3rem;
    height: 3rem;
    flex: none;
    place-items: center;
    border: 1px solid var(--hl-line-strong);
    border-radius: 0.65rem;
    background: var(--hl-surface-3);
    color: var(--hl-focus);
    font-family: var(--font-display);
    font-size: 1rem;
    font-weight: 900;
  }

  .hl-era-player-copy {
    display: grid;
    min-width: 0;
    gap: 0.08rem;
  }

  .hl-era-player-name {
    font-size: 0.84rem;
    font-weight: 700;
    line-height: 1.2;
  }

  .hl-era-player-meta {
    color: var(--hl-muted);
    font-size: 0.68rem;
    line-height: 1.35;
  }

  .hl-era-range {
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.66rem;
  }

  .hl-era-unavailable {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.45rem;
  }

  .hl-era-unavailable-reason {
    color: var(--hl-negative);
    font-size: 0.68rem;
    line-height: 1.35;
  }

  .hl-era-state {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    padding: 0.35rem 0.55rem;
    border: 1px solid var(--hl-line-strong);
    border-radius: 999px;
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.6rem;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .hl-era-state[data-selected='true'] {
    border-color: color-mix(in srgb, var(--hl-gold) 60%, var(--hl-line));
    background: color-mix(in srgb, var(--hl-gold) 12%, transparent);
    color: var(--hl-gold);
  }

  :global(.hl-setup-error) {
    margin-top: 1rem;
  }

  .hl-setup-action {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    margin-top: 1.25rem;
    padding: 1rem 1.15rem;
    border: 1px solid var(--hl-line-strong);
    border-radius: 0.9rem;
    background: color-mix(in srgb, var(--hl-panel) 92%, var(--hl-navy));
  }

  .hl-setup-choice {
    display: grid;
    gap: 0.16rem;
  }

  .hl-choice-label {
    color: var(--hl-focus);
    font-family: var(--font-mono);
    font-size: 0.62rem;
    letter-spacing: 0.1em;
    text-transform: uppercase;
  }

  .hl-choice-value {
    color: var(--hl-paper);
    font-family: var(--font-display);
    font-size: 1.35rem;
    font-weight: 800;
    letter-spacing: 0.01em;
    line-height: 1.05;
    text-transform: uppercase;
  }

  .hl-choice-range {
    display: block;
    margin-top: 0.2rem;
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.66rem;
    font-weight: 400;
    letter-spacing: 0.02em;
    text-transform: none;
  }

  .hl-setup-buttons {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
  }

  .hl-setup-buttons :global(.ui-btn[data-tone='primary']) {
    min-width: 14rem;
  }

  .hl-setup-status {
    min-height: 1.25rem;
    margin-top: 0.6rem;
    color: var(--hl-muted);
    font-size: 0.72rem;
    line-height: 1.4;
  }

  .hl-setup-note {
    color: var(--hl-muted);
    font-size: 0.68rem;
    line-height: 1.5;
  }

  @media (max-width: 900px) {
    .hl-path-grid,
    .hl-story-grid {
      grid-template-columns: 1fr;
    }

    .hl-era-grid {
      grid-template-columns: 1fr;
    }

    .hl-era-name {
      font-size: 2.25rem;
    }
  }

  @media (max-width: 560px) {
    .hl-path {
      padding: 0.9rem;
    }

    .hl-era-body {
      padding: 1rem;
    }

    .hl-era-top {
      flex-direction: column;
    }

    .hl-era-teams {
      justify-content: flex-start;
    }

    .hl-era-court {
      width: 13rem;
      opacity: 0.07;
    }

    .hl-era-start strong {
      font-size: 0.78rem;
    }

    .hl-season {
      font-size: 0.58rem;
    }

    .hl-setup-action {
      align-items: stretch;
      padding: 0.9rem;
    }

    .hl-setup-buttons {
      display: grid;
      grid-template-columns: 1fr;
    }

    .hl-setup-buttons :global(.ui-btn) {
      width: 100%;
    }

    .hl-setup-buttons :global(.ui-btn[data-tone='primary']) {
      min-width: 0;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .hl-era,
    .hl-path-card,
    .hl-story {
      transition: none;
    }

    .hl-era:hover:not([data-unavailable='true']) {
      transform: none;
    }
  }
</style>
