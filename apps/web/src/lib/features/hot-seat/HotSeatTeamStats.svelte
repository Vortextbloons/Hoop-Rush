<script lang="ts">
  import type { HotSeatPlayer, HotSeatState } from '@hoop-rush/data-contracts';
  import { buildHotSeatImpact, PLAYER_IMPACT_MIN_POSSESSIONS } from '@hoop-rush/engine';
  import { ChevronRight } from '@lucide/svelte';
  import PlayerImpactDialog from '#lib/components/basketball/PlayerImpactDialog.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
  import StatGrid from '#lib/components/ui/StatGrid.svelte';
  import StatTile from '#lib/components/ui/StatTile.svelte';
  import { formatImpact } from '#lib/player-impact.js';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import { buildHotSeatPlayerProduction, buildHotSeatTeamStats } from './hot-seat-team-stats.ts';
  import {
    teamColorsOf,
    teamIdentityOf,
    userRosterOf,
    userTeamOf,
  } from './hot-seat-presentation.js';

  let {
    run,
    onOpenProfile,
  }: {
    run: HotSeatState;
    onOpenProfile?: (playerId: string) => void;
  } = $props();

  let playerView = $state<'perGame' | 'impact'>('perGame');
  let impactOrder = $state<'rate' | 'seasonValue'>('rate');
  let selectedPlayerId = $state<string | null>(null);

  const team = $derived(userTeamOf(run));
  const colors = $derived(teamColorsOf(team.teamId));
  const summary = $derived(buildHotSeatTeamStats(run));
  const impact = $derived(buildHotSeatImpact(run));
  const roster = $derived(userRosterOf(run));
  const rosterById = $derived(
    new Map<string, HotSeatPlayer>(roster.map((player) => [player.playerId, player])),
  );
  const impactRows = $derived.by(() => {
    const rows = impact.rows.filter((row) => rosterById.has(row.player.playerId));
    return [...rows].sort((left, right) =>
      impactOrder === 'rate'
        ? right.index - left.index ||
          right.seasonValue - left.seasonValue ||
          left.player.playerId.localeCompare(right.player.playerId)
        : right.seasonValue - left.seasonValue ||
          right.index - left.index ||
          left.player.playerId.localeCompare(right.player.playerId),
    );
  });
  const selectedImpact = $derived(
    selectedPlayerId === null
      ? null
      : (impactRows.find((row) => row.player.playerId === selectedPlayerId) ?? null),
  );
  const selectedPlayer = $derived(
    selectedPlayerId === null ? null : (rosterById.get(selectedPlayerId) ?? null),
  );
  const productionRows = $derived(buildHotSeatPlayerProduction(roster, run.season.playerStats));
  const healthPlayers = $derived(run.season.health[team.teamId]?.players ?? {});

  const headlineKeys = new Set(['offensive-rating', 'defensive-rating', 'net-rating', 'pace']);
  const headlineStats = $derived(summary.advanced.filter((stat) => headlineKeys.has(stat.key)));
  const detailStats = $derived(summary.advanced.filter((stat) => !headlineKeys.has(stat.key)));
  const recordTone = $derived(
    summary.wins > summary.losses
      ? 'positive'
      : summary.wins < summary.losses
        ? 'negative'
        : 'neutral',
  );

  function statTone(value: string): 'default' | 'primary' | 'negative' {
    if (value.startsWith('+')) return 'primary';
    if (value.startsWith('−')) return 'negative';
    return 'default';
  }

  function oneDecimal(value: number): string {
    return value.toFixed(1);
  }

  function pctText(value: number | null): string {
    return value === null ? '—' : `${(value * 100).toFixed(1)}%`;
  }
</script>

<div
  class="hs-team-stats hs-grid-safe grid w-full min-w-0 gap-4"
  style={`--team-primary:${colors.primary};--team-secondary:${colors.secondary}`}
>
  <Panel as="section" padding="md" class="hs-glass hs-team-stats-hero" aria-label="Team summary">
    <div class="hs-team-stats-hero-top">
      <span class="hs-logo-plate hs-team-stats-logo">
        <TeamLogo team={teamIdentityOf(team)} seasonKey={run.seasonKey} size="xl" eager />
      </span>
      <div class="min-w-0 flex-1">
        <p class="hs-kicker">Team stats · {run.seasonKey}</p>
        <h2 class="hs-title m-0">{team.displayName}</h2>
        <p class="m-0 mt-1 text-sm text-[var(--hs-muted)]">
          {summary.gamesPlayed} regular-season {summary.gamesPlayed === 1 ? 'game' : 'games'} ·
          {summary.wins}–{summary.losses} record
        </p>
      </div>
      <Badge tone={recordTone}>{summary.wins}–{summary.losses}</Badge>
    </div>

    {#if summary.gamesPlayed > 0}
      <div class="hs-headline-strip" aria-label="Team ratings">
        {#each headlineStats as stat (stat.key)}
          <div class="hs-headline-cell">
            <span>{stat.label}</span>
            <strong
              class={statTone(stat.value) === 'primary'
                ? 'is-positive'
                : statTone(stat.value) === 'negative'
                  ? 'is-negative'
                  : ''}
            >
              {stat.value}
            </strong>
            {#if stat.note !== null}
              <em>{stat.note}</em>
            {/if}
          </div>
        {/each}
      </div>
      <p class="hs-team-stats-footnote">
        Ratings and pace use estimated possessions (FGA + 0.44 FTA + TOV) from your team’s
        regular-season games.
      </p>
    {/if}
  </Panel>

  {#if summary.gamesPlayed === 0}
    <Panel as="section" padding="md" class="hs-glass">
      <EmptyState
        surface="none"
        title="No regular-season games yet"
        message="Sim a game to populate team stats, player production, and impact."
      />
    </Panel>
  {:else}
    <div class="hs-team-stats-main">
      <Panel as="section" padding="md" class="hs-glass hs-team-stats-panel" aria-label="Team stats">
        <header class="hs-team-stats-panel-head">
          <div>
            <p class="hs-kicker">Team totals</p>
            <h3 class="hs-heading m-0">Team stats</h3>
          </div>
          <span class="text-xs text-[var(--hs-muted)]">Per game · regular season</span>
        </header>

        <p class="hs-team-stats-subhead">Per game</p>
        <StatGrid columns={3} mobile={2} gap="sm">
          {#each summary.traditional as stat (stat.key)}
            <StatTile
              label={stat.label}
              value={stat.value}
              note={stat.note}
              surface="tile"
              size="sm"
              tone={stat.key === 'point-differential' ? statTone(stat.value) : 'default'}
            />
          {/each}
        </StatGrid>

        <p class="hs-team-stats-subhead">Efficiency</p>
        <StatGrid columns={2} mobile={2} gap="sm">
          {#each detailStats as stat (stat.key)}
            <StatTile
              label={stat.label}
              value={stat.value}
              note={stat.note}
              surface="tile"
              size="sm"
            />
          {/each}
        </StatGrid>
      </Panel>

      <Panel
        as="section"
        padding="md"
        class="hs-glass hs-team-stats-panel"
        aria-label="Player stats"
      >
        <header class="hs-team-stats-panel-head">
          <div class="min-w-0">
            <p class="hs-kicker">
              {playerView === 'impact' ? 'EPM · LEBRON · DARKO' : 'Season production'}
            </p>
            <h3 class="hs-heading m-0">Player stats</h3>
            <p class="m-0 mt-1 max-w-prose text-xs text-[var(--hs-muted)]">
              {playerView === 'impact'
                ? 'Points added or lost per 100 possessions versus an average rotation player, built from recorded lineup pairs.'
                : 'Per-game regular-season averages, sorted by points. Tap a player for their full profile.'}
            </p>
          </div>
          <SegmentedControl
            label="Player stat view"
            value={playerView}
            onchange={(next) => (playerView = next)}
            options={[
              { value: 'perGame', label: 'Per game' },
              { value: 'impact', label: 'Impact' },
            ]}
          />
        </header>

        {#if playerView === 'impact'}
          <div class="hs-player-impact-tools">
            <Badge tone="neutral">
              {impact.gamesRecorded} of {impact.regularGames} games with lineup facts
            </Badge>
            {#if impactRows.length > 0}
              <SegmentedControl
                label="Rank players by"
                value={impactOrder}
                onchange={(next) => (impactOrder = next)}
                options={[
                  { value: 'rate', label: 'Impact rate' },
                  { value: 'seasonValue', label: 'Season value' },
                ]}
              />
            {/if}
          </div>
        {/if}

        {#if playerView === 'perGame'}
          {#if roster.length === 0}
            <EmptyState
              surface="none"
              title="No players on this roster"
              message="This team has no rostered players in the current save."
            />
          {:else}
            <div class="hs-player-table">
              <div class="hs-player-table-head" aria-hidden="true">
                <span>Player</span>
                <span class="num">GP</span>
                <span class="hs-cell-min num">MIN</span>
                <span class="num">PPG</span>
                <span class="num">RPG</span>
                <span class="num">APG</span>
                <span class="hs-cell-fg num">FG%</span>
                <span></span>
              </div>
              <ul class="hs-player-list">
                {#each productionRows as row (row.player.playerId)}
                  {@const player = row.player}
                  {@const line = row.line}
                  {@const health = healthPlayers[player.playerId]}
                  {@const injured = health !== undefined && health.injuryGamesRemaining > 0}
                  <li class="hs-player-row-item">
                    <button
                      type="button"
                      class="hs-player-row"
                      disabled={onOpenProfile === undefined}
                      aria-label={`Open profile for ${player.displayName}, ${player.positions.primary}`}
                      onclick={() => onOpenProfile?.(player.playerId)}
                    >
                      <span class="hs-player-cell-name">
                        <span class="hs-player-face">
                          <PlayerPortrait
                            playerId={player.playerId}
                            displayName={player.displayName}
                            variant="circle"
                          />
                        </span>
                        <span class="hs-player-copy">
                          <span class="hs-player-name-line">
                            <strong class="hs-player-name">{player.displayName}</strong>
                            {#if injured}
                              <span class="hs-injury-badge">
                                {health.injurySeverity === 'season-ending'
                                  ? 'SEASON-ENDING'
                                  : `OUT ${health.injuryGamesRemaining}G`}
                              </span>
                            {/if}
                          </span>
                          <span class="hs-player-sub">
                            {player.positions.primary} · Age {player.age}
                          </span>
                        </span>
                      </span>
                      <span class="hs-player-cell num">{line?.gamesPlayed ?? 0}</span>
                      <span class="hs-player-cell hs-cell-min num">
                        {line === null ? '—' : oneDecimal(line.minutesPerGame)}
                      </span>
                      <span class="hs-player-cell num hs-player-stat">
                        {line === null ? '—' : oneDecimal(line.pointsPerGame)}
                      </span>
                      <span class="hs-player-cell num hs-player-stat">
                        {line === null ? '—' : oneDecimal(line.reboundsPerGame)}
                      </span>
                      <span class="hs-player-cell num hs-player-stat">
                        {line === null ? '—' : oneDecimal(line.assistsPerGame)}
                      </span>
                      <span class="hs-player-cell hs-cell-fg num">
                        {line === null ? '—' : pctText(line.fgPct)}
                      </span>
                      <span class="hs-player-chevron" aria-hidden="true">
                        <ChevronRight size={16} />
                      </span>
                    </button>
                  </li>
                {/each}
              </ul>
            </div>
            <p class="hs-team-stats-footnote">
              Tap a player for season production, ratings, and contract. Switch to Impact for
              lineup-based value.
            </p>
          {/if}
        {:else if impactRows.length === 0}
          <EmptyState
            surface="none"
            title="Impact needs lineup facts"
            message="Sim regular-season games to record lineups. Player impact appears here as games are played."
          />
        {:else}
          <ul class="hs-impact-list">
            {#each impactRows as row (row.player.playerId)}
              {@const player = rosterById.get(row.player.playerId)}
              {#if player !== undefined}
                <li class="hs-impact-row">
                  <button
                    type="button"
                    class="hs-impact-main"
                    aria-haspopup="dialog"
                    aria-label={`Open impact report for ${player.displayName}`}
                    onclick={() => (selectedPlayerId = player.playerId)}
                  >
                    <span class="hs-impact-face">
                      <PlayerPortrait
                        playerId={player.playerId}
                        displayName={player.displayName}
                        variant="circle"
                      />
                    </span>
                    <span class="hs-impact-id">
                      <strong>{player.displayName}</strong>
                      <span>
                        {player.positions.primary} · {row.games} GP{row.sampleMet
                          ? ''
                          : ' · provisional'}
                      </span>
                    </span>
                    <span class="hs-impact-stat hs-impact-stat--primary">
                      <span>IMPACT</span>
                      <strong
                        class={row.index > 0 ? 'is-positive' : row.index < 0 ? 'is-negative' : ''}
                      >
                        {formatImpact(row.index)}
                      </strong>
                    </span>
                    <span class="hs-impact-stat hs-impact-stat--optional">
                      <span>OFF</span>
                      <strong>{formatImpact(row.offense)}</strong>
                    </span>
                    <span class="hs-impact-stat hs-impact-stat--optional">
                      <span>DEF</span>
                      <strong>{formatImpact(row.defense)}</strong>
                    </span>
                    <span class="hs-impact-stat hs-impact-stat--optional">
                      <span>VALUE</span>
                      <strong>{formatImpact(row.seasonValue, 0)}</strong>
                    </span>
                    <ChevronRight size={16} class="hs-impact-chevron" aria-hidden="true" />
                  </button>
                  {#if onOpenProfile !== undefined}
                    <button
                      type="button"
                      class="hs-impact-profile"
                      aria-label={`Open roster profile for ${player.displayName}`}
                      onclick={() => onOpenProfile?.(player.playerId)}
                    >
                      Profile
                    </button>
                  {/if}
                </li>
              {/if}
            {/each}
          </ul>
          <p class="hs-team-stats-footnote">
            Provisional rows are below {PLAYER_IMPACT_MIN_POSSESSIONS} independent possessions. Tap a
            player for the model breakdown, box-score percentiles, and game-by-game net rating.
          </p>
        {/if}
      </Panel>
    </div>
  {/if}
</div>

{#if selectedImpact !== null && selectedPlayer !== null}
  <PlayerImpactDialog
    open={true}
    onOpenChange={(open) => {
      if (!open) selectedPlayerId = null;
    }}
    view={selectedImpact}
    contentClass="hs-dialog hs-theme"
  >
    {#snippet portrait()}
      <span class="hs-impact-dialog-portrait">
        <PlayerPortrait
          playerId={selectedPlayer.playerId}
          displayName={selectedPlayer.displayName}
          variant="circle"
        />
      </span>
    {/snippet}
  </PlayerImpactDialog>
{/if}

<style>
  .hs-team-stats-hero,
  .hs-team-stats-main {
    display: grid;
    gap: 0.65rem;
    min-width: 0;
  }
  .hs-team-stats-hero-top {
    display: flex;
    align-items: center;
    gap: 0.55rem;
  }
  .hs-team-stats-logo {
    display: inline-grid;
    place-items: center;
    width: 2.4rem;
    height: 2.4rem;
    padding: 0.25rem;
    border: 1px solid var(--hs-line);
    border-radius: 999px;
    background: rgb(243 241 235 / 0.05);
  }
  .hs-team-stats-footnote {
    margin: 0;
    color: var(--hs-muted);
    font-size: 0.64rem;
    line-height: 1.4;
  }
  .hs-headline-strip {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 0.4rem;
  }
  .hs-headline-cell {
    display: grid;
    gap: 0.08rem;
    padding: 0.45rem 0.5rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: var(--hs-radius-sm);
    background: var(--hs-surface-well);
  }
  .hs-headline-cell span {
    color: var(--hs-dim);
    font-size: 0.58rem;
    font-weight: 700;
    text-transform: uppercase;
  }
  .hs-headline-cell strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-mono);
    font-size: 0.78rem;
    font-variant-numeric: tabular-nums;
  }
  .hs-headline-cell strong.is-positive,
  .hs-impact-stat strong.is-positive {
    color: #86efac;
  }
  .hs-headline-cell strong.is-negative,
  .hs-impact-stat strong.is-negative {
    color: #fca5a5;
  }
  .hs-headline-cell em {
    color: var(--hs-muted);
    font-size: 0.56rem;
    font-style: normal;
  }
  .hs-team-stats-subhead {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }
  .hs-player-impact-tools {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem;
  }
  .hs-team-stats-panel {
    display: grid;
    gap: 0.55rem;
    min-width: 0;
  }
  .hs-team-stats-panel-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }
  .hs-player-table-head,
  .hs-player-row {
    display: grid;
    grid-template-columns: minmax(0, 1.7fr) 3.2rem 3.2rem 3.2rem 3.2rem 3.2rem 2.6rem 1rem;
    align-items: center;
    gap: 0.4rem;
  }
  .hs-player-table-head {
    padding: 0 0.5rem;
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.54rem;
    font-weight: 700;
    text-transform: uppercase;
  }
  .hs-player-list {
    display: grid;
    gap: 0.2rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .hs-player-row-item {
    min-width: 0;
  }
  .hs-player-row {
    width: 100%;
    padding: 0.42rem 0.5rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: var(--hs-radius-sm);
    background: var(--hs-surface-well);
    color: var(--hs-ink);
    font: inherit;
    text-align: left;
  }
  .hs-player-row .num {
    text-align: right;
  }
  .hs-player-row:not(:disabled) {
    cursor: pointer;
  }
  .hs-player-row:not(:disabled):hover {
    border-color: color-mix(in oklab, var(--hs-rim) 45%, var(--hs-line));
    background: color-mix(in oklab, var(--hs-rim) 8%, transparent);
  }
  .hs-player-row:focus-visible {
    outline: 2px solid var(--hs-select);
    outline-offset: 1px;
  }
  .hs-player-row:disabled {
    opacity: 0.72;
  }
  .hs-player-cell-name {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    min-width: 0;
  }
  .hs-player-face {
    display: inline-grid;
    flex: none;
    place-items: center;
    width: 2rem;
    height: 2rem;
    overflow: hidden;
    border-radius: 999px;
    background: rgb(18 21 30 / 0.9);
  }
  .hs-player-copy {
    display: grid;
    gap: 0.04rem;
    min-width: 0;
  }
  .hs-player-name-line {
    display: flex;
    align-items: center;
    gap: 0.28rem;
    min-width: 0;
  }
  .hs-player-name {
    overflow: hidden;
    font-size: 0.73rem;
    font-weight: 700;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .hs-injury-badge {
    flex: none;
    padding: 0.04rem 0.22rem;
    border-radius: 0.16rem;
    background: rgb(239 77 77 / 0.18);
    color: #fca5a5;
    font-size: 0.5rem;
    font-weight: 700;
  }
  .hs-player-sub {
    overflow: hidden;
    color: var(--hs-muted);
    font-size: 0.58rem;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .hs-player-cell,
  .hs-player-stat {
    min-width: 0;
    font-family: var(--hs-font-mono);
    font-size: 0.64rem;
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
  .hs-player-chevron {
    justify-self: end;
    color: var(--hs-dim);
  }
  .hs-player-row:hover .hs-player-chevron {
    color: var(--hs-ink);
  }
  .hs-cell-min {
    color: var(--hs-muted);
  }
  .hs-impact-list {
    display: grid;
    gap: 0.25rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .hs-impact-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 4rem 4rem 4rem 1rem;
    align-items: center;
    gap: 0.45rem;
    padding: 0.42rem 0.5rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: var(--hs-radius-sm);
    background: var(--hs-surface-well);
  }
  .hs-impact-row:last-child {
    border-bottom: 1px solid var(--hs-line-soft);
  }
  .hs-impact-profile,
  .hs-impact-main {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    min-width: 0;
    border: 0;
    background: transparent;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .hs-impact-main:hover,
  .hs-impact-profile:hover {
    color: var(--hs-ink);
  }
  .hs-impact-profile:focus-visible,
  .hs-impact-main:focus-visible {
    outline: 2px solid var(--hs-select);
    outline-offset: 2px;
  }
  .hs-impact-face {
    display: inline-grid;
    flex: none;
    place-items: center;
    width: 2rem;
    height: 2rem;
    overflow: hidden;
    border-radius: 999px;
    background: rgb(18 21 30 / 0.9);
  }
  .hs-impact-id {
    display: grid;
    gap: 0.05rem;
    min-width: 0;
  }
  .hs-impact-id strong {
    overflow: hidden;
    font-size: 0.72rem;
    font-weight: 700;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .hs-impact-id span {
    overflow: hidden;
    color: var(--hs-muted);
    font-size: 0.58rem;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .hs-impact-stat {
    display: grid;
    justify-items: end;
    gap: 0.05rem;
    font-family: var(--hs-font-mono);
    font-variant-numeric: tabular-nums;
  }
  .hs-impact-stat span {
    color: var(--hs-dim);
    font-size: 0.52rem;
    text-transform: uppercase;
  }
  .hs-impact-stat strong {
    color: var(--hs-ink);
    font-size: 0.68rem;
  }
  .hs-impact-stat--primary strong {
    font-size: 0.8rem;
  }
  .hs-impact-stat--optional {
    color: var(--hs-muted);
  }
  .hs-impact-chevron {
    color: var(--hs-dim);
  }
  .hs-impact-dialog-portrait {
    display: grid;
    place-items: center;
    width: 4rem;
    height: 4rem;
  }
  .hs-cell-fg {
    color: var(--hs-muted);
  }
  @media (max-width: 760px) {
    .hs-player-table-head {
      display: none;
    }
    .hs-player-row {
      grid-template-columns: minmax(0, 1fr) auto;
    }
    .hs-player-row .hs-player-cell:not(.hs-player-cell-name),
    .hs-player-row .hs-player-stat {
      display: none;
    }
    .hs-headline-strip {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
</style>
