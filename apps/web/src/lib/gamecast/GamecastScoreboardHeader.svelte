<script lang="ts">
  import type { Snippet } from 'svelte';
  import './gamecast-broadcast.css';
  import GameScoreboard from '#lib/components/GameScoreboard.svelte';

  export interface GamecastScoreboardTeam {
    key: 'local' | 'opponent';
    label: string;
    score: number;
    /** Home/away side, passed to the identity/detail snippets when present. */
    side?: 'home' | 'away';
    /** Team bonus points; rendered only when set and non-zero. */
    bonusPoints?: number;
  }

  let {
    teams,
    leader,
    complete,
    paused = false,
    clockText,
    note = null,
    quarterPips = null,
    label = 'Game score',
    ariaLive = 'off',
    clockAriaLive = 'off',
    teamIdentity = null,
    teamDetail = null,
    actions = null,
  }: {
    teams: readonly [GamecastScoreboardTeam, GamecastScoreboardTeam];
    leader: 'local' | 'opponent' | null;
    complete: boolean;
    paused?: boolean;
    clockText: string;
    /** Possession or plays-shown line under the clock; omit or null to hide. */
    note?: string | null;
    /** Quarter progress pips; `current` is the 1-based period in progress. */
    quarterPips?: { count: number; current: number } | null;
    label?: string;
    ariaLive?: 'off' | 'polite' | 'assertive';
    clockAriaLive?: 'off' | 'polite' | 'assertive';
    /** Replaces the team label content (e.g. franchise identity). */
    teamIdentity?: Snippet<
      [side: 'home' | 'away' | undefined, entry: GamecastScoreboardTeam]
    > | null;
    /** Extra line under the label (e.g. logo + franchise name). */
    teamDetail?: Snippet<[side: 'home' | 'away' | undefined, entry: GamecastScoreboardTeam]> | null;
    /** Secondary controls pinned to the top-right of the scoreboard (e.g. Replay). */
    actions?: Snippet | null;
  } = $props();

  function bonusLabel(points: number): string {
    return points > 0 ? `Bonus +${points}` : `Bonus ${points}`;
  }
</script>

<div class="bc-board-wrap">
  <GameScoreboard {teams} {label} {ariaLive} class="bc-board">
    {#snippet team(entry)}
      {@const own = teams.find((candidate) => candidate.key === entry.key)}
      {@const isLeader = entry.key === leader}
      <div class={entry.key === 'local' ? 'bc-team you' : 'bc-team opp'} data-leading={isLeader}>
        <span class="bc-team-label" data-side={entry.key}>
          {#if teamIdentity !== null && own !== undefined}
            {@render teamIdentity(own.side, own)}
          {:else}
            {entry.label}
          {/if}
        </span>
        {#if teamDetail !== null && own !== undefined}
          <span class="bc-team-detail">{@render teamDetail(own.side, own)}</span>
        {/if}
        <span
          class="bc-leader"
          class:invisible={!isLeader}
          aria-hidden={isLeader ? undefined : 'true'}
        >
          {complete ? 'Winner' : 'Leading'}
        </span>
        {#key entry.score}
          <span
            class="bc-score"
            data-score={entry.key}
            data-negative={own !== undefined && own.score < 0}
          >
            {entry.score}
          </span>
        {/key}
        {#if own !== undefined && own.bonusPoints !== undefined && own.bonusPoints !== 0}
          <span class="bc-team-bonus" data-negative={own.bonusPoints < 0}>
            {bonusLabel(own.bonusPoints)}
          </span>
        {/if}
      </div>
    {/snippet}
    {#snippet status()}
      <div class="bc-center">
        <span class="bc-live" data-tone={complete ? 'final' : 'live'}>
          <span class="bc-live-dot" aria-hidden="true"></span>
          {complete ? 'Final' : paused ? 'Paused' : 'Live'}
        </span>
        <span class="bc-clock" aria-live={clockAriaLive}>{clockText}</span>
        {#if note !== null}
          <span class="bc-possession">{note}</span>
        {/if}
        {#if quarterPips !== null}
          <span class="bc-quarters" aria-hidden="true">
            {#each Array.from({ length: quarterPips.count }, (_, index) => index + 1) as quarter (quarter)}
              <span
                class="bc-quarter"
                class:done={quarter < quarterPips.current}
                class:now={quarter === quarterPips.current}
              ></span>
            {/each}
          </span>
        {/if}
      </div>
    {/snippet}
  </GameScoreboard>
  {#if actions !== null}
    <div class="bc-board-actions">{@render actions()}</div>
  {/if}
</div>

<style>
  .bc-board-wrap {
    position: relative;
  }
  .bc-board-wrap:has(.bc-board-actions) .bc-board {
    padding-top: 42px;
  }
  .bc-board-actions {
    position: absolute;
    top: 10px;
    right: 16px;
    z-index: 1;
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .bc-team-detail {
    display: block;
  }
  @media (max-width: 600px) {
    .bc-board-wrap {
      position: sticky;
      top: calc(var(--ui-header-height, 3.5rem) + 0.25rem);
      z-index: 20;
    }
    .bc-board-wrap:has(.bc-board-actions) .bc-board {
      padding-top: 14px;
    }
    .bc-board-actions {
      position: static;
      justify-content: flex-end;
      padding: 8px 14px 0;
    }
  }
</style>
