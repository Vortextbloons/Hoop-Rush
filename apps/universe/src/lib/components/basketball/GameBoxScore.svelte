<script lang="ts">
  import type { UniverseGameResult, UniverseGameTeamBox } from '@hoop-rush/data-contracts';
  import Badge from '../ui/Badge.svelte';
  import EmptyState from '../ui/EmptyState.svelte';
  import LoadingState from '../ui/LoadingState.svelte';
  import Panel from '../ui/Panel.svelte';
  import StatTile from '../ui/StatTile.svelte';
  import TeamBadge from './TeamBadge.svelte';
  import GamePlayback from './GamePlayback.svelte';
  import { formatMadeAttempted, formatShootingPct, overtimeLabel } from '../../format.ts';

  let {
    result = null,
    userTeamId = null,
    title = 'Box score',
    loading = false,
    error = null,
    showPlayback = true,
    class: className = '',
  }: {
    result?: UniverseGameResult | null;
    userTeamId?: string | null;
    title?: string;
    loading?: boolean;
    error?: string | null;
    /** Recorded period playback section when the result kept one. The static box stays primary either way. */
    showPlayback?: boolean;
    class?: string;
  } = $props();

  const periodScores = $derived(result?.playback?.periodScores ?? null);
  const periodLabels = $derived(
    periodScores === null
      ? []
      : periodScores.home.map((_, index) => {
          const regulation = ['Q1', 'Q2', 'Q3', 'Q4'];
          return regulation[index] ?? `OT${index - 3}`;
        }),
  );
  const otLabel = $derived(result !== null ? overtimeLabel(result.overtimePeriods) : '');

  function isUser(teamId: string): boolean {
    return userTeamId !== null && teamId === userTeamId;
  }

  function totals(box: UniverseGameTeamBox): { label: string; value: string }[] {
    return [
      { label: 'FG', value: formatMadeAttempted(box.fieldGoals) },
      { label: 'FG%', value: formatShootingPct(box.fieldGoals) },
      { label: '3PT', value: formatMadeAttempted(box.threes) },
      { label: 'FT', value: formatMadeAttempted(box.freeThrows) },
      { label: 'Rebounds', value: `${box.rebounds.total}` },
      { label: 'Assists', value: `${box.assists}` },
      { label: 'Steals', value: `${box.steals}` },
      { label: 'Blocks', value: `${box.blocks}` },
      { label: 'Turnovers', value: `${box.turnovers}` },
    ];
  }
</script>

{#snippet teamTable(box: UniverseGameTeamBox, side: 'home' | 'away')}
  <div class="box-team">
    <h4 class="box-team-title font-display">
      <TeamBadge franchiseId={box.teamId} displayName={box.displayName} size="sm" />
      <span>{box.displayName}</span>
      {#if isUser(box.teamId)}<Badge tone="primary">You</Badge>{/if}
      {#if result?.winnerTeamId === box.teamId}<Badge tone="positive">W</Badge>{/if}
      <span class="sr-only">({side})</span>
    </h4>
    <div class="table-scroll">
      <table class="box-table">
        <caption class="sr-only">{box.displayName} player box score</caption>
        <thead>
          <tr>
            <th scope="col">Player</th>
            <th scope="col" class="num">MIN</th>
            <th scope="col" class="num">PTS</th>
            <th scope="col" class="num">FG</th>
            <th scope="col" class="num">3PT</th>
            <th scope="col" class="num">FT</th>
            <th scope="col" class="num">REB</th>
            <th scope="col" class="num">AST</th>
            <th scope="col" class="num">STL</th>
            <th scope="col" class="num">BLK</th>
            <th scope="col" class="num">TO</th>
          </tr>
        </thead>
        <tbody>
          {#each box.players as player (player.participantId)}
            <tr>
              <td class="player-name">{player.displayName}</td>
              <td class="num">{player.minutes}</td>
              <td class="num strong">{player.points}</td>
              <td class="num">{formatMadeAttempted(player.fieldGoals)}</td>
              <td class="num">{formatMadeAttempted(player.threes)}</td>
              <td class="num">{formatMadeAttempted(player.freeThrows)}</td>
              <td class="num">{player.rebounds.total}</td>
              <td class="num">{player.assists}</td>
              <td class="num">{player.steals}</td>
              <td class="num">{player.blocks}</td>
              <td class="num">{player.turnovers}</td>
            </tr>
          {/each}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">Team</th>
            <td class="num">—</td>
            <td class="num strong">{box.points}</td>
            <td class="num">{formatMadeAttempted(box.fieldGoals)}</td>
            <td class="num">{formatMadeAttempted(box.threes)}</td>
            <td class="num">{formatMadeAttempted(box.freeThrows)}</td>
            <td class="num">{box.rebounds.total}</td>
            <td class="num">{box.assists}</td>
            <td class="num">{box.steals}</td>
            <td class="num">{box.blocks}</td>
            <td class="num">{box.turnovers}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  </div>
{/snippet}

<Panel as="section" padding="md" class={className} aria-label={title}>
  {#if loading}
    <LoadingState title="Loading box score" variant="text" />
  {:else if error !== null}
    <EmptyState title="Box score unavailable" message={error} kind="error" focusOnError={false} surface="none" />
  {:else if result === null}
    <EmptyState title="No game selected" message="Pick a played game to see its box score." surface="none" />
  {:else}
    <div class="score-header">
      <div class="score-side" data-winner={result.winnerTeamId === result.awayTeamId || undefined}>
        <TeamBadge franchiseId={result.awayTeamId} displayName={result.away.displayName} />
        <span class="score-team">
          <span class="score-name font-display">{result.away.displayName}</span>
          {#if isUser(result.awayTeamId)}<Badge tone="primary">You</Badge>{/if}
        </span>
        <span class="score-value text-stat">{result.awayScore}</span>
      </div>
      <p class="score-label">
        Final
        {#if otLabel !== ''}<Badge tone="neutral">{otLabel}</Badge>{/if}
        {#if result.phase === 'playoff'}<Badge tone="accent">Playoffs</Badge>{/if}
      </p>
      <div class="score-side" data-winner={result.winnerTeamId === result.homeTeamId || undefined}>
        <span class="score-value text-stat">{result.homeScore}</span>
        <span class="score-team">
          <span class="score-name font-display">{result.home.displayName}</span>
          {#if isUser(result.homeTeamId)}<Badge tone="primary">You</Badge>{/if}
        </span>
        <TeamBadge franchiseId={result.homeTeamId} displayName={result.home.displayName} />
      </div>
    </div>

    {#if periodScores !== null}
      <div class="table-scroll periods">
        <table class="period-table">
          <caption class="sr-only">Scores by period</caption>
          <thead>
            <tr>
              <th scope="col">Team</th>
              {#each periodLabels as label (label)}<th scope="col" class="num">{label}</th>{/each}
              <th scope="col" class="num">Final</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">{result.away.displayName}</th>
              {#each periodScores.away as score, index (index)}<td class="num">{score}</td>{/each}
              <td class="num strong">{result.awayScore}</td>
            </tr>
            <tr>
              <th scope="row">{result.home.displayName}</th>
              {#each periodScores.home as score, index (index)}<td class="num">{score}</td>{/each}
              <td class="num strong">{result.homeScore}</td>
            </tr>
          </tbody>
        </table>
      </div>
    {/if}

    {#if showPlayback}
      <div class="playback-section">
        <GamePlayback {result} compact />
      </div>
    {/if}

    <div class="totals-grid">
      {#each [result.away, result.home] as box (box.teamId)}
        <div class="totals-side">
          <h4 class="totals-title font-display">{box.displayName} totals</h4>
          <dl class="totals">
            {#each totals(box) as total (total.label)}
              <StatTile label={total.label} value={total.value} />
            {/each}
          </dl>
        </div>
      {/each}
    </div>

    <div class="box-teams">
      {@render teamTable(result.away, 'away')}
      {@render teamTable(result.home, 'home')}
    </div>
  {/if}
</Panel>

<style>
  .score-header {
    display: grid;
    grid-template-columns: 1fr auto 1fr;
    align-items: center;
    gap: 1rem;
    padding-bottom: 1rem;
    border-bottom: 1px solid var(--color-line-soft);
  }
  .score-side {
    display: flex;
    align-items: center;
    gap: 0.625rem;
    min-width: 0;
  }
  .score-side:last-child {
    justify-content: flex-end;
    text-align: right;
  }
  .score-team {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    min-width: 0;
  }
  .score-name {
    overflow: hidden;
    font-size: 1.125rem;
    font-weight: 700;
    text-overflow: ellipsis;
    white-space: nowrap;
    text-transform: uppercase;
  }
  .score-value {
    font-size: 2.5rem;
    font-weight: 800;
    line-height: 1;
  }
  .score-side[data-winner] .score-value {
    color: var(--color-positive);
  }
  .score-label {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.375rem;
    margin: 0;
    color: var(--color-muted-foreground);
    font-size: 0.8125rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }
  .periods {
    margin-top: 1rem;
  }
  .playback-section {
    margin-top: 1rem;
  }
  .period-table,
  .box-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 0.9375rem;
    font-variant-numeric: tabular-nums;
  }
  .period-table th,
  .period-table td,
  .box-table th,
  .box-table td {
    padding: 0.4375rem 0.625rem;
    border-bottom: 1px solid var(--color-line-soft);
    white-space: nowrap;
  }
  .period-table thead th,
  .box-table thead th {
    color: var(--color-muted-foreground);
    font-size: 0.75rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-align: left;
    text-transform: uppercase;
  }
  .box-table .num,
  .period-table .num {
    text-align: right;
  }
  .box-table tfoot th,
  .box-table tfoot td {
    border-top: 1px solid var(--color-line-strong);
    border-bottom: 0;
    font-weight: 700;
  }
  .totals-grid {
    display: grid;
    gap: 1rem;
    margin-top: 1rem;
  }
  @media (min-width: 720px) {
    .totals-grid {
      grid-template-columns: 1fr 1fr;
    }
  }
  .totals-title {
    margin: 0 0 0.5rem;
    font-size: 1rem;
    font-weight: 700;
    text-transform: uppercase;
  }
  .totals {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    margin: 0;
  }
  .box-teams {
    display: flex;
    flex-direction: column;
    gap: 1.25rem;
    margin-top: 1.25rem;
  }
  .box-team-title {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
    margin: 0 0 0.5rem;
    font-size: 1.125rem;
    font-weight: 700;
    text-transform: uppercase;
  }
  .player-name {
    font-weight: 600;
  }
  .strong {
    font-weight: 700;
  }
  @media (max-width: 480px) {
    .score-value {
      font-size: 1.875rem;
    }
    .score-name {
      font-size: 0.9375rem;
    }
  }
</style>
