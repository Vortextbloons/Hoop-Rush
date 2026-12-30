<script lang="ts">
  import type { HotSeatDraftAsset, HotSeatPlayer, HotSeatTeam } from '@hoop-rush/data-contracts';
  import { Ticket } from '@lucide/svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import TradePieceOptionRow from '#lib/components/basketball/trade/TradePieceOptionRow.svelte';
  import TradeSalaryTotals from '#lib/components/basketball/trade/TradeSalaryTotals.svelte';
  import HotSeatTradeValueRing from './HotSeatTradeValueRing.svelte';
  import {
    assetShortLabel,
    formatMoneyForScenario,
    gmPersonalityLabel,
    gmPersonalityTone,
    teamColorsOf,
    teamIdentityOf,
  } from './hot-seat-presentation.js';
  import {
    draftAssetTradePieceOf,
    formatSignedTradeMoney,
    headlineAssetFor,
    packageCountLabel,
    playerTradePieceOf,
    salaryDeltaToneOf,
    tradeBlockTagLabel,
  } from './hot-seat-trade.js';
  import type { HotSeatPlayerFlavor } from './hot-seat-flavor.js';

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
    flavorByPlayerId = undefined,
    assetTagsById = undefined,
    frozenAssetIds = undefined,
    onTogglePlayer,
    onToggleAsset,
  }: {
    side: 'user' | 'partner' | 'third';
    team: HotSeatTeam;
    seasonKey: string;
    scenarioId: string | undefined;
    roster: readonly HotSeatPlayer[];
    assets: readonly HotSeatDraftAsset[];
    selectedPlayerIds: readonly string[];
    selectedAssetIds: readonly string[];
    currentPayrollSim: number;
    projectedPayrollSim: number;
    payrollDeltaSim: number;
    abbrOf: (id: string) => string;
    playerTagsById?: ReadonlyMap<string, readonly string[]> | undefined;
    flavorByPlayerId?: ReadonlyMap<string, HotSeatPlayerFlavor>;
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
  const headlineArchetype = $derived(
    headlinePlayer === null
      ? null
      : (flavorByPlayerId?.get(headlinePlayer.playerId)?.archetype ?? null),
  );
  const pickLabel = $derived(headlineAsset === null ? '' : assetShortLabel(headlineAsset, abbrOf));
  const packageLabel = $derived(
    packageCountLabel(selectedPlayerIds.length, selectedAssetIds.length),
  );
  const deltaText = $derived(formatSignedTradeMoney(payrollDeltaSim, scenarioId));
  const roleLabel = $derived(
    side === 'user' ? 'Your franchise' : side === 'third' ? 'Third team' : 'Trade partner',
  );

  function assetPieceOf(asset: HotSeatDraftAsset) {
    return draftAssetTradePieceOf(asset, abbrOf, {
      tags: assetTagsById?.get(asset.pickId) ?? [],
      frozen: frozenAssetIds?.has(asset.pickId) ?? false,
      meta: `${asset.round === 1 ? '1st' : '2nd'} · ${asset.kind === 'swap' ? 'Pick swap' : 'Draft pick'} · ${asset.protection}`,
    });
  }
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
        <PlayerPortrait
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
          {headlinePlayer.positions.primary}{#if headlineArchetype !== null}
            · {headlineArchetype}
          {/if}
          · {headlineSalary} · {headlinePlayer.contract.yearsRemaining}y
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
          {@const selected = selectedPlayerIds.includes(player.playerId)}
          {@const flavor = flavorByPlayerId?.get(player.playerId) ?? null}
          <TradePieceOptionRow
            piece={playerTradePieceOf(
              player,
              scenarioId,
              [
                ...(playerTagsById?.get(player.playerId) ?? []),
                ...(flavor?.topTrait != null ? [flavor.topTrait] : []),
              ],
              flavor?.archetype ?? null,
            )}
            {selected}
            ariaLabel={`${selected ? 'Remove' : 'Add'} ${player.displayName}, ${player.positions.primary}, ${String(Math.round(player.summaryRatings.overallRating))} overall, ${formatMoneyForScenario(player.contract.salaryDollars, scenarioId)} salary`}
            tagLabelOf={tradeBlockTagLabel}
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
          <TradePieceOptionRow
            piece={assetPieceOf(asset)}
            selected={selectedAssetIds.includes(asset.pickId)}
            tagLabelOf={tradeBlockTagLabel}
            onToggle={() => onToggleAsset(asset.pickId)}
          />
        {/each}
      </div>
    {/if}
  </section>

  <footer class="trade-salary" aria-label={`${team.displayName} salary impact`}>
    <TradeSalaryTotals
      heading="Salary impact"
      currentLabel={formatMoneyForScenario(currentPayrollSim, scenarioId)}
      projectedLabel={formatMoneyForScenario(projectedPayrollSim, scenarioId)}
      deltaLabel={deltaText}
      deltaTone={salaryDeltaToneOf(payrollDeltaSim)}
    />
  </footer>
</article>

<style>
  .trade-team {
    display: grid;
    gap: 0.55rem;
    min-width: 0;
  }
  .trade-team[data-side='third'] {
    margin-top: 0.25rem;
  }
  .trade-team-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.35rem;
  }
  .trade-team-title {
    margin: 0;
    color: var(--hs-muted);
    font-size: 0.62rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }
  .trade-team-role {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    color: var(--hs-muted);
    font-size: 0.62rem;
    font-weight: 700;
  }
  .trade-team-name {
    color: var(--hs-ink);
  }
  .trade-team-sub {
    color: var(--hs-dim);
    font-size: 0.58rem;
  }
  .trade-team-logo {
    display: inline-grid;
    place-items: center;
    width: 1.9rem;
    height: 1.9rem;
    padding: 0.2rem;
    border: 1px solid var(--hs-line);
    border-radius: 999px;
    background: rgb(243 241 235 / 0.04);
  }
  .trade-team-meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem;
    color: var(--hs-muted);
    font-size: 0.6rem;
  }
  .trade-team-package {
    display: grid;
    gap: 0.35rem;
  }
  .trade-team-control {
    min-width: 0;
  }
  .trade-hero {
    position: relative;
    display: grid;
    align-items: end;
    gap: 0.4rem;
    min-height: 11rem;
    overflow: hidden;
    padding: 0.75rem;
    border: 1px solid color-mix(in oklab, var(--team-primary, var(--hs-rim)) 36%, var(--hs-line));
    border-radius: var(--hs-radius);
    background:
      radial-gradient(
        80% 80% at 72% 20%,
        color-mix(in oklab, var(--team-primary, var(--hs-rim)) 28%, transparent),
        transparent 64%
      ),
      linear-gradient(155deg, #171c26, #0a0d13);
  }
  .trade-hero::before {
    content: '';
    position: absolute;
    inset: 0 0 auto;
    height: 2px;
    background: var(--team-primary, var(--hs-rim));
  }
  .trade-hero-watermark {
    position: absolute;
    right: 0.25rem;
    bottom: -0.6rem;
    color: rgb(243 241 235 / 0.055);
    font-family: var(--hs-font-display);
    font-size: 4.5rem;
    font-weight: 800;
    line-height: 0.8;
  }
  .trade-hero-portrait {
    position: relative;
    justify-self: center;
    width: 100%;
    max-width: 8.5rem;
    height: 9.5rem;
  }
  .trade-hero-portrait :global(.hs-portrait-img) {
    width: 100%;
    height: 100%;
    object-fit: contain;
  }
  .trade-hero-ring {
    position: absolute;
    inset: 0.4rem 0.7rem 0.4rem;
    border: 1px solid color-mix(in oklab, var(--team-primary, var(--hs-rim)) 32%, transparent);
    border-radius: 50%;
  }
  .trade-hero-nameplate {
    position: relative;
    display: grid;
    gap: 0.08rem;
  }
  .trade-hero-tag {
    justify-self: start;
    padding: 0.12rem 0.35rem;
    border: 1px solid var(--hs-line);
    border-radius: 0.2rem;
    background: rgb(9 11 15 / 0.6);
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.54rem;
    font-weight: 700;
    text-transform: uppercase;
  }
  .trade-hero-name {
    overflow: hidden;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.45rem;
    font-weight: 800;
    line-height: 0.95;
    text-overflow: ellipsis;
    text-transform: uppercase;
    white-space: nowrap;
  }
  .trade-hero-meta {
    color: var(--hs-muted);
    font-size: 0.62rem;
  }
  .trade-hero-pick-card,
  .trade-hero-empty {
    display: grid;
    justify-items: center;
    align-content: center;
    gap: 0.35rem;
    min-height: 11rem;
    padding: 0.8rem;
    border: 1px dashed var(--hs-line);
    border-radius: var(--hs-radius);
    text-align: center;
    color: var(--hs-muted);
    font-size: 0.68rem;
  }
  .trade-hero-pick-card {
    border-style: solid;
    background: var(--hs-surface-well);
  }
  .trade-hero-pick-icon,
  .trade-hero-empty-icon {
    display: inline-grid;
    place-items: center;
    width: 2.8rem;
    height: 2.8rem;
    border-radius: 999px;
    background: rgb(243 241 235 / 0.06);
  }
  .trade-hero-pick-name,
  .trade-hero-empty strong {
    color: var(--hs-ink);
    font-size: 0.78rem;
  }
  .trade-slots {
    display: grid;
    gap: 0.3rem;
  }
  .trade-slots-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.4rem;
  }
  .trade-slots-head-picks,
  .trade-slots-count {
    color: var(--hs-muted);
    font-size: 0.6rem;
    font-weight: 700;
  }
  .trade-slots-count {
    font-family: var(--hs-font-mono);
  }
  .trade-slot-list,
  .trade-slot-list-picks {
    display: grid;
    gap: 0.22rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .trade-slots-empty {
    margin: 0;
    padding: 0.5rem;
    border: 1px dashed var(--hs-line-soft);
    border-radius: var(--hs-radius-sm);
    color: var(--hs-dim);
    font-size: 0.62rem;
  }
  .trade-salary {
    display: grid;
    gap: 0.35rem;
    padding: 0.55rem 0.6rem;
    border: 1px solid var(--hs-line);
    border-radius: var(--hs-radius-sm);
    background: var(--hs-surface-well);
  }
</style>
