<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import {
    Archive,
    ArrowRight,
    Building2,
    Check,
    ChevronRight,
    Clock3,
    Dices,
    Flame,
    Layers3,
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
    STAGE_LABELS,
    teamNameHintForSetup,
    teamsForSeason,
    VARIANT_CARDS,
    withUniverseSettingsForSetup,
    type UniverseVariantTeams,
  } from './universe-entry-model.js';
  import FranchiseUniverseUniverseSettingsDialog from '../FranchiseUniverseUniverseSettingsDialog.svelte';
  import { UNIVERSE_AUTOMATION_PRESETS, type UniverseAutomationPresetId } from '@hoop-rush/data-contracts';
  import { UNIVERSE_KINDS, UNIVERSE_KIND_BLURBS, UNIVERSE_KIND_LABELS, resolveSaveName, validateUniverseSetup } from './universe-setup.js';
  import type { UniverseKind, UniverseSetupTeam, UniverseStartingSeason } from './universe-types.js';

  let { controller, initialVariant = null }: { controller: UniverseController; initialVariant?: UniverseKind | null } = $props();

  const HERO_ART_URL = staticAsset('images/modes/franchise-universe.png');
  const APP_ICON_URL = staticAsset('app-icon-96.png');

  let variant = $state<UniverseKind>(untrack(() => initialVariant) ?? 'franchise');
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
        <span class="fu-hero-mark inline-flex items-center hs-type-label font-bold uppercase"> 3 ways to play </span>
      </div>
      <h1 id="fu-hero-heading" class="fu-hero-title m-0 text-[var(--hs-ink)] font-display font-extrabold uppercase">
        {FRANCHISE_UNIVERSE_NAME}
      </h1>
      <p class="fu-hero-lede">
        Pick any era. Take any team. Build the front office, take on a Rebuild Rush disaster, or draft a dream roster — every run gets its
        own save slot.
      </p>
      <ul class="fu-hero-pills" aria-label="Franchise Universe at a glance">
        <li><Users size={14} aria-hidden="true" /> 30 franchises</li>
        <li><Layers3 size={14} aria-hidden="true" /> 3 game styles</li>
        <li><ShieldCheck size={14} aria-hidden="true" /> Every run gets its own slot</li>
      </ul>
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
      <div>
        <p class="hs-label m-0">Choose your path</p>
        <h2 id="fu-variants-heading" class="fu-section-title text-[var(--hs-ink)] font-display font-extrabold uppercase">
          Three ways to run a franchise
        </h2>
      </div>
      <span class="fu-section-note text-[var(--hs-dim)] hs-type-ui"> Switch anytime — saved runs stay untouched. </span>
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
          <p class="fu-stage-kicker m-0 hs-type-label font-bold uppercase">
            {STAGE_LABELS[variant]}
          </p>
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
        <button
          type="button"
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
        </button>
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
          <div class="fu-franchise-intro">
            <div class="min-w-0">
              <h3 class="fu-block-title text-[var(--hs-ink)] font-display font-extrabold leading-none uppercase">Pick your era and team</h3>
              <p class="hs-body m-0 max-w-[64ch]">{UNIVERSE_KIND_BLURBS.franchise}</p>
            </div>
            <div class="fu-chip-row" aria-label="Franchise rules">
              <span class="fu-meta-chip inline-flex items-center text-[var(--hs-muted)] hs-type-label font-semibold whitespace-nowrap">
                <ShieldCheck size={14} aria-hidden="true" /> Ungraded
              </span>
              <span class="fu-meta-chip inline-flex items-center text-[var(--hs-muted)] hs-type-label font-semibold whitespace-nowrap">
                <Clock3 size={14} aria-hidden="true" /> Your clock
              </span>
              <span class="fu-meta-chip inline-flex items-center text-[var(--hs-muted)] hs-type-label font-semibold whitespace-nowrap">
                <Archive size={14} aria-hidden="true" /> Every season
              </span>
            </div>
          </div>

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
                    <TeamLogo franchiseId={selectedTeam.teamId} team={teamIdentityFor(selectedTeam.teamId)} {seasonKey} size="hero" eager />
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
                          {selectedTeam.starPlayerName}{selectedTeam.topOverall != null ? ` · ${String(selectedTeam.topOverall)} OVR` : ''}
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

  <FranchiseUniverseUniverseSettingsDialog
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

<style>
  .fu-root {
    width: 100%;
    max-width: var(--shell-max-width, 80rem);
    margin-inline: auto;
    padding-bottom: 0.25rem;
  }

  /* Desktop uses the preview aside's Start button; the sticky mirror
     bar only exists on stacked layouts (see the 959px block below). */
  .fu-mobile-startbar {
    display: none;
  }

  /* --------------------------------------------------------------------------
   * Hero stage
   * ------------------------------------------------------------------------ */

  .fu-hero {
    position: relative;
    display: grid;
    gap: 1.15rem;
    overflow: hidden;
    padding: clamp(1.1rem, 2.5vw, 2rem);
    border: 1px solid var(--hs-line-strong);
    border-radius: 0.6rem;
    background: #0a0d13;
    box-shadow: var(--hs-shadow-stage);
    isolation: isolate;
  }

  .fu-hero::before {
    content: '';
    position: absolute;
    inset: 0 0 auto;
    z-index: 3;
    height: 3px;
    background: linear-gradient(90deg, var(--fu-team), var(--fu-team-2) 48%, transparent 92%);
  }

  .fu-hero-art {
    position: absolute;
    inset: 0;
    z-index: -2;
    background-position: center 62%;
    background-size: cover;
    opacity: 0.38;
    filter: saturate(0.7);
  }

  .fu-hero-shade {
    position: absolute;
    inset: 0;
    z-index: -1;
    background:
      linear-gradient(92deg, rgb(6 8 12 / 0.97) 0%, rgb(7 9 13 / 0.88) 44%, rgb(7 9 13 / 0.38) 74%, rgb(7 9 13 / 0.52) 100%),
      radial-gradient(62% 100% at 88% 52%, color-mix(in oklab, var(--fu-team) 36%, transparent) 0%, transparent 70%);
  }

  .fu-hero-copy {
    position: relative;
    z-index: 1;
    display: grid;
    gap: 0.9rem;
    align-content: center;
    min-width: 0;
  }

  .fu-hero-topline {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.55rem 0.8rem;
  }

  .fu-hero-brand {
    letter-spacing: 0.06em;
  }

  .fu-hero-brand img {
    width: 1.75rem;
    height: 1.75rem;
    border-radius: 0.35rem;
    box-shadow: 0 4px 14px -6px rgb(0 0 0 / 0.8);
  }

  .fu-hero-mark {
    padding: 0.22rem 0.55rem;
    border: 1px solid color-mix(in oklab, var(--fu-team) 44%, var(--hs-line-strong));
    border-radius: var(--hs-radius-sm);
    background: rgb(8 10 14 / 0.55);
    color: var(--fu-team-text);
    letter-spacing: 0.04em;
    line-height: 1.2;
  }

  .fu-hero-title {
    max-width: 9ch;
    font-size: clamp(2.85rem, 5.8vw, 5rem);
    letter-spacing: -0.02em;
    line-height: 0.84;
    text-shadow: 0 8px 30px rgb(0 0 0 / 0.55);
    text-wrap: balance;
  }

  .fu-hero-lede {
    margin: 0;
    max-width: 48ch;
    color: rgb(243 241 235 / 0.84);
    font-size: clamp(0.9375rem, 1vw, 1.05rem);
    line-height: 1.6;
  }

  .fu-hero-pills {
    display: flex;
    flex-wrap: wrap;
    gap: 0.45rem;
    margin: 0.15rem 0 0;
    padding: 0;
    list-style: none;
  }

  .fu-hero-pills li {
    display: inline-flex;
    align-items: center;
    gap: 0.42rem;
    padding: 0.36rem 0.68rem;
    border: 1px solid rgb(243 241 235 / 0.14);
    border-radius: 0.3rem;
    background: rgb(8 10 14 / 0.56);
    color: rgb(243 241 235 / 0.82);
    font-size: 0.77rem;
    font-weight: 600;
    line-height: 1.2;
    backdrop-filter: blur(6px);
  }

  .fu-hero-pills :global(svg) {
    flex: none;
    color: var(--hs-gold-bright);
  }

  .fu-spotlight {
    position: relative;
    z-index: 1;
    display: grid;
    gap: 0.7rem;
    justify-items: center;
    align-content: center;
    min-width: 0;
    overflow: hidden;
    padding: 1.15rem 1rem 0.95rem;
    border: 1px solid rgb(243 241 235 / 0.14);
    border-radius: var(--hs-radius-lg);
    background: linear-gradient(
      158deg,
      color-mix(in oklab, var(--fu-team) 24%, #181d27) 0%,
      rgb(13 17 24 / 0.93) 54%,
      rgb(8 10 14 / 0.96) 100%
    );
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.1),
      0 26px 46px -28px #000;
    text-align: center;
  }

  .fu-spotlight::after {
    content: '';
    position: absolute;
    inset: 0;
    z-index: 0;
    background: repeating-linear-gradient(-32deg, rgb(255 255 255 / 0.025) 0 14px, transparent 14px 38px);
    pointer-events: none;
    mask-image: linear-gradient(180deg, black, transparent 78%);
    -webkit-mask-image: linear-gradient(180deg, black, transparent 78%);
  }

  .fu-spotlight-watermark {
    position: absolute;
    right: -0.06em;
    bottom: -0.2em;
    z-index: 0;
    color: rgb(243 241 235 / 0.06);
    font-size: clamp(6.5rem, 10vw, 9rem);
    letter-spacing: -0.04em;
    line-height: 0.72;
    pointer-events: none;
    user-select: none;
  }

  .fu-spotlight-top,
  .fu-spotlight-crest,
  .fu-spotlight-copy,
  .fu-spotlight-colors,
  .fu-spotlight-empty {
    position: relative;
    z-index: 1;
  }

  .fu-spotlight-kicker {
    gap: 0.35rem;
    letter-spacing: 0.08em;
    line-height: 1.2;
  }

  .fu-spotlight-kicker :global(svg) {
    color: var(--hs-gold-bright);
  }

  .fu-spotlight-kind {
    padding: 0.2rem 0.5rem;
    border: 1px solid color-mix(in oklab, var(--fu-team) 42%, rgb(243 241 235 / 0.18));
    border-radius: var(--hs-radius-sm);
    background: rgb(8 10 14 / 0.45);
    color: var(--fu-team-text);
    line-height: 1.2;
  }

  .fu-spotlight-crest {
    display: grid;
    place-items: center;
    width: clamp(8.5rem, 13vw, 10.5rem);
    aspect-ratio: 1;
    padding: 0.8rem;
    border: 1px solid color-mix(in oklab, var(--fu-team) 52%, rgb(243 241 235 / 0.3));
    border-radius: 999px;
    background: radial-gradient(
      circle at 36% 28%,
      rgb(243 241 235 / 0.24) 0%,
      color-mix(in oklab, var(--fu-team) 34%, #0d1117) 42%,
      rgb(7 9 13 / 0.95) 100%
    );
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.24),
      0 24px 48px -22px color-mix(in oklab, var(--fu-team) 65%, #000);
  }

  .fu-spotlight-crest[data-plate='true'] {
    border-color: rgb(255 255 255 / 0.55);
    background: radial-gradient(circle at 36% 28%, #ffffff 0%, #dbe2ed 48%, #98a5b8 100%);
  }

  .fu-spotlight-crest :global(.team-logo[data-size='hero']) {
    width: clamp(6rem, 9.4vw, 7.7rem);
    height: clamp(6rem, 9.4vw, 7.7rem);
  }

  .fu-spotlight-copy h2 {
    margin: 0;
    max-width: 16ch;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: clamp(1.8rem, 2.6vw, 2.4rem);
    font-weight: 800;
    line-height: 0.9;
    text-wrap: balance;
    text-transform: uppercase;
  }

  .fu-spotlight-copy p {
    margin: 0.28rem 0 0;
    color: var(--fu-team-text);
    font-size: 0.8rem;
    font-weight: 600;
    line-height: 1.4;
  }

  .fu-spotlight-colors {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0.22rem;
    width: 100%;
    max-width: 14rem;
    margin-top: 0.1rem;
  }

  .fu-spotlight-colors span {
    height: 0.3rem;
    border-radius: 999px;
    box-shadow: inset 0 0 0 1px rgb(255 255 255 / 0.12);
  }

  .fu-spotlight-colors span:first-child {
    background: var(--fu-team);
  }

  .fu-spotlight-colors span:last-child {
    background: var(--fu-team-2);
  }

  .fu-spotlight-empty {
    display: grid;
    gap: 1rem;
    justify-items: center;
    padding: 0.5rem 0;
  }

  .fu-spotlight-crest-empty {
    width: 7rem;
    padding: 0;
    color: var(--fu-team-text);
  }

  /* --------------------------------------------------------------------------
   * Section headings
   * ------------------------------------------------------------------------ */

  .fu-section-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: 0.4rem 1rem;
  }

  .fu-section-title {
    margin: 0.15rem 0 0;
    font-size: clamp(1.5rem, 2.4vw, 1.95rem);
    letter-spacing: -0.005em;
    line-height: 0.95;
  }

  .fu-section-note {
    font-weight: 500;
  }

  /* --------------------------------------------------------------------------
   * Variant chooser cards (shared ModeCard skin)
   * ------------------------------------------------------------------------ */

  .fu-variant-slot :global(.fu-variant-card) {
    width: 100%;
    height: 100%;
    border-radius: var(--hs-radius-lg);
    background: linear-gradient(180deg, rgb(23 28 37 / 0.92) 0%, rgb(15 18 24 / 0.98) 100%);
    box-shadow:
      inset 0 1px 0 rgb(243 241 235 / 0.06),
      var(--hs-shadow-panel);
    transition:
      transform 160ms ease,
      border-color 160ms ease,
      background 160ms ease;
  }

  .fu-variant-slot :global(.fu-variant-card:hover) {
    border-color: var(--hs-line-strong);
  }

  .fu-variant-slot :global(.fu-variant-card:focus-visible) {
    outline: 2px solid var(--hs-select);
    outline-offset: 2px;
  }

  .fu-variant-slot :global(.fu-variant-card .ui-mode-card-icon) {
    display: grid;
    place-items: center;
    width: 2.35rem;
    height: 2.35rem;
    margin: 0.85rem 0.95rem 0;
    border: 1px solid var(--hs-line);
    border-radius: 0.4rem;
    background: rgb(243 241 235 / 0.055);
    color: var(--hs-gold-bright);
  }

  .fu-variant-slot[data-kind='franchise'] :global(.ui-mode-card-icon) {
    border-color: rgb(255 218 70 / 0.22);
    background: rgb(255 218 70 / 0.09);
    color: var(--hs-gold-bright);
  }

  .fu-variant-slot[data-kind='hot-seat'] :global(.ui-mode-card-icon) {
    border-color: rgb(255 156 111 / 0.22);
    background: rgb(255 156 111 / 0.1);
    color: #ff9c6f;
  }

  .fu-variant-slot[data-kind='fantasy-draft'] :global(.ui-mode-card-icon) {
    border-color: rgb(201 173 255 / 0.22);
    background: rgb(201 173 255 / 0.1);
    color: #c9adff;
  }

  .fu-variant-slot :global(.fu-variant-card .ui-mode-card-body) {
    gap: 0.35rem;
    padding: 0.7rem 0.95rem 0.5rem;
  }

  .fu-variant-slot :global(.fu-variant-card .ui-mode-card-title) {
    color: var(--hs-ink);
    font-size: 1.48rem;
    letter-spacing: 0.005em;
    line-height: 0.95;
  }

  .fu-variant-slot :global(.fu-variant-card .ui-mode-card-description) {
    min-height: 2.7em;
    color: var(--hs-muted);
    font-size: 0.79rem;
    line-height: 1.45;
  }

  .fu-variant-slot :global(.fu-variant-card .ui-mode-card-progress) {
    margin-top: 0.05rem;
    color: var(--hs-good);
    font-family: var(--hs-font-body);
    font-size: 0.7rem;
    font-weight: 700;
    letter-spacing: 0;
    line-height: 1.4;
    text-transform: none;
  }

  .fu-variant-slot :global(.fu-variant-card .ui-mode-card-facts) {
    gap: 0.25rem 0.65rem;
    margin-top: 0.1rem;
  }

  .fu-variant-slot :global(.fu-variant-card .ui-mode-card-fact) {
    color: var(--hs-dim);
    font-family: var(--hs-font-body);
    font-size: 0.7rem;
    font-weight: 600;
    letter-spacing: 0;
    text-transform: none;
  }

  .fu-variant-slot :global(.fu-variant-card .ui-mode-card-cta) {
    padding: 0.55rem 0.95rem 0.7rem;
    border-top: 1px solid var(--hs-line-soft);
    color: var(--hs-muted);
    font-family: var(--hs-font-body);
    font-size: 0.78rem;
    font-weight: 700;
    letter-spacing: 0;
    text-transform: none;
  }

  .fu-variant-slot :global(.fu-variant-card[data-selected='true']) {
    border-color: var(--hs-select);
    background: linear-gradient(180deg, color-mix(in oklab, var(--hs-select) 10%, #1b2029) 0%, #11141a 74%);
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.1),
      0 16px 34px -24px #000,
      0 0 0 1px color-mix(in oklab, var(--hs-select) 30%, transparent);
    transform: translateY(-2px);
  }

  .fu-variant-slot :global(.fu-variant-card[data-selected='true'] .ui-mode-card-cta) {
    color: var(--hs-select);
  }

  .fu-variant-slot :global(.fu-variant-card[data-selected='true'] .ui-mode-card-icon) {
    box-shadow: inset 0 0 0 1px color-mix(in oklab, currentColor 16%, transparent);
  }

  /* --------------------------------------------------------------------------
   * Setup stage & shared save-name field
   * ------------------------------------------------------------------------ */

  .fu-stage {
    --fu-accent: var(--hs-select);
    position: relative;
    overflow: hidden;
    border: 1px solid var(--hs-line);
    border-radius: 0.6rem;
    background: linear-gradient(180deg, #111620 0%, #0d1016 100%);
    box-shadow: var(--hs-shadow-panel);
  }

  .fu-stage[data-variant='franchise'] {
    --fu-accent: #ffda46;
  }

  .fu-stage[data-variant='hot-seat'] {
    --fu-accent: #ff9c6f;
  }

  .fu-stage[data-variant='fantasy-draft'] {
    --fu-accent: #c9adff;
  }

  .fu-stage::before {
    content: '';
    position: absolute;
    inset: 0 0 auto;
    z-index: 2;
    height: 2px;
    background: linear-gradient(90deg, var(--fu-accent), transparent 72%);
  }

  .fu-stage-head {
    display: grid;
    gap: 0.85rem;
    padding: 1.1rem clamp(1rem, 2vw, 1.5rem);
    border-bottom: 1px solid var(--hs-line-soft);
    background: radial-gradient(60% 160% at 0% 0%, color-mix(in oklab, var(--fu-accent) 9%, transparent), transparent 70%);
  }

  .fu-stage-heading {
    display: flex;
    align-items: center;
    gap: 0.8rem;
    min-width: 0;
  }

  .fu-stage-icon {
    display: grid;
    place-items: center;
    flex: none;
    width: 2.8rem;
    height: 2.8rem;
    border: 1px solid color-mix(in oklab, var(--fu-accent) 36%, var(--hs-line));
    border-radius: 0.45rem;
    background: color-mix(in oklab, var(--fu-accent) 11%, var(--hs-surface-2));
    color: var(--fu-accent);
  }

  .fu-stage-kicker {
    color: var(--fu-accent);
    letter-spacing: 0.08em;
    line-height: 1.3;
  }

  .fu-stage-title {
    margin: 0.12rem 0 0;
    font-size: clamp(1.5rem, 2.3vw, 1.95rem);
    letter-spacing: -0.005em;
    line-height: 0.95;
  }

  .fu-stage-head :global(.ui-field-hint) {
    font-size: 0.7rem;
    line-height: 1.35;
  }

  .fu-stage-body {
    display: grid;
    gap: 1rem;
    padding: clamp(1rem, 2vw, 1.5rem);
  }

  .fu-options {
    display: grid;
    gap: 0.85rem;
    align-items: end;
    padding: 0.9rem clamp(1rem, 2vw, 1.5rem) 0;
  }

  @media (min-width: 640px) {
    .fu-options {
      grid-template-columns: minmax(14rem, 1fr) auto;
    }
  }

  .fu-settings-trigger {
    display: flex;
    align-items: center;
    gap: 0.7rem;
    width: 100%;
    min-height: 3.6rem;
    padding: 0.55rem 0.7rem;
    border: 1px solid var(--hs-line);
    border-radius: 0.45rem;
    background:
      radial-gradient(80% 120% at 0% 0%, color-mix(in oklab, var(--fu-accent) 13%, transparent), transparent 70%), rgb(243 241 235 / 0.03);
    color: var(--hs-ink);
    font: inherit;
    text-align: left;
    cursor: pointer;
    transition:
      border-color 150ms ease,
      background-color 150ms ease,
      transform 150ms ease;
  }

  .fu-settings-trigger:hover:not(:disabled) {
    border-color: color-mix(in oklab, var(--fu-accent) 55%, var(--hs-line));
    transform: translateY(-1px);
  }

  .fu-settings-trigger:focus-visible {
    outline: 2px solid var(--fu-accent);
    outline-offset: 2px;
  }

  .fu-settings-trigger:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }

  .fu-locked-rules {
    display: flex;
    align-items: center;
    gap: 0.7rem;
    min-height: 3.6rem;
    padding: 0.55rem 0.7rem;
    border: 1px dashed color-mix(in oklab, var(--fu-accent) 42%, var(--hs-line));
    border-radius: 0.45rem;
    background: color-mix(in oklab, var(--fu-accent) 7%, rgb(243 241 235 / 0.03));
    color: var(--hs-ink);
  }

  .fu-locked-rules > :global(svg) {
    flex: none;
    color: var(--fu-accent);
  }

  .fu-locked-rules > div {
    display: grid;
    gap: 0.08rem;
    min-width: 0;
  }

  .fu-locked-rules strong {
    font-family: var(--hs-font-display);
    font-size: 1.05rem;
    font-weight: 800;
    line-height: 1;
    text-transform: uppercase;
  }

  .fu-settings-trigger-icon {
    display: grid;
    place-items: center;
    flex: none;
    width: 2.4rem;
    height: 2.4rem;
    border: 1px solid color-mix(in oklab, var(--fu-accent) 36%, var(--hs-line));
    border-radius: 0.4rem;
    background: color-mix(in oklab, var(--fu-accent) 11%, var(--hs-surface-2));
    color: var(--fu-accent);
  }

  .fu-settings-trigger-copy {
    display: grid;
    gap: 0.08rem;
    flex: 1 1 auto;
    min-width: 0;
  }

  .fu-settings-trigger-kicker {
    color: var(--fu-accent);
    letter-spacing: 0.08em;
    line-height: 1.2;
  }

  .fu-settings-trigger-copy strong {
    font-family: var(--hs-font-display);
    font-size: 1.18rem;
    font-weight: 800;
    line-height: 1;
    text-transform: uppercase;
    letter-spacing: 0.02em;
  }

  .fu-settings-trigger-sub {
    overflow: hidden;
    font-size: 0.72rem;
    font-weight: 600;
    line-height: 1.3;
    color: var(--hs-muted);
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .fu-settings-trigger :global(.fu-settings-trigger-chevron) {
    flex: none;
    color: var(--hs-muted);
  }

  .fu-stage-state {
    padding: 0.5rem 0;
  }

  /* --------------------------------------------------------------------------
   * Franchise setup: season/team picker + live franchise preview
   * ------------------------------------------------------------------------ */

  .fu-franchise {
    display: grid;
    gap: 1rem;
  }

  .fu-franchise-intro {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: 0.75rem 1.25rem;
  }

  .fu-block-title {
    margin: 0 0 0.3rem;
    font-size: clamp(1.3rem, 2vw, 1.6rem);
  }

  .fu-chip-row {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }

  .fu-meta-chip {
    gap: 0.35rem;
    padding: 0.3rem 0.58rem;
    border: 1px solid var(--hs-line);
    border-radius: 0.28rem;
    background: rgb(243 241 235 / 0.04);
    line-height: 1.2;
  }

  .fu-meta-chip :global(svg) {
    flex: none;
    color: var(--hs-gold-bright);
  }

  .fu-franchise-grid {
    display: grid;
    gap: 1rem;
    align-items: start;
  }

  .fu-picker {
    display: grid;
    gap: 0.75rem;
    min-width: 0;
  }

  .fu-picker-controls {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 0.7rem;
  }

  .fu-team-grid-head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.25rem 0.75rem;
  }

  .fu-team-grid-label {
    letter-spacing: 0.02em;
  }

  .fu-team-check {
    display: grid;
    place-items: center;
    flex: none;
    width: 1.22rem;
    height: 1.22rem;
    margin-left: auto;
    border-radius: 999px;
    background: var(--hs-select);
    color: var(--hs-select-ink);
  }

  .fu-preview {
    position: relative;
    display: grid;
    gap: 0.7rem;
    align-content: start;
    min-width: 0;
    overflow: hidden;
    padding: 1rem;
    border: 1px solid color-mix(in oklab, var(--fu-team) 34%, var(--hs-line-strong));
    border-radius: var(--hs-radius-lg);
    background:
      radial-gradient(90% 64% at 86% 2%, color-mix(in oklab, var(--fu-team) 36%, transparent) 0%, transparent 64%),
      radial-gradient(74% 58% at 4% 100%, color-mix(in oklab, var(--fu-team-2) 18%, transparent) 0%, transparent 70%),
      linear-gradient(165deg, #171c25 0%, #0e1117 68%);
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.08),
      0 22px 42px -30px #000;
    isolation: isolate;
  }

  .fu-preview-watermark {
    position: absolute;
    top: -0.12em;
    right: -0.08em;
    z-index: 0;
    color: rgb(243 241 235 / 0.055);
    font-size: 6.8rem;
    letter-spacing: -0.04em;
    line-height: 0.75;
    pointer-events: none;
    user-select: none;
  }

  .fu-preview-top,
  .fu-preview-crest,
  .fu-preview-name,
  .fu-preview-colors,
  .fu-preview-facts,
  .fu-preview-save,
  .fu-preview-empty {
    position: relative;
    z-index: 1;
  }

  .fu-preview-kicker {
    letter-spacing: 0.08em;
  }

  .fu-preview-season {
    padding: 0.18rem 0.45rem;
    border: 1px solid color-mix(in oklab, var(--fu-team) 35%, var(--hs-line));
    border-radius: var(--hs-radius-sm);
    background: rgb(8 10 14 / 0.45);
    color: var(--fu-team-text);
    line-height: 1.2;
  }

  .fu-preview-crest {
    display: grid;
    place-items: center;
    width: 8.6rem;
    height: 8.6rem;
    margin: 0.15rem auto 0.05rem;
    padding: 0.7rem;
    border: 1px solid color-mix(in oklab, var(--fu-team) 50%, rgb(243 241 235 / 0.3));
    border-radius: 999px;
    background: radial-gradient(
      circle at 36% 28%,
      rgb(243 241 235 / 0.24) 0%,
      color-mix(in oklab, var(--fu-team) 34%, #0d1117) 42%,
      rgb(7 9 13 / 0.95) 100%
    );
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.25),
      0 20px 40px -20px color-mix(in oklab, var(--fu-team) 65%, #000);
  }

  .fu-preview-crest[data-plate='true'] {
    border-color: rgb(255 255 255 / 0.55);
    background: radial-gradient(circle at 36% 28%, #ffffff 0%, #dbe2ed 48%, #98a5b8 100%);
  }

  .fu-preview-crest :global(.team-logo[data-size='hero']) {
    width: 6.6rem;
    height: 6.6rem;
  }

  .fu-preview-name {
    text-align: center;
  }

  .fu-preview-name h3 {
    margin: 0;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: clamp(1.75rem, 2.4vw, 2.2rem);
    font-weight: 800;
    line-height: 0.88;
    text-wrap: balance;
    text-transform: uppercase;
  }

  .fu-preview-name p {
    margin: 0.28rem 0 0;
    color: var(--fu-team-text);
    font-size: 0.76rem;
    font-weight: 600;
    letter-spacing: 0.015em;
  }

  .fu-preview-colors {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0.22rem;
  }

  .fu-preview-colors span {
    height: 0.3rem;
    border-radius: 999px;
    box-shadow: inset 0 0 0 1px rgb(255 255 255 / 0.12);
  }

  .fu-preview-colors span:first-child {
    background: var(--fu-team);
  }

  .fu-preview-colors span:last-child {
    background: var(--fu-team-2);
  }

  .fu-preview-facts {
    display: grid;
    gap: 0.42rem;
    margin: 0.1rem 0 0;
    padding: 0.65rem 0 0;
    border-top: 1px solid rgb(243 241 235 / 0.1);
  }

  .fu-preview-facts div {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
  }

  .fu-preview-facts dt {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    color: var(--hs-muted);
    font-size: 0.74rem;
    font-weight: 500;
  }

  .fu-preview-facts dt :global(svg) {
    flex: none;
    color: var(--hs-gold-bright);
  }

  .fu-preview-facts dd {
    margin: 0;
    color: var(--hs-ink);
    font-size: 0.75rem;
    font-weight: 600;
    text-align: right;
  }

  .fu-preview-save {
    padding: 0.55rem 0.65rem;
    border: 1px dashed color-mix(in oklab, var(--hs-line-strong) 78%, transparent);
    border-radius: 0.3rem;
    background: rgb(8 10 14 / 0.4);
    line-height: 1.4;
    overflow-wrap: anywhere;
  }

  .fu-preview-save strong {
    color: var(--hs-ink);
    font-weight: 700;
  }

  .fu-preview :global(.fu-start-btn) {
    position: relative;
    z-index: 1;
  }

  .fu-preview :global(.fu-start-btn .ui-btn) {
    min-height: 3rem;
    justify-content: center;
  }

  .fu-preview-empty {
    gap: 0.6rem;
    justify-items: center;
    padding: 1.5rem 0.5rem;
    color: var(--fu-team-text);
  }

  .fu-preview-empty p {
    margin: 0;
    color: var(--hs-muted);
    font-size: 0.82rem;
  }

  /* --------------------------------------------------------------------------
   * Responsive layout
   * ------------------------------------------------------------------------ */

  @media (min-width: 480px) {
    .fu-picker-controls {
      grid-template-columns: minmax(10rem, 0.72fr) minmax(0, 1.28fr);
    }
  }

  @media (min-width: 900px) {
    .fu-hero {
      grid-template-columns: minmax(0, 1.1fr) minmax(18rem, 0.9fr);
      align-items: center;
      gap: clamp(1.25rem, 3vw, 2.5rem);
      min-height: 23rem;
      padding: clamp(1.5rem, 2.8vw, 2.35rem);
    }

    .fu-spotlight {
      min-height: 19.5rem;
      padding: 1.25rem 1.2rem 1.05rem;
    }

    .fu-stage-head {
      grid-template-columns: minmax(0, 1fr) minmax(15rem, 19rem);
      align-items: end;
      gap: 1.25rem;
    }
  }

  @media (min-width: 920px) {
    .fu-franchise-grid {
      grid-template-columns: minmax(0, 1fr) minmax(17.5rem, 20rem);
      gap: 1.15rem;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .fu-variant-slot :global(.fu-variant-card) {
      transition: none;
    }

    .fu-variant-slot :global(.fu-variant-card[data-selected='true']) {
      transform: none;
    }
  }

  /* --------------------------------------------------------------------------
   * Phone layout: compact hero, horizontal spotlight + preview banners,
   * and variant choices as slim rows instead of three tall stacked cards.
   * Every element survives — it just stops eating the whole viewport.
   * ------------------------------------------------------------------------ */

  @media (max-width: 759px) {
    .fu-hero {
      gap: 0.8rem;
      padding: 0.85rem;
    }
    .fu-hero-title {
      font-size: clamp(1.95rem, 8.5vw, 2.6rem);
    }
    .fu-hero-pills li {
      flex: 1 1 auto;
      justify-content: center;
    }
    .fu-spotlight {
      grid-template-columns: auto minmax(0, 1fr);
      gap: 0.55rem 0.8rem;
      justify-items: stretch;
      padding: 0.85rem 0.9rem;
      text-align: left;
    }
    .fu-spotlight-top {
      grid-column: 1 / -1;
    }
    .fu-spotlight-crest {
      width: 4.6rem;
      height: 4.6rem;
      padding: 0.5rem;
    }
    .fu-spotlight-crest :global(.team-logo[data-size='hero']) {
      width: 3.6rem;
      height: 3.6rem;
    }
    .fu-spotlight-copy {
      align-self: center;
    }
    .fu-spotlight-copy h2 {
      max-width: none;
      font-size: 1.45rem;
    }
    .fu-spotlight-colors {
      grid-column: 1 / -1;
      max-width: none;
    }
    .fu-spotlight-watermark {
      font-size: 4.5rem;
    }
    .fu-spotlight-empty {
      grid-column: 1 / -1;
    }
  }

  @media (max-width: 959px) {
    .fu-preview {
      grid-template-columns: auto minmax(0, 1fr);
      gap: 0.55rem 0.85rem;
      padding: 0.85rem 0.9rem;
    }
    .fu-preview-top {
      grid-column: 1 / -1;
    }
    .fu-preview-crest {
      width: 4.6rem;
      height: 4.6rem;
      margin: 0;
      padding: 0.5rem;
    }
    .fu-preview-crest :global(.team-logo[data-size='hero']) {
      width: 3.6rem;
      height: 3.6rem;
    }
    .fu-preview-name {
      align-self: center;
      text-align: left;
    }
    .fu-preview-name h3 {
      font-size: 1.5rem;
    }
    .fu-preview-colors {
      grid-column: 1 / -1;
    }
    .fu-preview-facts {
      grid-column: 1 / -1;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 0.5rem;
    }
    .fu-preview-facts div {
      flex-direction: column;
      align-items: center;
      gap: 0.15rem;
      text-align: center;
    }
    .fu-preview-facts dd {
      text-align: center;
    }
    .fu-preview-save {
      grid-column: 1 / -1;
    }
    .fu-preview :global(.fu-start-btn) {
      /* Replaced by the sticky mirror bar below the stage. */
      display: none;
    }
    .fu-preview-empty {
      grid-column: 1 / -1;
    }
    /* The team grid scrolls with the page on stacked layouts — a nested
       scroll well traps touch scrolling inside the page. :global +
       !important: the grid root lives in CardGrid (no scope hash reaches
       it) and the max-h/overflow utilities must lose. */
    :global(.fu-team-grid) {
      max-height: none !important;
      overflow: visible !important;
    }
    .fu-root {
      padding-bottom: 6.5rem;
    }
    .fu-mobile-startbar {
      display: block;
      position: sticky;
      bottom: calc(env(safe-area-inset-bottom, 0px) + 0.5rem);
      z-index: var(--hs-z-startbar);
      margin-top: 0.75rem;
      padding: 0.6rem 0.7rem;
      border: 1px solid var(--hs-line-strong);
      border-radius: 0.55rem;
      background: color-mix(in oklab, var(--hs-surface-2) 92%, transparent);
      box-shadow: 0 18px 34px -18px rgb(0 0 0 / 0.85);
      backdrop-filter: blur(10px);
      -webkit-backdrop-filter: blur(10px);
    }
    .fu-mobile-startbar :global(.ui-draft-action-bar-hint) {
      margin-top: 0.35rem;
    }
  }

  @media (max-width: 639px) {
    .fu-variant-slot :global(.fu-variant-card) {
      display: grid;
      grid-template-columns: auto minmax(0, 1fr) auto;
      align-items: center;
      text-align: left;
    }
    .fu-variant-slot :global(.fu-variant-card[data-selected='true']) {
      transform: none;
    }
    .fu-variant-slot :global(.fu-variant-card .ui-mode-card-icon) {
      margin: 0.7rem 0 0.7rem 0.8rem;
    }
    .fu-variant-slot :global(.fu-variant-card .ui-mode-card-body) {
      padding: 0.65rem 0.7rem;
    }
    .fu-variant-slot :global(.fu-variant-card .ui-mode-card-title) {
      font-size: 1.25rem;
    }
    .fu-variant-slot :global(.fu-variant-card .ui-mode-card-description) {
      min-height: 0;
    }
    /* Facts repeat the description ("Open-ended · Any team") — dropping
       them on phones keeps each choice to title + one-line gist + CTA. */
    .fu-variant-slot :global(.fu-variant-card .ui-mode-card-facts) {
      display: none;
    }
    .fu-variant-slot :global(.fu-variant-card .ui-mode-card-progress) {
      display: none;
    }
    .fu-variant-slot :global(.fu-variant-card .ui-mode-card-cta) {
      align-self: center;
      padding: 0.65rem 0.8rem 0.65rem 0.4rem;
      border-top: 0;
    }
    .fu-variant-slot :global(.fu-variant-card .ui-mode-card-cta-arrow) {
      display: none;
    }
    .fu-stage-body {
      padding: 0.75rem;
    }
    .fu-stage-head {
      padding: 0.75rem;
    }
    .fu-options {
      padding-inline: 0.75rem;
    }
    /* Sim-style / destiny segment groups stretch to equal cells instead
       of ragged natural widths on phones. */
    .fu-options :global(.ui-segmented) {
      display: flex;
      width: 100%;
    }
    .fu-options :global(.ui-segmented button) {
      flex: 1 1 0;
    }
    .fu-franchise-intro {
      padding-inline: 0.15rem;
    }
    /* Team rows: tighter, still 44px+ targets via the row button. */
    :global(.fu-team-grid .ui-draft-prospect-row) {
      gap: 0.5rem;
      padding: 0.45rem 0.6rem;
    }
  }
</style>
