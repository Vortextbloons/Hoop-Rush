<script lang="ts">
  import type {
    HotSeatDraftAsset,
    HotSeatPlayer,
    HotSeatState,
    HotSeatTeam,
  } from '@hoop-rush/data-contracts';
  import { Plus, Ticket } from '@lucide/svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import TradePieceOptionRow from '#lib/components/basketball/trade/TradePieceOptionRow.svelte';
  import HotSeatTradePiecePickerDialog from './HotSeatTradePiecePickerDialog.svelte';
  import RatingRing from '#lib/components/basketball/RatingRing.svelte';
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
    tradeBlockTagLabel,
  } from './hot-seat-trade.js';
  import type { HotSeatPlayerFlavor } from './hot-seat-flavor.js';

  let {
    run,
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
    onViewPlayer = null,
  }: {
    run: HotSeatState;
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
    /** When set, the headline portrait opens the player profile pop-up. */
    onViewPlayer?: ((player: HotSeatPlayer) => void) | null;
  } = $props();

  const colors = $derived(teamColorsOf(team.teamId));
  const teamStyle = $derived(
    `--team-primary:${colors.primary};--team-secondary:${colors.secondary};`,
  );
  const headline = $derived(headlineAssetFor(roster, selectedPlayerIds, assets, selectedAssetIds));
  const headlinePlayer = $derived(headline?.kind === 'player' ? headline.player : null);
  const headlineAsset = $derived(headline?.kind === 'pick' ? headline.asset : null);
  const headlineSelected = $derived(headline?.selected ?? false);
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
  // Full rosters live in the picker pop-up; the column only shows the package.
  let pickerTab = $state<'players' | 'assets' | null>(null);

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
    <span class="trade-team-payroll">
      Payroll {formatMoneyForScenario(currentPayrollSim, scenarioId)} → {formatMoneyForScenario(
        projectedPayrollSim,
        scenarioId,
      )}
      ({deltaText})
    </span>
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
      {#if onViewPlayer !== null}
        <button
          type="button"
          class="trade-hero-portrait trade-hero-portrait-btn"
          aria-label={`View ${headlinePlayer.displayName} profile`}
          onclick={() => onViewPlayer?.(headlinePlayer)}
        >
          <PlayerPortrait
            playerId={headlinePlayer.playerId}
            displayName={headlinePlayer.displayName}
            variant="cutout"
            frame="hero"
            eager
          />
        </button>
      {:else}
        <div class="trade-hero-portrait">
          <PlayerPortrait
            playerId={headlinePlayer.playerId}
            displayName={headlinePlayer.displayName}
            variant="cutout"
            frame="hero"
            eager
          />
        </div>
      {/if}
      <div class="trade-hero-ring">
        <RatingRing overall={Math.round(headlinePlayer.summaryRatings.overallRating)} size="sm" />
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

  <section class="trade-slots" aria-label={`${team.displayName} package`}>
    <div class="trade-slots-head">
      <span class="hs-kicker">In the deal</span>
      <span class="trade-slots-count">
        {selectedPlayerIds.length + selectedAssetIds.length} selected
      </span>
    </div>
    {#if selectedPlayerIds.length + selectedAssetIds.length === 0}
      <p class="trade-slots-empty">
        No pieces yet — add a player or a pick from {team.abbreviation}.
      </p>
    {:else}
      <div class="trade-slot-list">
        {#each roster.filter( (player) => selectedPlayerIds.includes(player.playerId) ) as player (player.playerId)}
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
            selected
            ariaLabel={`Remove ${player.displayName}, ${player.positions.primary}, ${String(Math.round(player.summaryRatings.overallRating))} overall, ${formatMoneyForScenario(player.contract.salaryDollars, scenarioId)} salary`}
            tagLabelOf={tradeBlockTagLabel}
            onToggle={() => onTogglePlayer(player.playerId)}
          />
        {/each}
        {#each assets.filter( (asset) => selectedAssetIds.includes(asset.pickId) ) as asset (asset.pickId)}
          <TradePieceOptionRow
            piece={assetPieceOf(asset)}
            selected
            tagLabelOf={tradeBlockTagLabel}
            onToggle={() => onToggleAsset(asset.pickId)}
          />
        {/each}
      </div>
    {/if}
    <div class="trade-package-add">
      <Button size="sm" tone="secondary" onclick={() => (pickerTab = 'players')}>
        <Plus size={13} aria-hidden="true" /> Add player
      </Button>
      <Button size="sm" tone="secondary" onclick={() => (pickerTab = 'assets')}>
        <Ticket size={13} aria-hidden="true" /> Add pick
      </Button>
    </div>
  </section>

  <HotSeatTradePiecePickerDialog
    {run}
    {team}
    {roster}
    {assets}
    {selectedPlayerIds}
    {selectedAssetIds}
    {playerTagsById}
    {assetTagsById}
    {flavorByPlayerId}
    {frozenAssetIds}
    {abbrOf}
    open={pickerTab !== null}
    initialTab={pickerTab ?? 'players'}
    onOpenChange={(open) => {
      if (!open) pickerTab = null;
    }}
    {onTogglePlayer}
    {onToggleAsset}
  />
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
    display: flex;
    align-items: center;
    gap: 0.75rem;
    overflow: hidden;
    padding: 0.55rem 0.75rem;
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
    font-size: 2.8rem;
    font-weight: 800;
    line-height: 0.8;
  }
  .trade-hero-portrait {
    position: relative;
    flex: none;
    width: 3.6rem;
    height: 4.8rem;
  }
  .trade-hero-portrait-btn {
    padding: 0;
    border: 0;
    background: none;
    cursor: pointer;
  }
  .trade-hero-portrait-btn:focus-visible {
    outline: 2px solid var(--hs-select);
    outline-offset: 3px;
    border-radius: 0.35rem;
  }
  .trade-hero-portrait :global(.hs-portrait-img) {
    width: 100%;
    height: 100%;
    object-fit: contain;
  }
  .trade-hero-ring {
    position: relative;
    flex: none;
  }
  .trade-hero-nameplate {
    position: relative;
    display: grid;
    flex: 1;
    min-width: 0;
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
    font-size: 1.15rem;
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
    display: flex;
    align-items: center;
    gap: 0.65rem;
    min-height: 4.5rem;
    padding: 0.65rem 0.8rem;
    border: 1px dashed var(--hs-line);
    border-radius: var(--hs-radius);
    text-align: left;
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
    flex: none;
    place-items: center;
    width: 2.2rem;
    height: 2.2rem;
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
  .trade-slots-count {
    color: var(--hs-muted);
    font-size: 0.6rem;
    font-weight: 700;
  }
  .trade-slots-count {
    font-family: var(--hs-font-mono);
  }
  .trade-package-add {
    display: flex;
    flex-wrap: wrap;
    gap: 0.45rem;
  }
  .trade-package-add :global(.ui-btn) {
    flex: 1 1 8rem;
  }
  .trade-team-payroll {
    font-variant-numeric: tabular-nums;
  }
  .trade-slot-list {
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
</style>
