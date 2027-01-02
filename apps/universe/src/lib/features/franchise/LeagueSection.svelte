<script lang="ts">
  import type { UniverseGameSummary } from '@hoop-rush/data-contracts';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
  import StandingsTable from '#lib/components/basketball/StandingsTable.svelte';
  import TeamBadge from '#lib/components/basketball/TeamBadge.svelte';
  import type { FranchiseController } from '#lib/franchise/app-controller.svelte.ts';
  import BoxScoreTable from './BoxScoreTable.svelte';
  import {
    awardRows,
    gameById,
    playerStatRows,
    playoffSeriesRows,
    standingsRowsForTable,
    teamNameOf,
    teamStatRows,
  } from './view-models.ts';

  let { controller }: { controller: FranchiseController } = $props();

  const run = $derived(controller.state);
  const stats = $derived(run === null ? [] : playerStatRows(run));
  const teamStats = $derived(run === null ? [] : teamStatRows(run));
  const series = $derived(run === null ? [] : playoffSeriesRows(run));
  const awards = $derived(run === null ? [] : awardRows(run));
  const userGames = $derived(
    (run?.season.games ?? []).filter((game) => game.homeTeamId === run?.userTeamId || game.awayTeamId === run?.userTeamId),
  );

  let eastRows = $state<ReturnType<typeof standingsRowsForTable>>([]);
  let westRows = $state<ReturnType<typeof standingsRowsForTable>>([]);
  let standingsError = $state<string | null>(null);
  let statsScope = $state<'league' | 'user'>('league');
  let statQuery = $state('');
  let selectedGameId = $state<string | null>(null);

  const visibleStats = $derived(
    stats.filter((row) => {
      if (statsScope === 'user' && row.teamId !== run?.userTeamId) return false;
      const query = statQuery.trim().toLowerCase();
      if (query !== '' && !row.displayName.toLowerCase().includes(query)) return false;
      return true;
    }),
  );
  const selectedGame: UniverseGameSummary | null = $derived(
    run !== null && selectedGameId !== null ? (gameById(run, selectedGameId) ?? null) : null,
  );
  const leaders = $derived(stats.slice(0, 5));

  $effect(() => {
    const revision = controller.state?.revision;
    if (revision === undefined) return;
    void loadStandings(revision);
  });

  async function loadStandings(revision: number): Promise<void> {
    standingsError = null;
    try {
      const standings = await controller.query('standings');
      if (controller.state?.revision !== revision || standings === null) return;
      const userTeamId = controller.state.userTeamId;
      eastRows = standingsRowsForTable(standings.east, userTeamId);
      westRows = standingsRowsForTable(standings.west, userTeamId);
    } catch (error) {
      if (controller.state?.revision === revision) {
        standingsError = error instanceof Error ? error.message : 'Standings could not be loaded.';
      }
    }
  }

  function pctText(value: number | null): string {
    return value === null ? '—' : `${value.toFixed(1)}%`;
  }
</script>

{#if run !== null}
  <div class="grid gap-4">
    <Panel as="section" padding="none" aria-label="Standings">
      {#if standingsError !== null}
        <div class="p-4">
          <Alert tone="warning" title="Standings unavailable">{standingsError}</Alert>
        </div>
      {:else}
        <StandingsTable east={eastRows} west={westRows} userTeamId={run.userTeamId} />
      {/if}
    </Panel>

    <Panel as="section" padding="md" aria-label="Player statistics">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <h3 class="font-display text-xl font-bold tracking-tight uppercase">Player stats</h3>
        <div class="flex flex-wrap items-center gap-2">
          <SegmentedControl
            label="Stats scope"
            value={statsScope}
            options={[
              { value: 'league', label: 'League' },
              { value: 'user', label: 'My team' },
            ]}
            onchange={(value) => (statsScope = value as 'league' | 'user')}
          />
          <label class="text-sm">
            <span class="sr-only">Filter players</span>
            <input class="search-input" type="search" placeholder="Filter players…" bind:value={statQuery} />
          </label>
        </div>
      </div>

      {#if visibleStats.length === 0}
        <EmptyState
          title="No player stats yet"
          message={stats.length === 0 ? 'Stats appear once games have been played.' : 'No players match that filter.'}
          surface="none"
        />
      {:else}
        <div class="table-scroll mt-3">
          <table>
            <caption class="sr-only">Player season statistics</caption>
            <thead>
              <tr>
                <th scope="col">Player</th>
                <th scope="col">Team</th>
                <th scope="col">GP</th>
                <th scope="col">PPG</th>
                <th scope="col">RPG</th>
                <th scope="col">APG</th>
                <th scope="col">SPG</th>
                <th scope="col">BPG</th>
                <th scope="col">TO</th>
                <th scope="col">FG%</th>
                <th scope="col">3PT%</th>
                <th scope="col">FT%</th>
              </tr>
            </thead>
            <tbody>
              {#each visibleStats.slice(0, 100) as row (row.playerId)}
                <tr data-user={row.teamId === run.userTeamId || undefined}>
                  <td>{row.displayName}</td>
                  <td>{row.teamName}</td>
                  <td>{row.gamesPlayed}</td>
                  <td>{row.pointsPerGame.toFixed(1)}</td>
                  <td>{row.reboundsPerGame.toFixed(1)}</td>
                  <td>{row.assistsPerGame.toFixed(1)}</td>
                  <td>{row.stealsPerGame.toFixed(1)}</td>
                  <td>{row.blocksPerGame.toFixed(1)}</td>
                  <td>{row.turnoversPerGame.toFixed(1)}</td>
                  <td>{pctText(row.fgPct)}</td>
                  <td>{pctText(row.tpPct)}</td>
                  <td>{pctText(row.ftPct)}</td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      {/if}
    </Panel>

    <Panel as="section" padding="md" aria-label="Team statistics">
      <h3 class="font-display text-xl font-bold tracking-tight uppercase">Team stats</h3>
      {#if teamStats.length === 0}
        <EmptyState title="No team stats yet" message="Team totals appear once games have been played." surface="none" />
      {:else}
        <div class="table-scroll mt-3">
          <table>
            <caption class="sr-only">Team season statistics</caption>
            <thead>
              <tr>
                <th scope="col">Team</th>
                <th scope="col">GP</th>
                <th scope="col">W-L</th>
                <th scope="col">PF</th>
                <th scope="col">PA</th>
                <th scope="col">Diff</th>
                <th scope="col">FG</th>
                <th scope="col">3PT</th>
                <th scope="col">Reb</th>
                <th scope="col">Ast</th>
              </tr>
            </thead>
            <tbody>
              {#each teamStats as row (row.teamId)}
                <tr data-user={row.teamId === run.userTeamId || undefined}>
                  <td>
                    <span class="inline-flex items-center gap-1.5">
                      <TeamBadge franchiseId={row.teamId} displayName={row.displayName} size="sm" />
                      {row.displayName}
                    </span>
                  </td>
                  <td>{row.gamesPlayed}</td>
                  <td>{row.wins}-{row.losses}</td>
                  <td>{row.pointsFor}</td>
                  <td>{row.pointsAgainst}</td>
                  <td>{row.pointDifferential > 0 ? `+${row.pointDifferential}` : row.pointDifferential}</td>
                  <td>{row.fieldGoals === null ? '—' : `${row.fieldGoals.made}-${row.fieldGoals.attempted}`}</td>
                  <td>{row.threes === null ? '—' : `${row.threes.made}-${row.threes.attempted}`}</td>
                  <td>{row.rebounds ?? '—'}</td>
                  <td>{row.assists ?? '—'}</td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      {/if}
    </Panel>

    <Panel as="section" padding="md" aria-label="Playoffs">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h3 class="font-display text-xl font-bold tracking-tight uppercase">Playoffs</h3>
        {#if run.playoffs?.championTeamId != null}
          <Badge tone="accent">Champion: {teamNameOf(run, run.playoffs.championTeamId)}</Badge>
        {/if}
        {#if run.playoffs?.userFinish != null}
          <Badge tone="neutral">Your finish: {run.playoffs.userFinish.replaceAll('-', ' ')}</Badge>
        {/if}
      </div>
      {#if series.length === 0}
        <EmptyState title="No playoff series yet" message="The bracket fills in once the regular season ends." surface="none" />
      {:else}
        <ul class="series-list">
          {#each series as row (row.seriesId)}
            <li data-user={row.involvesUser || undefined}>
              <span class="min-w-0 flex-1">
                <span class="block text-sm text-muted-foreground">{row.roundLabel}</span>
                <span class="font-semibold">
                  #{row.highSeed}
                  {row.highName} vs #{row.lowSeed}
                  {row.lowName}
                </span>
              </span>
              {#if row.leaderTeamId !== null}
                <Badge tone={row.leaderTeamId === run.userTeamId ? 'primary' : 'neutral'}>
                  {row.leaderTeamId === row.highTeamId ? row.highName : row.lowName} leads {Math.max(row.highWins, row.lowWins)}-{Math.min(
                    row.highWins,
                    row.lowWins,
                  )}
                </Badge>
              {:else}
                <Badge tone="neutral">Tied {row.highWins}-{row.lowWins}</Badge>
              {/if}
              {#if row.complete}<Badge tone="positive">Final</Badge>{/if}
            </li>
          {/each}
        </ul>
      {/if}
    </Panel>

    <Panel as="section" padding="md" aria-label="Awards and leaders">
      <h3 class="font-display text-xl font-bold tracking-tight uppercase">Awards &amp; scoring leaders</h3>
      {#if awards.length === 0}
        <p class="mt-2 text-sm text-muted-foreground">End-of-season awards are handed out once the season is complete.</p>
      {:else}
        <ul class="award-list">
          {#each awards as award (award.awardId + award.title)}
            <li>
              <span class="font-semibold">{award.title}</span>
              <span class="text-muted-foreground">
                — {award.displayName ?? 'To be decided'}{award.teamName === null ? '' : ` (${award.teamName})`}
              </span>
              <span class="block text-sm text-muted-foreground">{award.statLine}</span>
              {#if award.userTeam}<Badge tone="primary">Your team</Badge>{/if}
            </li>
          {/each}
        </ul>
      {/if}
      {#if leaders.length > 0}
        <h4 class="font-display mt-4 text-lg font-bold tracking-tight uppercase">Scoring leaders</h4>
        <ol class="leader-list">
          {#each leaders as row, index (row.playerId)}
            <li>
              <Badge tone="neutral">#{index + 1}</Badge>
              <span class="font-semibold">{row.displayName}</span>
              <span class="text-muted-foreground">({row.teamName})</span>
              <span>{row.pointsPerGame.toFixed(1)} PPG</span>
            </li>
          {/each}
        </ol>
      {/if}
    </Panel>

    <Panel as="section" padding="md" aria-label="Your results">
      <h3 class="font-display text-xl font-bold tracking-tight uppercase">Your results</h3>
      {#if userGames.length === 0}
        <EmptyState title="No games played yet" message="Results will show up here as the season unfolds." surface="none" />
      {:else}
        <div class="table-scroll mt-3">
          <table>
            <caption class="sr-only">Your game results this season</caption>
            <thead>
              <tr
                ><th scope="col">Phase</th><th scope="col">Slot</th><th scope="col">Game</th><th scope="col">Score</th><th scope="col"
                  >Box score</th
                ></tr
              >
            </thead>
            <tbody>
              {#each [...userGames].reverse() as game (game.gameId)}
                {@const home = game.homeTeamId === run.userTeamId}
                {@const won = home ? game.homePoints > game.awayPoints : game.awayPoints > game.homePoints}
                <tr>
                  <td>{game.phase === 'playoff' ? 'Playoffs' : 'Regular'}</td>
                  <td>{game.slot}</td>
                  <td>{home ? 'vs' : '@'} {teamNameOf(run, home ? game.awayTeamId : game.homeTeamId)}</td>
                  <td>
                    <Badge tone={won ? 'positive' : 'negative'}>{won ? 'W' : 'L'}</Badge>
                    {home ? `${game.homePoints}-${game.awayPoints}` : `${game.awayPoints}-${game.homePoints}`}
                  </td>
                  <td>
                    <Button
                      size="sm"
                      variant="chip"
                      disabled={game.boxScore === undefined}
                      aria-expanded={selectedGameId === game.gameId}
                      onclick={() => (selectedGameId = selectedGameId === game.gameId ? null : game.gameId)}
                    >
                      {game.boxScore === undefined ? 'Not kept' : 'View'}
                    </Button>
                  </td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      {/if}
    </Panel>

    {#if selectedGame !== null}
      <BoxScoreTable game={selectedGame} {run} />
    {/if}
  </div>
{/if}

<style>
  .search-input {
    min-width: 10rem;
  }
  .series-list,
  .award-list,
  .leader-list {
    display: grid;
    gap: 0.375rem;
    list-style: none;
    margin: 0.75rem 0 0;
    padding: 0;
  }
  .leader-list {
    list-style: decimal;
    padding-left: 1.25rem;
  }
  .series-list li,
  .award-list li {
    display: flex;
    align-items: center;
    gap: 0.625rem;
    border: 1px solid var(--color-line-soft);
    border-radius: var(--ui-control-radius-sm);
    padding: 0.5rem 0.75rem;
  }
  .leader-list li {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }
  tr[data-user] td {
    background: color-mix(in oklab, var(--color-primary) 7%, transparent);
  }
</style>
