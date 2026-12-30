<script lang="ts">
  import type { RewriteRunState, RewriteScenario } from '@hoop-rush/data-contracts';
  import { rewriteLeaderboards } from '@hoop-rush/engine';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
  import PlayerFace from '#lib/components/PlayerFace.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import { findPlayer, teamOf } from './rewrite-presentation.js';

  let {
    scenario,
    run,
    boardGroup,
    onBoardGroupChange,
  }: {
    scenario: RewriteScenario;
    run: RewriteRunState;
    boardGroup: LeaderboardGroup;
    onBoardGroupChange: (next: LeaderboardGroup) => void;
  } = $props();

  type LeaderboardGroup = 'per-game' | 'efficiency' | 'totals' | 'more';
  const groupOptions: readonly { readonly value: LeaderboardGroup; readonly label: string }[] = [
    { value: 'per-game', label: 'Per game' },
    { value: 'efficiency', label: 'Efficiency' },
    { value: 'totals', label: 'Totals' },
    { value: 'more', label: 'More' },
  ];
  const leaderboards = $derived(rewriteLeaderboards(run, scenario));
  const visibleBoards = $derived(
    boardGroup === 'more'
      ? leaderboards.filter((board) => !['per-game', 'efficiency', 'totals'].includes(board.group))
      : leaderboards.filter((board) => board.group === boardGroup),
  );
</script>

<!-- Full-Width Balanced Leaderboard Grid with #1 Portrait Spotlight! -->
<div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
  <span
    class="font-mono text-[0.6875rem] font-bold tracking-[0.06em] text-[var(--rw-muted)] uppercase"
  >
    {visibleBoards.length} boards · top 10 qualified leaders
  </span>
  <SegmentedControl
    label="Leaderboard group"
    value={boardGroup}
    options={groupOptions}
    onchange={(next) => onBoardGroupChange(next)}
  />
</div>

<section
  class="grid gap-3.5 min-[720px]:grid-cols-2 min-[1200px]:grid-cols-3"
  aria-label="Statistical leaderboards"
>
  {#each visibleBoards as board (board.id)}
    {@const entries = board.entries.slice(0, 10)}
    {@const top = entries[0] ?? null}
    {@const topPlayer = top?.playerId ? (findPlayer(scenario, top.playerId)?.player ?? null) : null}
    {@const topTeam = top ? teamOf(scenario, top.teamId) : null}
    <Panel as="article" padding="sm" class="grid content-start gap-2.5">
      <header class="flex items-center justify-between gap-2 border-b border-[var(--rw-line)] pb-2">
        <h3 class="m-0 font-display text-[1.12rem] font-extrabold tracking-[0.03em] uppercase">
          {board.label}
        </h3>
        <span
          class="font-mono text-[0.6875rem] font-extrabold tracking-[0.08em] text-[var(--rw-dim)]"
        >
          {board.group === 'team' ? 'TEAM' : board.group.toUpperCase()}
        </span>
      </header>

      {#if top === null}
        <p class="m-0 text-[0.74rem] text-[var(--rw-dim)]">No qualified players yet.</p>
      {:else}
        <div
          class="flex items-center gap-2.5 rounded-[0.22rem] border border-[rgb(245_184_46/0.35)] bg-[linear-gradient(95deg,rgb(245_184_46/0.1)_0%,#101116_65%)] px-2.5 py-2 data-[user=true]:border-[rgb(212_245_54/0.55)] data-[user=true]:bg-[linear-gradient(95deg,rgb(212_245_54/0.14)_0%,#101116_65%)]"
          data-user={top.teamId === scenario.teamId ? 'true' : undefined}
        >
          <div class="rw-ld-spot-media">
            {#if topPlayer}
              <PlayerFace
                player={topPlayer}
                size="md"
                ring={top.teamId === scenario.teamId ? 'lime' : 'soft'}
                legacyMask
                class="rw-face"
              />
            {:else if topTeam}
              <TeamLogo
                team={topTeam}
                seasonKey={scenario.seasonKey}
                size="md"
                className="rw-logo"
              />
            {/if}
          </div>
          <div class="grid min-w-0 flex-1 leading-[1.15]">
            <span
              class="font-mono text-[0.6875rem] font-extrabold tracking-[0.08em] text-[var(--rw-real)]"
            >
              #1 LEADER · {topTeam?.abbreviation ?? ''}
            </span>
            <strong
              class="mt-0.5 overflow-hidden font-display text-[1.1rem] font-extrabold whitespace-nowrap text-ellipsis uppercase"
            >
              {top.name}
            </strong>
            <span
              class="overflow-hidden font-mono text-[0.6875rem] whitespace-nowrap text-ellipsis text-[var(--rw-muted)]"
            >
              {top.secondary}
            </span>
          </div>
          <span
            class="font-display text-[1.75rem] leading-none font-extrabold text-white tabular-nums"
          >
            {top.displayValue}
          </span>
        </div>

        <ol
          class="m-0 grid list-none gap-0.5 p-0 [&>li]:grid [&>li]:grid-cols-[1.35rem_1.45rem_minmax(0,1fr)_auto] [&>li]:items-center [&>li]:gap-1.5 [&>li]:rounded-[0.14rem] [&>li]:bg-[#13151c] [&>li]:px-1.5 [&>li]:py-1 [&>li:nth-child(even)]:bg-[#101117] [&>li[data-user=true]]:bg-[rgb(212_245_54/0.14)] [&>li[data-user=true]]:shadow-[inset_2px_0_0_var(--rw-lime)]"
        >
          {#each entries.slice(1) as entry (entry.rank)}
            <li data-user={entry.teamId === scenario.teamId ? 'true' : undefined}>
              <span
                class="text-center font-mono text-[0.6875rem] font-extrabold text-[var(--rw-dim)]"
              >
                {entry.rank}
              </span>
              <TeamLogo
                team={teamOf(scenario, entry.teamId)}
                seasonKey={scenario.seasonKey}
                size="xs"
                className="rw-logo"
              />
              <span class="grid min-w-0 leading-[1.1]">
                <strong class="overflow-hidden text-[0.74rem] whitespace-nowrap text-ellipsis">
                  {entry.name}
                </strong>
                <em
                  class="overflow-hidden font-mono text-[0.6875rem] whitespace-nowrap text-ellipsis text-[var(--rw-dim)] not-italic"
                >
                  {entry.secondary}
                </em>
              </span>
              <span class="font-mono text-[0.6875rem] font-extrabold tabular-nums text-[#f8f9fb]">
                {entry.displayValue}
              </span>
            </li>
          {/each}
        </ol>
      {/if}
    </Panel>
  {/each}
</section>
