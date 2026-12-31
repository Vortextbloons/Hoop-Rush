<script lang="ts">
  import type { HotSeatLotteryRevealedPick, HotSeatState } from '@hoop-rush/data-contracts';
  import { ArrowDownRight, ArrowUpRight, Minus } from '@lucide/svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import {
    movementDir,
    movementLabel,
    ownerAbbrOf,
    teamMetaFromList,
  } from './hot-seat-presentation-teams.js';

  let {
    run,
    picks,
    label = 'Final lottery order',
  }: {
    run: HotSeatState;
    picks: readonly HotSeatLotteryRevealedPick[];
    label?: string;
  } = $props();

  const orderedPicks = $derived([...picks].sort((left, right) => left.finalPick - right.finalPick));
</script>

<ol class="hs-lot-results-grid" aria-label={label}>
  {#each orderedPicks as pick (pick.finalPick)}
    {@const meta = teamMetaFromList(run.teams, pick.teamId, pick.displayName)}
    {@const conveyed = pick.ownerTeamId !== pick.teamId}
    {@const isUser = pick.ownerTeamId === run.userTeamId || pick.teamId === run.userTeamId}
    <li
      class="hs-lot-result-row"
      data-top={pick.finalPick <= 4 ? 'true' : undefined}
      data-winner={pick.finalPick === 1 ? 'true' : undefined}
      data-user={isUser ? 'true' : undefined}
      style={`--row-primary:${meta.colors.primary};--row-secondary:${meta.colors.secondary};`}
    >
      <span class="hs-lot-result-pick">#{pick.finalPick}</span>
      <span class="hs-lot-result-logo">
        <TeamLogo team={meta.identity} seasonKey={run.seasonKey} size="xs" />
      </span>
      <span class="hs-lot-result-copy">
        <strong>{meta.name}</strong>
        <span>
          {#if conveyed}
            To {ownerAbbrOf(
              pick.ownerTeamId,
              run.teams.find((team) => team.teamId === pick.ownerTeamId),
            )} ·
          {/if}
          {pick.preLotterySlot === pick.finalPick
            ? `Held at #${pick.preLotterySlot}`
            : `From #${pick.preLotterySlot}`}
          {#if pick.protectedRetained}· Protected{/if}
        </span>
      </span>
      <span
        class="hs-lot-result-move"
        data-dir={movementDir(pick.movement)}
        aria-label={movementLabel(pick.movement)}
      >
        {#if pick.movement > 0}
          <ArrowUpRight size={13} strokeWidth={2.6} aria-hidden="true" />+{pick.movement}
        {:else if pick.movement < 0}
          <ArrowDownRight size={13} strokeWidth={2.6} aria-hidden="true" />{pick.movement}
        {:else}
          <Minus size={13} strokeWidth={2.6} aria-hidden="true" />
        {/if}
      </span>
    </li>
  {/each}
</ol>

<style>
  .hs-lot-results-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.38rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .hs-lot-result-row {
    display: grid;
    grid-template-columns: 1.9rem 1.75rem minmax(0, 1fr) auto;
    align-items: center;
    gap: 0.45rem;
    min-width: 0;
    padding: 0.42rem 0.5rem;
    border: 1px solid var(--hs-line-soft);
    border-left: 3px solid transparent;
    border-radius: var(--hs-radius-sm);
    background: rgb(8 10 14 / 0.45);
  }

  .hs-lot-result-row[data-top='true'] {
    border-color: color-mix(in oklab, var(--hs-gold) 32%, var(--hs-line-soft));
    border-left-color: var(--hs-gold);
    background: color-mix(in oklab, var(--hs-gold) 6%, rgb(8 10 14 / 0.55));
  }

  .hs-lot-result-row[data-winner='true'] {
    border-left-color: var(--hs-gold-bright);
    background: color-mix(in oklab, var(--hs-gold) 12%, rgb(8 10 14 / 0.58));
  }

  .hs-lot-result-row[data-user='true'] {
    border-color: color-mix(in oklab, var(--row-primary, var(--hs-select)) 66%, #fff);
    border-left-color: var(--row-primary, var(--hs-select));
    background:
      linear-gradient(
        90deg,
        color-mix(in oklab, var(--row-primary, var(--hs-select)) 34%, transparent) 0%,
        color-mix(in oklab, var(--row-secondary, var(--hs-select)) 12%, transparent) 100%
      ),
      rgb(10 13 19 / 0.82);
  }

  .hs-lot-result-pick {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.05rem;
    font-weight: 800;
    line-height: 1;
    font-variant-numeric: tabular-nums;
  }

  .hs-lot-result-row[data-top='true'] .hs-lot-result-pick {
    color: var(--hs-gold-bright);
  }

  .hs-lot-result-logo {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 1.7rem;
    height: 1.7rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 999px;
    background: rgb(243 241 235 / 0.06);
  }

  .hs-lot-result-copy {
    display: grid;
    gap: 0.04rem;
    min-width: 0;
  }

  .hs-lot-result-copy strong {
    overflow: hidden;
    color: var(--hs-ink);
    font-size: 0.78rem;
    font-weight: 700;
    line-height: 1.2;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hs-lot-result-copy span {
    overflow: hidden;
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.63rem;
    line-height: 1.25;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hs-lot-result-move {
    display: inline-flex;
    align-items: center;
    gap: 0.05rem;
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.68rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }

  .hs-lot-result-move[data-dir='up'] {
    color: #7ee2a8;
  }

  .hs-lot-result-move[data-dir='down'] {
    color: #fca5a5;
  }

  @media (max-width: 640px) {
    .hs-lot-results-grid {
      grid-template-columns: minmax(0, 1fr);
    }
  }
</style>
