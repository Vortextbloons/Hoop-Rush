<script lang="ts">
  import type { HotSeatTeam, TradeGmPersonality } from '@hoop-rush/data-contracts';
  import { ArrowLeftRight, Ticket } from '@lucide/svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import HotSeatPortrait from './HotSeatPortrait.svelte';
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
    acceptDisabled,
    acceptTitle = null,
    onEdit,
    onAccept,
  }: {
    partner: HotSeatTeam | null;
    seasonKey: string;
    sent: readonly TradeAssetLine[];
    received: readonly TradeAssetLine[];
    reason: string;
    partnerPersonality: TradeGmPersonality;
    valueDelta: number;
    variant: 'shop' | 'incoming';
    acceptDisabled: boolean;
    acceptTitle?: string | null;
    onEdit: () => void;
    onAccept: () => void;
  } = $props();

  const partnerName = $derived(partner?.displayName ?? 'Rival front office');
  const deltaLabel = $derived(`${valueDelta >= 0 ? '+' : ''}${valueDelta.toFixed(1)}`);
</script>

{#snippet assetLine(line: TradeAssetLine)}
  <li class="offer-line">
    {#if line.kind === 'player' && line.playerId !== null}
      <span class="offer-line-avatar" aria-hidden="true">
        <HotSeatPortrait playerId={line.playerId} displayName={line.label} variant="circle" />
      </span>
    {:else}
      <span class="offer-line-avatar offer-line-avatar-pick" aria-hidden="true">
        <Ticket size={16} />
      </span>
    {/if}
    <span class="offer-line-copy">
      <strong>{line.label}</strong>
      <span>{line.meta}</span>
    </span>
    {#if line.kind === 'player' && line.overall !== null}
      <span class="offer-line-ovr">{line.overall}<small>OVR</small></span>
    {/if}
  </li>
{/snippet}

<article class="trade-offer" data-variant={variant}>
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
        <h3 class="trade-offer-name">{partnerName}</h3>
        <div class="trade-offer-tags">
          <Badge tone={gmPersonalityTone(partnerPersonality)}>
            {gmPersonalityLabel(partnerPersonality)}
          </Badge>
          <Badge tone={valueDelta >= 0 ? 'positive' : 'neutral'}>Value {deltaLabel}</Badge>
        </div>
      </div>
    </div>
    <div class="trade-offer-actions">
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
  </header>

  <div class="trade-offer-package">
    <section class="trade-offer-side" aria-label="You send">
      <div class="offer-side-head">
        <span class="offer-side-label">You send</span>
        <span class="offer-side-count">{sent.length} piece{sent.length === 1 ? '' : 's'}</span>
      </div>
      {#if sent.length === 0}
        <p class="offer-side-empty">No outgoing pieces</p>
      {:else}
        <ul class="offer-lines">
          {#each sent as line (`${line.kind}:${line.id}`)}
            {@render assetLine(line)}
          {/each}
        </ul>
      {/if}
    </section>

    <span class="offer-exchange" aria-hidden="true"><ArrowLeftRight size={16} /></span>

    <section class="trade-offer-side trade-offer-side-receive" aria-label="You receive">
      <div class="offer-side-head">
        <span class="offer-side-label">You receive</span>
        <span class="offer-side-count">
          {received.length} piece{received.length === 1 ? '' : 's'}
        </span>
      </div>
      {#if received.length === 0}
        <p class="offer-side-empty">No incoming pieces</p>
      {:else}
        <ul class="offer-lines">
          {#each received as line (`${line.kind}:${line.id}`)}
            {@render assetLine(line)}
          {/each}
        </ul>
      {/if}
    </section>
  </div>

  <blockquote class="trade-offer-quote">
    “{reason}”
  </blockquote>
</article>

<style>
  .trade-offer {
    display: grid;
    gap: 0.75rem;
    min-width: 0;
    padding: 0.85rem;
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

  .trade-offer-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.65rem;
    min-width: 0;
  }

  .trade-offer-partner {
    display: flex;
    align-items: center;
    gap: 0.65rem;
    min-width: 0;
  }

  .trade-offer-logo {
    display: grid;
    flex: none;
    place-items: center;
    width: 2.8rem;
    height: 2.8rem;
    padding: 0.25rem;
    border: 1px solid var(--hs-line, rgb(243 241 235 / 0.11));
    border-radius: 999px;
    background: linear-gradient(180deg, #222936, #10141b);
  }

  .trade-offer-title {
    display: grid;
    gap: 0.16rem;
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

  .trade-offer-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.45rem;
    width: 100%;
  }

  .trade-offer-actions :global(.ui-btn) {
    flex: 1 1 8rem;
  }

  .trade-offer-package {
    display: grid;
    gap: 0.55rem;
    align-items: stretch;
    min-width: 0;
  }

  .trade-offer-side {
    display: grid;
    align-content: start;
    gap: 0.42rem;
    min-width: 0;
    padding: 0.65rem;
    border: 1px solid var(--hs-line-soft, rgb(243 241 235 / 0.065));
    border-radius: 0.35rem;
    background: rgb(8 11 15 / 0.52);
  }

  .trade-offer-side-receive {
    border-color: rgb(255 218 70 / 0.2);
    background: linear-gradient(180deg, rgb(255 218 70 / 0.055), rgb(8 11 15 / 0.52));
  }

  .offer-side-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .offer-side-label {
    color: var(--hs-ink, #f3f1eb);
    font-size: 0.68rem;
    font-weight: 800;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .trade-offer-side-receive .offer-side-label {
    color: #ffec9e;
  }

  .offer-side-count {
    color: var(--hs-muted, #a8b0be);
    font-size: 0.64rem;
    font-variant-numeric: tabular-nums;
  }

  .offer-side-empty {
    margin: 0;
    padding: 0.35rem 0;
    color: var(--hs-muted, #a8b0be);
    font-size: 0.72rem;
    font-style: italic;
  }

  .offer-lines {
    display: grid;
    gap: 0.35rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .offer-line {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    min-width: 0;
  }

  .offer-line-avatar {
    display: grid;
    flex: none;
    place-items: center;
    width: 1.95rem;
    height: 1.95rem;
    overflow: hidden;
    border: 1px solid rgb(243 241 235 / 0.14);
    border-radius: 999px;
    background: #171c25;
  }

  .offer-line-avatar-pick {
    border-radius: 0.3rem;
    color: var(--trade-gold, #ffda46);
    background: #14130d;
  }

  .offer-line-copy {
    display: grid;
    flex: 1 1 auto;
    gap: 0.06rem;
    min-width: 0;
  }

  .offer-line-copy strong {
    overflow: hidden;
    font-size: 0.8rem;
    font-weight: 700;
    line-height: 1.2;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .offer-line-copy span {
    overflow: hidden;
    color: var(--hs-muted, #a8b0be);
    font-size: 0.64rem;
    font-variant-numeric: tabular-nums;
    line-height: 1.25;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .offer-line-ovr {
    display: grid;
    flex: none;
    justify-items: end;
    font-family: var(--hs-font-display, 'Barlow Condensed', system-ui, sans-serif);
    font-size: 1.1rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
    line-height: 0.9;
  }

  .offer-line-ovr small {
    margin-top: 0.12rem;
    color: var(--hs-muted, #a8b0be);
    font-family: var(--hs-font-body, 'Inter', system-ui, sans-serif);
    font-size: 0.46rem;
    font-weight: 700;
    letter-spacing: 0.04em;
  }

  .offer-exchange {
    display: grid;
    place-items: center;
    color: var(--trade-gold, #ffda46);
    opacity: 0.8;
  }

  .trade-offer-quote {
    margin: 0;
    padding-left: 0.65rem;
    border-left: 2px solid color-mix(in oklab, var(--trade-gold, #ffda46) 55%, transparent);
    color: var(--hs-muted, #a8b0be);
    font-size: 0.74rem;
    font-style: italic;
    line-height: 1.45;
  }

  @media (min-width: 560px) {
    .trade-offer {
      padding: 1rem;
    }

    .trade-offer-actions {
      width: auto;
    }

    .trade-offer-actions :global(.ui-btn) {
      flex: 0 0 auto;
    }

    .trade-offer-package {
      grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
      gap: 0.45rem;
    }
  }
</style>
