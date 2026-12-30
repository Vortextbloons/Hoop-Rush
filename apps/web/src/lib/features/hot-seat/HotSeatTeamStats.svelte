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
  import HotSeatPortrait from './HotSeatPortrait.svelte';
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
                          <HotSeatPortrait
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
                              </span
                              >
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
                      <HotSeatPortrait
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
        <HotSeatPortrait
          playerId={selectedPlayer.playerId}
          displayName={selectedPlayer.displayName}
          variant="circle"
        />
      </span>
    {/snippet}
  </PlayerImpactDialog>
{/if}

<style>
  .hs-team-stats-hero {
    border-top: 2px solid color-mix(in oklab, var(--team-primary) 82%, var(--hs-ink));
    background:
      radial-gradient(
        62% 130% at 6% 0%,
        color-mix(in oklab, var(--team-primary) 22%, transparent) 0%,
        transparent 62%
      ),
      linear-gradient(180deg, var(--hs-surface-2) 0%, var(--hs-surface-1) 100%);
  }

  .hs-team-stats-hero-top {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.75rem;
  }

  .hs-team-stats-logo {
    display: grid;
    place-items: center;
    flex: none;
    padding: 0.35rem;
  }

  .hs-team-stats-footnote {
    margin: 0.7rem 0 0;
    color: var(--hs-dim);
    font-size: 0.72rem;
    line-height: 1.4;
  }

  .hs-team-stats-main {
    display: grid;
    min-width: 0;
    align-items: start;
    gap: 1rem;
  }

  @media (min-width: 1100px) {
    .hs-team-stats-main {
      grid-template-columns: minmax(19rem, 0.85fr) minmax(0, 1.35fr);
    }
  }

  .hs-headline-strip {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 0.35rem;
    margin-top: 0.85rem;
  }

  .hs-headline-cell {
    display: grid;
    gap: 0.08rem;
    min-width: 0;
    padding: 0.45rem 0.6rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: var(--hs-radius-sm);
    background: var(--hs-surface-well);
  }

  .hs-headline-cell span {
    overflow: hidden;
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.5625rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-overflow: ellipsis;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .hs-headline-cell strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.35rem;
    font-weight: 800;
    line-height: 0.95;
    font-variant-numeric: tabular-nums;
  }

  .hs-headline-cell strong.is-positive {
    color: var(--hs-good);
  }

  .hs-headline-cell strong.is-negative {
    color: var(--hs-bad);
  }

  .hs-headline-cell em {
    overflow: hidden;
    color: var(--hs-muted);
    font-size: 0.625rem;
    font-style: normal;
    line-height: 1.2;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hs-team-stats-subhead {
    margin: 0.95rem 0 0.5rem;
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.625rem;
    font-weight: 700;
    letter-spacing: 0.07em;
    text-transform: uppercase;
  }

  .hs-player-impact-tools {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    margin-top: 0.8rem;
  }

  .hs-team-stats-panel {
    min-width: 0;
  }

  .hs-team-stats-panel-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: 0.5rem 0.9rem;
  }

  .hs-player-table {
    margin-top: 0.8rem;
    overflow: hidden;
    border: 1px solid var(--hs-line);
    border-radius: 0.35rem;
    background: rgb(8 10 14 / 0.55);
    /* Player, GP, MIN, PPG, RPG, APG, FG%, chevron — one track per cell. */
    --hs-player-cols: minmax(0, 1fr) 2.4rem 2.9rem 3rem 3rem 3rem 3.6rem 1.25rem;
  }

  .hs-player-table-head,
  .hs-player-row {
    display: grid;
    grid-template-columns: var(--hs-player-cols);
    align-items: center;
    gap: 0.4rem;
    min-width: 0;
  }

  .hs-player-table-head {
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

  .hs-player-table-head .num,
  .hs-player-row .num {
    text-align: right;
  }

  .hs-player-list {
    display: grid;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .hs-player-row-item {
    border-bottom: 1px solid var(--hs-line-soft);
  }

  .hs-player-row-item:last-child {
    border-bottom: 0;
  }

  .hs-player-row {
    width: 100%;
    min-height: 2.65rem;
    padding: 0.3rem 0.55rem;
    border: 0;
    background: transparent;
    color: var(--hs-ink);
    font: inherit;
    text-align: left;
    cursor: pointer;
    touch-action: manipulation;
    transition: background-color 120ms ease;
  }

  .hs-player-row:not(:disabled):hover {
    background: color-mix(in oklab, var(--team-primary) 9%, transparent);
  }

  .hs-player-row:focus-visible {
    outline: 2px solid var(--hs-rim);
    outline-offset: -2px;
  }

  .hs-player-row:disabled {
    cursor: default;
  }

  .hs-player-cell-name {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    min-width: 0;
  }

  .hs-player-face {
    display: block;
    width: 2.05rem;
    height: 2.05rem;
    flex: none;
    overflow: hidden;
    border: 1px solid var(--hs-line);
    border-radius: 999px;
    background: var(--hs-surface-2);
  }

  .hs-player-copy {
    display: grid;
    min-width: 0;
    gap: 0.06rem;
  }

  .hs-player-name-line {
    display: flex;
    min-width: 0;
    align-items: center;
    gap: 0.35rem;
  }

  .hs-player-name {
    overflow: hidden;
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

  .hs-player-sub {
    overflow: hidden;
    color: var(--hs-muted);
    font-size: 0.65rem;
    line-height: 1.2;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }

  .hs-player-cell {
    min-width: 0;
    color: var(--hs-ink);
    font-family: var(--hs-font-mono);
    font-size: 0.68rem;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }

  .hs-player-stat {
    font-weight: 700;
  }

  .hs-player-chevron {
    display: grid;
    place-items: center;
    color: var(--hs-dim);
    transition:
      color 120ms ease,
      transform 120ms ease;
  }

  .hs-player-row:hover .hs-player-chevron {
    color: var(--hs-ink);
    transform: translateX(2px);
  }

  .hs-impact-list {
    display: grid;
    margin: 0.8rem 0 0;
    padding: 0;
    list-style: none;
  }

  .hs-impact-row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    border-bottom: 1px solid var(--hs-line-soft);
  }

  .hs-impact-row:last-child {
    border-bottom: 0;
  }

  .hs-impact-main {
    display: grid;
    grid-template-columns: 2.35rem minmax(0, 1fr) repeat(4, auto) 1rem;
    align-items: center;
    gap: 0.65rem;
    flex: 1 1 auto;
    min-width: 0;
    padding: 0.55rem 0.4rem;
    border: 0;
    border-radius: var(--hs-radius-sm);
    background: transparent;
    color: var(--hs-ink);
    font: inherit;
    text-align: left;
    cursor: pointer;
    touch-action: manipulation;
    transition: background-color 120ms ease;
  }

  .hs-impact-main:hover {
    background: color-mix(in oklab, var(--team-primary) 10%, transparent);
  }

  .hs-impact-main:focus-visible,
  .hs-impact-profile:focus-visible {
    outline: 2px solid var(--hs-select);
    outline-offset: -2px;
  }

  .hs-impact-face {
    width: 2.35rem;
    height: 2.35rem;
    overflow: hidden;
    border: 1px solid var(--hs-line);
    border-radius: 999px;
    background: var(--hs-surface-2);
  }

  .hs-impact-id {
    display: grid;
    gap: 0.1rem;
    min-width: 0;
  }

  .hs-impact-id strong {
    overflow: hidden;
    font-size: 0.9rem;
    font-weight: 700;
    line-height: 1.2;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hs-impact-id span {
    overflow: hidden;
    color: var(--hs-muted);
    font-size: 0.72rem;
    font-variant-numeric: tabular-nums;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hs-impact-stat {
    display: grid;
    justify-items: end;
    gap: 0.08rem;
    min-width: 3.2rem;
    line-height: 1;
  }

  .hs-impact-stat span {
    color: var(--hs-dim);
    font-size: 0.6rem;
    font-weight: 600;
    letter-spacing: 0.02em;
  }

  .hs-impact-stat strong {
    font-family: var(--hs-font-display);
    font-size: 1.05rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
  }

  .hs-impact-stat--primary strong {
    font-size: 1.2rem;
  }

  .hs-impact-stat strong.is-positive {
    color: var(--hs-good);
  }

  .hs-impact-stat strong.is-negative {
    color: var(--hs-bad);
  }

  .hs-impact-chevron {
    color: var(--hs-dim);
  }

  .hs-impact-profile {
    flex: none;
    padding: 0.3rem 0.55rem;
    border: 1px solid var(--hs-line);
    border-radius: var(--hs-radius-sm);
    background: transparent;
    color: var(--hs-muted);
    font-size: 0.7rem;
    font-weight: 600;
    cursor: pointer;
  }

  .hs-impact-profile:hover {
    color: var(--hs-ink);
    border-color: var(--hs-line-strong);
  }

  .hs-impact-dialog-portrait {
    display: block;
    width: 2.75rem;
    height: 2.75rem;
    flex: none;
    overflow: hidden;
    border: 1px solid var(--hs-line);
    border-radius: 999px;
  }

  @media (max-width: 760px) {
    .hs-impact-main {
      grid-template-columns: 2.25rem minmax(0, 1fr) auto 1rem;
      gap: 0.5rem;
    }

    .hs-impact-stat--optional {
      display: none;
    }

    /* MIN and FG% hidden: Player, GP, PPG, RPG, APG, chevron. */
    .hs-player-table {
      --hs-player-cols: minmax(0, 1fr) 2.6rem 2.8rem 2.8rem 2.8rem 1.25rem;
    }

    .hs-cell-min,
    .hs-cell-fg {
      display: none;
    }
  }

  @media (max-width: 560px) {
    .hs-headline-strip {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  @media (max-width: 480px) {
    .hs-player-table {
      --hs-player-cols: minmax(0, 1fr) 2.3rem 2.3rem 2.3rem 2.3rem 1rem;
    }

    .hs-player-table-head,
    .hs-player-row {
      gap: 0.3rem;
      padding-inline: 0.42rem;
    }

    .hs-player-cell {
      font-size: 0.62rem;
    }

    .hs-player-table-head {
      font-size: 0.5rem;
      letter-spacing: 0.04em;
    }

    .hs-player-face {
      width: 1.8rem;
      height: 1.8rem;
    }

    .hs-player-name {
      font-size: 0.76rem;
    }

    .hs-player-sub {
      font-size: 0.6rem;
    }
  }

  @media (max-width: 440px) {
    .hs-impact-profile {
      display: none;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .hs-impact-main,
    .hs-player-row,
    .hs-player-chevron {
      transition: none;
    }
  }

  /* hs-desktop-scale: desktop scale-up (>=1024px) — larger type, airier rows,
     and bigger player wells. Mobile keeps the compact sizes above. */
  @media (min-width: 1024px) {
    .hs-team-stats-hero-top {
      gap: 0.915rem;
    }
    .hs-team-stats-logo {
      padding: 0.427rem;
    }
    .hs-team-stats-footnote {
      font-size: 0.9144rem;
    }
    .hs-team-stats-main {
      gap: 1.22rem;
    }
    .hs-headline-strip {
      gap: 0.427rem;
    }
    .hs-headline-cell {
      gap: 0.0976rem;
      padding: 0.549rem 0.732rem;
    }
    .hs-headline-cell span {
      font-size: 0.7425rem;
    }
    .hs-headline-cell strong {
      font-size: 1.512rem;
    }
    .hs-headline-cell em {
      font-size: 0.7937rem;
    }
    .hs-team-stats-subhead {
      font-size: 0.7937rem;
    }
    .hs-player-impact-tools {
      gap: 0.61rem;
    }
    .hs-team-stats-panel-head {
      gap: 0.61rem 1.098rem;
    }
    .hs-player-table-head,
    .hs-player-row {
      gap: 0.488rem;
    }
    .hs-player-table-head {
      padding: 0.4636rem 0.671rem;
      font-size: 0.7425rem;
    }
    .hs-player-row {
      padding: 0.366rem 0.671rem;
    }
    .hs-player-cell-name {
      gap: 0.61rem;
    }
    .hs-player-face {
      width: 2.542rem;
      height: 2.542rem;
    }
    .hs-player-copy {
      gap: 0.0732rem;
    }
    .hs-player-name-line {
      gap: 0.427rem;
    }
    .hs-player-name {
      font-size: 1.0004rem;
    }
    .hs-injury-badge {
      padding: 0.0732rem 0.3416rem;
      font-size: 0.7425rem;
    }
    .hs-player-sub {
      font-size: 0.8255rem;
    }
    .hs-player-cell {
      font-size: 0.8636rem;
    }
    .hs-impact-row {
      gap: 0.61rem;
    }
    .hs-impact-main {
      gap: 0.793rem;
      padding: 0.671rem 0.488rem;
    }
    .hs-impact-face {
      width: 2.914rem;
      height: 2.914rem;
    }
    .hs-impact-id {
      gap: 0.122rem;
    }
    .hs-impact-id strong {
      font-size: 1.062rem;
    }
    .hs-impact-id span {
      font-size: 0.9144rem;
    }
    .hs-impact-stat {
      gap: 0.0976rem;
    }
    .hs-impact-stat span {
      font-size: 0.792rem;
    }
    .hs-impact-stat strong {
      font-size: 1.239rem;
    }
    .hs-impact-stat--primary strong {
      font-size: 1.344rem;
    }
    .hs-impact-profile {
      padding: 0.366rem 0.671rem;
      font-size: 0.889rem;
    }
    .hs-impact-dialog-portrait {
      width: 3.41rem;
      height: 3.41rem;
    }
  }
</style>
