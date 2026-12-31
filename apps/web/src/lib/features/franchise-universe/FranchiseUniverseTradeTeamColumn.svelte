<script lang="ts">
  import Button from '#lib/components/ui/Button.svelte';
  import type { UniverseDraftAsset, UniversePlayer, FranchiseUniverseTeam, Position } from '@hoop-rush/data-contracts';
  import { ArrowLeftRight, ChevronDown, Info, Search, X } from '@lucide/svelte';
  import CapBar from '#lib/components/CapBar.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import PickIcon from '#lib/components/basketball/trade/PickIcon.svelte';
  import TradePieceOptionRow from '#lib/components/basketball/trade/TradePieceOptionRow.svelte';
  import TradeSalaryTotals from '#lib/components/basketball/trade/TradeSalaryTotals.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import IconButton from '#lib/components/ui/IconButton.svelte';
  import Tabs from '#lib/components/ui/Tabs.svelte';
  import {
    capTierLabel,
    capTierTone,
    displayDollarsOf,
    formatMoneyForScenario,
    gmPersonalityLabel,
    gmPersonalityTone,
    teamColorsOf,
    teamIdentityOf,
  } from './universe-presentation.js';
  import {
    draftAssetTradePieceOf,
    formatSignedTradeMoney,
    packageCountLabel,
    playerTradePieceOf,
    salaryDeltaToneOf,
    sortAndFilterRosterPlayers,
    teamRecordLabelOf,
    tradeBlockTagLabel,
    tradeValueLabelOf,
    type TeamRecord,
    type TradeRosterSortKey,
  } from './universe-trade.js';
  import type { UniversePlayerFlavor } from './universe-flavor.js';
  import { untrack } from 'svelte';
  import {
    boundedString,
    isRecord,
    pickEnum,
    readViewPrefs,
    rememberScroll,
    scrollTopOf,
    viewPrefKey,
    writeViewPrefs,
  } from './universe-view-prefs.js';

  const POSITION_OPTIONS: readonly { readonly value: 'ALL' | Position; readonly label: string }[] = [
    { value: 'ALL', label: 'All' },
    { value: 'PG', label: 'PG' },
    { value: 'SG', label: 'SG' },
    { value: 'SF', label: 'SF' },
    { value: 'PF', label: 'PF' },
    { value: 'C', label: 'C' },
  ];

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
    teamRecord = undefined,
    capTier = null,
    thresholds = undefined,
    statLineByPlayerId = undefined,
    playerValueById = undefined,
    assetValueById = undefined,
    playerTagsById = undefined,
    flavorByPlayerId = undefined,
    assetTagsById = undefined,
    frozenAssetIds = undefined,
    onTogglePlayer,
    onToggleAsset,
    onViewPlayer = null,
    onSwitchTeam = null,
  }: {
    side: 'user' | 'partner' | 'third';
    team: FranchiseUniverseTeam;
    seasonKey: string;
    scenarioId: string | undefined;
    roster: readonly UniversePlayer[];
    assets: readonly UniverseDraftAsset[];
    selectedPlayerIds: readonly string[];
    selectedAssetIds: readonly string[];
    currentPayrollSim: number;
    projectedPayrollSim: number;
    payrollDeltaSim: number;
    abbrOf: (id: string) => string;
    teamRecord?: TeamRecord | undefined;
    capTier?: string | null;
    thresholds?: { readonly capLineDisplay: number; readonly firstApronDisplay: number; readonly secondApronDisplay: number } | undefined;
    statLineByPlayerId?: ReadonlyMap<string, string> | undefined;
    playerValueById?: ReadonlyMap<string, number> | undefined;
    assetValueById?: ReadonlyMap<string, number> | undefined;
    playerTagsById?: ReadonlyMap<string, readonly string[]> | undefined;
    flavorByPlayerId?: ReadonlyMap<string, UniversePlayerFlavor>;
    assetTagsById?: ReadonlyMap<string, readonly string[]> | undefined;
    frozenAssetIds?: ReadonlySet<string> | undefined;
    onTogglePlayer: (playerId: string) => void;
    onToggleAsset: (assetId: string) => void;
    onViewPlayer?: ((player: UniversePlayer) => void) | null;
    /** Opens the team-switch pop-up from the column header (partner/third only). */
    onSwitchTeam?: (() => void) | null;
  } = $props();

  // View prefs only (tab/search/position/sort/scroll), scoped to this
  // side+team so each trade partner's board is left as it was found.
  type TradeTab = 'players' | 'picks' | 'selected';
  const TRADE_TABS: readonly TradeTab[] = ['players', 'picks', 'selected'];
  const TRADE_POSITIONS: readonly ('ALL' | Position)[] = ['ALL', 'PG', 'SG', 'SF', 'PF', 'C'];
  const TRADE_SORTS: readonly TradeRosterSortKey[] = ['overall', 'salary', 'value', 'age'];
  const columnPrefsKey = untrack(() => viewPrefKey('trade-column', `${side}:${team.teamId}`));
  const columnPrefs = readViewPrefs(
    columnPrefsKey,
    {
      tab: 'players' as TradeTab,
      search: '',
      position: 'ALL' as 'ALL' | Position,
      sort: 'overall' as TradeRosterSortKey,
      scrollByTab: { players: 0, picks: 0, selected: 0 } as Record<TradeTab, number>,
    },
    (raw) => {
      if (!isRecord(raw)) return null;
      const rawScroll = isRecord(raw.scrollByTab) ? raw.scrollByTab : {};
      const scrollFor = (key: TradeTab): number => scrollTopOf(rawScroll[key]) ?? 0;
      return {
        tab: pickEnum(raw.tab, TRADE_TABS, 'players'),
        search: boundedString(raw.search),
        position: pickEnum(raw.position, TRADE_POSITIONS, 'ALL'),
        sort: pickEnum(raw.sort, TRADE_SORTS, 'overall'),
        scrollByTab: { players: scrollFor('players'), picks: scrollFor('picks'), selected: scrollFor('selected') },
      };
    },
  );

  let tab = $state<TradeTab>(columnPrefs.tab);
  let search = $state(columnPrefs.search);
  let position = $state<'ALL' | Position>(columnPrefs.position);
  let sort = $state<TradeRosterSortKey>(columnPrefs.sort);

  const scrollByTab = columnPrefs.scrollByTab;
  function rememberTabScroll(key: TradeTab) {
    return rememberScroll(scrollByTab[key], (top) => {
      scrollByTab[key] = top;
      writeColumnPrefs();
    });
  }
  function writeColumnPrefs() {
    writeViewPrefs(columnPrefsKey, { tab, search, position, sort, scrollByTab });
  }
  $effect(writeColumnPrefs);

  const colors = $derived(teamColorsOf(team.teamId));
  const teamStyle = $derived(`--team-primary:${colors.primary};--team-secondary:${colors.secondary};`);
  const selectedTotal = $derived(selectedPlayerIds.length + selectedAssetIds.length);
  const packageLabel = $derived(packageCountLabel(selectedPlayerIds.length, selectedAssetIds.length));
  const deltaText = $derived(formatSignedTradeMoney(payrollDeltaSim, scenarioId));
  const roleLabel = $derived(side === 'user' ? 'Your franchise' : side === 'third' ? 'Third team' : 'Trade partner');

  const visiblePlayers = $derived(sortAndFilterRosterPlayers(roster, { search, position, sort, valueByPlayerId: playerValueById }));

  const selectedPlayers = $derived(roster.filter((player) => selectedPlayerIds.includes(player.playerId)));
  const selectedAssets = $derived(assets.filter((asset) => selectedAssetIds.includes(asset.pickId)));

  const visibleAssets = $derived.by(() => {
    const q = search.trim().toLowerCase();
    if (q === '') return assets;
    return assets.filter(
      (asset) =>
        String(asset.draftYear).includes(q) ||
        asset.protection.toLowerCase().includes(q) ||
        asset.kind.toLowerCase().includes(q) ||
        abbrOf(asset.kind === 'swap' ? asset.counterpartyTeamId : asset.originalTeamId)
          .toLowerCase()
          .includes(q),
    );
  });

  function playerPieceOf(player: UniversePlayer) {
    const flavor = flavorByPlayerId?.get(player.playerId) ?? null;
    const valueLabel = tradeValueLabelOf(playerValueById?.get(player.playerId));
    return playerTradePieceOf(player, scenarioId, playerTagsById?.get(player.playerId) ?? [], flavor?.archetype ?? null, {
      statLine: statLineByPlayerId?.get(player.playerId) ?? null,
      valueLabel,
      includeContractTags: true,
    });
  }

  function assetPieceOf(asset: UniverseDraftAsset) {
    const trailing = tradeValueLabelOf(assetValueById?.get(asset.pickId)) ?? undefined;
    const base = draftAssetTradePieceOf(asset, abbrOf, {
      tags: assetTagsById?.get(asset.pickId) ?? [],
      frozen: frozenAssetIds?.has(asset.pickId) ?? false,
      meta: `${asset.round === 1 ? '1st' : '2nd'} · ${asset.kind === 'swap' ? 'Pick swap' : 'Draft pick'} · ${asset.protection}`,
    });
    return trailing !== undefined ? { ...base, valueLabel: trailing } : base;
  }

  function clearFilters(): void {
    search = '';
    position = 'ALL';
  }
</script>

<article class="trade-team" data-side={side} style={teamStyle} aria-label={`${team.displayName} trade board`}>
  <header class="trade-team-head">
    <span class="trade-team-logo" aria-hidden="true">
      <TeamLogo team={teamIdentityOf(team)} {seasonKey} size="md" />
    </span>
    <div class="trade-team-heading">
      <div class="trade-team-kicker-row">
        <span class="trade-team-role hs-type-micro font-bold uppercase">{roleLabel}</span>
        {#if teamRecord !== undefined}
          <span class="trade-team-record hs-type-label font-bold tabular-nums">{teamRecordLabelOf(teamRecord)}</span>
        {/if}
      </div>
      <h3 class="trade-team-name m-0 font-extrabold uppercase truncate">{team.displayName}</h3>
      <div class="trade-team-badges">
        {#if capTier !== null}
          <Badge tone={capTierTone(capTier)}>{capTierLabel(capTier)}</Badge>
        {/if}
        {#if side !== 'user'}
          <Badge tone={gmPersonalityTone(team.gmPersonality)}>
            {gmPersonalityLabel(team.gmPersonality)} GM
          </Badge>
        {:else}
          <Badge tone="neutral">{packageLabel}</Badge>
        {/if}
      </div>
    </div>
    {#if onSwitchTeam !== null}
      <Button
        variant="surface"
        class="trade-team-switch"
        aria-haspopup="dialog"
        aria-label={`Switch ${roleLabel.toLowerCase()} team`}
        title={`Switch ${roleLabel.toLowerCase()} team`}
        onclick={() => onSwitchTeam?.()}
      >
        <ArrowLeftRight size={12} aria-hidden="true" />
        Switch
        <ChevronDown size={12} aria-hidden="true" class="trade-team-switch-chevron" />
      </Button>
    {/if}
  </header>

  <div class="trade-team-cap">
    <TradeSalaryTotals
      heading="Payroll impact"
      currentLabel={formatMoneyForScenario(currentPayrollSim, scenarioId)}
      projectedLabel={formatMoneyForScenario(projectedPayrollSim, scenarioId)}
      deltaLabel={deltaText}
      deltaTone={salaryDeltaToneOf(payrollDeltaSim)}
    />
    {#if thresholds !== undefined}
      <div class="trade-team-capbar">
        <CapBar
          payrollDollars={displayDollarsOf(projectedPayrollSim, scenarioId)}
          hardLimitDollars={thresholds.secondApronDisplay}
          capLineDollars={thresholds.capLineDisplay}
          firstApronDollars={thresholds.firstApronDisplay}
          ariaLabel={`${team.displayName} projected payroll`}
          size="sm"
        />
      </div>
    {/if}
  </div>

  <Tabs
    label={`${team.displayName} assets`}
    value={tab}
    onchange={(next) => (tab = next)}
    variant="pill"
    fullWidth
    idPrefix={`hs-trade-col-${side}`}
    class={selectedTotal > 0 ? 'trade-tabs-has-items' : undefined}
    options={[
      { value: 'players', label: 'Players', badge: roster.length },
      { value: 'picks', label: 'Picks', badge: assets.length },
      { value: 'selected', label: 'In deal', badge: selectedTotal },
    ]}
  />

  {#if tab !== 'selected'}
    <div class="trade-team-controls">
      <label class="trade-search">
        <Search size={13} aria-hidden="true" />
        <input
          type="search"
          bind:value={search}
          placeholder={tab === 'players' ? 'Search player…' : 'Search year, team, protection…'}
          aria-label={`Search ${team.displayName} ${tab}`}
        />
        {#if search !== ''}
          <Button variant="surface" class="trade-search-clear" aria-label="Clear search" onclick={() => (search = '')}>
            <X size={12} aria-hidden="true" />
          </Button>
        {/if}
      </label>

      {#if tab === 'players'}
        <select
          class="trade-sort-select flex-none hs-type-label font-bold"
          bind:value={sort}
          aria-label={`Sort ${team.displayName} roster`}
        >
          <option value="overall">OVR</option>
          <option value="salary">Salary</option>
          <option value="value">Value</option>
          <option value="age">Age</option>
        </select>
      {/if}
    </div>

    {#if tab === 'players'}
      <div class="trade-pos-strip" role="group" aria-label={`Filter ${team.displayName} by position`}>
        {#each POSITION_OPTIONS as opt (opt.value)}
          <Button variant="chip" aria-pressed={position === opt.value} onclick={() => (position = opt.value)}>
            {opt.label}
          </Button>
        {/each}
      </div>
    {/if}
  {/if}

  <div
    class="trade-slot-scroll"
    id={`hs-trade-col-${side}-panel-${tab}`}
    role="tabpanel"
    aria-labelledby={`hs-trade-col-${side}-tab-${tab}`}
    {@attach rememberTabScroll(tab)}
  >
    {#if tab === 'players'}
      {#if roster.length === 0}
        <p class="trade-slots-empty grid m-0 hs-type-ui text-center">No players available on this roster.</p>
      {:else if visiblePlayers.length === 0}
        <div class="trade-slots-empty grid m-0 hs-type-ui text-center">
          <p>No players match your filter.</p>
          <Button size="sm" tone="ghost" onclick={clearFilters}>Clear filters</Button>
        </div>
      {:else}
        <div class="trade-slot-list">
          {#each visiblePlayers as player (player.playerId)}
            {@const selected = selectedPlayerIds.includes(player.playerId)}
            <div class="trade-row-wrap">
              <div class="trade-row-main">
                <TradePieceOptionRow
                  piece={playerPieceOf(player)}
                  {selected}
                  ariaLabel={`${selected ? 'Remove' : 'Add'} ${player.displayName}, ${player.positions.primary}, ${String(Math.round(player.summaryRatings.overallRating))} overall, ${formatMoneyForScenario(player.contract.salaryDollars, scenarioId)} salary`}
                  tagLabelOf={tradeBlockTagLabel}
                  onToggle={() => onTogglePlayer(player.playerId)}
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
              </div>
              {#if onViewPlayer !== null}
                <IconButton label={`View ${player.displayName} profile`} size="sm" onclick={() => onViewPlayer?.(player)}>
                  <Info size={14} aria-hidden="true" />
                </IconButton>
              {/if}
            </div>
          {/each}
        </div>
      {/if}
    {:else if tab === 'picks'}
      {#if assets.length === 0}
        <p class="trade-slots-empty grid m-0 hs-type-ui text-center">No owned draft picks or swaps in the cupboard.</p>
      {:else if visibleAssets.length === 0}
        <div class="trade-slots-empty grid m-0 hs-type-ui text-center">
          <p>No picks match your filter.</p>
          <Button size="sm" tone="ghost" onclick={clearFilters}>Clear search</Button>
        </div>
      {:else}
        <div class="trade-slot-list">
          {#each visibleAssets as asset (asset.pickId)}
            {@const selected = selectedAssetIds.includes(asset.pickId)}
            {@const clubColors = teamColorsOf(asset.kind === 'swap' ? asset.counterpartyTeamId : asset.originalTeamId)}
            <TradePieceOptionRow
              piece={assetPieceOf(asset)}
              {selected}
              tagLabelOf={tradeBlockTagLabel}
              onToggle={() => onToggleAsset(asset.pickId)}
            >
              {#snippet avatar()}
                <PickIcon
                  kind={asset.kind === 'swap' ? 'swap' : 'pick'}
                  round={asset.round}
                  draftYear={asset.draftYear}
                  accent={clubColors.primary}
                  frozen={frozenAssetIds?.has(asset.pickId) ?? false}
                  {selected}
                  size="md"
                />
              {/snippet}
            </TradePieceOptionRow>
          {/each}
        </div>
      {/if}
    {:else if selectedTotal === 0}
      <p class="trade-slots-empty grid m-0 hs-type-ui text-center">
        Nothing from {team.abbreviation} is in the trade yet. Switch to Players or Picks to add pieces.
      </p>
    {:else}
      <div class="trade-slot-list">
        {#each selectedPlayers as player (player.playerId)}
          <div class="trade-row-wrap">
            <div class="trade-row-main">
              <TradePieceOptionRow
                piece={playerPieceOf(player)}
                selected={true}
                tagLabelOf={tradeBlockTagLabel}
                onToggle={() => onTogglePlayer(player.playerId)}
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
            </div>
            {#if onViewPlayer !== null}
              <IconButton label={`View ${player.displayName} profile`} size="sm" onclick={() => onViewPlayer?.(player)}>
                <Info size={14} aria-hidden="true" />
              </IconButton>
            {/if}
          </div>
        {/each}
        {#each selectedAssets as asset (asset.pickId)}
          {@const clubColors = teamColorsOf(asset.kind === 'swap' ? asset.counterpartyTeamId : asset.originalTeamId)}
          <TradePieceOptionRow
            piece={assetPieceOf(asset)}
            selected={true}
            tagLabelOf={tradeBlockTagLabel}
            onToggle={() => onToggleAsset(asset.pickId)}
          >
            {#snippet avatar()}
              <PickIcon
                kind={asset.kind === 'swap' ? 'swap' : 'pick'}
                round={asset.round}
                draftYear={asset.draftYear}
                accent={clubColors.primary}
                frozen={frozenAssetIds?.has(asset.pickId) ?? false}
                selected={true}
                size="md"
              />
            {/snippet}
          </TradePieceOptionRow>
        {/each}
      </div>
    {/if}
  </div>
</article>

<style>
  .trade-team {
    container-type: inline-size;
    display: grid;
    grid-template-rows: auto auto auto auto auto minmax(0, 1fr);
    gap: 0.65rem;
    min-width: 0;
    padding: 0.9rem;
    border: 1px solid color-mix(in oklab, var(--team-primary, var(--hs-rim)) 32%, var(--hs-line));
    border-top: 3px solid var(--team-primary, var(--hs-rim));
    border-radius: 0.55rem;
    background:
      radial-gradient(85% 32% at 0% 0%, color-mix(in oklab, var(--team-primary, var(--hs-rim)) 16%, transparent), transparent 70%),
      linear-gradient(180deg, rgb(17 21 29 / 0.94), rgb(9 12 17 / 0.92));
    box-shadow:
      inset 0 1px 0 rgb(243 241 235 / 0.06),
      0 20px 44px -32px rgb(0 0 0 / 0.95);
  }

  .trade-team-head {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    min-width: 0;
  }

  :global(.trade-team-switch) {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 0.35rem;
    align-self: center;
    min-height: 2rem;
    padding: 0.38rem 0.55rem 0.38rem 0.65rem;
    border: 1px solid var(--hs-line, rgb(243 241 235 / 0.16));
    border-radius: 999px;
    background: rgb(243 241 235 / 0.06);
    color: var(--hs-ink, #f3f1eb);
    font: inherit;
    font-size: 0.72rem;
    font-weight: 700;
    cursor: pointer;
    white-space: nowrap;
    transition:
      border-color 140ms ease,
      background-color 140ms ease,
      color 140ms ease;
  }

  :global(.trade-team-switch:hover),
  :global(.trade-team-switch:focus-visible) {
    border-color: var(--trade-gold, #ffda46);
    background: rgb(255 218 70 / 0.12);
    color: #ffec9e;
    outline: none;
  }

  :global(.trade-team-switch:focus-visible) {
    outline: 2px solid var(--trade-gold, #ffda46);
    outline-offset: 2px;
  }

  :global(.trade-team-switch-chevron) {
    color: var(--hs-muted, #a8b0be);
  }

  :global(.trade-team-switch:hover .trade-team-switch-chevron) {
    color: inherit;
  }

  .trade-team-logo {
    display: inline-grid;
    flex: none;
    place-items: center;
    width: 3rem;
    height: 3rem;
  }

  .trade-team-logo :global(.team-logo) {
    width: 100%;
    height: 100%;
  }

  .trade-team-heading {
    display: grid;
    flex: 1 1 auto;
    gap: 0.18rem;
    min-width: 0;
  }

  .trade-team-kicker-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.35rem;
  }

  .trade-team-role {
    color: var(--hs-muted, #a8b0be);
    letter-spacing: 0.08em;
  }

  .trade-team-record {
    color: var(--hs-ink, #f3f1eb);
    font-family: var(--hs-font-mono, ui-monospace, monospace);
  }

  .trade-team-name {
    color: var(--hs-ink, #f3f1eb);
    font-family: var(--hs-font-display, 'Barlow Condensed', system-ui, sans-serif);
    font-size: 1.55rem;
    letter-spacing: 0.01em;
    line-height: 0.96;
  }

  .trade-team-badges {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.3rem;
  }

  .trade-team-cap {
    display: grid;
    gap: 0.45rem;
    padding: 0.6rem 0.7rem;
    border: 1px solid var(--hs-line-soft, rgb(243 241 235 / 0.08));
    border-radius: 0.4rem;
    background: rgb(6 8 12 / 0.56);
  }

  .trade-team-capbar {
    min-width: 0;
  }

  /* Tint the "In deal" count while pieces sit in the deal from another tab. */
  :global(.trade-tabs-has-items .ui-tab:nth-child(3):not([aria-selected='true']) .ui-tab-badge) {
    background: rgb(255 218 70 / 0.2);
    color: #ffec9e;
  }

  .trade-team-controls {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    min-width: 0;
  }

  .trade-search {
    display: flex;
    flex: 1 1 auto;
    align-items: center;
    gap: 0.4rem;
    min-width: 0;
    padding: 0.4rem 0.6rem;
    border: 1px solid var(--hs-line, rgb(243 241 235 / 0.13));
    border-radius: 0.35rem;
    background: rgb(6 8 12 / 0.75);
    color: var(--hs-muted, #a8b0be);
  }

  .trade-search:focus-within {
    border-color: var(--trade-gold, #ffda46);
  }

  .trade-search input {
    flex: 1 1 auto;
    min-width: 0;
    border: 0;
    background: transparent;
    color: var(--hs-ink, #f3f1eb);
    font: inherit;
    font-size: 0.78rem;
    outline: none;
  }

  :global(.trade-search-clear) {
    display: grid;
    place-items: center;
    padding: 0.12rem;
    border: 0;
    border-radius: 999px;
    background: rgb(243 241 235 / 0.1);
    color: var(--hs-muted, #a8b0be);
  }

  .trade-sort-select {
    min-height: 2.15rem;
    padding: 0.3rem 0.5rem;
    border: 1px solid var(--hs-line, rgb(243 241 235 / 0.13));
    border-radius: 0.35rem;
    background: rgb(12 15 22 / 0.92);
    color: var(--hs-ink, #f3f1eb);
    font: inherit;
  }

  .trade-pos-strip {
    display: flex;
    flex-wrap: wrap;
    gap: 0.28rem;
  }

  /* Compact density for the shared chip in this strip. */
  .trade-pos-strip :global(button.ui-chip) {
    min-height: 1.85rem;
    padding: 0.15rem 0.6rem;
    font-size: 0.68rem;
  }

  .trade-slot-scroll {
    min-width: 0;
    max-height: 36rem;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding-right: 0.15rem;
  }

  .trade-slot-list {
    display: grid;
    gap: 0.34rem;
    min-width: 0;
  }

  .trade-row-wrap {
    display: flex;
    align-items: stretch;
    gap: 0.25rem;
    min-width: 0;
  }

  .trade-row-main {
    flex: 1 1 auto;
    min-width: 0;
  }

  .trade-row-wrap :global(.ui-icon-btn) {
    align-self: stretch;
    height: auto;
    width: 2rem;
    border-radius: 0.3rem;
    border: 1px solid var(--hs-line-soft, rgb(243 241 235 / 0.08));
    background: rgb(14 18 25 / 0.72);
    color: var(--hs-dim, #8b95a7);
  }

  .trade-row-wrap :global(.ui-icon-btn:hover) {
    border-color: color-mix(in oklab, var(--trade-gold, #ffda46) 55%, var(--hs-line));
    color: var(--hs-ink, #f3f1eb);
  }

  .trade-slots-empty {
    justify-items: center;
    gap: 0.45rem;
    padding: 1.5rem 0.85rem;
    border: 1px dashed var(--hs-line, rgb(243 241 235 / 0.12));
    border-radius: 0.4rem;
    color: var(--hs-muted, #a8b0be);
  }

  .trade-slots-empty p {
    margin: 0;
  }

  /* Two players per row once the column is wide enough to hold them.
     Rows compact instead of truncating into mush: the value pill folds
     away, the meta line wraps so the salary stays visible, and at most
     two tags show. */
  @container (min-width: 32rem) {
    .trade-slot-list {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    .trade-slot-list :global(.trade-piece-row) {
      gap: 0.45rem;
      padding: 0.38rem 0.45rem;
    }

    .trade-slot-list :global(.trade-piece-row[data-kind='player'] .trade-piece-avatar) {
      width: 1.9rem;
      height: 1.9rem;
    }

    .trade-slot-list :global(.trade-piece-name) {
      font-size: 0.78rem;
    }

    .trade-slot-list :global(.trade-piece-meta) {
      white-space: normal;
      font-size: 0.62rem;
    }

    .trade-slot-list :global(.trade-piece-value) {
      display: none;
    }

    .trade-slot-list :global(.trade-piece-tag:nth-child(n + 3)) {
      display: none;
    }

    .trade-slot-list :global(.trade-piece-trailing) {
      gap: 0.35rem;
    }

    .trade-slot-list :global(.trade-piece-action) {
      width: 1.4rem;
      height: 1.4rem;
    }

    .trade-row-wrap :global(.ui-icon-btn) {
      width: 1.75rem;
    }
  }

  /* Phones: the 32rem-container compact mode above never engages at
     ~360px column widths, so rows truncated names mid-word. Same recipe
     here — value pill folds away (the package ledger and confirm dialog
     carry values), meta wraps instead of ellipsising, ring/avatar slim
     down — plus the 32px profile shortcut drops out (Roster rows keep a
     proper 44px profile button); it was neither tappable nor free. */
  @media (max-width: 639px) {
    /* Page scrolls through the whole board on phones — a nested 26rem
       scroll well inside a page scroll traps the thumb between lists. */
    .trade-slot-scroll {
      max-height: none;
      overflow: visible;
    }
    .trade-row-wrap {
      gap: 0;
    }
    .trade-row-wrap :global(.ui-icon-btn) {
      display: none;
    }
    .trade-slot-list :global(.trade-piece-row) {
      gap: 0.5rem;
      padding: 0.4rem 0.5rem;
    }
    .trade-slot-list :global(.trade-piece-row[data-kind='player'] .trade-piece-avatar) {
      width: 1.95rem;
      height: 1.95rem;
    }
    .trade-slot-list :global(.trade-piece-meta) {
      white-space: normal;
      overflow: visible;
      text-overflow: clip;
    }
    .trade-slot-list :global(.trade-piece-value) {
      display: none;
    }
    .trade-slot-list :global(.trade-piece-trailing) {
      gap: 0.35rem;
    }
    .trade-slot-list :global(.trade-piece-trailing .ui-rating-ring[data-size='sm']) {
      width: 2.15rem;
      height: 2.15rem;
    }
  }

  @media (max-width: 959px) {
    .trade-slot-scroll {
      max-height: 26rem;
    }
  }
</style>
