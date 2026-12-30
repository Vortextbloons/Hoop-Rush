<script lang="ts">
  import type {
    CapRushMultiplayerSeatId,
    CapRushMultiplayerState,
  } from '@hoop-rush/data-contracts';
  import type { CapRushArt } from '../cap-rush/cap-rush-art.js';
  import { seatScheduleCells, teamNameOf } from './cap-rush-multiplayer-presentation.js';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SeasonCalendar from '#lib/components/basketball/SeasonCalendar.svelte';
  import { buildCapRushMultiplayerCalendar } from './cap-rush-multiplayer-calendar.js';

  let {
    state: roomState,
    localSeat,
    art = null,
    busy = false,
    onreviewgame,
  }: {
    state: CapRushMultiplayerState;
    localSeat: CapRushMultiplayerSeatId;
    art?: CapRushArt | null;
    busy?: boolean;
    onreviewgame: (gameId: string) => void;
  } = $props();

  const season = $derived(roomState.season);
  const locked = $derived(roomState.locked);
  const teamId = $derived(locked === null ? null : locked.seats[localSeat].franchise.franchiseId);
  const opponentTeamId = $derived(
    locked === null ? null : locked.seats[localSeat === 'p1' ? 'p2' : 'p1'].franchise.franchiseId,
  );
  const cells = $derived(
    season === null || locked === null || teamId === null || opponentTeamId === null
      ? []
      : seatScheduleCells({
          schedule: locked.leagueSchedule,
          games: season.games,
          teamId,
          opponentTeamId,
        }),
  );
  const played = $derived(cells.filter((cell) => cell.played).length);
  const remaining = $derived(cells.length - played);
  const recent = $derived(
    cells
      .filter((cell) => cell.played)
      .sort((left, right) => right.slot - left.slot)
      .slice(0, 5),
  );

  function teamName(teamId: string): string {
    return teamNameOf(locked, teamId);
  }

  const calendar = $derived(
    buildCapRushMultiplayerCalendar({
      cells,
      opponentNameOf: (opponentId) => teamName(opponentId),
    }),
  );
  const calendarGames = $derived(
    calendar.games.map((game) => ({ ...game, disabled: !game.result || busy })),
  );
</script>

{#if season === null || locked === null || cells.length === 0}
  <p class="text-sm text-muted-foreground">The shared schedule is not ready yet.</p>
{:else}
  <Panel
    as="section"
    padding="none"
    class="flex min-w-0 flex-col gap-4 p-4 sm:p-5"
    aria-label={`${played} of ${cells.length} games played`}
  >
    <header class="flex flex-wrap items-end justify-between gap-3">
      <div class="min-w-0">
        <p class="ui-label">Your schedule</p>
        <h2 class="mt-1 font-display text-3xl font-extrabold tracking-tight uppercase">
          {played} played · {remaining} left
        </h2>
      </div>
      <p class="font-mono text-xs tracking-[0.08em] text-muted-foreground uppercase">
        {played > 0 ? 'Select any result to review' : 'Results appear slot by slot'}
      </p>
    </header>

    <SeasonCalendar
      months={calendar.months}
      games={calendarGames}
      label="82-game schedule"
      onSelectGame={(gameId) => onreviewgame?.(gameId)}
    />

    {#if recent.length > 0}
      <div class="flex min-w-0 flex-col gap-2 border-t border-line-soft pt-3">
        <p class="font-mono text-xs font-bold tracking-[0.14em] text-muted-foreground uppercase">
          Recent results
        </p>
        <ul class="grid min-w-0 gap-1.5 sm:grid-cols-2">
          {#each recent as cell (cell.gameId)}
            <li
              class="flex min-w-0 items-center justify-between gap-2 rounded-lg border border-line-soft bg-surface-1 px-2.5 py-2"
            >
              <span class="min-w-0 truncate text-xs">
                <span class="font-mono text-xs text-muted-foreground">G{cell.slot}</span>
                <span class="text-muted-foreground"> {cell.humanHome ? 'vs' : '@'} </span>
                <span class="font-semibold">{teamName(cell.opponentId)}</span>
                {#if cell.h2h}
                  <span class="ml-1 font-mono text-xs font-bold text-accent uppercase">H2H</span>
                {/if}
              </span>
              <span class="flex shrink-0 items-center gap-2">
                <span class="font-mono text-xs font-semibold tabular-nums">
                  {cell.won ? 'W' : 'L'}
                  {cell.pointsFor}–{cell.pointsAgainst}
                </span>
                <button
                  type="button"
                  class="inline-flex min-h-11 items-center justify-center rounded-lg border border-border bg-surface-2 px-2.5 text-xs font-semibold outline-none
                    focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40"
                  disabled={busy}
                  aria-label={`Review game ${cell.slot} against ${teamName(cell.opponentId)}`}
                  onclick={() => onreviewgame(cell.gameId)}
                >
                  Review
                </button>
              </span>
            </li>
          {/each}
        </ul>
      </div>
    {/if}
  </Panel>
{/if}
