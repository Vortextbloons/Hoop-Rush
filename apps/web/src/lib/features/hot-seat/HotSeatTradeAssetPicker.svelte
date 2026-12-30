<script lang="ts">
  import type {
    HotSeatDraftAsset,
    HotSeatPlayer,
    HotSeatTeam,
    Position,
  } from '@hoop-rush/data-contracts';
  import { Check, Lock, Search, Ticket } from '@lucide/svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import FilterBar from '#lib/components/ui/FilterBar.svelte';
  import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
  import RatingRing from '#lib/components/basketball/RatingRing.svelte';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import HotSeatTradeValueRing from './HotSeatTradeValueRing.svelte';
  import { assetShortLabel, formatMoneyForScenario } from './hot-seat-presentation.js';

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
    players: readonly HotSeatPlayer[];
    assets: readonly HotSeatDraftAsset[];
    selectedPlayerId: string;
    selectedAssetId: string;
    scenarioId: string;
    team: HotSeatTeam;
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
</script>

<div
  class="shop-picker"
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
          <p class="shop-browser-note">No players on your roster are available to shop.</p>
        {:else if filteredPlayers.length === 0}
          <div class="shop-browser-empty">
            <strong>No players match</strong>
            <span>Try another name or position filter.</span>
            <Button size="sm" tone="ghost" onclick={clearFilters}>Clear filters</Button>
          </div>
        {:else}
          <div class="shop-card-scroll">
            <div class="shop-player-grid">
              {#each filteredPlayers as player (player.playerId)}
                {@const active = player.playerId === selectedPlayerId}
                {@const ovr = Math.round(player.summaryRatings.overallRating)}
                {@const salary = formatMoneyForScenario(player.contract.salaryDollars, scenarioId)}
                <button
                  type="button"
                  class="shop-player-card"
                  data-selected={active ? 'true' : undefined}
                  aria-pressed={active}
                  aria-label={`Select ${player.displayName}, ${player.positions.primary}, ${ovr} overall, ${salary} salary`}
                  onclick={() => onSelectPlayer(player.playerId)}
                >
                  <span class="shop-card-avatar" aria-hidden="true">
                    <PlayerPortrait
                      playerId={player.playerId}
                      displayName={player.displayName}
                      variant="circle"
                    />
                    {#if active}
                      <span class="shop-card-check"><Check size={11} strokeWidth={3.2} /></span>
                    {/if}
                  </span>
                  <span class="shop-card-body">
                    <strong class="shop-card-name">{player.displayName}</strong>
                    <span class="shop-card-meta">
                      <span class="shop-card-pos">{player.positions.primary}</span>
                      Age {player.age} · {player.contract.yearsRemaining}y left
                    </span>
                    <span class="shop-card-money">{salary}</span>
                  </span>
                  <span class="shop-card-side">
                    <RatingRing overall={ovr} size="sm" />
                  </span>
                </button>
              {/each}
            </div>
          </div>
        {/if}
      {:else if assets.length === 0}
        <p class="shop-browser-note">No owned picks or swaps are available to shop yet.</p>
      {:else if filteredAssets.length === 0}
        <div class="shop-browser-empty">
          <strong>No picks match</strong>
          <span>Try another year, team, or protection.</span>
          <Button size="sm" tone="ghost" onclick={clearFilters}>Clear filters</Button>
        </div>
      {:else}
        <div class="shop-card-scroll">
          <div class="shop-pick-grid">
            {#each filteredAssets as asset (asset.pickId)}
              {@const active = asset.pickId === selectedAssetId}
              {@const label = assetShortLabel(asset, abbrOf)}
              <button
                type="button"
                class="shop-pick-card"
                data-selected={active ? 'true' : undefined}
                aria-pressed={active}
                aria-label={`Select ${label}, ${asset.kind === 'swap' ? 'pick swap' : 'draft pick'}, ${asset.protection}`}
                onclick={() => onSelectAsset(asset.pickId)}
              >
                <span class="shop-card-avatar shop-card-avatar-pick" aria-hidden="true">
                  <Ticket size={21} />
                  {#if active}
                    <span class="shop-card-check"><Check size={11} strokeWidth={3.2} /></span>
                  {/if}
                </span>
                <span class="shop-card-body">
                  <strong class="shop-card-name">{label}</strong>
                  <span class="shop-card-meta">
                    {asset.kind === 'swap' ? 'Pick swap' : 'Draft pick'} · {asset.protection}
                  </span>
                  <span class="shop-card-money">
                    {asset.kind === 'swap'
                      ? `Swap vs ${abbrOf(asset.counterpartyTeamId)}`
                      : `Originally ${abbrOf(asset.originalTeamId)}`}
                  </span>
                </span>
                <span class="shop-pick-side">
                  <strong>{asset.draftYear}</strong>
                  <span>R{asset.round}</span>
                </span>
              </button>
            {/each}
          </div>
        </div>
      {/if}
    </section>

    <aside class="shop-target-aside" aria-label="Selected shop target">
      {#if kind === 'player' && selectedPlayer !== null && selectedPlayerOvr !== null}
        {@const player = selectedPlayer}
        <article class="shop-target-card">
          <span class="shop-target-watermark" aria-hidden="true">{team.abbreviation}</span>
          <header class="shop-target-head">
            <div class="min-w-0">
              <p class="hs-kicker">Selected target</p>
              <h4 class="shop-target-name">{player.displayName}</h4>
              <p class="shop-target-sub">
                Age {player.age} · Pot {Math.round(player.potentialOverall)}
              </p>
            </div>
            <HotSeatTradeValueRing
              overall={selectedPlayerOvr}
              size="md"
              accent={teamColors.primary}
              selected
            />
          </header>

          <div class="shop-target-portrait">
            <div class="shop-target-portrait-inner">
              <PlayerPortrait
                playerId={player.playerId}
                displayName={player.displayName}
                variant="cutout"
                frame="card"
                eager
              />
            </div>
            <span class="shop-target-team">{team.abbreviation}</span>
          </div>

          <div class="shop-target-tags">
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
            <p class="shop-target-note">
              {disabledReason ??
                'Rival GMs respond with their best legal offers. Tweak any package in the Builder.'}
            </p>
          </div>
        </article>
      {:else if kind === 'draft-asset' && selectedAsset !== null}
        {@const asset = selectedAsset}
        <article class="shop-target-card shop-target-card-pick">
          <span class="shop-target-watermark" aria-hidden="true">{team.abbreviation}</span>
          <header class="shop-target-head">
            <div class="min-w-0">
              <p class="hs-kicker">Selected target</p>
              <h4 class="shop-target-name">{assetShortLabel(asset, abbrOf)}</h4>
              <p class="shop-target-sub">
                {asset.kind === 'swap' ? 'Pick swap' : 'Draft pick'} · {team.abbreviation} owns
              </p>
            </div>
            <span class="shop-target-ticket" aria-hidden="true"><Ticket size={28} /></span>
          </header>

          <div class="shop-target-pick-hero" aria-hidden="true">
            <span class="shop-target-pick-year">{asset.draftYear}</span>
            <span class="shop-target-pick-round">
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
            <p class="shop-target-note">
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
  .shop-picker {
    display: grid;
    grid-template-columns: minmax(0, 1.35fr) minmax(15rem, 0.65fr);
    gap: 0.75rem;
    min-width: 0;
  }
  .shop-toolbar {
    grid-column: 1 / -1;
    min-width: 0;
  }
  .shop-toolbar :global(.ui-filter-bar) {
    min-width: 0;
  }
  .shop-workspace,
  .shop-browser {
    display: grid;
    gap: 0.55rem;
    min-width: 0;
    align-content: start;
  }
  .shop-card-scroll {
    max-height: 25rem;
    overflow-y: auto;
    padding-right: 0.15rem;
  }
  .shop-player-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.35rem;
  }
  .shop-pick-grid {
    display: grid;
    gap: 0.3rem;
  }
  .shop-browser-note {
    margin: 0;
    color: var(--hs-muted);
    font-size: 0.62rem;
    line-height: 1.4;
  }
  .shop-browser-empty {
    display: grid;
    gap: 0.15rem;
    padding: 0.75rem;
    border: 1px dashed var(--hs-line);
    border-radius: var(--hs-radius-sm);
    color: var(--hs-muted);
    font-size: 0.66rem;
  }
  .shop-browser-empty strong {
    color: var(--hs-ink);
  }
  .shop-player-card,
  .shop-pick-card {
    display: grid;
    align-items: center;
    gap: 0.45rem;
    width: 100%;
    min-width: 0;
    padding: 0.42rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: var(--hs-radius-sm);
    background: var(--hs-surface-well);
    color: var(--hs-ink);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .shop-player-card {
    grid-template-columns: 2rem minmax(0, 1fr) auto;
  }
  .shop-pick-card {
    grid-template-columns: 2rem minmax(0, 1fr) auto;
  }
  .shop-player-card:hover,
  .shop-pick-card:hover {
    border-color: color-mix(in oklab, var(--hs-select) 45%, var(--hs-line));
  }
  .shop-player-card:focus-visible,
  .shop-pick-card:focus-visible {
    outline: 2px solid var(--hs-select);
    outline-offset: 1px;
  }
  .shop-player-card[data-selected='true'],
  .shop-pick-card[data-selected='true'] {
    border-color: var(--hs-select);
    background: color-mix(in oklab, var(--hs-select) 9%, transparent);
  }
  .shop-card-avatar {
    display: grid;
    place-items: center;
    width: 2rem;
    height: 2rem;
    overflow: hidden;
    border-radius: 999px;
    background: rgb(18 21 30 / 0.9);
  }
  .shop-card-avatar :global(.hs-portrait) {
    width: 100%;
    height: 100%;
  }
  .shop-card-avatar-pick {
    border-radius: 0.35rem;
  }
  .shop-player-card[data-selected='true'] .shop-card-avatar,
  .shop-pick-card[data-selected='true'] .shop-card-avatar {
    box-shadow: 0 0 0 2px var(--hs-select);
  }
  .shop-card-check {
    color: var(--hs-select);
  }
  .shop-card-body {
    display: grid;
    gap: 0.06rem;
    min-width: 0;
  }
  .shop-card-name {
    overflow: hidden;
    font-size: 0.72rem;
    font-weight: 700;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .shop-pick-card[data-selected='true'] .shop-card-name {
    color: var(--hs-ink);
  }
  .shop-card-meta,
  .shop-card-pos {
    color: var(--hs-muted);
    font-size: 0.56rem;
  }
  .shop-card-money {
    color: var(--hs-ink);
    font-family: var(--hs-font-mono);
    font-size: 0.62rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }
  .shop-card-side {
    display: grid;
    justify-items: end;
    gap: 0.05rem;
  }
  .shop-pick-side {
    display: grid;
    justify-items: end;
    gap: 0.05rem;
    text-align: right;
  }
  .shop-pick-side strong {
    color: var(--hs-ink);
    font-size: 0.68rem;
  }
  .shop-pick-side span {
    color: var(--hs-muted);
    font-size: 0.56rem;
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
    gap: 0.55rem;
    overflow: hidden;
    padding: 0.75rem;
    border: 1px solid color-mix(in oklab, var(--hs-rim) 35%, var(--hs-line));
    border-radius: var(--hs-radius);
    background: linear-gradient(155deg, #161c27, #0b0e14);
  }
  .shop-target-card-pick {
    border-color: color-mix(in oklab, var(--hs-gold) 35%, var(--hs-line));
  }
  .shop-target-watermark {
    position: absolute;
    right: 0.2rem;
    bottom: -0.8rem;
    color: rgb(243 241 235 / 0.05);
    font-family: var(--hs-font-display);
    font-size: 5rem;
    font-weight: 800;
    line-height: 0.8;
  }
  .shop-target-head {
    position: relative;
    display: grid;
    gap: 0.14rem;
  }
  .shop-target-name {
    margin: 0;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.45rem;
    font-weight: 800;
    line-height: 0.95;
    text-transform: uppercase;
  }
  .shop-target-sub {
    margin: 0;
    color: var(--hs-muted);
    font-size: 0.66rem;
  }
  .shop-target-ticket {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    justify-self: start;
    padding: 0.15rem 0.4rem;
    border: 1px solid var(--hs-line);
    border-radius: 999px;
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.56rem;
    font-weight: 700;
  }
  .shop-target-portrait {
    position: relative;
    display: grid;
    place-items: center;
    min-height: 8rem;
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
    width: 6.5rem;
    height: 8rem;
  }
  .shop-target-team {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    color: var(--hs-muted);
    font-size: 0.66rem;
  }
  .shop-target-tags {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem;
  }
  .shop-target-facts {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.3rem;
    margin: 0;
  }
  .shop-target-facts > div {
    display: grid;
    gap: 0.06rem;
    padding: 0.3rem 0.35rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: var(--hs-radius-sm);
    background: rgb(243 241 235 / 0.03);
  }
  .shop-target-facts dt {
    color: var(--hs-dim);
    font-size: 0.54rem;
    font-weight: 700;
    text-transform: uppercase;
  }
  .shop-target-facts dd {
    margin: 0;
    color: var(--hs-ink);
    font-family: var(--hs-font-mono);
    font-size: 0.64rem;
  }
  .shop-target-pick-hero {
    display: grid;
    justify-items: center;
    gap: 0.2rem;
    padding: 0.8rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: var(--hs-radius-sm);
    background: rgb(243 241 235 / 0.03);
  }
  .shop-target-pick-year {
    color: var(--hs-gold-bright);
    font-family: var(--hs-font-display);
    font-size: 1.9rem;
    font-weight: 800;
    line-height: 1;
  }
  .shop-target-pick-round {
    color: var(--hs-muted);
    font-size: 0.64rem;
  }
  .shop-target-action {
    display: grid;
    gap: 0.3rem;
  }
  :global(.shop-target-submit) {
    width: 100%;
  }
  .shop-target-note {
    margin: 0;
    color: var(--hs-muted);
    font-size: 0.6rem;
    line-height: 1.4;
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
  @media (max-width: 760px) {
    .shop-picker {
      grid-template-columns: minmax(0, 1fr);
    }
    .shop-player-grid {
      grid-template-columns: minmax(0, 1fr);
    }
  }
</style>
