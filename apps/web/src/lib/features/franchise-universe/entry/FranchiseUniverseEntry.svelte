<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import '../styles/franchise-entry.css';
  import {
    Archive,
    ArrowRight,
    Building2,
    Check,
    ChevronRight,
    Clock3,
    Dices,
    Flame,
    Search,
    ShieldCheck,
    SlidersHorizontal,
    Star,
    Trophy,
    Users,
  } from '@lucide/svelte';
  import { franchiseAbbreviation, type UniverseSettings, type UniverseSetup } from '@hoop-rush/data-contracts';
  import { staticAsset } from '#lib/asset-url.js';
  import { FRANCHISE_UNIVERSE_NAME } from '#lib/branding.js';
  import DraftActionBar from '#lib/components/basketball/draft/DraftActionBar.svelte';
  import DraftProspectRow from '#lib/components/basketball/draft/DraftProspectRow.svelte';
  import DraftTeamPlate from '#lib/components/basketball/draft/DraftTeamPlate.svelte';
  import CardGrid from '#lib/components/ui/CardGrid.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import LoadingState from '#lib/components/ui/LoadingState.svelte';
  import ModeCard from '#lib/components/ui/ModeCard.svelte';
  import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
  import Select from '#lib/components/ui/Select.svelte';
  import TextField from '#lib/components/ui/TextField.svelte';
  import type { UniverseController } from '../universe-controller.svelte.js';
  import RebuildRushEntry from '../variants/rebuild-rush/RebuildRushEntry.svelte';
  import { isRebuildRushScenario, rebuildRushPresentationFor } from '../variants/rebuild-rush/rebuild-rush-presentation.js';
  import { isDarkLogoTeam } from '../universe-presentation.js';
  import FantasyDraftSetup from '../variants/fantasy-draft/FantasyDraftSetup.svelte';
  import { franchiseTeamIdentity, franchiseTeamNickname, franchiseTeamVars } from './franchise-team-style.js';
  import FranchiseUniverseSaveList from './FranchiseUniverseSaveList.svelte';
  import {
    canStartFranchiseRun,
    defaultSeasonSelectionFor,
    defaultUniverseSettings,
    featuredDetailFor,
    featuredTeamFor,
    filterUniverseTeams,
    firstTeamIdForSeason,
    franchiseFeaturedTeamFor,
    hasCustomSaveNameInput,
    historyDriftLabelFor,
    universeFeaturedTeamFor,
    universeSettingsChangedCount,
    previewSaveNameFor,
    sameUniverseSetupTeam,
    selectedTeamFor,
    slotCountsByKind,
    teamNameHintForSetup,
    teamsForSeason,
    VARIANT_CARDS,
    withUniverseSettingsForSetup,
    type UniverseVariantTeams,
  } from './universe-entry-model.js';
  import UniverseSettingsDialog from '../settings/UniverseSettingsDialog.svelte';
  import { UNIVERSE_AUTOMATION_PRESETS, type UniverseAutomationPresetId } from '@hoop-rush/data-contracts';
  import { UNIVERSE_KINDS, UNIVERSE_KIND_LABELS, resolveSaveName, validateUniverseSetup } from './universe-setup.js';
  import type { UniverseKind, UniverseSetupTeam, UniverseStartingSeason } from './universe-types.js';

  let { controller, initialVariant = null }: { controller: UniverseController; initialVariant?: UniverseKind | null } = $props();

  const HERO_ART_URL = staticAsset('images/modes/franchise-universe.png');
  const APP_ICON_URL = staticAsset('app-icon-96.png');

  let variant = $state<UniverseKind>(untrack(() => initialVariant) ?? 'franchise');
  // Landing view: returning players (Saves / back-to-shelf) open straight
  // into the save manager; the creator is one tap away. First-timers with
  // no saves land on setup. The effect flips only until the player chooses.
  let entryView = $state<'new' | 'saves'>('new');
  let entryViewTouched = false;
  $effect(() => {
    if (!entryViewTouched && !controller.slotsLoading && controller.slots.length > 0) {
      entryView = 'saves';
    }
  });
  let saveName = $state('');
  /** Pending Universe Settings for the next save; discarded when setup is left. */
  let pendingUniverseSettings = $state<UniverseSettings>(defaultUniverseSettings());
  /** Pending staff delegation preset for the next save; manual unless changed. */
  let pendingAutomationPreset = $state<UniverseAutomationPresetId>('manual');
  let universeSettingsOpen = $state(false);
  const universeSettingsChanged = $derived(universeSettingsChangedCount(pendingUniverseSettings));
  const historyDriftLabel = $derived(historyDriftLabelFor(pendingUniverseSettings.historyDrift));
  let startError = $state<string | null>(null);

  // Franchise picker state (season/team from listStartingSeasons).
  let seasons = $state<readonly UniverseStartingSeason[]>([]);
  let seasonsLoading = $state(true);
  let seasonsError = $state<string | null>(null);
  let seasonKey = $state('');
  let userTeamId = $state('');
  let teamQuery = $state('');

  // The embedded Fantasy setup reports its current team so the hero
  // spotlight follows whichever path the player is exploring.
  let variantTeams = $state<UniverseVariantTeams>({ 'fantasy-draft': null });

  const teams = $derived(teamsForSeason(seasons, seasonKey));
  const selectedTeam = $derived(selectedTeamFor(teams, userTeamId));
  const selectedTeamName = $derived(selectedTeam?.name ?? undefined);
  const canStartFranchise = $derived(canStartFranchiseRun(seasonKey, userTeamId, controller.busy));
  const franchiseStartReason = $derived.by((): string | null => {
    if (canStartFranchise) return null;
    if (controller.busy) return 'Starting your run — hold on a moment.';
    if (seasonKey.length === 0) return 'Pick a season first, then choose your team.';
    if (userTeamId.length === 0) return 'Pick a team to start your franchise.';
    return 'Finish the setup above to start.';
  });

  const filteredTeams = $derived(filterUniverseTeams(teams, teamQuery));

  const slotCountByKind = $derived(slotCountsByKind(controller.slots));

  const franchiseFeaturedTeam = $derived(franchiseFeaturedTeamFor(selectedTeam, seasonKey));

  const universeFeaturedTeam = $derived(universeFeaturedTeamFor(controller.selectedScenarioId));

  const featuredTeam = $derived(
    featuredTeamFor(variant, { franchise: franchiseFeaturedTeam, universe: universeFeaturedTeam, variantTeams }),
  );

  const featuredDetail = $derived(featuredDetailFor(variant, controller.selectedScenarioId));

  const previewSaveName = $derived(previewSaveNameFor(selectedTeamName, seasonKey, saveName));

  const hasCustomSaveName = $derived(hasCustomSaveNameInput(saveName));

  function teamVars(teamId: string | null | undefined): string {
    return franchiseTeamVars(teamId);
  }

  function teamIdentityFor(teamId: string) {
    return franchiseTeamIdentity(teamId);
  }

  function teamNickname(name: string): string {
    return franchiseTeamNickname(name);
  }

  function handleFantasyTeamChange(team: UniverseSetupTeam | null): void {
    if (sameUniverseSetupTeam(variantTeams['fantasy-draft'], team)) return;
    variantTeams = { ...variantTeams, 'fantasy-draft': team };
  }

  function selectVariant(next: UniverseKind): void {
    if (next === variant) return;
    variant = next;
    startError = null;
  }

  async function loadSeasons(): Promise<void> {
    seasonsLoading = true;
    seasonsError = null;
    try {
      seasons = await controller.listStartingSeasons();
      if (seasonKey.length === 0) {
        const selection = defaultSeasonSelectionFor(seasons);
        seasonKey = selection.seasonKey;
        userTeamId = selection.userTeamId;
      }
    } catch (cause) {
      seasonsError = cause instanceof Error ? cause.message : String(cause);
    } finally {
      seasonsLoading = false;
    }
  }

  onMount(() => {
    void loadSeasons();
    // listSlots never throws (reports through controller.error/slots).
    void controller.listSlots();
  });

  async function handleStart(rawSetup: unknown, nameOverride?: string, teamNameHint?: string): Promise<void> {
    startError = null;
    if (controller.busy) return;
    const preset = UNIVERSE_AUTOMATION_PRESETS.find((entry) => entry.id === pendingAutomationPreset) ?? UNIVERSE_AUTOMATION_PRESETS[0]!;
    const isRebuildRushSetup = typeof rawSetup === 'object' && rawSetup !== null && (rawSetup as { kind?: unknown }).kind === 'hot-seat';
    const withPreset = isRebuildRushSetup ? rawSetup : withUniverseSettingsForSetup(rawSetup, pendingUniverseSettings);
    const withOptions =
      typeof withPreset === 'object' && withPreset !== null
        ? { ...(withPreset as Record<string, unknown>), automation: { ...preset.settings } }
        : withPreset;
    const validated = validateUniverseSetup(withOptions);
    if (!validated.ok) {
      startError = `Finish the setup above before starting — ${validated.message}`;
      return;
    }
    const setup = validated.setup;
    const name = resolveSaveName(nameOverride ?? saveName, setup, teamNameHint);
    try {
      const ok = await controller.startUniverse(setup, name);
      if (!ok) {
        startError = controller.error ?? 'That run could not be created. Your existing saves are unchanged.';
      }
    } catch (cause) {
      startError = cause instanceof Error ? cause.message : String(cause);
    }
  }

  function startFromSetupComponent(setup: UniverseSetup, name?: string): void {
    const teamNameHint = teamNameHintForSetup(setup, variantTeams);
    void handleStart(setup, name, teamNameHint);
  }

  function onSeasonChange(next: string): void {
    seasonKey = next;
    userTeamId = firstTeamIdForSeason(seasons, next);
    teamQuery = '';
  }

  function startFranchise(): void {
    if (!canStartFranchise) return;
    void handleStart({ kind: 'franchise', seasonKey, userTeamId }, undefined, selectedTeamName);
  }
</script>

{#snippet variantIcon(kind: UniverseKind, size: number)}
  {#if kind === 'franchise'}
    <Building2 {size} aria-hidden="true" />
  {:else if kind === 'hot-seat'}
    <Flame {size} aria-hidden="true" />
  {:else}
    <Dices {size} aria-hidden="true" />
  {/if}
{/snippet}

<div
  class="fu-root hs-grid-safe grid w-full min-w-0 gap-4 sm:gap-6"
  data-universe-entry
  data-variant={variant}
  style={teamVars(featuredTeam?.teamId)}
>
  {#if entryView === 'saves'}
    <header class="fu-saves-first" aria-labelledby="fu-saves-first-heading">
      <div class="min-w-0">
        <h1 id="fu-saves-first-heading" class="fu-hero-title m-0 text-[var(--hs-ink)] font-display font-extrabold uppercase">
          {FRANCHISE_UNIVERSE_NAME}
        </h1>
        <p class="m-0 mt-1 text-sm text-[var(--hs-muted)]">
          {controller.slots.length} saved {controller.slots.length === 1 ? 'franchise' : 'franchises'}
        </p>
      </div>
      <Button
        tone="primary"
        onclick={() => {
          entryViewTouched = true;
          entryView = 'new';
        }}
      >
        New franchise <ArrowRight size={15} aria-hidden="true" />
      </Button>
    </header>
    <FranchiseUniverseSaveList {controller} />
  {:else}
    <header class="fu-hero" aria-labelledby="fu-hero-heading">
      <div class="fu-hero-art" style:background-image={`url("${HERO_ART_URL}")`} aria-hidden="true"></div>
      <div class="fu-hero-shade" aria-hidden="true"></div>

      <div class="fu-hero-copy">
        <div class="fu-hero-topline">
          <span
            class="fu-hero-brand inline-flex items-center gap-2 text-[var(--hs-ink)] font-display hs-type-subhead font-extrabold leading-none uppercase"
          >
            <img src={APP_ICON_URL} alt="" width="28" height="28" />
            Hoop Rush
          </span>
          {#if controller.slots.length > 0}
            <Button
              size="sm"
              tone="secondary"
              onclick={() => {
                entryViewTouched = true;
                entryView = 'saves';
              }}
            >
              Saved franchises ({controller.slots.length})
            </Button>
          {/if}
        </div>
        <h1 id="fu-hero-heading" class="fu-hero-title m-0 text-[var(--hs-ink)] font-display font-extrabold uppercase">
          {FRANCHISE_UNIVERSE_NAME}
        </h1>
        <p class="fu-hero-lede">Any era. Any team. Franchise, Rebuild Rush, or Fantasy Draft.</p>
      </div>

      <aside
        class="fu-spotlight"
        style={teamVars(featuredTeam?.teamId)}
        aria-label={featuredTeam === null ? 'Featured franchise' : `Featured franchise: ${featuredTeam.name}, ${featuredTeam.seasonKey}`}
      >
        {#if featuredTeam !== null}
          {@const abbreviation = franchiseAbbreviation(featuredTeam.teamId)}
          <span class="fu-spotlight-watermark font-display font-extrabold" aria-hidden="true">
            {abbreviation}
          </span>
          <div class="fu-spotlight-top flex flex-wrap items-center justify-between gap-2 w-full">
            <span class="fu-spotlight-kicker inline-flex items-center text-[var(--hs-muted)] hs-type-label font-bold uppercase">
              <Trophy size={12} aria-hidden="true" /> In the spotlight
            </span>
            <span class="fu-spotlight-kind hs-type-label font-bold">
              {UNIVERSE_KIND_LABELS[variant]}
            </span>
          </div>
          <div class="fu-spotlight-crest" data-plate={isDarkLogoTeam(featuredTeam.teamId) ? 'true' : undefined}>
            <TeamLogo
              franchiseId={featuredTeam.teamId}
              team={teamIdentityFor(featuredTeam.teamId)}
              seasonKey={featuredTeam.seasonKey}
              size="hero"
              eager
            />
          </div>
          <div class="fu-spotlight-copy">
            <h2>{featuredTeam.name}</h2>
            <p>{featuredTeam.seasonKey} · {featuredDetail}</p>
          </div>
          <div class="fu-spotlight-colors" aria-hidden="true">
            <span></span><span></span>
          </div>
        {:else}
          <div class="fu-spotlight-empty">
            <span class="fu-spotlight-crest fu-spotlight-crest-empty">
              <Trophy size={30} aria-hidden="true" />
            </span>
            <div class="fu-spotlight-copy">
              <h2>{FRANCHISE_UNIVERSE_NAME}</h2>
              <p>Pick a season and team to light up your colors.</p>
            </div>
          </div>
        {/if}
      </aside>
    </header>

    {#if controller.error !== null}
      <Alert tone="danger" title="Something went wrong">
        {controller.error}
      </Alert>
    {/if}
    {#if startError !== null}
      <Alert tone="danger" title="Could not start that run">{startError}</Alert>
    {/if}

    <section class="grid gap-3" aria-labelledby="fu-variants-heading">
      <div class="fu-section-head">
        <h2 id="fu-variants-heading" class="fu-section-title text-[var(--hs-ink)] font-display font-extrabold uppercase">
          Choose your mode
        </h2>
      </div>
      <CardGrid columns={3} mobile={1} gap="sm">
        {#each UNIVERSE_KINDS as kind (kind)}
          {@const meta = VARIANT_CARDS[kind]}
          {@const count = slotCountByKind[kind]}
          <div class="fu-variant-slot grid min-w-0" data-kind={kind}>
            <ModeCard
              title={UNIVERSE_KIND_LABELS[kind]}
              description={meta.blurb}
              cta={variant === kind ? 'Selected' : 'Choose'}
              facts={meta.facts.map((label) => ({ label }))}
              progress={count > 0 ? `${count} saved ${count === 1 ? 'run' : 'runs'}` : null}
              selected={variant === kind}
              onclick={() => selectVariant(kind)}
              class="fu-variant-card"
            >
              {#snippet icon()}
                {@render variantIcon(kind, 20)}
              {/snippet}
            </ModeCard>
          </div>
        {/each}
      </CardGrid>
    </section>

    <section class="fu-stage" data-variant={variant} aria-label={`${UNIVERSE_KIND_LABELS[variant]} setup`}>
      <header class="fu-stage-head">
        <div class="fu-stage-heading">
          <span class="fu-stage-icon" aria-hidden="true">
            {@render variantIcon(variant, 22)}
          </span>
          <div class="min-w-0">
            <h2 class="fu-stage-title text-[var(--hs-ink)] font-display font-extrabold uppercase">
              {VARIANT_CARDS[variant].stageTitle}
            </h2>
          </div>
        </div>
        <TextField
          label="Save name"
          bind:value={saveName}
          placeholder="e.g. Thunder rebuild"
          hint="Leave blank and we'll name it from your setup. New runs open a fresh slot."
          maxlength={48}
          disabled={controller.busy}
        />
      </header>

      <div class="fu-options">
        {#if variant !== 'hot-seat'}
          <Button
            variant="surface"
            class="fu-settings-trigger"
            disabled={controller.busy}
            aria-haspopup="dialog"
            onclick={() => (universeSettingsOpen = true)}
          >
            <span class="fu-settings-trigger-icon" aria-hidden="true">
              <SlidersHorizontal size={17} />
            </span>
            <span class="fu-settings-trigger-copy">
              <span class="fu-settings-trigger-kicker hs-type-label font-bold uppercase">Universe settings</span>
              <strong>
                {universeSettingsChanged === 0
                  ? 'Default rules'
                  : `${String(universeSettingsChanged)} setting${universeSettingsChanged === 1 ? '' : 's'} changed`}
              </strong>
              <span class="fu-settings-trigger-sub">
                {historyDriftLabel} · Injuries {pendingUniverseSettings.injuryFrequency}% · Offers {pendingUniverseSettings.incomingTradeOffers ===
                50
                  ? 'normal'
                  : pendingUniverseSettings.incomingTradeOffers === 0
                    ? 'quiet'
                    : pendingUniverseSettings.incomingTradeOffers === 100
                      ? 'up to 4×'
                      : 'custom'}
              </span>
            </span>
            <ChevronRight size={17} class="fu-settings-trigger-chevron" aria-hidden="true" />
          </Button>
        {:else}
          <div class="fu-locked-rules">
            <SlidersHorizontal size={17} aria-hidden="true" />
            <div>
              <span class="fu-settings-trigger-kicker hs-type-label font-bold uppercase">Locked gameplay modifiers</span>
              <strong>Each scenario owns its league rules</strong>
              <span class="fu-settings-trigger-sub">Inspect the full preset in the challenge briefing — sliders cannot be edited.</span>
            </div>
          </div>
        {/if}
        <SegmentedControl
          label="Sim style"
          value={controller.simPreference}
          options={[
            { value: 'stepped', label: 'Stepped + replays' },
            { value: 'quick', label: 'Quick sim' },
          ]}
          onchange={(next) => controller.setSimPreference(next)}
        />
        <SegmentedControl
          label="Staff help"
          value={pendingAutomationPreset}
          options={UNIVERSE_AUTOMATION_PRESETS.map((preset) => ({ value: preset.id, label: preset.label }))}
          onchange={(next) => (pendingAutomationPreset = next)}
        />
      </div>

      <div class="fu-stage-body">
        {#if variant === 'franchise'}
          <div class="fu-franchise">
            {#if seasonsLoading}
              <div class="fu-stage-state">
                <LoadingState variant="skeleton" lines={4} title="Loading seasons" />
              </div>
            {:else if seasonsError !== null || seasons.length === 0}
              <EmptyState
                kind="error"
                title="Seasons could not be loaded"
                message={seasonsError ?? 'No starting seasons are available yet.'}
                retry={() => void loadSeasons()}
                retryLabel="Reload seasons"
              />
            {:else}
              <div class="fu-franchise-grid">
                <div class="fu-picker">
                  <div class="fu-picker-controls">
                    <Select
                      label="Season"
                      value={seasonKey}
                      disabled={controller.busy}
                      hint={`${seasons.length} real ${seasons.length === 1 ? 'season' : 'seasons'} available`}
                      onchange={(event) => onSeasonChange(event.currentTarget.value)}
                    >
                      {#each [...seasons].reverse() as season (season.seasonKey)}
                        <option value={season.seasonKey}>{season.seasonKey}</option>
                      {/each}
                    </Select>
                    <TextField
                      label="Find a team"
                      type="search"
                      bind:value={teamQuery}
                      placeholder="Search team or abbreviation"
                      disabled={controller.busy}
                    >
                      {#snippet leading()}
                        <Search size={15} aria-hidden="true" />
                      {/snippet}
                    </TextField>
                    <Button
                      variant="surface"
                      disabled={controller.busy || filteredTeams.length === 0}
                      title="Pick a random team"
                      onclick={() => {
                        const pool = filteredTeams;
                        const pick = pool[Math.floor(Math.random() * pool.length)];
                        if (pick !== undefined) userTeamId = pick.teamId;
                      }}
                    >
                      <Dices size={15} aria-hidden="true" /> Random
                    </Button>
                  </div>

                  <div class="fu-team-grid-head">
                    <span class="fu-team-grid-label text-[var(--hs-ink)] hs-type-ui font-bold"> Choose a franchise </span>
                    <span class="text-[var(--hs-dim)] hs-type-label tabular-nums font-semibold">
                      {filteredTeams.length} of {teams.length} teams
                    </span>
                  </div>

                  {#if filteredTeams.length === 0}
                    <EmptyState title="No teams match that search" message="Try a city, nickname, or abbreviation." surface="none">
                      {#snippet actions()}
                        <Button size="sm" tone="secondary" onclick={() => (teamQuery = '')}>Clear search</Button>
                      {/snippet}
                    </EmptyState>
                  {:else}
                    <CardGrid
                      columns={4}
                      mobile={2}
                      gap="sm"
                      class="fu-team-grid max-h-[24.5rem] overflow-y-auto p-0.5"
                      role="group"
                      aria-label={`Teams in ${seasonKey}`}
                    >
                      {#each filteredTeams as team (team.teamId)}
                        {@const selected = team.teamId === userTeamId}
                        {@const abbreviation = franchiseAbbreviation(team.teamId)}
                        <DraftProspectRow
                          title={teamNickname(team.name)}
                          titleClass="font-display hs-type-subhead uppercase"
                          active={selected}
                          aria-pressed={selected}
                          aria-label={`${team.name}, ${abbreviation}`}
                          style={teamVars(team.teamId)}
                          disabled={controller.busy}
                          onclick={() => (userTeamId = team.teamId)}
                        >
                          {#snippet leading()}
                            <DraftTeamPlate dark={isDarkLogoTeam(team.teamId)}>
                              <TeamLogo franchiseId={team.teamId} team={teamIdentityFor(team.teamId)} {seasonKey} size="sm" />
                            </DraftTeamPlate>
                          {/snippet}
                          {#snippet meta()}{abbreviation}{team.topOverall != null ? ` · ${String(team.topOverall)}` : ''}{/snippet}
                          {#snippet trailing()}
                            {#if selected}
                              <span class="fu-team-check" aria-hidden="true">
                                <Check size={12} strokeWidth={3} />
                              </span>
                            {/if}
                          {/snippet}
                        </DraftProspectRow>
                      {/each}
                    </CardGrid>
                  {/if}
                </div>

                <aside class="fu-preview" style={teamVars(userTeamId)} aria-label="Your franchise">
                  {#if selectedTeam !== null}
                    {@const abbreviation = franchiseAbbreviation(selectedTeam.teamId)}
                    <span class="fu-preview-watermark font-display font-extrabold" aria-hidden="true">
                      {abbreviation}
                    </span>
                    <div class="fu-preview-top flex items-center justify-between gap-2">
                      <span class="fu-preview-kicker text-[var(--hs-muted)] hs-type-label font-bold uppercase"> Your franchise </span>
                      <span class="fu-preview-season hs-type-label font-bold tabular-nums">
                        {seasonKey}
                      </span>
                    </div>
                    <div class="fu-preview-crest" data-plate={isDarkLogoTeam(selectedTeam.teamId) ? 'true' : undefined}>
                      <TeamLogo
                        franchiseId={selectedTeam.teamId}
                        team={teamIdentityFor(selectedTeam.teamId)}
                        {seasonKey}
                        size="hero"
                        eager
                      />
                    </div>
                    <div class="fu-preview-name">
                      <h3>{selectedTeam.name}</h3>
                      <p>{abbreviation} · {seasonKey}</p>
                    </div>
                    <div class="fu-preview-colors" aria-hidden="true">
                      <span></span><span></span>
                    </div>
                    <dl class="fu-preview-facts">
                      <div>
                        <dt><ShieldCheck size={14} aria-hidden="true" /> Grading</dt>
                        <dd>Ungraded · no script</dd>
                      </div>
                      <div>
                        <dt><Clock3 size={14} aria-hidden="true" /> Clock</dt>
                        <dd>Run every season</dd>
                      </div>
                      {#if selectedTeam.starPlayerName}
                        <div>
                          <dt><Star size={14} aria-hidden="true" /> Star</dt>
                          <dd>
                            {selectedTeam.starPlayerName}{selectedTeam.topOverall != null
                              ? ` · ${String(selectedTeam.topOverall)} OVR`
                              : ''}
                          </dd>
                        </div>
                        <div>
                          <dt><Users size={14} aria-hidden="true" /> Core</dt>
                          <dd>
                            Top-5 avg {selectedTeam.coreOverall != null ? String(selectedTeam.coreOverall) : '—'} OVR
                          </dd>
                        </div>
                      {/if}
                      <div>
                        <dt><Archive size={14} aria-hidden="true" /> Saves</dt>
                        <dd>Fresh slot per run</dd>
                      </div>
                    </dl>
                    <p class="fu-preview-save m-0 text-[var(--hs-muted)] hs-type-label" aria-live="polite">
                      {#if hasCustomSaveName}
                        Saves as <strong>{previewSaveName}</strong>
                      {:else}
                        Will save as <strong>{previewSaveName}</strong>
                      {/if}
                    </p>
                    {#snippet startIcon()}
                      <ArrowRight size={17} aria-hidden="true" />
                    {/snippet}
                    <DraftActionBar
                      align="start"
                      primaryWidth="100%"
                      class="fu-start-btn"
                      hint={franchiseStartReason}
                      primary={{
                        label: 'Start franchise',
                        icon: startIcon,
                        loading: controller.busy,
                        disabled: !canStartFranchise,
                        onclick: startFranchise,
                      }}
                    />
                  {:else}
                    <div class="fu-preview-empty grid text-center">
                      <Trophy size={26} aria-hidden="true" />
                      <p>Pick a team to preview your franchise.</p>
                    </div>
                  {/if}
                </aside>
              </div>
            {/if}
          </div>
        {:else if variant === 'hot-seat'}
          <RebuildRushEntry
            selectedId={isRebuildRushScenario(controller.selectedScenarioId) ? controller.selectedScenarioId : 'start-with-nothing'}
            records={controller.records}
            slots={controller.slots}
            busy={controller.busy}
            onSelect={(id) => controller.selectScenario(id)}
            onStart={(id) =>
              void handleStart({ kind: 'hot-seat', scenarioId: id }, undefined, rebuildRushPresentationFor(id)?.definition.team.teamName)}
            onResume={(slot) => void controller.selectSlot(slot.runId)}
          />
        {:else}
          <FantasyDraftSetup {controller} onstart={startFromSetupComponent} onteamchange={handleFantasyTeamChange} />
        {/if}
      </div>
    </section>

    <!-- Phone/tablet primary action: the preview aside's Start button sits
       below a long team grid on stacked layouts, so mirror it in a sticky
       bar at the stage's end. The aside copy is hidden at these widths
       (display:none also removes it from the accessibility tree). -->
    {#if variant === 'franchise' && selectedTeam !== null}
      {#snippet startIconMobile()}
        <ArrowRight size={17} aria-hidden="true" />
      {/snippet}
      <div class="fu-mobile-startbar">
        <DraftActionBar
          align="start"
          primaryWidth="100%"
          hint={franchiseStartReason}
          primary={{
            label: 'Start franchise',
            icon: startIconMobile,
            loading: controller.busy,
            disabled: !canStartFranchise,
            onclick: startFranchise,
          }}
        />
      </div>
    {/if}

    <FranchiseUniverseSaveList {controller} />
  {/if}

  <UniverseSettingsDialog
    open={universeSettingsOpen}
    onOpenChange={(open) => (universeSettingsOpen = open)}
    values={pendingUniverseSettings}
    mode="setup"
    busy={controller.busy}
    onApply={(draftValues) => {
      pendingUniverseSettings = { ...draftValues };
      return { ok: true };
    }}
  />
</div>
