<script lang="ts">
  import type { HotSeatPlayer, HotSeatState } from '@hoop-rush/data-contracts';
  import { buildHotSeatImpact, PLAYER_IMPACT_MIN_POSSESSIONS } from '@hoop-rush/engine';
  import { ChevronRight } from '@lucide/svelte';
  import PlayerImpactDialog from '#lib/components/basketball/PlayerImpactDialog.svelte';
  import PlayerStatsSection from '#lib/components/basketball/PlayerStatsSection.svelte';
  import {
    nextPlayerStatsSort,
    sortPlayerStatRows,
    type PlayerStatColumn,
    type PlayerStatsSort,
  } from '#lib/components/player-stats-table.js';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
  import StatGrid from '#lib/components/ui/StatGrid.svelte';
  import StatTile from '#lib/components/ui/StatTile.svelte';
  import { formatImpact } from '#lib/player-impact.js';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import HotSeatSectionPanel from './HotSeatSectionPanel.svelte';
  import {
    buildHotSeatPlayerProduction,
    buildHotSeatTeamStats,
    type HotSeatPlayerProductionRow,
  } from './hot-seat-team-stats.ts';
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
  // Natural rotation order: most minutes first (tap a column to re-sort).
  let playerSort = $state<PlayerStatsSort>({ key: 'min', dir: 'desc' });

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
  // The numbers everyone reads first (net rating + points) sit at the top of
  // the Team stats panel; possession-based ratings and advanced stats below.
  const ratingStats = $derived(headlineStats.filter((stat) => stat.key !== 'net-rating'));
  const headlinePointStats = $derived(
    summary.traditional.filter((stat) =>
      ['points', 'points-allowed', 'point-differential'].includes(stat.key),
    ),
  );
  const perGameStats = $derived(
    summary.traditional.filter(
      (stat) => !['points', 'points-allowed', 'point-differential'].includes(stat.key),
    ),
  );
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

  const playerColumns: readonly PlayerStatColumn<HotSeatPlayerProductionRow>[] = [
    {
      key: 'gp',
      label: 'GP',
      value: (row) => row.line?.gamesPlayed ?? 0,
      sortValue: (row) => row.line?.gamesPlayed ?? 0,
      align: 'end',
    },
    {
      key: 'pts',
      label: 'PPG',
      value: (row) => (row.line === null ? '—' : oneDecimal(row.line.pointsPerGame)),
      sortValue: (row) => row.line?.pointsPerGame ?? -1,
      align: 'end',
      cellClass: 'ui-stats-value-strong hs-pts-cell',
    },
    {
      key: 'min',
      label: 'MIN',
      value: (row) => (row.line === null ? '—' : oneDecimal(row.line.minutesPerGame)),
      sortValue: (row) => row.line?.minutesPerGame ?? -1,
      align: 'end',
      hideBelow: 'sm',
    },
    {
      key: 'reb',
      label: 'RPG',
      value: (row) => (row.line === null ? '—' : oneDecimal(row.line.reboundsPerGame)),
      sortValue: (row) => row.line?.reboundsPerGame ?? -1,
      align: 'end',
    },
    {
      key: 'ast',
      label: 'APG',
      value: (row) => (row.line === null ? '—' : oneDecimal(row.line.assistsPerGame)),
      sortValue: (row) => row.line?.assistsPerGame ?? -1,
      align: 'end',
    },
    {
      key: 'stl',
      label: 'STL',
      value: (row) => (row.line === null ? '—' : oneDecimal(row.line.stealsPerGame)),
      sortValue: (row) => row.line?.stealsPerGame ?? -1,
      align: 'end',
      hideBelow: 'md',
    },
    {
      key: 'blk',
      label: 'BLK',
      value: (row) => (row.line === null ? '—' : oneDecimal(row.line.blocksPerGame)),
      sortValue: (row) => row.line?.blocksPerGame ?? -1,
      align: 'end',
      hideBelow: 'md',
    },
    {
      key: 'ts',
      label: 'TS%',
      value: (row) => pctText(row.tsPct),
      sortValue: (row) => row.tsPct ?? -1,
      align: 'end',
      cellClass: 'hs-ts-cell',
      hideBelow: 'sm',
    },
  ];

  const sortedProductionRows = $derived(
    sortPlayerStatRows(
      productionRows,
      playerColumns,
      playerSort,
      (left, right) =>
        (right.line?.pointsPerGame ?? -1) - (left.line?.pointsPerGame ?? -1) ||
        left.player.displayName.localeCompare(right.player.displayName),
    ),
  );
  const netStat = $derived(headlineStats.find((stat) => stat.key === 'net-rating') ?? null);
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
        <p class="hs-kicker">Player &amp; team stats · {run.seasonKey}</p>
        <h2 class="hs-title m-0">{team.displayName}</h2>
        <p class="m-0 mt-1 text-sm text-[var(--hs-muted)]">
          {summary.gamesPlayed} regular-season {summary.gamesPlayed === 1 ? 'game' : 'games'}
        </p>
      </div>
      <div class="hs-hero-badges">
        <Badge tone={recordTone}>{summary.wins}–{summary.losses}</Badge>
      </div>
    </div>

    {#if summary.gamesPlayed > 0}
      <StatGrid columns={4} mobile={2} gap="sm" class="hs-hero-headline">
        {#if netStat !== null}
          <StatTile
            label="Net rating"
            value={netStat.value}
            note="Offense minus defense, per 100 possessions"
            size="xl"
            tone={statTone(netStat.value)}
          />
        {/if}
        {#each headlinePointStats as stat (stat.key)}
          <StatTile
            label={stat.label}
            value={stat.value}
            note={stat.note}
            size="lg"
            tone={stat.key === 'point-differential' ? statTone(stat.value) : 'default'}
          />
        {/each}
      </StatGrid>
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
      <HotSeatSectionPanel
        class="hs-glass hs-team-stats-panel"
        aria-label="Player stats"
        eyebrow={playerView === 'impact' ? 'EPM · LEBRON · DARKO' : 'Season production'}
        title="Player stats"
        description={playerView === 'impact'
          ? 'Points added or lost per 100 possessions versus an average rotation player, built from recorded lineup pairs.'
          : 'Per-game averages in rotation order — most minutes first. Tap a column to sort, tap a player for their full profile.'}
      >
        {#snippet actions()}
          <SegmentedControl
            label="Player stat view"
            value={playerView}
            onchange={(next) => (playerView = next)}
            options={[
              { value: 'perGame', label: 'Per game' },
              { value: 'impact', label: 'Impact' },
            ]}
          />
        {/snippet}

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
            <div
              class="hs-player-stats-big"
              style="--ui-stats-line:var(--hs-line);--ui-stats-row-line:var(--hs-line-soft);--ui-stats-muted:var(--hs-muted);--ui-stats-player-width:17rem;"
            >
              <PlayerStatsSection
                ariaLabel="Per-game player production"
                surface="none"
                caption="Per-game player production"
                playerLabel="Player"
                rows={sortedProductionRows}
                columns={playerColumns}
                rowKey={(row) => row.player.playerId}
                stickyIdentity
                sort={playerSort}
                onSortChange={(column) =>
                  (playerSort = nextPlayerStatsSort(playerColumns, playerSort, column.key))}
                onrowselected={onOpenProfile !== undefined
                  ? (row) => onOpenProfile(row.player.playerId)
                  : null}
                note="Tap a player for season production, ratings, and contract. Switch to Impact for lineup-based value."
              >
                {#snippet cards()}
                  <ul class="hs-stat-cards" aria-label="Player stats cards">
                    {#each sortedProductionRows as row (row.player.playerId)}
                      {@const player = row.player}
                      {@const line = row.line}
                      {@const health = healthPlayers[player.playerId]}
                      {@const injured = health !== undefined && health.injuryGamesRemaining > 0}
                      <li>
                        <button
                          type="button"
                          class="hs-stat-card"
                          disabled={onOpenProfile === undefined}
                          aria-label={`Open profile for ${player.displayName}`}
                          onclick={() => onOpenProfile?.(player.playerId)}
                        >
                          <span class="hs-stat-card-head">
                            <span class="hs-player-face">
                              <PlayerPortrait
                                playerId={player.playerId}
                                displayName={player.displayName}
                                variant="circle"
                              />
                            </span>
                            <span class="hs-stat-card-id">
                              <strong>
                                {player.displayName}
                                {#if injured}
                                  <span class="hs-injury-badge">
                                    {health.injurySeverity === 'season-ending'
                                      ? 'SEASON-ENDING'
                                      : `OUT ${health.injuryGamesRemaining}G`}
                                  </span>
                                {/if}
                              </strong>
                              <span>
                                {player.positions.primary} · Age {player.age} · {line?.gamesPlayed ??
                                  0} GP
                              </span>
                            </span>
                            <span class="hs-stat-card-pts">
                              <span>PTS</span>
                              <strong>
                                {line === null ? '—' : oneDecimal(line.pointsPerGame)}
                              </strong>
                            </span>
                          </span>
                          <span class="hs-stat-card-grid">
                            <span>
                              <em>MIN</em><strong>
                                {line === null ? '—' : oneDecimal(line.minutesPerGame)}
                              </strong>
                            </span>
                            <span>
                              <em>REB</em><strong>
                                {line === null ? '—' : oneDecimal(line.reboundsPerGame)}
                              </strong>
                            </span>
                            <span>
                              <em>AST</em><strong>
                                {line === null ? '—' : oneDecimal(line.assistsPerGame)}
                              </strong>
                            </span>
                            <span>
                              <em>STL</em><strong>
                                {line === null ? '—' : oneDecimal(line.stealsPerGame)}
                              </strong>
                            </span>
                            <span>
                              <em>BLK</em><strong>
                                {line === null ? '—' : oneDecimal(line.blocksPerGame)}
                              </strong>
                            </span>
                            <span><em>TS%</em><strong>{pctText(row.tsPct)}</strong></span>
                          </span>
                        </button>
                      </li>
                    {/each}
                  </ul>
                {/snippet}
                {#snippet identity(row)}
                  {@const player = row.player}
                  {@const health = healthPlayers[player.playerId]}
                  {@const injured = health !== undefined && health.injuryGamesRemaining > 0}
                  <span class="ui-stats-player">
                    <span class="hs-player-face">
                      <PlayerPortrait
                        playerId={player.playerId}
                        displayName={player.displayName}
                        variant="circle"
                      />
                    </span>
                    <span class="ui-stats-player-text">
                      <span class="ui-stats-player-name">
                        {player.displayName}
                        {#if injured}
                          <span class="hs-injury-badge">
                            {health.injurySeverity === 'season-ending'
                              ? 'SEASON-ENDING'
                              : `OUT ${health.injuryGamesRemaining}G`}
                          </span>
                        {/if}
                      </span>
                      <span class="ui-stats-player-meta">
                        {player.positions.primary} · Age {player.age}
                      </span>
                    </span>
                  </span>
                {/snippet}
              </PlayerStatsSection>
            </div>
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
      </HotSeatSectionPanel>

      <HotSeatSectionPanel
        class="hs-glass hs-team-stats-panel"
        aria-label="Team stats"
        eyebrow="Team totals"
        title="Team stats"
        description="How the team as a whole is playing. Player lines are above."
      >
        {#snippet actions()}
          <span class="text-xs text-[var(--hs-muted)]">Per game · regular season</span>
        {/snippet}

        <p class="hs-team-stats-subhead">Ratings</p>
        <div class="hs-headline-strip" aria-label="Team ratings">
          {#each ratingStats as stat (stat.key)}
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

        <p class="hs-team-stats-subhead">Per game</p>
        <StatGrid columns={3} mobile={2} gap="sm">
          {#each perGameStats as stat (stat.key)}
            <StatTile label={stat.label} value={stat.value} note={stat.note} size="lg" />
          {/each}
        </StatGrid>

        <p class="hs-team-stats-subhead">Advanced</p>
        <StatGrid columns={2} mobile={2} gap="sm">
          {#each detailStats as stat (stat.key)}
            <StatTile label={stat.label} value={stat.value} note={stat.note} size="lg" />
          {/each}
        </StatGrid>
      </HotSeatSectionPanel>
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
  :global(.hs-team-stats-hero),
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
    flex: none;
    place-items: center;
    /* The xl logo box is 4.75rem — the plate must contain it, not clip it. */
    width: 4.9rem;
    height: 4.9rem;
    padding: 0.3rem;
    border: 1px solid var(--hs-line);
    border-radius: 999px;
    background: rgb(243 241 235 / 0.05);
  }
  :global(.hs-hero-headline) {
    margin-top: 0.85rem;
  }
  /* Borderless headline stats divided by hairlines (no tile wells). */
  :global(.hs-hero-headline .ui-stat + .ui-stat) {
    padding-left: 0.9rem;
    border-left: 1px solid var(--hs-line-soft);
  }
  @media (max-width: 640px) {
    :global(.hs-hero-headline .ui-stat:nth-child(odd)) {
      padding-left: 0;
      border-left: 0;
    }
  }
  .hs-hero-badges {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 0.4rem;
  }
  .hs-team-stats-footnote {
    margin: 0;
    color: var(--hs-muted);
    font-size: 0.8rem;
    line-height: 1.45;
  }
  .hs-headline-strip {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
  /* Borderless headline readouts with hairline dividers (no wells). */
  .hs-headline-cell {
    display: grid;
    gap: 0.12rem;
    padding: 0.25rem 0.1rem;
  }
  .hs-headline-cell + .hs-headline-cell {
    padding-left: 0.9rem;
    border-left: 1px solid var(--hs-line-soft);
  }
  .hs-headline-cell span {
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.72rem;
    font-weight: 700;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }
  .hs-headline-cell strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.5rem;
    font-weight: 800;
    line-height: 1.05;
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
    font-size: 0.72rem;
    font-style: normal;
    line-height: 1.35;
  }
  .hs-team-stats-subhead {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    margin: 0.35rem 0 0;
    color: var(--hs-rim-text);
    font-family: var(--hs-font-display);
    font-size: 1.2rem;
    font-weight: 800;
    letter-spacing: 0.04em;
    line-height: 1.1;
    text-transform: uppercase;
  }
  .hs-player-impact-tools {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem;
  }
  :global(.hs-team-stats-panel) {
    display: grid;
    gap: 0.8rem;
    min-width: 0;
  }
  .hs-player-face {
    display: inline-grid;
    flex: none;
    place-items: center;
    width: 2.75rem;
    height: 2.75rem;
    overflow: hidden;
    border-radius: 999px;
    background: rgb(18 21 30 / 0.9);
  }
  .hs-injury-badge {
    flex: none;
    padding: 0.1rem 0.35rem;
    border-radius: 999px;
    background: rgb(239 77 77 / 0.18);
    color: #fca5a5;
    font-size: 0.62rem;
    font-weight: 800;
    letter-spacing: 0.03em;
    vertical-align: middle;
  }
  .hs-impact-list {
    display: grid;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .hs-impact-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 5.25rem 5.25rem 5.25rem 1.25rem;
    align-items: center;
    gap: 0.6rem;
    padding: 0.65rem 0.75rem;
    border-bottom: 1px solid var(--hs-line-soft);
  }
  .hs-impact-row:last-child {
    border-bottom: 0;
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
    width: 2.75rem;
    height: 2.75rem;
    overflow: hidden;
    border-radius: 999px;
    background: rgb(18 21 30 / 0.9);
  }
  .hs-impact-id {
    display: grid;
    gap: 0.08rem;
    min-width: 0;
  }
  .hs-impact-id strong {
    overflow: hidden;
    font-family: var(--hs-font-display);
    font-size: 1.1rem;
    font-weight: 800;
    line-height: 1.1;
    letter-spacing: 0.01em;
    text-transform: uppercase;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .hs-impact-id span {
    overflow: hidden;
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.72rem;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .hs-impact-stat {
    display: grid;
    justify-items: end;
    gap: 0.08rem;
    font-family: var(--hs-font-mono);
    font-variant-numeric: tabular-nums;
  }
  .hs-impact-stat span {
    color: var(--hs-dim);
    font-size: 0.65rem;
    font-weight: 700;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }
  .hs-impact-stat strong {
    color: var(--hs-ink);
    font-size: 0.98rem;
  }
  .hs-impact-stat--primary strong {
    font-family: var(--hs-font-display);
    font-size: 1.4rem;
    font-weight: 800;
  }
  .hs-impact-stat--optional {
    color: var(--hs-muted);
  }
  :global(.hs-impact-chevron) {
    color: var(--hs-dim);
  }
  .hs-impact-dialog-portrait {
    display: grid;
    place-items: center;
    width: 4rem;
    height: 4rem;
  }
  /* Player table scale-up: the shared table is intentionally compact, so
     this screen (the stats home) overrides it to a readable, gamey size. */
  .hs-player-stats-big :global(.ui-stats-table) {
    min-width: 56rem;
    font-size: 1.02rem;
  }
  .hs-player-stats-big :global(.ui-stats-table th),
  .hs-player-stats-big :global(.ui-stats-table td) {
    padding: 0.72rem 0.85rem;
  }
  .hs-player-stats-big :global(.ui-stats-table thead th) {
    font-size: 0.82rem;
    letter-spacing: 0.09em;
  }
  .hs-player-stats-big :global(.ui-stats-sort) {
    min-height: 2.25rem;
    padding: 0.2rem 0.3rem;
    font-size: inherit;
  }
  .hs-player-stats-big :global(.ui-stats-player-name) {
    font-size: 1.18rem;
  }
  .hs-player-stats-big :global(.ui-stats-player-meta) {
    font-size: 0.78rem;
  }
  .hs-player-stats-big :global(td.hs-pts-cell) {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.4rem;
    font-weight: 800;
    line-height: 1;
  }
  .hs-player-stats-big :global(td.hs-ts-cell) {
    color: var(--hs-rim-text);
    font-family: var(--hs-font-display);
    font-size: 1.22rem;
    font-weight: 800;
    line-height: 1;
    font-variant-numeric: tabular-nums;
  }

  .hs-impact-profile {
    min-height: 2.75rem;
    padding: 0.4rem 0.55rem;
    justify-content: center;
    font-size: 0.85rem;
    font-weight: 700;
  }

  /* Mobile player cards (shown instead of the table at <=639px). */
  .hs-stat-cards {
    display: grid;
    gap: 0.6rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .hs-stat-card {
    display: grid;
    gap: 0.65rem;
    width: 100%;
    padding: 0.8rem 0.85rem;
    border: 1px solid var(--hs-line-soft);
    border-left: 4px solid var(--hs-rim-border);
    border-radius: var(--hs-radius);
    background: var(--hs-surface-well);
    color: var(--hs-ink);
    font: inherit;
    text-align: left;
    cursor: pointer;
    touch-action: manipulation;
  }
  .hs-stat-card:active {
    transform: translateY(1px);
  }
  .hs-stat-card:focus-visible {
    outline: 2px solid var(--hs-select);
    outline-offset: 2px;
  }
  .hs-stat-card:disabled {
    cursor: default;
  }
  .hs-stat-card-head {
    display: flex;
    align-items: center;
    gap: 0.65rem;
    min-width: 0;
  }
  .hs-stat-card-id {
    display: grid;
    min-width: 0;
    gap: 0.1rem;
  }
  .hs-stat-card-id strong {
    overflow: hidden;
    font-family: var(--hs-font-display);
    font-size: 1.2rem;
    font-weight: 800;
    line-height: 1.1;
    letter-spacing: 0.01em;
    text-transform: uppercase;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .hs-stat-card-id > span {
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.72rem;
  }
  .hs-stat-card-pts {
    display: grid;
    flex: none;
    margin-left: auto;
    justify-items: end;
    text-align: right;
  }
  .hs-stat-card-pts > span {
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.65rem;
    font-weight: 700;
    letter-spacing: 0.06em;
  }
  .hs-stat-card-pts strong {
    font-family: var(--hs-font-display);
    font-size: 2rem;
    font-weight: 800;
    line-height: 1;
    font-variant-numeric: tabular-nums;
  }
  .hs-stat-card-grid {
    display: grid;
    grid-template-columns: repeat(6, minmax(0, 1fr));
    gap: 0.4rem;
  }
  .hs-stat-card-grid > span {
    display: grid;
    gap: 0.08rem;
    justify-items: center;
    padding: 0.4rem 0.1rem;
    border-radius: var(--hs-radius-sm);
    background: rgb(243 241 235 / 0.04);
  }
  .hs-stat-card-grid em {
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.62rem;
    font-style: normal;
    font-weight: 700;
    letter-spacing: 0.05em;
  }
  .hs-stat-card-grid strong {
    font-size: 0.98rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
  }

  @media (min-width: 1024px) {
    .hs-player-stats-big :global(.ui-stats-table) {
      font-size: 1.12rem;
    }
    .hs-player-stats-big :global(.ui-stats-player-name) {
      font-size: 1.32rem;
    }
    .hs-player-stats-big :global(td.hs-pts-cell) {
      font-size: 1.6rem;
    }
    .hs-player-stats-big :global(td.hs-ts-cell) {
      font-size: 1.4rem;
    }
    .hs-headline-cell strong {
      font-size: 1.75rem;
    }
  }
  @media (max-width: 760px) {
    .hs-headline-strip {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .hs-impact-row {
      grid-template-columns: minmax(0, 1fr) 4.5rem 1.25rem;
    }
    .hs-impact-stat--optional {
      display: none;
    }
  }
</style>
