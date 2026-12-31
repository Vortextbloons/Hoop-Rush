<script lang="ts">
  import type {
    UniverseDraftAsset,
    UniversePlayer,
    FranchiseUniverseTeam,
    Position,
  } from '@hoop-rush/data-contracts';
  import { Lock, Search } from '@lucide/svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import FilterBar from '#lib/components/ui/FilterBar.svelte';
  import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
  import PickIcon from '#lib/components/basketball/trade/PickIcon.svelte';
  import TradePieceOptionRow from '#lib/components/basketball/trade/TradePieceOptionRow.svelte';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import FranchiseUniverseTradeValueRing from './FranchiseUniverseTradeValueRing.svelte';
  import {
    assetShortLabel,
    formatMoneyForScenario,
    teamColorsOf,
  } from './universe-presentation.js';
  import { draftAssetTradePieceOf, playerTradePieceOf } from './universe-trade.js';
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
    selectedPlayerId,
    selectedAssetId,
    scenarioId,
    team,
    teamColors,
    abbrOf,
    busy,
    disabled,
    disabledReason = null,
    onChangeKind,
    onSelectPlayer,
    onSelectAsset,
    onShop,
  }: {
    kind: 'player' | 'draft-asset';
    flavorByPlayerId?: ReadonlyMap<string, UniversePlayerFlavor>;
    players: readonly UniversePlayer[];
    assets: readonly UniverseDraftAsset[];
    selectedPlayerId: string;
    selectedAssetId: string;
    scenarioId: string | undefined;
    team: FranchiseUniverseTeam;
    teamColors: { readonly primary: string; readonly secondary: string };
    abbrOf: (id: string) => string;
    busy: boolean;
    disabled: boolean;
    disabledReason?: string | null;
    onChangeKind: (kind: 'player' | 'draft-asset') => void;
    onSelectPlayer: (playerId: string) => void;
    onSelectAsset: (assetId: string) => void;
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
      .sort(
        (left, right) => right.summaryRatings.overallRating - left.summaryRatings.overallRating,
      );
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

  const selectedPlayer = $derived(
    players.find((player) => player.playerId === selectedPlayerId) ?? null,
  );
  const selectedAsset = $derived(assets.find((asset) => asset.pickId === selectedAssetId) ?? null);

  const selectedPlayerOvr = $derived(
    selectedPlayer === null ? null : Math.round(selectedPlayer.summaryRatings.overallRating),
  );
  const selectedPlayerOption = $derived(
    selectedPlayer === null || selectedPlayer.contract.optionType === 'none'
      ? null
      : selectedPlayer.contract.optionType === 'team'
        ? 'Team option'
        : 'Player option',
  );
  const selectedAssetClub = $derived.by(() => {
    if (selectedAsset === null) return '';
    if (selectedAsset.kind === 'swap') return `vs ${abbrOf(selectedAsset.counterpartyTeamId)}`;
    return abbrOf(selectedAsset.originalTeamId);
  });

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
      ...playerTradePieceOf(
        player,
        scenarioId,
        flavor?.topTrait != null ? [flavor.topTrait] : [],
        flavor?.archetype ?? null,
      ),
      meta: `${player.positions.primary}${flavor !== null ? ` \u00B7 ${flavor.archetype}` : ''} \u00B7 Age ${String(player.age)} \u00B7 ${String(player.contract.yearsRemaining)}y left`,
    };
  }

  function shopPickPiece(asset: UniverseDraftAsset) {
    return {
      ...draftAssetTradePieceOf(asset, abbrOf),
      trailingLabel: `${String(asset.draftYear)} R${String(asset.round)}`,
    };
  }
</script>

<div
  class="shop-picker grid gap-3 min-w-0"
  style={`--team-primary:${teamColors.primary};--team-secondary:${teamColors.secondary};`}
>
  <div class="shop-toolbar">
    <SegmentedControl
      label="Target type"
      value={kind}
      onchange={changeKind}
      options={[
        { value: 'player', label: 'Player' },
        { value: 'draft-asset', label: 'Pick' },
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

  <div class="shop-workspace">
    <section
      class="shop-browser"
      aria-label={kind === 'player'
        ? 'Players available to shop'
        : 'Draft assets available to shop'}
    >
      {#if kind === 'player'}
        {#if players.length === 0}
          <p class="shop-browser-note m-0 text-[var(--hs-muted)] hs-type-micro">
            No players on your roster are available to shop.
          </p>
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
                {@const active = player.playerId === selectedPlayerId}
                {@const salary = formatMoneyForScenario(player.contract.salaryDollars, scenarioId)}
                <TradePieceOptionRow
                  piece={shopPlayerPiece(player)}
                  selected={active}
                  ariaLabel={`Select ${player.displayName}, ${player.positions.primary}, ${String(Math.round(player.summaryRatings.overallRating))} overall, ${salary} salary`}
                  onToggle={() => onSelectPlayer(player.playerId)}
                >
                  {#snippet avatar()}
                    <PlayerPortrait
                      playerId={player.playerId}
                      displayName={player.displayName}
                      descriptor={player.portrait}
                      variant="circle"
                    />
                  {/snippet}
                </TradePieceOptionRow>
              {/each}
            </div>
          </div>
        {/if}
      {:else if assets.length === 0}
        <p class="shop-browser-note m-0 text-[var(--hs-muted)] hs-type-micro">
          No owned picks or swaps are available to shop yet.
        </p>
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
              {@const active = asset.pickId === selectedAssetId}
              {@const clubColors = teamColorsOf(
                asset.kind === 'swap' ? asset.counterpartyTeamId : asset.originalTeamId,
              )}
              <TradePieceOptionRow
                piece={shopPickPiece(asset)}
                selected={active}
                ariaLabel={`Select ${assetShortLabel(asset, abbrOf)}, ${asset.kind === 'swap' ? 'pick swap' : 'draft pick'}, ${asset.protection}`}
                onToggle={() => onSelectAsset(asset.pickId)}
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

    <aside class="shop-target-aside" aria-label="Selected shop target">
      {#if kind === 'player' && selectedPlayer !== null && selectedPlayerOvr !== null}
        {@const player = selectedPlayer}
        <article class="shop-target-card">
          <span class="shop-target-watermark font-display font-extrabold" aria-hidden="true"
            >{team.abbreviation}</span
          >
          <header class="shop-target-head">
            <div class="min-w-0">
              <p class="hs-kicker">Selected target</p>
              <h4
                class="shop-target-name text-[var(--hs-ink)] font-display font-extrabold uppercase"
              >
                {player.displayName}
              </h4>
              <p class="shop-target-sub">
                Age {player.age} · Pot {Math.round(player.potentialOverall)}
              </p>
            </div>
            <FranchiseUniverseTradeValueRing
              overall={selectedPlayerOvr}
              size="lg"
              accent={teamColors.primary}
              selected
              class="shop-target-ring"
            />
          </header>

          <div class="shop-target-portrait">
            <div class="shop-target-portrait-inner">
              <PlayerPortrait
                playerId={player.playerId}
                displayName={player.displayName}
                descriptor={player.portrait}
                variant="cutout"
                frame="card"
                eager
              />
            </div>
          </div>

          <div class="shop-target-tags flex flex-wrap gap-1">
            <Badge tone="neutral">{player.positions.primary}</Badge>
            {#if selectedPlayerOption !== null}
              <Badge tone="neutral">{selectedPlayerOption}</Badge>
            {/if}
            {#if player.contract.birdRights}
              <Badge tone="neutral">Bird rights</Badge>
            {/if}
            {#if player.isRookie}
              <Badge tone="accent">Rookie</Badge>
            {/if}
          </div>

          <dl class="shop-target-facts">
            <div>
              <dt>Salary</dt>
              <dd>{formatMoneyForScenario(player.contract.salaryDollars, scenarioId)}</dd>
            </div>
            <div>
              <dt>Contract</dt>
              <dd>{player.contract.yearsRemaining} yr</dd>
            </div>
            <div>
              <dt>Offense</dt>
              <dd>{Math.round(player.summaryRatings.offenseRating)}</dd>
            </div>
            <div>
              <dt>Defense</dt>
              <dd>{Math.round(player.summaryRatings.defenseRating)}</dd>
            </div>
          </dl>

          <div class="shop-target-action">
            <Button
              tone="primary"
              class="shop-target-submit"
              loading={busy}
              {disabled}
              title={disabledReason ?? undefined}
              onclick={onShop}
            >
              {#if disabledReason !== null}
                <Lock size={14} aria-hidden="true" />
              {:else}
                <Search size={15} aria-hidden="true" />
              {/if}
              Shop target
            </Button>
            <p class="shop-target-note" class:shop-target-note-generic={disabledReason === null}>
              {disabledReason ??
                'Rival GMs respond with their best legal offers. Tweak any package in the Builder.'}
            </p>
          </div>
        </article>
      {:else if kind === 'draft-asset' && selectedAsset !== null}
        {@const asset = selectedAsset}
        <article class="shop-target-card shop-target-card-pick">
          <span class="shop-target-watermark font-display font-extrabold" aria-hidden="true"
            >{team.abbreviation}</span
          >
          <header class="shop-target-head">
            <div class="min-w-0">
              <p class="hs-kicker">Selected target</p>
              <h4
                class="shop-target-name text-[var(--hs-ink)] font-display font-extrabold uppercase"
              >
                {assetShortLabel(asset, abbrOf)}
              </h4>
              <p class="shop-target-sub">
                {asset.kind === 'swap' ? 'Pick swap' : 'Draft pick'} · {team.abbreviation} owns
              </p>
            </div>
            <PickIcon
              kind={asset.kind === 'swap' ? 'swap' : 'pick'}
              round={asset.round}
              draftYear={asset.draftYear}
              accent={teamColorsOf(
                asset.kind === 'swap' ? asset.counterpartyTeamId : asset.originalTeamId,
              ).primary}
              size="lg"
            />
          </header>

          <div class="shop-target-pick-hero" aria-hidden="true">
            <span class="shop-target-pick-year font-display font-extrabold leading-none"
              >{asset.draftYear}</span
            >
            <span class="shop-target-pick-round text-[var(--hs-muted)] hs-type-ui">
              {asset.round === 1 ? '1st' : '2nd'} round
            </span>
          </div>

          <dl class="shop-target-facts">
            <div>
              <dt>Club</dt>
              <dd>{selectedAssetClub}</dd>
            </div>
            <div>
              <dt>Round</dt>
              <dd>{asset.round === 1 ? '1st' : '2nd'}</dd>
            </div>
            <div>
              <dt>Type</dt>
              <dd>{asset.kind === 'swap' ? 'Swap' : 'Pick'}</dd>
            </div>
            <div>
              <dt>Protection</dt>
              <dd>{asset.protection}</dd>
            </div>
          </dl>

          <div class="shop-target-action">
            <Button
              tone="primary"
              class="shop-target-submit"
              loading={busy}
              {disabled}
              title={disabledReason ?? undefined}
              onclick={onShop}
            >
              {#if disabledReason !== null}
                <Lock size={14} aria-hidden="true" />
              {:else}
                <Search size={15} aria-hidden="true" />
              {/if}
              Shop target
            </Button>
            <p class="shop-target-note" class:shop-target-note-generic={disabledReason === null}>
              {disabledReason ??
                'Draft picks carry no salary and cleanly match most packages. Tweak any offer in the Builder.'}
            </p>
          </div>
        </article>
      {:else}
        <div class="shop-target-card shop-target-empty">
          <span class="shop-target-empty-icon" aria-hidden="true"><Search size={22} /></span>
          <strong>Pick a piece to shop</strong>
          <span>Rival GMs will return legal offers that fit their timeline and cap sheet.</span>
        </div>
      {/if}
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
  @media (min-width: 900px) {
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
      radial-gradient(
        70% 80% at 50% 100%,
        color-mix(in oklab, var(--hs-rim) 30%, transparent),
        transparent 72%
      ),
      rgb(8 10 15 / 0.4);
  }
  .shop-target-portrait::before {
    content: '';
    position: absolute;
    inset: 0;
    background-image:
      linear-gradient(rgb(243 241 235 / 0.03) 1px, transparent 1px),
      linear-gradient(90deg, rgb(243 241 235 / 0.03) 1px, transparent 1px);
    background-size: 1.1rem 1.1rem;
  }
  .shop-target-portrait-inner {
    position: relative;
    z-index: 1;
    width: 8.25rem;
    height: 10.5rem;
  }
  .shop-target-facts {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.4rem;
    margin: 0;
  }
  .shop-target-facts > div {
    display: grid;
    gap: 0.08rem;
    padding: 0.45rem 0.55rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: var(--hs-radius-sm);
    background: rgb(243 241 235 / 0.03);
  }
  .shop-target-facts dt {
    color: var(--hs-dim);
    font-size: 0.6rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }
  .shop-target-facts dd {
    margin: 0;
    color: var(--hs-ink);
    font-family: var(--hs-font-mono);
    font-size: 0.8rem;
    font-variant-numeric: tabular-nums;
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
  /* Mobile / tablet: selected target becomes a compact sticky bar above the
     list (thumb + name + ring, facts in one row, full-width Shop action) so
     picking a player never requires scrolling back up to shop them. The
     roster list flows with the page instead of a nested scroll trap. */
  @media (max-width: 899px) {
    .shop-target-aside {
      order: -1;
      position: sticky;
      top: 0.5rem;
      z-index: 20;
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
    .shop-target-card :global(.shop-target-ring.trade-ring) {
      width: 3.4rem;
      height: 3.4rem;
    }
    .shop-target-card :global(.shop-target-ring .trade-ring-copy strong) {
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
    .shop-target-facts {
      grid-column: 1 / -1;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 0.3rem;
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

  /* hs-desktop-scale: desktop scale-up (>=1024px) — bigger called-shot card. */
  @media (min-width: 1024px) {
    .shop-picker {
      gap: 0.915rem;
    }
    .shop-card-scroll {
      max-height: 36rem;
    }
    .shop-target-card {
      gap: 0.85rem;
      padding: 1.1rem;
    }
    .shop-target-watermark {
      font-size: 6.5rem;
    }
    .shop-target-name {
      font-size: 2.1rem;
    }
    .shop-target-sub {
      font-size: 0.9rem;
    }
    .shop-target-portrait {
      min-height: 13.5rem;
    }
    .shop-target-portrait-inner {
      width: 10rem;
      height: 13.5rem;
    }
    .shop-target-pick-hero {
      min-height: 13.5rem;
    }
    .shop-target-pick-year {
      font-size: 3.4rem;
    }
    .shop-target-facts dd {
      font-size: 0.95rem;
    }
    :global(.shop-target-submit) {
      min-height: 3.3rem;
      font-size: 1.08rem;
    }
    .shop-target-note {
      font-size: 0.8rem;
    }
  }
</style>
