<script lang="ts">
  import Button from '#lib/components/ui/Button.svelte';
  import CapRushBidStepper from './CapRushBidStepper.svelte';
  import type {
    CapRushMultiplayerAuction,
    CapRushMultiplayerMarketPlayer,
    CapRushMultiplayerSeatId,
  } from '@hoop-rush/data-contracts';
  import type { CapRushBidDraft } from './cap-rush-bid-draft.svelte.js';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import type { CapRushArt } from '../cap-rush/cap-rush-art.js';
  import { trackBottomChrome } from '#lib/actions/bottom-chrome.js';
  import { initialsOf } from '../cap-rush/cap-rush-presentation.js';
  import {
    auctionClock,
    money,
    lotState,
    seatLabelFor,
  } from './cap-rush-multiplayer-presentation.js';

  let {
    player,
    auction,
    localSeat,
    nowMs,
    art = null,
    draft,
    adjustable = false,
    proposedTotal,
    pending = false,
    pendingTotal = null,
    canSubmit = false,
    pendingNote = null,
    rejectedMessage = null,
    oncancelbid = null,
    cancelBusy = false,
    onopensheet,
    onsubmit,
  }: {
    player: CapRushMultiplayerMarketPlayer;
    auction: CapRushMultiplayerAuction | null;
    localSeat: CapRushMultiplayerSeatId;
    nowMs: number;
    art?: CapRushArt | null;
    draft: CapRushBidDraft;
    adjustable?: boolean;
    proposedTotal: number | null;
    pending?: boolean;
    pendingTotal?: number | null;
    canSubmit?: boolean;
    pendingNote?: string | null;
    rejectedMessage?: string | null;
    oncancelbid?: (() => void) | null;
    cancelBusy?: boolean;
    onopensheet: () => void;
    onsubmit: () => void;
  } = $props();

  const face = $derived(art === null ? null : art.faceFor(player.source));
  const initials = $derived(initialsOf(player.displayName));
  const offerDollars = $derived(auction?.leaderBidDollars ?? player.minimumBidDollars);
  const clock = $derived(auctionClock(auction, nowMs));
  const clockLabelText = $derived(auction?.status === 'open' ? 'Closes' : 'Status');
  const leaderText = $derived.by(() => {
    if (auction === null) return 'Not opened';
    if (auction.status === 'closed') {
      if (auction.winningSeat === null) return 'Unsold';
      return auction.winningSeat === localSeat ? 'Sold to you' : 'Sold to opponent';
    }
    return auction.leaderSeat === null
      ? 'No bids'
      : `${seatLabelFor(auction.leaderSeat, localSeat)} lead`;
  });
</script>

<div
  use:trackBottomChrome
  class="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card/95 backdrop-blur supports-[backdrop-filter]:bg-card/90 md:hidden"
  data-player-id={player.playerId}
  data-lot-state={auction === null ? 'upcoming' : lotState(auction, localSeat)}
  data-selected="true"
>
  <div
    class="mx-auto flex w-full max-w-3xl flex-col gap-1.5 px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]"
  >
    <Button
      variant="surface"
      class="flex min-h-11 min-w-0 items-center gap-2 rounded-xl border border-border bg-surface-1 px-2 py-1.5 text-left"
      aria-label={`Open bid details for ${player.displayName}`}
      onclick={onopensheet}
    >
      {#if face !== null && art !== null}
        <PlayerPortrait
          player={face}
          manifest={art.manifest}
          size="sm"
          fallbackInitials={initials}
          eager
        />
      {:else}
        <span
          class="grid h-9 w-9 shrink-0 place-items-center rounded-md bg-surface-3 font-display text-xs font-extrabold text-muted-foreground"
          aria-hidden="true"
        >
          {initials}
        </span>
      {/if}
      <span class="min-w-0 flex-1">
        <span class="block truncate font-display text-sm leading-tight font-extrabold">
          {player.displayName}
        </span>
        <span class="block truncate font-mono text-[11px] text-muted-foreground">
          {leaderText} · {money(offerDollars)}
        </span>
      </span>
      <span class="shrink-0 text-right">
        <span class="block font-mono text-[11px] tracking-[0.08em] text-muted-foreground uppercase">
          {clockLabelText}
        </span>
        <span
          class="block font-mono text-sm font-bold tabular-nums"
          class:text-negative={clock.urgent}
        >
          {clock.label}
        </span>
      </span>
    </Button>

    {#if adjustable}
      <CapRushBidStepper {draft} {pending} />
    {/if}

    <div class="flex items-center gap-2">
      <Button variant="surface" class="min-h-12 min-w-0 flex-1 text-left" onclick={onopensheet}>
        <p
          class="font-mono text-[11px] font-bold tracking-[0.08em] text-muted-foreground uppercase"
        >
          Your total · tap amount to edit
        </p>
        {#if pending}
          <p
            class="truncate font-mono text-sm font-bold text-accent tabular-nums"
            aria-live="polite"
          >
            Placing bid… {pendingTotal === null ? '' : money(pendingTotal)}
          </p>
        {:else}
          <p class="truncate font-mono text-sm font-bold tabular-nums">
            {proposedTotal === null ? '—' : money(proposedTotal)}
          </p>
        {/if}
      </Button>
      <Button
        tone="primary"
        class="min-h-12 min-w-24 shrink-0"
        disabled={pending}
        onclick={() => {
          if (canSubmit) onsubmit();
          else onopensheet();
        }}
      >
        {pending
          ? 'Placing…'
          : canSubmit
            ? `Bid ${proposedTotal === null ? '' : money(proposedTotal)}`
            : 'Review bid'}
      </Button>
    </div>

    {#if auction?.status === 'open' && auction.leaderSeat === localSeat && oncancelbid !== null}
      <Button
        tone="secondary"
        class="min-h-11 w-full"
        aria-label={`Cancel bid on ${player.displayName}`}
        title={clock.remainingMs <= 0 ? 'Bidding clock has expired' : undefined}
        disabled={cancelBusy || pending || clock.remainingMs <= 0}
        onclick={oncancelbid}
      >
        Cancel bid
      </Button>
    {/if}

    {#if pendingNote !== null && !pending}
      <p class="truncate text-[11px] font-semibold text-accent" aria-live="polite">{pendingNote}</p>
    {:else if rejectedMessage !== null && !pending}
      <p class="truncate text-[11px] font-semibold text-negative" aria-live="polite">
        {rejectedMessage}
      </p>
    {/if}
  </div>
</div>
