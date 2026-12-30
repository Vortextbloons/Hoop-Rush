<script lang="ts">
  import type {
    HotSeatPlayer,
    HotSeatStandingRowView,
    HotSeatState,
    HotSeatTeam,
  } from '@hoop-rush/data-contracts';
  import { CAP_RUSH_CONFERENCE_PLAYOFF_TEAMS } from '@hoop-rush/data-contracts';
  import { ChevronRight } from '@lucide/svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
  import StatGrid from '#lib/components/ui/StatGrid.svelte';
  import StatTile from '#lib/components/ui/StatTile.svelte';
  import HotSeatOverallRing from './HotSeatOverallRing.svelte';
  import HotSeatPlayerProfileDialog from './HotSeatPlayerProfileDialog.svelte';
  import HotSeatPortrait from './HotSeatPortrait.svelte';
  import {
    cutoffContextOf,
    formatGamesBehind,
    formatSignedDiffPerGame,
    formatStreak,
    formatWinPct,
    payrollOfPlayers,
    perGameOf,
    rosterOfPlayers,
    rotationAverageOverall,
    seasonLineOf,
    streakToneOf,
    teamLeadersOf,
    teamSplitsOf,
    type PlayerPerGame,
  } from './hot-seat-league.ts';
  import {
    capTierLabel,
    capTierTone,
    capThresholdsForScenario,
    displayDollarsOf,
    formatMoneyForScenario,
    gmPersonalityLabel,
    isDarkLogoTeam,
    teamColorsOf,
    teamIdentityOf,
  } from './hot-seat-presentation.js';

  let {
    run,
    team,
    standing = null,
    conferenceRows = [],
  }: {
    run: HotSeatState;
    team: HotSeatTeam;
    standing?: HotSeatStandingRowView | null;
    conferenceRows?: readonly HotSeatStandingRowView[];
  } = $props();

  type RosterSort = 'rating' | 'scoring' | 'salary';

  const scenarioId = $derived(run.header.scenarioId);
  const colors = $derived(teamColorsOf(team.teamId));
  const isUserTeam = $derived(team.teamId === run.userTeamId);
  const conferenceLabel = $derived(
    team.conference === 'east' ? 'Eastern Conference' : 'Western Conference',
  );

  const roster = $derived(rosterOfPlayers(run.players, team.teamId));
  const healthPlayers = $derived(run.season.health[team.teamId]?.players ?? {});
  const splits = $derived(teamSplitsOf(run.season.games, run.teams, team.teamId));
  const leaders = $derived(teamLeadersOf(roster, run.season.playerStats));
  const payroll = $derived(payrollOfPlayers(roster));
  const payrollDisplay = $derived(displayDollarsOf(payroll, scenarioId));
  const thresholds = $derived(capThresholdsForScenario(scenarioId));
  const payrollTier = $derived.by(() => {
    if (payrollDisplay <= thresholds.capLineDisplay) return 'under-cap';
    if (payrollDisplay <= thresholds.firstApronDisplay) return 'over-cap-below-first-apron';
    if (payrollDisplay <= thresholds.secondApronDisplay) return 'between-aprons';
    return 'above-second-apron';
  });
  const topAverage = $derived(rotationAverageOverall(roster, 8));
  const context = $derived(
    standing !== null
      ? cutoffContextOf(conferenceRows, team.teamId, CAP_RUSH_CONFERENCE_PLAYOFF_TEAMS)
      : null,
  );

  const perGameById = $derived.by(() => {
    const map = new Map<string, PlayerPerGame | null>();
    for (const player of roster) {
      map.set(player.playerId, perGameOf(seasonLineOf(run.season.playerStats, player.playerId)));
    }
    return map;
  });

  let sortMode = $state<RosterSort>('rating');
  let profilePlayerId = $state<string | null>(null);
  const profilePlayer = $derived(
    profilePlayerId === null
      ? null
      : (roster.find((player) => player.playerId === profilePlayerId) ?? null),
  );

  const sortedRoster = $derived.by((): readonly HotSeatPlayer[] => {
    if (sortMode === 'rating') return roster;
    const copy = [...roster];
    if (sortMode === 'salary') {
      copy.sort((left, right) => right.contract.salaryDollars - left.contract.salaryDollars);
    } else {
      copy.sort((left, right) => {
        const leftPpg = perGameById.get(left.playerId)?.pointsPerGame ?? -1;
        const rightPpg = perGameById.get(right.playerId)?.pointsPerGame ?? -1;
        return (
          rightPpg - leftPpg ||
          right.summaryRatings.overallRating - left.summaryRatings.overallRating
        );
      });
    }
    return copy;
  });

  function oneDecimal(value: number): string {
    return value.toFixed(1);
  }

  function lastGameLabel(): string | null {
    const last = splits.lastGame;
    if (last === null) return null;
    const venue = last.home ? 'vs' : '@';
    const ot =
      last.overtimePeriods <= 0
        ? ''
        : last.overtimePeriods === 1
          ? ' · OT'
          : ` · ${String(last.overtimePeriods)}OT`;
    return `${last.won ? 'W' : 'L'} ${last.scoreFor}–${last.scoreAgainst} ${venue} ${last.opponentAbbreviation}${ot}`;
  }
</script>

<div
  class="hs-team-sheet"
  style={`--team-primary:${colors.primary};--team-secondary:${colors.secondary}`}
>
  <!-- Identity hero -->
  <div class="hs-team-hero">
    <span class={['hs-logo-plate-hero shrink-0', isDarkLogoTeam(team.teamId) && 'hs-logo-plate']}>
      <TeamLogo team={teamIdentityOf(team)} seasonKey={run.seasonKey} size="xl" eager />
    </span>
    <div class="min-w-0 flex-1">
      <div class="flex flex-wrap items-center gap-2">
        <h3 class="hs-team-name m-0">{team.displayName}</h3>
        {#if isUserTeam}
          <Badge tone="primary">You</Badge>
        {/if}
        {#if standing !== null}
          <Badge tone={standing.qualified ? 'positive' : 'neutral'}>
            #{standing.seed} · {standing.qualified ? 'Playoffs' : 'Out'}
          </Badge>
        {/if}
      </div>
      <p class="m-0 mt-1 text-sm text-[var(--hs-muted)]">
        {conferenceLabel} · {gmPersonalityLabel(team.gmPersonality)} front office
      </p>
      {#if standing !== null}
        <p class="hs-team-record m-0 mt-1.5">
          <span class="hs-num text-3xl font-extrabold">{standing.wins}–{standing.losses}</span>
          <span class="text-sm text-[var(--hs-muted)]">
            {formatWinPct(standing.winPct)} win pct · {standing.gamesPlayed} played
          </span>
        </p>
      {/if}
    </div>
  </div>

  <!-- Record context -->
  <StatGrid columns={4} mobile={2} gap="sm">
    <StatTile
      label="Games behind"
      surface="tile"
      size="lg"
      value={context === null || context.gamesBehindLeader === null
        ? '—'
        : context.gamesBehindLeader <= 0
          ? '1st'
          : formatGamesBehind(context.gamesBehindLeader)}
      note={context?.leader !== undefined && context?.leader !== null
        ? context.gamesBehindLeader !== null && context.gamesBehindLeader <= 0
          ? 'Conference leader'
          : `Behind ${context.leader.abbreviation}`
        : null}
    />
    <StatTile
      label="Point diff"
      surface="tile"
      size="lg"
      tone={standing !== null && standing.pointDifferential < 0 ? 'negative' : 'default'}
      value={standing !== null
        ? `${standing.pointDifferential > 0 ? '+' : standing.pointDifferential < 0 ? '−' : ''}${Math.abs(standing.pointDifferential)}`
        : '—'}
      note={standing !== null ? `${formatSignedDiffPerGame(standing)} per game` : null}
    />
    <StatTile
      label="Streak"
      surface="tile"
      size="lg"
      tone={standing !== null && standing.streak < 0 ? 'negative' : 'default'}
      value={standing !== null ? formatStreak(standing.streak) : '—'}
      note={splits.played > 0 ? `Last 10: ${splits.last10Wins}–${splits.last10Losses}` : null}
    />
    <StatTile
      label="Top-8 avg"
      surface="tile"
      size="lg"
      value={topAverage !== null ? String(Math.round(topAverage)) : '—'}
      note="Overall rating"
    />
  </StatGrid>

  {#if splits.played > 0}
    <p class="hs-splits-line" aria-label="Home and away splits">
      <span><b>Home</b> {splits.homeWins}–{splits.homeLosses}</span>
      <span aria-hidden="true">·</span>
      <span><b>Away</b> {splits.awayWins}–{splits.awayLosses}</span>
      {#if lastGameLabel() !== null}
        <span aria-hidden="true">·</span>
        <span><b>Last game</b> {lastGameLabel()}</span>
      {/if}
    </p>
  {:else}
    <p class="hs-splits-line">No games played yet — season stats appear after tip-off.</p>
  {/if}

  {#if leaders.scorer !== null}
    <div class="hs-leaders" aria-label={`${team.abbreviation} team leaders`}>
      <div class="hs-leader">
        <span class="hs-kicker">Top scorer</span>
        <strong>{leaders.scorer.player.displayName}</strong>
        <span>{oneDecimal(leaders.scorer.perGame.pointsPerGame)} PPG</span>
      </div>
      {#if leaders.playmaker !== null}
        <div class="hs-leader">
          <span class="hs-kicker">Playmaker</span>
          <strong>{leaders.playmaker.player.displayName}</strong>
          <span>{oneDecimal(leaders.playmaker.perGame.assistsPerGame)} APG</span>
        </div>
      {/if}
      {#if leaders.rebounder !== null}
        <div class="hs-leader">
          <span class="hs-kicker">Rebounder</span>
          <strong>{leaders.rebounder.player.displayName}</strong>
          <span>{oneDecimal(leaders.rebounder.perGame.reboundsPerGame)} RPG</span>
        </div>
      {/if}
    </div>
  {/if}

  <!-- Roster -->
  <div class="grid gap-2.5">
    <div class="flex flex-wrap items-end justify-between gap-2">
      <div>
        <h4 class="hs-heading m-0">Roster</h4>
        <p class="m-0 mt-0.5 text-xs text-[var(--hs-muted)]">
          {roster.length} players · Payroll {formatMoneyForScenario(payroll, scenarioId)}
        </p>
      </div>
      <div class="flex items-center gap-2">
        <Badge tone={capTierTone(payrollTier)}>{capTierLabel(payrollTier)}</Badge>
      </div>
    </div>

    <div class="hs-roster-sort">
      <SegmentedControl
        label="Sort roster"
        value={sortMode}
        onchange={(next) => (sortMode = next)}
        options={[
          { value: 'rating', label: 'Rating' },
          { value: 'scoring', label: 'Scoring' },
          { value: 'salary', label: 'Salary' },
        ]}
      />
      <span class="text-xs text-[var(--hs-muted)]">Tap a player for ratings &amp; details</span>
    </div>

    {#if roster.length === 0}
      <EmptyState
        surface="none"
        title="No players on this roster"
        message="This team has no rostered players in the current save."
      />
    {:else}
      <ul class="hs-player-list">
        {#each sortedRoster as player (player.playerId)}
          {@const overall = Math.round(player.summaryRatings.overallRating)}
          {@const health = healthPlayers[player.playerId]}
          {@const injured = health !== undefined && health.injuryGamesRemaining > 0}
          {@const line = perGameById.get(player.playerId) ?? null}
          <li class="hs-player-item">
            <button
              type="button"
              class="hs-player-row"
              aria-haspopup="dialog"
              aria-label={`View profile for ${player.displayName}, ${player.positions.primary}, ${overall} overall${injured ? ', injured' : ''}`}
              onclick={() => (profilePlayerId = player.playerId)}
            >
              <span class="hs-player-face">
                <HotSeatPortrait
                  playerId={player.playerId}
                  displayName={player.displayName}
                  variant="circle"
                />
              </span>
              <span class="min-w-0 text-left">
                <span class="flex min-w-0 items-center gap-1.5">
                  <strong class="hs-player-name">{player.displayName}</strong>
                  {#if injured}
                    <span class="hs-injury-badge">OUT {health.injuryGamesRemaining}G</span>
                  {/if}
                </span>
                <span class="hs-player-meta">
                  {player.positions.primary} · Age {player.age} · {line?.gamesPlayed ?? 0} GP
                </span>
                <span class="hs-player-statsline">
                  {#if line === null}
                    Hasn’t played yet
                  {:else}
                    {oneDecimal(line.pointsPerGame)} PPG · {oneDecimal(line.reboundsPerGame)} RPG ·
                    {oneDecimal(line.assistsPerGame)} APG<span class="hs-stat-mpg">
                      · {oneDecimal(line.minutesPerGame)} MPG</span
                    >
                  {/if}
                </span>
              </span>
              <span class="flex shrink-0 items-center gap-1.5">
                <HotSeatOverallRing {overall} size="sm" />
                <ChevronRight size={17} class="hs-player-chevron" aria-hidden="true" />
              </span>
            </button>
          </li>
        {/each}
      </ul>
    {/if}
  </div>
</div>

<HotSeatPlayerProfileDialog
  {run}
  player={profilePlayer}
  zLayer="top"
  onClose={() => (profilePlayerId = null)}
/>

<style>
  .hs-team-sheet {
    display: grid;
    gap: 1rem;
    min-width: 0;
    max-width: 100%;
  }

  .hs-team-hero {
    display: flex;
    align-items: center;
    gap: 0.9rem;
    padding: 0.9rem;
    border: 1px solid var(--hs-line);
    border-top: 3px solid var(--team-primary);
    border-radius: var(--hs-radius);
    background:
      radial-gradient(
        70% 130% at 8% 0%,
        color-mix(in oklab, var(--team-primary) 26%, transparent) 0%,
        transparent 62%
      ),
      radial-gradient(
        55% 110% at 96% 12%,
        color-mix(in oklab, var(--team-secondary) 16%, transparent) 0%,
        transparent 60%
      ),
      linear-gradient(180deg, var(--hs-surface-2), var(--hs-surface-1));
  }

  .hs-team-name {
    font-family: var(--hs-font-display);
    font-size: clamp(1.45rem, 4.5vw, 2.1rem);
    font-weight: 800;
    line-height: 0.98;
    letter-spacing: -0.01em;
    text-transform: uppercase;
    text-wrap: balance;
  }

  .hs-team-record {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.2rem 0.6rem;
  }

  .hs-splits-line {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem 0.5rem;
    margin: 0;
    color: var(--hs-muted);
    font-size: 0.8125rem;
    font-variant-numeric: tabular-nums;
  }

  .hs-splits-line b {
    color: var(--hs-ink);
    font-weight: 700;
  }

  .hs-leaders {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.6rem;
  }

  .hs-leader {
    display: grid;
    gap: 0.1rem;
    min-width: 0;
    padding: 0.6rem 0.7rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: var(--hs-radius-sm);
    background: var(--hs-surface-well);
  }

  .hs-leader strong {
    overflow: hidden;
    font-size: 0.9rem;
    font-weight: 700;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hs-leader span:last-child {
    color: var(--team-primary);
    font-size: 0.8125rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }

  .hs-roster-sort {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem 0.8rem;
  }

  .hs-roster-sort :global(.ui-segmented) {
    max-width: 100%;
    overflow-x: auto;
  }

  .hs-player-list {
    display: grid;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .hs-player-item {
    border-bottom: 1px solid var(--hs-line-soft);
  }

  .hs-player-item:last-child {
    border-bottom: 0;
  }

  .hs-player-row {
    display: flex;
    width: 100%;
    min-width: 0;
    min-height: 3.75rem;
    align-items: center;
    gap: 0.7rem;
    padding: 0.55rem 0.35rem;
    border: 0;
    background: transparent;
    color: var(--hs-ink);
    cursor: pointer;
    touch-action: manipulation;
  }

  .hs-player-row:focus-visible {
    outline: 2px solid var(--hs-rim);
    outline-offset: -2px;
  }

  .hs-player-row:hover {
    background: color-mix(in oklab, var(--team-primary) 8%, transparent);
  }

  .hs-player-face {
    display: block;
    width: 2.75rem;
    height: 2.75rem;
    flex: none;
    overflow: hidden;
    border: 1px solid var(--hs-line);
    border-radius: 999px;
    background: var(--hs-surface-2);
  }

  .hs-player-name {
    overflow: hidden;
    font-size: 0.95rem;
    font-weight: 700;
    line-height: 1.2;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hs-injury-badge {
    flex: none;
    border-radius: 0.2rem;
    background: rgb(239 77 77 / 0.16);
    padding: 0.08rem 0.35rem;
    color: #fca5a5;
    font-size: 0.625rem;
    font-weight: 800;
    letter-spacing: 0.04em;
    white-space: nowrap;
  }

  .hs-player-meta {
    display: block;
    color: var(--hs-muted);
    font-size: 0.75rem;
    line-height: 1.3;
    font-variant-numeric: tabular-nums;
  }

  .hs-player-statsline {
    display: block;
    color: var(--hs-dim);
    font-size: 0.75rem;
    line-height: 1.3;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .hs-player-chevron {
    color: var(--hs-dim);
    transition: transform 120ms ease;
  }

  .hs-player-row:hover .hs-player-chevron {
    color: var(--hs-ink);
    transform: translateX(2px);
  }

  @media (max-width: 520px) {
    .hs-leaders {
      grid-template-columns: 1fr;
      gap: 0.4rem;
    }

    .hs-leader {
      display: flex;
      align-items: baseline;
      gap: 0.35rem 0.7rem;
    }

    .hs-leader strong {
      flex: 1 1 auto;
    }

    .hs-stat-mpg {
      display: none;
    }
  }

  @media (max-width: 520px) {
    .hs-team-hero {
      gap: 0.65rem;
      padding: 0.75rem;
    }

    .hs-team-hero :global(.team-logo[data-size='xl']) {
      width: 3.6rem;
      height: 3.6rem;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .hs-player-chevron {
      transition: none;
    }
  }
</style>
