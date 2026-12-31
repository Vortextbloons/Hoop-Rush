<script lang="ts">
  import type {
    HotSeatGameSummary,
    HotSeatPlayer,
    HotSeatState,
    HotSeatTeam,
  } from '@hoop-rush/data-contracts';
  import {
    PROMISE_OPPORTUNITY_GAMES,
    buildHotSeatDevelopmentStats,
    buildHotSeatLeagueImpact,
    evaluateHotSeatMorale,
    hotSeatRegularStatsRows,
    hotSeatRotationProjection,
  } from '@hoop-rush/engine';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import DialogShell from '#lib/components/DialogShell.svelte';
  import Disclosure from '#lib/components/ui/Disclosure.svelte';
  import Tabs from '#lib/components/ui/Tabs.svelte';
  import { ratingBarColor } from '#lib/components/basketball/player-hero.ts';
  import { formatPositions } from '#lib/player-positions.js';
  import { formatImpact } from '#lib/player-impact.js';
  import RatingRing from '#lib/components/basketball/RatingRing.svelte';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import { perGameOf, seasonLineOf } from './hot-seat-league.ts';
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
    previousSeasonKeyOf,
    type PlayerProfileRecentGame,
  } from './hot-seat-player-profile.ts';
  import { playerProfileCareerChartsOf } from './hot-seat-profile-charts.ts';
  import type {
    PlayerProfileCareerChart,
    PlayerProfileChartKey,
  } from './hot-seat-profile-charts.ts';
  import HotSeatProfileLineChart from './HotSeatProfileLineChart.svelte';
  import HotSeatBoxScore from './HotSeatBoxScore.svelte';
  import {
    moodDotColor,
    moraleTone,
    roleExpectationLabel,
    teamColorsOf,
    teamIdentityOf,
  } from './hot-seat-presentation.js';
  import { playerNameParts } from './hot-seat-roster-presenter.js';
  import { playerFlavorForState } from './hot-seat-flavor.js';

  let {
    run,
    player,
    patienceValue = null,
    starter = null,
    projectedMinutes = null,
    tierLabel = null,
    tierHighlight = false,
  }: {
    run: HotSeatState;
    player: HotSeatPlayer;
    /** Live patience-board value when known; falls back to the player's own read on your team. */
    patienceValue?: number | null;
    starter?: boolean | null;
    projectedMinutes?: number | null;
    tierLabel?: string | null;
    tierHighlight?: boolean;
  } = $props();

  const scenarioId = $derived(run.header.scenarioId);
  const team = $derived(run.teams.find((entry) => entry.teamId === player.teamId) ?? null);
  const teamAbbreviation = $derived(team?.abbreviation ?? player.teamId.slice(0, 3).toUpperCase());
  const teamName = $derived(team?.displayName ?? player.teamId);
  const teamIdentity = $derived(team !== null ? teamIdentityOf(team) : null);
  const colors = $derived(teamColorsOf(player.teamId));
  const name = $derived(playerNameParts(player.displayName));
  const isUserPlayer = $derived(player.teamId === run.userTeamId);
  const projectionEntry = $derived.by(() => {
    if (!isUserPlayer) return null;
    return (
      hotSeatRotationProjection(run).players.find((entry) => entry.playerId === player.playerId) ??
      null
    );
  });
  const resolvedStarter = $derived(starter ?? projectionEntry?.starter ?? null);
  const resolvedProjectedMinutes = $derived(
    projectedMinutes ?? projectionEntry?.projectedMinutes ?? null,
  );
  const developmentFocus = $derived(run.coaching.developmentPlayerId === player.playerId);
  const resolvedPatience = $derived(isUserPlayer ? (patienceValue ?? player.starPatience) : null);
  const moraleAssessment = $derived(
    evaluateHotSeatMorale(run, player.teamId).players.find(
      (entry) => entry.playerId === player.playerId,
    ) ?? null,
  );
  const displayMorale = $derived(player.persistedMood ?? moraleAssessment?.morale ?? 0);
  const demandStageLine = $derived.by(() => {
    switch (player.demandStage) {
      case 'formal-demand':
        return 'Formal trade demand — his patience sits in the market band.';
      case 'press-leak':
        return 'Press leak — the frustration is going public.';
      case 'role-pushback':
        return 'Pushing back on his role and minutes.';
      case 'grumbling':
        return 'Grumbling — the mood is sliding.';
      default:
        return null;
    }
  });
  const healthEntry = $derived(run.season.health[player.teamId]?.players[player.playerId] ?? null);
  const injuryGamesRemaining = $derived(healthEntry?.injuryGamesRemaining ?? 0);
  const injurySeverity = $derived(healthEntry?.injurySeverity ?? null);
  const overall = $derived(Math.round(player.summaryRatings.overallRating));
  const tags = $derived(
    playerProfileTagsOf(player, { starter: resolvedStarter, injuryGamesRemaining, injurySeverity }),
  );
  const vitals = $derived(playerProfileVitalsOf(player));
  const perGame = $derived(perGameOf(seasonLineOf(run.season.playerStats, player.playerId)));
  const ratingGroups = $derived(playerProfileRatingGroupsOf(player));
  const ratingColumns = $derived([
    ratingGroups.filter((group) => group.key === 'scoring' || group.key === 'defense'),
    ratingGroups.filter(
      (group) =>
        group.key === 'playmaking' || group.key === 'rebounding' || group.key === 'athleticism',
    ),
  ]);
  const leagueImpact = $derived(buildHotSeatLeagueImpact(run));
  const impactRow = $derived(
    leagueImpact.rows.find((row) => row.player.playerId === player.playerId) ?? null,
  );
  const currentStatsSnapshot = $derived(
    buildHotSeatDevelopmentStats(
      seasonLineOf(hotSeatRegularStatsRows(run), player.playerId),
      impactRow,
    ),
  );
  const priorSeasonStats = $derived.by(() => {
    type DevelopmentStatsSnapshot = NonNullable<ReturnType<typeof buildHotSeatDevelopmentStats>>;
    const empty = new Map<string, DevelopmentStatsSnapshot>();
    const priorKey = previousSeasonKeyOf(run.seasonKey);
    if (priorKey === null) return empty;
    const priorLine =
      run.season.priorRegularStats?.find((row) => row.playerId === player.playerId) ?? null;
    const snapshot = buildHotSeatDevelopmentStats(priorLine, null);
    return snapshot === null ? empty : new Map([[priorKey, snapshot]]);
  });
  const development = $derived(
    playerProfileDevelopmentOf(player, run.seasonKey, currentStatsSnapshot, priorSeasonStats),
  );
  const developmentRows = $derived(development.rows);
  const lastDevelopmentDelta = $derived(developmentRows.at(-1)?.overallDelta ?? null);
  const careerCharts = $derived(playerProfileCareerChartsOf(development));
  const overallChart = $derived(careerCharts.find((chart) => chart.key === 'overall') ?? null);
  const production = $derived(playerProfileProductionOf(perGame));
  const impact = $derived(impactRow === null ? null : playerProfileImpactOf(impactRow));
  const contract = $derived(playerProfileContractOf(player, scenarioId));
  const outlook = $derived(playerProfileOutlookOf(player));
  const resolvedTierLabel = $derived(
    tierLabel ?? (resolvedStarter === null ? null : resolvedStarter ? 'Starter' : 'Reserve'),
  );
  const resolvedTierHighlight = $derived(tierHighlight || resolvedStarter === true);
  const flavor = $derived.by(() =>
    playerFlavorForState(
      run,
      player,
      projectionEntry === null
        ? new Map()
        : new Map([
            [
              player.playerId,
              {
                starter: projectionEntry.starter,
                projectedMinutes: projectionEntry.projectedMinutes,
              },
            ],
          ]),
    ),
  );
  const showSummary = $derived(!flavor.summary.startsWith('No standout'));
  type ProfileTab = 'overview' | 'development' | 'attributes';
  type DevelopmentView = 'overview' | PlayerProfileChartKey;
  interface DevelopmentOverviewTile {
    readonly key: 'two-way' | 'impact' | 'scoring' | 'shooting';
    readonly label: string;
    readonly value: string;
    readonly detail: string;
    readonly tone: 'positive' | 'negative' | 'neutral';
    readonly cta: string;
  }
  const DEVELOPMENT_VIEW_OPTIONS: readonly {
    readonly value: DevelopmentView;
    readonly label: string;
  }[] = [
    { value: 'overview', label: 'Overview' },
    { value: 'impact', label: 'Impact' },
    { value: 'scoring', label: 'Scoring' },
    { value: 'shooting', label: 'Shooting' },
    { value: 'playmaking', label: 'Playmaking' },
    { value: 'two-way', label: 'Two-way' },
  ];
  let profileTab = $state<ProfileTab>('overview');
  let developmentView = $state<DevelopmentView>('overview');

  function seriesTrendOf(chart: PlayerProfileCareerChart | undefined, seriesKey: string) {
    if (chart === undefined) return null;
    const series = chart.series.find((entry) => entry.key === seriesKey) ?? chart.series[0];
    if (series === undefined) return null;
    const valid = series.points.filter((point) => point.value !== null);
    const first = valid[0];
    const latest = valid.at(-1);
    if (first === undefined || latest === undefined) return null;
    const delta =
      first !== latest && first.value !== null && latest.value !== null
        ? latest.value - first.value
        : null;
    return { latest, delta, first };
  }

  function signedDeltaText(value: number, decimals: number, suffix = ''): string {
    const sign = value > 0 ? '+' : value < 0 ? '−' : '±';
    return `${sign}${Math.abs(value).toFixed(decimals)}${suffix}`;
  }

  function trendTone(
    delta: number | null,
    neutralBand = 0.05,
  ): 'positive' | 'negative' | 'neutral' {
    if (delta === null) return 'neutral';
    if (delta > neutralBand) return 'positive';
    if (delta < -neutralBand) return 'negative';
    return 'neutral';
  }

  function selectDevelopmentView(next: DevelopmentView): void {
    if (developmentView === next) return;
    developmentView = next;
    const tabs = document.getElementById('hs-profile-dev-tabs');
    const scroller = tabs?.closest('.ui-dialog-center');
    if (tabs === null || tabs === undefined || scroller === null || scroller === undefined) return;
    const reduce =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    tabs.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
  }

  const detailChart = $derived(
    developmentView === 'overview'
      ? null
      : (careerCharts.find((chart) => chart.key === developmentView) ?? null),
  );

  const overviewTiles = $derived.by((): readonly DevelopmentOverviewTile[] => {
    const impactTrend = seriesTrendOf(
      careerCharts.find((chart) => chart.key === 'impact'),
      'impact',
    );
    const scoringTrend = seriesTrendOf(
      careerCharts.find((chart) => chart.key === 'scoring'),
      'points',
    );
    const shootingTrend = seriesTrendOf(
      careerCharts.find((chart) => chart.key === 'shooting'),
      'true-shooting',
    );
    const latestRow = developmentRows.at(-1);
    const overallTone = trendTone(development.totalDelta, 0);
    const impactTone = trendTone(impactTrend?.delta ?? null);
    const scoringTone = trendTone(scoringTrend?.delta ?? null);
    const shootingTone = trendTone(shootingTrend?.delta ?? null);
    return [
      {
        key: 'two-way',
        label: 'Overall',
        value: latestRow === undefined ? '—' : String(latestRow.overall),
        detail:
          development.totalDelta !== null && development.firstSeasonKey !== null
            ? `${playerProfileDeltaLabel(development.totalDelta)} since ${development.firstSeasonKey}`
            : 'Baseline season',
        tone: overallTone,
        cta: 'Two-way split',
      },
      {
        key: 'impact',
        label: 'Impact',
        value: impactTrend?.latest.display ?? '—',
        detail:
          impactTrend === null
            ? 'No lineup sample yet'
            : impactTrend.delta !== null
              ? `${formatImpact(impactTrend.delta)} since ${impactTrend.first.seasonKey}`
              : `Tracked from ${impactTrend.latest.seasonKey}`,
        tone: impactTone,
        cta: 'Open impact chart',
      },
      {
        key: 'scoring',
        label: 'Scoring',
        value: scoringTrend?.latest.display ?? '—',
        detail:
          scoringTrend === null
            ? 'No scoring data yet'
            : scoringTrend.delta !== null
              ? `PPG · ${signedDeltaText(scoringTrend.delta, 1)} since ${scoringTrend.first.seasonKey}`
              : `PPG · tracked from ${scoringTrend.latest.seasonKey}`,
        tone: scoringTone,
        cta: 'Open scoring chart',
      },
      {
        key: 'shooting',
        label: 'Shooting',
        value: shootingTrend?.latest.display ?? '—',
        detail:
          shootingTrend === null
            ? 'No shooting data yet'
            : shootingTrend.delta !== null
              ? `TS% · ${signedDeltaText(shootingTrend.delta, 1, ' pts')} since ${shootingTrend.first.seasonKey}`
              : `TS% · tracked from ${shootingTrend.latest.seasonKey}`,
        tone: shootingTone,
        cta: 'Open shooting chart',
      },
    ];
  });

  const recentGames = $derived(
    playerProfileRecentGamesOf(run.season.games, run.teams, player.playerId),
  );
  const mentorName = $derived(
    run.players.find(
      (entry) =>
        entry.teamId === player.teamId &&
        entry.playerId !== player.playerId &&
        entry.age >= 30 &&
        entry.summaryRatings.overallRating >= 80,
    )?.displayName ?? null,
  );
  const teamById = $derived(new Map(run.teams.map((entry) => [entry.teamId, entry])));

  function teamOf(teamId: string): HotSeatTeam {
    return (
      teamById.get(teamId as never) ?? {
        teamId: teamId as HotSeatTeam['teamId'],
        displayName: teamId,
        abbreviation: teamId.slice(0, 3).toUpperCase(),
        conference: 'west',
        gmPersonality: 'balanced',
      }
    );
  }

  let boxGame = $state<{ readonly game: HotSeatGameSummary; readonly label: string } | null>(null);

  function openRecentGame(row: PlayerProfileRecentGame): void {
    boxGame = { game: row.game, label: `${row.label} · ${row.opponentAbbreviation}` };
  }

  const patienceTone = $derived(
    resolvedPatience === null
      ? 'default'
      : resolvedPatience >= 65
        ? 'positive'
        : resolvedPatience >= 45
          ? 'warning'
          : 'negative',
  );
</script>

<section
  class="hs-profile"
  aria-label={`${player.displayName} profile`}
  style={`--team-primary:${colors.primary};--team-secondary:${colors.secondary}`}
>
  <header class="hs-profile-hero">
    <div class="hs-profile-portrait">
      <span class="hs-profile-watermark" aria-hidden="true">{teamAbbreviation}</span>
      <span class="hs-profile-grid" aria-hidden="true"></span>
      <span class="hs-profile-cutout">
        <PlayerPortrait
          playerId={player.playerId}
          displayName={player.displayName}
          variant="cutout"
          frame="hero"
          eager
        />
      </span>
      {#if resolvedTierLabel !== null}
        <span class="hs-profile-role" data-highlight={resolvedTierHighlight ? 'true' : undefined}>
          {resolvedTierLabel}
        </span>
      {/if}
    </div>

    <div class="hs-profile-id">
      <div class="hs-profile-teamline">
        {#if teamIdentity !== null}
          <span class="hs-profile-team-logo">
            <TeamLogo team={teamIdentity} seasonKey={run.seasonKey} size="sm" eager />
          </span>
        {/if}
        <span class="hs-profile-team-name">{teamName}</span>
        <span class="hs-profile-team-sep" aria-hidden="true">·</span>
        <span>{formatPositions(player.positions.playable)}</span>
      </div>

      <p class="hs-profile-archetype">
        {flavor.archetype}{#if flavor.optionTell !== null}
          <span class="hs-profile-archetype-sep" aria-hidden="true">·</span>
          {flavor.optionTell}
        {/if}
      </p>

      <h2 class="hs-profile-name">
        {#if name.firstName !== ''}
          <span class="hs-profile-first">{name.firstName}</span>
        {/if}
        <span class="hs-profile-surname">{name.lastName}</span>
        {#if player.nickname}
          <span class="hs-profile-nickname">“{player.nickname}”</span>
        {/if}
      </h2>
      {#if player.hometown}
        <p class="hs-profile-hometown">
          {player.hometown}{#if player.country}
            · {player.country}{/if}
        </p>
      {/if}

      {#if showSummary}
        <p class="hs-profile-summary">{flavor.summary}</p>
      {/if}

      <div class="hs-profile-tags">
        {#if developmentFocus}
          <span class="hs-profile-tag" data-tone="gold">Development focus</span>
        {/if}
        {#each tags as tag (tag.label)}
          <span class="hs-profile-tag" data-tone={tag.tone ?? 'neutral'}>{tag.label}</span>
        {/each}
        {#each flavor.chips as chip (chip.label)}
          <span class="hs-profile-tag" data-tone={chip.tone}>{chip.label}</span>
        {/each}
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
          class="hs-profile-dev-chip"
          data-negative={lastDevelopmentDelta < 0 ? 'true' : undefined}
          title="Overall change from last offseason's development"
        >
          {playerProfileDeltaLabel(lastDevelopmentDelta)} last offseason
        </p>
      {/if}
      <div class="hs-profile-contract-mini" aria-label="Contract summary">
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
            <span class="hs-profile-schedule-label">Salary by year</span>
            {#each contract.schedule as chip (chip.key)}
              <span
                class="hs-profile-schedule-chip"
                data-current={chip.isCurrent ? 'true' : undefined}
              >
                <span class="hs-profile-schedule-year">{chip.label}</span>
                {chip.value}
              </span>
            {/each}
            {#if contract.raiseLabel !== null}
              <span class="hs-profile-schedule-chip" data-raise="true">{contract.raiseLabel}</span>
            {/if}
          </div>
        {/if}
      </div>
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
        { value: 'development' as const, label: 'Development' },
        { value: 'attributes' as const, label: 'Attributes' },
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

  <div class="hs-profile-body">
    {#if profileTab === 'overview'}
      <section class="hs-profile-panel hs-profile-production" aria-label="Season production">
        <header class="hs-profile-panel-head">
          <div>
            <p class="hs-kicker">Season production</p>
            <h3 class="hs-profile-panel-title">Per-game output</h3>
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
                <span class="hs-profile-shooting-label">{split.label}</span>
                <span
                  class="hs-profile-shooting-track"
                  role="img"
                  aria-label={`${split.name} ${split.value}`}
                >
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
              <div class="hs-profile-impact-head">
                <span>Impact <em>all-in-one · per 100 poss</em></span>
                <strong data-tone={impact.tone}>{impact.value}</strong>
              </div>
              <span class="hs-profile-impact-track" aria-hidden="true">
                <b></b>
                <i
                  data-tone={impact.tone}
                  style:left={`${impact.barLeft}%`}
                  style:width={`${impact.barWidth}%`}
                ></i>
              </span>
              <div class="hs-profile-impact-meta">
                <span>OFF <strong data-tone={impact.tone}>{impact.offense}</strong></span>
                <span>DEF <strong>{impact.defense}</strong></span>
                <span>{impact.detail}</span>
              </div>
            </div>
          {/if}

          {#if recentGames.length > 0}
            <Disclosure
              summary="Recent games"
              meta={`Last ${String(recentGames.length)}`}
              class="hs-profile-recent-disclosure"
            >
              <ul class="hs-profile-recent" aria-label="Recent games">
                {#each recentGames as game (game.key)}
                  <li>
                    <button
                      type="button"
                      class="hs-profile-recent-row"
                      aria-label={`${game.label} vs ${game.opponentAbbreviation}, ${game.won ? 'win' : 'loss'} ${game.scoreLabel}. Open box score`}
                      onclick={() => openRecentGame(game)}
                    >
                      <span
                        class="hs-profile-recent-wl"
                        data-won={game.won ? 'true' : 'false'}
                        aria-hidden="true"
                      >
                        {game.won ? 'W' : 'L'}
                      </span>
                      <span class="hs-profile-recent-main">
                        <strong>{game.label} · {game.opponentAbbreviation}</strong>
                        <span>{game.scoreLabel}</span>
                      </span>
                      <span class="hs-profile-recent-line">
                        {game.points} PTS · {game.rebounds} REB · {game.assists} AST · {game.minutes}
                        MIN
                      </span>
                    </button>
                  </li>
                {/each}
              </ul>
            </Disclosure>
          {/if}
        {:else}
          <div class="hs-profile-prod-empty">
            <strong>No games played yet</strong>
            <p>Season averages appear after tip-off.</p>
          </div>
        {/if}
      </section>

      <section class="hs-profile-panel hs-profile-outlook" aria-label="Career outlook">
        <header class="hs-profile-panel-head">
          <div>
            <p class="hs-kicker">Career outlook</p>
            <h3 class="hs-profile-panel-title">Development &amp; ceiling</h3>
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
          <div class="hs-profile-potential-head">
            <span>Overall → Potential</span>
            <strong>{outlook.overall} <i aria-hidden="true">→</i> {outlook.potential}</strong>
          </div>
          <span
            class="hs-profile-potential-track"
            role="img"
            aria-label={`Overall ${outlook.overall}, potential ${outlook.potential}`}
          >
            <i
              style:width={`${outlook.overall}%`}
              style:background-size={`${outlook.overall > 0 ? (10000 / outlook.overall).toFixed(1) : 100}% 100%`}
            ></i>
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
            <div class="hs-profile-patience-head">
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
            <div class="hs-profile-patience-head">
              <span>Morale · {roleExpectationLabel(moraleAssessment.expectedRole)}</span>
              <strong data-tone={moraleTone(displayMorale)}>
                {displayMorale}
              </strong>
            </div>
            <span class="hs-profile-patience-track">
              <i
                style:width={`${Math.min(100, Math.max(0, displayMorale))}%`}
                style:background={moodDotColor(displayMorale)}
              ></i>
            </span>
            <p class="hs-profile-morale-line">
              {Math.round(moraleAssessment.actualMinutes)} min{#if moraleAssessment.minutesSource === 'projected'}
                (projected){/if} vs {Math.round(moraleAssessment.expectedMinutes)} expected · Team chem
              {moraleAssessment.teammateChemistry} · Coach chem {moraleAssessment.coachChemistry}
            </p>
            {#if moraleAssessment.actualMinutes < moraleAssessment.expectedMinutes - 2}
              <p class="hs-profile-morale-line" data-tone="warning">
                Minutes short: {Math.round(moraleAssessment.actualMinutes)} vs {Math.round(
                  moraleAssessment.expectedMinutes,
                )} expected ({roleExpectationLabel(moraleAssessment.expectedRole).toLowerCase()}).
              </p>
            {:else if moraleAssessment.actualMinutes >= moraleAssessment.expectedMinutes - 1}
              <p class="hs-profile-morale-line" data-tone="positive">
                Role and minutes match expectations.
              </p>
            {/if}
            {#if moraleAssessment.reasons.length > 0}
              <p class="hs-profile-morale-line">{moraleAssessment.reasons.join(' ')}</p>
            {/if}
            {#if moraleAssessment.promiseStatus === 'kept'}
              <p class="hs-profile-morale-line" data-tone="positive">
                Promise kept: {roleExpectationLabel(
                  moraleAssessment.promise?.role ?? moraleAssessment.expectedRole,
                )}{moraleAssessment.promisedMinutes !== null
                  ? ` · ${Math.round(moraleAssessment.promisedMinutes)} min`
                  : ''}
              </p>
            {:else if moraleAssessment.promiseStatus === 'pending'}
              <p class="hs-profile-morale-line" data-tone="warning">
                Promise pending: {moraleAssessment.opportunityGames}/{PROMISE_OPPORTUNITY_GAMES} opportunity
                games — no verdict until he has had a real chance to play.
              </p>
            {:else if moraleAssessment.brokenPromise}
              <p class="hs-profile-morale-line" data-tone="negative">
                Broken promise: expected {roleExpectationLabel(
                  moraleAssessment.promise?.role ?? moraleAssessment.expectedRole,
                )}{moraleAssessment.promisedMinutes !== null
                  ? ` · ${Math.round(moraleAssessment.promisedMinutes)} min`
                  : ''}, getting {Math.round(moraleAssessment.actualMinutes)}.
              </p>
            {/if}
            {#if demandStageLine !== null}
              <p class="hs-profile-morale-line" data-tone="negative">{demandStageLine}</p>
            {/if}
            {#if moraleAssessment.publicDemand}
              <p class="hs-profile-morale-line" data-tone="negative">
                Public demand — wants a {roleExpectationLabel(
                  moraleAssessment.preferredRole,
                ).toLowerCase()} role{#if moraleAssessment.demandDestinationTeamName !== null}
                  out; {moraleAssessment.demandDestinationTeamName} is the rumored fit{/if}.
              </p>
            {/if}
            {#if moraleAssessment.developmentTension}
              <p class="hs-profile-morale-line" data-tone="warning">
                Development focus without development minutes — tension in the room.
              </p>
            {/if}
          </div>
        {/if}
      </section>
    {/if}

    {#if profileTab === 'development'}
      {#if developmentView === 'overview'}
        <section class="hs-profile-panel hs-profile-development" aria-label="Development overview">
          <header class="hs-profile-panel-head">
            <div>
              <p class="hs-kicker">Development history</p>
              <h3 class="hs-profile-panel-title">Career overview</h3>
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
            <HotSeatProfileLineChart chart={overallChart} hero />
          {/if}

          <div class="hs-profile-dev-tiles" aria-label="Career snapshot">
            {#each overviewTiles as tile (tile.key)}
              <button
                type="button"
                class="hs-profile-dev-tile"
                data-tone={tile.tone}
                aria-label={`${tile.label}: ${tile.value}. ${tile.detail}. ${tile.cta}`}
                onclick={() => selectDevelopmentView(tile.key)}
              >
                <span class="hs-profile-dev-tile-label">{tile.label}</span>
                <span class="hs-profile-dev-tile-go" aria-hidden="true">›</span>
                <strong class="hs-profile-dev-tile-value">{tile.value}</strong>
                <span class="hs-profile-dev-tile-detail">{tile.detail}</span>
              </button>
            {/each}
          </div>

          <aside class="hs-profile-dev-factors" aria-label="Development drivers">
            <div class="hs-profile-dev-factors-head">
              <p class="hs-kicker">Development drivers</p>
              <h4 class="hs-profile-dev-factors-title">What shapes growth</h4>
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

            <ul class="hs-profile-dev-list">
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
                      <i
                        style:width={`${row.overall}%`}
                        style:background={ratingBarColor(row.overall)}
                      ></i>
                    </span>
                    <strong>{row.overall}</strong>
                    <span class="hs-profile-dev-ovr-label">OVR</span>
                  </span>
                  <span
                    class="hs-profile-dev-delta"
                    data-delta={row.overallDelta === null
                      ? 'none'
                      : row.overallDelta > 0
                        ? 'up'
                        : row.overallDelta < 0
                          ? 'down'
                          : 'flat'}
                  >
                    {playerProfileDeltaLabel(row.overallDelta)}
                  </span>
                  <span class="hs-profile-dev-splits">
                    OFF <strong>{row.offense}</strong> · DEF <strong>{row.defense}</strong> · POT
                    <strong>{row.potentialOverall}</strong>
                  </span>
                  {#if row.isCurrent}
                    <span class="hs-profile-dev-now">Now</span>
                  {/if}
                </li>
              {/each}
            </ul>

            {#if developmentRows.length === 1}
              <p class="hs-profile-dev-note">
                Development is tracked from this save onward — after the next offseason, this
                timeline shows exactly what training, minutes, and aging did to his overall and
                production.
              </p>
            {/if}
          </div>
        </section>
      {:else}
        {#if detailChart !== null}
          {@const chart = detailChart}
          <section class="hs-profile-dev-detail" aria-label={`${chart.title} detail`}>
            <HotSeatProfileLineChart {chart} hero />

            <div class="hs-profile-dev-detail-card">
              <p class="hs-profile-dev-detail-copy">{chart.description}</p>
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
                            <span class="hs-profile-dev-table-now">Now</span>
                          {/if}
                        </th>
                        <td>{row === null ? '—' : row.age}</td>
                        <td>{row === null ? '—' : row.overall}</td>
                        {#each chart.series as series (series.key)}
                          {@const seriesPoint = series.points[index]}
                          <td
                            data-empty={seriesPoint === undefined || seriesPoint.value === null
                              ? 'true'
                              : undefined}
                          >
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
    {/if}

    {#if profileTab === 'attributes'}
      <section class="hs-profile-panel hs-profile-ratings" aria-label="Attribute ratings">
        <header class="hs-profile-panel-head">
          <div>
            <p class="hs-kicker">Attribute ratings</p>
            <h3 class="hs-profile-panel-title">Full skill set</h3>
          </div>
          <span class="hs-profile-panel-meta">0–100 scale</span>
        </header>

        <div class="hs-profile-rating-cols">
          {#each ratingColumns as column, columnIndex (columnIndex)}
            <div class="hs-profile-rating-col">
              {#each column as group (group.key)}
                <div class="hs-profile-rating-group">
                  <div class="hs-profile-group-head">
                    <h4>{group.label}</h4>
                    <span class="hs-profile-group-avg">{group.average}</span>
                  </div>
                  <ul class="hs-profile-rating-list">
                    {#each group.rows as row (row.key)}
                      <li class="hs-profile-rating-row">
                        <span class="hs-profile-rating-label">{row.label}</span>
                        <span
                          class="hs-profile-rating-track"
                          role="img"
                          aria-label={`${row.label} ${row.value} out of 100`}
                        >
                          <i
                            style:width={`${row.value}%`}
                            style:background={ratingBarColor(row.value)}
                          ></i>
                        </span>
                        <strong class="hs-profile-rating-value">{row.value}</strong>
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
      layout="center"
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
            {teamOf(activeBox.game.awayTeamId).displayName} @ {teamOf(activeBox.game.homeTeamId)
              .displayName}
          </h3>
        </div>
      {/snippet}
      <HotSeatBoxScore
        awayTeam={teamOf(activeBox.game.awayTeamId)}
        homeTeam={teamOf(activeBox.game.homeTeamId)}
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

<style>
  .hs-profile {
    display: grid;
    min-width: 0;
    color: var(--hs-ink);
    font-family: var(--hs-font-body);
    background: #090c11;
  }
  .hs-profile-hero {
    position: relative;
    display: grid;
    grid-template-columns: minmax(12.5rem, 15.5rem) minmax(0, 1fr) auto;
    align-items: stretch;
    gap: 1.1rem 1.5rem;
    padding: 1.5rem 1.75rem;
    overflow: hidden;
    border-bottom: 1px solid var(--hs-line);
    background:
      radial-gradient(
        70% 130% at 4% 0%,
        color-mix(in oklab, var(--team-primary) 38%, transparent) 0%,
        transparent 62%
      ),
      radial-gradient(
        52% 115% at 96% 6%,
        color-mix(in oklab, var(--team-secondary) 22%, transparent) 0%,
        transparent 60%
      ),
      linear-gradient(180deg, #161b25 0%, #0d1016 100%);
  }
  .hs-profile-hero::before {
    content: '';
    position: absolute;
    inset: 0 0 auto 0;
    height: 3px;
    background: linear-gradient(90deg, var(--team-primary), var(--team-secondary));
  }
  .hs-profile-portrait {
    position: relative;
    display: flex;
    align-items: flex-end;
    justify-content: center;
    min-height: 17rem;
    overflow: hidden;
    border: 1px solid rgb(243 241 235 / 0.14);
    border-bottom: 3px solid var(--team-primary);
    border-radius: 0.4rem;
    background:
      linear-gradient(155deg, rgb(255 255 255 / 0.07), transparent 42%),
      radial-gradient(
        88% 74% at 50% 96%,
        color-mix(in oklab, var(--team-primary) 42%, #1d2330),
        transparent 76%
      ),
      #0d1118;
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.08),
      0 18px 34px -22px rgb(0 0 0 / 0.9);
  }
  .hs-profile-watermark {
    position: absolute;
    top: 0.25rem;
    right: 0.1rem;
    left: 0;
    overflow: hidden;
    color: rgb(243 241 235 / 0.08);
    font-family: var(--hs-font-display);
    font-size: clamp(3.4rem, 6vw, 5.2rem);
    font-weight: 800;
    letter-spacing: -0.03em;
    line-height: 0.9;
    text-align: center;
    user-select: none;
  }
  .hs-profile-grid {
    position: absolute;
    inset: 0;
    background-image:
      linear-gradient(rgb(243 241 235 / 0.04) 1px, transparent 1px),
      linear-gradient(90deg, rgb(243 241 235 / 0.04) 1px, transparent 1px);
    background-size: 1.45rem 1.45rem;
    mask-image: linear-gradient(180deg, rgb(0 0 0 / 0.85), transparent 82%);
    pointer-events: none;
  }
  .hs-profile-cutout {
    position: relative;
    z-index: 1;
    display: flex;
    width: 100%;
    height: 16.4rem;
    align-items: flex-end;
    justify-content: center;
    padding-bottom: 0.3rem;
  }
  .hs-profile-cutout :global(.hs-portrait) {
    width: 100%;
    height: 100%;
    max-height: 100%;
  }
  .hs-profile-role {
    position: absolute;
    z-index: 2;
    bottom: 0.45rem;
    left: 0.45rem;
    padding: 0.16rem 0.45rem;
    border: 1px solid rgb(243 241 235 / 0.22);
    border-radius: 0.16rem;
    background: rgb(9 11 15 / 0.84);
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.625rem;
    font-weight: 800;
    letter-spacing: 0.08em;
    line-height: 1.15;
    text-transform: uppercase;
  }
  .hs-profile-role[data-highlight='true'] {
    border-color: var(--hs-select);
    background: var(--hs-select);
    color: var(--hs-select-ink);
  }
  .hs-profile-id {
    display: grid;
    min-width: 0;
    align-content: center;
    gap: 0.42rem;
  }
  .hs-profile-teamline {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem;
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.6875rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }
  .hs-profile-team-logo {
    display: inline-grid;
    place-items: center;
    width: 1.8rem;
    height: 1.8rem;
  }

  .hs-profile-team-logo :global(.team-logo) {
    width: 100%;
    height: 100%;
  }
  .hs-profile-team-name {
    color: var(--hs-ink);
    font-weight: 800;
  }
  .hs-profile-team-sep {
    color: var(--hs-dim);
  }
  .hs-profile-name {
    display: flex;
    min-width: 0;
    flex-direction: column;
    margin: 0;
    font-family: var(--hs-font-display);
    font-weight: 800;
    text-transform: uppercase;
  }
  .hs-profile-first {
    color: color-mix(in oklab, var(--team-primary) 38%, #f3f1eb);
    font-size: clamp(1rem, 1.55vw, 1.3rem);
    font-weight: 700;
    letter-spacing: 0.065em;
    line-height: 1;
  }
  .hs-profile-surname {
    overflow-wrap: anywhere;
    color: var(--hs-ink);
    font-size: clamp(2.8rem, 5.4vw, 4.8rem);
    letter-spacing: -0.022em;
    line-height: 0.84;
    text-shadow: 0 12px 28px rgb(0 0 0 / 0.5);
  }
  .hs-profile-nickname {
    color: color-mix(in oklab, var(--team-primary) 55%, #f3f1eb);
    font-size: clamp(0.85rem, 1.4vw, 1.1rem);
    font-style: italic;
    letter-spacing: 0.02em;
    line-height: 1.2;
    text-transform: none;
  }
  .hs-profile-hometown {
    margin: 0.3rem 0 0;
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.68rem;
    letter-spacing: 0.04em;
  }
  .hs-profile-tags {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.3rem;
  }
  .hs-profile-tag {
    display: inline-flex;
    align-items: center;
    padding: 0.24rem 0.6rem;
    border: 1px solid var(--hs-line);
    border-radius: 0.18rem;
    background: rgb(9 11 15 / 0.55);
    color: var(--hs-muted);
    font-size: 0.78rem;
    font-weight: 700;
    line-height: 1.2;
  }
  .hs-profile-tag[data-tone='lime'] {
    border-color: var(--hs-select);
    background: var(--hs-select);
    color: var(--hs-select-ink);
  }
  .hs-profile-tag[data-tone='red'] {
    border-color: rgb(239 77 77 / 0.45);
    background: rgb(239 77 77 / 0.18);
    color: #fca5a5;
  }
  .hs-profile-tag[data-tone='gold'] {
    border-color: color-mix(in oklab, var(--hs-gold) 60%, transparent);
    background: color-mix(in oklab, var(--hs-gold) 18%, transparent);
    color: var(--hs-gold-bright);
  }
  .hs-profile-tag[data-tone='good'] {
    border-color: rgb(46 201 113 / 0.4);
    background: rgb(46 201 113 / 0.1);
    color: #7ee2a8;
  }
  .hs-profile-tag[data-tone='bad'] {
    border-color: rgb(239 77 77 / 0.4);
    background: rgb(239 77 77 / 0.1);
    color: #fca5a5;
  }
  .hs-profile-archetype {
    margin: 0;
    color: color-mix(in oklab, var(--team-primary) 45%, #f3f1eb);
    font-family: var(--hs-font-mono);
    font-size: 0.72rem;
    font-weight: 800;
    letter-spacing: 0.14em;
    text-transform: uppercase;
  }
  .hs-profile-archetype-sep {
    margin: 0 0.45rem;
    color: var(--hs-dim);
  }
  .hs-profile-summary {
    margin: 0;
    max-width: 46rem;
    color: var(--hs-muted);
    font-size: 1.02rem;
    line-height: 1.55;
  }
  .hs-profile-contract-tells {
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem;
  }
  .hs-profile-vitals {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem 1.15rem;
    margin: 0;
  }
  .hs-profile-vitals > div {
    display: inline-flex;
    align-items: baseline;
    gap: 0.32rem;
  }
  .hs-profile-vitals dt {
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.74rem;
    font-weight: 700;
    letter-spacing: 0.08em;
  }
  .hs-profile-vitals dd {
    margin: 0;
    color: var(--hs-ink);
    font-family: var(--hs-font-mono);
    font-size: 1.02rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
  }
  .hs-profile-rating {
    display: grid;
    align-self: start;
    justify-items: end;
    gap: 0.8rem;
    min-width: 11.5rem;
    padding-top: 1.4rem;
    padding-right: 0.35rem;
    padding-left: 1.4rem;
    border-left: 1px solid var(--hs-line-soft);
  }
  .hs-profile-ovr :global(.hs-ovr-ring[data-size='lg']) {
    width: 9.5rem;
    height: 9.5rem;
    padding: 0.5rem;
  }
  .hs-profile-ovr :global(.hs-ovr-ring[data-size='lg'] strong) {
    font-size: 3.6rem;
  }
  /* Contract details fill the rating column's empty space under the
     OVR ring — stacked label/value rows, no added page height. */
  .hs-profile-contract-mini {
    display: grid;
    gap: 0.5rem;
    width: 100%;
    margin-top: 0.55rem;
    padding-top: 0.75rem;
    border-top: 1px solid var(--hs-line-soft);
  }
  .hs-profile-contract-mini .hs-profile-facts {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 0.35rem;
  }
  .hs-profile-contract-mini .hs-profile-facts > div {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.6rem;
    padding: 0;
    border-bottom: 0;
  }
  .hs-profile-contract-mini .hs-profile-facts dt {
    font-size: 0.72rem;
  }
  .hs-profile-contract-mini .hs-profile-facts dd {
    font-size: 0.9rem;
    text-align: right;
  }
  .hs-profile-contract-mini .hs-profile-schedule {
    margin-top: 0.15rem;
  }
  .hs-profile-contract-mini .hs-profile-schedule-chip {
    padding: 0.18rem 0.55rem;
    font-size: 0.72rem;
  }
  @media (max-width: 720px) {
    .hs-profile-contract-mini {
      grid-column: 1 / -1;
    }
  }
  .hs-profile-body {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.85rem;
    padding: 0.85rem;
  }
  .hs-profile-panel {
    display: grid;
    align-content: start;
    gap: 0.85rem;
    min-width: 0;
    padding: 1rem;
    border: 1px solid var(--hs-line);
    border-radius: var(--hs-radius);
    background: var(--hs-surface-1);
    box-shadow: inset 0 1px 0 rgb(243 241 235 / 0.05);
  }
  .hs-profile-ratings,
  .hs-profile-development {
    grid-column: 1 / -1;
  }
  .hs-profile-development {
    gap: 1rem;
    padding: 1.05rem 1.1rem 1rem;
  }
  .hs-profile .hs-kicker {
    font-size: 0.82rem;
    font-weight: 700;
    letter-spacing: 0.015em;
    color: var(--hs-muted);
  }
  .hs-profile-dev-chip {
    margin: 0;
    padding: 0.3rem 0.58rem;
    border: 1px solid color-mix(in oklab, var(--hs-good) 45%, transparent);
    border-radius: 999px;
    background: rgb(46 201 113 / 0.12);
    color: #7ee2a8;
    font-size: 0.78rem;
    font-weight: 800;
    white-space: nowrap;
  }
  .hs-profile-dev-chip[data-negative='true'] {
    border-color: rgb(239 77 77 / 0.5);
    background: rgb(239 77 77 / 0.12);
    color: #fca5a5;
  }
  .hs-profile-panel-meta[data-tone='negative'] {
    color: #fca5a5;
  }
  .hs-profile-dev-summary {
    padding: 0.24rem 0.62rem;
    border: 1px solid var(--hs-line);
    border-radius: 999px;
    background: rgb(255 255 255 / 0.04);
    color: var(--hs-muted);
    font-size: 0.82rem;
    font-weight: 700;
    white-space: nowrap;
  }
  .hs-profile-dev-summary[data-tone='positive'] {
    border-color: color-mix(in oklab, var(--hs-good) 42%, transparent);
    background: rgb(46 201 113 / 0.12);
    color: #7ee2a8;
  }
  .hs-profile-dev-summary[data-tone='negative'] {
    border-color: rgb(239 77 77 / 0.45);
    background: rgb(239 77 77 / 0.12);
    color: #fca5a5;
  }
  .hs-profile-fact-wide {
    grid-column: 1 / -1;
  }
  .hs-profile-dev-tabs {
    position: sticky;
    top: 2.95rem;
    z-index: 5;
    display: flex;
    align-items: center;
    min-width: 0;
    padding: 0.5rem 0.85rem 0.4rem;
    border-bottom: 1px solid var(--hs-line-soft);
    background: #090c11;
    scroll-margin-top: 2.95rem;
    --ui-tab-height: 2.15rem;
    --ui-control-height-sm: 2.15rem;
    --ui-chip-font-size: 0.84rem;
    --ui-chip-padding-inline: 0.9rem;
    --ui-tab-radius: 0.45rem;
  }
  .hs-profile-dev-tabs :global(.ui-tabs[data-variant='pill']) {
    width: fit-content;
    max-width: 100%;
    padding: 0.24rem;
    border: 1px solid var(--hs-line);
    border-radius: 0.55rem;
    background: rgb(8 10 14 / 0.62);
  }
  .hs-profile-dev-tabs :global(.ui-tabs[data-variant='pill'] .ui-tab[role='tab']) {
    color: var(--hs-muted);
    font-family: var(--hs-font-body);
    font-size: 0.84rem;
    font-weight: 700;
    letter-spacing: 0.01em;
    text-transform: none;
  }
  .hs-profile-dev-tabs
    :global(.ui-tabs[data-variant='pill'] .ui-tab[role='tab'][aria-selected='true']) {
    color: var(--hs-select-ink);
  }
  .hs-profile-dev-factors {
    display: grid;
    gap: 0.65rem;
    min-width: 0;
    padding: 0.85rem 0.95rem 0.9rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: var(--hs-radius-sm);
    background: rgb(8 10 14 / 0.35);
  }
  .hs-profile-dev-factors-head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.25rem 0.75rem;
  }
  .hs-profile-dev-factors-title {
    margin: 0;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.18rem;
    font-weight: 800;
    line-height: 1.05;
    text-transform: uppercase;
  }
  .hs-profile-dev-factor-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(10.5rem, 1fr));
    gap: 0.55rem 0.9rem;
    margin: 0;
  }
  .hs-profile-dev-factor-grid > div {
    display: grid;
    align-content: start;
    gap: 0.1rem;
    min-width: 0;
    padding: 0.1rem 0 0.1rem 0.65rem;
    border-left: 2px solid var(--hs-line);
  }
  .hs-profile-dev-factor-grid dt {
    color: var(--hs-muted);
    font-size: 0.72rem;
    line-height: 1.3;
  }
  .hs-profile-dev-factor-grid dd {
    margin: 0;
    color: var(--hs-ink);
    font-size: 0.9rem;
    font-weight: 600;
    line-height: 1.35;
    overflow-wrap: anywhere;
  }
  .hs-profile-dev-season-log {
    display: grid;
    gap: 0.55rem;
    min-width: 0;
    padding-top: 0.85rem;
    border-top: 1px solid var(--hs-line-soft);
  }
  .hs-profile-dev-tiles {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 0.65rem;
    min-width: 0;
  }
  .hs-profile-dev-tile {
    position: relative;
    display: grid;
    align-content: start;
    gap: 0.18rem;
    min-width: 0;
    padding: 0.68rem 0.78rem 0.62rem;
    border: 1px solid var(--hs-line);
    border-radius: var(--hs-radius-sm);
    background: rgb(8 10 14 / 0.35);
    color: var(--hs-ink);
    text-align: left;
    cursor: pointer;
    transition:
      border-color 150ms ease,
      background-color 150ms ease;
  }
  .hs-profile-dev-tile:hover {
    border-color: color-mix(in oklab, var(--hs-gold) 55%, var(--hs-line));
    background: rgb(14 18 24 / 0.6);
  }
  .hs-profile-dev-tile:focus-visible {
    outline: 2px solid var(--hs-select);
    outline-offset: 2px;
  }
  .hs-profile-dev-tile-label {
    color: var(--hs-muted);
    font-size: 0.7rem;
    font-weight: 700;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }
  .hs-profile-dev-tile-go {
    position: absolute;
    top: 0.48rem;
    right: 0.62rem;
    color: var(--hs-dim);
    font-size: 1.1rem;
    line-height: 1;
  }
  .hs-profile-dev-tile:hover .hs-profile-dev-tile-go {
    color: var(--hs-gold-bright);
  }
  .hs-profile-dev-tile-value {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.78rem;
    font-weight: 800;
    line-height: 0.95;
    font-variant-numeric: tabular-nums;
  }
  .hs-profile-dev-tile-detail {
    color: var(--hs-muted);
    font-size: 0.78rem;
    line-height: 1.3;
    overflow-wrap: anywhere;
  }
  .hs-profile-dev-tile[data-tone='positive'] .hs-profile-dev-tile-detail {
    color: #7ee2a8;
  }
  .hs-profile-dev-tile[data-tone='negative'] .hs-profile-dev-tile-detail {
    color: #fca5a5;
  }
  .hs-profile-dev-detail {
    grid-column: 1 / -1;
    display: grid;
    gap: 1rem;
    min-width: 0;
  }
  .hs-profile-dev-detail-card {
    display: grid;
    gap: 0.85rem;
    min-width: 0;
    padding: 0.95rem 1rem 1rem;
    border: 1px solid var(--hs-line);
    border-radius: var(--hs-radius);
    background: linear-gradient(180deg, rgb(16 20 27 / 0.9) 0%, rgb(8 10 14 / 0.86) 100%);
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.04);
  }
  .hs-profile-dev-detail-copy {
    margin: 0;
    max-width: 72ch;
    color: var(--hs-muted);
    font-size: 0.92rem;
    line-height: 1.55;
  }
  .hs-profile-dev-table-wrap {
    overflow-x: auto;
    border: 1px solid var(--hs-line-soft);
    border-radius: var(--hs-radius-sm);
    background: rgb(8 10 14 / 0.45);
  }
  .hs-profile-dev-table {
    width: 100%;
    min-width: 30rem;
    border-collapse: collapse;
    font-variant-numeric: tabular-nums;
  }
  .hs-profile-dev-table th,
  .hs-profile-dev-table td {
    padding: 0.58rem 0.72rem;
    border-bottom: 1px solid var(--hs-line-soft);
    font-size: 0.9rem;
    line-height: 1.25;
    text-align: right;
    white-space: nowrap;
  }
  .hs-profile-dev-table thead th {
    background: rgb(8 10 14 / 0.6);
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.74rem;
    font-weight: 700;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }
  .hs-profile-dev-table thead th:first-child,
  .hs-profile-dev-table tbody th {
    text-align: left;
  }
  .hs-profile-dev-table tbody th {
    font-weight: 400;
  }
  .hs-profile-dev-table tbody th strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.05rem;
    font-weight: 800;
    letter-spacing: 0.02em;
  }
  .hs-profile-dev-table tbody td {
    color: var(--hs-ink);
    font-family: var(--hs-font-mono);
    font-weight: 600;
  }
  .hs-profile-dev-table tbody td[data-empty='true'] {
    color: var(--hs-dim);
    font-weight: 500;
  }
  .hs-profile-dev-table tbody tr[data-current='true'] {
    background: color-mix(in oklab, var(--team-primary, var(--hs-rim)) 11%, transparent);
  }
  .hs-profile-dev-table tbody tr:last-child th,
  .hs-profile-dev-table tbody tr:last-child td {
    border-bottom: 0;
  }
  .hs-profile-dev-table-now {
    display: inline-block;
    margin-left: 0.4rem;
    padding: 0.08rem 0.34rem;
    border-radius: 0.16rem;
    background: var(--hs-select);
    color: var(--hs-select-ink);
    font-family: var(--hs-font-body);
    font-size: 0.64rem;
    font-weight: 800;
    letter-spacing: 0.04em;
    line-height: 1.3;
    text-transform: uppercase;
    vertical-align: middle;
  }
  .hs-profile-dev-log-head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.25rem 0.85rem;
    padding-top: 0.2rem;
  }
  .hs-profile-dev-log-head h4 {
    margin: 0;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.2rem;
    font-weight: 800;
    letter-spacing: 0.015em;
    line-height: 1;
    text-transform: uppercase;
  }
  .hs-profile-dev-log-head span {
    color: var(--hs-muted);
    font-size: 0.82rem;
  }
  .hs-profile-dev-list {
    display: grid;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .hs-profile-dev-row:last-child {
    border-bottom: 0;
  }
  .hs-profile-dev-row {
    display: grid;
    grid-template-columns: 9.4rem minmax(8rem, 1fr) 5.2rem minmax(12rem, auto) 3.2rem;
    align-items: center;
    gap: 0.75rem;
    min-height: 3.6rem;
    padding: 0.55rem 0.7rem;
    border: 0;
    border-bottom: 1px solid var(--hs-line-soft);
  }
  .hs-profile-dev-row[data-current='true'] {
    border-bottom-color: color-mix(in oklab, var(--team-primary, var(--hs-rim)) 65%, transparent);
    background: color-mix(in oklab, var(--team-primary, var(--hs-rim)) 10%, transparent);
  }
  .hs-profile-dev-season {
    display: grid;
    gap: 0.05rem;
    min-width: 0;
  }
  .hs-profile-dev-season strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.14rem;
    font-weight: 800;
    letter-spacing: 0.02em;
    line-height: 1.05;
    white-space: nowrap;
  }
  .hs-profile-dev-season span {
    color: var(--hs-muted);
    font-size: 0.82rem;
  }
  .hs-profile-dev-ovr {
    display: inline-flex;
    align-items: center;
    gap: 0.55rem;
    min-width: 0;
  }
  .hs-profile-dev-track {
    flex: 1 1 auto;
    min-width: 2.5rem;
    height: 0.5rem;
    overflow: hidden;
    border-radius: 999px;
    background: rgb(243 241 235 / 0.12);
  }
  .hs-profile-dev-track i {
    display: block;
    height: 100%;
    border-radius: inherit;
  }
  .hs-profile-dev-ovr strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.52rem;
    font-weight: 800;
    line-height: 1;
    font-variant-numeric: tabular-nums;
  }
  .hs-profile-dev-ovr-label {
    color: var(--hs-dim);
    font-size: 0.72rem;
    font-weight: 700;
    letter-spacing: 0.05em;
  }
  .hs-profile-dev-delta {
    justify-self: center;
    padding: 0.24rem 0.55rem;
    border: 1px solid var(--hs-line);
    border-radius: 999px;
    color: var(--hs-muted);
    font-size: 0.84rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .hs-profile-dev-delta[data-delta='up'] {
    border-color: color-mix(in oklab, var(--hs-good) 45%, transparent);
    background: rgb(46 201 113 / 0.12);
    color: #7ee2a8;
  }
  .hs-profile-dev-delta[data-delta='down'] {
    border-color: rgb(239 77 77 / 0.5);
    background: rgb(239 77 77 / 0.12);
    color: #fca5a5;
  }
  .hs-profile-dev-splits {
    color: var(--hs-muted);
    font-size: 0.86rem;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .hs-profile-dev-splits strong {
    color: var(--hs-ink);
  }
  .hs-profile-dev-now {
    justify-self: end;
    padding: 0.22rem 0.5rem;
    border-radius: 0.16rem;
    background: var(--hs-select);
    color: var(--hs-select-ink);
    font-size: 0.72rem;
    font-weight: 800;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }
  .hs-profile-dev-note {
    margin: 0;
    color: var(--hs-muted);
    font-size: 0.86rem;
    line-height: 1.5;
  }
  .hs-profile-panel-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: 0.55rem 0.85rem;
    padding-bottom: 0.65rem;
    border-bottom: 1px solid var(--hs-line-soft);
  }
  .hs-profile-panel-title {
    margin: 0.16rem 0 0;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: clamp(1.36rem, 2.1vw, 1.62rem);
    font-weight: 800;
    line-height: 0.98;
    text-transform: uppercase;
  }
  .hs-profile-panel-meta {
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.8rem;
    font-weight: 600;
  }
  .hs-profile-panel-meta[data-tone='positive'] {
    color: #7ee2a8;
  }
  .hs-profile-rating-cols {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.75rem 1.1rem;
  }
  .hs-profile-rating-col {
    display: grid;
    align-content: start;
    gap: 0.7rem;
    min-width: 0;
  }
  .hs-profile-rating-group {
    display: grid;
    gap: 0.35rem;
    min-width: 0;
  }
  .hs-profile-group-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.5rem;
  }
  .hs-profile-group-head h4 {
    margin: 0;
    color: var(--hs-muted);
    font-size: 0.68rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }
  .hs-profile-group-avg {
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.66rem;
  }
  .hs-profile-rating-list {
    display: grid;
    gap: 0.26rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .hs-profile-rating-row {
    display: grid;
    grid-template-columns: 5.5rem minmax(0, 1fr) 1.8rem;
    align-items: center;
    gap: 0.45rem;
  }
  .hs-profile-rating-label {
    overflow: hidden;
    color: var(--hs-muted);
    font-size: 0.68rem;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .hs-profile-rating-track,
  .hs-profile-shooting-track,
  .hs-profile-potential-track,
  .hs-profile-patience-track {
    position: relative;
    display: block;
    height: 0.34rem;
    overflow: hidden;
    border-radius: 999px;
    background: rgb(243 241 235 / 0.09);
  }
  .hs-profile-rating-track i,
  .hs-profile-shooting-track i,
  .hs-profile-potential-track i,
  .hs-profile-patience-track i {
    display: block;
    height: 100%;
    border-radius: inherit;
  }
  .hs-profile-rating-value {
    color: var(--hs-ink);
    font-family: var(--hs-font-mono);
    font-size: 0.68rem;
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
  .hs-profile-prod-headline {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 0.45rem;
  }
  /* Borderless headline readouts — hairline dividers between stats
     instead of dark wells, so the whole block reads as one smooth band. */
  .hs-profile-prod-feature {
    display: grid;
    gap: 0.12rem;
    padding: 0.15rem 0;
  }
  .hs-profile-prod-feature + .hs-profile-prod-feature {
    padding-left: 0.8rem;
    border-left: 1px solid var(--hs-line-soft);
  }
  .hs-profile-prod-feature strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.4rem;
    font-weight: 800;
    line-height: 1;
    font-variant-numeric: tabular-nums;
  }
  .hs-profile-prod-feature span {
    color: var(--hs-muted);
    font-size: 0.62rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }
  .hs-profile-prod-secondary {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 0.35rem;
    padding: 0.55rem 0.05rem 0;
    border-top: 1px solid var(--hs-line-soft);
  }
  .hs-profile-prod-secondary > div {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.3rem;
  }
  .hs-profile-prod-secondary span {
    color: var(--hs-muted);
    font-size: 0.62rem;
  }
  .hs-profile-prod-secondary strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-mono);
    font-size: 0.68rem;
    font-variant-numeric: tabular-nums;
  }
  .hs-profile-shooting {
    display: grid;
    gap: 0.35rem;
  }
  .hs-profile-shooting-row {
    display: grid;
    grid-template-columns: 2.3rem minmax(0, 1fr) 2.8rem;
    align-items: center;
    gap: 0.45rem;
  }
  .hs-profile-shooting-label {
    color: var(--hs-muted);
    font-size: 0.66rem;
    font-weight: 700;
  }
  .hs-profile-shooting-track i {
    background: var(--hs-select);
  }
  .hs-profile-shooting-row strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-mono);
    font-size: 0.68rem;
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
  .hs-profile-impact {
    display: grid;
    gap: 0.32rem;
    padding: 0.6rem 0.05rem 0;
    border-top: 1px solid var(--hs-line-soft);
  }
  .hs-profile-impact-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.5rem;
  }
  .hs-profile-impact-head span {
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.66rem;
    font-weight: 700;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }
  .hs-profile-impact-head em {
    font-size: 0.6rem;
    font-style: normal;
    font-weight: 600;
    letter-spacing: 0.02em;
    text-transform: none;
    color: var(--hs-dim);
  }
  .hs-profile-impact-head strong {
    font-family: var(--hs-font-display);
    font-size: 1.3rem;
    font-weight: 800;
    line-height: 1;
    font-variant-numeric: tabular-nums;
  }
  .hs-profile-impact-head strong[data-tone='positive'] {
    color: #86efac;
  }
  .hs-profile-impact-head strong[data-tone='negative'] {
    color: #fca5a5;
  }
  .hs-profile-impact-head strong[data-tone='neutral'] {
    color: var(--hs-muted);
  }
  .hs-profile-impact-track {
    position: relative;
    display: block;
    height: 0.4rem;
    overflow: hidden;
    border-radius: 999px;
    background: rgb(243 241 235 / 0.09);
  }
  .hs-profile-impact-track b {
    position: absolute;
    top: 0;
    left: 50%;
    width: 1px;
    height: 100%;
    background: var(--hs-dim);
  }
  .hs-profile-impact-track i {
    position: absolute;
    top: 0;
    height: 100%;
    border-radius: inherit;
    background: var(--hs-muted);
  }
  .hs-profile-impact-track i[data-tone='positive'] {
    background: #86efac;
  }
  .hs-profile-impact-track i[data-tone='negative'] {
    background: #fca5a5;
  }
  .hs-profile-impact-meta {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem 1rem;
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.66rem;
    font-variant-numeric: tabular-nums;
  }
  .hs-profile-impact-meta strong {
    color: var(--hs-ink);
  }
  .hs-profile-impact-meta strong[data-tone='positive'] {
    color: #86efac;
  }
  .hs-profile-impact-meta strong[data-tone='negative'] {
    color: #fca5a5;
  }
  .hs-profile-prod-empty {
    display: grid;
    gap: 0.18rem;
    padding: 0.9rem;
    border: 1px dashed var(--hs-line);
    border-radius: var(--hs-radius-sm);
    color: var(--hs-muted);
    font-size: 0.72rem;
  }
  .hs-profile-prod-empty strong {
    color: var(--hs-ink);
  }
  .hs-profile-prod-empty p {
    margin: 0;
  }
  .hs-profile-potential {
    display: grid;
    gap: 0.4rem;
  }
  .hs-profile-potential-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.5rem;
    color: var(--hs-muted);
    font-size: 0.7rem;
  }
  .hs-profile-potential-head strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-mono);
    font-variant-numeric: tabular-nums;
  }
  .hs-profile-potential-head i {
    color: var(--hs-muted);
    font-style: normal;
  }
  .hs-profile-potential-track {
    height: 0.45rem;
    overflow: visible;
  }
  .hs-profile-potential-track i {
    background: linear-gradient(90deg, var(--hs-rim), var(--hs-gold));
  }
  .hs-profile-potential-track b {
    position: absolute;
    top: -0.18rem;
    width: 0.16rem;
    height: 0.8rem;
    border-radius: 999px;
    background: var(--hs-ink);
    transform: translateX(-50%);
  }
  .hs-profile-facts {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.38rem 0.9rem;
    margin: 0;
  }
  .hs-profile-facts > div {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.7rem;
    min-width: 0;
    padding: 0.42rem 0;
    border-bottom: 1px solid var(--hs-line-soft);
  }
  .hs-profile-facts dt {
    color: var(--hs-muted);
    font-size: 0.84rem;
    line-height: 1.35;
  }
  .hs-profile-facts dd {
    margin: 0;
    color: var(--hs-ink);
    font-family: var(--hs-font-mono);
    font-size: 0.9rem;
    font-weight: 700;
    line-height: 1.35;
    text-align: right;
    font-variant-numeric: tabular-nums;
    overflow-wrap: anywhere;
  }
  .hs-profile-facts-compact {
    margin-top: 0.2rem;
  }
  /* Outlook panel fills its column: flex column with the facts grid
     flexing and distributing its rows across the available height,
     at larger type — no dead space under the morale block. */
  .hs-profile-outlook {
    display: flex;
    flex-direction: column;
  }
  .hs-profile-outlook .hs-profile-potential-head {
    font-size: 0.82rem;
  }
  .hs-profile-outlook .hs-profile-potential-head strong {
    font-size: 1.05rem;
  }
  .hs-profile-outlook .hs-profile-potential-track {
    height: 0.65rem;
  }
  .hs-profile-outlook .hs-profile-facts {
    flex: 1 1 auto;
    align-content: space-between;
    row-gap: 0;
  }
  .hs-profile-outlook .hs-profile-facts > div {
    padding: 0.6rem 0;
  }
  .hs-profile-outlook .hs-profile-facts dt {
    font-size: 0.78rem;
  }
  .hs-profile-outlook .hs-profile-facts dd {
    font-size: 0.92rem;
  }
  .hs-profile-outlook .hs-profile-patience-head {
    font-size: 0.8rem;
  }
  .hs-profile-outlook .hs-profile-patience-head strong {
    font-size: 0.95rem;
  }
  .hs-profile-outlook .hs-profile-morale-line {
    font-size: 0.78rem;
  }
  .hs-profile-patience {
    display: grid;
    gap: 0.3rem;
    padding-top: 0.3rem;
  }
  .hs-profile-patience-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.5rem;
    color: var(--hs-muted);
    font-size: 0.68rem;
  }
  .hs-profile-patience-head strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-mono);
    font-variant-numeric: tabular-nums;
  }
  .hs-profile-patience-head strong[data-tone='positive'] {
    color: #7ee2a8;
  }
  .hs-profile-patience-head strong[data-tone='warning'] {
    color: #fcd34d;
  }
  .hs-profile-patience-head strong[data-tone='negative'] {
    color: #fca5a5;
  }
  .hs-profile-morale-line {
    margin: 0.15rem 0 0;
    color: var(--hs-muted);
    font-size: 0.66rem;
    line-height: 1.4;
  }
  .hs-profile-morale-line[data-tone='positive'] {
    color: #86efac;
  }
  .hs-profile-morale-line[data-tone='warning'] {
    color: #fcd34d;
  }
  .hs-profile-morale-line[data-tone='negative'] {
    color: #fca5a5;
  }
  .hs-profile-contract-hero {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.5rem;
  }
  .hs-profile-contract-hero > div {
    display: grid;
    gap: 0.15rem;
    padding: 0.2rem 0;
  }
  .hs-profile-contract-hero > div + div {
    padding-left: 1rem;
    border-left: 1px solid var(--hs-line-soft);
  }
  .hs-profile-contract-hero span {
    color: var(--hs-muted);
    font-size: 0.62rem;
    font-weight: 700;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }
  .hs-profile-contract-hero strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.3rem;
    font-weight: 800;
  }
  .hs-profile-tabs {
    position: sticky;
    top: 0;
    z-index: 6;
    padding: 0.4rem 0.85rem 0;
    border-bottom: 1px solid var(--hs-line-soft);
    background: #090c11;
  }
  .hs-profile-tabs :global(.ui-tab) {
    white-space: nowrap;
  }
  .hs-profile-recent-disclosure {
    margin-top: 0.65rem;
  }
  .hs-profile-recent {
    display: grid;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .hs-profile-recent li:last-child .hs-profile-recent-row {
    border-bottom: 0;
  }
  .hs-profile-recent-row {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    width: 100%;
    min-width: 0;
    padding: 0.45rem 0.6rem;
    border: 0;
    border-bottom: 1px solid var(--hs-line-soft);
    background: transparent;
    color: var(--hs-ink);
    text-align: left;
    cursor: pointer;
  }
  .hs-profile-recent-row:hover {
    background: rgb(243 241 235 / 0.04);
  }
  .hs-profile-recent-row:focus-visible {
    outline: 2px solid var(--hs-select);
    outline-offset: 2px;
  }
  .hs-profile-recent-wl {
    display: inline-grid;
    flex: none;
    place-items: center;
    width: 1.5rem;
    height: 1.5rem;
    border-radius: 999px;
    font-size: 0.68rem;
    font-weight: 800;
    color: var(--hs-muted);
    border: 1px solid var(--hs-line);
  }
  .hs-profile-recent-wl[data-won='true'] {
    border-color: rgb(46 201 113 / 0.5);
    background: rgb(46 201 113 / 0.14);
    color: #86efac;
  }
  .hs-profile-recent-wl[data-won='false'] {
    border-color: rgb(239 77 77 / 0.5);
    background: rgb(239 77 77 / 0.12);
    color: #fca5a5;
  }
  .hs-profile-recent-main {
    display: grid;
    flex: 1;
    min-width: 0;
    gap: 0.05rem;
  }
  .hs-profile-recent-main strong {
    overflow: hidden;
    font-size: 0.78rem;
    font-weight: 700;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .hs-profile-recent-main > span {
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.66rem;
  }
  .hs-profile-recent-line {
    flex: none;
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.66rem;
    font-weight: 700;
    white-space: nowrap;
  }
  .hs-profile-schedule {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem;
    margin-top: 0.65rem;
  }
  .hs-profile-schedule-label {
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.5625rem;
    font-weight: 700;
    letter-spacing: 0.07em;
    text-transform: uppercase;
  }
  .hs-profile-schedule-chip {
    display: inline-flex;
    align-items: baseline;
    gap: 0.3rem;
    padding: 0.12rem 0.5rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 999px;
    background: color-mix(in oklab, var(--hs-surface-well) 70%, transparent);
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.6875rem;
    font-weight: 700;
    white-space: nowrap;
  }
  .hs-profile-schedule-chip[data-current='true'] {
    border-color: var(--hs-rim-border, var(--hs-line-strong));
    color: var(--hs-ink);
  }
  .hs-profile-schedule-chip[data-raise='true'] {
    border-style: dashed;
    color: var(--hs-rim-text, var(--hs-muted));
  }
  .hs-profile-schedule-year {
    color: var(--hs-dim);
    font-size: 0.5625rem;
    font-weight: 700;
  }
  @media (max-width: 900px) {
    .hs-profile-body {
      grid-template-columns: minmax(0, 1fr);
    }
    .hs-profile-ratings,
    .hs-profile-development,
    .hs-profile-contract {
      grid-column: auto;
    }
    .hs-profile-dev-tabs {
      padding: 0.45rem 0.65rem 0.35rem;
    }
  }
  @media (max-width: 760px) {
    .hs-profile-dev-tiles {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
  @media (max-width: 640px) {
    .hs-profile-body {
      gap: 0.65rem;
      padding: 0.65rem;
    }
    .hs-profile-panel {
      padding: 0.85rem 0.8rem;
    }
    .hs-profile-development {
      padding: 0.85rem 0.75rem 0.85rem;
    }
    .hs-profile-dev-log-head h4 {
      font-size: 1.08rem;
    }
    .hs-profile-dev-tile {
      padding: 0.56rem 0.6rem 0.52rem;
    }
    .hs-profile-dev-tile-value {
      font-size: 1.52rem;
    }
    .hs-profile-dev-detail-card {
      padding: 0.8rem 0.72rem 0.85rem;
    }
    .hs-profile-dev-table {
      min-width: 27rem;
    }
    .hs-profile-dev-table th,
    .hs-profile-dev-table td {
      padding: 0.5rem 0.55rem;
      font-size: 0.84rem;
    }
    .hs-profile-dev-row {
      grid-template-columns: minmax(0, 1fr) auto 4.8rem;
      grid-template-areas:
        'season ovr delta'
        'splits splits now';
      row-gap: 0.35rem;
      padding: 0.55rem 0.5rem;
    }
    .hs-profile-dev-season {
      grid-area: season;
    }
    .hs-profile-dev-ovr {
      grid-area: ovr;
    }
    .hs-profile-dev-track {
      display: none;
    }
    .hs-profile-dev-delta {
      grid-area: delta;
      padding: 0.2rem 0.5rem;
      font-size: 0.8rem;
    }
    .hs-profile-dev-splits {
      grid-area: splits;
      font-size: 0.8rem;
      white-space: normal;
    }
    .hs-profile-dev-now {
      grid-area: now;
    }
    .hs-profile-dev-ovr strong {
      font-size: 1.36rem;
    }
    .hs-profile-dev-season strong {
      font-size: 1.06rem;
    }
  }
  @media (max-width: 560px) {
    .hs-profile-dev-summary {
      font-size: 0.78rem;
    }
  }
  @media (max-width: 720px) {
    .hs-profile-hero {
      grid-template-columns: minmax(0, 1fr);
      padding: 0.95rem;
    }
    .hs-profile-portrait {
      min-height: 11rem;
    }
    .hs-profile-cutout {
      height: 10.5rem;
    }
    .hs-profile-rating {
      grid-template-columns: auto minmax(0, 1fr);
      align-items: center;
      justify-items: start;
      padding-left: 0;
      padding-top: 0.7rem;
      border-left: 0;
      border-top: 1px solid var(--hs-line-soft);
    }
    .hs-profile-rating-cols {
      grid-template-columns: minmax(0, 1fr);
    }
  }
  @media (max-width: 420px) {
    .hs-profile-prod-headline,
    .hs-profile-prod-secondary {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .hs-profile-prod-feature:nth-child(odd) {
      padding-left: 0.05rem;
      border-left: 0;
    }
    .hs-profile-rating-row {
      grid-template-columns: 4.6rem minmax(0, 1fr) 1.6rem;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .hs-profile-hero::before {
      display: none;
    }
    .hs-profile-dev-tile {
      transition: none;
    }
  }
  @media (max-width: 720px) {
    .hs-profile-ovr :global(.hs-ovr-ring[data-size='lg']) {
      width: 7rem;
      height: 7rem;
    }
    .hs-profile-ovr :global(.hs-ovr-ring[data-size='lg'] strong) {
      font-size: 2.6rem;
    }
    .hs-profile-rating {
      padding-top: 0.4rem;
    }
  }
</style>
