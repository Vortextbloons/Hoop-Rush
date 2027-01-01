<script lang="ts">
  import { untrack } from 'svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import './styles/player-profile.css';
  import type { UniverseCareerStatLine, UniverseGameSummary, UniversePlayer, UniverseState } from '@hoop-rush/data-contracts';
  import { PROMISE_OPPORTUNITY_GAMES, evaluateUniverseMorale, universeRotationProjection } from '@hoop-rush/engine';
  import { leagueImpactOf } from './universe-league-impact.ts';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import DialogShell from '#lib/components/DialogShell.svelte';
  import Disclosure from '#lib/components/ui/Disclosure.svelte';
  import Tabs from '#lib/components/ui/Tabs.svelte';
  import { ratingBarGradient } from '#lib/components/basketball/player-hero.ts';
  import { formatPositions } from '#lib/player-positions.js';
  import RatingRing from '#lib/components/basketball/RatingRing.svelte';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import { perGameOf, seasonLineOf } from './universe-league.ts';
  import {
    playerProfileContractOf,
    playerProfileDeltaLabel,
    playerProfileDevelopmentOf,
    playerProfileImpactOf,
    playerProfileOutlookOf,
    playerProfileProductionOf,
    playerProfileRatingGroupsOf,
    playerProfileRecentGamesOf,
    playerProfileTagsOf,
    playerProfileVitalsOf,
    type PlayerProfileRecentGame,
  } from './universe-player-profile.ts';
  import { playerProfileCareerChartsOf } from './universe-profile-charts.ts';
  import {
    playerCareerTimelineOf,
    playerCareerTotalsOf,
    playerProfileAchievementsOf,
    playerProfileCareerMemoryOf,
    playerProfileCurrentDevelopmentStatsOf,
    playerProfileDemandStageLine,
    playerProfileDetailChartOf,
    playerProfileMentorNameOf,
    playerProfileOverviewTilesOf,
    playerProfilePatienceTone,
    playerProfilePriorSeasonStatsOf,
    playerProfilePriorityOf,
    playerProfileRatingColumnsOf,
    playerProfileSeasonLinesOf,
    type PlayerProfileDevelopmentView,
  } from './universe-player-profile-presenter.ts';
  import { useUniverseController } from './universe-context.js';
  import { Star, Trophy } from '@lucide/svelte';
  import FranchiseUniverseProfileLineChart from './FranchiseUniverseProfileLineChart.svelte';
  import FranchiseUniverseBoxScore from './FranchiseUniverseBoxScore.svelte';
  import {
    moodDotColor,
    moraleTone,
    roleExpectationLabel,
    teamColorsOf,
    teamIdentityOf,
    appearanceWithTeamJersey,
  } from './universe-presentation.js';
  import { playerNameParts } from './universe-roster-presenter.js';
  import { teamMapOf, teamOf } from './universe-presentation-teams.js';
  import { playerFlavorForState } from './universe-flavor.js';

  let {
    run,
    player,
    patienceValue = null,
    starter = null,
    projectedMinutes = null,
    tierLabel = null,
    tierHighlight = false,
    initialTab = 'overview',
    onTabChange = undefined,
  }: {
    run: UniverseState;
    player: UniversePlayer;
    /** Live patience-board value when known; falls back to the player's own read on your team. */
    patienceValue?: number | null;
    starter?: boolean | null;
    projectedMinutes?: number | null;
    tierLabel?: string | null;
    tierHighlight?: boolean;
    /** Tab to open on; dialog hosts pass the last-used tab so switching players keeps your place. */
    initialTab?: ProfileTab;
    onTabChange?: ((tab: ProfileTab) => void) | undefined;
  } = $props();

  const scenarioId = $derived(run.header.scenarioId);
  const team = $derived(run.teams.find((entry) => entry.teamId === player.teamId) ?? null);
  const teamAbbreviation = $derived(team?.abbreviation ?? player.teamId.slice(0, 3).toUpperCase());
  const teamName = $derived(team?.displayName ?? player.teamId);
  const teamIdentity = $derived(team !== null ? teamIdentityOf(team) : null);
  const colors = $derived(teamColorsOf(player.teamId));
  const portraitPlayerId = $derived(player.sourcePlayerId ?? player.playerId);
  const portraitSeasonKey = $derived(player.sourceSeasonKey ?? undefined);
  const name = $derived(playerNameParts(player.displayName));
  const isUserPlayer = $derived(player.teamId === run.userTeamId);
  const projectionEntry = $derived.by(() => {
    if (!isUserPlayer) return null;
    return universeRotationProjection(run).players.find((entry) => entry.playerId === player.playerId) ?? null;
  });
  const resolvedStarter = $derived(starter ?? projectionEntry?.starter ?? null);
  const resolvedProjectedMinutes = $derived(projectedMinutes ?? projectionEntry?.projectedMinutes ?? null);
  const developmentFocus = $derived(run.coaching.developmentPlayerId === player.playerId);
  const resolvedPatience = $derived(isUserPlayer ? (patienceValue ?? player.starPatience) : null);
  const moraleAssessment = $derived(
    evaluateUniverseMorale(run, player.teamId).players.find((entry) => entry.playerId === player.playerId) ?? null,
  );
  const displayMorale = $derived(player.persistedMood ?? moraleAssessment?.morale ?? 0);
  const demandStageLine = $derived(playerProfileDemandStageLine(player.demandStage));
  const healthEntry = $derived(run.season.health[player.teamId]?.players[player.playerId] ?? null);
  const injuryGamesRemaining = $derived(healthEntry?.injuryGamesRemaining ?? 0);
  const injurySeverity = $derived(healthEntry?.injurySeverity ?? null);
  const overall = $derived(Math.round(player.summaryRatings.overallRating));
  const tags = $derived(playerProfileTagsOf(player, { starter: resolvedStarter, injuryGamesRemaining, injurySeverity }));
  const vitals = $derived(playerProfileVitalsOf(player));
  // Overview production is the regular-season line (the frozen snapshot once
  // playoffs start); playoff production lives in the Stats tab's own scope.
  const perGame = $derived(perGameOf(seasonLineOf(run.season.regularPlayerStats ?? run.season.playerStats, player.playerId)));
  const achievements = $derived(playerProfileAchievementsOf(run, player));
  const careerTotals = $derived(playerCareerTotalsOf(run, player));
  const seasonLines = $derived(playerProfileSeasonLinesOf(run, player));
  const careerTimeline = $derived(playerCareerTimelineOf(run, player));
  const ratingGroups = $derived(playerProfileRatingGroupsOf(player));
  const ratingColumns = $derived(playerProfileRatingColumnsOf(ratingGroups));
  const leagueImpact = $derived(leagueImpactOf(run));
  const impactRow = $derived(leagueImpact.rows.find((row) => row.player.playerId === player.playerId) ?? null);
  const currentStatsSnapshot = $derived(playerProfileCurrentDevelopmentStatsOf(run, player.playerId, impactRow));
  const priorSeasonStats = $derived(playerProfilePriorSeasonStatsOf(run.seasonKey, run.season.priorRegularStats, player.playerId));
  const development = $derived(playerProfileDevelopmentOf(player, run.seasonKey, currentStatsSnapshot, priorSeasonStats));
  const developmentRows = $derived(development.rows);
  const lastDevelopmentDelta = $derived(developmentRows.at(-1)?.overallDelta ?? null);
  const careerCharts = $derived(playerProfileCareerChartsOf(development));
  const overallChart = $derived(careerCharts.find((chart) => chart.key === 'overall') ?? null);
  const production = $derived(playerProfileProductionOf(perGame));
  const impact = $derived(impactRow === null ? null : playerProfileImpactOf(impactRow));
  const contract = $derived(playerProfileContractOf(player, scenarioId));
  const outlook = $derived(playerProfileOutlookOf(player));
  const controller = useUniverseController();
  const watched = $derived(controller.isWatchedPlayer(player.playerId));
  const careerMemory = $derived(playerProfileCareerMemoryOf(player));
  const careerPriority = $derived(playerProfilePriorityOf(player));
  const resolvedTierLabel = $derived(tierLabel ?? (resolvedStarter === null ? null : resolvedStarter ? 'Starter' : 'Reserve'));
  const resolvedTierHighlight = $derived(tierHighlight || resolvedStarter === true);
  const flavor = $derived.by(() =>
    playerFlavorForState(
      run,
      player,
      projectionEntry === null
        ? new Map()
        : new Map([[player.playerId, { starter: projectionEntry.starter, projectedMinutes: projectionEntry.projectedMinutes }]]),
    ),
  );
  const showSummary = $derived(!flavor.summary.startsWith('No standout'));
  // The portrait tier badge already says Starter/Reserve and the contract
  // strip below carries Bird rights / option type — don't repeat them as
  // hero tags and chips.
  const heroTags = $derived(
    tags.filter(
      (tag) =>
        !['Bird rights', 'Team option', 'Player option'].includes(tag.label) &&
        !(resolvedTierLabel !== null && (tag.label === 'Starter' || tag.label === 'Reserve')),
    ),
  );
  const heroChips = $derived(
    flavor.chips.filter(
      (chip) => !heroTags.some((tag) => tag.label === chip.label) && !['Bird rights', 'Team option', 'Player option'].includes(chip.label),
    ),
  );
  type ProfileTab = 'overview' | 'stats' | 'career' | 'development' | 'attributes';
  let statScope = $state<'regular' | 'playoffs'>('regular');
  const statLineOf = (line: { readonly regular: UniverseCareerStatLine | null; readonly playoffs: UniverseCareerStatLine | null }) =>
    statScope === 'regular' ? line.regular : line.playoffs;
  const formatPct = (made: number, attempted: number): string => (attempted > 0 ? `${Math.round((made / attempted) * 100)}%` : '—');
  const DEVELOPMENT_VIEW_OPTIONS: readonly { readonly value: PlayerProfileDevelopmentView; readonly label: string }[] = [
    { value: 'overview', label: 'Overview' },
    { value: 'impact', label: 'Impact' },
    { value: 'scoring', label: 'Scoring' },
    { value: 'shooting', label: 'Shooting' },
    { value: 'playmaking', label: 'Playmaking' },
    { value: 'two-way', label: 'Two-way' },
  ];
  let profileTab = $state<ProfileTab>(untrack(() => initialTab));
  $effect(() => {
    onTabChange?.(profileTab);
  });
  let developmentView = $state<PlayerProfileDevelopmentView>('overview');

  function selectDevelopmentView(next: PlayerProfileDevelopmentView): void {
    if (developmentView === next) return;
    developmentView = next;
    const tabs = document.getElementById('hs-profile-dev-tabs');
    const scroller = tabs?.closest('.ui-dialog-sheet, .ui-dialog-center');
    if (tabs === null || tabs === undefined || scroller === null || scroller === undefined) return;
    const reduce = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    tabs.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
  }

  const detailChart = $derived(playerProfileDetailChartOf(careerCharts, developmentView));

  const overviewTiles = $derived(playerProfileOverviewTilesOf(development, careerCharts));

  const recentGames = $derived(playerProfileRecentGamesOf(run.season.games, run.teams, player.playerId));
  const mentorName = $derived(playerProfileMentorNameOf(run.players, player));
  const teamById = $derived(teamMapOf(run.teams));

  let boxGame = $state<{ readonly game: UniverseGameSummary; readonly label: string } | null>(null);

  function openRecentGame(row: PlayerProfileRecentGame): void {
    boxGame = { game: row.game, label: `${row.label} · ${row.opponentAbbreviation}` };
  }

  const patienceTone = $derived(playerProfilePatienceTone(resolvedPatience));
</script>

<section
  class="hs-profile"
  aria-label={`${player.displayName} profile`}
  style={`--team-primary:${colors.primary};--team-secondary:${colors.secondary}`}
>
  <header class="hs-profile-hero">
    <div class="hs-profile-portrait">
      <span class="hs-profile-watermark overflow-hidden font-display font-extrabold text-center" aria-hidden="true">{teamAbbreviation}</span
      >
      <span class="hs-profile-grid" aria-hidden="true"></span>
      <span class="hs-profile-cutout">
        <PlayerPortrait
          playerId={portraitPlayerId}
          displayName={player.displayName}
          appearance={appearanceWithTeamJersey(player)}
          seasonKey={portraitSeasonKey}
          variant="cutout"
          frame="hero"
          eager
        />
      </span>
      {#if resolvedTierLabel !== null}
        <span
          class="hs-profile-role text-[var(--hs-muted)] font-mono hs-type-micro font-extrabold uppercase"
          data-highlight={resolvedTierHighlight ? 'true' : undefined}
        >
          {resolvedTierLabel}
        </span>
      {/if}
    </div>

    <div class="hs-profile-id">
      <div class="hs-profile-teamline flex flex-wrap items-center text-[var(--hs-muted)] font-mono hs-type-label font-bold uppercase">
        {#if teamIdentity !== null}
          <span class="hs-profile-team-logo">
            <TeamLogo team={teamIdentity} seasonKey={run.seasonKey} size="sm" eager />
          </span>
        {/if}
        <span class="text-[var(--hs-ink)] font-extrabold">{teamName}</span>
        <span class="hs-profile-team-sep" aria-hidden="true">·</span>
        <span>{formatPositions(player.positions.playable)}</span>
      </div>
      {#if player.sourceSeasonKey !== undefined}
        <p class="hs-profile-source text-[var(--hs-rim-text)] font-mono hs-type-label font-bold uppercase">
          Scenario import · {player.sourceSeasonKey}{#if player.scenarioIdentity !== undefined}
            · {player.scenarioIdentity.replaceAll('-', ' ')}{/if}
        </p>
      {/if}

      <p class="hs-profile-archetype">
        {flavor.archetype}
      </p>

      <h2 class="flex min-w-0 flex-col m-0 font-display font-extrabold uppercase">
        {#if name.firstName !== ''}
          <span class="hs-profile-first font-bold leading-none">{name.firstName}</span>
        {/if}
        <span class="hs-profile-surname">{name.lastName}</span>
        {#if player.nickname}
          <span class="hs-profile-nickname">“{player.nickname}”</span>
        {/if}
      </h2>
      {#if player.hometown}
        <p class="hs-profile-hometown text-[var(--hs-muted)] font-mono hs-type-label">
          {player.hometown}{#if player.country}
            · {player.country}{/if}
        </p>
      {/if}

      {#if showSummary}
        <p class="hs-profile-summary m-0 text-[var(--hs-muted)] hs-type-subhead">
          {flavor.summary}
        </p>
      {/if}

      {#if achievements.headline !== ''}
        <p
          class="hs-profile-honors m-0 inline-flex items-center gap-1.5 hs-type-ui font-extrabold"
          aria-label={`Career honors: ${achievements.headline}`}
        >
          <Trophy size={14} class="hs-gold-text" aria-hidden="true" />
          <span>{achievements.headline}</span>
        </p>
      {/if}

      <div class="hs-profile-tags">
        {#if developmentFocus}
          <span class="hs-profile-tag" data-tone="gold">Development focus</span>
        {/if}
        {#each heroTags as tag (tag.label)}
          <span class="hs-profile-tag" data-tone={tag.tone ?? 'neutral'}>{tag.label}</span>
        {/each}
        {#each heroChips as chip (chip.label)}
          <span class="hs-profile-tag" data-tone={chip.tone}>{chip.label}</span>
        {/each}
        <button
          type="button"
          class="hs-profile-tag hs-profile-watch"
          data-watched={watched ? 'true' : undefined}
          aria-pressed={watched}
          title={watched ? 'Remove from your watchlist' : 'Add to your watchlist — sim pauses can flag his rumor buzz'}
          onclick={() => controller.toggleWatchedPlayer(player.playerId)}
        >
          <Star size={12} aria-hidden="true" fill={watched ? 'currentColor' : 'none'} />
          {watched ? 'Watching' : 'Watch'}
        </button>
      </div>

      <dl class="hs-profile-vitals">
        {#each vitals as vital (vital.label)}
          <div>
            <dt>{vital.label}</dt>
            <dd>{vital.value}</dd>
          </div>
        {/each}
        <div>
          <dt>POT</dt>
          <dd>{outlook.potential}</dd>
        </div>
        <div>
          <dt>SALARY</dt>
          <dd>{contract.salaryLabel}</dd>
        </div>
        <div>
          <dt>TERM</dt>
          <dd>{contract.yearsLabel.replace(' remaining', '')}</dd>
        </div>
        {#if resolvedProjectedMinutes !== null}
          <div>
            <dt>MIN</dt>
            <dd>{resolvedProjectedMinutes}</dd>
          </div>
        {/if}
      </dl>
    </div>

    <div class="hs-profile-rating">
      <div class="hs-profile-ovr">
        <RatingRing {overall} size="lg" />
      </div>
      {#if lastDevelopmentDelta !== null}
        <p
          class="hs-profile-dev-chip m-0 rounded-full hs-type-ui font-extrabold whitespace-nowrap"
          data-negative={lastDevelopmentDelta < 0 ? 'true' : undefined}
          title="Overall change from last offseason's development"
        >
          {playerProfileDeltaLabel(lastDevelopmentDelta)} last offseason
        </p>
      {/if}
      {#if player.overallReview !== undefined}
        <dl class="hs-profile-facts hs-profile-facts-compact" aria-label="Overall evaluation">
          <div>
            <dt>Ability</dt>
            <dd>{player.overallReview.abilityOverall}</dd>
          </div>
          {#if player.overallReview.performanceOverall !== null}
            <div>
              <dt>Production</dt>
              <dd>{player.overallReview.performanceOverall}</dd>
            </div>
          {/if}
          {#if player.overallReview.impactOverall !== null}
            <div>
              <dt>Impact</dt>
              <dd>{player.overallReview.impactOverall}</dd>
            </div>
          {/if}
        </dl>
        {#if player.overallReview.reasons.length > 0}
          <p class="m-0 text-[var(--hs-muted)] hs-type-micro" title={player.overallReview.reasons.join(' ')}>
            {player.overallReview.reasons[0]}
          </p>
        {/if}
      {/if}
    </div>
    <div class="hs-profile-contract-mini hs-profile-contract-strip" aria-label="Contract summary">
      <dl class="hs-profile-facts hs-profile-facts-compact">
        {#each contract.rows as row (row.key)}
          <div>
            <dt>{row.label}</dt>
            <dd>{row.value}</dd>
          </div>
        {/each}
      </dl>
      {#if flavor.contractTells.length > 0}
        <div class="hs-profile-contract-tells" aria-label="Contract notes">
          {#each flavor.contractTells as tell (tell)}
            <span class="hs-profile-tag">{tell}</span>
          {/each}
        </div>
      {/if}
      {#if contract.schedule.length > 0}
        <div class="hs-profile-schedule" aria-label="Salary by year">
          <span class="hs-profile-schedule-label text-[var(--hs-muted)] font-mono font-bold uppercase">Salary by year</span>
          {#each contract.schedule as chip (chip.key)}
            <span
              class="hs-profile-schedule-chip inline-flex items-baseline rounded-full text-[var(--hs-muted)] font-mono hs-type-label font-bold whitespace-nowrap"
              data-current={chip.isCurrent ? 'true' : undefined}
            >
              <span class="hs-profile-schedule-year text-[var(--hs-dim)] font-bold">{chip.label}</span>
              {chip.value}
            </span>
          {/each}
          {#if contract.raiseLabel !== null}
            <span
              class="hs-profile-schedule-chip inline-flex items-baseline rounded-full text-[var(--hs-muted)] font-mono hs-type-label font-bold whitespace-nowrap"
              data-raise="true">{contract.raiseLabel}</span
            >
          {/if}
        </div>
      {/if}
    </div>
  </header>

  <div class="hs-profile-tabs">
    <Tabs
      label="Player profile sections"
      value={profileTab}
      onchange={(next) => (profileTab = next)}
      variant="underline"
      fullWidth
      idPrefix="hs-profile"
      options={[
        { value: 'overview' as const, label: 'Overview' },
        { value: 'stats' as const, label: 'Stats' },
        { value: 'career' as const, label: 'Career' },
        { value: 'development' as const, label: 'Development' },
        { value: 'attributes' as const, label: 'Ratings' },
      ]}
    />
  </div>

  {#if profileTab === 'development'}
    <div id="hs-profile-dev-tabs" class="hs-profile-dev-tabs">
      <Tabs
        label="Development views"
        value={developmentView}
        onchange={selectDevelopmentView}
        variant="pill"
        idPrefix="hs-profile-dev"
        class="hs-profile-dev-subtabs"
        options={DEVELOPMENT_VIEW_OPTIONS}
      />
    </div>
  {/if}

  <div class="hs-profile-body" role="tabpanel" id={`hs-profile-panel-${profileTab}`} aria-labelledby={`hs-profile-tab-${profileTab}`}>
    {#if profileTab === 'overview'}
      <section class="hs-profile-panel hs-profile-production" aria-label="Season averages">
        <header class="hs-profile-panel-head">
          <div>
            <h3 class="hs-profile-panel-title text-[var(--hs-ink)] font-display font-extrabold uppercase">Season averages</h3>
          </div>
          <span class="hs-profile-panel-meta">
            {#if production !== null}
              {production.gamesPlayed} GP · {production.starts} GS
            {:else}
              {run.seasonKey}
            {/if}
          </span>
        </header>

        {#if production !== null}
          <div class="hs-profile-prod-headline">
            {#each production.headline as stat (stat.key)}
              <div class="hs-profile-prod-feature" title={stat.name}>
                <strong>{stat.value}</strong>
                <span>{stat.label}</span>
              </div>
            {/each}
          </div>

          <div class="hs-profile-prod-secondary">
            {#each production.secondary as stat (stat.key)}
              <div title={stat.name}>
                <span>{stat.label}</span>
                <strong>{stat.value}</strong>
              </div>
            {/each}
          </div>

          <div class="hs-profile-shooting" aria-label="Shooting splits">
            {#each production.shooting as split (split.key)}
              <div class="hs-profile-shooting-row">
                <span class="text-[var(--hs-muted)] hs-type-micro font-bold">{split.label}</span>
                <span class="hs-profile-shooting-track" role="img" aria-label={`${split.name} ${split.value}`}>
                  <i style:width={`${split.barWidth}%`}></i>
                </span>
                <strong>{split.value}</strong>
              </div>
            {/each}
          </div>

          {#if impact !== null}
            <div
              class="hs-profile-impact"
              aria-label={`Impact ${impact.value} points per 100 possessions, offense ${impact.offense}, defense ${impact.defense}`}
            >
              <div class="hs-profile-impact-head flex items-baseline justify-between gap-2">
                <span>Impact <em>all-in-one · per 100 poss</em></span>
                <strong data-tone={impact.tone}>{impact.value}</strong>
              </div>
              <span class="hs-profile-impact-track" aria-hidden="true">
                <b></b>
                <i data-tone={impact.tone} style:left={`${impact.barLeft}%`} style:width={`${impact.barWidth}%`}></i>
              </span>
              <div class="hs-profile-impact-meta flex flex-wrap text-[var(--hs-muted)] font-mono hs-type-micro tabular-nums">
                <span>OFF <strong data-tone={impact.tone}>{impact.offense}</strong></span>
                <span>DEF <strong>{impact.defense}</strong></span>
                <span>{impact.detail}</span>
              </div>
            </div>
          {/if}

          {#if recentGames.length > 0}
            <Disclosure summary="Recent games" meta={`Last ${String(recentGames.length)}`} class="hs-profile-recent-disclosure">
              <ul class="hs-profile-recent" aria-label="Recent games">
                {#each recentGames as game (game.key)}
                  <li>
                    <Button
                      variant="surface"
                      class="hs-profile-recent-row"
                      aria-label={`${game.label} vs ${game.opponentAbbreviation}, ${game.won ? 'win' : 'loss'} ${game.scoreLabel}. Open box score`}
                      onclick={() => openRecentGame(game)}
                    >
                      <span
                        class="hs-profile-recent-wl inline-grid flex-none place-items-center rounded-full hs-type-label font-extrabold text-[var(--hs-muted)]"
                        data-won={game.won ? 'true' : 'false'}
                        aria-hidden="true"
                      >
                        {game.won ? 'W' : 'L'}
                      </span>
                      <span class="hs-profile-recent-main">
                        <strong>{game.label} · {game.opponentAbbreviation}</strong>
                        <span>{game.scoreLabel}</span>
                      </span>
                      <span class="flex-none text-[var(--hs-muted)] font-mono hs-type-micro font-bold whitespace-nowrap">
                        {game.points} PTS · {game.rebounds} REB · {game.assists} AST · {game.minutes}
                        MIN
                      </span>
                    </Button>
                  </li>
                {/each}
              </ul>
            </Disclosure>
          {/if}
        {:else}
          <div class="hs-profile-prod-empty grid text-[var(--hs-muted)] hs-type-label">
            <strong>No games played yet</strong>
            <p>Season averages appear after tip-off.</p>
          </div>
        {/if}
      </section>

      <section class="hs-profile-panel hs-profile-outlook" aria-label="Development">
        <header class="hs-profile-panel-head">
          <div>
            <h3 class="hs-profile-panel-title text-[var(--hs-ink)] font-display font-extrabold uppercase">Development</h3>
          </div>
          {#if outlook.potentialGap > 0}
            <span class="hs-profile-panel-meta" data-tone="positive">
              +{outlook.potentialGap} growth
            </span>
          {:else}
            <span class="hs-profile-panel-meta">At ceiling</span>
          {/if}
        </header>

        <div class="hs-profile-potential">
          <div class="hs-profile-potential-head flex items-baseline justify-between gap-2 text-[var(--hs-muted)] hs-type-label">
            <span>Overall → Potential</span>
            <strong>{outlook.overall} <i aria-hidden="true">→</i> {outlook.potential}</strong>
          </div>
          <span class="hs-profile-potential-track" role="img" aria-label={`Overall ${outlook.overall}, potential ${outlook.potential}`}>
            <i style:width={`${outlook.overall}%`}></i>
            <b style:left={`${Math.min(100, Math.max(0, outlook.potential))}%`}></b>
          </span>
        </div>

        <dl class="hs-profile-facts">
          <div>
            <dt>Peak</dt>
            <dd>{outlook.peak}</dd>
          </div>
          <div>
            <dt>Trajectory</dt>
            <dd>{outlook.trajectory}</dd>
          </div>
          <div>
            <dt>Durability</dt>
            <dd>{outlook.durability}</dd>
          </div>
          <div>
            <dt>Stamina</dt>
            <dd>{outlook.stamina}</dd>
          </div>
          {#if healthEntry !== null}
            <div>
              <dt>Status</dt>
              <dd>
                {#if healthEntry.careerEnding === true}
                  Career-ending injury
                {:else if injuryGamesRemaining > 0}
                  Out {injuryGamesRemaining}G{#if healthEntry.injuryLabel !== null}
                    — {healthEntry.injuryLabel}{/if}
                {:else}
                  Available
                {/if}
              </dd>
            </div>
            <div>
              <dt>Fatigue</dt>
              <dd>{Math.round(healthEntry.fatigue)}/100</dd>
            </div>
            <div class="hs-profile-fact-wide">
              <dt>Season load</dt>
              <dd>{Math.round(healthEntry.totalMinutes)} min · {healthEntry.gamesPlayed} GP</dd>
            </div>
            {#if healthEntry.minutesLimit != null}
              <div>
                <dt>Minutes limit</dt>
                <dd>{healthEntry.minutesLimit} min</dd>
              </div>
            {/if}
          {/if}
        </dl>

        {#if resolvedPatience !== null}
          <div class="hs-profile-patience">
            <div class="hs-profile-patience-head flex items-baseline justify-between gap-2 text-[var(--hs-muted)] hs-type-label">
              <span>Star patience</span>
              <strong data-tone={patienceTone}>{Math.round(resolvedPatience)}</strong>
            </div>
            <span class="hs-profile-patience-track">
              <i
                style:width={`${Math.min(100, Math.max(0, Math.round(resolvedPatience)))}%`}
                style:background={moodDotColor(resolvedPatience)}
              ></i>
            </span>
          </div>
        {/if}

        {#if moraleAssessment !== null}
          <div class="hs-profile-patience">
            <div class="hs-profile-patience-head flex items-baseline justify-between gap-2 text-[var(--hs-muted)] hs-type-label">
              <span>Morale · {roleExpectationLabel(moraleAssessment.expectedRole)}</span>
              <strong data-tone={moraleTone(displayMorale)}>
                {displayMorale}
              </strong>
            </div>
            <span class="hs-profile-patience-track">
              <i style:width={`${Math.min(100, Math.max(0, displayMorale))}%`} style:background={moodDotColor(displayMorale)}></i>
            </span>
            <p class="hs-profile-morale-line text-[var(--hs-muted)] hs-type-micro">
              {Math.round(moraleAssessment.actualMinutes)} min{#if moraleAssessment.minutesSource === 'projected'}
                (projected){/if} vs {Math.round(moraleAssessment.expectedMinutes)} expected · Team chem
              {moraleAssessment.teammateChemistry} · Coach chem {moraleAssessment.coachChemistry}
            </p>
            {#if moraleAssessment.actualMinutes < moraleAssessment.expectedMinutes - 2}
              <p class="hs-profile-morale-line text-[var(--hs-muted)] hs-type-micro" data-tone="warning">
                Minutes short: {Math.round(moraleAssessment.actualMinutes)} vs {Math.round(moraleAssessment.expectedMinutes)} expected ({roleExpectationLabel(
                  moraleAssessment.expectedRole,
                ).toLowerCase()}).
              </p>
            {:else if moraleAssessment.actualMinutes >= moraleAssessment.expectedMinutes - 1}
              <p class="hs-profile-morale-line text-[var(--hs-muted)] hs-type-micro" data-tone="positive">
                Role and minutes match expectations.
              </p>
            {/if}
            {#if moraleAssessment.reasons.length > 0}
              <p class="hs-profile-morale-line text-[var(--hs-muted)] hs-type-micro">
                {moraleAssessment.reasons.join(' ')}
              </p>
            {/if}
            {#if moraleAssessment.promiseStatus === 'kept'}
              <p class="hs-profile-morale-line text-[var(--hs-muted)] hs-type-micro" data-tone="positive">
                Promise kept: {roleExpectationLabel(
                  moraleAssessment.promise?.role ?? moraleAssessment.expectedRole,
                )}{moraleAssessment.promisedMinutes !== null ? ` · ${Math.round(moraleAssessment.promisedMinutes)} min` : ''}
              </p>
            {:else if moraleAssessment.promiseStatus === 'pending'}
              <p class="hs-profile-morale-line text-[var(--hs-muted)] hs-type-micro" data-tone="warning">
                Promise pending: {moraleAssessment.opportunityGames}/{PROMISE_OPPORTUNITY_GAMES} opportunity games — no verdict until he has had
                a real chance to play.
              </p>
            {:else if moraleAssessment.brokenPromise}
              <p class="hs-profile-morale-line text-[var(--hs-muted)] hs-type-micro" data-tone="negative">
                Broken promise: expected {roleExpectationLabel(
                  moraleAssessment.promise?.role ?? moraleAssessment.expectedRole,
                )}{moraleAssessment.promisedMinutes !== null ? ` · ${Math.round(moraleAssessment.promisedMinutes)} min` : ''}, getting {Math.round(
                  moraleAssessment.actualMinutes,
                )}.
              </p>
            {/if}
            {#if demandStageLine !== null}
              <p class="hs-profile-morale-line text-[var(--hs-muted)] hs-type-micro" data-tone="negative">
                {demandStageLine}
              </p>
            {/if}
            {#if moraleAssessment.publicDemand}
              <p class="hs-profile-morale-line text-[var(--hs-muted)] hs-type-micro" data-tone="negative">
                Public demand — wants a {roleExpectationLabel(moraleAssessment.preferredRole).toLowerCase()} role{#if moraleAssessment.demandDestinationTeamName !== null}
                  out; {moraleAssessment.demandDestinationTeamName} is the rumored fit{/if}.
              </p>
            {/if}
            {#if moraleAssessment.developmentTension}
              <p class="hs-profile-morale-line text-[var(--hs-muted)] hs-type-micro" data-tone="warning">
                Development focus without development minutes — tension in the room.
              </p>
            {/if}
          </div>
        {/if}

        {#if careerPriority !== null}
          <p class="hs-profile-morale-line text-[var(--hs-muted)] hs-type-micro">
            <strong class="text-[var(--hs-ink)]">Priority:</strong>
            {careerPriority}
          </p>
        {/if}

        {#if careerMemory.length > 0}
          <div class="hs-profile-memory" aria-label="Career memory">
            <p class="hs-kicker">Career memory</p>
            <ul class="m-0 grid list-none gap-1 p-0">
              {#each careerMemory as line (`${line.seasonKey}-${line.kind}-${line.summary}`)}
                <li class="text-xs text-[var(--hs-muted)]">
                  <strong class="text-[var(--hs-ink)]">{line.kindLabel}:</strong>
                  {line.summary}
                  <span class="hs-type-label">({line.seasonKey})</span>
                </li>
              {/each}
            </ul>
          </div>
        {/if}
      </section>
    {/if}

    {#if profileTab === 'stats'}
      <section class="hs-profile-panel hs-profile-stats" aria-label="Season-by-season stats">
        <header class="hs-profile-panel-head">
          <div>
            <h3 class="hs-profile-panel-title text-[var(--hs-ink)] font-display font-extrabold uppercase">Stats</h3>
          </div>
          <div class="hs-profile-stats-scope" role="group" aria-label="Stats scope">
            <Button
              variant="chip"
              data-active={statScope === 'regular' ? 'true' : undefined}
              aria-pressed={statScope === 'regular'}
              onclick={() => (statScope = 'regular')}
            >
              Regular season
            </Button>
            <Button
              variant="chip"
              data-active={statScope === 'playoffs' ? 'true' : undefined}
              aria-pressed={statScope === 'playoffs'}
              onclick={() => (statScope = 'playoffs')}
            >
              Playoffs
            </Button>
          </div>
        </header>

        {#if seasonLines.length === 0}
          <div class="hs-profile-prod-empty grid text-[var(--hs-muted)] hs-type-label">
            <strong>No recorded games yet</strong>
            <p>Season lines appear here after tip-off.</p>
          </div>
        {:else}
          <div class="hs-profile-stats-wrap">
            <table class="hs-profile-stats-table">
              <thead>
                <tr>
                  <th scope="col">Season</th>
                  <th scope="col">Team</th>
                  <th scope="col">GP</th>
                  <th scope="col">MPG</th>
                  <th scope="col">PTS</th>
                  <th scope="col">REB</th>
                  <th scope="col">AST</th>
                  <th scope="col">STL</th>
                  <th scope="col">BLK</th>
                  <th scope="col">FG%</th>
                  <th scope="col">3P%</th>
                  <th scope="col">FT%</th>
                </tr>
              </thead>
              <tbody>
                {#each seasonLines as line (line.seasonKey)}
                  {@const totals = statLineOf(line)}
                  <tr data-current={line.isCurrent ? 'true' : undefined}>
                    <th scope="row">
                      <strong>{line.seasonKey}</strong>{#if line.isCurrent}
                        <span class="hs-profile-dev-table-now">Now</span>{/if}
                    </th>
                    <td>{line.teamAbbreviation}</td>
                    {#if totals === null}
                      <td colspan="10" class="hs-profile-stats-none">Did not play (this split)</td>
                    {:else}
                      {@const gp = totals.gamesPlayed}
                      <td>{gp}</td>
                      <td>{gp > 0 ? (totals.seconds / 60 / gp).toFixed(1) : '—'}</td>
                      <td><strong>{gp > 0 ? (totals.points / gp).toFixed(1) : '—'}</strong></td>
                      <td>{gp > 0 ? (totals.rebounds / gp).toFixed(1) : '—'}</td>
                      <td>{gp > 0 ? (totals.assists / gp).toFixed(1) : '—'}</td>
                      <td>{gp > 0 ? (totals.steals / gp).toFixed(1) : '—'}</td>
                      <td>{gp > 0 ? (totals.blocks / gp).toFixed(1) : '—'}</td>
                      <td>{formatPct(totals.fgm, totals.fga)}</td>
                      <td>{formatPct(totals.tpm, totals.tpa)}</td>
                      <td>{formatPct(totals.ftm, totals.fta)}</td>
                    {/if}
                  </tr>
                {/each}
              </tbody>
            </table>
          </div>

          {@const careerLine = statScope === 'regular' ? careerTotals.regular : careerTotals.playoffs}
          <p class="m-0 text-[var(--hs-muted)] hs-type-label">
            <strong class="text-[var(--hs-ink)]">Career ({statScope === 'regular' ? 'regular season' : 'playoffs'}):</strong>
            {careerLine.gamesPlayed.toLocaleString()} GP · {careerLine.points.toLocaleString()} PTS · {careerLine.rebounds.toLocaleString()} REB
            ·
            {careerLine.assists.toLocaleString()} AST · {careerLine.steals.toLocaleString()} STL · {careerLine.blocks.toLocaleString()} BLK ·
            {careerLine.tpm.toLocaleString()} 3PM
            {#if careerTotals.historicalBaseline}
              <span class="hs-profile-stats-note">
                Includes the pre-save catalog baseline (through {careerTotals.recordedFromSeasonKey ?? 'the season before this run'});
                starts, fouls, and other uncatalogued columns record from this save onward.
              </span>
            {:else if careerTotals.recordedFromSeasonKey !== null && careerTotals.recordedFromSeasonKey !== run.seasonKey}
              <span class="hs-profile-stats-note">
                Exact totals recorded in this save from {careerTotals.recordedFromSeasonKey} onward.
              </span>
            {/if}
          </p>
        {/if}
      </section>
    {/if}

    {#if profileTab === 'career'}
      <section class="hs-profile-panel hs-profile-career" aria-label="Career accomplishments and milestones">
        <header class="hs-profile-panel-head">
          <div>
            <h3 class="hs-profile-panel-title text-[var(--hs-ink)] font-display font-extrabold uppercase">Honors &amp; milestones</h3>
          </div>
          {#if achievements.headline !== ''}
            <span class="hs-profile-panel-meta">{achievements.headline}</span>
          {/if}
        </header>

        {#if achievements.championships === 0 && achievements.lines.length === 0}
          <p class="m-0 text-[var(--hs-muted)] hs-type-label">No career honors yet.</p>
        {:else}
          <ul class="hs-profile-career-list">
            {#if achievements.championships > 0}
              <li>
                <span class="hs-profile-career-icon" aria-hidden="true"><Trophy size={15} /></span>
                <strong>NBA championships</strong>
                <span class="hs-profile-career-count">{achievements.championships}</span>
              </li>
            {/if}
            {#each achievements.lines as line (line.awardId)}
              <li>
                <span class="hs-profile-career-icon" aria-hidden="true"><Trophy size={15} /></span>
                <strong>{line.title}</strong>
                <span class="hs-profile-career-count">×{line.count}</span>
                <span class="hs-profile-career-seasons">{line.seasonKeys.join(', ')}</span>
              </li>
            {/each}
          </ul>
        {/if}

        {#if careerTimeline.length > 0}
          <div class="hs-profile-career-timeline">
            <h4 class="m-0 text-[var(--hs-ink)] font-display font-extrabold uppercase">Career milestones</h4>
            <ul class="m-0 grid list-none gap-1 p-0">
              {#each careerTimeline as entry (`${entry.seasonKey}-${entry.label}-${entry.detail}`)}
                <li class="text-xs text-[var(--hs-muted)]">
                  <strong class="text-[var(--hs-ink)]">{entry.label}:</strong>
                  {entry.detail}
                  <span class="hs-type-label">({entry.seasonKey})</span>
                </li>
              {/each}
            </ul>
          </div>
        {/if}
      </section>
    {/if}

    {#if profileTab === 'development'}
      <div role="tabpanel" id={`hs-profile-dev-panel-${developmentView}`} aria-labelledby={`hs-profile-dev-tab-${developmentView}`}>
        {#if developmentView === 'overview'}
          <section class="hs-profile-panel hs-profile-development" aria-label="Development overview">
            <header class="hs-profile-panel-head">
              <div>
                <h3 class="hs-profile-panel-title text-[var(--hs-ink)] font-display font-extrabold uppercase">Career overview</h3>
              </div>
              <span
                class="hs-profile-panel-meta hs-profile-dev-summary"
                data-tone={development.totalDelta !== null && development.totalDelta < 0
                  ? 'negative'
                  : development.totalDelta !== null && development.totalDelta > 0
                    ? 'positive'
                    : undefined}
              >
                {#if development.totalDelta !== null}
                  {playerProfileDeltaLabel(development.totalDelta)} since
                  {development.firstSeasonKey}
                {:else}
                  Current OVR
                {/if}
              </span>
            </header>

            {#if overallChart !== null}
              <FranchiseUniverseProfileLineChart chart={overallChart} hero />
            {/if}

            <div class="hs-profile-dev-tiles" aria-label="Career snapshot">
              {#each overviewTiles as tile (tile.key)}
                <Button
                  variant="surface"
                  class="hs-profile-dev-tile"
                  data-tone={tile.tone}
                  aria-label={`${tile.label}: ${tile.value}. ${tile.detail}. ${tile.cta}`}
                  onclick={() => selectDevelopmentView(tile.key)}
                >
                  <span class="hs-profile-dev-tile-label text-[var(--hs-muted)] hs-type-label font-bold uppercase">{tile.label}</span>
                  <span class="hs-profile-dev-tile-go text-[var(--hs-dim)] hs-type-subhead leading-none" aria-hidden="true">›</span>
                  <strong class="hs-profile-dev-tile-value text-[var(--hs-ink)] font-display font-extrabold tabular-nums"
                    >{tile.value}</strong
                  >
                  <span class="hs-profile-dev-tile-detail text-[var(--hs-muted)] hs-type-ui">{tile.detail}</span>
                </Button>
              {/each}
            </div>

            <aside class="hs-profile-dev-factors" aria-label="Development drivers">
              <div class="hs-profile-dev-factors-head">
                <h4 class="hs-profile-dev-factors-title m-0 text-[var(--hs-ink)] font-display font-extrabold uppercase">
                  What shapes growth
                </h4>
              </div>
              <dl class="hs-profile-dev-factor-grid">
                <div>
                  <dt>Mentor on roster</dt>
                  <dd>{mentorName ?? 'None'}</dd>
                </div>
                <div>
                  <dt>Development focus</dt>
                  <dd>
                    {developmentFocus ? 'Yes' : 'No'}{#if moraleAssessment?.developmentTension}
                      — needs minutes{/if}
                  </dd>
                </div>
                {#if player.identity !== undefined}
                  <div>
                    <dt>Strengths</dt>
                    <dd>{player.identity.strengths.join(' · ')}</dd>
                  </div>
                  <div>
                    <dt>Weaknesses</dt>
                    <dd>{player.identity.weaknesses.join(' · ')}</dd>
                  </div>
                {/if}
                {#if outlook.draftYear !== null}
                  <div>
                    <dt>Draft</dt>
                    <dd>{outlook.draftYear}</dd>
                  </div>
                {/if}
                {#if flavor.physicalTell !== null}
                  <div>
                    <dt>Frame</dt>
                    <dd>{flavor.physicalTell}</dd>
                  </div>
                {/if}
                {#if flavor.historicalMpgTell !== null}
                  <div>
                    <dt>Source season</dt>
                    <dd>{flavor.historicalMpgTell}</dd>
                  </div>
                {/if}
                {#if flavor.motivationTell !== null}
                  <div>
                    <dt>Motivation</dt>
                    <dd>{flavor.motivationTell}</dd>
                  </div>
                {/if}
                {#if flavor.latestInjuryTell !== null}
                  <div>
                    <dt>Last injury</dt>
                    <dd>{flavor.latestInjuryTell}</dd>
                  </div>
                {/if}
                {#if isUserPlayer && flavor.identity !== null}
                  <div>
                    <dt>Origin</dt>
                    <dd>{flavor.identity.originLabel}</dd>
                  </div>
                  <div>
                    <dt>Build</dt>
                    <dd>{flavor.identity.bodyTypeLabel}</dd>
                  </div>
                  {#if flavor.identity.traits.length > 0}
                    <div>
                      <dt>Persona</dt>
                      <dd>{flavor.identity.traits.join(' · ')}</dd>
                    </div>
                  {/if}
                  <div>
                    <dt>Swing skill</dt>
                    <dd>{flavor.identity.swingSkill}</dd>
                  </div>
                  <div>
                    <dt>Work ethic</dt>
                    <dd>{flavor.identity.workEthicTier}</dd>
                  </div>
                  <div>
                    <dt>Character</dt>
                    <dd>{flavor.identity.characterTier}</dd>
                  </div>
                  <div>
                    <dt>Medicals</dt>
                    <dd>{flavor.identity.injuryHistoryNote}</dd>
                  </div>
                {/if}
              </dl>
            </aside>

            <div class="hs-profile-dev-season-log">
              <div class="hs-profile-dev-log-head">
                <h4>Season log</h4>
                <span>Ratings, splits, and growth by season</span>
              </div>

              <ul class="grid m-0 p-0 list-none">
                {#each developmentRows as row (row.key)}
                  <li
                    class="hs-profile-dev-row"
                    data-current={row.isCurrent ? 'true' : undefined}
                    aria-label={`${row.seasonKey}, age ${String(row.age)}, ${String(row.overall)} overall${row.overallDelta !== null ? `, ${playerProfileDeltaLabel(row.overallDelta)} from previous season` : ''}${row.isCurrent ? ', current season' : ''}`}
                  >
                    <span class="hs-profile-dev-season">
                      <strong>{row.seasonKey}</strong>
                      <span>Age {row.age}</span>
                    </span>
                    <span class="hs-profile-dev-ovr">
                      <span class="hs-profile-dev-track" aria-hidden="true">
                        <i style:width={`${row.overall}%`} style:background={ratingBarGradient(row.overall)}></i>
                      </span>
                      <strong>{row.overall}</strong>
                      <span class="hs-profile-dev-ovr-label text-[var(--hs-dim)] hs-type-label font-bold">OVR</span>
                    </span>
                    <span
                      class="hs-profile-dev-delta rounded-full text-[var(--hs-muted)] hs-type-body font-extrabold tabular-nums whitespace-nowrap"
                      data-delta={row.overallDelta === null ? 'none' : row.overallDelta > 0 ? 'up' : row.overallDelta < 0 ? 'down' : 'flat'}
                    >
                      {playerProfileDeltaLabel(row.overallDelta)}
                    </span>
                    <span class="hs-profile-dev-splits text-[var(--hs-muted)] hs-type-body tabular-nums whitespace-nowrap">
                      OFF <strong>{row.offense}</strong> · DEF <strong>{row.defense}</strong> · POT
                      <strong>{row.potentialOverall}</strong>
                    </span>
                    {#if row.isCurrent}
                      <span class="hs-profile-dev-now hs-type-label font-extrabold uppercase">Now</span>
                    {/if}
                  </li>
                {/each}
              </ul>

              {#if developmentRows.length === 1}
                <p class="hs-profile-dev-note m-0 text-[var(--hs-muted)] hs-type-body">
                  Development is tracked from this save onward — after the next offseason, this timeline shows exactly what training,
                  minutes, and aging did to his overall and production.
                </p>
              {/if}
            </div>
          </section>
        {:else}
          {#if detailChart !== null}
            {@const chart = detailChart}
            <section class="hs-profile-dev-detail" aria-label={`${chart.title} detail`}>
              <FranchiseUniverseProfileLineChart {chart} hero />

              <div class="hs-profile-dev-detail-card">
                <p class="hs-profile-dev-detail-copy m-0 text-[var(--hs-muted)] hs-type-body">
                  {chart.description}
                </p>
                <div class="hs-profile-dev-log-head">
                  <h4>Season detail</h4>
                  <span>{chart.subtitle}</span>
                </div>
                <div class="hs-profile-dev-table-wrap">
                  <table class="hs-profile-dev-table">
                    <thead>
                      <tr>
                        <th scope="col">Season</th>
                        <th scope="col">Age</th>
                        <th scope="col">OVR</th>
                        {#each chart.series as series (series.key)}
                          <th scope="col">{series.label}</th>
                        {/each}
                      </tr>
                    </thead>
                    <tbody>
                      {#each chart.series[0]?.points ?? [] as point, index (`${index}:${point.seasonKey}`)}
                        {@const row = developmentRows[index] ?? null}
                        <tr data-current={point.isCurrent ? 'true' : undefined}>
                          <th scope="row">
                            <strong>{point.seasonKey}</strong>
                            {#if point.isCurrent}
                              <span class="hs-profile-dev-table-now hs-type-micro font-extrabold uppercase">Now</span>
                            {/if}
                          </th>
                          <td>{row === null ? '—' : row.age}</td>
                          <td>{row === null ? '—' : row.overall}</td>
                          {#each chart.series as series (series.key)}
                            {@const seriesPoint = series.points[index]}
                            <td data-empty={seriesPoint === undefined || seriesPoint.value === null ? 'true' : undefined}>
                              {seriesPoint?.display ?? '—'}
                            </td>
                          {/each}
                        </tr>
                      {/each}
                    </tbody>
                  </table>
                </div>
              </div>
            </section>
          {/if}
        {/if}
      </div>
    {/if}

    {#if profileTab === 'attributes'}
      <section class="hs-profile-panel hs-profile-ratings" aria-label="Attribute ratings">
        <header class="hs-profile-panel-head">
          <div>
            <h3 class="hs-profile-panel-title text-[var(--hs-ink)] font-display font-extrabold uppercase">Full skill set</h3>
          </div>
          <span class="hs-profile-panel-meta">0–100 scale</span>
        </header>

        <div class="hs-profile-rating-cols">
          {#each ratingColumns as column, columnIndex (columnIndex)}
            <div class="hs-profile-rating-col">
              {#each column as group (group.key)}
                <div class="hs-profile-rating-group">
                  <div class="hs-profile-group-head flex items-baseline justify-between gap-2">
                    <h4>{group.label}</h4>
                    <span class="text-[var(--hs-muted)] font-mono hs-type-micro">{group.average}</span>
                  </div>
                  <ul class="hs-profile-rating-list">
                    {#each group.rows as row (row.key)}
                      <li class="hs-profile-rating-row">
                        <span class="text-[var(--hs-muted)] hs-type-label truncate">{row.label}</span>
                        <span class="hs-profile-rating-track" role="img" aria-label={`${row.label} ${row.value} out of 100`}>
                          <i style:width={`${row.value}%`} style:background={ratingBarGradient(row.value)}></i>
                        </span>
                        <strong class="hs-profile-rating-value text-[var(--hs-ink)] font-mono hs-type-label tabular-nums"
                          >{row.value}</strong
                        >
                      </li>
                    {/each}
                  </ul>
                </div>
              {/each}
            </div>
          {/each}
        </div>
      </section>
    {/if}
  </div>

  {#if boxGame !== null}
    {@const activeBox = boxGame}
    <DialogShell
      open={true}
      onOpenChange={(open) => {
        if (!open) boxGame = null;
      }}
      layout="sheet"
      grabHandle
      size="xl"
      zLayer="top"
      contentClass="hs-dialog hs-theme"
      overlayClass="hs-dialog-overlay"
      closeLabel="Close box score"
    >
      {#snippet header()}
        <div>
          <p class="m-0 text-xs font-semibold text-[var(--hs-muted)]">{activeBox.label}</p>
          <h3 class="m-0 font-display text-xl leading-tight font-extrabold uppercase sm:text-2xl">
            {teamOf(teamById, activeBox.game.awayTeamId).displayName} @ {teamOf(teamById, activeBox.game.homeTeamId).displayName}
          </h3>
        </div>
      {/snippet}
      <FranchiseUniverseBoxScore
        awayTeam={teamOf(teamById, activeBox.game.awayTeamId)}
        homeTeam={teamOf(teamById, activeBox.game.homeTeamId)}
        awayPoints={activeBox.game.awayPoints}
        homePoints={activeBox.game.homePoints}
        overtimePeriods={activeBox.game.overtimePeriods}
        userTeamId={run.userTeamId}
        seasonKey={run.seasonKey}
        gameLabel={activeBox.label}
        boxScore={activeBox.game.boxScore ?? null}
      />
    </DialogShell>
  {/if}
</section>
