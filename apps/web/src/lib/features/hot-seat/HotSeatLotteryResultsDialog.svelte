<script lang="ts">
  import type {
    HotSeatLotteryRevealedPick,
    HotSeatLotteryRevealView,
    HotSeatState,
    HotSeatTeam,
  } from '@hoop-rush/data-contracts';
  import { ArrowDownRight, ArrowRight, ArrowUpRight, Minus, Sparkles } from '@lucide/svelte';
  import DialogShell from '#lib/components/DialogShell.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import { teamColorsOf, teamIdentityOf } from './hot-seat-presentation.js';

  let {
    open,
    lottery,
    draftYear,
    run,
    onOpenChange,
    oncontinue,
  }: {
    open: boolean;
    lottery: HotSeatLotteryRevealView | null;
    draftYear: number;
    run: HotSeatState;
    onOpenChange: (open: boolean) => void;
    oncontinue: () => void;
  } = $props();

  const orderedPicks = $derived(
    lottery === null
      ? []
      : [...lottery.picks].sort((left, right) => left.finalPick - right.finalPick),
  );
  const winner = $derived(orderedPicks[0] ?? null);

  function teamMeta(teamId: string, fallbackName: string) {
    const found = run.teams.find((team) => team.teamId === teamId);
    if (found !== undefined) {
      return {
        identity: teamIdentityOf(found),
        abbr: found.abbreviation,
        name: found.displayName,
        colors: teamColorsOf(found.teamId),
      };
    }
    return {
      identity: {
        teamId: teamId as HotSeatTeam['teamId'],
        abbreviation: teamId.slice(0, 3).toUpperCase(),
        colors: teamColorsOf(teamId),
      },
      abbr: teamId.slice(0, 3).toUpperCase(),
      name: fallbackName || teamId,
      colors: teamColorsOf(teamId),
    };
  }

  function ownerAbbrOf(pick: HotSeatLotteryRevealedPick): string {
    return (
      run.teams.find((team) => team.teamId === pick.ownerTeamId)?.abbreviation ??
      pick.ownerTeamId.slice(0, 3).toUpperCase()
    );
  }

  function movementDir(movement: number): 'up' | 'down' | 'flat' {
    if (movement > 0) return 'up';
    if (movement < 0) return 'down';
    return 'flat';
  }

  function movementLabel(movement: number): string {
    if (movement > 0) {
      return `Jumped ${String(movement)} spot${movement === 1 ? '' : 's'}`;
    }
    if (movement < 0) return `Slid ${String(Math.abs(movement))} spots`;
    return 'Held its slot';
  }
</script>

<DialogShell
  open={open && lottery !== null}
  {onOpenChange}
  layout="center"
  size="lg"
  contentClass="hs-dialog hs-theme hs-lottery-results-dialog"
  overlayClass="hs-dialog-overlay"
  closeLabel="Close lottery results"
>
  {#snippet header()}
    <div class="hs-lot-results-heading">
      <p class="hs-lot-results-kicker">Final lottery order</p>
      <h2 class="hs-lot-results-title">{draftYear} lottery results</h2>
    </div>
  {/snippet}

  {#if lottery !== null}
    {#if winner !== null}
      {@const meta = teamMeta(winner.teamId, winner.displayName)}
      {@const isUser = winner.ownerTeamId === run.userTeamId || winner.teamId === run.userTeamId}
      <div
        class="hs-lot-winner"
        data-user={isUser ? 'true' : undefined}
        style={`--winner-primary:${meta.colors.primary};--winner-secondary:${meta.colors.secondary};`}
      >
        <span class="hs-lot-winner-logo">
          <TeamLogo team={meta.identity} seasonKey={run.seasonKey} size="xl" eager />
        </span>
        <div class="hs-lot-winner-copy">
          <span class="hs-lot-winner-kicker">
            <Sparkles size={13} aria-hidden="true" />
            No. 1 pick · {draftYear}
          </span>
          <strong class="hs-lot-winner-name">{meta.name}</strong>
          <span class="hs-lot-winner-meta">
            Entered at #{winner.preLotterySlot} · {movementLabel(winner.movement)}
            {#if winner.ownerTeamId !== winner.teamId}
              · Pick owned by {ownerAbbrOf(winner)}
            {/if}
            {#if winner.protectedRetained}
              · Protected
            {/if}
          </span>
        </div>
        {#if isUser}
          <span class="hs-lot-winner-tag">Your pick</span>
        {/if}
      </div>
    {/if}

    <div class="hs-lot-results-body">
      <div class="hs-lot-results-bar">
        <span>All {lottery.totalEntries} picks locked</span>
        <span>Order set for the {draftYear} draft</span>
      </div>

      <ol class="hs-lot-results-grid" aria-label="Final lottery order">
        {#each orderedPicks as pick (pick.finalPick)}
          {@const meta = teamMeta(pick.teamId, pick.displayName)}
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
                  To {ownerAbbrOf(pick)} ·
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

      <div class="hs-lot-results-actions">
        <Button size="sm" tone="secondary" onclick={() => onOpenChange(false)}>Close</Button>
        <Button size="sm" tone="primary" onclick={oncontinue}>
          Meet the top five
          <ArrowRight size={14} aria-hidden="true" />
        </Button>
      </div>
    </div>
  {/if}
</DialogShell>

<style>
  :global(.hs-lottery-results-dialog.ui-dialog-center) {
    display: grid;
    gap: 0.9rem;
    width: min(48rem, calc(100vw - 2rem));
    max-width: min(48rem, calc(100vw - 2rem));
    max-height: 90dvh;
    padding: 1.15rem 1.25rem;
    border-color: color-mix(in oklab, var(--hs-gold) 42%, var(--hs-line-strong));
    background: linear-gradient(170deg, #13161f 0%, #090b10 100%);
    box-shadow: 0 34px 88px -24px rgb(0 0 0 / 0.96);
  }

  .hs-lot-results-heading {
    display: grid;
    gap: 0.15rem;
    min-width: 0;
  }

  .hs-lot-results-kicker {
    margin: 0;
    color: var(--hs-gold-bright);
    font-family: var(--hs-font-mono);
    font-size: 0.72rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .hs-lot-results-title {
    margin: 0;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: clamp(1.7rem, 4vw, 2.35rem);
    font-weight: 800;
    line-height: 0.95;
    letter-spacing: -0.01em;
    text-transform: uppercase;
  }

  .hs-lot-winner {
    position: relative;
    display: flex;
    align-items: center;
    gap: 0.85rem;
    min-width: 0;
    padding: 0.85rem 0.95rem;
    overflow: hidden;
    border: 1px solid color-mix(in oklab, var(--hs-gold) 58%, var(--hs-line));
    border-radius: var(--hs-radius);
    background:
      radial-gradient(
        80% 130% at 100% 0%,
        color-mix(in oklab, var(--winner-primary, #e6b34b) 42%, transparent) 0%,
        transparent 68%
      ),
      linear-gradient(150deg, #211b11 0%, #101218 62%, #0b0d12 100%);
  }

  .hs-lot-winner-logo {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: 4.4rem;
    height: 4.4rem;
    padding: 0.55rem;
    border: 1px solid rgb(247 217 137 / 0.42);
    border-radius: 999px;
    background: rgb(8 10 15 / 0.6);
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.2);
  }

  .hs-lot-winner-copy {
    display: grid;
    gap: 0.12rem;
    min-width: 0;
  }

  .hs-lot-winner-kicker {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    color: var(--hs-gold-bright);
    font-family: var(--hs-font-mono);
    font-size: 0.7rem;
    font-weight: 700;
    letter-spacing: 0.07em;
    text-transform: uppercase;
  }

  .hs-lot-winner-name {
    overflow: hidden;
    color: #fff8e7;
    font-family: var(--hs-font-display);
    font-size: clamp(1.55rem, 3.6vw, 2.15rem);
    font-weight: 800;
    line-height: 0.95;
    text-overflow: ellipsis;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .hs-lot-winner-meta {
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.74rem;
    line-height: 1.4;
  }

  .hs-lot-winner-tag {
    display: inline-flex;
    flex: none;
    align-items: center;
    margin-left: auto;
    padding: 0.2rem 0.5rem;
    border-radius: 0.2rem;
    background: var(--hs-select);
    color: var(--hs-select-ink);
    font-size: 0.698rem;
    font-weight: 800;
    letter-spacing: 0.03em;
    text-transform: uppercase;
  }

  .hs-lot-results-body {
    display: grid;
    gap: 0.75rem;
    min-width: 0;
  }

  .hs-lot-results-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.25rem 0.85rem;
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.7rem;
    font-weight: 600;
  }

  .hs-lot-results-bar span:first-child {
    color: #86efac;
  }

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

  .hs-lot-results-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 0.5rem;
    padding-top: 0.7rem;
    border-top: 1px solid var(--hs-line-soft);
  }

  @media (max-width: 640px) {
    :global(.hs-lottery-results-dialog.ui-dialog-center) {
      width: calc(100vw - 1rem);
      max-width: calc(100vw - 1rem);
      max-height: 94dvh;
      padding: 0.9rem 0.8rem;
    }

    .hs-lot-results-grid {
      grid-template-columns: minmax(0, 1fr);
    }

    .hs-lot-winner {
      gap: 0.65rem;
      padding: 0.7rem 0.75rem;
    }

    .hs-lot-winner-logo {
      width: 3.6rem;
      height: 3.6rem;
      padding: 0.42rem;
    }

    .hs-lot-winner-tag {
      display: none;
    }
  }
</style>
