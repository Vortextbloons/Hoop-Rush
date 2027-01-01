<script lang="ts">
  import type { UniverseDraftAsset, UniversePlayer, FranchiseUniverseTeam, Position } from '@hoop-rush/data-contracts';
  import { Lock, Search, X } from '@lucide/svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import IconButton from '#lib/components/ui/IconButton.svelte';
  import FilterBar from '#lib/components/ui/FilterBar.svelte';
  import StatGrid from '#lib/components/ui/StatGrid.svelte';
  import StatTile from '#lib/components/ui/StatTile.svelte';
  import Tabs from '#lib/components/ui/Tabs.svelte';
  import PickIcon from '#lib/components/basketball/trade/PickIcon.svelte';
  import TradePieceOptionRow from '#lib/components/basketball/trade/TradePieceOptionRow.svelte';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import { assetShortLabel, formatMoneyForScenario, teamColorsOf, appearanceWithTeamJersey } from './universe-presentation.js';
  import { draftAssetTradePieceOf } from './universe-trade-draft.ts';
  import { playerTradePieceOf } from './universe-trade-pieces.ts';
  import type { UniversePlayerFlavor } from './universe-flavor.js';

  type PositionFilter = 'ALL' | Position;

  const POSITION_OPTIONS: readonly { readonly value: PositionFilter; readonly label: string }[] = [
    { value: 'ALL', label: 'All' },
    { value: 'PG', label: 'PG' },
    { value: 'SG', label: 'SG' },
    { value: 'SF', label: 'SF' },
    { value: 'PF', label: 'PF' },
    { value: 'C', label: 'C' },
  ];

  let {
    kind,
    flavorByPlayerId = undefined,
    players,
    assets,
    selectedPlayerIds,
    selectedAssetIds,
    scenarioId,
    team,
    teamColors,
    abbrOf,
    busy,
    disabled,
    disabledReason = null,
    onChangeKind,
    onTogglePlayer,
    onToggleAsset,
    onClearSelection,
    onViewPlayer = null,
    onShop,
  }: {
    kind: 'player' | 'draft-asset';
    flavorByPlayerId?: ReadonlyMap<string, UniversePlayerFlavor>;
    players: readonly UniversePlayer[];
    assets: readonly UniverseDraftAsset[];
    /** The package being built: selections accumulate across both tabs. */
    selectedPlayerIds: readonly string[];
    selectedAssetIds: readonly string[];
    scenarioId: string | undefined;
    team: FranchiseUniverseTeam;
    teamColors: { readonly primary: string; readonly secondary: string };
    abbrOf: (id: string) => string;
    busy: boolean;
    disabled: boolean;
    disabledReason?: string | null;
    onChangeKind: (kind: 'player' | 'draft-asset') => void;
    onTogglePlayer: (playerId: string) => void;
    onToggleAsset: (assetId: string) => void;
    onClearSelection: () => void;
    /** Opens a player's profile from their portrait; omit to keep rows toggle-only. */
    onViewPlayer?: ((player: UniversePlayer) => void) | null;
    onShop: () => void;
  } = $props();

  let search = $state('');
  let positionFilter = $state<PositionFilter>('ALL');

  const filteredPlayers = $derived.by(() => {
    const query = search.trim().toLowerCase();
    return players
      .filter((player) => {
        if (positionFilter !== 'ALL' && player.positions.primary !== positionFilter) return false;
        if (query !== '' && !player.displayName.toLowerCase().includes(query)) return false;
        return true;
      })
      .sort((left, right) => right.summaryRatings.overallRating - left.summaryRatings.overallRating);
  });

  const filteredAssets = $derived.by(() => {
    const query = search.trim().toLowerCase();
    return assets.filter((asset) => {
      if (query === '') return true;
      return (
        assetShortLabel(asset, abbrOf).toLowerCase().includes(query) ||
        asset.protection.toLowerCase().includes(query) ||
        asset.kind.toLowerCase().includes(query)
      );
    });
  });

  const packagePlayers = $derived(players.filter((player) => selectedPlayerIds.includes(player.playerId)));
  const packageAssets = $derived(assets.filter((asset) => selectedAssetIds.includes(asset.pickId)));
  const packageCount = $derived(packagePlayers.length + packageAssets.length);
  const packageSalaryDollars = $derived(packagePlayers.reduce((sum, player) => sum + player.contract.salaryDollars, 0));
  const packageTopOverall = $derived(
    packagePlayers.length === 0 ? null : Math.round(Math.max(...packagePlayers.map((player) => player.summaryRatings.overallRating))),
  );

  function changeKind(next: 'player' | 'draft-asset'): void {
    search = '';
    positionFilter = 'ALL';
    onChangeKind(next);
  }

  function clearFilters(): void {
    search = '';
    positionFilter = 'ALL';
  }

  function shopPlayerPiece(player: UniversePlayer) {
    const flavor = flavorByPlayerId?.get(player.playerId) ?? null;
    return {
      ...playerTradePieceOf(player, scenarioId, flavor?.topTrait != null ? [flavor.topTrait] : [], flavor?.archetype ?? null),
      meta: `${player.positions.primary}${flavor !== null ? ` \u00B7 ${flavor.archetype}` : ''} \u00B7 Age ${String(player.age)} \u00B7 ${String(player.contract.yearsRemaining)}y left`,
    };
  }

  function shopPickPiece(asset: UniverseDraftAsset) {
    return { ...draftAssetTradePieceOf(asset, abbrOf), trailingLabel: `${String(asset.draftYear)} R${String(asset.round)}` };
  }
</script>

<div class="shop-picker grid gap-3 min-w-0" style={`--team-primary:${teamColors.primary};--team-secondary:${teamColors.secondary};`}>
  <div class="shop-toolbar">
    <Tabs
      label="Target type"
      value={kind}
      onchange={changeKind}
      variant="pill"
      idPrefix="hs-shop-kind"
      options={[
        { value: 'player', label: 'Players', badge: selectedPlayerIds.length > 0 ? selectedPlayerIds.length : undefined },
        { value: 'draft-asset', label: 'Picks', badge: selectedAssetIds.length > 0 ? selectedAssetIds.length : undefined },
      ]}
    />
    {#if kind === 'player'}
      <FilterBar
        bind:search
        searchLabel="Search players"
        searchPlaceholder="Search roster…"
        options={POSITION_OPTIONS}
        value={positionFilter}
        onchange={(next) => (positionFilter = next)}
        countLabel={`${filteredPlayers.length} of ${players.length} player${players.length === 1 ? '' : 's'}`}
      />
    {:else}
      <FilterBar
        bind:search
        searchLabel="Search draft picks"
        searchPlaceholder="Search picks…"
        countLabel={`${filteredAssets.length} of ${assets.length} pick${assets.length === 1 ? '' : 's'}`}
      />
    {/if}
  </div>

  {#snippet packagePlayerIdentity(player: UniversePlayer)}
    <span class="shop-package-avatar" aria-hidden="true">
      <PlayerPortrait
        playerId={player.playerId}
        displayName={player.displayName}
        appearance={appearanceWithTeamJersey(player)}
        variant="circle"
      />
    </span>
    <span class="shop-package-copy">
      <strong>{player.displayName}</strong>
      <span>
        {player.positions.primary} · {String(Math.round(player.summaryRatings.overallRating))} OVR · {formatMoneyForScenario(
          player.contract.salaryDollars,
          scenarioId,
        )}
      </span>
    </span>
  {/snippet}

  <div class="shop-workspace" role="tabpanel" id={`hs-shop-kind-panel-${kind}`} aria-labelledby={`hs-shop-kind-tab-${kind}`}>
    <section class="shop-browser" aria-label={kind === 'player' ? 'Players available to shop' : 'Draft assets available to shop'}>
      {#if kind === 'player'}
        {#if players.length === 0}
          <p class="shop-browser-note m-0 text-[var(--hs-muted)] hs-type-micro">No players on your roster are available to shop.</p>
        {:else if filteredPlayers.length === 0}
          <div class="shop-browser-empty grid text-[var(--hs-muted)] hs-type-micro">
            <strong>No players match</strong>
            <span>Try another name or position filter.</span>
            <Button size="sm" tone="ghost" onclick={clearFilters}>Clear filters</Button>
          </div>
        {:else}
          <div class="shop-card-scroll">
            <div class="shop-player-grid">
              {#each filteredPlayers as player (player.playerId)}
                {@const active = selectedPlayerIds.includes(player.playerId)}
                {@const salary = formatMoneyForScenario(player.contract.salaryDollars, scenarioId)}
                <TradePieceOptionRow
                  piece={shopPlayerPiece(player)}
                  selected={active}
                  ariaLabel={`${active ? 'Remove' : 'Add'} ${player.displayName} ${active ? 'from' : 'to'} package, ${player.positions.primary}, ${String(Math.round(player.summaryRatings.overallRating))} overall, ${salary} salary`}
                  onToggle={() => onTogglePlayer(player.playerId)}
                  onViewPlayer={onViewPlayer === null ? undefined : () => onViewPlayer?.(player)}
                >
                  {#snippet avatar()}
                    <PlayerPortrait
                      playerId={player.playerId}
                      displayName={player.displayName}
                      appearance={appearanceWithTeamJersey(player)}
                      variant="circle"
                    />
                  {/snippet}
                </TradePieceOptionRow>
              {/each}
            </div>
          </div>
        {/if}
      {:else if assets.length === 0}
        <p class="shop-browser-note m-0 text-[var(--hs-muted)] hs-type-micro">No owned picks or swaps are available to shop yet.</p>
      {:else if filteredAssets.length === 0}
        <div class="shop-browser-empty grid text-[var(--hs-muted)] hs-type-micro">
          <strong>No picks match</strong>
          <span>Try another year, team, or protection.</span>
          <Button size="sm" tone="ghost" onclick={clearFilters}>Clear filters</Button>
        </div>
      {:else}
        <div class="shop-card-scroll">
          <div class="shop-pick-grid">
            {#each filteredAssets as asset (asset.pickId)}
              {@const active = selectedAssetIds.includes(asset.pickId)}
              {@const clubColors = teamColorsOf(asset.kind === 'swap' ? asset.counterpartyTeamId : asset.originalTeamId)}
              <TradePieceOptionRow
                piece={shopPickPiece(asset)}
                selected={active}
                ariaLabel={`${active ? 'Remove' : 'Add'} ${assetShortLabel(asset, abbrOf)} ${active ? 'from' : 'to'} package, ${asset.kind === 'swap' ? 'pick swap' : 'draft pick'}, ${asset.protection}`}
                onToggle={() => onToggleAsset(asset.pickId)}
              >
                {#snippet avatar()}
                  <PickIcon
                    kind={asset.kind === 'swap' ? 'swap' : 'pick'}
                    round={asset.round}
                    draftYear={asset.draftYear}
                    accent={clubColors.primary}
                    selected={active}
                    size="md"
                  />
                {/snippet}
              </TradePieceOptionRow>
            {/each}
          </div>
        </div>
      {/if}
    </section>

    <aside class="shop-target-aside" aria-label="Package to shop">
      <article class="shop-target-card shop-package-card">
        <span class="shop-target-watermark font-display font-extrabold" aria-hidden="true">{team.abbreviation}</span>
        <header class="shop-package-head">
          <div class="min-w-0">
            <p class="hs-kicker">Package to shop</p>
            <h4 class="shop-target-name text-[var(--hs-ink)] font-display font-extrabold uppercase">
              {#if packageCount === 0}
                Nothing picked yet
              {:else}
                {packageCount} piece{packageCount === 1 ? '' : 's'}
              {/if}
            </h4>
            <p class="shop-target-sub">
              {packagePlayers.length} player{packagePlayers.length === 1 ? '' : 's'} · {packageAssets.length} pick{packageAssets.length ===
              1
                ? ''
                : 's'}
              · rivals bid on the whole bundle
            </p>
          </div>
          {#if packageCount > 0}
            <Button size="sm" tone="ghost" onclick={onClearSelection}>Clear</Button>
          {/if}
        </header>

        {#if packageCount === 0}
          <p class="shop-package-empty m-0">
            Tap players and picks — mix both tabs freely. The Trade Finder then asks rival GMs for offers on exactly this bundle: nothing
            added, nothing dropped.
          </p>
        {:else}
          <ul class="shop-package-list">
            {#each packagePlayers as player (player.playerId)}
              <li class="shop-package-item">
                {#if onViewPlayer !== null}
                  <button
                    type="button"
                    class="shop-package-profile"
                    aria-label={`View ${player.displayName} profile`}
                    title={`View ${player.displayName} profile`}
                    onclick={() => onViewPlayer?.(player)}
                  >
                    {@render packagePlayerIdentity(player)}
                  </button>
                {:else}
                  <span class="shop-package-static">
                    {@render packagePlayerIdentity(player)}
                  </span>
                {/if}
                <IconButton label={`Remove ${player.displayName} from package`} size="sm" onclick={() => onTogglePlayer(player.playerId)}>
                  <X size={13} aria-hidden="true" />
                </IconButton>
              </li>
            {/each}
            {#each packageAssets as asset (asset.pickId)}
              {@const clubColors = teamColorsOf(asset.kind === 'swap' ? asset.counterpartyTeamId : asset.originalTeamId)}
              <li class="shop-package-item">
                <span class="shop-package-static">
                  <PickIcon
                    kind={asset.kind === 'swap' ? 'swap' : 'pick'}
                    round={asset.round}
                    draftYear={asset.draftYear}
                    accent={clubColors.primary}
                    size="md"
                  />
                  <span class="shop-package-copy">
                    <strong>{assetShortLabel(asset, abbrOf)}</strong>
                    <span>
                      {asset.round === 1 ? '1st' : '2nd'} · {asset.kind === 'swap' ? 'Swap' : 'Pick'} · {asset.protection}
                    </span>
                  </span>
                </span>
                <IconButton
                  label={`Remove ${assetShortLabel(asset, abbrOf)} from package`}
                  size="sm"
                  onclick={() => onToggleAsset(asset.pickId)}
                >
                  <X size={13} aria-hidden="true" />
                </IconButton>
              </li>
            {/each}
          </ul>

          <StatGrid class="shop-target-facts" columns={2} mobile={2} gap="sm">
            <StatTile label="Players" value={String(packagePlayers.length)} size="sm" variant="compact" surface="tile" />
            <StatTile label="Picks" value={String(packageAssets.length)} size="sm" variant="compact" surface="tile" />
            <StatTile
              label="Salary out"
              value={formatMoneyForScenario(packageSalaryDollars, scenarioId)}
              size="sm"
              variant="compact"
              surface="tile"
            />
            <StatTile
              label="Top OVR"
              value={packageTopOverall === null ? '—' : String(packageTopOverall)}
              size="sm"
              variant="compact"
              surface="tile"
            />
          </StatGrid>
        {/if}

        <div class="shop-target-action">
          <Button tone="primary" class="shop-target-submit" loading={busy} {disabled} title={disabledReason ?? undefined} onclick={onShop}>
            {#if disabledReason !== null}
              <Lock size={14} aria-hidden="true" />
            {:else}
              <Search size={15} aria-hidden="true" />
            {/if}
            {#if packageCount === 1}
              Shop target
            {:else}
              Shop {packageCount} pieces
            {/if}
          </Button>
          <p class="shop-target-note" class:shop-target-note-generic={disabledReason === null}>
            {disabledReason ??
              (packageCount > 1
                ? 'Rival GMs respond with offers for exactly this package. Tweak any offer in the Builder.'
                : 'Rival GMs respond with their best legal offers. Tweak any package in the Builder.')}
          </p>
        </div>
      </article>
    </aside>
  </div>
</div>

<style>
  .shop-toolbar {
    min-width: 0;
  }
  .shop-toolbar :global(.ui-filter-bar) {
    min-width: 0;
  }
  .shop-workspace {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 0.75rem;
    min-width: 0;
    align-items: start;
  }
  .shop-browser {
    display: grid;
    gap: 0.55rem;
    min-width: 0;
    align-content: start;
  }
  .shop-card-scroll {
    max-height: 32rem;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding-right: 0.15rem;
  }
  .shop-player-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 0.4rem;
  }
  .shop-pick-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 0.4rem;
  }
  /* Desktop: browser list beside a sticky selected-target card so the big
     portrait, facts, and Shop action stay in view while browsing. */
  @media (min-width: 960px) {
    .shop-workspace {
      grid-template-columns: minmax(0, 1fr) minmax(19rem, 22.5rem);
    }
    .shop-target-aside {
      position: sticky;
      top: 0.75rem;
    }
  }
  @media (min-width: 1280px) {
    .shop-player-grid,
    .shop-pick-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
  .shop-browser-note {
    line-height: 1.4;
  }
  .shop-browser-empty {
    gap: 0.15rem;
    padding: 0.75rem;
    border: 1px dashed var(--hs-line);
    border-radius: var(--hs-radius-sm);
  }
  .shop-browser-empty strong {
    color: var(--hs-ink);
  }
  .shop-target-aside {
    display: grid;
    align-content: start;
    gap: 0.6rem;
    min-width: 0;
  }
  .shop-target-card {
    position: relative;
    display: grid;
    gap: 0.7rem;
    overflow: hidden;
    padding: 0.9rem;
    border: 1px solid color-mix(in oklab, var(--hs-rim) 35%, var(--hs-line));
    border-radius: var(--hs-radius);
    background: linear-gradient(155deg, #161c27, #0b0e14);
    box-shadow:
      inset 0 1px 0 rgb(243 241 235 / 0.07),
      0 22px 44px -28px rgb(0 0 0 / 0.9);
  }
  .shop-target-card-pick {
    border-color: color-mix(in oklab, var(--hs-gold) 35%, var(--hs-line));
  }
  .shop-target-watermark {
    position: absolute;
    right: 0.2rem;
    bottom: -0.8rem;
    color: rgb(243 241 235 / 0.05);
    font-size: 5rem;
    line-height: 0.8;
  }
  .shop-target-head {
    position: relative;
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.75rem;
    min-width: 0;
  }
  .shop-target-name {
    margin: 0.1rem 0 0;
    font-size: 1.7rem;
    line-height: 0.95;
    text-wrap: balance;
  }
  .shop-target-sub {
    margin: 0.25rem 0 0;
    color: var(--hs-muted);
    font-size: 0.78rem;
  }
  .shop-target-portrait {
    position: relative;
    display: grid;
    place-items: end center;
    min-height: 10.5rem;
    border-radius: var(--hs-radius-sm);
    background:
      radial-gradient(70% 80% at 50% 100%, color-mix(in oklab, var(--hs-rim) 30%, transparent), transparent 72%), rgb(8 10 15 / 0.4);
  }
  .shop-target-portrait::before {
    content: '';
    position: absolute;
    inset: 0;
    background-image:
      linear-gradient(rgb(243 241 235 / 0.03) 1px, transparent 1px), linear-gradient(90deg, rgb(243 241 235 / 0.03) 1px, transparent 1px);
    background-size: 1.1rem 1.1rem;
  }
  .shop-target-portrait-inner {
    position: relative;
    z-index: 1;
    width: 8.25rem;
    height: 10.5rem;
  }
  .shop-target-pick-hero {
    display: grid;
    justify-items: center;
    align-content: center;
    gap: 0.2rem;
    min-height: 10.5rem;
    padding: 0.8rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: var(--hs-radius-sm);
    background: rgb(243 241 235 / 0.03);
  }
  .shop-target-pick-year {
    color: var(--hs-gold-bright);
    font-size: 2.6rem;
  }
  .shop-target-action {
    display: grid;
    gap: 0.35rem;
  }
  :global(.shop-target-submit) {
    width: 100%;
    min-height: 3rem;
    font-size: 1rem;
    font-weight: 700;
  }
  .shop-target-note {
    margin: 0;
    color: var(--hs-muted);
    font-size: 0.7rem;
    line-height: 1.45;
  }
  .shop-target-empty {
    display: grid;
    justify-items: center;
    gap: 0.3rem;
    padding: 1.2rem 0.8rem;
    border: 1px dashed var(--hs-line);
    border-radius: var(--hs-radius);
    color: var(--hs-muted);
    font-size: 0.66rem;
    text-align: center;
  }
  .shop-target-empty strong {
    color: var(--hs-ink);
  }
  .shop-target-empty-icon {
    display: inline-grid;
    place-items: center;
    width: 2.4rem;
    height: 2.4rem;
    border-radius: 999px;
    background: rgb(243 241 235 / 0.06);
  }
  /* Package card: the picked bundle, its pieces, and the shop action. */
  .shop-package-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.75rem;
    min-width: 0;
  }
  .shop-package-empty {
    color: var(--hs-muted);
    font-size: 0.78rem;
    line-height: 1.5;
  }
  .shop-package-list {
    display: grid;
    gap: 0.35rem;
    max-height: 17rem;
    margin: 0;
    padding: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    list-style: none;
  }
  .shop-package-item {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    min-width: 0;
    padding: 0.35rem 0.45rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 0.4rem;
    background: rgb(243 241 235 / 0.03);
  }
  .shop-package-profile {
    display: flex;
    flex: 1 1 auto;
    align-items: center;
    gap: 0.55rem;
    min-width: 0;
    padding: 0;
    border: 0;
    border-radius: 0.3rem;
    background: transparent;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .shop-package-profile:hover .shop-package-copy strong {
    text-decoration: underline dotted var(--hs-gold-bright, #ffda46) 1.5px;
    text-underline-offset: 3px;
  }
  .shop-package-profile:focus-visible {
    outline: 2px solid var(--hs-gold, #ffda46);
    outline-offset: 2px;
  }
  .shop-package-static {
    display: flex;
    flex: 1 1 auto;
    align-items: center;
    gap: 0.55rem;
    min-width: 0;
  }
  .shop-package-avatar {
    display: grid;
    flex: none;
    place-items: center;
    width: 2.2rem;
    height: 2.2rem;
    overflow: hidden;
    border: 1px solid rgb(243 241 235 / 0.16);
    border-radius: 999px;
    background: #141922;
  }
  .shop-package-copy {
    display: grid;
    flex: 1 1 auto;
    min-width: 0;
  }
  .shop-package-copy strong {
    overflow: hidden;
    font-size: 0.82rem;
    font-weight: 700;
    line-height: 1.2;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .shop-package-copy span {
    overflow: hidden;
    color: var(--hs-muted);
    font-size: 0.66rem;
    line-height: 1.3;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .shop-package-item :global(.ui-icon-btn) {
    flex: none;
    color: var(--hs-dim, #8b95a7);
  }
  /* Mobile / tablet: selected target becomes a compact sticky bar above the
     list (thumb + name + ring, facts in one row, full-width Shop action) so
     picking a player never requires scrolling back up to shop them. The
     roster list flows with the page instead of a nested scroll trap. */
  @media (max-width: 959px) {
    .shop-target-aside {
      order: -1;
      position: sticky;
      top: 0.5rem;
      z-index: var(--hs-z-sticky);
    }
    .shop-card-scroll {
      max-height: none;
      overflow: visible;
      padding-right: 0;
    }
    .shop-target-card {
      grid-template-columns: 3.4rem minmax(0, 1fr) auto;
      align-items: center;
      gap: 0.45rem 0.65rem;
      padding: 0.65rem 0.75rem;
      box-shadow:
        inset 0 1px 0 rgb(243 241 235 / 0.07),
        0 18px 36px -20px rgb(0 0 0 / 0.92);
    }
    /* The package card stacks vertically instead of the 3-column bar. */
    .shop-package-card {
      grid-template-columns: minmax(0, 1fr);
      align-items: stretch;
    }
    .shop-package-list {
      max-height: 12rem;
    }
    .shop-target-watermark {
      display: none;
    }
    .shop-target-head {
      display: contents;
    }
    .shop-target-head :global(.hs-kicker) {
      display: none;
    }
    .shop-target-name {
      margin: 0;
      font-size: 1.3rem;
    }
    .shop-target-sub {
      margin-top: 0.15rem;
      font-size: 0.68rem;
    }
    .shop-target-card :global(.shop-target-ring.ui-rating-ring) {
      width: 3.4rem;
      height: 3.4rem;
    }
    .shop-target-card :global(.shop-target-ring.ui-rating-ring strong) {
      font-size: 1.05rem;
    }
    .shop-target-portrait {
      grid-column: 1;
      grid-row: 1;
      min-height: 0;
      align-self: stretch;
    }
    .shop-target-portrait-inner {
      width: 3.4rem;
      height: 100%;
      min-height: 4.4rem;
    }
    .shop-target-pick-hero {
      grid-column: 1;
      grid-row: 1;
      align-self: stretch;
      min-height: 0;
      padding: 0.45rem 0.2rem;
    }
    .shop-target-pick-year {
      font-size: 1.05rem;
    }
    .shop-target-pick-round {
      font-size: 0.58rem;
      text-align: center;
    }
    .shop-target-tags {
      display: none;
    }
    .shop-target-facts > div {
      padding: 0.32rem 0.4rem;
    }
    .shop-target-facts dt {
      font-size: 0.52rem;
    }
    .shop-target-facts dd {
      font-size: 0.7rem;
      white-space: nowrap;
    }
    .shop-target-action {
      grid-column: 1 / -1;
    }
    :global(.shop-target-submit) {
      min-height: 2.95rem;
    }
    .shop-target-note-generic {
      display: none;
    }
    .shop-target-empty {
      grid-template-columns: minmax(0, 1fr);
      justify-items: center;
      padding: 0.85rem;
      text-align: center;
    }
    .shop-target-empty-icon {
      width: 2rem;
      height: 2rem;
    }
  }
</style>
