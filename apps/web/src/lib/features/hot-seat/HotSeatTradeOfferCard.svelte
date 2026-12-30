<script lang="ts">
  import type { HotSeatTeam, TradeGmPersonality } from '@hoop-rush/data-contracts';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import HotSeatTradePackage from './HotSeatTradePackage.svelte';
  import {
    gmPersonalityLabel,
    gmPersonalityTone,
    teamIdentityOf,
  } from './hot-seat-presentation.js';
  import type { TradeAssetLine } from './hot-seat-trade.js';

  let {
    partner,
    seasonKey,
    sent,
    received,
    reason,
    partnerPersonality,
    valueDelta,
    variant,
    best = false,
    acceptDisabled,
    acceptTitle = null,
    expiryLabel = null,
    onEdit,
    onAccept,
    onDecline = undefined,
  }: {
    partner: HotSeatTeam | null;
    seasonKey: string;
    sent: readonly TradeAssetLine[];
    received: readonly TradeAssetLine[];
    reason: string;
    partnerPersonality: TradeGmPersonality;
    valueDelta: number;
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
  const deltaLabel = $derived(`${valueDelta >= 0 ? '+' : ''}${valueDelta.toFixed(1)}`);
  const valueTone = $derived(valueDelta > 0 ? 'positive' : valueDelta < 0 ? 'negative' : 'neutral');
</script>

<article
  class="trade-offer"
  data-variant={variant}
  data-best={best ? 'true' : undefined}
  aria-label={`${variant === 'incoming' ? 'Incoming offer' : 'Shop offer'} from ${partnerName}`}
>
  <header class="trade-offer-head">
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
          <Badge tone={valueTone}>Value {deltaLabel}</Badge>
          {#if expiryLabel !== null}
            <Badge tone="negative">{expiryLabel}</Badge>
          {/if}
        </div>
      </div>
    </div>
  </header>

  <HotSeatTradePackage {sent} {received} />

  <footer class="trade-offer-foot">
    <blockquote class="trade-offer-quote">“{reason}”</blockquote>
    <div class="trade-offer-actions">
      {#if onDecline !== undefined}
        <Button size="sm" tone="ghost" disabled={acceptDisabled} onclick={onDecline}>Decline</Button
        >
      {/if}
      <Button size="sm" tone="secondary" onclick={onEdit}>Edit in builder</Button>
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
  </footer>
</article>

<style>
  .trade-offer {
    display: grid;
    gap: 0.8rem;
    align-content: start;
    min-width: 0;
    /* Package layout keys off the card's own width, not the viewport, so
       half-width offer cards stack their sides instead of crushing them. */
    container-type: inline-size;
    padding: 0.95rem;
    border: 1px solid var(--hs-line, rgb(243 241 235 / 0.11));
    border-radius: 0.5rem;
    background:
      radial-gradient(90% 80% at 0% 0%, rgb(255 218 70 / 0.06), transparent 54%),
      linear-gradient(180deg, rgb(22 27 35 / 0.9), rgb(11 14 19 / 0.84));
    box-shadow:
      inset 0 1px 0 rgb(243 241 235 / 0.06),
      0 18px 42px -32px rgb(0 0 0 / 0.92);
  }

  .trade-offer[data-variant='incoming'] {
    background:
      radial-gradient(90% 80% at 100% 0%, rgb(255 218 70 / 0.07), transparent 54%),
      linear-gradient(180deg, rgb(22 27 35 / 0.9), rgb(11 14 19 / 0.84));
  }

  .trade-offer[data-best='true'] {
    border-color: color-mix(in oklab, var(--trade-gold, #ffda46) 44%, var(--hs-line, #ffffff));
    box-shadow:
      inset 0 1px 0 rgb(243 241 235 / 0.08),
      0 18px 42px -32px rgb(0 0 0 / 0.92),
      0 0 28px -18px rgb(255 218 70 / 0.55);
  }

  .trade-offer-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.65rem;
    min-width: 0;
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
    padding: 0.28rem;
    border: 1px solid var(--hs-line, rgb(243 241 235 / 0.11));
    border-radius: 999px;
    background: radial-gradient(circle at 36% 28%, #263044, #10141c 86%);
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.12);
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

  .trade-offer-foot {
    display: grid;
    gap: 0.65rem;
    min-width: 0;
  }

  .trade-offer-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.45rem;
    min-width: 0;
  }

  .trade-offer-actions :global(.ui-btn) {
    flex: 1 1 8rem;
  }

  .trade-offer-quote {
    margin: 0;
    padding-left: 0.65rem;
    border-left: 2px solid color-mix(in oklab, var(--trade-gold, #ffda46) 55%, transparent);
    color: var(--hs-muted, #a8b0be);
    font-size: 0.82rem;
    font-style: italic;
    line-height: 1.5;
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
    .trade-offer[data-variant='shop'] .trade-offer-actions {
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
    .trade-offer {
      padding: 1rem;
    }

    .trade-offer-foot {
      grid-template-columns: minmax(0, 1fr) auto;
      align-items: center;
      gap: 0.75rem;
    }

    .trade-offer-actions :global(.ui-btn) {
      flex: 0 0 auto;
    }
  }

  /* hs-desktop-scale: desktop scale-up (>=1024px) — larger type, airier rows,
     and bigger player wells. Mobile keeps the compact sizes above. */
  @media (min-width: 1024px) {
    .trade-offer {
      gap: 1.05rem;
      padding: 1.3rem;
    }
    .trade-offer-head {
      gap: 0.793rem;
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
    .trade-offer-foot {
      gap: 0.793rem;
    }
    .trade-offer-actions {
      gap: 0.6rem;
    }
    .trade-offer-actions :global(.ui-btn) {
      min-height: 2.9rem;
      padding-inline: 1.15rem;
      font-size: 0.98rem;
    }
    .trade-offer-quote {
      padding-left: 0.85rem;
      font-size: 1rem;
      line-height: 1.55;
    }
  }
</style>
