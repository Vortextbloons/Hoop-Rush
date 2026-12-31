<script lang="ts">
  import type {
    HotSeatPlayer,
    HotSeatStandingRowView,
    HotSeatState,
    HotSeatTeam,
  } from '@hoop-rush/data-contracts';
  import { NBA_CONFERENCE_PLAYOFF_TEAMS } from '@hoop-rush/data-contracts';
  import { ArrowLeftRight, ChevronRight } from '@lucide/svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
  import RatingRing from '#lib/components/basketball/RatingRing.svelte';
  import HotSeatPlayerProfileDialog from './HotSeatPlayerProfileDialog.svelte';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import {
    cutoffContextOf,
    formatGamesBehind,
    formatSignedDiffPerGame,
    formatStreak,
    formatWinPct,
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
    formatMoneyForScenario,
    gmPersonalityLabel,
    isDarkLogoTeam,
    teamCapPresentationOf,
    teamColorsOf,
    teamIdentityOf,
  } from './hot-seat-presentation.js';
  import { flavorMapOf, standingsTellOf, teamFlavorOf } from './hot-seat-flavor.js';

  let {
    run,
    team,
    standing = null,
    conferenceRows = [],
    onTradeWithTeam = undefined,
  }: {
    run: HotSeatState;
    team: HotSeatTeam;
    standing?: HotSeatStandingRowView | null;
    conferenceRows?: readonly HotSeatStandingRowView[];
    /** Opens the Trade Room with this team preselected as the partner (rival sheets only). */
    onTradeWithTeam?: (teamId: string) => void;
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
  const capPresentation = $derived(teamCapPresentationOf(run, team.teamId));
  const payroll = $derived(capPresentation.payrollDollars);
  const payrollTier = $derived(capPresentation.tier);
  const topAverage = $derived(rotationAverageOverall(roster, 8));
  const context = $derived(
    standing !== null
      ? cutoffContextOf(conferenceRows, team.teamId, NBA_CONFERENCE_PLAYOFF_TEAMS)
      : null,
  );
  const flavorByPlayerId = $derived(flavorMapOf(run));
  const teamFlavor = $derived(teamFlavorOf(run, team.teamId));
  const standingsTell = $derived(
    standing === null
      ? null
      : standingsTellOf(conferenceRows, team.teamId, NBA_CONFERENCE_PLAYOFF_TEAMS),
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
        {#if teamFlavor.identityLine !== null || teamFlavor.constructionLine !== null}
          <p class="hs-team-flavor">
            {#if teamFlavor.identityLine !== null}{teamFlavor.identityLine}{/if}
            {#if teamFlavor.identityLine !== null && teamFlavor.constructionLine !== null}
              <span class="hs-team-context-sep" aria-hidden="true">·</span>
            {/if}
            {#if teamFlavor.constructionLine !== null}{teamFlavor.constructionLine}{/if}
          </p>
        {/if}
        {#if standing !== null || (onTradeWithTeam !== undefined && isUserTeam === false)}
          <div class="hs-team-record">
            {#if standing !== null}
              <span class="hs-team-record-value">{standing.wins}–{standing.losses}</span>
              <span class="hs-team-record-note">
                {formatWinPct(standing.winPct)} win pct · {standing.gamesPlayed} played{#if standingsTell !== null}
                  · {standingsTell}
                {/if}
              </span>
            {/if}
            {#if onTradeWithTeam !== undefined && isUserTeam === false}
              <span class="hs-team-trade-action">
                <Button size="sm" tone="primary" onclick={() => onTradeWithTeam(team.teamId)}>
                  <ArrowLeftRight size={14} aria-hidden="true" /> Trade with {team.abbreviation}
                </Button>
              </span>
            {/if}
          </div>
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
          {roster.length} players · Payroll {formatMoneyForScenario(payroll, scenarioId)} · Cap
          {formatMoneyForScenario(capPresentation.lines.capLineDollars, scenarioId)}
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
            {@const flavor = flavorByPlayerId.get(player.playerId) ?? null}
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
                    <PlayerPortrait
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
                      {player.positions.primary}{#if flavor !== null}
                        · {flavor.archetype}
                      {/if}
                      · Age {player.age}{#if line !== null}
                        · {line.gamesPlayed} GP{/if}{#if flavor?.developmentTell != null}
                        · {flavor.developmentTell}
                      {/if}<span class="hs-team-player-salary">
                        · {formatMoneyForScenario(player.contract.salaryDollars, scenarioId)}
                      </span>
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
                  <RatingRing {overall} size="sm" />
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
    gap: 0.85rem;
    min-width: 0;
    color: var(--hs-ink);
    font-family: var(--hs-font-body);
  }
  .hs-team-hero {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(24rem, 30rem);
    align-items: center;
    gap: 1rem;
    padding: 1rem 1.1rem;
    border: 1px solid var(--hs-line);
    border-radius: var(--hs-radius);
    background: linear-gradient(135deg, rgb(23 28 38 / 0.95), rgb(10 13 18 / 0.95));
  }
  .hs-team-hero-id {
    display: flex;
    align-items: center;
    gap: 0.8rem;
    min-width: 0;
  }
  .hs-team-logo {
    display: inline-grid;
    flex: none;
    place-items: center;
    width: 4rem;
    height: 4rem;
    padding: 0.35rem;
    border: 1px solid var(--hs-line);
    border-radius: 999px;
    background: rgb(243 241 235 / 0.05);
  }
  .hs-team-name {
    margin: 0;
    overflow: hidden;
    font-family: var(--hs-font-display);
    font-size: clamp(1.6rem, 2.4vw, 2.1rem);
    font-weight: 800;
    line-height: 1;
    text-overflow: ellipsis;
    text-transform: uppercase;
    white-space: nowrap;
  }
  .hs-team-meta {
    margin: 0.3rem 0 0;
    color: var(--hs-muted);
    font-size: 0.8rem;
  }
  .hs-team-flavor {
    margin: 0.2rem 0 0;
    max-width: 42rem;
    color: color-mix(in oklab, var(--team-primary) 35%, var(--hs-muted));
    font-size: 0.78rem;
    font-weight: 650;
    line-height: 1.45;
  }
  /* Record reads inline with the meta line — left-aligned under the name,
     never floating to the right edge of the identity block. */
  .hs-team-record {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.45rem;
    margin: 0.3rem 0 0;
    line-height: 1;
  }
  .hs-team-record-value {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.35rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
  }
  .hs-team-record-note {
    color: var(--hs-muted);
    font-size: 0.68rem;
    font-weight: 600;
    text-transform: uppercase;
  }
  /* Trade CTA anchors to the record row's right end — its position no
     longer depends on how many flavor lines the identity block has. */
  .hs-team-trade-action {
    align-self: center;
    margin-left: auto;
  }
  .hs-team-pulse {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 0.45rem;
  }
  .hs-team-pulse-cell {
    display: grid;
    gap: 0.1rem;
    padding: 0.6rem 0.65rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: var(--hs-radius-sm);
    background: var(--hs-surface-well);
  }
  .hs-team-pulse-cell span {
    color: var(--hs-dim);
    font-size: 0.64rem;
    font-weight: 700;
    text-transform: uppercase;
  }
  .hs-team-pulse-cell strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.15rem;
    line-height: 1.05;
    font-variant-numeric: tabular-nums;
  }
  .hs-team-pulse-cell strong[data-negative='true'] {
    color: #fca5a5;
  }
  .hs-team-pulse-cell em {
    color: var(--hs-muted);
    font-size: 0.64rem;
    font-style: normal;
  }
  .hs-team-context {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem;
    color: var(--hs-muted);
    font-size: 0.68rem;
  }
  .hs-team-splits-line {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem;
  }
  .hs-team-splits-line b {
    color: var(--hs-ink);
    font-family: var(--hs-font-mono);
    font-size: 0.64rem;
  }
  .hs-team-context-sep {
    color: var(--hs-dim);
  }
  .hs-team-leaders {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
  }
  .hs-team-leader {
    display: inline-flex;
    align-items: baseline;
    gap: 0.3rem;
    padding: 0.25rem 0.45rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: var(--hs-radius-sm);
    background: rgb(243 241 235 / 0.03);
    font-size: 0.64rem;
  }
  .hs-team-leader em {
    color: var(--hs-dim);
    font-style: normal;
  }
  .hs-team-leader strong {
    color: var(--hs-ink);
  }
  .hs-team-leader b {
    color: var(--hs-rim-text);
    font-family: var(--hs-font-mono);
  }
  .hs-team-roster {
    display: grid;
    gap: 0.55rem;
    min-width: 0;
  }
  .hs-team-table {
    min-width: 0;
    overflow-x: auto;
  }
  @media (min-width: 721px) {
    .hs-team-table-head,
    .hs-team-row {
      min-width: 43rem;
    }
  }
  .hs-team-roster-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }
  .hs-team-roster-title {
    margin: 0;
    font-family: var(--hs-font-display);
    font-size: 1.45rem;
    font-weight: 800;
    text-transform: uppercase;
  }
  .hs-team-roster-tools {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem;
  }
  .hs-team-roster-tools :global(.ui-segmented) {
    max-width: 100%;
    overflow-x: auto;
  }
  /* Nine cells per row (player, GP, MIN, PPG, RPG, APG, salary, OVR,
     chevron) — the template must define all nine or the last cells wrap
     onto a phantom row and every column lands off-center. */
  .hs-team-table-head,
  .hs-team-row {
    display: grid;
    grid-template-columns: minmax(11rem, 1fr) 3rem 3.4rem 3.4rem 3.4rem 3.4rem 5.9rem 3.4rem 1.4rem;
    align-items: center;
    gap: 0.6rem;
  }
  .hs-team-table-head {
    padding: 0.3rem 0.8rem;
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.68rem;
    font-weight: 700;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }
  .hs-team-table-head .num {
    text-align: right;
  }
  .hs-team-list {
    display: grid;
    gap: 0.22rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .hs-team-row-item {
    min-width: 0;
  }
  .hs-team-row-item:last-child {
    padding-bottom: 0;
  }
  .hs-team-row {
    width: 100%;
    min-height: 4rem;
    padding: 0.55rem 0.8rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: var(--hs-radius-sm);
    background: var(--hs-surface-well);
    color: var(--hs-ink);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .hs-team-row .num {
    text-align: right;
  }
  .hs-team-row:hover {
    border-color: color-mix(in oklab, var(--hs-rim) 45%, var(--hs-line));
    background: color-mix(in oklab, var(--hs-rim) 8%, transparent);
  }
  .hs-team-row:focus-visible {
    outline: 2px solid var(--hs-select);
    outline-offset: 1px;
  }
  .hs-team-cell-player {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    min-width: 0;
  }
  .hs-team-face {
    display: inline-grid;
    flex: none;
    place-items: center;
    width: 2.75rem;
    height: 2.75rem;
    overflow: hidden;
    border-radius: 999px;
    background: rgb(18 21 30 / 0.9);
  }
  .hs-team-player-copy {
    display: grid;
    gap: 0.05rem;
    min-width: 0;
  }
  .hs-team-player-top {
    display: flex;
    align-items: center;
    gap: 0.3rem;
    min-width: 0;
  }
  .hs-team-player-name {
    overflow: hidden;
    font-size: 0.95rem;
    font-weight: 700;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .hs-injury-badge {
    flex: none;
    padding: 0.04rem 0.24rem;
    border-radius: 0.16rem;
    background: rgb(239 77 77 / 0.18);
    color: #fca5a5;
    font-size: 0.5rem;
    font-weight: 700;
  }
  .hs-team-player-sub {
    overflow: hidden;
    color: var(--hs-muted);
    font-size: 0.74rem;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .hs-team-player-salary {
    display: none;
  }
  .hs-team-cell,
  .hs-team-stat {
    min-width: 0;
    font-family: var(--hs-font-mono);
    font-size: 0.85rem;
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
  .hs-cell-salary {
    text-align: right;
    font-weight: 700;
    color: var(--hs-ink);
  }
  .hs-cell-ovr {
    display: flex;
    justify-content: flex-end;
    justify-self: stretch;
  }
  .hs-cell-ovr :global(.hs-ovr-ring[data-size='sm']) {
    width: 2.7rem;
    height: 2.7rem;
  }
  .hs-cell-ovr :global(.hs-ovr-ring[data-size='sm'] strong) {
    font-size: 0.95rem;
  }
  .hs-cell-ovr :global(.hs-ovr-ring[data-size='sm'] .hs-ovr-ring-caption) {
    display: none;
  }
  .hs-team-chevron {
    justify-self: end;
    color: var(--hs-dim);
  }
  .hs-team-row:hover .hs-team-chevron {
    color: var(--hs-ink);
  }
  .hs-cell-min {
    color: var(--hs-muted);
  }
  :global(.ui-dialog-sheet.hs-team-sheet-dialog) {
    width: min(58rem, calc(100vw - 1.5rem)) !important;
    max-width: min(58rem, calc(100vw - 1.5rem)) !important;
  }
  :global(.ui-dialog-sheet.hs-team-sheet-dialog .hs-team-sheet-wrap) {
    min-width: 0;
  }
  @media (max-width: 900px) {
    .hs-team-hero {
      grid-template-columns: minmax(0, 1fr);
    }
  }
  @media (max-width: 720px) {
    .hs-team-table-head {
      display: none;
    }
    /* Mobile row: player (name + salary in the sub-line) | OVR ring | chevron.
       Stat columns fold away; the ring stays — it is the row's headline. */
    .hs-team-row {
      grid-template-columns: minmax(0, 1fr) auto 1.25rem;
      gap: 0.3rem 0.6rem;
      min-height: 3.75rem;
      padding: 0.55rem 0.65rem;
    }
    .hs-team-row .hs-cell-gp,
    .hs-team-row .hs-cell-min,
    .hs-team-row .hs-team-stat,
    .hs-team-row .hs-cell-salary {
      display: none;
    }
    .hs-team-player-salary {
      display: inline;
    }
    .hs-team-face {
      width: 2.5rem;
      height: 2.5rem;
    }
    .hs-team-pulse {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .hs-team-logo {
      width: 3.4rem;
      height: 3.4rem;
    }
  }
</style>
