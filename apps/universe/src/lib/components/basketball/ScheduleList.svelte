<script lang="ts">
  import type { UniverseGameResult, UniverseRegularGamePlan } from '@hoop-rush/data-contracts';
  import Badge from '../ui/Badge.svelte';
  import EmptyState from '../ui/EmptyState.svelte';
  import LoadingState from '../ui/LoadingState.svelte';
  import TeamBadge from './TeamBadge.svelte';
  import type { TeamNameMap } from './types.ts';
  import {
    findNextGame,
    groupScheduleByRound,
    normalizeResults,
    revealedResultForGame,
    scheduleWindow,
    teamDisplayName,
  } from '../../format.ts';

  let {
    games,
    results = undefined,
    revealedThroughRound = 0,
    currentRound = null,
    userTeamId = null,
    teamNames = null,
    compact = false,
    maxRounds = 3,
    loading = false,
    error = null,
    emptyMessage = 'No games are scheduled yet.',
    class: className = '',
  }: {
    games: readonly UniverseRegularGamePlan[];
    results?: ReadonlyMap<string, UniverseGameResult> | readonly UniverseGameResult[] | undefined;
    revealedThroughRound?: number;
    currentRound?: number | null;
    userTeamId?: string | null;
    teamNames?: TeamNameMap | null;
    compact?: boolean;
    maxRounds?: number;
    loading?: boolean;
    error?: string | null;
    emptyMessage?: string;
    class?: string;
  } = $props();

  const resultMap = $derived(normalizeResults(results));
  const visibleGames = $derived(compact && currentRound !== null ? scheduleWindow(games, currentRound, maxRounds) : games);
  const groups = $derived(groupScheduleByRound(visibleGames));
  const next = $derived(findNextGame(visibleGames, revealedThroughRound, userTeamId));

  function name(teamId: string): string {
    return teamDisplayName(teamId, teamNames);
  }

  function resultFor(game: UniverseRegularGamePlan): UniverseGameResult | undefined {
    return revealedResultForGame(game, resultMap, revealedThroughRound);
  }
</script>

<section aria-label="Schedule" class={className}>
  {#if loading}
    <LoadingState title="Loading schedule" message="Fetching upcoming games." variant="text" />
  {:else if error !== null}
    <EmptyState title="Schedule unavailable" message={error} kind="error" focusOnError={false} />
  {:else if groups.length === 0}
    <EmptyState title="No games scheduled" message={emptyMessage} />
  {:else}
    <ol class="schedule-list">
      {#each groups as group (group.round)}
        <li>
          <h3 class="round-label">
            Round {group.round}
            {#if group.round <= revealedThroughRound}<span class="sr-only">(played)</span>{/if}
            {#if currentRound === group.round}<Badge tone="accent">Current round</Badge>{/if}
          </h3>
          <ul class="game-list">
            {#each group.games as game (game.gameId)}
              {@const result = resultFor(game)}
              {@const isUser = game.isUserGame || game.homeTeamId === userTeamId || game.awayTeamId === userTeamId}
              {@const isNext = next?.gameId === game.gameId}
              <li class="game-row" data-user={isUser || undefined} data-next={isNext || undefined}>
                <span class="matchup">
                  <TeamBadge franchiseId={game.awayTeamId} displayName={name(game.awayTeamId)} size="sm" />
                  <span class="matchup-names">
                    <strong class:winner={result?.winnerTeamId === game.awayTeamId}>{name(game.awayTeamId)}</strong>
                    <span class="at" aria-hidden="true">@</span>
                    <strong class:winner={result?.winnerTeamId === game.homeTeamId}>{name(game.homeTeamId)}</strong>
                  </span>
                  <TeamBadge franchiseId={game.homeTeamId} displayName={name(game.homeTeamId)} size="sm" />
                </span>
                <span class="game-status">
                  {#if result !== undefined}
                    <span
                      class="score"
                      aria-label={`${name(game.awayTeamId)} ${result.awayScore}, ${name(game.homeTeamId)} ${result.homeScore}`}
                    >
                      <span class:winner={result.winnerTeamId === game.awayTeamId}>{result.awayScore}</span>
                      <span aria-hidden="true">–</span>
                      <span class:winner={result.winnerTeamId === game.homeTeamId}>{result.homeScore}</span>
                    </span>
                    {#if result.overtimePeriods > 0}<Badge tone="neutral">OT</Badge>{/if}
                  {:else if isNext}
                    <Badge tone="primary">Next game</Badge>
                  {:else}
                    <span class="unplayed" aria-label="Not played yet">—</span>
                  {/if}
                  {#if isUser && result === undefined && !isNext}<Badge tone="accent">Your game</Badge>{/if}
                </span>
              </li>
            {/each}
          </ul>
        </li>
      {/each}
    </ol>
  {/if}
</section>

<style>
  .schedule-list {
    display: flex;
    flex-direction: column;
    gap: 1.25rem;
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .round-label {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    margin-bottom: 0.5rem;
    font-family: var(--font-display);
    font-size: 1.0625rem;
    font-weight: 700;
    letter-spacing: 0.01em;
    text-transform: uppercase;
  }
  .game-list {
    list-style: none;
    margin: 0;
    padding: 0;
    border: 1px solid var(--color-line-soft);
    border-radius: var(--ui-panel-radius);
    overflow: hidden;
    background: var(--color-surface-1);
  }
  .game-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem 1rem;
    padding: 0.625rem 0.875rem;
    border-bottom: 1px solid var(--color-line-soft);
  }
  .game-row:last-child {
    border-bottom: 0;
  }
  .game-row[data-user] {
    background: color-mix(in oklab, var(--mode-accent, var(--color-primary)) 9%, transparent);
  }
  .game-row[data-next] {
    box-shadow: inset 3px 0 0 var(--mode-accent, var(--color-primary));
  }
  .matchup {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    min-width: 0;
  }
  .matchup-names {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.375rem;
    font-size: 0.9375rem;
  }
  .matchup-names .at {
    color: var(--color-muted-foreground);
  }
  .winner {
    font-weight: 800;
  }
  .game-status {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    font-variant-numeric: tabular-nums;
  }
  .score {
    display: inline-flex;
    gap: 0.375rem;
    font-family: var(--font-display);
    font-size: 1.125rem;
    font-weight: 700;
  }
  .unplayed {
    color: var(--color-muted-foreground);
  }
</style>
