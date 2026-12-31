<script lang="ts">
  import type { FranchiseUniverseTeam, TradeGmPersonality } from '@hoop-rush/data-contracts';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Card from '#lib/components/ui/Card.svelte';
  import FranchiseUniverseTradeCapLines from './FranchiseUniverseTradeCapLines.svelte';
  import FranchiseUniverseTradePackage from './FranchiseUniverseTradePackage.svelte';
  import {
    gmPersonalityLabel,
    gmPersonalityTone,
    teamIdentityOf,
  } from './universe-presentation.js';
  import type { TradeAssetLine, TradeCapLineDisplay } from './universe-trade.js';

  let {
    partner,
    seasonKey,
    sent,
    received,
    capLines = [],
    scenarioId = undefined,
    partnerPersonality,
    variant,
    best = false,
    acceptDisabled,
    acceptTitle = null,
    expiryLabel = null,
    onEdit,
    onAccept,
    onDecline = undefined,
  }: {
    partner: FranchiseUniverseTeam | null;
    seasonKey: string;
    sent: readonly TradeAssetLine[];
    received: readonly TradeAssetLine[];
    /** Both teams' payroll before and after, when the caller priced the offer. */
    capLines?: readonly TradeCapLineDisplay[];
    scenarioId?: string | undefined;
    partnerPersonality: TradeGmPersonality;
    variant: 'shop' | 'incoming';
    best?: boolean;
    acceptDisabled: boolean;
    acceptTitle?: string | null;
    expiryLabel?: string | null;
    onEdit: () => void;
    onAccept: () => void;
    onDecline?: (() => void) | undefined;
  } = $props();

  const partnerName = $derived(partner?.displayName ?? 'Rival front office');
</script>

<Card
  as="article"
  padding="none"
  class="trade-offer"
  data-variant={variant}
  data-best={best ? 'true' : undefined}
  aria-label={`${variant === 'incoming' ? 'Incoming offer' : 'Shop offer'} from ${partnerName}`}
>
  {#snippet header()}
    <div class="trade-offer-partner">
      {#if partner !== null}
        <span class="trade-offer-logo" aria-hidden="true">
          <TeamLogo team={teamIdentityOf(partner)} {seasonKey} size="sm" />
        </span>
      {/if}
      <div class="trade-offer-title">
        <span class="hs-kicker">
          {variant === 'incoming' ? 'Incoming rival offer' : 'Shop offer'}
        </span>
        <div class="trade-offer-name-row">
          <h3 class="trade-offer-name">{partnerName}</h3>
          {#if best}
            <Badge tone="accent">Best offer</Badge>
          {/if}
        </div>
        <div class="trade-offer-tags">
          <Badge tone={gmPersonalityTone(partnerPersonality)}>
            {gmPersonalityLabel(partnerPersonality)} GM
          </Badge>
          {#if expiryLabel !== null}
            <Badge tone="negative">{expiryLabel}</Badge>
          {/if}
        </div>
      </div>
    </div>
  {/snippet}

  <FranchiseUniverseTradePackage {sent} {received} />

  <FranchiseUniverseTradeCapLines lines={capLines} {scenarioId} />

  {#snippet footer()}
    <div class="trade-offer-actions">
      {#if acceptDisabled}
        <p class="trade-offer-accept-reason" role="status">
          {acceptTitle ?? 'Accept unavailable right now — the trade desk is busy or locked.'}
        </p>
      {/if}
      {#if onDecline !== undefined}
        <Button size="sm" tone="ghost" disabled={acceptDisabled} onclick={onDecline}>
          Decline
        </Button>
      {/if}
      <Button size="sm" tone="secondary" class="trade-offer-edit" onclick={onEdit}>
        Edit in builder
      </Button>
      <Button
        size="sm"
        tone="primary"
        disabled={acceptDisabled}
        title={acceptTitle ?? undefined}
        onclick={onAccept}
      >
        Accept deal
      </Button>
    </div>
  {/snippet}
</Card>

<style>
  :global(.trade-offer) {
    --ui-card-line: var(--hs-line, rgb(243 241 235 / 0.11));
    --ui-card-radius: 0.5rem;
    --ui-card-bg:
      radial-gradient(90% 80% at 0% 0%, rgb(255 218 70 / 0.06), transparent 54%),
      linear-gradient(180deg, rgb(22 27 35 / 0.9), rgb(11 14 19 / 0.84));
    --ui-card-shadow: inset 0 1px 0 rgb(243 241 235 / 0.06), 0 18px 42px -32px rgb(0 0 0 / 0.92);
    --ui-card-body-gap: 0.8rem;
    --ui-card-header-gap: 0.2rem;
    --ui-card-footer-line: var(--hs-line-soft, rgb(243 241 235 / 0.08));
    --ui-card-footer-pad-top: 0.65rem;
    --ui-card-footer-gap: 0.65rem;
    /* Package layout keys off the card's own width, not the viewport, so
       half-width offer cards stack their sides instead of crushing them. */
    container-type: inline-size;
    padding: 0.95rem;
    transition:
      border-color 150ms ease,
      box-shadow 150ms ease;
  }

  :global(.trade-offer[data-variant='incoming']) {
    --ui-card-bg:
      radial-gradient(90% 80% at 100% 0%, rgb(255 218 70 / 0.07), transparent 54%),
      linear-gradient(180deg, rgb(22 27 35 / 0.9), rgb(11 14 19 / 0.84));
  }

  :global(.trade-offer[data-best='true']) {
    --ui-card-line: color-mix(in oklab, var(--trade-gold, #ffda46) 44%, var(--hs-line, #ffffff));
    --ui-card-shadow:
      inset 0 1px 0 rgb(243 241 235 / 0.08), 0 18px 42px -32px rgb(0 0 0 / 0.92),
      0 0 28px -18px rgb(255 218 70 / 0.55);
  }

  .trade-offer-partner {
    display: flex;
    align-items: center;
    gap: 0.7rem;
    min-width: 0;
  }

  .trade-offer-logo {
    display: grid;
    flex: none;
    place-items: center;
    width: 3rem;
    height: 3rem;
  }

  .trade-offer-logo :global(.team-logo) {
    width: 100%;
    height: 100%;
  }

  .trade-offer-title {
    display: grid;
    gap: 0.18rem;
    min-width: 0;
  }

  .trade-offer-name-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.3rem 0.5rem;
    min-width: 0;
  }

  .trade-offer-name {
    margin: 0;
    overflow: hidden;
    font-family: var(--hs-font-display, 'Barlow Condensed', system-ui, sans-serif);
    font-size: 1.5rem;
    font-weight: 800;
    letter-spacing: 0.01em;
    line-height: 0.95;
    text-overflow: ellipsis;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .trade-offer-tags {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem;
  }

  /* The Card footer is itself a flex row, so this div must claim the full
     row — otherwise it shrink-wraps to the buttons and every alignment /
     grid rule below silently does nothing (buttons stranded left). */
  .trade-offer-actions {
    display: flex;
    flex: 1 1 100%;
    flex-wrap: wrap;
    gap: 0.45rem;
    width: 100%;
    min-width: 0;
  }

  .trade-offer-accept-reason {
    flex: 1 1 100%;
    margin: 0;
    color: var(--hs-muted, rgb(243 241 235 / 0.62));
    font-size: 0.72rem;
    line-height: 1.4;
  }

  .trade-offer-actions :global(.ui-btn) {
    flex: 1 1 8rem;
  }

  /* Mobile: Accept is the decision — full-width primary pinned first, the
     secondary actions share the row under it (shop offers stack solo). */
  @media (max-width: 599px) {
    .trade-offer-logo {
      width: 2.65rem;
      height: 2.65rem;
    }
    .trade-offer-name {
      font-size: 1.4rem;
      white-space: normal;
    }
    .trade-offer-actions {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .trade-offer-accept-reason {
      grid-column: 1 / -1;
    }
    :global(.trade-offer[data-variant='shop']) .trade-offer-actions {
      grid-template-columns: minmax(0, 1fr);
    }
    .trade-offer-actions :global(.ui-btn) {
      flex: none;
      width: 100%;
      min-height: 2.9rem;
    }
    .trade-offer-actions :global(.ui-btn[data-tone='primary']) {
      grid-column: 1 / -1;
      order: -1;
      min-height: 3.15rem;
      font-size: 1rem;
      font-weight: 700;
    }
  }

  @media (min-width: 600px) {
    :global(.trade-offer) {
      padding: 1rem;
    }

    /* Decline anchors the left edge; Edit + Accept anchor the right with
       the primary at the edge (shop offers have no Decline, so the pair
       simply sits right). */
    .trade-offer-actions {
      justify-content: flex-start;
    }

    .trade-offer-actions :global(.trade-offer-edit) {
      margin-left: auto;
    }

    .trade-offer-actions :global(.ui-btn) {
      flex: 0 0 auto;
      min-height: 2.75rem;
    }
  }

  /* hs-desktop-scale: desktop scale-up (>=1024px) — larger type, airier rows,
     and bigger player wells. Mobile keeps the compact sizes above. */
  @media (min-width: 1024px) {
    :global(.trade-offer) {
      --ui-card-body-gap: 1.05rem;
      padding: 1.3rem;
    }
    .trade-offer-partner {
      gap: 0.854rem;
    }
    .trade-offer-logo {
      width: 4rem;
      height: 4rem;
      padding: 0.36rem;
    }
    .trade-offer-title {
      gap: 0.2196rem;
    }
    .trade-offer-name-row {
      gap: 0.366rem 0.61rem;
    }
    .trade-offer-name {
      font-size: 1.9rem;
    }
    .trade-offer-tags {
      gap: 0.427rem;
    }
    .trade-offer-actions {
      gap: 0.6rem;
    }
    .trade-offer-actions :global(.ui-btn) {
      min-height: 2.9rem;
      padding-inline: 1.15rem;
      font-size: 0.98rem;
    }
  }
</style>
