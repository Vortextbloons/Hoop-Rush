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
  import HotSeatOverallRing from './HotSeatOverallRing.svelte';
  import HotSeatPortrait from './HotSeatPortrait.svelte';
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
                    <HotSeatPortrait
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
                    <HotSeatOverallRing overall={ovr} size="sm" />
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
              <HotSeatPortrait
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
    gap: 0.9rem;
    min-width: 0;
  }

  .shop-toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.6rem;
    min-width: 0;
  }

  .shop-toolbar :global(.ui-filter-bar) {
    flex: 1 1 22rem;
    min-width: 0;
  }

  .shop-workspace {
    display: grid;
    gap: 0.9rem;
    min-width: 0;
    align-items: start;
  }

  .shop-browser {
    display: grid;
    gap: 0.6rem;
    min-width: 0;
    min-height: 12rem;
    padding: 0.7rem;
    border: 1px solid var(--hs-line-soft, rgb(243 241 235 / 0.065));
    border-radius: 0.5rem;
    background: linear-gradient(180deg, rgb(19 23 30 / 0.82), rgb(9 12 16 / 0.68));
  }

  .shop-card-scroll {
    max-height: 28rem;
    padding-right: 0.15rem;
    overflow-y: auto;
    overscroll-behavior: contain;
    scrollbar-color: color-mix(in oklab, var(--trade-gold, #ffda46) 34%, #374151) transparent;
    scrollbar-width: thin;
  }

  .shop-player-grid,
  .shop-pick-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(14.5rem, 1fr));
    gap: 0.5rem;
    align-content: start;
  }

  .shop-browser-note {
    margin: 0;
    padding: 1rem 0.75rem;
    border: 1px dashed var(--hs-line, rgb(243 241 235 / 0.11));
    border-radius: 0.35rem;
    color: var(--hs-muted, #a8b0be);
    font-size: 0.74rem;
    line-height: 1.4;
  }

  .shop-browser-empty {
    display: grid;
    justify-items: center;
    gap: 0.35rem;
    padding: 1.6rem 1rem;
    border: 1px dashed var(--hs-line, rgb(243 241 235 / 0.11));
    border-radius: 0.35rem;
    color: var(--hs-muted, #a8b0be);
    font-size: 0.73rem;
    text-align: center;
  }

  .shop-browser-empty strong {
    color: var(--hs-ink, #f3f1eb);
    font-family: var(--hs-font-display, 'Barlow Condensed', system-ui, sans-serif);
    font-size: 1.2rem;
    font-weight: 800;
    letter-spacing: 0.01em;
    text-transform: uppercase;
  }

  .shop-player-card,
  .shop-pick-card {
    position: relative;
    display: flex;
    align-items: center;
    gap: 0.62rem;
    width: 100%;
    min-width: 0;
    min-height: 4.5rem;
    padding: 0.55rem 0.62rem;
    border: 1px solid var(--hs-line, rgb(243 241 235 / 0.11));
    border-radius: 0.42rem;
    background: linear-gradient(180deg, rgb(18 23 31 / 0.88) 0%, rgb(9 12 16 / 0.76) 100%);
    color: var(--hs-ink, #f3f1eb);
    font: inherit;
    text-align: left;
    cursor: pointer;
    outline: none;
    transition:
      border-color 140ms ease,
      background-color 140ms ease,
      box-shadow 140ms ease;
  }

  .shop-player-card:hover,
  .shop-pick-card:hover {
    border-color: color-mix(in oklab, var(--trade-gold, #ffda46) 56%, var(--hs-line, #ffffff));
    background: linear-gradient(180deg, rgb(31 31 26 / 0.92) 0%, rgb(15 15 12 / 0.84) 100%);
  }

  .shop-player-card:focus-visible,
  .shop-pick-card:focus-visible {
    outline: 2px solid var(--trade-gold, #ffda46);
    outline-offset: 2px;
  }

  .shop-player-card[data-selected='true'],
  .shop-pick-card[data-selected='true'] {
    border-color: var(--trade-gold, #ffda46);
    background:
      radial-gradient(
        110% 130% at 0% 0%,
        color-mix(in oklab, var(--team-primary, var(--hs-rim)) 30%, transparent) 0%,
        transparent 68%
      ),
      linear-gradient(180deg, rgb(255 218 70 / 0.16) 0%, rgb(17 16 11 / 0.9) 100%);
    box-shadow:
      inset 0 0 0 1px rgb(255 218 70 / 0.32),
      0 10px 22px -16px rgb(255 218 70 / 0.6);
  }

  .shop-card-avatar {
    position: relative;
    display: grid;
    flex: none;
    place-items: center;
    width: 3.25rem;
    height: 3.25rem;
    overflow: visible;
    border: 1px solid rgb(243 241 235 / 0.16);
    border-radius: 999px;
    background: radial-gradient(circle at 38% 26%, #303a4c 0%, #10141c 86%);
    box-shadow: 0 8px 18px -10px rgb(0 0 0 / 0.9);
  }

  .shop-card-avatar :global(.hs-portrait) {
    overflow: hidden;
    border-radius: 999px;
  }

  .shop-card-avatar-pick {
    border-radius: 0.4rem;
    border-style: dashed;
    border-color: rgb(255 218 70 / 0.42);
    background: linear-gradient(180deg, rgb(255 218 70 / 0.12), rgb(18 16 10 / 0.86));
    color: var(--trade-gold, #ffda46);
  }

  .shop-player-card[data-selected='true'] .shop-card-avatar,
  .shop-pick-card[data-selected='true'] .shop-card-avatar {
    border-color: var(--trade-gold, #ffda46);
    box-shadow:
      0 0 0 2px rgb(255 218 70 / 0.22),
      0 8px 18px -10px rgb(0 0 0 / 0.9);
  }

  .shop-card-check {
    position: absolute;
    right: -0.18rem;
    bottom: -0.18rem;
    display: grid;
    place-items: center;
    width: 1.15rem;
    height: 1.15rem;
    border: 2px solid #0b0d12;
    border-radius: 999px;
    background: var(--trade-gold, #ffda46);
    color: var(--trade-gold-ink, #090b0f);
  }

  .shop-card-body {
    display: grid;
    flex: 1 1 auto;
    gap: 0.14rem;
    min-width: 0;
  }

  .shop-card-name {
    overflow: hidden;
    color: var(--hs-ink, #f3f1eb);
    font-size: 0.82rem;
    font-weight: 700;
    line-height: 1.16;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .shop-player-card[data-selected='true'] .shop-card-name,
  .shop-pick-card[data-selected='true'] .shop-card-name {
    color: #ffec9e;
  }

  .shop-card-meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.1rem 0.32rem;
    overflow: hidden;
    color: var(--hs-muted, #a8b0be);
    font-size: 0.65rem;
    line-height: 1.25;
    text-overflow: ellipsis;
  }

  .shop-card-pos {
    display: inline-flex;
    align-items: center;
    padding: 0.06rem 0.3rem;
    border: 1px solid rgb(243 241 235 / 0.14);
    border-radius: 0.2rem;
    background: rgb(243 241 235 / 0.055);
    color: #d7dde8;
    font-size: 0.58rem;
    font-weight: 700;
    line-height: 1.2;
  }

  .shop-card-money {
    overflow: hidden;
    color: var(--hs-ink, #f3f1eb);
    font-family: var(--hs-font-body, 'Inter', system-ui, sans-serif);
    font-size: 0.68rem;
    font-variant-numeric: tabular-nums;
    font-weight: 600;
    line-height: 1.2;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .shop-card-side {
    display: grid;
    flex: none;
    place-items: center;
  }

  .shop-pick-side {
    display: grid;
    flex: none;
    justify-items: end;
    gap: 0.05rem;
    font-family: var(--hs-font-display, 'Barlow Condensed', system-ui, sans-serif);
    line-height: 0.9;
  }

  .shop-pick-side strong {
    color: var(--hs-ink, #f3f1eb);
    font-size: 1.15rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
  }

  .shop-pick-side span {
    color: var(--trade-gold, #ffda46);
    font-family: var(--hs-font-body, 'Inter', system-ui, sans-serif);
    font-size: 0.56rem;
    font-weight: 700;
    letter-spacing: 0.04em;
  }

  .shop-target-aside {
    min-width: 0;
  }

  .shop-target-card {
    position: relative;
    display: grid;
    gap: 0.75rem;
    min-width: 0;
    padding: 0.9rem 0.95rem 0.95rem;
    overflow: hidden;
    border: 1px solid color-mix(in oklab, var(--team-primary) 38%, var(--hs-line, #ffffff));
    border-radius: 0.55rem;
    background:
      radial-gradient(
        90% 75% at 92% 0%,
        color-mix(in oklab, var(--team-primary) 26%, transparent) 0%,
        transparent 64%
      ),
      linear-gradient(158deg, #171c26 0%, #0c0f15 62%, #080a0e 100%);
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.08),
      0 22px 44px -30px rgb(0 0 0 / 0.92);
    isolation: isolate;
  }

  .shop-target-card-pick {
    border-color: color-mix(in oklab, var(--trade-gold, #ffda46) 34%, var(--hs-line, #ffffff));
  }

  .shop-target-watermark {
    position: absolute;
    right: -0.1rem;
    bottom: -1.6rem;
    z-index: -1;
    color: rgb(255 255 255 / 0.045);
    font-family: var(--hs-font-display, 'Barlow Condensed', system-ui, sans-serif);
    font-size: 9rem;
    font-weight: 800;
    letter-spacing: -0.04em;
    line-height: 0.8;
    user-select: none;
    pointer-events: none;
  }

  .shop-target-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.65rem;
    min-width: 0;
  }

  .shop-target-name {
    margin: 0.2rem 0 0;
    color: var(--hs-ink, #f3f1eb);
    font-family: var(--hs-font-display, 'Barlow Condensed', system-ui, sans-serif);
    font-size: clamp(1.55rem, 2.2vw, 1.95rem);
    font-weight: 800;
    line-height: 0.9;
    letter-spacing: -0.005em;
    text-transform: uppercase;
    overflow-wrap: anywhere;
  }

  .shop-target-sub {
    margin: 0.28rem 0 0;
    color: var(--hs-muted, #a8b0be);
    font-size: 0.7rem;
    font-variant-numeric: tabular-nums;
    line-height: 1.25;
  }

  .shop-target-ticket {
    display: grid;
    flex: none;
    place-items: center;
    width: 3.25rem;
    height: 3.25rem;
    border: 1px dashed color-mix(in oklab, var(--trade-gold, #ffda46) 58%, transparent);
    border-radius: 0.45rem;
    background: linear-gradient(135deg, rgb(255 218 70 / 0.14), rgb(10 13 18 / 0.5));
    color: var(--trade-gold, #ffda46);
  }

  .shop-target-portrait {
    position: relative;
    display: grid;
    align-content: end;
    justify-items: center;
    min-height: 11.5rem;
    padding: 0.3rem 0.4rem 0.4rem;
    overflow: hidden;
    border: 1px solid color-mix(in oklab, var(--team-primary) 28%, var(--hs-line, #ffffff));
    border-radius: 0.5rem;
    background:
      radial-gradient(
        76% 62% at 50% 22%,
        color-mix(in oklab, var(--team-primary) 42%, #2a3344) 0%,
        transparent 74%
      ),
      linear-gradient(180deg, #1b2230 0%, #0b0e14 100%);
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.09);
  }

  .shop-target-portrait::before {
    content: '';
    position: absolute;
    top: 0.55rem;
    left: 50%;
    width: 5.4rem;
    height: 5.4rem;
    border: 1px solid rgb(255 255 255 / 0.1);
    border-radius: 999px;
    transform: translateX(-50%);
    box-shadow: 0 0 0 0.55rem rgb(255 255 255 / 0.035);
    pointer-events: none;
  }

  .shop-target-portrait-inner {
    position: relative;
    z-index: 1;
    width: 8.4rem;
    height: 10.8rem;
  }

  .shop-target-team {
    position: absolute;
    bottom: 0.45rem;
    left: 0.5rem;
    z-index: 2;
    padding: 0.14rem 0.4rem;
    border: 1px solid rgb(243 241 235 / 0.2);
    border-radius: 0.22rem;
    background: rgb(8 10 14 / 0.72);
    color: var(--hs-ink, #f3f1eb);
    font-family: var(--hs-font-display, 'Barlow Condensed', system-ui, sans-serif);
    font-size: 0.78rem;
    font-weight: 800;
    letter-spacing: 0.03em;
    line-height: 1.1;
  }

  .shop-target-tags {
    display: flex;
    flex-wrap: wrap;
    gap: 0.32rem;
  }

  .shop-target-facts {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.35rem;
    margin: 0;
  }

  .shop-target-facts > div {
    display: grid;
    gap: 0.14rem;
    min-width: 0;
    padding: 0.46rem 0.55rem;
    border: 1px solid var(--hs-line-soft, rgb(243 241 235 / 0.065));
    border-radius: 0.35rem;
    background: rgb(8 11 15 / 0.52);
  }

  .shop-target-facts dt {
    color: var(--hs-muted, #a8b0be);
    font-size: 0.58rem;
    font-weight: 700;
    letter-spacing: 0.05em;
    line-height: 1.2;
    text-transform: uppercase;
  }

  .shop-target-facts dd {
    margin: 0;
    overflow: hidden;
    color: var(--hs-ink, #f3f1eb);
    font-family: var(--hs-font-display, 'Barlow Condensed', system-ui, sans-serif);
    font-size: 1.08rem;
    font-variant-numeric: tabular-nums;
    font-weight: 800;
    line-height: 1;
    text-overflow: ellipsis;
    text-transform: capitalize;
    white-space: nowrap;
  }

  .shop-target-pick-hero {
    display: grid;
    align-content: center;
    justify-items: center;
    gap: 0.15rem;
    min-height: 8.75rem;
    padding: 0.9rem;
    border: 1px dashed color-mix(in oklab, var(--trade-gold, #ffda46) 42%, transparent);
    border-radius: 0.5rem;
    background:
      radial-gradient(74% 80% at 50% 20%, rgb(255 218 70 / 0.16), transparent 74%),
      linear-gradient(180deg, #1b202b 0%, #0b0e14 100%);
  }

  .shop-target-pick-year {
    color: #ffec9e;
    font-family: var(--hs-font-display, 'Barlow Condensed', system-ui, sans-serif);
    font-size: 3.6rem;
    font-weight: 800;
    line-height: 0.86;
    letter-spacing: -0.02em;
    font-variant-numeric: tabular-nums;
  }

  .shop-target-pick-round {
    color: var(--hs-muted, #a8b0be);
    font-size: 0.68rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .shop-target-action {
    display: grid;
    gap: 0.45rem;
  }

  :global(.shop-target-submit) {
    width: 100%;
    min-height: 2.8rem;
    font-family: var(--hs-font-display, 'Barlow Condensed', system-ui, sans-serif);
    font-size: 1.08rem;
    font-weight: 800;
    letter-spacing: 0.03em;
    text-transform: uppercase;
  }

  .shop-target-note {
    margin: 0;
    color: var(--hs-muted, #a8b0be);
    font-size: 0.65rem;
    line-height: 1.35;
    text-align: center;
  }

  .shop-target-empty {
    align-content: center;
    justify-items: center;
    gap: 0.4rem;
    min-height: 18rem;
    border-style: dashed;
    border-color: var(--hs-line, rgb(243 241 235 / 0.11));
    color: var(--hs-muted, #a8b0be);
    font-size: 0.75rem;
    text-align: center;
  }

  .shop-target-empty strong {
    color: var(--hs-ink, #f3f1eb);
    font-family: var(--hs-font-display, 'Barlow Condensed', system-ui, sans-serif);
    font-size: 1.35rem;
    text-transform: uppercase;
  }

  .shop-target-empty-icon {
    display: grid;
    place-items: center;
    width: 3rem;
    height: 3rem;
    border: 1px dashed var(--hs-line, rgb(243 241 235 / 0.11));
    border-radius: 999px;
    color: var(--trade-gold, #ffda46);
  }

  @media (min-width: 1024px) {
    .shop-workspace {
      grid-template-columns: minmax(0, 1fr) minmax(18.5rem, 21rem);
      align-items: start;
    }

    .shop-target-aside {
      position: sticky;
      top: calc(var(--ui-header-height, 3.5rem) + 0.75rem);
      align-self: start;
    }
  }

  @media (min-width: 1080px) {
    .shop-target-aside {
      top: calc(var(--ui-header-height-desktop, 4rem) + 7.25rem);
    }
  }

  @media (max-width: 520px) {
    .shop-player-grid,
    .shop-pick-grid {
      grid-template-columns: minmax(0, 1fr);
    }

    .shop-card-scroll {
      max-height: 24rem;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .shop-player-card,
    .shop-pick-card {
      transition: none;
    }
  }

  /* hs-desktop-scale: desktop scale-up (>=1024px) — larger type, airier rows,
     and bigger player wells. Mobile keeps the compact sizes above. */
  @media (min-width: 1024px) {
    .shop-picker {
      gap: 1.098rem;
    }
    .shop-toolbar {
      gap: 0.732rem;
    }
    .shop-workspace {
      gap: 1.098rem;
    }
    .shop-browser {
      gap: 0.732rem;
      padding: 0.854rem;
    }
    .shop-card-scroll {
      padding-right: 0.183rem;
    }
    .shop-player-grid,
    .shop-pick-grid {
      gap: 0.61rem;
    }
    .shop-browser-note {
      padding: 1.22rem 0.915rem;
      font-size: 0.9398rem;
    }
    .shop-browser-empty {
      gap: 0.427rem;
      padding: 1.952rem 1.22rem;
      font-size: 0.9271rem;
    }
    .shop-browser-empty strong {
      font-size: 1.344rem;
    }
    .shop-player-card,
    .shop-pick-card {
      gap: 0.7564rem;
      padding: 0.671rem 0.7564rem;
    }
    .shop-card-avatar {
      width: 4.03rem;
      height: 4.03rem;
    }
    .shop-card-body {
      gap: 0.1708rem;
    }
    .shop-card-name {
      font-size: 1.0004rem;
    }
    .shop-card-meta {
      gap: 0.122rem 0.3904rem;
      font-size: 0.8255rem;
    }
    .shop-card-pos {
      padding: 0.0732rem 0.366rem;
      font-size: 0.7656rem;
    }
    .shop-card-money {
      font-size: 0.8636rem;
    }
    .shop-pick-side {
      gap: 0.061rem;
    }
    .shop-pick-side strong {
      font-size: 1.288rem;
    }
    .shop-pick-side span {
      font-size: 0.7392rem;
    }
    .shop-target-card {
      gap: 0.915rem;
      padding: 1.098rem 1.159rem 1.159rem;
    }
    .shop-target-head {
      gap: 0.793rem;
    }
    .shop-target-sub {
      font-size: 0.889rem;
    }
    .shop-target-ticket {
      width: 4.03rem;
      height: 4.03rem;
    }
    .shop-target-portrait {
      padding: 0.366rem 0.488rem 0.488rem;
    }
    .shop-target-portrait::before {
      width: 6.696rem;
      height: 6.696rem;
    }
    .shop-target-team {
      padding: 0.1708rem 0.488rem;
      font-size: 0.9516rem;
    }
    .shop-target-tags {
      gap: 0.3904rem;
    }
    .shop-target-facts {
      gap: 0.427rem;
    }
    .shop-target-facts > div {
      gap: 0.1708rem;
      padding: 0.5612rem 0.671rem;
    }
    .shop-target-facts dt {
      font-size: 0.7656rem;
    }
    .shop-target-facts dd {
      font-size: 1.2096rem;
    }
    .shop-target-pick-hero {
      gap: 0.183rem;
      padding: 1.098rem;
    }
    .shop-target-pick-round {
      font-size: 0.8636rem;
    }
    .shop-target-action {
      gap: 0.549rem;
    }
    :global(.shop-target-submit) {
      font-size: 1.2096rem;
    }
    .shop-target-note {
      font-size: 0.8255rem;
    }
    .shop-target-empty {
      gap: 0.488rem;
      font-size: 0.915rem;
    }
    .shop-target-empty strong {
      font-size: 1.512rem;
    }
    .shop-target-empty-icon {
      width: 3.72rem;
      height: 3.72rem;
    }
  }
</style>
