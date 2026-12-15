<script lang="ts">
  import {
    Check,
    ChevronRight,
    Newspaper,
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
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import { initialsOf } from '#lib/branding.js';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import PageHeader from '#lib/components/ui/PageHeader.svelte';
  import PageShell from '#lib/components/ui/PageShell.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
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

{#snippet teamMark(team: HoopLegacyTeamView, className: string)}
  {#if manifest && team.teamExternalId && !team.neutral}
    <TeamLogo
      {manifest}
      franchiseId={team.id}
      teamExternalId={team.teamExternalId}
      logoCandidates={[...(team.logoCandidates ?? [])]}
      {className}
      eager
    />
  {:else}
    <span class="hl-team-fallback {className}" aria-hidden="true">{team.abbreviation}</span>
  {/if}
{/snippet}

{#snippet playerChip(playerId: string, displayName: string, caption: string, detail: string | null)}
  {@const player = gamecastPlayers[playerId] ?? null}
  <span class="hl-player-chip">
    {#if manifest && player?.playerExternalId}
      <PlayerFace
        player={{ playerId: player.playerId, playerExternalId: player.playerExternalId }}
        {manifest}
        size="sm"
        fallbackInitials={initialsOf(displayName)}
      />
    {:else}
      <span class="hl-player-chip-face" aria-hidden="true">{initialsOf(displayName)}</span>
    {/if}
    <span class="hl-player-chip-copy">
      <span class="hl-player-chip-caption">{caption}</span>
      <strong>{displayName}</strong>
      {#if detail !== null}
        <span>{detail}</span>
      {/if}
    </span>
  </span>
{/snippet}

{#snippet athleteStrip(health: HoopLegacyHealthView | null)}
  {#if career !== null}
    <div class="hl-gameday-athlete" aria-label="Your player for this game">
      <PortraitFace
        portraitId={career.portrait.id ?? null}
        franchiseId={career.team.id || null}
        size="md"
        class="hl-gameday-athlete-photo"
        fallbackInitials={career.portrait.initials || 'HL'}
      />
      <div class="hl-gameday-athlete-copy">
        <strong>{career.displayName}</strong>
        <span>{career.positionLabel} · {career.archetypeLabel} · {career.overall} OVR</span>
      </div>
      {@render teamMark(career.team, 'hl-gameday-athlete-logo')}
      <span class="hl-gameday-chip">{career.roleLabel}</span>
      <span class="hl-gameday-chip">{career.minutesLabel}</span>
      {#if health !== null}
        <span class="hl-gameday-chip" data-tone={health.tone}>{health.label}</span>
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
      {@render teamMark(fixture.away, 'hl-matchup-logo')}
      <span class="hl-matchup-abbr">{fixture.away.abbreviation}</span>
      <span class="hl-matchup-name">{fixture.away.label}</span>
      {#if featured !== null && userTeamId !== '' && fixture.away.id !== userTeamId && fixture.home.id === userTeamId}
        {@render featuredOpponentChip(featured)}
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
      {@render teamMark(fixture.home, 'hl-matchup-logo')}
      <span class="hl-matchup-abbr">{fixture.home.abbreviation}</span>
      <span class="hl-matchup-name">{fixture.home.label}</span>
      {#if featured !== null && userTeamId !== '' && fixture.home.id !== userTeamId && fixture.away.id === userTeamId}
        {@render featuredOpponentChip(featured)}
      {/if}
    </div>
  </div>
{/snippet}

{#snippet careerHero(view: HoopLegacyCareerSummaryView)}
  <Panel as="section" padding="none" class="hl-career" aria-label="Career home">
    <div class="hl-career-visual">
      <span class="hl-career-court" aria-hidden="true"></span>
      <PortraitFace
        portraitId={view.portrait.id ?? null}
        franchiseId={view.team.id || null}
        size="fill"
        class="hl-career-photo"
        fallbackInitials={view.portrait.initials || 'HL'}
      />
      <span class="hl-career-overall">
        <strong>{view.overall}</strong>
        <span>OVR</span>
      </span>
    </div>

    <div class="hl-career-copy">
      <div class="hl-career-kickers">
        <span class="hl-kicker">Your career · {view.seasonLabel}</span>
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
      <h2>{view.displayName}</h2>
      <p class="hl-career-meta">
        {view.positionLabel} · Age {view.age} · {view.archetypeLabel}
      </p>
      {#if view.statusDetail}
        <p class="hl-career-status">{view.statusDetail}</p>
      {/if}

      <div class="hl-career-team">
        {@render teamMark(view.team, 'hl-career-logo')}
        <span class="hl-career-team-copy">
          <strong>{view.team.label}</strong>
          <span>{view.placementLabel}</span>
        </span>
      </div>

      <dl class="hl-career-facts">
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
            <dd class="hl-health" data-tone={season.health.tone}>{season.health.label}</dd>
          </div>
        {/if}
      </dl>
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
  <Panel as="section" padding="md" class="hl-stat-line" aria-label="Current-season stat line">
    <div class="hl-rail-head">
      <p class="hl-kicker">This season</p>
      <Badge tone={statLine.hasPlayoffs ? 'accent' : 'neutral'}>
        {statLine.hasPlayoffs ? 'Regular season and playoffs' : 'Regular season'}
      </Badge>
    </div>
    <div class="hl-stat-line-scroll">
      <table class="hl-stat-line-table">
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
    <p class="hl-stat-line-note">
      Per-game averages from your committed game results. Watching a game, simulating a batch, or
      reloading the save shows the same totals.
    </p>
  </Panel>
{/snippet}

{#snippet decisionPanel(decision: HoopLegacyDecisionView)}
  <Panel as="section" padding="lg" class="hl-action hl-decision" aria-label="Next game decision">
    <div class="hl-action-head">
      <div>
        <p class="hl-kicker">{decision.phaseLabel} · Decision required</p>
        <h2 class="hl-action-title">{decision.headline}</h2>
        <p class="hl-action-copy">{decision.description}</p>
      </div>
      <Badge tone="accent">{decision.fixture.label}</Badge>
    </div>

    {@render athleteStrip(decision.health ?? null)}

    {@render fixtureMatchup(decision.fixture)}

    <div class="hl-decision-role">
      <span>{decision.sideLabel} game</span>
      <span>{decision.roleLabel}</span>
      <span>{decision.minutesLabel}</span>
    </div>

    {#if decision.health}
      <p class="hl-decision-health" data-tone={decision.health.tone}>
        <strong>{decision.health.label}</strong>
        <span>{decision.health.detail}</span>
      </p>
    {/if}

    {#if decision.positionAssignment}
      <HoopLegacyPositionAssignmentCard
        view={decision.positionAssignment}
        onRespond={onRespondPositionAssignment}
        {onRetry}
      />
    {/if}

    <fieldset class="hl-approaches" disabled={decision.busy}>
      <legend class="hl-approaches-legend">Choose your approach</legend>
      {#each decision.options as option (option.id)}
        {@const Icon = approachIcon(option.id)}
        <label class="hl-approach" data-selected={decision.selectedApproach === option.id}>
          <input
            class="hl-approach-input"
            type="radio"
            name="hl-pregame-approach"
            value={option.id}
            checked={decision.selectedApproach === option.id}
            onchange={() => onSelectApproach(option.id)}
          />
          <span class="hl-approach-icon" aria-hidden="true"><Icon size={18} /></span>
          <span class="hl-approach-copy">
            <strong>{option.label}</strong>
            <span>{option.description}</span>
            {#if decision.selectedApproach === option.id}
              <span class="hl-approach-selected">
                <Check size={12} aria-hidden="true" />
                Selected
              </span>
            {/if}
          </span>
        </label>
      {/each}
    </fieldset>

    {#if decision.development}
      {@const training = decision.development}
      <section class="hl-training" aria-label="Midseason training">
        <div class="hl-training-head">
          <div>
            <p class="hl-training-window">{training.windowLabel}</p>
            <h3>{training.headline}</h3>
            <p class="hl-training-detail">{training.detail}</p>
          </div>
          <Badge tone="neutral">Optional</Badge>
        </div>
        <p class="hl-training-role">{training.roleContext}</p>
        <fieldset class="hl-training-options" disabled={training.busy}>
          <legend>Train a skill or skip</legend>
          {#each training.options as option (option.rating)}
            <label
              class="hl-training-option"
              data-selected={training.selectedRating === option.rating}
            >
              <input
                class="hl-training-input"
                type="radio"
                name="hl-midseason-training"
                value={option.rating}
                checked={training.selectedRating === option.rating}
                onchange={() => onSelectDevelopment?.(option.rating)}
              />
              <span class="hl-training-copy">
                <strong>{option.label}</strong>
                <span>{option.effectLabel}</span>
              </span>
            </label>
          {/each}
          <label class="hl-training-option hl-training-skip" data-selected={training.skipped}>
            <input
              class="hl-training-input"
              type="radio"
              name="hl-midseason-training"
              value="skip"
              checked={training.skipped}
              onchange={() => onSelectDevelopment?.(null)}
            />
            <span class="hl-training-copy">
              <strong>Skip training</strong>
              <span>Keep every rating and OVR as they are.</span>
            </span>
          </label>
        </fieldset>
      </section>
    {/if}

    <div class="hl-action-buttons">
      <Button tone="primary" disabled={!decision.canSubmit} onclick={() => run(onSimulateDecision)}>
        <Play size={16} aria-hidden="true" />
        Simulate game
      </Button>
      <Button tone="secondary" disabled={!decision.canWatch} onclick={() => run(onWatchDecision)}>
        <Radio size={16} aria-hidden="true" />
        Watch game
      </Button>
    </div>
    <p class="hl-action-note">
      Pick an approach above. Training is optional and commits with this same game; watching uses
      the same saved result as fast simulation.
    </p>
  </Panel>
{/snippet}

{#snippet actionPanel(view: HoopLegacySeasonView)}
  <Panel as="section" padding="lg" class="hl-action" aria-label="Career actions">
    <div class="hl-action-head">
      <div>
        <p class="hl-kicker">
          {view.stage === 'postseason' ? 'Playoff push' : 'Next up'}
        </p>
        <h2 class="hl-action-title">
          {view.stage === 'complete'
            ? 'Your season is saved'
            : view.stage === 'postseason'
              ? 'Advance the postseason'
              : 'Play your next game'}
        </h2>
        <p class="hl-action-copy">{view.description}</p>
      </div>
      {#if view.nextFixture !== null}
        <Badge tone="primary">{view.nextFixture.label}</Badge>
      {/if}
    </div>

    {@render athleteStrip(view.health ?? null)}

    {#if view.nextFixture !== null}
      {@render fixtureMatchup(view.nextFixture)}
    {/if}

    <div class="hl-action-buttons">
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
      <p class="hl-action-note">
        {view.leagueOnly
          ? 'The league runs without a controlled athlete. Simulate the next batch or advance one game at a time.'
          : 'Simulate career runs to your next meaningful game. Next game advances one safe batch and stops. Pause finishes the current batch, then stops.'}
      </p>
    {/if}
  </Panel>
{/snippet}

{#snippet lastResultPanel(result: HoopLegacyChoiceResultView)}
  <Panel
    as="section"
    padding="md"
    class="hl-last-result"
    data-won={result.won}
    aria-label="Last game result"
  >
    <div class="hl-last-result-head">
      <div>
        <p class="hl-kicker">Last game · {result.finalLabel}</p>
        <h3>{result.fixture.away.label} at {result.fixture.home.label}</h3>
      </div>
      <div class="hl-last-result-badges">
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
      class="hl-final-board"
      role="group"
      aria-label={`Final score: ${result.fixture.away.label} ${String(result.score.away)}, ${result.fixture.home.label} ${String(result.score.home)}, ${result.finalLabel}`}
    >
      <div class="hl-final-side" data-winner={result.score.away > result.score.home}>
        {@render teamMark(result.fixture.away, 'hl-final-logo')}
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
        {@render teamMark(result.fixture.home, 'hl-final-logo')}
        <span class="hl-final-abbr">{result.fixture.home.abbreviation}</span>
        <strong class="hl-final-score">{result.score.home}</strong>
      </div>
    </div>
    <p class="hl-last-result-outcome">{result.outcomeLabel}</p>
    {#if result.appliedLabel}
      <p class="hl-last-result-applied">{result.appliedLabel}</p>
    {/if}
    {#if result.assignedOpponentPlayerId !== null && result.assignedOpponentPlayerId !== undefined}
      {@const assigned = gamecastPlayers[result.assignedOpponentPlayerId] ?? null}
      {#if assigned !== null}
        {@render playerChip(
          result.assignedOpponentPlayerId,
          assigned.displayName,
          'Your matchup',
          null,
        )}
      {/if}
    {/if}
    {#if result.injuryLabel}
      <p class="hl-last-result-injury">{result.injuryLabel}</p>
    {/if}
    {#if result.savedBoxFixtureId}
      {@const savedBoxFixtureId = result.savedBoxFixtureId}
      <div class="hl-last-result-actions">
        <Button tone="secondary" onclick={() => onOpenSeasonBox?.(savedBoxFixtureId)}>
          View saved box
          <ChevronRight size={15} aria-hidden="true" />
        </Button>
      </div>
    {/if}
  </Panel>
{/snippet}

{#snippet seasonRail(view: HoopLegacySeasonView)}
  <div class="hl-rail-stack">
    <Panel as="section" padding="md" class="hl-progress-panel" aria-label="Season progress">
      <div class="hl-rail-head">
        <p class="hl-kicker">Season status</p>
        <Badge tone={view.stage === 'complete' ? 'positive' : 'primary'}>{view.stageLabel}</Badge>
      </div>
      <h3 class="hl-rail-title">{view.statusLabel}</h3>

      <div class="hl-season-strip-wrap">
        {#if view.progress.controlledGamesTotal > 0}
          <div class="hl-season-strip" aria-hidden="true">
            {#each view.progress.markers as marker (marker.gameNumber)}
              <span
                class="hl-strip-cell"
                data-played={marker.played}
                data-meaningful={marker.meaningful}
                data-current={marker.current}
                title={markerLabel(marker)}
              ></span>
            {/each}
          </div>
          <p class="hl-season-strip-label">
            {view.progress.controlledGamesPlayed} of {view.progress.controlledGamesTotal} games played
            · gold marks are decision games
          </p>
        {:else}
          <p class="hl-season-strip-label">
            No controlled athlete is active. The league is simulating normally.
          </p>
        {/if}
      </div>

      <dl class="hl-rail-facts">
        <div>
          <dt>League games</dt>
          <dd>{view.progress.leagueGamesPlayed} / {view.progress.leagueGamesTotal}</dd>
        </div>
        <div>
          <dt>Playoff games</dt>
          <dd>{view.progress.playoffGamesPlayed}</dd>
        </div>
        <div>
          <dt>Save</dt>
          <dd>{universe.savedAtLabel ?? 'Saved on this device'}</dd>
        </div>
      </dl>
    </Panel>

    {#if view.statLine !== null}
      {@render statLinePanel(view.statLine)}
    {/if}

    <Panel as="section" padding="md" class="hl-universe" aria-label="Universe identity">
      <p class="hl-kicker">Universe</p>
      <h3 class="hl-universe-name">{universe.name}</h3>
      <dl class="hl-rail-facts">
        <div>
          <dt>Era</dt>
          <dd>{universe.leagueLabel}</dd>
        </div>
        <div>
          <dt>League</dt>
          <dd>{universe.teamCount} teams</dd>
        </div>
        <div>
          <dt>Roster</dt>
          <dd>{universe.seasonLabel}</dd>
        </div>
      </dl>
    </Panel>

    {#if view.news.length > 0}
      <Panel as="section" padding="md" class="hl-wire" aria-label="Season wire">
        <div class="hl-rail-head">
          <p class="hl-kicker">Season wire</p>
          <Newspaper size={16} aria-hidden="true" />
        </div>
        <ol class="hl-wire-list">
          {#each view.news as item (item.id)}
            <li data-tone={item.tone}>
              <strong>{item.title}</strong>
              <span>{item.body}</span>
            </li>
          {/each}
        </ol>
      </Panel>
    {/if}
  </div>
{/snippet}

<div class="hl-world hl-career-world">
  <PageShell as="section" width="xl" padding="lg" aria-label="Hoop Legacy career">
    <PageHeader
      eyebrow="Hoop Legacy"
      title={freeAgency?.headline ?? season.headline}
      description={freeAgency?.description ?? season.description}
    >
      {#snippet actions()}
        <Badge tone={season.stage === 'complete' ? 'positive' : 'primary'}>
          {season.stageLabel}
        </Badge>
        <Badge tone="neutral">{universe.leagueLabel}</Badge>
      {/snippet}
    </PageHeader>

    <HoopLegacyCareerNav {destination} items={careerNavItems} onselect={onSelectDestination} />

    {#if playback !== null && career !== null}
      <div class="hl-gamecast-wrap">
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
      <div class="hl-career-layout" data-hl-destination="home">
        {#if history !== null && onSelectHistorySeason}
          <nav class="hl-home-jump" aria-label="Home sections">
            <a href="#hl-career-history">Career history</a>
          </nav>
        {/if}
        <div class="hl-career-main">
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

        <aside class="hl-career-rail">
          {@render seasonRail(season)}
        </aside>
      </div>
    {/if}

    {#if confirmAbandon && onAbandonRun}
      <div class="hl-abandon">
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

<style>
  .hl-career-world {
    min-height: calc(100svh - 4rem);
  }

  .hl-career-layout {
    display: grid;
    grid-template-columns: minmax(0, 1.7fr) minmax(17rem, 0.8fr);
    align-items: start;
    gap: 1rem;
    margin-top: 1.75rem;
  }

  .hl-home-jump {
    display: flex;
    grid-column: 1 / -1;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.45rem;
  }

  .hl-home-jump a {
    display: inline-flex;
    align-items: center;
    min-height: 2.75rem;
    padding: 0.35rem 0.8rem;
    border: 1px solid var(--hl-line-strong);
    border-radius: 999px;
    color: var(--hl-focus);
    font-size: 0.72rem;
    font-weight: 700;
    text-decoration: none;
    touch-action: manipulation;
  }

  .hl-home-jump a:hover,
  .hl-home-jump a:focus-visible {
    border-color: var(--hl-gold);
    color: var(--hl-gold);
    outline: 2px solid var(--hl-focus);
    outline-offset: 1px;
  }

  .hl-anchor {
    scroll-margin-block-start: 5rem;
  }

  .hl-anchor:focus-visible {
    outline: 2px solid var(--hl-focus);
    outline-offset: 4px;
    border-radius: 0.9rem;
  }

  .hl-career-main {
    display: grid;
    gap: 1rem;
    min-width: 0;
  }

  .hl-career-rail {
    min-width: 0;
  }

  .hl-rail-stack {
    display: grid;
    gap: 1rem;
  }

  .hl-gamecast-wrap {
    margin-top: 1.75rem;
  }

  .hl-career-kickers {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
  }

  :global(.hl-career) {
    display: grid;
    grid-template-columns: minmax(10rem, 14rem) minmax(0, 1fr);
    gap: 0;
    overflow: hidden;
    border-color: #2b4560;
    background:
      linear-gradient(120deg, color-mix(in srgb, var(--hl-blue) 12%, transparent), transparent 55%),
      var(--hl-panel);
  }

  .hl-career-visual {
    position: relative;
    display: grid;
    min-height: 12rem;
    place-items: end center;
    overflow: hidden;
    border-right: 1px solid var(--hl-line);
    background:
      radial-gradient(
        ellipse 80% 60% at 50% 8%,
        color-mix(in srgb, var(--hl-blue) 30%, transparent),
        transparent 70%
      ),
      linear-gradient(180deg, var(--hl-surface-3), var(--hl-panel));
  }

  .hl-career-court {
    position: absolute;
    right: -3rem;
    bottom: -3.5rem;
    width: 14rem;
    height: 14rem;
    border: 1px solid color-mix(in srgb, var(--hl-focus) 16%, transparent);
    border-radius: 999px;
    pointer-events: none;
  }

  :global(.hl-career-photo) {
    position: relative;
    z-index: 1;
    width: 100%;
    height: 12rem;
  }

  .hl-career-overall {
    position: absolute;
    right: 0.6rem;
    bottom: 0.6rem;
    z-index: 2;
    display: grid;
    justify-items: center;
    padding: 0.3rem 0.5rem;
    border: 1px solid color-mix(in srgb, var(--hl-gold) 60%, var(--hl-line));
    border-radius: 0.5rem;
    background: color-mix(in srgb, var(--hl-navy) 82%, transparent);
  }

  .hl-career-overall strong {
    color: var(--hl-gold);
    font-family: var(--font-display);
    font-size: 1.35rem;
    font-weight: 900;
    line-height: 0.9;
  }

  .hl-career-overall span {
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.48rem;
    letter-spacing: 0.1em;
  }

  .hl-career-copy {
    display: grid;
    align-content: start;
    gap: 0.3rem;
    padding: 1rem 1.15rem;
  }

  .hl-career-copy h2 {
    margin: 0;
    font-family: var(--font-display);
    font-size: clamp(1.8rem, 4vw, 2.5rem);
    font-weight: 900;
    letter-spacing: -0.01em;
    line-height: 0.95;
    overflow-wrap: anywhere;
    text-transform: uppercase;
  }

  .hl-career-meta {
    margin: 0;
    color: var(--hl-muted);
    font-size: 0.8rem;
    line-height: 1.45;
  }

  .hl-career-status {
    margin: 0.1rem 0 0;
    color: var(--hl-focus);
    font-size: 0.74rem;
    line-height: 1.45;
  }

  .hl-health[data-tone='unavailable'] {
    color: var(--hl-negative);
  }

  .hl-health[data-tone='fatigued'] {
    color: var(--hl-gold);
  }

  .hl-health[data-tone='available'] {
    color: var(--hl-positive);
  }

  .hl-career-team {
    display: flex;
    align-items: center;
    gap: 0.55rem;
    margin-top: 0.35rem;
  }

  :global(.hl-career-logo) {
    width: 2.25rem;
    height: 2.25rem;
  }

  .hl-career-team-copy {
    display: grid;
    min-width: 0;
    gap: 0.05rem;
  }

  .hl-career-team-copy strong {
    font-size: 0.9rem;
    line-height: 1.2;
    overflow-wrap: anywhere;
  }

  .hl-career-team-copy span {
    color: var(--hl-gold);
    font-family: var(--font-mono);
    font-size: 0.6rem;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }

  .hl-career-facts {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem 1.4rem;
    margin: 0.5rem 0 0;
    padding-top: 0.65rem;
    border-top: 1px solid var(--hl-line);
  }

  .hl-career-facts > div {
    display: grid;
    gap: 0.1rem;
  }

  .hl-career-facts dt {
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.55rem;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .hl-career-facts dd {
    margin: 0;
    color: var(--hl-paper);
    font-size: 0.78rem;
    font-weight: 600;
  }

  .hl-kicker {
    color: var(--hl-focus);
    font-family: var(--font-sans);
    font-size: 0.6875rem;
    font-weight: 700;
    letter-spacing: 0.14em;
    line-height: 1.4;
    text-transform: uppercase;
  }

  :global(.hl-action) {
    position: relative;
    overflow: hidden;
    border-color: #2b4560;
    background:
      linear-gradient(135deg, color-mix(in srgb, var(--hl-blue) 12%, transparent), transparent 46%),
      var(--hl-panel);
  }

  :global(.hl-decision) {
    border-top: 3px solid var(--hl-gold);
  }

  :global(.hl-action),
  :global(.hl-last-result) {
    animation: hl-gameday-reveal 220ms ease-out both;
  }

  @keyframes hl-gameday-reveal {
    from {
      opacity: 0;
      transform: translateY(6px);
    }

    to {
      opacity: 1;
      transform: none;
    }
  }

  .hl-action-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.75rem;
  }

  .hl-action-title {
    margin: 0.2rem 0 0;
    color: var(--hl-paper);
    font-family: var(--font-display);
    font-size: clamp(1.7rem, 3.4vw, 2.3rem);
    font-weight: 900;
    letter-spacing: -0.01em;
    line-height: 0.98;
    overflow-wrap: anywhere;
    text-transform: uppercase;
  }

  .hl-action-copy {
    max-width: 50rem;
    margin: 0.45rem 0 0;
    color: var(--hl-muted);
    font-size: 0.84rem;
    line-height: 1.55;
  }

  .hl-matchup {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
    align-items: stretch;
    gap: 0.65rem;
    margin-top: 1rem;
  }

  .hl-matchup-side {
    display: flex;
    min-width: 0;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 0.2rem;
    padding: 0.85rem 0.6rem;
    border: 1px solid #2b4560;
    border-radius: 0.8rem;
    background: color-mix(in srgb, var(--hl-blue) 5%, transparent);
    text-align: center;
  }

  .hl-matchup-side[data-user='true'] {
    border-color: color-mix(in srgb, var(--hl-gold) 55%, var(--hl-line));
    border-top: 3px solid var(--hl-gold);
    background: color-mix(in srgb, var(--hl-gold) 7%, transparent);
  }

  :global(.hl-matchup-logo) {
    width: 3rem;
    height: 3rem;
  }

  .hl-team-fallback.hl-matchup-logo {
    width: 3rem;
    height: 3rem;
  }

  .hl-matchup-abbr {
    color: var(--hl-paper);
    font-family: var(--font-display);
    font-size: 1.3rem;
    font-weight: 900;
    letter-spacing: 0.04em;
    line-height: 1;
  }

  .hl-matchup-name {
    color: var(--hl-paper);
    font-size: 0.8rem;
    font-weight: 600;
    line-height: 1.25;
    overflow-wrap: anywhere;
  }

  .hl-role {
    color: var(--hl-muted);
    font-family: var(--font-sans);
    font-size: 0.625rem;
    font-weight: 700;
    letter-spacing: 0.12em;
    line-height: 1.4;
    text-transform: uppercase;
  }

  .hl-versus {
    display: grid;
    min-width: 3.25rem;
    align-content: center;
    justify-items: center;
    gap: 0.25rem;
    color: var(--hl-muted);
    text-align: center;
  }

  .hl-versus-at {
    color: var(--hl-gold);
    font-family: var(--font-display);
    font-size: 1.15rem;
    font-weight: 900;
    letter-spacing: 0.06em;
    line-height: 1;
    text-transform: uppercase;
  }

  .hl-versus-label {
    max-width: 7.5rem;
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.55rem;
    line-height: 1.35;
    overflow-wrap: anywhere;
  }

  .hl-gameday-athlete {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.45rem 0.65rem;
    margin-top: 1rem;
    padding: 0.55rem 0.65rem;
    border: 1px solid var(--hl-line);
    border-radius: 0.7rem;
    background: color-mix(in srgb, var(--hl-navy) 55%, transparent);
  }

  :global(.hl-gameday-athlete-photo) {
    flex: 0 0 auto;
  }

  .hl-gameday-athlete-copy {
    display: grid;
    min-width: 0;
    flex: 1 1 11rem;
    gap: 0.08rem;
  }

  .hl-gameday-athlete-copy strong {
    color: var(--hl-paper);
    font-size: 0.86rem;
    line-height: 1.2;
    overflow-wrap: anywhere;
  }

  .hl-gameday-athlete-copy span {
    color: var(--hl-muted);
    font-size: 0.68rem;
    line-height: 1.35;
    overflow-wrap: anywhere;
  }

  :global(.hl-gameday-athlete-logo) {
    width: 2rem;
    height: 2rem;
    flex: 0 0 auto;
  }

  .hl-team-fallback.hl-gameday-athlete-logo {
    width: 2rem;
    height: 2rem;
  }

  .hl-gameday-chip {
    padding: 0.22rem 0.5rem;
    border: 1px solid var(--hl-line-strong);
    border-radius: 999px;
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.6rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    line-height: 1.3;
    white-space: nowrap;
  }

  .hl-gameday-chip[data-tone='unavailable'] {
    border-color: color-mix(in srgb, var(--hl-negative) 60%, var(--hl-line));
    color: var(--hl-negative);
  }

  .hl-gameday-chip[data-tone='fatigued'] {
    border-color: color-mix(in srgb, var(--hl-gold) 60%, var(--hl-line));
    color: var(--hl-gold);
  }

  .hl-gameday-chip[data-tone='available'] {
    border-color: color-mix(in srgb, var(--hl-positive) 55%, var(--hl-line));
    color: var(--hl-positive);
  }

  .hl-player-chip {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    max-width: 100%;
    margin-top: 0.45rem;
    padding: 0.35rem 0.55rem 0.35rem 0.35rem;
    border: 1px solid var(--hl-line);
    border-radius: 0.6rem;
    background: color-mix(in srgb, var(--hl-navy) 60%, transparent);
    text-align: left;
  }

  .hl-player-chip-face {
    display: grid;
    width: 2.25rem;
    height: 2.25rem;
    flex: 0 0 auto;
    place-items: center;
    border: 1px solid var(--hl-line-strong);
    border-radius: 0.45rem;
    background: var(--hl-panel-raised);
    color: var(--hl-focus);
    font-family: var(--font-display);
    font-size: 0.72rem;
    font-weight: 800;
  }

  .hl-player-chip-copy {
    display: grid;
    min-width: 0;
    gap: 0.02rem;
  }

  .hl-player-chip-caption {
    color: var(--hl-gold);
    font-family: var(--font-mono);
    font-size: 0.55rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .hl-player-chip-copy strong {
    color: var(--hl-paper);
    font-size: 0.74rem;
    line-height: 1.25;
    overflow-wrap: anywhere;
  }

  .hl-player-chip-copy > span:last-child {
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.6rem;
    line-height: 1.3;
  }

  .hl-team-fallback {
    display: inline-grid;
    width: 2.25rem;
    height: 2.25rem;
    place-items: center;
    border: 1px dashed color-mix(in srgb, var(--hl-muted) 65%, transparent);
    border-radius: 0.3rem;
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.55rem;
    font-weight: 700;
  }

  .hl-decision-role {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem 1rem;
    margin-top: 0.8rem;
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.64rem;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .hl-decision-health {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem 0.6rem;
    margin: 0.55rem 0 0;
    padding: 0.5rem 0.65rem;
    border: 1px solid var(--hl-line);
    border-radius: 0.55rem;
    background: color-mix(in srgb, var(--hl-navy) 40%, transparent);
    font-size: 0.74rem;
    line-height: 1.45;
  }

  .hl-decision-health strong {
    color: var(--hl-paper);
  }

  .hl-decision-health span {
    color: var(--hl-muted);
  }

  .hl-decision-health[data-tone='unavailable'] strong {
    color: var(--hl-negative);
  }

  .hl-decision-health[data-tone='fatigued'] strong {
    color: var(--hl-gold);
  }

  .hl-decision-health[data-tone='available'] strong {
    color: var(--hl-positive);
  }

  .hl-approaches {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.65rem;
    margin: 1rem 0 0;
    padding: 0;
    border: 0;
  }

  .hl-approaches-legend {
    margin-bottom: 0.45rem;
    padding: 0;
    color: var(--hl-paper);
    font-size: 0.8rem;
    font-weight: 700;
  }

  .hl-approach {
    position: relative;
    display: flex;
    align-items: flex-start;
    gap: 0.55rem;
    min-height: 2.75rem;
    padding: 0.75rem;
    border: 1px solid var(--hl-line-strong);
    border-radius: 0.75rem;
    background: color-mix(in srgb, var(--hl-navy) 45%, transparent);
    cursor: pointer;
    touch-action: manipulation;
    transition:
      border-color 140ms ease,
      background 140ms ease,
      transform 140ms ease;
  }

  .hl-approach:hover {
    border-color: var(--hl-focus);
    transform: translateY(-1px);
  }

  .hl-approach:has(.hl-approach-input:focus-visible) {
    outline: 2px solid var(--hl-focus);
    outline-offset: 2px;
  }

  .hl-approach[data-selected='true'] {
    border-color: var(--hl-gold);
    background: color-mix(in srgb, var(--hl-gold) 9%, transparent);
    box-shadow: inset 3px 0 0 var(--hl-gold);
  }

  .hl-approach-selected {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    margin-top: 0.15rem;
    color: var(--hl-gold);
    font-family: var(--font-mono);
    font-size: 0.6rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .hl-approach-input {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    clip-path: inset(50%);
    white-space: nowrap;
  }

  .hl-approach-icon {
    display: grid;
    width: 2rem;
    height: 2rem;
    flex: 0 0 auto;
    place-items: center;
    border: 1px solid var(--hl-line-strong);
    border-radius: 0.45rem;
    color: var(--hl-focus);
    background: var(--hl-panel-raised);
  }

  .hl-approach[data-selected='true'] .hl-approach-icon {
    border-color: color-mix(in srgb, var(--hl-gold) 55%, var(--hl-line));
    color: var(--hl-gold);
  }

  .hl-approach-copy {
    display: grid;
    gap: 0.2rem;
    min-width: 0;
  }

  .hl-approach-copy strong {
    color: var(--hl-paper);
    font-size: 0.82rem;
    line-height: 1.2;
  }

  .hl-approach-copy span {
    color: var(--hl-muted);
    font-size: 0.72rem;
    line-height: 1.45;
  }

  .hl-training {
    margin-top: 1rem;
    padding-top: 1rem;
    border-top: 1px solid var(--hl-line);
  }

  .hl-training-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.6rem;
  }

  .hl-training-window {
    margin: 0;
    color: var(--hl-gold);
    font-size: 0.62rem;
    font-weight: 700;
    letter-spacing: 0.12em;
    text-transform: uppercase;
  }

  .hl-training-head h3 {
    margin: 0.2rem 0 0;
    color: var(--hl-paper);
    font-family: var(--font-display);
    font-size: 1.15rem;
    font-weight: 800;
    line-height: 1;
    text-transform: uppercase;
  }

  .hl-training-detail {
    max-width: 58rem;
    margin: 0.4rem 0 0;
    color: var(--hl-muted);
    font-size: 0.76rem;
    line-height: 1.5;
  }

  .hl-training-role {
    margin: 0.55rem 0 0;
    color: var(--hl-focus);
    font-size: 0.74rem;
    line-height: 1.45;
  }

  .hl-training-options {
    display: grid;
    gap: 0.4rem;
    margin: 0.7rem 0 0;
    padding: 0;
    border: 0;
  }

  .hl-training-options legend {
    margin-bottom: 0.4rem;
    color: var(--hl-muted);
    font-size: 0.66rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .hl-training-option {
    display: flex;
    align-items: flex-start;
    gap: 0.55rem;
    min-height: 2.75rem;
    padding: 0.55rem 0.7rem;
    border: 1px solid var(--hl-line);
    border-radius: 0.55rem;
    background: color-mix(in srgb, var(--hl-navy) 38%, transparent);
    cursor: pointer;
    touch-action: manipulation;
  }

  .hl-training-option:hover {
    border-color: color-mix(in srgb, var(--hl-gold) 45%, var(--hl-line));
  }

  .hl-training-option:has(.hl-training-input:focus-visible) {
    outline: 2px solid var(--hl-focus);
    outline-offset: 2px;
  }

  .hl-training-option[data-selected='true'] {
    border-color: var(--hl-gold);
    background: color-mix(in srgb, var(--hl-gold) 10%, transparent);
  }

  .hl-training-input {
    margin: 0.2rem 0 0;
    accent-color: var(--hl-gold);
  }

  .hl-training-copy {
    display: grid;
    gap: 0.12rem;
    min-width: 0;
  }

  .hl-training-copy strong {
    color: var(--hl-paper);
    font-size: 0.8rem;
  }

  .hl-training-copy span {
    color: var(--hl-muted);
    font-size: 0.7rem;
    line-height: 1.4;
  }

  .hl-training-skip {
    border-style: dashed;
  }

  .hl-action-buttons {
    display: flex;
    flex-wrap: wrap;
    gap: 0.625rem;
    margin-top: 1rem;
  }

  .hl-action-note {
    margin: 0.7rem 0 0;
    color: var(--hl-muted);
    font-size: 0.72rem;
    line-height: 1.5;
  }

  :global(.hl-last-result) {
    background: color-mix(in srgb, var(--hl-panel) 88%, var(--hl-navy));
  }

  :global(.hl-last-result[data-won='true']) {
    border-color: color-mix(in srgb, var(--hl-gold) 45%, var(--hl-line));
  }

  .hl-last-result-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.6rem;
  }

  .hl-last-result-badges {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
  }

  .hl-last-result-head h3 {
    margin: 0.25rem 0 0;
    color: var(--hl-paper);
    font-family: var(--font-display);
    font-size: 1.35rem;
    font-weight: 800;
    line-height: 1.05;
    overflow-wrap: anywhere;
    text-transform: uppercase;
  }

  .hl-final-board {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
    align-items: stretch;
    gap: 0.65rem;
    margin-top: 0.85rem;
  }

  .hl-final-side {
    display: flex;
    min-width: 0;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 0.15rem;
    padding: 0.7rem 0.5rem;
    border: 1px solid var(--hl-line);
    border-radius: 0.7rem;
    background: color-mix(in srgb, var(--hl-blue) 6%, transparent);
    text-align: center;
  }

  .hl-final-side[data-winner='true'] {
    border-color: color-mix(in srgb, var(--hl-gold) 55%, var(--hl-line));
    border-top: 3px solid var(--hl-gold);
  }

  :global(.hl-final-logo) {
    width: 2.75rem;
    height: 2.75rem;
  }

  .hl-team-fallback.hl-final-logo {
    width: 2.75rem;
    height: 2.75rem;
  }

  .hl-final-abbr {
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.62rem;
    font-weight: 700;
    letter-spacing: 0.1em;
  }

  .hl-final-score {
    color: var(--hl-paper);
    font-family: var(--font-display);
    font-size: 2.4rem;
    font-weight: 900;
    letter-spacing: -0.01em;
    line-height: 0.9;
    font-variant-numeric: tabular-nums;
  }

  .hl-final-side[data-winner='true'] .hl-final-score {
    color: var(--hl-gold);
  }

  .hl-final-center {
    display: grid;
    min-width: 4.5rem;
    align-content: center;
    justify-items: center;
    gap: 0.3rem;
    text-align: center;
  }

  .hl-final-label {
    padding: 0.25rem 0.6rem;
    border: 1px solid color-mix(in srgb, var(--hl-gold) 55%, var(--hl-line));
    border-radius: 999px;
    color: var(--hl-gold);
    font-family: var(--font-mono);
    font-size: 0.62rem;
    font-weight: 800;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .hl-final-note {
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.6rem;
    line-height: 1.35;
    overflow-wrap: anywhere;
  }

  .hl-last-result-actions {
    margin-top: 0.75rem;
  }

  .hl-last-result-outcome {
    margin: 0.45rem 0 0;
    color: var(--hl-paper);
    font-size: 0.82rem;
    font-weight: 600;
  }

  .hl-last-result-applied {
    margin: 0.25rem 0 0;
    color: var(--hl-gold);
    font-size: 0.74rem;
    line-height: 1.45;
  }

  .hl-last-result-injury {
    margin: 0.25rem 0 0;
    color: var(--hl-negative);
    font-size: 0.74rem;
    font-weight: 600;
    line-height: 1.45;
  }

  .hl-rail-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    color: var(--hl-focus);
  }

  .hl-rail-title {
    margin: 0.4rem 0 0;
    color: var(--hl-paper);
    font-family: var(--font-display);
    font-size: 1.5rem;
    font-weight: 800;
    line-height: 1;
    overflow-wrap: anywhere;
    text-transform: uppercase;
  }

  .hl-season-strip-wrap {
    margin-top: 0.9rem;
  }

  .hl-season-strip {
    display: grid;
    grid-template-columns: repeat(41, minmax(0, 1fr));
    gap: 2px;
    padding: 0.45rem;
    border: 1px solid var(--hl-line);
    border-radius: 0.6rem;
    background: color-mix(in srgb, var(--hl-navy) 55%, transparent);
  }

  .hl-strip-cell {
    aspect-ratio: 1;
    min-height: 0.28rem;
    border-radius: 1px;
    background: color-mix(in srgb, var(--hl-line) 70%, transparent);
  }

  .hl-strip-cell[data-meaningful='true'] {
    outline: 1px solid color-mix(in srgb, var(--hl-gold) 55%, transparent);
    outline-offset: -1px;
  }

  .hl-strip-cell[data-played='true'] {
    background: color-mix(in srgb, var(--hl-blue) 72%, var(--hl-panel));
  }

  .hl-strip-cell[data-current='true'] {
    background: var(--hl-gold);
    outline: 1px solid var(--hl-gold);
  }

  .hl-season-strip-label {
    margin: 0.45rem 0 0;
    color: var(--hl-muted);
    font-size: 0.66rem;
    line-height: 1.45;
  }

  .hl-rail-facts {
    display: grid;
    gap: 0.5rem;
    margin: 0.85rem 0 0;
    padding-top: 0.7rem;
    border-top: 1px solid var(--hl-line);
  }

  .hl-rail-facts > div {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.75rem;
  }

  .hl-rail-facts dt {
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.58rem;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .hl-rail-facts dd {
    margin: 0;
    color: var(--hl-paper);
    font-size: 0.76rem;
    font-weight: 600;
    text-align: right;
  }

  :global(.hl-universe) {
    background: color-mix(in srgb, var(--hl-panel) 88%, var(--hl-navy));
  }

  :global(.hl-stat-line) {
    border-color: #2b4560;
    background: color-mix(in srgb, var(--hl-panel) 92%, var(--hl-navy));
  }

  .hl-stat-line-scroll {
    margin-top: 0.6rem;
    overflow-x: auto;
  }

  .hl-stat-line-table {
    width: 100%;
    border-collapse: collapse;
    font-family: var(--font-mono);
    font-size: 0.72rem;
    letter-spacing: 0.04em;
    white-space: nowrap;
  }

  .hl-stat-line-table th,
  .hl-stat-line-table td {
    padding: 0.3rem 0.25rem;
    text-align: right;
  }

  .hl-stat-line-table thead th {
    border-bottom: 1px solid var(--hl-line);
    color: var(--hl-muted);
    font-size: 0.58rem;
    font-weight: 700;
    letter-spacing: 0.08em;
  }

  .hl-stat-line-table tbody th {
    color: var(--hl-muted);
    font-family: var(--font-sans);
    font-size: 0.68rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-align: left;
    text-transform: uppercase;
  }

  .hl-stat-line-table tbody tr + tr {
    border-top: 1px solid color-mix(in srgb, var(--hl-line) 70%, transparent);
  }

  .hl-stat-line-table thead th:not(:first-child),
  .hl-stat-line-table td {
    min-width: 2.35rem;
  }

  .hl-stat-line-table tbody td {
    color: var(--hl-paper);
    font-size: 0.8rem;
    font-weight: 600;
  }

  .hl-stat-line-table tbody td:first-of-type {
    color: var(--hl-gold);
  }

  .hl-stat-line-note {
    margin: 0.5rem 0 0;
    color: var(--hl-muted);
    font-size: 0.66rem;
    line-height: 1.45;
  }

  .hl-universe-name {
    margin: 0.3rem 0 0;
    color: var(--hl-paper);
    font-family: var(--font-display);
    font-size: 1.45rem;
    font-weight: 800;
    line-height: 1.05;
    overflow-wrap: anywhere;
    text-transform: uppercase;
  }

  .hl-wire-list {
    display: grid;
    gap: 0.55rem;
    margin: 0.55rem 0 0;
    padding: 0;
    list-style: none;
  }

  .hl-wire-list li {
    display: grid;
    gap: 0.15rem;
    padding-top: 0.55rem;
    border-top: 1px solid var(--hl-line);
  }

  .hl-wire-list li:first-child {
    padding-top: 0;
    border-top: 0;
  }

  .hl-wire-list strong {
    color: var(--hl-paper);
    font-size: 0.78rem;
    line-height: 1.3;
  }

  .hl-wire-list li[data-tone='accent'] strong {
    color: var(--hl-gold);
  }

  .hl-wire-list li[data-tone='positive'] strong {
    color: var(--hl-positive);
  }

  .hl-wire-list span {
    color: var(--hl-muted);
    font-size: 0.7rem;
    line-height: 1.45;
  }

  .hl-abandon {
    margin-top: 1rem;
  }

  @media (max-width: 1000px) {
    .hl-career-layout {
      grid-template-columns: 1fr;
    }

    .hl-career-rail {
      order: 2;
    }
  }

  @media (max-width: 760px) {
    .hl-approaches {
      grid-template-columns: 1fr;
    }

    .hl-season-strip {
      grid-template-columns: repeat(28, minmax(0, 1fr));
    }
  }

  @media (max-width: 560px) {
    :global(.hl-career) {
      grid-template-columns: 7.5rem minmax(0, 1fr);
    }

    .hl-career-visual {
      min-height: 9rem;
      border-right: 1px solid var(--hl-line);
      border-bottom: 0;
    }

    :global(.hl-career-photo) {
      height: 9rem;
    }

    .hl-career-copy {
      padding: 0.8rem 0.9rem;
    }

    .hl-career-copy h2 {
      font-size: clamp(1.45rem, 7vw, 1.9rem);
    }

    .hl-career-meta {
      font-size: 0.72rem;
    }

    .hl-career-facts {
      gap: 0.35rem 0.8rem;
      margin-top: 0.35rem;
      padding-top: 0.5rem;
    }

    .hl-matchup {
      grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
      gap: 0.45rem;
    }

    .hl-matchup-side {
      padding: 0.65rem 0.4rem;
    }

    :global(.hl-matchup-logo),
    .hl-team-fallback.hl-matchup-logo {
      width: 2.4rem;
      height: 2.4rem;
    }

    .hl-matchup-abbr {
      font-size: 1.05rem;
    }

    .hl-matchup-name {
      font-size: 0.72rem;
    }

    .hl-versus {
      min-width: 2.2rem;
    }

    .hl-versus-label {
      display: none;
    }

    .hl-player-chip {
      max-width: 100%;
    }

    .hl-approach,
    .hl-training-option {
      min-height: 2.75rem;
    }

    .hl-action-buttons > :global(.ui-btn),
    .hl-last-result-actions > :global(.ui-btn) {
      flex: 1 1 100%;
      min-height: 2.75rem;
    }

    .hl-season-strip {
      grid-template-columns: repeat(20, minmax(0, 1fr));
    }
  }

  /*
   * 320px reflow: the matchup stacks away/at/home so no team name is squeezed
   * into a sliver, the athlete strip wraps its chips full-width, and the
   * final board keeps logos and scores readable without page-wide overflow.
   */
  @media (max-width: 380px) {
    :global(.hl-career) {
      grid-template-columns: 1fr;
    }

    .hl-career-visual {
      min-height: 8rem;
      border-right: 0;
      border-bottom: 1px solid var(--hl-line);
    }

    :global(.hl-career-photo) {
      height: 8rem;
    }

    .hl-matchup {
      grid-template-columns: 1fr;
    }

    .hl-versus {
      min-width: 0;
      min-height: 1.1rem;
    }

    .hl-gameday-athlete {
      gap: 0.4rem 0.5rem;
    }

    .hl-gameday-athlete-copy {
      flex-basis: 100%;
      order: 2;
    }

    .hl-gameday-chip {
      white-space: normal;
    }

    .hl-final-board {
      gap: 0.45rem;
    }

    :global(.hl-final-logo),
    .hl-team-fallback.hl-final-logo {
      width: 2.2rem;
      height: 2.2rem;
    }

    .hl-final-score {
      font-size: 1.9rem;
    }

    .hl-final-center {
      min-width: 3.4rem;
    }

    .hl-final-label {
      padding: 0.2rem 0.45rem;
      font-size: 0.56rem;
    }

    .hl-approach {
      min-height: 2.75rem;
    }

    .hl-training-option {
      min-height: 2.75rem;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    :global(.hl-action),
    :global(.hl-last-result) {
      animation: none;
    }

    .hl-career-world :global(.ui-btn),
    .hl-approach {
      transition: none;
    }

    .hl-career-world :global(.ui-btn:hover:not(:disabled):not([aria-disabled='true'])),
    .hl-approach:hover {
      transform: none;
    }
  }
</style>
