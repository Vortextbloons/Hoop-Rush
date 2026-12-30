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
  import { buildHotSeatTeamStats } from './hot-seat-team-stats.ts';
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

  let impactOrder = $state<'rate' | 'seasonValue'>('rate');
  let selectedPlayerId = $state<string | null>(null);

  const team = $derived(userTeamOf(run));
  const colors = $derived(teamColorsOf(team.teamId));
  const summary = $derived(buildHotSeatTeamStats(run));
  const impact = $derived(buildHotSeatImpact(run));
  const roster = $derived(userRosterOf(run));
  const rosterById = $derived(new Map<string, HotSeatPlayer>(roster.map((player) => [player.playerId, player])));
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

  const headlineKeys = new Set([
    'offensive-rating',
    'defensive-rating',
    'net-rating',
    'pace',
  ]);
  const headlineStats = $derived(summary.advanced.filter((stat) => headlineKeys.has(stat.key)));
  const detailStats = $derived(summary.advanced.filter((stat) => !headlineKeys.has(stat.key)));
  const recordTone = $derived(
    summary.wins > summary.losses ? 'positive' : summary.wins < summary.losses ? 'negative' : 'neutral',
  );

  function statTone(value: string): 'default' | 'primary' | 'negative' {
    if (value.startsWith('+')) return 'primary';
    if (value.startsWith('−')) return 'negative';
    return 'default';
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

    <StatGrid columns={4} mobile={2} class="mt-3">
      {#each headlineStats as stat (stat.key)}
        <StatTile
          label={stat.label}
          value={stat.value}
          note={stat.note}
          surface="tile"
          size="lg"
          tone={statTone(stat.value)}
        />
      {/each}
    </StatGrid>
    <p class="hs-team-stats-footnote">
      Ratings and pace use estimated possessions (FGA + 0.44 FTA + TOV) from your team’s regular-season
      games.
    </p>
  </Panel>

  {#if summary.gamesPlayed === 0}
    <Panel as="section" padding="md" class="hs-glass">
      <EmptyState
        surface="none"
        title="No regular-season games yet"
        message="Sim a game to populate team stats, advanced efficiency, and player impact."
      />
    </Panel>
  {:else}
    <div class="hs-team-stats-columns">
      <Panel as="section" padding="md" class="hs-glass hs-team-stats-panel" aria-label="Team box-score stats">
        <header class="hs-team-stats-panel-head">
          <div>
            <p class="hs-kicker">Box-score output</p>
            <h3 class="hs-heading m-0">Team stats</h3>
          </div>
          <span class="text-xs text-[var(--hs-muted)]">Per game · regular season</span>
        </header>
        <StatGrid columns={3} mobile={2} gap="sm" class="mt-3">
          {#each summary.traditional as stat (stat.key)}
            <StatTile
              label={stat.label}
              value={stat.value}
              note={stat.note}
              surface="tile"
              size="md"
              tone={stat.key === 'point-differential' ? statTone(stat.value) : 'default'}
            />
          {/each}
        </StatGrid>
      </Panel>

      <Panel as="section" padding="md" class="hs-glass hs-team-stats-panel" aria-label="Advanced team stats">
        <header class="hs-team-stats-panel-head">
          <div>
            <p class="hs-kicker">Efficiency &amp; pace</p>
            <h3 class="hs-heading m-0">Advanced stats</h3>
          </div>
          <span class="text-xs text-[var(--hs-muted)]">Regular season</span>
        </header>
        <StatGrid columns={2} mobile={2} gap="sm" class="mt-3">
          {#each detailStats as stat (stat.key)}
            <StatTile
              label={stat.label}
              value={stat.value}
              note={stat.note}
              surface="tile"
              size="md"
            />
          {/each}
        </StatGrid>
      </Panel>
    </div>
  {/if}

  <Panel as="section" padding="md" class="hs-glass hs-team-impact" aria-label="Player impact">
    <header class="hs-team-stats-panel-head">
      <div class="min-w-0">
        <p class="hs-kicker">EPM · LEBRON · DARKO</p>
        <h3 class="hs-heading m-0">Player impact</h3>
        <p class="m-0 mt-1 max-w-prose text-xs text-[var(--hs-muted)]">
          Points added or lost per 100 possessions versus an average rotation player, built from
          recorded lineup pairs.
        </p>
      </div>
      <div class="flex flex-wrap items-center justify-end gap-2">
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
    </header>

    {#if impactRows.length === 0}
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
                    {player.positions.primary} · {row.games} GP{row.sampleMet ? '' : ' · provisional'}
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

  .hs-team-stats-columns {
    display: grid;
    min-width: 0;
    align-items: start;
    gap: 1rem;
  }

  @media (min-width: 1000px) {
    .hs-team-stats-columns {
      grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr);
    }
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
  }

  @media (max-width: 440px) {
    .hs-impact-profile {
      display: none;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .hs-impact-main {
      transition: none;
    }
  }
</style>
