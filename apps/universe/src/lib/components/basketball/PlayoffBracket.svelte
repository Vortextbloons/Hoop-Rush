<script lang="ts">
  import type { UniverseGameResult, UniversePlayoffBracket, UniversePlayoffSeries } from '@hoop-rush/data-contracts';
  import { UNIVERSE_EDITION_FRANCHISES } from '@hoop-rush/data-contracts';
  import Badge from '../ui/Badge.svelte';
  import EmptyState from '../ui/EmptyState.svelte';
  import LoadingState from '../ui/LoadingState.svelte';
  import TeamBadge from './TeamBadge.svelte';
  import type { TeamNameMap } from './types.ts';
  import { groupBracketByRound, teamDisplayName } from '../../format.ts';
  import { revealedPlayoffResultForGame } from './game-playback.ts';

  let {
    bracket = null,
    teamNames = null,
    userTeamId = null,
    finalsMvpDisplayName = null,
    results = null,
    revealedThroughPlayoffRound = null,
    onselectGame = undefined,
    loading = false,
    error = null,
    class: className = '',
  }: {
    bracket?: UniversePlayoffBracket | null;
    teamNames?: TeamNameMap | null;
    userTeamId?: string | null;
    /** Bracket carries only the Finals MVP participant id; pages pass the name. */
    finalsMvpDisplayName?: string | null;
    /**
     * Revealed playoff results by gameId. A game row only becomes a button
     * when its round is ≤ `revealedThroughPlayoffRound`; unrevealed scores
     * can never render or be opened through the bracket.
     */
    results?: ReadonlyMap<string, UniverseGameResult> | null;
    revealedThroughPlayoffRound?: number | null;
    onselectGame?: ((gameId: string, result: UniverseGameResult) => void) | undefined;
    loading?: boolean;
    error?: string | null;
    class?: string;
  } = $props();

  const rounds = $derived(groupBracketByRound(bracket?.series ?? []));
  const hasSeries = $derived(rounds.some((round) => round.series.length > 0));
  const championName = $derived(bracket?.championTeamId ? nameFor(bracket.championTeamId) : null);

  function nameFor(teamId: string): string {
    const fromMap = teamNames?.get(teamId);
    if (fromMap !== undefined) return fromMap;
    return UNIVERSE_EDITION_FRANCHISES.find((entry) => entry.franchiseId === teamId)?.displayName ?? teamDisplayName(teamId, teamNames);
  }

  function abbrFor(teamId: string): string {
    return UNIVERSE_EDITION_FRANCHISES.find((entry) => entry.franchiseId === teamId)?.abbreviation ?? teamId.slice(0, 3).toUpperCase();
  }

  function isUser(teamId: string): boolean {
    return userTeamId !== null && teamId === userTeamId;
  }

  function seriesLabel(series: UniversePlayoffSeries): string {
    return `${nameFor(series.highTeamId)} vs ${nameFor(series.lowTeamId)}, ${series.highWins} to ${series.lowWins}`;
  }

  /**
   * The revealed result behind one bracket game row, or null when the row
   * must stay a plain score line. When a reveal round is passed, the
   * revealed-filter is enforced here as well as by the caller's map.
   */
  function resultForGame(gameId: string): UniverseGameResult | null {
    if (results === null || onselectGame === undefined) return null;
    if (revealedThroughPlayoffRound !== null) return revealedPlayoffResultForGame(results, gameId, revealedThroughPlayoffRound);
    const result = results.get(gameId);
    return result !== undefined && result.phase === 'playoff' ? result : null;
  }
</script>

<section aria-label="Playoff bracket" class={className}>
  {#if loading}
    <LoadingState title="Loading playoffs" message="Building the bracket." variant="text" />
  {:else if error !== null}
    <EmptyState title="Bracket unavailable" message={error} kind="error" focusOnError={false} />
  {:else if bracket === null || !hasSeries}
    <EmptyState title="Playoffs have not started" message="The bracket appears once the regular season ends and the field is set." />
  {:else}
    {#if bracket.complete && bracket.championTeamId}
      <div class="champion-banner" role="status">
        <div>
          <p class="banner-label">Champion</p>
          <p class="banner-name font-display">
            <TeamBadge
              franchiseId={bracket.championTeamId}
              abbreviation={abbrFor(bracket.championTeamId)}
              displayName={championName}
              size="lg"
            />
            {championName}
          </p>
        </div>
        {#if bracket.runnerUpTeamId}
          <p class="runner-up">Runner-up: {nameFor(bracket.runnerUpTeamId)}</p>
        {/if}
        {#if finalsMvpDisplayName !== null}
          <p class="finals-mvp">Finals MVP: <strong>{finalsMvpDisplayName}</strong></p>
        {/if}
      </div>
    {/if}

    <div class="bracket-scroll table-scroll">
      <div class="bracket-grid">
        {#each rounds as round (round.round)}
          <div class="bracket-round" data-complete={(round.series.length > 0 && round.series.every((s) => s.complete)) || undefined}>
            <h3 class="round-title" title={round.label}>
              <span>{round.label}</span>
              {#if round.series.length === 0}<span class="round-pending">TBD</span>{/if}
            </h3>
            <ol class="series-list">
              {#each round.series as series (series.seriesId)}
                <li class="series-card" data-complete={series.complete || undefined}>
                  <div class="series-meta">
                    {#if series.conference !== null}
                      <Badge tone="neutral">{series.conference === 'east' ? 'Eastern' : 'Western'}</Badge>
                    {/if}
                    <span class="series-state">{series.complete ? 'Final' : 'Best of 7'}</span>
                  </div>
                  <div
                    class="series-team"
                    data-winner={series.winnerTeamId === series.highTeamId || undefined}
                    data-user={isUser(series.highTeamId) || undefined}
                  >
                    <TeamBadge
                      franchiseId={series.highTeamId}
                      abbreviation={abbrFor(series.highTeamId)}
                      displayName={nameFor(series.highTeamId)}
                      size="sm"
                    />
                    <span class="series-seed">{series.highSeed}</span>
                    <span class="series-name">{nameFor(series.highTeamId)}</span>
                    <span class="series-wins text-stat" aria-label={`${series.highWins} wins`}>{series.highWins}</span>
                  </div>
                  <div
                    class="series-team"
                    data-winner={series.winnerTeamId === series.lowTeamId || undefined}
                    data-user={isUser(series.lowTeamId) || undefined}
                  >
                    <TeamBadge
                      franchiseId={series.lowTeamId}
                      abbreviation={abbrFor(series.lowTeamId)}
                      displayName={nameFor(series.lowTeamId)}
                      size="sm"
                    />
                    <span class="series-seed">{series.lowSeed}</span>
                    <span class="series-name">{nameFor(series.lowTeamId)}</span>
                    <span class="series-wins text-stat" aria-label={`${series.lowWins} wins`}>{series.lowWins}</span>
                  </div>
                  {#if series.games.length > 0}
                    <details class="series-details">
                      <summary aria-label={`Game scores for ${seriesLabel(series)}`}>Games ({series.games.length})</summary>
                      <ol class="game-scores">
                        {#each series.games as game (game.gameId)}
                          {@const gameResult = resultForGame(game.gameId)}
                          <li>
                            {#if gameResult !== null}
                              <button
                                type="button"
                                class="game-button"
                                aria-label={`Open box score and recorded playback for Game ${game.gameOrdinal}: ${nameFor(game.awayTeamId)} ${game.awayPoints} to ${game.homePoints} ${nameFor(game.homeTeamId)}`}
                                onclick={() => onselectGame?.(game.gameId, gameResult)}
                              >
                                <span>Game {game.gameOrdinal}</span>
                                <span>{nameFor(game.awayTeamId)} {game.awayPoints} – {game.homePoints} {nameFor(game.homeTeamId)}</span>
                                {#if game.overtimePeriods > 0}<span class="ot">OT</span>{/if}
                              </button>
                            {:else}
                              <span>Game {game.gameOrdinal}</span>
                              <span>{nameFor(game.awayTeamId)} {game.awayPoints} – {game.homePoints} {nameFor(game.homeTeamId)}</span>
                              {#if game.overtimePeriods > 0}<span class="ot">OT</span>{/if}
                            {/if}
                          </li>
                        {/each}
                      </ol>
                    </details>
                  {/if}
                </li>
              {/each}
              {#if round.series.length === 0}
                <li class="series-placeholder" aria-label={`${round.label} not set yet`}>Not set yet</li>
              {/if}
            </ol>
          </div>
        {/each}
      </div>
    </div>
  {/if}
</section>

<style>
  .champion-banner {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.75rem 1.5rem;
    margin-bottom: 1rem;
    padding: 1rem 1.125rem;
    border: 1px solid color-mix(in oklab, var(--mode-accent, var(--color-accent)) 55%, transparent);
    border-radius: var(--ui-panel-radius);
    background: color-mix(in oklab, var(--mode-accent, var(--color-accent)) 12%, var(--color-surface-1));
  }
  .banner-label {
    margin: 0;
    color: var(--color-muted-foreground);
    font-size: 0.75rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }
  .banner-name {
    display: flex;
    align-items: center;
    gap: 0.625rem;
    margin: 0.25rem 0 0;
    font-size: 1.75rem;
    font-weight: 800;
    line-height: 1;
    text-transform: uppercase;
  }
  .runner-up,
  .finals-mvp {
    margin: 0;
    color: var(--color-muted-foreground);
    font-size: 0.9375rem;
  }
  .bracket-scroll {
    padding-bottom: 0.5rem;
  }
  .bracket-grid {
    display: grid;
    grid-auto-flow: column;
    grid-auto-columns: minmax(15rem, 18rem);
    gap: 1rem;
    align-items: start;
  }
  .round-title {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.5rem;
    margin: 0 0 0.5rem;
    font-family: var(--font-display);
    font-size: 1.125rem;
    font-weight: 700;
    text-transform: uppercase;
  }
  .round-pending {
    color: var(--color-muted-foreground);
    font-size: 0.75rem;
    font-weight: 600;
  }
  .series-list {
    display: flex;
    flex-direction: column;
    gap: 0.625rem;
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .series-card {
    padding: 0.75rem;
    border: 1px solid var(--color-line-soft);
    border-radius: var(--ui-panel-radius);
    background: var(--color-surface-1);
  }
  .series-card[data-complete] {
    border-color: var(--color-line-strong);
  }
  .series-meta {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    margin-bottom: 0.5rem;
  }
  .series-state {
    color: var(--color-muted-foreground);
    font-size: 0.75rem;
    font-weight: 600;
  }
  .series-team {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.375rem 0.25rem;
    border-radius: var(--radius-xs);
  }
  .series-team[data-winner] {
    background: color-mix(in oklab, var(--color-positive) 12%, transparent);
    font-weight: 700;
  }
  .series-team[data-user]:not([data-winner]) {
    background: color-mix(in oklab, var(--color-primary) 10%, transparent);
  }
  .series-seed {
    min-width: 1.25rem;
    color: var(--color-muted-foreground);
    font-family: var(--font-display);
    font-weight: 700;
    text-align: center;
  }
  .series-name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .series-wins {
    font-size: 1.25rem;
    font-weight: 800;
  }
  .series-details {
    margin-top: 0.5rem;
    border-top: 1px solid var(--color-line-soft);
    padding-top: 0.5rem;
  }
  .series-details summary {
    color: var(--color-muted-foreground);
    font-size: 0.8125rem;
    font-weight: 600;
    cursor: pointer;
  }
  .game-scores {
    list-style: none;
    margin: 0.5rem 0 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    font-size: 0.8125rem;
    font-variant-numeric: tabular-nums;
  }
  .game-scores li {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem 0.75rem;
  }
  .game-button {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.25rem 0.75rem;
    width: 100%;
    padding: 0.25rem 0.375rem;
    border: 1px solid transparent;
    border-radius: var(--radius-xs);
    background: none;
    color: inherit;
    font: inherit;
    font-variant-numeric: tabular-nums;
    text-align: left;
    cursor: pointer;
  }
  .game-button:hover,
  .game-button:focus-visible {
    border-color: var(--color-line-strong);
    background: color-mix(in oklab, var(--color-primary) 10%, transparent);
  }
  .ot {
    color: var(--color-muted-foreground);
    font-weight: 700;
  }
  .series-placeholder {
    padding: 1rem 0.75rem;
    border: 1px dashed var(--color-line-strong);
    border-radius: var(--ui-panel-radius);
    color: var(--color-muted-foreground);
    font-size: 0.875rem;
    text-align: center;
  }
</style>
