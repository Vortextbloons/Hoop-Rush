<script lang="ts">
  import { ArrowRight, Check, RefreshCw } from '@lucide/svelte';
  import PlayerFace from '#lib/components/PlayerFace.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import PageHeader from '#lib/components/ui/PageHeader.svelte';
  import PageShell from '#lib/components/ui/PageShell.svelte';
  import { initialsOf } from '#lib/branding.js';
  import HoopLegacyCourtLines from './HoopLegacyCourtLines.svelte';
  import {
    hoopLegacyCareerModeLabel,
    hoopLegacyEraSeasonCountLabel,
    hoopLegacyEraSeasonRange,
    hoopLegacySelectedEra,
    type HoopLegacyCareerModeId,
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
</script>

{#snippet classification(label: string, custom: boolean)}
  <span
    class="rounded-full border px-2 py-0.5 font-mono text-[0.58rem] font-bold uppercase tracking-widest {custom
      ? 'border-[var(--hl-gold)] text-[var(--hl-gold)]'
      : 'border-[var(--hl-line-strong)] text-[var(--hl-muted)]'}"
    data-classification={custom ? 'custom' : 'standard'}
  >
    {label}
  </span>
{/snippet}

<div class="hl-world">
  <PageShell as="section" width="xl" padding="lg" aria-label="Hoop Legacy universe setup">
    <PageHeader
      eyebrow="Hoop Legacy"
      title="Start a career"
      description="Choose how you enter the league and which season you start in."
    />

    {#if careerModes.length > 0}
      <section aria-labelledby="hl-path-title">
        <h2 id="hl-path-title" class="hl-title hl-title--sm">Career path</h2>

        <div class="mt-4 grid gap-3 md:grid-cols-3" role="radiogroup" aria-label="Career path">
          {#each careerModes as mode (mode.id)}
            {@const isSelected = mode.id === selectedCareerMode}
            <label class="hl-opt" data-selected={isSelected} data-mode={mode.id}>
              <input
                type="radio"
                name="hoop-legacy-career-mode"
                value={mode.id}
                checked={isSelected}
                disabled={busy}
                onchange={() => selectMode(mode.id)}
              />
              <span class="flex flex-wrap items-center gap-2">
                <strong class="font-display text-lg uppercase">{mode.label}</strong>
                {@render classification(mode.classificationLabel, mode.id === 'lab')}
                {#if isSelected}
                  <span class="hl-sel-note" aria-hidden="true">Selected</span>
                {/if}
              </span>
              <span class="hl-sub">{mode.description}</span>
              <span class="hl-muted text-sm">{mode.detail}</span>
            </label>
          {/each}
        </div>

        {#if selectedCareerMode === 'origin-stories'}
          <div class="mt-6">
            <div>
              <h3 class="font-display text-lg font-extrabold uppercase">
                Fictional origin stories
              </h3>
              <p class="hl-note" style="margin-top:0.3rem">
                Pick the backstory that starts your build. You can still edit the prospect.
              </p>
            </div>
            <div class="mt-3 grid gap-3 md:grid-cols-3" role="group" aria-label="Origin story">
              {#each stories as story (story.id)}
                {@const isSelected = story.id === selectedStoryId}
                <button
                  type="button"
                  class="hl-press"
                  aria-pressed={isSelected}
                  disabled={busy}
                  onclick={() => selectStory(story.id)}
                >
                  <span class="flex flex-wrap items-center justify-between gap-2">
                    <strong>{story.title}</strong>
                    {@render classification(
                      story.classificationLabel,
                      story.classificationLabel === 'Custom league',
                    )}
                  </span>
                  <span class="hl-sub">{story.circumstances}</span>
                </button>
              {/each}
            </div>

            {#if selectedStory}
              <fieldset class="hl-fset mt-5">
                <legend class="hl-legend">Optional objectives</legend>
                <p class="hl-note" style="margin-top:0">
                  Each objective is supported by the career record; leave any you do not want to
                  chase unchecked.
                </p>
                {#each selectedStory.objectives as objective (objective.id)}
                  <label
                    class="hl-opt hl-opt--row"
                    data-selected={selectedObjectiveIds.includes(objective.id)}
                  >
                    <input
                      type="checkbox"
                      checked={selectedObjectiveIds.includes(objective.id)}
                      disabled={busy}
                      onchange={() => toggleObjective(objective.id)}
                    />
                    <span class="hl-opt-copy">
                      <strong>{objective.label}</strong>
                      <span class="hl-sub">{objective.description}</span>
                    </span>
                  </label>
                {/each}
              </fieldset>
            {/if}
          </div>
        {/if}
      </section>
    {/if}

    <h2 class="hl-title hl-title--sm mt-8">Starting era</h2>

    <div class="mt-4 grid gap-4 xl:grid-cols-2" role="radiogroup" aria-label="Starting era">
      {#each eras as option, index (option.id)}
        {@const isSelected = option.id === selectedEraId}
        {@const unavailable = option.available === false}
        <label
          class="hl-opt !p-0 overflow-hidden"
          data-selected={isSelected}
          data-unavailable={unavailable}
          data-index={index}
        >
          <input
            type="radio"
            name="hoop-legacy-era"
            value={option.id}
            checked={isSelected}
            disabled={busy || unavailable}
            onchange={() => onSelectEra(option.id)}
          />

          {#if option.artwork}
            <img
              class="h-28 w-full object-cover object-top"
              src={option.artwork.src}
              alt={option.artwork.alt}
              loading="lazy"
              decoding="async"
            />
          {:else}
            <span class="block h-28 w-full text-[var(--hl-blue)] opacity-30" aria-hidden="true">
              <HoopLegacyCourtLines />
            </span>
          {/if}

          <span class="grid gap-3 p-4">
            <span class="flex flex-wrap items-start justify-between gap-3">
              <span class="grid gap-0.5">
                <span class="font-display text-2xl font-black uppercase leading-none"
                  >{option.label}</span
                >
                <span class="hl-muted text-sm">{option.description}</span>
              </span>

              {#if option.teams.length > 0}
                <span
                  class="flex gap-1.5"
                  role="group"
                  aria-label={`Featured teams: ${option.teams.map((team) => team.label).join(', ')}`}
                >
                  {#each option.teams as team (team.franchiseId)}
                    <span class="flex items-center gap-1" aria-hidden="true" title={team.label}>
                      {#if team.neutral}
                        <span class="hl-mark">30</span>
                      {:else if manifest}
                        <TeamLogo
                          {manifest}
                          franchiseId={team.franchiseId}
                          teamExternalId={team.teamExternalId}
                          logoCandidates={[...(team.logoCandidates ?? [])]}
                          className="h-7 w-7"
                        />
                      {:else}
                        <span class="hl-mark">{team.abbreviation}</span>
                      {/if}
                      <span class="hl-muted font-mono text-[0.6rem] font-bold"
                        >{team.abbreviation}</span
                      >
                    </span>
                  {/each}
                </span>
              {/if}
            </span>

            <span class="flex flex-wrap items-baseline gap-x-3 text-sm">
              <span>Starts <strong>{option.startingSeasonLabel}</strong></span>
              <span class="hl-muted">{hoopLegacyEraSeasonCountLabel(option)}</span>
            </span>

            <span
              class="flex gap-1 overflow-x-auto pb-1"
              role="list"
              aria-label="Seasons in this era"
            >
              {#each option.seasonLabels as season, seasonIndex (season)}
                <span
                  class="shrink-0 rounded border px-1.5 py-0.5 font-mono text-[0.62rem] font-bold {seasonIndex ===
                  0
                    ? 'border-[var(--hl-gold)] text-[var(--hl-gold)]'
                    : 'border-[var(--hl-line)] text-[var(--hl-muted)]'}"
                  role="listitem"
                  data-start={seasonIndex === 0}
                >
                  {season}
                </span>
              {/each}
            </span>

            {#if option.supplementalNote}
              <span class="hl-muted text-sm">{option.supplementalNote}</span>
            {/if}

            <span
              class="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--hl-line)] pt-3"
            >
              {#if option.player}
                {@const player = option.player}
                <span class="flex items-center gap-2.5">
                  {#if manifest}
                    <PlayerFace
                      {player}
                      {manifest}
                      size="md"
                      eager
                      fallbackInitials={initialsOf(player.displayName)}
                    />
                  {:else}
                    <span class="hl-face-fb h-12 w-12" aria-hidden="true"
                      >{initialsOf(player.displayName)}</span
                    >
                  {/if}
                  <span class="grid">
                    <span class="font-bold">{player.displayName}</span>
                    <span class="hl-muted text-sm">{player.seasonLabel} · {player.note}</span>
                  </span>
                </span>
              {:else}
                <span class="hl-muted text-sm">{hoopLegacyEraSeasonRange(option)}</span>
              {/if}

              {#if unavailable}
                <span class="flex items-center gap-2">
                  <Badge tone="negative">Unavailable</Badge>
                  {#if option.unavailableReason}
                    <span class="hl-muted text-sm">{option.unavailableReason}</span>
                  {/if}
                </span>
              {:else}
                <span class="hl-sel-note" data-selected={isSelected}>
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
      <Alert tone="danger" title="Universe setup stopped" class="mt-4">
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

    <div
      class="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-[var(--hl-line)] pt-4"
    >
      <div class="grid gap-0.5" aria-live="polite">
        {#if selected}
          <span class="hl-kick">
            {modeLabel} · {selectedMode?.classificationLabel ?? 'Standard league'}
          </span>
          <span class="font-semibold">
            {selected.label} · starts {selected.startingSeasonLabel}
            {#if selected.available !== false}
              <span class="hl-muted"> {hoopLegacyEraSeasonRange(selected)}</span>
            {/if}
          </span>
          {#if selectedStory}
            <span class="hl-muted text-sm">{selectedStory.title}</span>
          {/if}
        {:else}
          <span class="hl-kick">{modeLabel}</span>
          <span class="font-semibold">Pick the season your league begins.</span>
        {/if}
      </div>

      <div class="hl-actions" style="margin-top:0">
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

    <p class="hl-note" id="hl-setup-status" role="status" aria-live="polite">
      {statusMessage}
    </p>
  </PageShell>
</div>
