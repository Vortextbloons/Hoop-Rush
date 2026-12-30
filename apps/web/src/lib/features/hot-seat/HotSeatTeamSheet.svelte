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

  const gamesBehindValue = $derived(
    context === null || context.gamesBehindLeader === null
      ? '—'
      : context.gamesBehindLeader <= 0
        ? '1st'
        : formatGamesBehind(context.gamesBehindLeader),
  );
  const gamesBehindNote = $derived(
    context?.leader !== undefined && context?.leader !== null
      ? context.gamesBehindLeader !== null && context.gamesBehindLeader <= 0
        ? 'Conference leader'
        : `Behind ${context.leader.abbreviation}`
      : null,
  );
  const pointDiffValue = $derived(
    standing !== null
      ? `${standing.pointDifferential > 0 ? '+' : standing.pointDifferential < 0 ? '−' : ''}${Math.abs(standing.pointDifferential)}`
      : '—',
  );
  const pointDiffNote = $derived(
    standing !== null ? `${formatSignedDiffPerGame(standing)} per game` : null,
  );
  const streakValue = $derived(standing !== null ? formatStreak(standing.streak) : '—');
  const streakNote = $derived(
    splits.played > 0 ? `Last 10: ${splits.last10Wins}–${splits.last10Losses}` : null,
  );
  const topAverageValue = $derived(topAverage !== null ? String(Math.round(topAverage)) : '—');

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
  <header class="hs-team-hero">
    <div class="hs-team-hero-id">
      <span class={['hs-team-logo shrink-0', isDarkLogoTeam(team.teamId) && 'hs-logo-plate']}>
        <TeamLogo team={teamIdentityOf(team)} seasonKey={run.seasonKey} size="lg" eager />
      </span>
      <div class="min-w-0">
        <div class="flex flex-wrap items-center gap-1.5">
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
        <p class="hs-team-meta">
          {conferenceLabel} · {gmPersonalityLabel(team.gmPersonality)} front office
        </p>
        {#if standing !== null}
          <p class="hs-team-record">
            <span class="hs-team-record-value">{standing.wins}–{standing.losses}</span>
            <span class="hs-team-record-note">
              {formatWinPct(standing.winPct)} win pct · {standing.gamesPlayed} played
            </span>
          </p>
        {/if}
      </div>
    </div>

    <div class="hs-team-pulse" aria-label="Team form">
      <div class="hs-team-pulse-cell">
        <span>Games behind</span>
        <strong>{gamesBehindValue}</strong>
        {#if gamesBehindNote !== null}
          <em>{gamesBehindNote}</em>
        {/if}
      </div>
      <div class="hs-team-pulse-cell">
        <span>Point diff</span>
        <strong
          data-negative={standing !== null && standing.pointDifferential < 0 ? 'true' : undefined}
        >
          {pointDiffValue}
        </strong>
        {#if pointDiffNote !== null}
          <em>{pointDiffNote}</em>
        {/if}
      </div>
      <div class="hs-team-pulse-cell">
        <span>Streak</span>
        <strong data-negative={standing !== null && standing.streak < 0 ? 'true' : undefined}>
          {streakValue}
        </strong>
        {#if streakNote !== null}
          <em>{streakNote}</em>
        {/if}
      </div>
      <div class="hs-team-pulse-cell">
        <span>Top-8 avg</span>
        <strong>{topAverageValue}</strong>
        <em>Overall rating</em>
      </div>
    </div>
  </header>

  <div class="hs-team-context">
    <div class="hs-team-splits-line" aria-label="Home and away splits">
      {#if splits.played > 0}
        <span><b>Home</b> {splits.homeWins}–{splits.homeLosses}</span>
        <span class="hs-team-context-sep" aria-hidden="true">·</span>
        <span><b>Away</b> {splits.awayWins}–{splits.awayLosses}</span>
        {#if lastGameLabel() !== null}
          <span class="hs-team-context-sep" aria-hidden="true">·</span>
          <span><b>Last game</b> {lastGameLabel()}</span>
        {/if}
      {:else}
        <span>No games played yet — season stats appear after tip-off.</span>
      {/if}
    </div>

    {#if leaders.scorer !== null}
      <div class="hs-team-leaders" aria-label={`${team.abbreviation} team leaders`}>
        <span class="hs-team-leader">
          <em>Top scorer</em>
          <strong>{leaders.scorer.player.displayName}</strong>
          <b>{oneDecimal(leaders.scorer.perGame.pointsPerGame)} PPG</b>
        </span>
        {#if leaders.playmaker !== null}
          <span class="hs-team-leader">
            <em>Playmaker</em>
            <strong>{leaders.playmaker.player.displayName}</strong>
            <b>{oneDecimal(leaders.playmaker.perGame.assistsPerGame)} APG</b>
          </span>
        {/if}
        {#if leaders.rebounder !== null}
          <span class="hs-team-leader">
            <em>Rebounder</em>
            <strong>{leaders.rebounder.player.displayName}</strong>
            <b>{oneDecimal(leaders.rebounder.perGame.reboundsPerGame)} RPG</b>
          </span>
        {/if}
      </div>
    {/if}
  </div>

  <section class="hs-team-roster" aria-label={`${team.displayName} roster`}>
    <div class="hs-team-roster-head">
      <div class="hs-team-roster-title">
        <h4 class="hs-heading m-0">Roster</h4>
        <p class="m-0 mt-0.5 text-xs text-[var(--hs-muted)]">
          {roster.length} players · Payroll {formatMoneyForScenario(payroll, scenarioId)}
        </p>
      </div>
      <div class="hs-team-roster-tools">
        <Badge tone={capTierTone(payrollTier)}>{capTierLabel(payrollTier)}</Badge>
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
      </div>
    </div>

    {#if roster.length === 0}
      <EmptyState
        surface="none"
        title="No players on this roster"
        message="This team has no rostered players in the current save."
      />
    {:else}
      <div class="hs-team-table">
        <div class="hs-team-table-head" aria-hidden="true">
          <span>Player</span>
          <span class="hs-cell-gp num">GP</span>
          <span class="hs-cell-min num">MIN</span>
          <span class="num">PPG</span>
          <span class="num">RPG</span>
          <span class="num">APG</span>
          <span class="hs-cell-salary num">Salary</span>
          <span class="num">OVR</span>
          <span></span>
        </div>
        <ul class="hs-team-list">
          {#each sortedRoster as player (player.playerId)}
            {@const overall = Math.round(player.summaryRatings.overallRating)}
            {@const health = healthPlayers[player.playerId]}
            {@const injured = health !== undefined && health.injuryGamesRemaining > 0}
            {@const line = perGameById.get(player.playerId) ?? null}
            <li class="hs-team-row-item">
              <button
                type="button"
                class="hs-team-row"
                aria-haspopup="dialog"
                aria-label={`View profile for ${player.displayName}, ${player.positions.primary}, ${overall} overall${injured ? ', injured' : ''}`}
                onclick={() => (profilePlayerId = player.playerId)}
              >
                <span class="hs-team-cell-player">
                  <span class="hs-team-face">
                    <HotSeatPortrait
                      playerId={player.playerId}
                      displayName={player.displayName}
                      variant="circle"
                    />
                  </span>
                  <span class="hs-team-player-copy">
                    <span class="hs-team-player-top">
                      <strong class="hs-team-player-name">{player.displayName}</strong>
                      {#if injured}
                        <span class="hs-injury-badge">
                          {health.injurySeverity === 'season-ending'
                            ? 'SEASON-ENDING'
                            : `OUT ${health.injuryGamesRemaining}G`}
                        </span>
                      {/if}
                    </span>
                    <span class="hs-team-player-sub">
                      {player.positions.primary} · Age {player.age}{#if line !== null}
                        · {line.gamesPlayed} GP{/if}
                    </span>
                  </span>
                </span>
                <span class="hs-team-cell hs-cell-gp num">{line?.gamesPlayed ?? 0}</span>
                <span class="hs-team-cell hs-cell-min num">
                  {line === null ? '—' : oneDecimal(line.minutesPerGame)}
                </span>
                <span class="hs-team-cell num hs-team-stat">
                  {line === null ? '—' : oneDecimal(line.pointsPerGame)}
                </span>
                <span class="hs-team-cell num hs-team-stat">
                  {line === null ? '—' : oneDecimal(line.reboundsPerGame)}
                </span>
                <span class="hs-team-cell num hs-team-stat">
                  {line === null ? '—' : oneDecimal(line.assistsPerGame)}
                </span>
                <span class="hs-team-cell hs-cell-salary num">
                  {formatMoneyForScenario(player.contract.salaryDollars, scenarioId)}
                </span>
                <span class="hs-team-cell hs-cell-ovr">
                  <HotSeatOverallRing {overall} size="sm" />
                </span>
                <span class="hs-team-chevron" aria-hidden="true">
                  <ChevronRight size={16} />
                </span>
              </button>
            </li>
          {/each}
        </ul>
      </div>
    {/if}
  </section>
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
    grid-template-rows: auto auto minmax(0, 1fr);
    flex: 1 1 auto;
    gap: 0.7rem;
    min-width: 0;
    min-height: 0;
    max-width: 100%;
  }

  .hs-team-hero {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.7rem 1rem;
    padding: 0.7rem 0.8rem;
    border: 1px solid var(--hs-line);
    border-top: 3px solid var(--team-primary);
    border-radius: var(--hs-radius);
    background:
      radial-gradient(
        70% 140% at 4% 0%,
        color-mix(in oklab, var(--team-primary) 28%, transparent) 0%,
        transparent 62%
      ),
      radial-gradient(
        55% 120% at 96% 8%,
        color-mix(in oklab, var(--team-secondary) 16%, transparent) 0%,
        transparent 62%
      ),
      linear-gradient(180deg, var(--hs-surface-2), var(--hs-surface-1));
  }

  .hs-team-hero-id {
    display: flex;
    align-items: center;
    gap: 0.7rem;
    min-width: 0;
  }

  .hs-team-logo {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 4.1rem;
    height: 4.1rem;
    padding: 0.35rem;
    border: 1px solid rgb(243 241 235 / 0.16);
    border-radius: 999px;
    background: radial-gradient(
      circle at 35% 30%,
      rgb(243 241 235 / 0.18) 0%,
      rgb(180 192 206 / 0.07) 58%,
      rgb(9 11 15 / 0.6) 100%
    );
  }

  .hs-team-logo :global(.team-logo[data-size='lg']) {
    width: 3.1rem;
    height: 3.1rem;
  }

  .hs-team-name {
    font-family: var(--hs-font-display);
    font-size: clamp(1.35rem, 3.4vw, 1.85rem);
    font-weight: 800;
    line-height: 0.98;
    letter-spacing: -0.01em;
    text-transform: uppercase;
    text-wrap: balance;
  }

  .hs-team-meta {
    margin: 0.2rem 0 0;
    color: var(--hs-muted);
    font-size: 0.72rem;
    line-height: 1.3;
  }

  .hs-team-record {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.15rem 0.5rem;
    margin: 0.2rem 0 0;
  }

  .hs-team-record-value {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.65rem;
    font-weight: 800;
    line-height: 0.9;
    letter-spacing: -0.01em;
    font-variant-numeric: tabular-nums;
  }

  .hs-team-record-note {
    color: var(--hs-muted);
    font-size: 0.72rem;
  }

  .hs-team-pulse {
    display: grid;
    grid-template-columns: repeat(4, minmax(4.6rem, 1fr));
    gap: 0.35rem;
    min-width: 0;
  }

  .hs-team-pulse-cell {
    display: grid;
    gap: 0.08rem;
    min-width: 0;
    padding: 0.4rem 0.52rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: var(--hs-radius-sm);
    background: var(--hs-surface-well);
  }

  .hs-team-pulse-cell span {
    overflow: hidden;
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.5rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-overflow: ellipsis;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .hs-team-pulse-cell strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.28rem;
    font-weight: 800;
    line-height: 0.95;
    font-variant-numeric: tabular-nums;
  }

  .hs-team-pulse-cell strong[data-negative='true'] {
    color: var(--hs-bad);
  }

  .hs-team-pulse-cell em {
    overflow: hidden;
    color: var(--hs-muted);
    font-size: 0.625rem;
    font-style: normal;
    line-height: 1.2;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hs-team-context {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.35rem 1rem;
    padding: 0.5rem 0.65rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: var(--hs-radius-sm);
    background: var(--hs-surface-well);
  }

  .hs-team-splits-line {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.15rem 0.42rem;
    margin: 0;
    color: var(--hs-muted);
    font-size: 0.75rem;
    font-variant-numeric: tabular-nums;
  }

  .hs-team-splits-line b {
    color: var(--hs-ink);
    font-weight: 700;
  }

  .hs-team-context-sep {
    color: var(--hs-dim);
  }

  .hs-team-leaders {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.25rem 0.85rem;
  }

  .hs-team-leader {
    display: inline-flex;
    align-items: baseline;
    gap: 0.32rem;
    min-width: 0;
    font-size: 0.72rem;
  }

  .hs-team-leader em {
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.5625rem;
    font-style: normal;
    font-weight: 700;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }

  .hs-team-leader strong {
    overflow: hidden;
    max-width: 9rem;
    color: var(--hs-ink);
    font-weight: 700;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hs-team-leader b {
    color: var(--team-primary);
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .hs-team-roster {
    display: grid;
    grid-template-rows: auto minmax(0, 1fr);
    gap: 0.55rem;
    min-width: 0;
    min-height: 0;
  }

  .hs-team-roster-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: 0.45rem 0.75rem;
  }

  .hs-team-roster-title {
    min-width: 0;
  }

  .hs-team-roster-tools {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
  }

  .hs-team-roster-tools :global(.ui-segmented) {
    max-width: 100%;
    overflow-x: auto;
  }

  .hs-team-table {
    align-self: start;
    max-height: 100%;
    min-height: 0;
    overflow-y: auto;
    overflow-x: hidden;
    overscroll-behavior: contain;
    scrollbar-gutter: stable;
    scrollbar-width: thin;
    border: 1px solid var(--hs-line);
    border-radius: 0.35rem;
    background: rgb(8 10 14 / 0.55);
    /* Player, GP, MIN, PPG, RPG, APG, Salary, OVR, chevron — one track per cell. */
    --hs-team-cols: minmax(13rem, 2fr) repeat(5, minmax(3rem, 0.65fr)) minmax(4.5rem, 0.9fr) 3.4rem
      1.6rem;
  }

  .hs-team-table-head,
  .hs-team-row {
    display: grid;
    grid-template-columns: var(--hs-team-cols);
    align-items: center;
    gap: 0.4rem;
    min-width: 0;
  }

  .hs-team-table-head {
    position: sticky;
    top: 0;
    z-index: 1;
    padding: 0.38rem 0.55rem;
    border-bottom: 1px solid var(--hs-line);
    background: rgb(10 12 17 / 0.92);
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.5625rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .hs-team-table-head .num,
  .hs-team-row .num {
    text-align: right;
  }

  .hs-team-list {
    display: grid;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .hs-team-row-item {
    border-bottom: 1px solid var(--hs-line-soft);
  }

  .hs-team-row-item:last-child {
    border-bottom: 0;
  }

  .hs-team-row {
    width: 100%;
    min-height: 2.65rem;
    padding: 0.3rem 0.55rem;
    border: 0;
    background: transparent;
    color: var(--hs-ink);
    text-align: left;
    cursor: pointer;
    outline: none;
    touch-action: manipulation;
    transition: background-color 120ms ease;
  }

  .hs-team-row:hover {
    background: color-mix(in oklab, var(--team-primary) 9%, transparent);
  }

  .hs-team-row:focus-visible {
    outline: 2px solid var(--hs-rim);
    outline-offset: -2px;
  }

  .hs-team-cell-player {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    min-width: 0;
  }

  .hs-team-face {
    display: block;
    width: 2.05rem;
    height: 2.05rem;
    flex: none;
    overflow: hidden;
    border: 1px solid var(--hs-line);
    border-radius: 999px;
    background: var(--hs-surface-2);
  }

  .hs-team-player-copy {
    display: grid;
    min-width: 0;
    gap: 0.06rem;
  }

  .hs-team-player-top {
    display: flex;
    min-width: 0;
    align-items: center;
    gap: 0.35rem;
  }

  .hs-team-player-name {
    overflow: hidden;
    color: var(--hs-ink);
    font-size: 0.82rem;
    font-weight: 700;
    line-height: 1.15;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hs-injury-badge {
    flex: none;
    border-radius: 0.16rem;
    background: rgb(239 77 77 / 0.18);
    padding: 0.06rem 0.28rem;
    color: #fca5a5;
    font-size: 0.5625rem;
    font-weight: 800;
    letter-spacing: 0.03em;
    white-space: nowrap;
  }

  .hs-team-player-sub {
    overflow: hidden;
    color: var(--hs-muted);
    font-size: 0.65rem;
    line-height: 1.2;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }

  .hs-team-cell {
    min-width: 0;
    color: var(--hs-ink);
    font-family: var(--hs-font-mono);
    font-size: 0.68rem;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }

  .hs-team-stat {
    color: var(--hs-ink);
    font-weight: 700;
  }

  .hs-cell-salary {
    color: var(--hs-muted);
    font-size: 0.625rem;
  }

  .hs-cell-ovr {
    display: grid;
    place-items: center;
  }

  .hs-cell-ovr :global(.hs-ovr-ring[data-size='sm']) {
    width: 2.25rem;
    height: 2.25rem;
    box-shadow: none;
  }

  .hs-cell-ovr :global(.hs-ovr-ring[data-size='sm'] strong) {
    font-size: 0.92rem;
  }

  .hs-cell-ovr :global(.hs-ovr-ring[data-size='sm'] .hs-ovr-ring-caption) {
    font-size: 0.42rem;
  }

  .hs-team-chevron {
    display: grid;
    place-items: center;
    color: var(--hs-dim);
    transition:
      color 120ms ease,
      transform 120ms ease;
  }

  .hs-team-row:hover .hs-team-chevron {
    color: var(--hs-ink);
    transform: translateX(2px);
  }

  @media (max-width: 980px) {
    .hs-team-table {
      /* Salary hidden: Player, GP, MIN, PPG, RPG, APG, OVR, chevron. */
      --hs-team-cols: minmax(11rem, 2fr) repeat(5, minmax(2.6rem, 0.65fr)) 3.2rem 1.4rem;
    }

    .hs-cell-salary {
      display: none;
    }
  }

  @media (max-width: 820px) {
    .hs-team-table {
      /* GP, MIN, and Salary hidden: Player, PPG, RPG, APG, OVR, chevron. */
      --hs-team-cols: minmax(0, 2fr) repeat(3, minmax(2.6rem, 0.65fr)) 3.1rem 1.25rem;
    }

    .hs-cell-gp,
    .hs-cell-min {
      display: none;
    }

    .hs-team-pulse {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      width: 100%;
    }
  }

  @media (max-width: 600px) {
    .hs-team-table {
      /* GP, MIN, and Salary hidden: Player, PPG, RPG, APG, OVR, chevron. */
      --hs-team-cols: minmax(0, 2fr) repeat(3, minmax(2rem, 0.6fr)) 2.6rem 1rem;
    }

    .hs-team-table-head,
    .hs-team-row {
      gap: 0.3rem;
      padding-inline: 0.42rem;
    }

    .hs-team-cell,
    .hs-team-stat {
      font-size: 0.62rem;
    }

    .hs-team-table-head {
      font-size: 0.5rem;
      letter-spacing: 0.04em;
    }

    .hs-team-face {
      width: 1.8rem;
      height: 1.8rem;
    }

    .hs-team-player-name {
      font-size: 0.76rem;
    }

    .hs-team-player-sub {
      font-size: 0.6rem;
    }

    .hs-cell-ovr :global(.hs-ovr-ring[data-size='sm']) {
      width: 1.95rem;
      height: 1.95rem;
    }

    .hs-team-leader strong {
      max-width: 7.5rem;
    }
  }

  /* The sheet fills the dialog; only the roster list scrolls, so the hero,
     context line, and column headers stay put and no row is clipped. */
  :global(.ui-dialog-sheet.hs-team-sheet-dialog) {
    display: flex;
    flex-direction: column;
    max-height: calc(100dvh - 1rem);
    overflow: hidden;
  }

  :global(.ui-dialog-sheet.hs-team-sheet-dialog .hs-team-sheet-wrap) {
    display: flex;
    flex: 1 1 auto;
    min-height: 0;
    min-width: 0;
  }

  @media (min-width: 640px) {
    :global(.ui-dialog-sheet.hs-team-sheet-dialog) {
      width: min(84rem, calc(100vw - 2rem)) !important;
      max-width: min(84rem, calc(100vw - 2rem)) !important;
      max-height: calc(100dvh - 2rem);
      padding: 0.9rem 1.1rem 1.1rem;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .hs-team-row,
    .hs-team-chevron {
      transition: none;
    }
  }

  /* hs-desktop-scale: desktop scale-up (>=1024px) — larger type, airier rows,
     and bigger player wells. Mobile keeps the compact sizes above. */
  @media (min-width: 1024px) {
    .hs-team-sheet {
      gap: 0.854rem;
    }
    .hs-team-hero {
      gap: 0.854rem 1.22rem;
      padding: 0.854rem 0.976rem;
    }
    .hs-team-hero-id {
      gap: 0.854rem;
    }
    .hs-team-logo {
      width: 5.084rem;
      height: 5.084rem;
      padding: 0.427rem;
    }
    .hs-team-logo :global(.team-logo[data-size='lg']) {
      width: 3.844rem;
      height: 3.844rem;
    }
    .hs-team-meta {
      font-size: 0.9144rem;
    }
    .hs-team-record {
      gap: 0.183rem 0.61rem;
    }
    .hs-team-record-value {
      font-size: 1.7655rem;
    }
    .hs-team-record-note {
      font-size: 0.9144rem;
    }
    .hs-team-pulse {
      gap: 0.427rem;
    }
    .hs-team-pulse-cell {
      gap: 0.0976rem;
      padding: 0.488rem 0.6344rem;
    }
    .hs-team-pulse-cell span {
      font-size: 0.66rem;
    }
    .hs-team-pulse-cell strong {
      font-size: 1.4336rem;
    }
    .hs-team-pulse-cell em {
      font-size: 0.7937rem;
    }
    .hs-team-context {
      gap: 0.427rem 1.22rem;
      padding: 0.61rem 0.793rem;
    }
    .hs-team-splits-line {
      gap: 0.183rem 0.5124rem;
      font-size: 0.915rem;
    }
    .hs-team-leaders {
      gap: 0.305rem 1.037rem;
    }
    .hs-team-leader {
      gap: 0.3904rem;
      font-size: 0.9144rem;
    }
    .hs-team-leader em {
      font-size: 0.7425rem;
    }
    .hs-team-roster {
      gap: 0.671rem;
    }
    .hs-team-roster-head {
      gap: 0.549rem 0.915rem;
    }
    .hs-team-roster-tools {
      gap: 0.61rem;
    }
    .hs-team-table-head,
    .hs-team-row {
      gap: 0.488rem;
    }
    .hs-team-table-head {
      padding: 0.4636rem 0.671rem;
      font-size: 0.7425rem;
    }
    .hs-team-row {
      padding: 0.366rem 0.671rem;
    }
    .hs-team-cell-player {
      gap: 0.61rem;
    }
    .hs-team-face {
      width: 2.542rem;
      height: 2.542rem;
    }
    .hs-team-player-copy {
      gap: 0.0732rem;
    }
    .hs-team-player-top {
      gap: 0.427rem;
    }
    .hs-team-player-name {
      font-size: 1.0004rem;
    }
    .hs-injury-badge {
      padding: 0.0732rem 0.3416rem;
      font-size: 0.7425rem;
    }
    .hs-team-player-sub {
      font-size: 0.8255rem;
    }
    .hs-team-cell {
      font-size: 0.8636rem;
    }
    .hs-cell-salary {
      font-size: 0.7937rem;
    }
    .hs-cell-ovr :global(.hs-ovr-ring[data-size='sm']) {
      width: 2.79rem;
      height: 2.79rem;
    }
    .hs-cell-ovr :global(.hs-ovr-ring[data-size='sm'] strong) {
      font-size: 1.0856rem;
    }
    .hs-cell-ovr :global(.hs-ovr-ring[data-size='sm'] .hs-ovr-ring-caption) {
      font-size: 0.5544rem;
    }
  }
</style>
