<script lang="ts">
  import type { HotSeatLotteryRevealView, HotSeatState } from '@hoop-rush/data-contracts';
  import { ArrowRight, Sparkles } from '@lucide/svelte';
  import { Dialog } from 'bits-ui';
  import DialogShell from '#lib/components/DialogShell.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import HotSeatLotteryOrderList from './HotSeatLotteryOrderList.svelte';
  import { movementLabel, ownerAbbrOf, teamMetaFromList } from './hot-seat-presentation-teams.js';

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
    return teamMetaFromList(run.teams, teamId, fallbackName);
  }

  function ownerAbbr(teamId: string): string {
    return ownerAbbrOf(
      teamId,
      run.teams.find((team) => team.teamId === teamId),
    );
  }
</script>

<DialogShell
  open={open && lottery !== null}
  {onOpenChange}
  layout="center"
  size="fill"
  maxWidth="min(48rem, calc(100vw - 1rem))"
  width="min(48rem, calc(100vw - 1rem))"
  contentClass="hs-dialog hs-theme hs-lottery-results-dialog"
  overlayClass="hs-dialog-overlay"
  closeLabel="Close lottery results"
>
  {#snippet header()}
    <div class="hs-lot-results-heading">
      <p class="hs-lot-results-kicker">Final lottery order</p>
      <Dialog.Title>
        <span class="hs-lot-results-title">{draftYear} lottery results</span>
      </Dialog.Title>
      <Dialog.Description class="sr-only">
        Final lottery order for the {draftYear} draft, including the No. 1 pick winner and each team's
        final slot, movement, and pick ownership.
      </Dialog.Description>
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
            No. 1 pick Â· {draftYear}
          </span>
          <strong class="hs-lot-winner-name">{meta.name}</strong>
          <span class="hs-lot-winner-meta">
            Entered at #{winner.preLotterySlot} Â· {movementLabel(winner.movement)}
            {#if winner.ownerTeamId !== winner.teamId}
              Â· Pick owned by {ownerAbbr(winner.ownerTeamId)}
            {/if}
            {#if winner.protectedRetained}
              Â· Protected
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

      <HotSeatLotteryOrderList {run} picks={orderedPicks} />
    </div>
  {/if}

  {#snippet footer()}
    <Button size="sm" tone="secondary" onclick={() => onOpenChange(false)}>Close</Button>
    <Button size="sm" tone="primary" onclick={oncontinue}>
      Meet the top five
      <ArrowRight size={14} aria-hidden="true" />
    </Button>
  {/snippet}
</DialogShell>

<style>
  :global(.ui-dialog-center.hs-dialog.hs-lottery-results-dialog) {
    --ui-dialog-pad-top: 1.15rem;
    --ui-dialog-pad-inline-start: 1.25rem;
    --ui-dialog-pad-inline-end: 1.25rem;
    --ui-dialog-pad-bottom: 1.15rem;
    --ui-dialog-footer-bg: #0b0d12;
    --ui-dialog-footer-line: var(--hs-line-soft);
    --ui-dialog-footer-pad-block: 0.7rem;
    --ui-dialog-footer-pad-inline: 1.25rem;
    --ui-dialog-footer-gap: 0.5rem;
    display: grid;
    gap: 0.9rem;
    max-height: 90dvh;
    border-color: color-mix(in oklab, var(--hs-gold) 42%, var(--hs-line-strong));
    background: linear-gradient(170deg, #13161f 0%, #090b10 100%);
    box-shadow: 0 34px 88px -24px rgb(0 0 0 / 0.96);
  }

  .hs-lot-results-heading {
    display: grid;
    gap: 0.15rem;
    min-width: 0;
  }

  .hs-lot-results-heading :global(h2) {
    margin: 0;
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
    display: block;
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

  @media (max-width: 640px) {
    :global(.ui-dialog-center.hs-dialog.hs-lottery-results-dialog) {
      --ui-dialog-pad-top: 0.9rem;
      --ui-dialog-pad-inline-start: 0.8rem;
      --ui-dialog-pad-inline-end: 0.8rem;
      --ui-dialog-pad-bottom: 0.9rem;
      --ui-dialog-footer-pad-inline: 0.8rem;
      max-height: 94dvh;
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
