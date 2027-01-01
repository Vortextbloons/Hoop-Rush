<script lang="ts">
  import type { UniverseState } from '@hoop-rush/data-contracts';
  import { ArrowRight } from '@lucide/svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import FranchiseUniverseGameDay from './FranchiseUniverseGameDay.svelte';
  import { buildUniverseCalendar } from './universe-calendar.js';
  import { useUniverseController } from './universe-context.js';
  import { seasonGameOpponentPrefix } from '#lib/components/basketball/season-calendar.ts';

  let { run }: { run: UniverseState } = $props();

  const controller = useUniverseController();
  const calendar = $derived(buildUniverseCalendar(run));
  const nextFive = $derived.by(() => {
    const next = calendar.nextGame;
    if (next === null) return [];
    return calendar.games.filter((game) => game.slot >= next.slot).slice(0, 5);
  });

  function openFullSchedule(): void {
    controller.setTab('league');
    controller.requestLeagueSection('schedule');
  }
</script>

<section class="hs-schedule hs-deck" aria-label="Upcoming games">
  <div class="hs-schedule-body">
    <FranchiseUniverseGameDay {run} showCalendar={false} />
  </div>

  {#if nextFive.length > 0}
    <div class="hs-next-five">
      <div class="hs-next-five-head">
        <span class="hs-label m-0 text-[var(--hs-rim-text)]">Next five</span>
        <Button size="sm" tone="ghost" onclick={openFullSchedule}>
          Full schedule <ArrowRight size={13} aria-hidden="true" />
        </Button>
      </div>
      <ul class="hs-next-five-list">
        {#each nextFive as game (game.key)}
          <li class="hs-next-five-item">
            {#if game.opponentTeam}
              <TeamLogo team={game.opponentTeam} seasonKey={game.seasonKey ?? undefined} size="sm" />
            {/if}
            <span class="hs-next-five-opp">
              <strong>{seasonGameOpponentPrefix(game)} {game.opponentDisplayName}</strong>
              <small>{game.dateLabel}</small>
            </span>
          </li>
        {/each}
      </ul>
    </div>
  {/if}
</section>

<style>
  .hs-schedule {
    display: grid;
    gap: 0.55rem;
    min-width: 0;
    padding: 0.7rem 0.85rem;
  }
  .hs-schedule-body {
    min-width: 0;
  }
  .hs-schedule-body :global(.season-sim-surface) {
    min-width: 0;
  }
  .hs-schedule-body :global(.sim-title) {
    font-size: clamp(1.05rem, 1.6vw, 1.3rem);
  }
  .hs-schedule-body :global(.sim-actions .ui-btn) {
    min-height: 2.75rem;
    padding-inline: 0.85rem;
    font-size: 0.88rem;
  }
  .hs-schedule-body :global(.hs-gd-inspector) {
    margin-top: 0.3rem;
  }
  .hs-schedule-body :global(.hs-gd-inspector h3) {
    margin: 0;
    font-family: var(--hs-font-display);
    font-weight: 800;
    text-transform: uppercase;
  }
  .hs-schedule-body :global(.hs-gd-close-btn) {
    border: 1px solid var(--hs-line);
    background: transparent;
    color: var(--hs-muted);
  }

  .hs-next-five {
    display: grid;
    gap: 0.45rem;
    border-top: 1px solid var(--hs-line-soft);
    padding-top: 0.6rem;
  }
  .hs-next-five-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }
  .hs-next-five-list {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 9.5rem), 1fr));
    gap: 0.45rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .hs-next-five-item {
    display: flex;
    min-width: 0;
    align-items: center;
    gap: 0.5rem;
    padding: 0.45rem 0.55rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: var(--hs-radius-sm);
    background: rgb(8 10 14 / 0.45);
  }
  .hs-next-five-opp {
    display: grid;
    min-width: 0;
    line-height: 1.2;
  }
  .hs-next-five-opp strong {
    overflow: hidden;
    font-family: var(--hs-font-display);
    font-size: 0.92rem;
    font-weight: 800;
    letter-spacing: 0.02em;
    text-overflow: ellipsis;
    text-transform: uppercase;
    white-space: nowrap;
  }
  .hs-next-five-opp small {
    color: var(--hs-muted);
    font-size: 0.72rem;
    font-variant-numeric: tabular-nums;
  }
</style>
