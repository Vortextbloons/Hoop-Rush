<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import {
    Archive,
    ArrowRight,
    Building2,
    Check,
    Clock3,
    Dices,
    Flame,
    History,
    Layers3,
    Search,
    ShieldCheck,
    Trophy,
    Users,
  } from '@lucide/svelte';
  import { franchiseAbbreviation, type MyNbaSetup } from '@hoop-rush/data-contracts';
  import { staticAsset } from '#lib/asset-url.js';
  import { FRANCHISE_UNIVERSE_NAME } from '#lib/branding.js';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import LoadingState from '#lib/components/ui/LoadingState.svelte';
  import ModeCard from '#lib/components/ui/ModeCard.svelte';
  import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
  import Select from '#lib/components/ui/Select.svelte';
  import TextField from '#lib/components/ui/TextField.svelte';
  import type { HotSeatController } from '../hot-seat/hot-seat-controller.svelte.js';
  import HotSeatEntry from '../hot-seat/HotSeatEntry.svelte';
  import {
    isDarkLogoTeam,
    scenarioMetaForId,
    scenarioMetaOf,
  } from '../hot-seat/hot-seat-presentation.js';
  import FantasyDraftSetup from './FantasyDraftSetup.svelte';
  import {
    franchiseTeamIdentity,
    franchiseTeamNickname,
    franchiseTeamVars,
  } from './franchise-team-style.js';
  import HistoricalSetup from './HistoricalSetup.svelte';
  import MyNbaSaveList from './MyNbaSaveList.svelte';
  import {
    MYNBA_KINDS,
    MYNBA_KIND_BLURBS,
    MYNBA_KIND_LABELS,
    resolveSaveName,
    validateMyNbaSetup,
  } from './my-nba-setup.js';
  import type { MyNbaKind, MyNbaSetupTeam, MyNbaStartingSeason } from './my-nba-types.js';

  let {
    controller,
    initialVariant = null,
  }: {
    controller: HotSeatController;
    initialVariant?: MyNbaKind | null;
  } = $props();

  const HERO_ART_URL = staticAsset('images/modes/hot-seat.png');
  const APP_ICON_URL = staticAsset('app-icon-96.png');

  interface VariantCardMeta {
    readonly blurb: string;
    readonly facts: readonly string[];
    readonly stageTitle: string;
  }

  const VARIANT_CARDS: Record<MyNbaKind, VariantCardMeta> = {
    franchise: {
      blurb: 'Pick any season and any team. Build a dynasty on your own clock.',
      facts: ['Open-ended', 'Any team'],
      stageTitle: 'Build your franchise',
    },
    'hot-seat': {
      blurb: 'Four pressure-cooker eras. Survive the four-year clock or get fired trying.',
      facts: ['4-season clock', 'Owner reviews'],
      stageTitle: 'Take the hot seat',
    },
    historical: {
      blurb: 'Replay a real season, change the ending, and grade it against history.',
      facts: ['One season', 'Graded vs. reality'],
      stageTitle: 'Rewrite a season',
    },
    'fantasy-draft': {
      blurb: 'Draft twelve players from one season onto your team and run the year.',
      facts: ['12 picks', 'Ungraded season'],
      stageTitle: 'Draft your roster',
    },
  };

  const STAGE_LABELS: Record<MyNbaKind, string> = {
    franchise: 'Franchise setup',
    'hot-seat': 'Hot Seat setup',
    historical: 'Historical setup',
    'fantasy-draft': 'Fantasy Draft setup',
  };

  let variant = $state<MyNbaKind>(untrack(() => initialVariant) ?? 'franchise');
  let saveName = $state('');
  /** Injury-frequency preset seeded into new runs ('' = league default). */
  let injuryPreset = $state('');
  const injuryFrequency = $derived(injuryPreset === '' ? undefined : Number(injuryPreset));
  let startError = $state<string | null>(null);

  // Franchise picker state (season/team from listStartingSeasons).
  let seasons = $state<readonly MyNbaStartingSeason[]>([]);
  let seasonsLoading = $state(true);
  let seasonsError = $state<string | null>(null);
  let seasonKey = $state('');
  let userTeamId = $state('');
  let teamQuery = $state('');

  // The embedded Historical and Fantasy setups report their current team so
  // the hero spotlight follows whichever path the player is exploring.
  let variantTeams = $state<{
    historical: MyNbaSetupTeam | null;
    'fantasy-draft': MyNbaSetupTeam | null;
  }>({ historical: null, 'fantasy-draft': null });

  const teams = $derived(seasons.find((season) => season.seasonKey === seasonKey)?.teams ?? []);
  const selectedTeam = $derived(teams.find((team) => team.teamId === userTeamId) ?? null);
  const selectedTeamName = $derived(selectedTeam?.name ?? undefined);
  const canStartFranchise = $derived(
    seasonKey.length > 0 && userTeamId.length > 0 && !controller.busy,
  );

  const filteredTeams = $derived.by(() => {
    const query = teamQuery.trim().toLowerCase();
    if (query.length === 0) return teams;
    return teams.filter((team) => {
      const abbreviation = franchiseAbbreviation(team.teamId).toLowerCase();
      return team.name.toLowerCase().includes(query) || abbreviation.includes(query);
    });
  });

  const slotCountByKind = $derived.by(() => {
    const counts: Record<MyNbaKind, number> = {
      franchise: 0,
      'hot-seat': 0,
      historical: 0,
      'fantasy-draft': 0,
    };
    for (const slot of controller.slots) counts[slot.kind] += 1;
    return counts;
  });

  const franchiseFeaturedTeam = $derived.by((): MyNbaSetupTeam | null =>
    selectedTeam !== null && seasonKey.length > 0
      ? { teamId: selectedTeam.teamId, name: selectedTeam.name, seasonKey }
      : null,
  );

  const hotSeatFeaturedTeam = $derived.by((): MyNbaSetupTeam | null => {
    const meta = scenarioMetaForId(controller.selectedScenarioId);
    return meta === null
      ? null
      : { teamId: meta.teamId, name: meta.teamName, seasonKey: meta.seasonKey };
  });

  const featuredTeam = $derived.by((): MyNbaSetupTeam | null => {
    switch (variant) {
      case 'franchise':
        return franchiseFeaturedTeam;
      case 'hot-seat':
        return hotSeatFeaturedTeam;
      case 'historical':
        return variantTeams.historical;
      case 'fantasy-draft':
        return variantTeams['fantasy-draft'];
    }
  });

  const featuredDetail = $derived.by((): string => {
    switch (variant) {
      case 'franchise':
        return 'Ungraded · Your clock';
      case 'hot-seat':
        return scenarioMetaForId(controller.selectedScenarioId)?.subtitle ?? '4-season clock';
      case 'historical':
        return 'One-season challenge';
      case 'fantasy-draft':
        return 'Draft your twelve · Ungraded';
    }
  });

  const previewSaveName = $derived.by(() => {
    if (selectedTeamName === undefined || seasonKey.length === 0) return '';
    const entered = saveName.trim().replace(/\s+/g, ' ').slice(0, 48);
    return entered.length > 0 ? entered : `${selectedTeamName} ${seasonKey}`;
  });

  const hasCustomSaveName = $derived(saveName.trim().length > 0);

  function teamVars(teamId: string | null | undefined): string {
    return franchiseTeamVars(teamId);
  }

  function teamIdentityFor(teamId: string) {
    return franchiseTeamIdentity(teamId);
  }

  function teamNickname(name: string): string {
    return franchiseTeamNickname(name);
  }

  function setVariantTeam(slot: 'historical' | 'fantasy-draft', team: MyNbaSetupTeam | null): void {
    const current = variantTeams[slot];
    if (
      current?.teamId === team?.teamId &&
      current?.name === team?.name &&
      current?.seasonKey === team?.seasonKey
    ) {
      return;
    }
    variantTeams = { ...variantTeams, [slot]: team };
  }

  function handleHistoricalTeamChange(team: MyNbaSetupTeam | null): void {
    setVariantTeam('historical', team);
  }

  function handleFantasyTeamChange(team: MyNbaSetupTeam | null): void {
    setVariantTeam('fantasy-draft', team);
  }

  function selectVariant(next: MyNbaKind): void {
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
        seasonKey = seasons[0]?.seasonKey ?? '';
        userTeamId = seasons[0]?.teams[0]?.teamId ?? '';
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

  async function handleStart(
    rawSetup: unknown,
    nameOverride?: string,
    teamNameHint?: string,
  ): Promise<void> {
    startError = null;
    if (controller.busy) return;
    const withOptions =
      injuryFrequency === undefined || typeof rawSetup !== 'object' || rawSetup === null
        ? rawSetup
        : { ...(rawSetup as Record<string, unknown>), injuryFrequency };
    const validated = validateMyNbaSetup(withOptions);
    if (!validated.ok) {
      startError = `Finish the setup above before starting — ${validated.message}`;
      return;
    }
    const setup = validated.setup;
    const name = resolveSaveName(nameOverride ?? saveName, setup, teamNameHint);
    try {
      const ok = await controller.startMyNba(setup, name);
      if (!ok) {
        startError =
          controller.error ?? 'That run could not be created. Your existing saves are unchanged.';
      }
    } catch (cause) {
      startError = cause instanceof Error ? cause.message : String(cause);
    }
  }

  function startFromSetupComponent(setup: MyNbaSetup, name?: string): void {
    const teamNameHint =
      setup.kind === 'historical'
        ? variantTeams.historical?.name
        : setup.kind === 'fantasy-draft'
          ? variantTeams['fantasy-draft']?.name
          : undefined;
    void handleStart(setup, name, teamNameHint);
  }

  function onSeasonChange(next: string): void {
    seasonKey = next;
    userTeamId = seasons.find((season) => season.seasonKey === next)?.teams[0]?.teamId ?? '';
    teamQuery = '';
  }

  function startFranchise(): void {
    if (!canStartFranchise) return;
    void handleStart({ kind: 'franchise', seasonKey, userTeamId }, undefined, selectedTeamName);
  }
</script>

{#snippet variantIcon(kind: MyNbaKind, size: number)}
  {#if kind === 'franchise'}
    <Building2 {size} aria-hidden="true" />
  {:else if kind === 'hot-seat'}
    <Flame {size} aria-hidden="true" />
  {:else if kind === 'historical'}
    <History {size} aria-hidden="true" />
  {:else}
    <Dices {size} aria-hidden="true" />
  {/if}
{/snippet}

<div
  class="fu-root hs-grid-safe grid w-full min-w-0 gap-5 sm:gap-6"
  data-mynba-entry
  data-variant={variant}
  style={teamVars(featuredTeam?.teamId)}
>
  <header class="fu-hero" aria-labelledby="fu-hero-heading">
    <div
      class="fu-hero-art"
      style:background-image={`url("${HERO_ART_URL}")`}
      aria-hidden="true"
    ></div>
    <div class="fu-hero-shade" aria-hidden="true"></div>

    <div class="fu-hero-copy">
      <div class="fu-hero-topline">
        <span class="fu-hero-brand">
          <img src={APP_ICON_URL} alt="" width="28" height="28" />
          Hoop Rush
        </span>
        <span class="fu-hero-mark">4 ways to play</span>
      </div>
      <h1 id="fu-hero-heading" class="fu-hero-title">{FRANCHISE_UNIVERSE_NAME}</h1>
      <p class="fu-hero-lede">
        Pick any era. Take any team. Build the front office, survive the hot seat, rewrite history,
        or draft a dream roster — every run gets its own save slot.
      </p>
      <ul class="fu-hero-pills" aria-label="Franchise Universe at a glance">
        <li><Users size={14} aria-hidden="true" /> 30 franchises</li>
        <li><Layers3 size={14} aria-hidden="true" /> 4 game styles</li>
        <li><ShieldCheck size={14} aria-hidden="true" /> Every run gets its own slot</li>
      </ul>
    </div>

    <aside
      class="fu-spotlight"
      style={teamVars(featuredTeam?.teamId)}
      aria-label={featuredTeam === null
        ? 'Featured franchise'
        : `Featured franchise: ${featuredTeam.name}, ${featuredTeam.seasonKey}`}
    >
      {#if featuredTeam !== null}
        {@const abbreviation = franchiseAbbreviation(featuredTeam.teamId)}
        <span class="fu-spotlight-watermark" aria-hidden="true">{abbreviation}</span>
        <div class="fu-spotlight-top">
          <span class="fu-spotlight-kicker">
            <Trophy size={12} aria-hidden="true" /> In the spotlight
          </span>
          <span class="fu-spotlight-kind">{MYNBA_KIND_LABELS[variant]}</span>
        </div>
        <div
          class="fu-spotlight-crest"
          data-plate={isDarkLogoTeam(featuredTeam.teamId) ? 'true' : undefined}
        >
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
        <h2 id="fu-variants-heading" class="fu-section-title">Four ways to run a franchise</h2>
      </div>
      <span class="fu-section-note">Switch anytime — saved runs stay untouched.</span>
    </div>
    <div class="fu-variant-grid">
      {#each MYNBA_KINDS as kind (kind)}
        {@const meta = VARIANT_CARDS[kind]}
        {@const count = slotCountByKind[kind]}
        <div class="fu-variant-slot" data-kind={kind}>
          <ModeCard
            title={MYNBA_KIND_LABELS[kind]}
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
    </div>
  </section>

  <section
    class="fu-stage"
    data-variant={variant}
    aria-label={`${MYNBA_KIND_LABELS[variant]} setup`}
  >
    <header class="fu-stage-head">
      <div class="fu-stage-heading">
        <span class="fu-stage-icon" aria-hidden="true">
          {@render variantIcon(variant, 22)}
        </span>
        <div class="min-w-0">
          <p class="fu-stage-kicker">{STAGE_LABELS[variant]}</p>
          <h2 class="fu-stage-title">{VARIANT_CARDS[variant].stageTitle}</h2>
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
      <Select
        label="Injury frequency"
        value={injuryPreset}
        disabled={controller.busy}
        hint="Seeded at tip-off; tune anytime in the Locker Room."
        onchange={(event) => (injuryPreset = event.currentTarget.value)}
      >
        <option value="">League default (55)</option>
        <option value="55">Arcade (55)</option>
        <option value="100">Standard (100)</option>
        <option value="150">Max (150)</option>
      </Select>
      <SegmentedControl
        label="Sim style"
        value={controller.simPreference}
        options={[
          { value: 'stepped', label: 'Stepped + replays' },
          { value: 'quick', label: 'Quick sim' },
        ]}
        onchange={(next) => controller.setSimPreference(next)}
      />
    </div>

    <div class="fu-stage-body">
      {#if variant === 'franchise'}
        <div class="fu-franchise">
          <div class="fu-franchise-intro">
            <div class="min-w-0">
              <h3 class="fu-block-title">Pick your era and team</h3>
              <p class="hs-body m-0 max-w-[64ch]">{MYNBA_KIND_BLURBS.franchise}</p>
            </div>
            <div class="fu-chip-row" aria-label="Franchise rules">
              <span class="fu-meta-chip">
                <ShieldCheck size={14} aria-hidden="true" /> Ungraded
              </span>
              <span class="fu-meta-chip">
                <Clock3 size={14} aria-hidden="true" /> Your clock
              </span>
              <span class="fu-meta-chip">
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
                    {#each seasons as season (season.seasonKey)}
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
                  <span class="fu-team-grid-label">Choose a franchise</span>
                  <span class="fu-team-grid-count">
                    {filteredTeams.length} of {teams.length} teams
                  </span>
                </div>

                {#if filteredTeams.length === 0}
                  <EmptyState
                    title="No teams match that search"
                    message="Try a city, nickname, or abbreviation."
                    surface="none"
                  >
                    {#snippet actions()}
                      <Button size="sm" tone="secondary" onclick={() => (teamQuery = '')}>
                        Clear search
                      </Button>
                    {/snippet}
                  </EmptyState>
                {:else}
                  <div class="fu-team-grid" role="group" aria-label={`Teams in ${seasonKey}`}>
                    {#each filteredTeams as team (team.teamId)}
                      {@const selected = team.teamId === userTeamId}
                      {@const abbreviation = franchiseAbbreviation(team.teamId)}
                      <button
                        type="button"
                        class="fu-team-tile"
                        data-selected={selected ? 'true' : undefined}
                        aria-pressed={selected}
                        aria-label={`${team.name}, ${abbreviation}`}
                        title={team.name}
                        style={teamVars(team.teamId)}
                        disabled={controller.busy}
                        onclick={() => (userTeamId = team.teamId)}
                      >
                        <span
                          class="fu-team-logo"
                          data-plate={isDarkLogoTeam(team.teamId) ? 'true' : undefined}
                          aria-hidden="true"
                        >
                          <TeamLogo
                            franchiseId={team.teamId}
                            team={teamIdentityFor(team.teamId)}
                            {seasonKey}
                            size="sm"
                          />
                        </span>
                        <span class="fu-team-copy">
                          <strong>{teamNickname(team.name)}</strong>
                          <span>{abbreviation}</span>
                        </span>
                        {#if selected}
                          <span class="fu-team-check" aria-hidden="true">
                            <Check size={12} strokeWidth={3} />
                          </span>
                        {/if}
                      </button>
                    {/each}
                  </div>
                {/if}
              </div>

              <aside class="fu-preview" style={teamVars(userTeamId)} aria-label="Your franchise">
                {#if selectedTeam !== null}
                  {@const abbreviation = franchiseAbbreviation(selectedTeam.teamId)}
                  <span class="fu-preview-watermark" aria-hidden="true">{abbreviation}</span>
                  <div class="fu-preview-top">
                    <span class="fu-preview-kicker">Your franchise</span>
                    <span class="fu-preview-season">{seasonKey}</span>
                  </div>
                  <div
                    class="fu-preview-crest"
                    data-plate={isDarkLogoTeam(selectedTeam.teamId) ? 'true' : undefined}
                  >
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
                    <div>
                      <dt><Archive size={14} aria-hidden="true" /> Saves</dt>
                      <dd>Fresh slot per run</dd>
                    </div>
                  </dl>
                  <p class="fu-preview-save" aria-live="polite">
                    {#if hasCustomSaveName}
                      Saves as <strong>{previewSaveName}</strong>
                    {:else}
                      Will save as <strong>{previewSaveName}</strong>
                    {/if}
                  </p>
                  <Button
                    tone="primary"
                    loading={controller.busy}
                    disabled={!canStartFranchise}
                    onclick={startFranchise}
                    class="fu-start-btn"
                  >
                    Start franchise
                    <ArrowRight size={17} aria-hidden="true" />
                  </Button>
                {:else}
                  <div class="fu-preview-empty">
                    <Trophy size={26} aria-hidden="true" />
                    <p>Pick a team to preview your franchise.</p>
                  </div>
                {/if}
              </aside>
            </div>
          {/if}
        </div>
      {:else if variant === 'hot-seat'}
        <HotSeatEntry
          activeRun={null}
          selectedId={controller.selectedScenarioId}
          records={controller.records}
          busy={controller.busy}
          embedded
          onSelect={(id) => controller.selectScenario(id)}
          onStart={(id) =>
            void handleStart(
              { kind: 'hot-seat', scenarioId: id },
              undefined,
              scenarioMetaOf(id).teamName,
            )}
          onResume={() => {}}
          onOpenFrozenReport={() => {}}
        />
      {:else if variant === 'historical'}
        <HistoricalSetup
          {controller}
          onstart={startFromSetupComponent}
          onteamchange={handleHistoricalTeamChange}
        />
      {:else}
        <FantasyDraftSetup
          {controller}
          onstart={startFromSetupComponent}
          onteamchange={handleFantasyTeamChange}
        />
      {/if}
    </div>
  </section>

  <MyNbaSaveList {controller} />
</div>

<style>
  .fu-root {
    width: 100%;
    max-width: var(--shell-max-width, 80rem);
    margin-inline: auto;
    padding-bottom: 0.25rem;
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
      linear-gradient(
        92deg,
        rgb(6 8 12 / 0.97) 0%,
        rgb(7 9 13 / 0.88) 44%,
        rgb(7 9 13 / 0.38) 74%,
        rgb(7 9 13 / 0.52) 100%
      ),
      radial-gradient(
        62% 100% at 88% 52%,
        color-mix(in oklab, var(--fu-team) 36%, transparent) 0%,
        transparent 70%
      );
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
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.08rem;
    font-weight: 800;
    letter-spacing: 0.06em;
    line-height: 1;
    text-transform: uppercase;
  }

  .fu-hero-brand img {
    width: 1.75rem;
    height: 1.75rem;
    border-radius: 0.35rem;
    box-shadow: 0 4px 14px -6px rgb(0 0 0 / 0.8);
  }

  .fu-hero-mark {
    display: inline-flex;
    align-items: center;
    padding: 0.22rem 0.55rem;
    border: 1px solid color-mix(in oklab, var(--fu-team) 44%, var(--hs-line-strong));
    border-radius: 0.25rem;
    background: rgb(8 10 14 / 0.55);
    color: var(--fu-team-text);
    font-size: 0.68rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    line-height: 1.2;
    text-transform: uppercase;
  }

  .fu-hero-title {
    margin: 0;
    max-width: 9ch;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: clamp(2.85rem, 5.8vw, 5rem);
    font-weight: 800;
    letter-spacing: -0.02em;
    line-height: 0.84;
    text-shadow: 0 8px 30px rgb(0 0 0 / 0.55);
    text-transform: uppercase;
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
    border-radius: 0.5rem;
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
    background: repeating-linear-gradient(
      -32deg,
      rgb(255 255 255 / 0.025) 0 14px,
      transparent 14px 38px
    );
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
    font-family: var(--hs-font-display);
    font-size: clamp(6.5rem, 10vw, 9rem);
    font-weight: 800;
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

  .fu-spotlight-top {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    width: 100%;
  }

  .fu-spotlight-kicker {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    color: var(--hs-muted);
    font-size: 0.68rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    line-height: 1.2;
    text-transform: uppercase;
  }

  .fu-spotlight-kicker :global(svg) {
    color: var(--hs-gold-bright);
  }

  .fu-spotlight-kind {
    padding: 0.2rem 0.5rem;
    border: 1px solid color-mix(in oklab, var(--fu-team) 42%, rgb(243 241 235 / 0.18));
    border-radius: 0.25rem;
    background: rgb(8 10 14 / 0.45);
    color: var(--fu-team-text);
    font-size: 0.68rem;
    font-weight: 700;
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
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: clamp(1.5rem, 2.4vw, 1.95rem);
    font-weight: 800;
    letter-spacing: -0.005em;
    line-height: 0.95;
    text-transform: uppercase;
  }

  .fu-section-note {
    color: var(--hs-dim);
    font-size: 0.78rem;
    font-weight: 500;
  }

  /* --------------------------------------------------------------------------
   * Variant chooser cards (shared ModeCard skin)
   * ------------------------------------------------------------------------ */

  .fu-variant-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 0.75rem;
  }

  .fu-variant-slot {
    display: grid;
    min-width: 0;
  }

  .fu-variant-slot :global(.fu-variant-card) {
    width: 100%;
    height: 100%;
    border-radius: 0.5rem;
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

  .fu-variant-slot[data-kind='historical'] :global(.ui-mode-card-icon) {
    border-color: rgb(143 203 255 / 0.22);
    background: rgb(143 203 255 / 0.1);
    color: #8fcbff;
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
    background: linear-gradient(
      180deg,
      color-mix(in oklab, var(--hs-select) 10%, #1b2029) 0%,
      #11141a 74%
    );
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

  .fu-stage[data-variant='historical'] {
    --fu-accent: #8fcbff;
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
    background: radial-gradient(
      60% 160% at 0% 0%,
      color-mix(in oklab, var(--fu-accent) 9%, transparent),
      transparent 70%
    );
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
    margin: 0;
    color: var(--fu-accent);
    font-size: 0.7rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    line-height: 1.3;
    text-transform: uppercase;
  }

  .fu-stage-title {
    margin: 0.12rem 0 0;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: clamp(1.5rem, 2.3vw, 1.95rem);
    font-weight: 800;
    letter-spacing: -0.005em;
    line-height: 0.95;
    text-transform: uppercase;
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
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: clamp(1.3rem, 2vw, 1.6rem);
    font-weight: 800;
    line-height: 1;
    text-transform: uppercase;
  }

  .fu-chip-row {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }

  .fu-meta-chip {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    padding: 0.3rem 0.58rem;
    border: 1px solid var(--hs-line);
    border-radius: 0.28rem;
    background: rgb(243 241 235 / 0.04);
    color: var(--hs-muted);
    font-size: 0.72rem;
    font-weight: 600;
    line-height: 1.2;
    white-space: nowrap;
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
    color: var(--hs-ink);
    font-size: 0.78rem;
    font-weight: 700;
    letter-spacing: 0.02em;
  }

  .fu-team-grid-count {
    color: var(--hs-dim);
    font-size: 0.72rem;
    font-variant-numeric: tabular-nums;
    font-weight: 600;
  }

  .fu-team-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.5rem;
    align-content: start;
    max-height: 24.5rem;
    overflow-y: auto;
    padding: 0.1rem 0.3rem 0.2rem 0.1rem;
    scrollbar-gutter: stable;
  }

  .fu-team-tile {
    position: relative;
    display: flex;
    align-items: center;
    gap: 0.55rem;
    width: 100%;
    min-width: 0;
    min-height: 3.55rem;
    padding: 0.42rem 0.5rem;
    border: 1px solid var(--hs-line);
    border-radius: 0.4rem;
    background: rgb(8 11 16 / 0.62);
    color: var(--hs-ink);
    text-align: left;
    cursor: pointer;
    transition:
      border-color 140ms ease,
      background-color 140ms ease,
      transform 140ms ease,
      box-shadow 140ms ease;
  }

  .fu-team-tile:hover:not(:disabled) {
    border-color: color-mix(in oklab, var(--fu-team) 50%, var(--hs-line-strong));
    background: linear-gradient(
      135deg,
      color-mix(in oklab, var(--fu-team) 12%, #131822) 0%,
      #10141b 82%
    );
    transform: translateY(-1px);
  }

  .fu-team-tile:focus-visible {
    outline: 2px solid var(--hs-select);
    outline-offset: 2px;
  }

  .fu-team-tile:disabled {
    cursor: not-allowed;
    opacity: 0.55;
  }

  .fu-team-tile[data-selected='true'] {
    border-color: color-mix(in oklab, var(--fu-team) 62%, #f3f1eb);
    background: linear-gradient(
      135deg,
      color-mix(in oklab, var(--fu-team) 26%, #161b24) 0%,
      #10141b 80%
    );
    box-shadow:
      inset 0 0 0 1px color-mix(in oklab, var(--fu-team) 32%, transparent),
      0 10px 24px -18px color-mix(in oklab, var(--fu-team) 70%, #000);
  }

  .fu-team-logo {
    display: grid;
    place-items: center;
    flex: none;
    width: 2.35rem;
    height: 2.35rem;
    border: 1px solid rgb(243 241 235 / 0.1);
    border-radius: 999px;
    background: radial-gradient(
      circle at 36% 28%,
      rgb(243 241 235 / 0.16) 0%,
      rgb(8 10 14 / 0.32) 72%
    );
  }

  .fu-team-logo[data-plate='true'] {
    border-color: rgb(255 255 255 / 0.38);
    background: #e7ebf2;
  }

  .fu-team-logo :global(.team-logo[data-size='sm']) {
    width: 1.75rem;
    height: 1.75rem;
  }

  .fu-team-copy {
    display: grid;
    flex: 1;
    gap: 0.15rem;
    min-width: 0;
  }

  .fu-team-copy strong {
    overflow: hidden;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.02rem;
    font-weight: 800;
    letter-spacing: 0.015em;
    line-height: 1;
    text-overflow: ellipsis;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .fu-team-copy span {
    color: var(--hs-dim);
    font-size: 0.66rem;
    font-weight: 700;
    letter-spacing: 0.05em;
    line-height: 1;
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
    border-radius: 0.5rem;
    background:
      radial-gradient(
        90% 64% at 86% 2%,
        color-mix(in oklab, var(--fu-team) 36%, transparent) 0%,
        transparent 64%
      ),
      radial-gradient(
        74% 58% at 4% 100%,
        color-mix(in oklab, var(--fu-team-2) 18%, transparent) 0%,
        transparent 70%
      ),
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
    font-family: var(--hs-font-display);
    font-size: 6.8rem;
    font-weight: 800;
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

  .fu-preview-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .fu-preview-kicker {
    color: var(--hs-muted);
    font-size: 0.68rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .fu-preview-season {
    padding: 0.18rem 0.45rem;
    border: 1px solid color-mix(in oklab, var(--fu-team) 35%, var(--hs-line));
    border-radius: 0.25rem;
    background: rgb(8 10 14 / 0.45);
    color: var(--fu-team-text);
    font-size: 0.7rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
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
    margin: 0;
    padding: 0.55rem 0.65rem;
    border: 1px dashed color-mix(in oklab, var(--hs-line-strong) 78%, transparent);
    border-radius: 0.3rem;
    background: rgb(8 10 14 / 0.4);
    color: var(--hs-muted);
    font-size: 0.73rem;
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
    justify-content: center;
    width: 100%;
    min-height: 3rem;
  }

  .fu-preview-empty {
    display: grid;
    gap: 0.6rem;
    justify-items: center;
    padding: 1.5rem 0.5rem;
    color: var(--fu-team-text);
    text-align: center;
  }

  .fu-preview-empty p {
    margin: 0;
    color: var(--hs-muted);
    font-size: 0.82rem;
  }

  /* --------------------------------------------------------------------------
   * Responsive layout
   * ------------------------------------------------------------------------ */

  @media (min-width: 560px) {
    .fu-picker-controls {
      grid-template-columns: minmax(10rem, 0.72fr) minmax(0, 1.28fr);
    }
  }

  @media (min-width: 640px) {
    .fu-variant-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  @media (min-width: 760px) {
    .fu-team-grid {
      grid-template-columns: repeat(3, minmax(0, 1fr));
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

  @media (min-width: 1060px) {
    .fu-team-grid {
      grid-template-columns: repeat(4, minmax(0, 1fr));
    }
  }

  @media (min-width: 1100px) {
    .fu-variant-grid {
      grid-template-columns: repeat(4, minmax(0, 1fr));
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .fu-variant-slot :global(.fu-variant-card),
    .fu-team-tile {
      transition: none;
    }

    .fu-variant-slot :global(.fu-variant-card[data-selected='true']),
    .fu-team-tile:hover:not(:disabled) {
      transform: none;
    }
  }
</style>
