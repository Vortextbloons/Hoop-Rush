<script lang="ts">
  import {
    Check,
    ChevronRight,
    Pause,
    Play,
    Radio,
    RefreshCw,
    RotateCcw,
    Shield,
    Target,
    Waypoints,
  } from '@lucide/svelte';
  import PortraitFace from '#lib/components/PortraitFace.svelte';
  import PlayerFace from '#lib/components/PlayerFace.svelte';
  import { initialsOf } from '#lib/branding.js';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import PageShell from '#lib/components/ui/PageShell.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import { jerseyForFranchise } from '#lib/portraits/jersey-palettes.js';
  import HoopLegacyCareerNav from './HoopLegacyCareerNav.svelte';
  import HoopLegacyGamecast from './HoopLegacyGamecast.svelte';
  import HoopLegacyFreeAgencyView from './HoopLegacyFreeAgencyView.svelte';
  import HoopLegacyUnsignedRecoveryPanel from './HoopLegacyUnsignedRecoveryPanel.svelte';
  import HoopLegacyPlayerView from './HoopLegacyPlayerView.svelte';
  import HoopLegacySeasonPanel from './HoopLegacySeasonView.svelte';
  import HoopLegacyPlayoffView from './HoopLegacyPlayoffView.svelte';
  import HoopLegacyOffseasonPanel from './HoopLegacyOffseasonPanel.svelte';
  import HoopLegacyTrainingCampPanel from './HoopLegacyTrainingCampPanel.svelte';
  import HoopLegacyCareerHistory from './HoopLegacyCareerHistory.svelte';
  import HoopLegacySeasonSummary from './HoopLegacySeasonSummary.svelte';
  import HoopLegacyAuditionPanel from './HoopLegacyAuditionPanel.svelte';
  import HoopLegacyDevelopmentPanel from './HoopLegacyDevelopmentPanel.svelte';
  import HoopLegacyPositionAssignmentCard from './HoopLegacyPositionAssignmentCard.svelte';
  import HoopLegacyFactsList from './HoopLegacyFactsList.svelte';
  import HoopLegacyPanelHead from './HoopLegacyPanelHead.svelte';
  import HoopLegacyOverallChip from './HoopLegacyOverallChip.svelte';
  import HoopLegacyTeamMark from './HoopLegacyTeamMark.svelte';
  import { hoopLegacyCareerNavItemsOf } from './hoop-legacy-view.js';
  import type {
    HoopLegacyCareerViewProps,
    HoopLegacyCareerSummaryView,
    HoopLegacyChoiceResultView,
    HoopLegacyDecisionView,
    HoopLegacyFeaturedOpponentView,
    HoopLegacyFixtureView,
    HoopLegacyHealthView,
    HoopLegacySeasonGameMarkerView,
    HoopLegacySeasonStatLineView,
    HoopLegacySeasonView,
    HoopLegacyTeamView,
    HoopLegacyViewAction,
  } from './hoop-legacy-view.js';
  import HoopLegacyCourtLines from './HoopLegacyCourtLines.svelte';
  import './hoop-legacy-theme.css';

  let {
    universe,
    season,
    offseason = null,
    camp = null,
    freeAgency = null,
    history = null,
    manifest,
    playback,
    playbackFixture = null,
    gamecastPlayers,
    onSimulateCareer,
    onNextGame,
    onPause,
    onSelectApproach,
    onSelectDevelopment,
    onRespondPositionAssignment,
    onSimulateDecision,
    onWatchDecision,
    onDismissPlayback,
    onAbandonRun,
    onReloadUniverse,
    onRetry,
    onAdvanceOffseason,
    onSelectPlan,
    onToggleCustomFocus,
    onSelectDevelopmentFocus,
    onSelectUpgradeFocus,
    onChangeUpgradePoints,
    onSelectContractChoice,
    onToggleRetirement,
    onDismissCamp,
    onSelectFreeAgentOffer,
    onSignFreeAgent,
    unsignedRecovery = null,
    onSelectUnsignedRecoveryTeam,
    onSelectUnsignedRecoveryFocus,
    onAttemptUnsignedRecovery,
    onAdvanceLeagueWhileUnsigned,
    onClaimCapBreaker = () => undefined,
    onSelectCapBreakerGrant = () => undefined,
    onSelectCapBreakerRating = () => undefined,
    onSpendCapBreaker = () => undefined,
    onRetryCapBreaker = () => undefined,
    onPlaystyleTendencyChange = () => undefined,
    onClearPlaystyleTendency = () => undefined,
    onSavePlaystyle = () => undefined,
    onRetryPlaystyle = () => undefined,
    onSelectHistorySeason,
    audition = null,
    onStartAudition,
    onReviewAudition,
    onOpenSeasonBox,
    onCloseSeasonBox,
    destination = 'home',
    playerDestination = null,
    seasonDestination = null,
    playoffDestination = null,
    onSelectDestination = () => undefined,
  }: HoopLegacyCareerViewProps = $props();

  let confirmAbandon = $state(false);

  const career = $derived(universe.career ?? null);
  const careerNavItems = $derived(hoopLegacyCareerNavItemsOf(season.stage));

  function teamAccentCss(franchiseId: string | null | undefined): string {
    const colour =
      jerseyForFranchise(franchiseId, 'home') ?? jerseyForFranchise(franchiseId, 'away');
    if (colour === null) return '';
    const luminance = (0.2126 * colour.r + 0.7152 * colour.g + 0.0722 * colour.b) / 255;
    const lift = luminance < 0.2 ? 0.5 : luminance < 0.34 ? 0.24 : 0;
    const channel = (value: number) => Math.round(value + (255 - value) * lift);
    return `#${[channel(colour.r), channel(colour.g), channel(colour.b)]
      .map((value) => value.toString(16).padStart(2, '0'))
      .join('')}`;
  }

  const accentTeamId = $derived(
    career?.team.id ||
      season.nextFixture?.home.id ||
      season.nextFixture?.away.id ||
      season.decision?.fixture.home.id ||
      season.decision?.fixture.away.id ||
      null,
  );
  const teamAccent = $derived(teamAccentCss(accentTeamId));
  const worldStyle = $derived(teamAccent ? `--hl-team: ${teamAccent}` : undefined);

  const masthead = $derived.by(() => {
    if (destination === 'player') {
      return {
        eyebrow: 'MyCAREER / My Player',
        title: 'My Player',
        description: 'Ratings, development caps, and the growth plan for your athlete.',
      };
    }
    if (destination === 'season') {
      return {
        eyebrow: 'MyCAREER / Season Hub',
        title: season.headline,
        description: season.description,
      };
    }
    if (destination === 'playoffs') {
      return {
        eyebrow: 'MyCAREER / Playoffs',
        title: season.headline,
        description: season.description,
      };
    }
    if (freeAgency !== null) {
      return {
        eyebrow: 'MyCAREER / Free Agency',
        title: freeAgency.headline,
        description: freeAgency.description,
      };
    }
    return {
      eyebrow: 'MyCAREER / Home',
      title: season.headline,
      description: season.description,
    };
  });
  /** The committed result that belongs to the watched tape, when it is the latest one. */
  const watchedResult = $derived.by(() => {
    if (playback === null) return null;
    const last = season.lastResult;
    return last !== null && last.fixture.id === playback.fixtureId ? last : null;
  });
  const watchedFixture = $derived(playbackFixture ?? watchedResult?.fixture ?? null);

  function openPlaybackBox(): void {
    const fixtureId = watchedResult?.savedBoxFixtureId ?? null;
    if (fixtureId === null) return;
    run(onDismissPlayback);
    onOpenSeasonBox?.(fixtureId);
  }

  function run(action: HoopLegacyViewAction | undefined): void {
    if (action !== undefined) void action();
  }

  function approachIcon(id: string) {
    return id === 'scoring-load' ? Target : id === 'creation-load' ? Waypoints : Shield;
  }

  function markerLabel(marker: HoopLegacySeasonGameMarkerView): string {
    if (marker.played) return `Game ${marker.gameNumber} in the books`;
    if (marker.current) return `Game ${marker.gameNumber} is next`;
    if (marker.meaningful) return `Game ${marker.gameNumber} is a decision game`;
    return `Game ${marker.gameNumber} still to play`;
  }

  function resultSideLabel(result: HoopLegacyChoiceResultView): string {
    return result.won === null ? 'Result saved' : result.won ? 'Win' : 'Loss';
  }
</script>

{#snippet teamMark(team: HoopLegacyTeamView, size = 'h-9 w-9')}
  <HoopLegacyTeamMark {team} {manifest} className={size} variant="career" />
{/snippet}

{#snippet playerChip(playerId: string, displayName: string, caption: string, detail: string | null)}
  {@const player = gamecastPlayers[playerId] ?? null}
  <span class="flex items-center gap-2">
    {#if manifest && player?.playerExternalId}
      <PlayerFace
        player={{ playerId: player.playerId, playerExternalId: player.playerExternalId }}
        {manifest}
        size="sm"
        fallbackInitials={initialsOf(displayName)}
      />
    {:else}
      <span class="hl-face-fb h-9 w-9" aria-hidden="true">{initialsOf(displayName)}</span>
    {/if}
    <span class="grid min-w-0">
      <span class="hl-kick">{caption}</span>
      <strong class="truncate">{displayName}</strong>
      {#if detail !== null}
        <span class="hl-muted text-sm">{detail}</span>
      {/if}
    </span>
  </span>
{/snippet}

{#snippet athleteStrip(health: HoopLegacyHealthView | null)}
  {#if career !== null}
    <div class="mt-4 flex flex-wrap items-center gap-2.5" aria-label="Your player for this game">
      <PortraitFace
        portraitId={career.portrait.id ?? null}
        franchiseId={career.team.id || null}
        size="md"
        fallbackInitials={career.portrait.initials || 'HL'}
      />
      <div class="grid min-w-0">
        <strong class="truncate">{career.displayName}</strong>
        <span class="hl-muted text-sm"
          >{career.positionLabel} · {career.archetypeLabel} · {career.overall} OVR</span
        >
      </div>
      {@render teamMark(career.team, 'h-8 w-8')}
      <span class="hl-chip">{career.roleLabel}</span>
      <span class="hl-chip">{career.minutesLabel}</span>
      {#if health !== null}
        <span class="hl-chip" data-tone={health.tone}>{health.label}</span>
      {/if}
    </div>
  {/if}
{/snippet}

{#snippet featuredOpponentChip(featured: HoopLegacyFeaturedOpponentView)}
  {@render playerChip(
    featured.playerId,
    featured.displayName,
    'Featured player',
    `${String(featured.overall)} OVR`,
  )}
{/snippet}

{#snippet fixtureMatchup(fixture: HoopLegacyFixtureView)}
  {@const userTeamId = career?.team.id ?? ''}
  {@const featured = fixture.featuredOpponent ?? null}
  <div class="hl-matchup">
    <div
      class="hl-matchup-side"
      data-user={fixture.away.id !== '' && fixture.away.id === userTeamId}
    >
      <span class="hl-role"
        >Away{#if fixture.away.id !== '' && fixture.away.id === userTeamId}
          · You{/if}</span
      >
      {@render teamMark(fixture.away, 'h-12 w-12')}
      <span class="hl-matchup-abbr">{fixture.away.abbreviation}</span>
      <span class="hl-matchup-name">{fixture.away.label}</span>
      {#if featured !== null && userTeamId !== '' && fixture.away.id !== userTeamId && fixture.home.id === userTeamId}
        <span class="mt-1">{@render featuredOpponentChip(featured)}</span>
      {/if}
    </div>
    <div class="hl-versus">
      <span class="hl-versus-at" aria-hidden="true">at</span>
      <span class="hl-versus-label">{fixture.label}</span>
    </div>
    <div
      class="hl-matchup-side"
      data-user={fixture.home.id !== '' && fixture.home.id === userTeamId}
    >
      <span class="hl-role"
        >Home{#if fixture.home.id !== '' && fixture.home.id === userTeamId}
          · You{/if}</span
      >
      {@render teamMark(fixture.home, 'h-12 w-12')}
      <span class="hl-matchup-abbr">{fixture.home.abbreviation}</span>
      <span class="hl-matchup-name">{fixture.home.label}</span>
      {#if featured !== null && userTeamId !== '' && fixture.home.id !== userTeamId && fixture.away.id === userTeamId}
        <span class="mt-1">{@render featuredOpponentChip(featured)}</span>
      {/if}
    </div>
  </div>
{/snippet}

{#snippet careerHero(view: HoopLegacyCareerSummaryView)}
  <Panel as="section" padding="none" class="overflow-hidden" aria-label="Career home">
    <div class="grid sm:grid-cols-[22rem_minmax(0,1fr)]">
      <div class="hl-visual relative min-h-64 rounded-none border-0">
        <span class="hl-visual-court" aria-hidden="true"><HoopLegacyCourtLines /></span>
        <PortraitFace
          portraitId={view.portrait.id ?? null}
          franchiseId={view.team.id || null}
          size="fill"
          class="absolute inset-0 h-full w-full"
          fallbackInitials={view.portrait.initials || 'HL'}
        />
        <span class="hl-ovr hl-ovr--abs">
          <strong>{view.overall}</strong>
          <span>OVR</span>
        </span>
      </div>

      <div class="grid content-center gap-2.5 p-5">
        <div class="flex flex-wrap items-center gap-2">
          <span class="hl-kick hl-kick--sans">Your career · {view.seasonLabel}</span>
          <Badge tone="accent">{universe.leagueLabel}</Badge>
          {#if view.statusLabel}
            <Badge
              tone={view.status === 'active'
                ? 'positive'
                : view.status === 'free-agent'
                  ? 'accent'
                  : 'neutral'}
            >
              {view.statusLabel}
            </Badge>
          {/if}
        </div>
        <h2 class="hl-title" style="margin-top:0">{view.displayName}</h2>
        <p class="hl-muted text-sm">
          {view.positionLabel} · Age {view.age} · {view.archetypeLabel}
        </p>
        {#if view.statusDetail}
          <p class="hl-copy">{view.statusDetail}</p>
        {/if}

        <div class="mt-1 flex items-center gap-2.5">
          {@render teamMark(view.team, 'h-11 w-11')}
          <span class="grid min-w-0">
            <strong class="truncate">{view.team.label}</strong>
            <span class="hl-muted text-sm">{view.placementLabel}</span>
          </span>
        </div>

        <dl class="hl-facts hl-facts--rows mt-2 max-w-md">
          <div>
            <dt>Role</dt>
            <dd>{view.roleLabel}</dd>
          </div>
          <div>
            <dt>Minutes</dt>
            <dd>{view.minutesLabel}</dd>
          </div>
          <div>
            <dt>Season</dt>
            <dd>{view.seasonLabel}</dd>
          </div>
          {#if season.health}
            <div>
              <dt>Health</dt>
              <dd data-tone={season.health.tone}>{season.health.label}</dd>
            </div>
          {/if}
        </dl>
      </div>
    </div>
  </Panel>
{/snippet}

{#snippet statLineRow(
  label: string,
  stats: {
    readonly gamesPlayed: string;
    readonly minutesPerGame: string;
    readonly pointsPerGame: string;
    readonly reboundsPerGame: string;
    readonly assistsPerGame: string;
  },
)}
  <tr>
    <th scope="row">{label}</th>
    <td>{stats.gamesPlayed}</td>
    <td>{stats.minutesPerGame}</td>
    <td>{stats.pointsPerGame}</td>
    <td>{stats.reboundsPerGame}</td>
    <td>{stats.assistsPerGame}</td>
  </tr>
{/snippet}

{#snippet statLinePanel(statLine: HoopLegacySeasonStatLineView)}
  <Panel as="section" padding="md" aria-label="Current-season stat line">
    <div class="hl-head">
      <p class="hl-kick hl-kick--sans">This season</p>
      <Badge tone={statLine.hasPlayoffs ? 'accent' : 'neutral'}>
        {statLine.hasPlayoffs ? 'Regular season and playoffs' : 'Regular season'}
      </Badge>
    </div>
    <div class="hl-scroll mt-2">
      <table class="hl-table">
        <caption class="sr-only">Your committed current-season averages</caption>
        <thead>
          <tr>
            <th scope="col"><span class="sr-only">Split</span></th>
            <th scope="col">GP</th>
            <th scope="col">MIN</th>
            <th scope="col">PTS</th>
            <th scope="col">REB</th>
            <th scope="col">AST</th>
          </tr>
        </thead>
        <tbody>
          {@render statLineRow('Regular', statLine)}
          {#if statLine.hasPlayoffs}
            {@render statLineRow('Playoffs', {
              gamesPlayed: statLine.playoffGamesPlayed,
              minutesPerGame: statLine.playoffMinutesPerGame,
              pointsPerGame: statLine.playoffPointsPerGame,
              reboundsPerGame: statLine.playoffReboundsPerGame,
              assistsPerGame: statLine.playoffAssistsPerGame,
            })}
          {/if}
        </tbody>
      </table>
    </div>
    <p class="hl-note">
      Per-game averages from your committed game results. Watching a game, simulating a batch, or
      reloading the save shows the same totals.
    </p>
  </Panel>
{/snippet}

{#snippet decisionPanel(decision: HoopLegacyDecisionView)}
  <Panel as="section" padding="lg" class="hl-game-hero" aria-label="Next game decision">
    <HoopLegacyPanelHead
      kicker={`${decision.phaseLabel} · Decision required`}
      title={decision.headline}
      level={2}
      roomy
      badgeTone="accent"
      badgeLabel={decision.fixture.label}
    >
      <p class="hl-copy">{decision.description}</p>
    </HoopLegacyPanelHead>

    {@render athleteStrip(decision.health ?? null)}

    {@render fixtureMatchup(decision.fixture)}

    <div class="mt-4 flex flex-wrap gap-2">
      <span class="hl-chip">{decision.sideLabel} game</span>
      <span class="hl-chip">{decision.roleLabel}</span>
      <span class="hl-chip">{decision.minutesLabel}</span>
    </div>

    {#if decision.health}
      <p class="mt-3 text-sm" data-tone={decision.health.tone}>
        <strong>{decision.health.label}</strong>
        <span class="hl-muted"> {decision.health.detail}</span>
      </p>
    {/if}

    {#if decision.positionAssignment}
      <HoopLegacyPositionAssignmentCard
        view={decision.positionAssignment}
        onRespond={onRespondPositionAssignment}
        {onRetry}
      />
    {/if}

    <fieldset class="hl-fset mt-5" disabled={decision.busy}>
      <legend class="hl-legend">Choose your approach</legend>
      <div class="grid gap-2.5 md:grid-cols-3">
        {#each decision.options as option (option.id)}
          {@const Icon = approachIcon(option.id)}
          <label
            class="hl-opt hl-opt--row min-h-28 items-start"
            data-selected={decision.selectedApproach === option.id}
          >
            <input
              type="radio"
              name="hl-pregame-approach"
              value={option.id}
              checked={decision.selectedApproach === option.id}
              onchange={() => onSelectApproach(option.id)}
            />
            <span class="text-[var(--hl-gold)]" aria-hidden="true"><Icon size={18} /></span>
            <span class="hl-opt-copy">
              <strong>{option.label}</strong>
              <span class="hl-sub">{option.description}</span>
              {#if decision.selectedApproach === option.id}
                <span class="hl-sel-note">
                  <Check size={12} aria-hidden="true" />
                  Selected
                </span>
              {/if}
            </span>
          </label>
        {/each}
      </div>
    </fieldset>

    {#if decision.development}
      {@const training = decision.development}
      <section class="hl-card mt-5" aria-label="Midseason training">
        <div class="hl-head gap-2">
          <div>
            <p class="hl-kick">{training.windowLabel}</p>
            <h3 class="hl-title hl-title--sm">{training.headline}</h3>
            <p class="hl-copy">{training.detail}</p>
          </div>
          <Badge tone="neutral">Optional</Badge>
        </div>
        <p class="hl-note">{training.roleContext}</p>
        <fieldset class="hl-fset mt-3" disabled={training.busy}>
          <legend class="sr-only">Train a skill or skip</legend>
          <div class="grid gap-2.5 sm:grid-cols-2">
            {#each training.options as option (option.rating)}
              <label class="hl-opt" data-selected={training.selectedRating === option.rating}>
                <input
                  type="radio"
                  name="hl-midseason-training"
                  value={option.rating}
                  checked={training.selectedRating === option.rating}
                  onchange={() => onSelectDevelopment?.(option.rating)}
                />
                <strong>{option.label}</strong>
                <span class="hl-sub">{option.effectLabel}</span>
              </label>
            {/each}
            <label class="hl-opt" data-selected={training.skipped}>
              <input
                type="radio"
                name="hl-midseason-training"
                value="skip"
                checked={training.skipped}
                onchange={() => onSelectDevelopment?.(null)}
              />
              <strong>Skip training</strong>
              <span class="hl-sub">Keep every rating and OVR as they are.</span>
            </label>
          </div>
        </fieldset>
      </section>
    {/if}

    <div class="hl-actions hl-hero-cta">
      <Button tone="primary" disabled={!decision.canSubmit} onclick={() => run(onSimulateDecision)}>
        <Play size={16} aria-hidden="true" />
        Simulate game
      </Button>
      <Button tone="secondary" disabled={!decision.canWatch} onclick={() => run(onWatchDecision)}>
        <Radio size={16} aria-hidden="true" />
        Watch game
      </Button>
    </div>
    <p class="hl-note">
      Pick an approach above. Training is optional and commits with this same game; watching uses
      the same saved result as fast simulation.
    </p>
  </Panel>
{/snippet}

{#snippet actionPanel(view: HoopLegacySeasonView)}
  <Panel as="section" padding="lg" class="hl-game-hero" aria-label="Career actions">
    <HoopLegacyPanelHead
      kicker={view.stage === 'postseason' ? 'Playoff push' : 'Next up'}
      title={view.stage === 'complete'
        ? 'Your season is saved'
        : view.stage === 'postseason'
          ? 'Advance the postseason'
          : 'Play your next game'}
      level={2}
      roomy
      badgeTone="primary"
      badgeLabel={view.nextFixture !== null ? view.nextFixture.label : undefined}
    >
      <p class="hl-copy">{view.description}</p>
    </HoopLegacyPanelHead>

    {@render athleteStrip(view.health ?? null)}

    {#if view.nextFixture !== null}
      {@render fixtureMatchup(view.nextFixture)}
    {/if}

    <div class="hl-actions hl-hero-cta">
      {#if view.busy}
        <Button tone="primary" loading>{view.busyLabel}</Button>
        <Button tone="secondary" disabled={!view.canPause} onclick={() => run(onPause)}>
          <Pause size={16} aria-hidden="true" />
          {view.pauseRequested ? 'Pausing…' : 'Pause after batch'}
        </Button>
      {:else if view.stage === 'complete'}
        <Button tone="primary" onclick={() => run(onReloadUniverse)}>
          <RefreshCw size={15} aria-hidden="true" />
          Reload saved season
        </Button>
        {#if onAbandonRun}
          <Button tone="danger" onclick={() => (confirmAbandon = true)}>Abandon run</Button>
        {/if}
      {:else}
        <Button
          tone="primary"
          disabled={!view.canSimulateCareer}
          onclick={() => run(onSimulateCareer)}
        >
          <Play size={16} aria-hidden="true" />
          {view.simulateLabel ?? 'Simulate career'}
        </Button>
        <Button tone="secondary" disabled={!view.canNextGame} onclick={() => run(onNextGame)}>
          <ChevronRight size={16} aria-hidden="true" />
          Next game
        </Button>
      {/if}
    </div>

    {#if view.stage !== 'complete'}
      <p class="hl-note">
        {view.leagueOnly
          ? 'The league runs without a controlled athlete. Simulate the next batch or advance one game at a time.'
          : 'Simulate career runs to your next meaningful game. Next game advances one safe batch and stops. Pause finishes the current batch, then stops.'}
      </p>
    {/if}
  </Panel>
{/snippet}

{#snippet lastResultPanel(result: HoopLegacyChoiceResultView)}
  <Panel as="section" padding="md" data-won={result.won} aria-label="Last game result">
    <div class="hl-head gap-2">
      <div>
        <p class="hl-kick hl-kick--sans">Last game · {result.finalLabel}</p>
        <h3 class="mt-1 font-display text-lg font-extrabold uppercase">
          {result.fixture.away.label} at {result.fixture.home.label}
        </h3>
      </div>
      <div class="flex gap-2">
        {#if result.outcome === 'forfeit'}
          <Badge tone="accent">Forfeit</Badge>
        {/if}
        <Badge
          tone={result.won === true ? 'positive' : result.won === false ? 'negative' : 'neutral'}
        >
          {resultSideLabel(result)}
        </Badge>
      </div>
    </div>
    <div
      class="hl-final"
      role="group"
      aria-label={`Final score: ${result.fixture.away.label} ${String(result.score.away)}, ${result.fixture.home.label} ${String(result.score.home)}, ${result.finalLabel}`}
    >
      <div class="hl-final-side" data-winner={result.score.away > result.score.home}>
        {@render teamMark(result.fixture.away, 'h-11 w-11')}
        <span class="hl-final-abbr">{result.fixture.away.abbreviation}</span>
        <strong class="hl-final-score">{result.score.away}</strong>
      </div>
      <div class="hl-final-center">
        <span class="hl-final-label">{result.finalLabel}</span>
        {#if result.score.away !== result.score.home}
          <span class="hl-final-note">
            {result.score.away > result.score.home
              ? result.fixture.away.abbreviation
              : result.fixture.home.abbreviation} by {Math.abs(
              result.score.away - result.score.home,
            )}
          </span>
        {/if}
      </div>
      <div class="hl-final-side" data-winner={result.score.home > result.score.away}>
        {@render teamMark(result.fixture.home, 'h-11 w-11')}
        <span class="hl-final-abbr">{result.fixture.home.abbreviation}</span>
        <strong class="hl-final-score">{result.score.home}</strong>
      </div>
    </div>
    <p class="hl-note">{result.outcomeLabel}</p>
    {#if result.appliedLabel}
      <p class="hl-note">{result.appliedLabel}</p>
    {/if}
    {#if result.assignedOpponentPlayerId !== null && result.assignedOpponentPlayerId !== undefined}
      {@const assigned = gamecastPlayers[result.assignedOpponentPlayerId] ?? null}
      {#if assigned !== null}
        <div class="mt-3">
          {@render playerChip(
            result.assignedOpponentPlayerId,
            assigned.displayName,
            'Your matchup',
            null,
          )}
        </div>
      {/if}
    {/if}
    {#if result.injuryLabel}
      <p class="mt-2 font-semibold text-[var(--hl-negative)]">{result.injuryLabel}</p>
    {/if}
    {#if result.savedBoxFixtureId}
      {@const savedBoxFixtureId = result.savedBoxFixtureId}
      <div class="hl-actions">
        <Button tone="secondary" onclick={() => onOpenSeasonBox?.(savedBoxFixtureId)}>
          View saved box
          <ChevronRight size={15} aria-hidden="true" />
        </Button>
      </div>
    {/if}
  </Panel>
{/snippet}

{#snippet seasonRail(view: HoopLegacySeasonView)}
  <div class="grid gap-4">
    <Panel as="section" padding="md" aria-label="Season progress">
      <div class="hl-head">
        <p class="hl-kick hl-kick--sans">Season status</p>
        <Badge tone={view.stage === 'complete' ? 'positive' : 'primary'}>{view.stageLabel}</Badge>
      </div>
      <h3 class="mt-1.5 font-display text-lg font-extrabold uppercase">{view.statusLabel}</h3>

      <div class="mt-3">
        {#if view.progress.controlledGamesTotal > 0}
          <div class="hl-tape" aria-hidden="true">
            {#each view.progress.markers as marker (marker.gameNumber)}
              <span
                class="hl-tape-cell"
                style={`--hl-i:${marker.gameNumber}`}
                data-played={marker.played}
                data-meaningful={marker.meaningful}
                data-current={marker.current}
                title={markerLabel(marker)}
              ></span>
            {/each}
          </div>
          <p class="hl-note">
            {view.progress.controlledGamesPlayed} of {view.progress.controlledGamesTotal} games played
            · gold marks are decision games
          </p>
        {:else}
          <p class="hl-note">No controlled athlete is active. The league is simulating normally.</p>
        {/if}
      </div>

      <div class="mt-3">
        <HoopLegacyFactsList
          variant="rail"
          items={[
            {
              label: 'League games',
              value: `${view.progress.leagueGamesPlayed} / ${view.progress.leagueGamesTotal}`,
            },
            { label: 'Playoff games', value: String(view.progress.playoffGamesPlayed) },
            { label: 'Save', value: universe.savedAtLabel ?? 'Saved on this device' },
          ]}
        />
      </div>
    </Panel>

    {#if view.statLine !== null}
      {@render statLinePanel(view.statLine)}
    {/if}

    <Panel as="section" padding="md" aria-label="Universe identity">
      <p class="hl-kick hl-kick--sans">Universe</p>
      <h3 class="mt-1 font-display text-lg font-extrabold uppercase">{universe.name}</h3>
      <div class="mt-2">
        <HoopLegacyFactsList
          variant="rail"
          items={[
            { label: 'Era', value: universe.leagueLabel },
            { label: 'League', value: `${universe.teamCount} teams` },
            { label: 'Roster', value: universe.seasonLabel },
          ]}
        />
      </div>
    </Panel>
  </div>
{/snippet}

<div class="hl-world" style={worldStyle}>
  <header class="hl-player-bar" aria-label="MyCAREER">
    <div class="hl-player-bar-inner">
      <div class="hl-player-id">
        {#if career !== null}
          <PortraitFace
            portraitId={career.portrait.id ?? null}
            franchiseId={career.team.id || null}
            size="sm"
            fallbackInitials={career.portrait.initials || 'HL'}
          />
          <span class="grid min-w-0 leading-none">
            <span class="truncate font-display text-lg font-black uppercase italic"
              >{career.displayName}</span
            >
            <span class="mt-0.5 truncate text-xs font-semibold text-[var(--hl-muted)]"
              >{career.positionLabel} · {career.archetypeLabel}</span
            >
          </span>
          <span class="hidden shrink-0 sm:inline-flex"
            >{@render teamMark(career.team, 'h-7 w-7')}</span
          >
          <HoopLegacyOverallChip
            overall={career.overall}
            variant="action"
            ariaLabel={`${career.overall} overall`}
          />
        {:else}
          <span class="font-display text-lg font-black uppercase italic">Hoop Legacy</span>
          <span class="truncate text-xs font-semibold text-[var(--hl-muted)]">{universe.name}</span>
        {/if}
      </div>

      <HoopLegacyCareerNav {destination} items={careerNavItems} onselect={onSelectDestination} />

      <div class="hl-player-meta">
        <Badge tone={season.stage === 'complete' ? 'positive' : 'primary'}>
          {season.stageLabel}
        </Badge>
        <Badge tone="neutral">{universe.leagueLabel}</Badge>
      </div>
    </div>
  </header>

  <PageShell as="section" width="full" padding="lg" aria-label="Hoop Legacy career">
    <div class="hl-masthead">
      <p class="hl-kick">{masthead.eyebrow}</p>
      <h1 class="hl-masthead-title">{masthead.title}</h1>
      <p class="hl-masthead-desc">{masthead.description}</p>
    </div>

    {#if destination === 'home' && season.news.length > 0}
      <div class="hl-ticker" role="region" aria-label="League wire">
        <span class="hl-ticker-label">League wire</span>
        <div class="hl-ticker-track">
          {#each season.news as item (item.id)}
            <span class="hl-ticker-item" data-tone={item.tone}>
              <strong>{item.title}</strong>
              <span class="truncate">{item.body}</span>
            </span>
          {/each}
        </div>
      </div>
    {/if}

    {#if playback !== null && career !== null}
      <div class="hl-enter mt-4">
        <HoopLegacyGamecast
          {playback}
          fixture={watchedFixture}
          assignedOpponentPlayerId={watchedResult?.assignedOpponentPlayerId ?? null}
          onOpenSavedBox={watchedResult?.savedBoxFixtureId ? openPlaybackBox : null}
          players={gamecastPlayers}
          {manifest}
          userFranchiseId={career.team.id}
          onclose={() => run(onDismissPlayback)}
        />
      </div>
    {:else if destination === 'player' && playerDestination !== null}
      <HoopLegacyPlayerView
        view={playerDestination}
        {onClaimCapBreaker}
        {onSelectCapBreakerGrant}
        {onSelectCapBreakerRating}
        {onSpendCapBreaker}
        {onRetryCapBreaker}
        {onPlaystyleTendencyChange}
        {onClearPlaystyleTendency}
        {onSavePlaystyle}
        {onRetryPlaystyle}
      />
    {:else if destination === 'season' && seasonDestination !== null}
      <HoopLegacySeasonPanel
        view={seasonDestination}
        {manifest}
        players={gamecastPlayers}
        careerPortrait={career?.portrait ?? null}
        onOpenBox={(fixtureId) => onOpenSeasonBox?.(fixtureId)}
        onCloseBox={() => onCloseSeasonBox?.()}
      />
    {:else if destination === 'playoffs' && playoffDestination !== null}
      <HoopLegacyPlayoffView
        view={playoffDestination}
        {manifest}
        athlete={career}
        onSimulate={onSimulateCareer}
        {onNextGame}
        onOpenRecap={() => onSelectDestination('home')}
      >
        {#snippet decisionCard(decision: HoopLegacyDecisionView)}
          {@render decisionPanel(decision)}
        {/snippet}
      </HoopLegacyPlayoffView>
    {:else}
      <div
        class="hl-enter mt-4 grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_21rem]"
        data-hl-destination="home"
      >
        <div class="grid min-w-0 gap-4">
          {#if history !== null && onSelectHistorySeason}
            <nav aria-label="Home sections">
              <a
                class="font-bold text-[var(--hl-focus)] underline-offset-4 hover:underline"
                href="#hl-career-history">Career history</a
              >
            </nav>
          {/if}

          {#if audition !== null}
            <HoopLegacyAuditionPanel
              view={audition}
              onStart={onStartAudition}
              onReview={onReviewAudition}
              {onRetry}
            />
          {/if}

          {#if camp !== null}
            <HoopLegacyTrainingCampPanel {camp} onDismiss={onDismissCamp ?? (() => undefined)} />
          {/if}

          {#if season.error !== null}
            {@const seasonError = season.error}
            <Alert tone="danger" title="The last action did not finish">
              {seasonError.message}
              {#snippet actions()}
                {#if seasonError.recoverable}
                  <Button tone="primary" onclick={() => run(onRetry)}>
                    <RotateCcw size={15} aria-hidden="true" />
                    Try again
                  </Button>
                {/if}
                <Button tone="secondary" onclick={() => run(onReloadUniverse)}>
                  <RefreshCw size={15} aria-hidden="true" />
                  Reload saved season
                </Button>
              {/snippet}
            </Alert>
          {/if}

          {#if freeAgency !== null && onSelectFreeAgentOffer && onSignFreeAgent}
            {#if unsignedRecovery !== null && onSelectUnsignedRecoveryTeam && onSelectUnsignedRecoveryFocus && onAttemptUnsignedRecovery && onAdvanceLeagueWhileUnsigned}
              <HoopLegacyUnsignedRecoveryPanel
                view={unsignedRecovery}
                onSelectTeam={onSelectUnsignedRecoveryTeam}
                onSelectFocus={onSelectUnsignedRecoveryFocus}
                onAttempt={onAttemptUnsignedRecovery}
                onAdvanceLeague={onAdvanceLeagueWhileUnsigned}
                {onRetry}
              />
            {/if}
            <HoopLegacyFreeAgencyView
              {freeAgency}
              {manifest}
              onSelectOffer={onSelectFreeAgentOffer}
              onSign={onSignFreeAgent}
              {onRetry}
            />
          {:else if season.decision !== null}
            {@render decisionPanel(season.decision)}
          {:else}
            {#if offseason !== null && onAdvanceOffseason && onSelectDevelopmentFocus && onSelectUpgradeFocus && onChangeUpgradePoints && onSelectContractChoice && onToggleRetirement}
              <HoopLegacyOffseasonPanel
                {offseason}
                onAdvance={onAdvanceOffseason}
                {onRetry}
                {onSelectPlan}
                {onToggleCustomFocus}
                {onSelectDevelopmentFocus}
                {onSelectUpgradeFocus}
                {onChangeUpgradePoints}
                {onSelectContractChoice}
                {onToggleRetirement}
              />
            {/if}
            {@render actionPanel(season)}
          {/if}

          {#if career !== null}
            {@render careerHero(career)}
          {/if}

          {#if season.lastResult !== null}
            {@render lastResultPanel(season.lastResult)}
          {/if}

          {#if season.developmentRecap}
            <HoopLegacyDevelopmentPanel recap={season.developmentRecap} />
          {/if}

          {#if season.summary !== null}
            <HoopLegacySeasonSummary summary={season.summary} {manifest} />
          {/if}

          {#if history !== null && onSelectHistorySeason}
            <div id="hl-career-history" class="hl-anchor" tabindex="-1">
              <HoopLegacyCareerHistory
                {history}
                {manifest}
                onSelectSeason={onSelectHistorySeason}
              />
            </div>
          {/if}
        </div>

        <aside class="min-w-0 lg:sticky lg:top-[5.25rem]">
          {@render seasonRail(season)}
        </aside>
      </div>
    {/if}

    {#if confirmAbandon && onAbandonRun}
      <div class="mt-4">
        <Alert tone="warning" title="Abandon this run?">
          This permanently deletes your saved Hoop Legacy universe, its season, and all progress
          from this device.
          {#snippet actions()}
            <Button tone="secondary" onclick={() => (confirmAbandon = false)}>Keep run</Button>
            <Button
              tone="danger"
              onclick={() => {
                confirmAbandon = false;
                run(onAbandonRun);
              }}>Abandon run</Button
            >
          {/snippet}
        </Alert>
      </div>
    {/if}
  </PageShell>
</div>
