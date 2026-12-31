<script lang="ts">
  import type { HotSeatDraftAsset, HotSeatTeam } from '@hoop-rush/data-contracts';
  import { ArrowLeftRight, Lock, Shield } from '@lucide/svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import { assetShortLabel, teamColorsOf, teamIdentityOf } from './hot-seat-presentation.js';

  let {
    asset,
    originTeam = null,
    seasonKey,
    abbrOf,
    canShop,
    shopLockReason = null,
    frozen = false,
    busy = false,
    onShop,
  }: {
    asset: HotSeatDraftAsset;
    originTeam?: HotSeatTeam | null;
    seasonKey: string;
    abbrOf: (id: string) => string;
    canShop: boolean;
    shopLockReason?: string | null;
    frozen?: boolean;
    busy?: boolean;
    onShop: () => void;
  } = $props();

  const clubTeamId = $derived(
    asset.kind === 'swap' ? asset.counterpartyTeamId : asset.originalTeamId,
  );
  const clubAbbr = $derived(originTeam?.abbreviation ?? abbrOf(clubTeamId));
  const clubColors = $derived(teamColorsOf(clubTeamId));
  const assetLabel = $derived(assetShortLabel(asset, abbrOf));
  const roundLabel = $derived(asset.round === 1 ? '1st' : '2nd');
  const headline = $derived(asset.kind === 'swap' ? `Swap vs ${clubAbbr}` : `${clubAbbr} pick`);
  const subline = $derived(asset.kind === 'swap' ? 'Pick swap rights' : `Originally ${clubAbbr}`);
  const protectionLabel = $derived(
    asset.protection === 'unprotected'
      ? 'Unprotected'
      : asset.protection === 'lottery'
        ? 'Lottery protected'
        : 'Top-3 protected',
  );
  const accessibleLabel = $derived(
    `${assetLabel}, ${roundLabel} round ${asset.kind === 'swap' ? 'swap' : 'pick'}, ${protectionLabel}${
      frozen ? ', frozen by the second-apron penalty and cannot be traded' : ''
    }`,
  );
</script>

<article
  class="pick-card"
  data-round={asset.round}
  data-kind={asset.kind}
  data-protected={asset.protection === 'unprotected' ? undefined : 'true'}
  style={`--pick-club:${clubColors.primary};--pick-club-2:${clubColors.secondary};`}
  aria-label={accessibleLabel}
>
  <div class="pick-year-block">
    <strong class="pick-year">{asset.draftYear}</strong>
    <span class="pick-round">{roundLabel} round</span>
  </div>

  <div class="pick-body">
    {#if originTeam !== null}
      <span class="pick-club-tile" aria-hidden="true">
        <TeamLogo team={teamIdentityOf(originTeam)} {seasonKey} size="sm" />
      </span>
    {:else}
      <span class="pick-club-tile pick-club-tile-abbr" aria-hidden="true">{clubAbbr}</span>
    {/if}
    <div class="pick-copy">
      <strong class="pick-headline">{headline}</strong>
      <span class="pick-subline">{subline}</span>
      <span
        class="pick-stamp"
        data-clean={asset.protection === 'unprotected' ? 'true' : undefined}
        title={`Protection: ${asset.protection}`}
      >
        {#if asset.protection !== 'unprotected'}
          <Shield size={10} strokeWidth={2.4} aria-hidden="true" />
        {/if}
        <span class="pick-stamp-label">{protectionLabel}</span>
      </span>
      {#if frozen}
        <span class="pick-stamp pick-stamp-frozen">
          <Lock size={10} strokeWidth={2.4} aria-hidden="true" />
          <span class="pick-stamp-label">Frozen · 2nd apron</span>
        </span>
      {/if}
    </div>
  </div>

  <div class="pick-stub">
    <Button
      size="sm"
      tone="ghost"
      class="pick-shop"
      disabled={!canShop || busy}
      title={shopLockReason ?? `Shop ${assetLabel} in Trade Room`}
      aria-label={shopLockReason !== null
        ? `Shop ${assetLabel} disabled: ${shopLockReason}`
        : `Shop ${assetLabel}`}
      onclick={onShop}
    >
      {#if canShop}
        <ArrowLeftRight size={15} aria-hidden="true" />
      {:else}
        <Lock size={14} aria-hidden="true" />
      {/if}
      <span>Shop</span>
    </Button>
  </div>
</article>

<style>
  .pick-card {
    position: relative;
    container-type: inline-size;
    display: flex;
    align-items: stretch;
    min-width: 0;
    min-height: 4.85rem;
    overflow: hidden;
    border: 1px solid var(--hs-line, rgb(243 241 235 / 0.11));
    border-radius: 0.45rem;
    background: linear-gradient(180deg, rgb(20 25 34 / 0.92) 0%, rgb(9 12 16 / 0.82) 100%);
    color: var(--hs-ink, #f3f1eb);
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.06),
      0 10px 22px -18px rgb(0 0 0 / 0.9);
    transition:
      border-color 150ms ease,
      box-shadow 150ms ease,
      transform 150ms ease;
  }

  .pick-card:hover {
    border-color: color-mix(in oklab, var(--hs-select, #ffda46) 52%, var(--hs-line, #ffffff));
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.08),
      0 14px 26px -18px rgb(0 0 0 / 0.9);
    transform: translateY(-1px);
  }

  /* First-rounders carry the premium gold wash; second-rounders stay quiet steel. */
  .pick-card[data-round='1'] {
    background:
      radial-gradient(
        120% 150% at 0% 0%,
        color-mix(in oklab, var(--hs-select, #ffda46) 13%, transparent) 0%,
        transparent 58%
      ),
      linear-gradient(180deg, rgb(24 26 24 / 0.94) 0%, rgb(10 12 11 / 0.84) 100%);
  }

  .pick-year-block {
    display: grid;
    flex: none;
    align-content: center;
    justify-items: start;
    gap: 0.22rem;
    min-width: 5.4rem;
    padding: 0.6rem 0.55rem 0.6rem 0.85rem;
    border-right: 1px dashed rgb(243 241 235 / 0.16);
  }

  .pick-year {
    color: var(--hs-ink, #f3f1eb);
    font-family: var(--hs-font-display, 'Barlow Condensed', system-ui, sans-serif);
    font-size: 1.95rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
    letter-spacing: 0.005em;
    line-height: 0.9;
  }

  .pick-card[data-round='1'] .pick-year {
    color: #ffec9e;
  }

  .pick-round {
    color: var(--hs-muted, #a8b0be);
    font-size: 0.6rem;
    font-weight: 800;
    letter-spacing: 0.09em;
    line-height: 1;
    text-transform: uppercase;
  }

  .pick-card[data-round='1'] .pick-round {
    color: var(--hs-select, #ffda46);
  }

  .pick-body {
    display: flex;
    flex: 1 1 auto;
    align-items: center;
    gap: 0.62rem;
    min-width: 0;
    padding: 0.6rem 0.7rem;
  }

  .pick-club-tile {
    display: grid;
    flex: none;
    place-items: center;
    width: 2.7rem;
    height: 2.7rem;
    border: 1px solid color-mix(in oklab, var(--pick-club) 48%, transparent);
    border-radius: 0.42rem;
    background:
      radial-gradient(
        110% 110% at 30% 20%,
        color-mix(in oklab, var(--pick-club) 34%, transparent) 0%,
        transparent 72%
      ),
      linear-gradient(180deg, rgb(23 29 39 / 0.95), rgb(10 13 18 / 0.9));
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.09);
  }

  .pick-club-tile :global(.team-logo) {
    width: 100%;
    height: 100%;
  }

  .pick-club-tile-abbr {
    color: var(--hs-ink, #f3f1eb);
    font-family: var(--hs-font-display, 'Barlow Condensed', system-ui, sans-serif);
    font-size: 0.95rem;
    font-weight: 800;
    letter-spacing: 0.02em;
  }

  .pick-copy {
    display: grid;
    flex: 1 1 auto;
    gap: 0.1rem;
    min-width: 0;
    overflow: hidden;
  }

  .pick-headline {
    overflow: hidden;
    font-family: var(--hs-font-display, 'Barlow Condensed', system-ui, sans-serif);
    font-size: 1.22rem;
    font-weight: 800;
    letter-spacing: 0.015em;
    line-height: 1;
    text-overflow: ellipsis;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .pick-subline {
    overflow: hidden;
    color: var(--hs-muted, #a8b0be);
    font-size: 0.66rem;
    font-variant-numeric: tabular-nums;
    line-height: 1.25;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .pick-stamp {
    display: inline-flex;
    align-items: center;
    gap: 0.28rem;
    justify-self: start;
    min-width: 0;
    max-width: 100%;
    margin-top: 0.24rem;
    padding: 0.14rem 0.42rem;
    border: 1px solid color-mix(in oklab, var(--hs-warn, #f0a83a) 55%, transparent);
    border-radius: 999px;
    background: color-mix(in oklab, var(--hs-warn, #f0a83a) 12%, transparent);
    color: #f7c873;
    font-size: 0.58rem;
    font-weight: 800;
    letter-spacing: 0.05em;
    line-height: 1.2;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .pick-stamp :global(svg) {
    flex: none;
  }

  .pick-stamp-label {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .pick-stamp-frozen {
    border-color: rgb(120 192 240 / 0.5);
    background: rgb(120 192 240 / 0.14);
    color: #bfe3fb;
  }

  .pick-stamp[data-clean='true'] {
    border-color: color-mix(in oklab, var(--hs-select, #ffda46) 42%, transparent);
    background: color-mix(in oklab, var(--hs-select, #ffda46) 8%, transparent);
    color: #ffe9a3;
  }

  .pick-stub {
    display: flex;
    flex: none;
    align-items: stretch;
    border-left: 1px dashed rgb(243 241 235 / 0.18);
    background: linear-gradient(180deg, rgb(255 255 255 / 0.025), rgb(0 0 0 / 0.12));
  }

  .pick-stub :global(.pick-shop) {
    flex-direction: column;
    gap: 0.3rem;
    width: 3.9rem;
    min-height: 100%;
    padding: 0.72rem 0.3rem;
    border-radius: 0;
    color: var(--hs-muted, #a8b0be);
    font-size: 0.66rem;
    font-weight: 800;
    letter-spacing: 0.07em;
    text-transform: uppercase;
  }

  .pick-stub :global(.pick-shop:hover:not(:disabled)) {
    background: color-mix(in oklab, var(--hs-select, #ffda46) 14%, transparent);
    color: #ffec9e;
  }

  .pick-stub :global(.pick-shop:focus-visible) {
    outline: 2px solid var(--hs-select, #ffda46);
    outline-offset: -2px;
  }

  .pick-stub :global(.pick-shop:disabled) {
    opacity: 0.55;
  }

  @media (max-width: 380px) {
    .pick-year-block {
      min-width: 4.6rem;
      padding-left: 0.65rem;
    }

    .pick-year {
      font-size: 1.6rem;
    }

    .pick-stub :global(.pick-shop) {
      width: 3.2rem;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .pick-card {
      transition: none;
    }

    .pick-card:hover {
      transform: none;
    }
  }

  /* hs-desktop-scale: desktop scale-up (>=1024px) — larger type, airier rows,
     and bigger player wells. Mobile keeps the compact sizes above. */
  @media (min-width: 1024px) {
    .pick-year-block {
      gap: 0.2684rem;
      padding: 0.732rem 0.671rem 0.732rem 1.037rem;
    }
    .pick-year {
      font-size: 2.0865rem;
    }
    .pick-round {
      font-size: 0.792rem;
    }
    .pick-body {
      gap: 0.7564rem;
      padding: 0.732rem 0.854rem;
    }
    .pick-club-tile {
      width: 3.348rem;
      height: 3.348rem;
    }
    .pick-club-tile-abbr {
      font-size: 1.121rem;
    }
    .pick-copy {
      gap: 0.122rem;
    }
    .pick-headline {
      font-size: 1.3664rem;
    }
    .pick-subline {
      font-size: 0.8382rem;
    }
    .pick-stamp {
      gap: 0.3416rem;
      padding: 0.1708rem 0.5124rem;
      font-size: 0.7656rem;
    }
    .pick-stub :global(.pick-shop) {
      gap: 0.366rem;
      padding: 0.8784rem 0.366rem;
      font-size: 0.8382rem;
    }
  }

  /* Narrow-card containment: the cupboard grid can hand this card as little
     as 19.5rem, where the desktop-scale type above leaves the protection
     stamp wider than its column — it then spilled across the stub and
     overprinted SHOP. Shrink the fixed blocks (year, tile, stub) and the
     stamp itself as the card narrows so every label fits whole; the stamp's
     max-width/ellipsis above is only the safety net. These rules come last
     so they win over the viewport-based desktop scale at equal specificity. */
  @container (max-width: 26rem) {
    .pick-year-block {
      gap: 0.18rem;
      min-width: 5rem;
      padding: 0.55rem 0.45rem 0.55rem 0.7rem;
    }
    .pick-year {
      font-size: 1.8rem;
    }
    .pick-round {
      font-size: 0.57rem;
    }
    .pick-body {
      gap: 0.55rem;
      padding: 0.55rem 0.65rem;
    }
    .pick-club-tile {
      width: 2.9rem;
      height: 2.9rem;
    }
    .pick-club-tile-abbr {
      font-size: 0.88rem;
    }
    .pick-headline {
      font-size: 1.12rem;
    }
    .pick-subline {
      font-size: 0.62rem;
    }
    .pick-stamp {
      gap: 0.24rem;
      margin-top: 0.2rem;
      padding: 0.12rem 0.38rem;
      font-size: 0.62rem;
      letter-spacing: 0.04em;
    }
    .pick-stub :global(.pick-shop) {
      width: 3.5rem;
      gap: 0.26rem;
      padding: 0.6rem 0.25rem;
      font-size: 0.62rem;
    }
  }

  @container (max-width: 21.5rem) {
    .pick-year-block {
      min-width: 4.25rem;
      padding: 0.5rem 0.4rem 0.5rem 0.6rem;
    }
    .pick-year {
      font-size: 1.5rem;
    }
    .pick-round {
      font-size: 0.52rem;
      letter-spacing: 0.07em;
    }
    .pick-body {
      gap: 0.42rem;
      padding: 0.5rem;
    }
    .pick-club-tile {
      width: 2rem;
      height: 2rem;
    }
    .pick-club-tile :global(.team-logo) {
      width: 100%;
      height: 100%;
    }
    .pick-club-tile-abbr {
      font-size: 0.72rem;
    }
    .pick-headline {
      font-size: 0.98rem;
    }
    .pick-subline {
      font-size: 0.56rem;
    }
    .pick-stamp {
      gap: 0.2rem;
      padding: 0.1rem 0.3rem;
      font-size: 0.52rem;
      letter-spacing: 0.03em;
    }
    .pick-stub :global(.pick-shop) {
      width: 2.85rem;
      gap: 0.22rem;
      padding: 0.5rem 0.2rem;
      font-size: 0.56rem;
    }
  }

  @container (max-width: 17.5rem) {
    .pick-year-block {
      min-width: 3.6rem;
      padding-right: 0.3rem;
      padding-left: 0.5rem;
    }
    .pick-year {
      font-size: 1.28rem;
    }
    .pick-body {
      gap: 0.35rem;
      padding-right: 0.42rem;
      padding-left: 0.42rem;
    }
    .pick-club-tile :global(.team-logo) {
      width: 100%;
      height: 100%;
    }
    .pick-stamp {
      padding: 0.08rem 0.26rem;
      font-size: 0.48rem;
    }
    .pick-stub :global(.pick-shop) {
      width: 2.45rem;
    }
  }
</style>
