<script lang="ts">
  import type { HotSeatDraftAsset, HotSeatPlayer, HotSeatTeam } from '@hoop-rush/data-contracts';
  import { ArrowRight, Ticket } from '@lucide/svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import HotSeatPortrait from './HotSeatPortrait.svelte';
  import HotSeatTradeAssetSlot from './HotSeatTradeAssetSlot.svelte';
  import HotSeatTradeValueRing from './HotSeatTradeValueRing.svelte';
  import {
    assetShortLabel,
    formatMoneyForScenario,
    gmPersonalityLabel,
    gmPersonalityTone,
    teamColorsOf,
    teamIdentityOf,
  } from './hot-seat-presentation.js';
  import { formatSignedTradeMoney, headlineAssetFor, packageCountLabel } from './hot-seat-trade.js';

  let {
    side,
    team,
    seasonKey,
    scenarioId,
    roster,
    assets,
    selectedPlayerIds,
    selectedAssetIds,
    currentPayrollSim,
    projectedPayrollSim,
    payrollDeltaSim,
    abbrOf,
    playerTagsById = undefined,
    assetTagsById = undefined,
    frozenAssetIds = undefined,
    onTogglePlayer,
    onToggleAsset,
  }: {
    side: 'user' | 'partner' | 'third';
    team: HotSeatTeam;
    seasonKey: string;
    scenarioId: string;
    roster: readonly HotSeatPlayer[];
    assets: readonly HotSeatDraftAsset[];
    selectedPlayerIds: readonly string[];
    selectedAssetIds: readonly string[];
    currentPayrollSim: number;
    projectedPayrollSim: number;
    payrollDeltaSim: number;
    abbrOf: (id: string) => string;
    playerTagsById?: ReadonlyMap<string, readonly string[]> | undefined;
    assetTagsById?: ReadonlyMap<string, readonly string[]> | undefined;
    frozenAssetIds?: ReadonlySet<string> | undefined;
    onTogglePlayer: (playerId: string) => void;
    onToggleAsset: (assetId: string) => void;
  } = $props();

  const colors = $derived(teamColorsOf(team.teamId));
  const teamStyle = $derived(
    `--team-primary:${colors.primary};--team-secondary:${colors.secondary};`,
  );
  const headline = $derived(headlineAssetFor(roster, selectedPlayerIds, assets, selectedAssetIds));
  const headlinePlayer = $derived(headline?.kind === 'player' ? headline.player : null);
  const headlineAsset = $derived(headline?.kind === 'pick' ? headline.asset : null);
  const headlineSelected = $derived(headline?.selected ?? false);
  const headlineOvr = $derived(
    headlinePlayer === null ? null : Math.round(headlinePlayer.summaryRatings.overallRating),
  );
  const headlineSalary = $derived(
    headlinePlayer === null
      ? ''
      : formatMoneyForScenario(headlinePlayer.contract.salaryDollars, scenarioId),
  );
  const pickLabel = $derived(headlineAsset === null ? '' : assetShortLabel(headlineAsset, abbrOf));
  const packageLabel = $derived(
    packageCountLabel(selectedPlayerIds.length, selectedAssetIds.length),
  );
  const deltaTone = $derived(
    payrollDeltaSim > 0 ? 'increase' : payrollDeltaSim < 0 ? 'decrease' : 'flat',
  );
  const deltaText = $derived(formatSignedTradeMoney(payrollDeltaSim, scenarioId));
  const roleLabel = $derived(
    side === 'user' ? 'Your franchise' : side === 'third' ? 'Third team' : 'Trade partner',
  );
</script>

<article
  class="trade-team"
  data-side={side}
  style={teamStyle}
  aria-label={`${team.displayName} trade board`}
>
  <header class="trade-team-head">
    <div class="trade-team-title">
      <span class="trade-team-role">{roleLabel}</span>
      <h3 class="trade-team-name">{team.displayName}</h3>
      <span class="trade-team-sub">
        {team.abbreviation} · {roster.length} player{roster.length === 1 ? '' : 's'} · {assets.length}
        pick{assets.length === 1 ? '' : 's'}
      </span>
    </div>
    <span class="trade-team-logo" aria-hidden="true">
      <TeamLogo team={teamIdentityOf(team)} {seasonKey} size="md" />
    </span>
  </header>

  <div class="trade-team-meta">
    <span class="trade-team-package">{packageLabel}</span>
    {#if side !== 'user'}
      <Badge tone={gmPersonalityTone(team.gmPersonality)}>
        {gmPersonalityLabel(team.gmPersonality)} GM
      </Badge>
    {:else}
      <span class="trade-team-control">You control this board</span>
    {/if}
  </div>

  <section class="trade-hero" aria-label={`${team.displayName} headline asset`}>
    <span class="trade-hero-watermark" aria-hidden="true">{team.abbreviation}</span>
    {#if headlinePlayer !== null}
      <div class="trade-hero-portrait">
        <HotSeatPortrait
          playerId={headlinePlayer.playerId}
          displayName={headlinePlayer.displayName}
          variant="cutout"
          frame="hero"
          eager
        />
      </div>
      <div class="trade-hero-ring">
        <HotSeatTradeValueRing
          overall={headlineOvr}
          size="lg"
          accent={colors.primary}
          selected={headlineSelected}
        />
      </div>
      <div class="trade-hero-nameplate">
        <span class="trade-hero-tag">
          {headlineSelected ? 'Headline piece' : side === 'user' ? 'Top asset' : 'Top target'}
        </span>
        <strong class="trade-hero-name">{headlinePlayer.displayName}</strong>
        <span class="trade-hero-meta">
          {headlinePlayer.positions.primary} · {headlineSalary} · {headlinePlayer.contract
            .yearsRemaining}y
        </span>
      </div>
    {:else if headlineAsset !== null}
      <div class="trade-hero-pick-card">
        <span class="trade-hero-pick-icon" aria-hidden="true"><Ticket size={30} /></span>
        <div class="min-w-0">
          <span class="trade-hero-tag">
            {headlineSelected ? 'Headline pick' : side === 'user' ? 'Top asset' : 'Top target'}
          </span>
          <strong class="trade-hero-pick-name">{pickLabel}</strong>
          <span class="trade-hero-meta">
            {headlineAsset.draftYear} · {headlineAsset.round === 1 ? '1st' : '2nd'} round ·
            {headlineAsset.kind === 'swap' ? 'swap' : 'pick'} · {headlineAsset.protection}
          </span>
        </div>
      </div>
    {:else}
      <div class="trade-hero-empty">
        <span class="trade-hero-empty-icon" aria-hidden="true"><Ticket size={24} /></span>
        <strong>No trade assets</strong>
        <span>This franchise has no players or picks available to move.</span>
      </div>
    {/if}
  </section>

  <section class="trade-slots" aria-label={`${team.displayName} tradable assets`}>
    <div class="trade-slots-head">
      <span class="hs-kicker">Player slots</span>
      <span class="trade-slots-count">{selectedPlayerIds.length} selected</span>
    </div>
    {#if roster.length === 0}
      <p class="trade-slots-empty">No players available on this roster.</p>
    {:else}
      <div class="trade-slot-list">
        {#each roster as player (player.playerId)}
          <HotSeatTradeAssetSlot
            kind="player"
            {player}
            selected={selectedPlayerIds.includes(player.playerId)}
            {scenarioId}
            {abbrOf}
            tags={playerTagsById?.get(player.playerId) ?? []}
            onToggle={() => onTogglePlayer(player.playerId)}
          />
        {/each}
      </div>
    {/if}

    <div class="trade-slots-head trade-slots-head-picks">
      <span class="hs-kicker">Picks &amp; swaps</span>
      <span class="trade-slots-count">{selectedAssetIds.length} selected</span>
    </div>
    {#if assets.length === 0}
      <p class="trade-slots-empty">No owned draft picks or swaps in the cupboard.</p>
    {:else}
      <div class="trade-slot-list trade-slot-list-picks">
        {#each assets as asset (asset.pickId)}
          <HotSeatTradeAssetSlot
            kind="pick"
            {asset}
            selected={selectedAssetIds.includes(asset.pickId)}
            {scenarioId}
            {abbrOf}
            tags={assetTagsById?.get(asset.pickId) ?? []}
            frozen={frozenAssetIds?.has(asset.pickId) ?? false}
            onToggle={() => onToggleAsset(asset.pickId)}
          />
        {/each}
      </div>
    {/if}
  </section>

  <footer class="trade-salary" aria-label={`${team.displayName} salary impact`}>
    <div class="trade-salary-head">
      <span class="hs-kicker">Salary impact</span>
      <span class="trade-salary-delta" data-tone={deltaTone}>{deltaText}</span>
    </div>
    <div class="trade-salary-flow">
      <div class="trade-salary-cell">
        <span>Before</span>
        <strong>{formatMoneyForScenario(currentPayrollSim, scenarioId)}</strong>
      </div>
      <span class="trade-salary-arrow" aria-hidden="true">
        <ArrowRight size={15} />
      </span>
      <div class="trade-salary-cell">
        <span>After trade</span>
        <strong class="trade-salary-after"
          >{formatMoneyForScenario(projectedPayrollSim, scenarioId)}</strong
        >
      </div>
    </div>
  </footer>
</article>

<style>
  .trade-team {
    --team-primary: var(--hs-rim, #007ac1);
    --team-secondary: var(--hs-rim-2, #ef3b24);
    display: grid;
    align-content: start;
    min-width: 0;
    gap: 0.75rem;
    padding: 0.9rem;
    border: 1px solid var(--hs-line, rgb(243 241 235 / 0.11));
    border-radius: 0.55rem;
    background:
      radial-gradient(
        120% 55% at 12% 0%,
        color-mix(in oklab, var(--team-primary) 16%, transparent) 0%,
        transparent 64%
      ),
      linear-gradient(180deg, #151a22 0%, #0d1015 100%);
    box-shadow:
      inset 0 1px 0 rgb(243 241 235 / 0.08),
      0 22px 48px -32px rgb(0 0 0 / 0.95);
  }

  .trade-team[data-side='partner'],
  .trade-team[data-side='third'] {
    background:
      radial-gradient(
        120% 55% at 88% 0%,
        color-mix(in oklab, var(--team-primary) 16%, transparent) 0%,
        transparent 64%
      ),
      linear-gradient(180deg, #151a22 0%, #0d1015 100%);
  }

  .trade-team-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    min-width: 0;
  }

  .trade-team-title {
    display: grid;
    min-width: 0;
    gap: 0.12rem;
  }

  .trade-team-role {
    color: color-mix(in oklab, var(--team-primary) 55%, #f3f1eb);
    font-size: 0.69rem;
    font-weight: 800;
    letter-spacing: 0.07em;
    line-height: 1.2;
    text-transform: uppercase;
  }

  .trade-team-name {
    margin: 0;
    overflow: hidden;
    font-family: var(--hs-font-display, 'Barlow Condensed', system-ui, sans-serif);
    font-size: clamp(1.35rem, 2.2vw, 1.75rem);
    font-weight: 800;
    letter-spacing: 0.01em;
    line-height: 0.95;
    text-overflow: ellipsis;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .trade-team-sub {
    color: var(--hs-muted, #a8b0be);
    font-size: 0.68rem;
    font-variant-numeric: tabular-nums;
    line-height: 1.25;
  }

  .trade-team-logo {
    display: grid;
    flex: none;
    place-items: center;
    width: 3.5rem;
    height: 3.5rem;
    padding: 0.35rem;
    border: 1px solid color-mix(in oklab, var(--team-primary) 38%, rgb(243 241 235 / 0.14));
    border-radius: 999px;
    background:
      radial-gradient(circle at 35% 28%, rgb(243 241 235 / 0.18), transparent 54%),
      linear-gradient(180deg, #202733, #11151d);
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.12);
  }

  .trade-team-meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.4rem 0.6rem;
    padding-bottom: 0.55rem;
    border-bottom: 1px solid var(--hs-line-soft, rgb(243 241 235 / 0.065));
  }

  .trade-team-package {
    color: var(--hs-ink, #f3f1eb);
    font-size: 0.72rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }

  .trade-team-control {
    color: var(--hs-muted, #a8b0be);
    font-size: 0.67rem;
    font-weight: 600;
  }

  .trade-hero {
    position: relative;
    isolation: isolate;
    min-height: 12.6rem;
    overflow: hidden;
    border: 1px solid color-mix(in oklab, var(--team-primary) 34%, rgb(243 241 235 / 0.1));
    border-radius: 0.45rem;
    background: linear-gradient(
      145deg,
      color-mix(in oklab, var(--team-primary) 54%, #10141b) 0%,
      color-mix(in oklab, var(--team-primary) 26%, #0c1015) 44%,
      #0b0e13 100%
    );
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.14),
      inset 0 -48px 48px -36px rgb(0 0 0 / 0.85);
  }

  .trade-hero::before {
    content: '';
    position: absolute;
    inset: 0;
    z-index: -1;
    background:
      radial-gradient(
        80% 65% at 88% 8%,
        color-mix(in oklab, var(--team-secondary) 45%, transparent) 0%,
        transparent 58%
      ),
      repeating-linear-gradient(-45deg, rgb(255 255 255 / 0.035) 0 1px, transparent 1px 12px);
    pointer-events: none;
  }

  .trade-hero-watermark {
    position: absolute;
    top: -0.1rem;
    right: 0.25rem;
    z-index: -1;
    color: rgb(255 255 255 / 0.11);
    font-family: var(--hs-font-display, 'Barlow Condensed', system-ui, sans-serif);
    font-size: clamp(4.4rem, 9vw, 6.8rem);
    font-weight: 800;
    letter-spacing: -0.04em;
    line-height: 0.8;
    text-transform: uppercase;
    user-select: none;
  }

  .trade-hero-portrait {
    position: absolute;
    inset: 0 0.4rem 1.9rem;
    display: flex;
    align-items: flex-end;
    justify-content: center;
    pointer-events: none;
  }

  .trade-hero-ring {
    position: absolute;
    right: 0.65rem;
    bottom: 0.6rem;
    z-index: 2;
    padding: 0.15rem;
    border-radius: 999px;
    background: rgb(8 10 14 / 0.56);
    backdrop-filter: blur(6px);
    -webkit-backdrop-filter: blur(6px);
  }

  .trade-hero-nameplate {
    position: absolute;
    right: 6.55rem;
    bottom: 0.62rem;
    left: 0.72rem;
    z-index: 2;
    display: grid;
    gap: 0.12rem;
    min-width: 0;
    text-shadow: 0 2px 10px rgb(0 0 0 / 0.72);
  }

  .trade-hero-tag {
    display: block;
    color: color-mix(in oklab, var(--trade-gold, #ffda46) 78%, #fff4c2);
    font-size: 0.6rem;
    font-weight: 800;
    letter-spacing: 0.08em;
    line-height: 1.2;
    text-transform: uppercase;
  }

  .trade-hero-name {
    display: block;
    overflow: hidden;
    font-family: var(--hs-font-display, 'Barlow Condensed', system-ui, sans-serif);
    font-size: clamp(1.5rem, 2.8vw, 2rem);
    font-weight: 800;
    letter-spacing: 0.005em;
    line-height: 0.9;
    text-overflow: ellipsis;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .trade-hero-meta {
    display: block;
    overflow: hidden;
    color: rgb(243 241 235 / 0.8);
    font-size: 0.68rem;
    font-variant-numeric: tabular-nums;
    line-height: 1.25;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .trade-hero-pick-card {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    gap: 0.9rem;
    padding: 1rem;
  }

  .trade-hero-pick-icon {
    display: grid;
    flex: none;
    place-items: center;
    width: 4.5rem;
    height: 4.5rem;
    border: 1px dashed color-mix(in oklab, var(--trade-gold, #ffda46) 55%, transparent);
    border-radius: 0.45rem;
    background: linear-gradient(135deg, rgb(255 218 70 / 0.14), rgb(10 13 18 / 0.5));
    color: var(--trade-gold, #ffda46);
  }

  .trade-hero-pick-name {
    display: block;
    margin: 0.18rem 0;
    font-family: var(--hs-font-display, 'Barlow Condensed', system-ui, sans-serif);
    font-size: clamp(1.4rem, 2.5vw, 1.85rem);
    font-weight: 800;
    line-height: 0.95;
    text-transform: uppercase;
    overflow-wrap: anywhere;
  }

  .trade-hero-empty {
    position: absolute;
    inset: 0;
    display: grid;
    align-content: center;
    justify-items: center;
    gap: 0.35rem;
    padding: 1rem;
    color: var(--hs-muted, #a8b0be);
    text-align: center;
    font-size: 0.75rem;
  }

  .trade-hero-empty strong {
    color: var(--hs-ink, #f3f1eb);
    font-family: var(--hs-font-display, 'Barlow Condensed', system-ui, sans-serif);
    font-size: 1.35rem;
    text-transform: uppercase;
  }

  .trade-hero-empty-icon {
    color: var(--trade-gold, #ffda46);
    opacity: 0.8;
  }

  .trade-slots {
    display: grid;
    min-width: 0;
    gap: 0.42rem;
  }

  .trade-slots-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .trade-slots-head-picks {
    margin-top: 0.2rem;
    padding-top: 0.55rem;
    border-top: 1px solid var(--hs-line-soft, rgb(243 241 235 / 0.065));
  }

  .trade-slots-count {
    color: var(--hs-muted, #a8b0be);
    font-size: 0.65rem;
    font-variant-numeric: tabular-nums;
    font-weight: 600;
  }

  .trade-slot-list {
    display: grid;
    gap: 0.35rem;
    max-height: 18rem;
    padding-right: 0.2rem;
    overflow-y: auto;
    overscroll-behavior: contain;
    scrollbar-color: color-mix(in oklab, var(--team-primary) 45%, #374151) transparent;
    scrollbar-width: thin;
  }

  .trade-slot-list-picks {
    max-height: 11rem;
  }

  .trade-slots-empty {
    margin: 0;
    padding: 0.65rem 0.7rem;
    border: 1px dashed var(--hs-line, rgb(243 241 235 / 0.11));
    border-radius: 0.3rem;
    color: var(--hs-muted, #a8b0be);
    font-size: 0.72rem;
    line-height: 1.35;
  }

  .trade-salary {
    display: grid;
    gap: 0.5rem;
    margin-top: 0.1rem;
    padding: 0.72rem 0.78rem;
    border: 1px solid var(--hs-line, rgb(243 241 235 / 0.11));
    border-radius: 0.4rem;
    background: linear-gradient(180deg, rgb(10 13 18 / 0.7), rgb(17 21 28 / 0.86));
  }

  .trade-salary-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .trade-salary-delta {
    font-family: var(--hs-font-display, 'Barlow Condensed', system-ui, sans-serif);
    font-size: 1.25rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
    line-height: 1;
  }

  .trade-salary-delta[data-tone='increase'] {
    color: var(--hs-warn, #f0a83a);
  }

  .trade-salary-delta[data-tone='decrease'] {
    color: var(--hs-good, #2ec971);
  }

  .trade-salary-delta[data-tone='flat'] {
    color: var(--hs-muted, #a8b0be);
  }

  .trade-salary-flow {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
    align-items: center;
    gap: 0.55rem;
  }

  .trade-salary-cell {
    display: grid;
    gap: 0.08rem;
    min-width: 0;
  }

  .trade-salary-cell span {
    color: var(--hs-muted, #a8b0be);
    font-size: 0.61rem;
    font-weight: 600;
    letter-spacing: 0.03em;
    text-transform: uppercase;
  }

  .trade-salary-cell strong {
    font-family: var(--hs-font-display, 'Barlow Condensed', system-ui, sans-serif);
    font-size: 1.25rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
    line-height: 1;
  }

  .trade-salary-after {
    color: #ffec9e;
  }

  .trade-salary-arrow {
    display: grid;
    place-items: center;
    color: color-mix(in oklab, var(--team-primary) 60%, #f3f1eb);
  }

  @media (min-width: 900px) {
    .trade-hero {
      min-height: 13.5rem;
    }
  }

  @media (max-width: 420px) {
    .trade-team {
      padding: 0.75rem;
    }

    .trade-hero {
      min-height: 11.5rem;
    }

    .trade-hero-nameplate {
      right: 5.3rem;
      left: 0.6rem;
      bottom: 0.55rem;
    }

    .trade-hero-ring {
      right: 0.45rem;
      bottom: 0.45rem;
      transform: scale(0.88);
      transform-origin: bottom right;
    }

    .trade-salary {
      padding: 0.62rem;
    }

    .trade-salary-cell strong {
      font-size: 1.1rem;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .trade-hero-portrait :global(.hs-portrait-img) {
      transition: none;
    }
  }

  /* hs-desktop-scale: desktop scale-up (>=1024px) — larger type, airier rows,
     and bigger player wells. Mobile keeps the compact sizes above. */
  @media (min-width: 1024px) {
    .trade-team {
      gap: 0.915rem;
      padding: 1.098rem;
    }
    .trade-team-head {
      gap: 0.915rem;
    }
    .trade-team-title {
      gap: 0.1464rem;
    }
    .trade-team-role {
      font-size: 0.8763rem;
    }
    .trade-team-sub {
      font-size: 0.8636rem;
    }
    .trade-team-logo {
      width: 4.34rem;
      height: 4.34rem;
      padding: 0.427rem;
    }
    .trade-team-meta {
      gap: 0.488rem 0.732rem;
      padding-bottom: 0.671rem;
    }
    .trade-team-package {
      font-size: 0.9144rem;
    }
    .trade-team-control {
      font-size: 0.8509rem;
    }
    .trade-hero-ring {
      padding: 0.183rem;
    }
    .trade-hero-nameplate {
      gap: 0.1464rem;
    }
    .trade-hero-tag {
      font-size: 0.792rem;
    }
    .trade-hero-meta {
      font-size: 0.8636rem;
    }
    .trade-hero-pick-card {
      gap: 1.098rem;
      padding: 1.22rem;
    }
    .trade-hero-pick-icon {
      width: 5.58rem;
      height: 5.58rem;
    }
    .trade-hero-empty {
      gap: 0.427rem;
      padding: 1.22rem;
      font-size: 0.915rem;
    }
    .trade-hero-empty strong {
      font-size: 1.512rem;
    }
    .trade-slots {
      gap: 0.5124rem;
    }
    .trade-slots-head {
      gap: 0.61rem;
    }
    .trade-slots-head-picks {
      padding-top: 0.671rem;
    }
    .trade-slots-count {
      font-size: 0.8255rem;
    }
    .trade-slot-list {
      gap: 0.427rem;
      padding-right: 0.244rem;
    }
    .trade-slots-empty {
      padding: 0.793rem 0.854rem;
      font-size: 0.9144rem;
    }
    .trade-salary {
      gap: 0.61rem;
      padding: 0.8784rem 0.9516rem;
    }
    .trade-salary-head {
      gap: 0.61rem;
    }
    .trade-salary-delta {
      font-size: 1.4rem;
    }
    .trade-salary-flow {
      gap: 0.671rem;
    }
    .trade-salary-cell {
      gap: 0.0976rem;
    }
    .trade-salary-cell span {
      font-size: 0.8052rem;
    }
    .trade-salary-cell strong {
      font-size: 1.4rem;
    }
  }
</style>
