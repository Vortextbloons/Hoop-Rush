<script lang="ts">
  import Button from '#lib/components/ui/Button.svelte';
  import type { UniversePlayer, UniverseState } from '@hoop-rush/data-contracts';
  import { buildUniverseImpact, PLAYER_IMPACT_MIN_POSSESSIONS } from '@hoop-rush/engine';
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
  import FranchiseUniverseSectionPanel from './FranchiseUniverseSectionPanel.svelte';
  import { buildUniverseTeamStats } from './universe-team-stats.ts';
  import FranchiseUniversePlayerProduction from './FranchiseUniversePlayerProduction.svelte';
  import {
    teamColorsOf,
    teamIdentityOf,
    userRosterOf,
    userTeamOf,
  } from './universe-presentation.js';

  let {
    run,
    onOpenProfile,
  }: {
    run: UniverseState;
    onOpenProfile?: (playerId: string) => void;
  } = $props();

  let playerView = $state<'perGame' | 'impact'>('perGame');
  let impactOrder = $state<'rate' | 'seasonValue'>('rate');
  let selectedPlayerId = $state<string | null>(null);

  const team = $derived(userTeamOf(run));
  const colors = $derived(teamColorsOf(team.teamId));
  const summary = $derived(buildUniverseTeamStats(run));
  const impact = $derived(buildUniverseImpact(run));
  const roster = $derived(userRosterOf(run));
  const rosterById = $derived(
    new Map<string, UniversePlayer>(roster.map((player) => [player.playerId, player])),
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
      <FranchiseUniverseSectionPanel
        class="hs-glass hs-team-stats-panel"
        aria-label="Player stats"
        eyebrow={playerView === 'impact' ? 'EPM · LEBRON · DARKO' : 'Season production'}
        title="Player stats"
        description={playerView === 'impact'
          ? 'Points added or lost per 100 possessions versus an average rotation player, built from recorded lineup pairs.'
          : 'Per-game averages, scoring-first by default. Re-sort with Sort by or a column tap; tap a player for their full profile.'}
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
          <FranchiseUniversePlayerProduction
            {run}
            players={roster}
            {healthPlayers}
            {onOpenProfile}
            ariaLabel="Per-game player production"
            note="Tap a player for season production, ratings, and contract. Switch to Impact for lineup-based value."
          />
        {:else if impactRows.length === 0}
          <EmptyState
            surface="none"
            title="Impact needs lineup facts"
            message="Sim regular-season games to record lineups. Player impact appears here as games are played."
          />
        {:else}
          <ul class="grid m-0 p-0 list-none">
            {#each impactRows as row (row.player.playerId)}
              {@const player = rosterById.get(row.player.playerId)}
              {#if player !== undefined}
                <li class="hs-impact-row">
                  <Button
                    variant="surface"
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
                  </Button>
                  {#if onOpenProfile !== undefined}
                    <Button
                      variant="surface"
                      class="hs-impact-profile"
                      aria-label={`Open roster profile for ${player.displayName}`}
                      onclick={() => onOpenProfile?.(player.playerId)}
                    >
                      Profile
                    </Button>
                  {/if}
                </li>
              {/if}
            {/each}
          </ul>
          <p class="hs-team-stats-footnote m-0 text-[var(--hs-muted)] hs-type-ui">
            Provisional rows are below {PLAYER_IMPACT_MIN_POSSESSIONS} independent possessions. Tap a
            player for the model breakdown, box-score percentiles, and game-by-game net rating.
          </p>
        {/if}
      </FranchiseUniverseSectionPanel>

      <FranchiseUniverseSectionPanel
        class="hs-glass hs-team-stats-panel"
        aria-label="Team stats"
        eyebrow="Team totals"
        title="Team stats"
        description="How the team as a whole is playing. Player lines are above."
      >
        {#snippet actions()}
          <span class="text-xs text-[var(--hs-muted)]">Per game · regular season</span>
        {/snippet}

        <p
          class="hs-team-stats-subhead flex flex-wrap items-center justify-between gap-2 font-display font-extrabold uppercase"
        >
          Ratings
        </p>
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
        <p class="hs-team-stats-footnote m-0 text-[var(--hs-muted)] hs-type-ui">
          Ratings and pace use estimated possessions (FGA + 0.44 FTA + TOV) from your team’s
          regular-season games.
        </p>

        <p
          class="hs-team-stats-subhead flex flex-wrap items-center justify-between gap-2 font-display font-extrabold uppercase"
        >
          Per game
        </p>
        <StatGrid columns={3} mobile={2} gap="sm">
          {#each perGameStats as stat (stat.key)}
            <StatTile label={stat.label} value={stat.value} note={stat.note} size="lg" />
          {/each}
        </StatGrid>

        <p
          class="hs-team-stats-subhead flex flex-wrap items-center justify-between gap-2 font-display font-extrabold uppercase"
        >
          Advanced
        </p>
        <StatGrid columns={2} mobile={2} gap="sm">
          {#each detailStats as stat (stat.key)}
            <StatTile label={stat.label} value={stat.value} note={stat.note} size="lg" />
          {/each}
        </StatGrid>
      </FranchiseUniverseSectionPanel>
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
    width: 4.9rem;
    height: 4.9rem;
  }

  .hs-team-stats-logo :global(.team-logo) {
    width: 100%;
    height: 100%;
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
    margin: 0.35rem 0 0;
    color: var(--hs-rim-text);
    font-size: 1.2rem;
    letter-spacing: 0.04em;
    line-height: 1.1;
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
  :global(.hs-impact-profile),
  :global(.hs-impact-main) {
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
  :global(.hs-impact-main:hover),
  :global(.hs-impact-profile:hover) {
    color: var(--hs-ink);
  }
  :global(.hs-impact-profile:focus-visible),
  :global(.hs-impact-main:focus-visible) {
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
  :global(.hs-impact-profile) {
    min-height: 2.75rem;
    padding: 0.4rem 0.55rem;
    justify-content: center;
    font-size: 0.85rem;
    font-weight: 700;
  }

  @media (min-width: 1024px) {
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
