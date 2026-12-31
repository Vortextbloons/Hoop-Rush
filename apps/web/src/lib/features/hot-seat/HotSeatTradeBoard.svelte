<script lang="ts">
  import type { HotSeatDraftAsset, HotSeatPlayer, HotSeatTeam } from '@hoop-rush/data-contracts';
  import { ArrowLeftRight } from '@lucide/svelte';
  import HotSeatTradeTeamColumn from './HotSeatTradeTeamColumn.svelte';
  import type { HotSeatPlayerFlavor } from './hot-seat-flavor.js';
  import type { TeamRecord } from './hot-seat-trade.js';

  let {
    userTeam,
    partnerTeam,
    seasonKey,
    scenarioId,
    userRoster,
    partnerRoster,
    userAssets,
    partnerAssets,
    userPlayerIds,
    userAssetIds,
    partnerPlayerIds,
    partnerAssetIds,
    userPayrollSim,
    partnerPayrollSim,
    userProjectedPayrollSim,
    partnerProjectedPayrollSim,
    userDeltaSim,
    partnerDeltaSim,
    abbrOf,
    teamRecords = undefined,
    capTierByTeamId = undefined,
    thresholds = undefined,
    statLineByPlayerId = undefined,
    playerValueById = undefined,
    assetValueById = undefined,
    thirdTeam = null,
    thirdRoster = [],
    thirdAssets = [],
    thirdPlayerIds = [],
    thirdAssetIds = [],
    thirdPayrollSim = 0,
    thirdProjectedPayrollSim = 0,
    thirdDeltaSim = 0,
    userPlayerTagsById = undefined,
    flavorByPlayerId = undefined,
    userAssetTagsById = undefined,
    frozenAssetIds = undefined,
    onTogglePlayer,
    onToggleAsset,
    onViewPlayer = null,
  }: {
    userTeam: HotSeatTeam;
    partnerTeam: HotSeatTeam | null;
    seasonKey: string;
    scenarioId: string | undefined;
    userRoster: readonly HotSeatPlayer[];
    partnerRoster: readonly HotSeatPlayer[];
    userAssets: readonly HotSeatDraftAsset[];
    partnerAssets: readonly HotSeatDraftAsset[];
    userPlayerIds: readonly string[];
    userAssetIds: readonly string[];
    partnerPlayerIds: readonly string[];
    partnerAssetIds: readonly string[];
    userPayrollSim: number;
    partnerPayrollSim: number;
    userProjectedPayrollSim: number;
    partnerProjectedPayrollSim: number;
    userDeltaSim: number;
    partnerDeltaSim: number;
    abbrOf: (id: string) => string;
    teamRecords?: ReadonlyMap<string, TeamRecord> | undefined;
    capTierByTeamId?: ReadonlyMap<string, string> | undefined;
    thresholds?:
      | {
          readonly capLineDisplay: number;
          readonly firstApronDisplay: number;
          readonly secondApronDisplay: number;
        }
      | undefined;
    statLineByPlayerId?: ReadonlyMap<string, string> | undefined;
    playerValueById?: ReadonlyMap<string, number> | undefined;
    assetValueById?: ReadonlyMap<string, number> | undefined;
    thirdTeam?: HotSeatTeam | null;
    thirdRoster?: readonly HotSeatPlayer[];
    thirdAssets?: readonly HotSeatDraftAsset[];
    thirdPlayerIds?: readonly string[];
    thirdAssetIds?: readonly string[];
    thirdPayrollSim?: number;
    thirdProjectedPayrollSim?: number;
    thirdDeltaSim?: number;
    userPlayerTagsById?: ReadonlyMap<string, readonly string[]> | undefined;
    flavorByPlayerId?: ReadonlyMap<string, HotSeatPlayerFlavor>;
    userAssetTagsById?: ReadonlyMap<string, readonly string[]> | undefined;
    frozenAssetIds?: ReadonlySet<string> | undefined;
    onTogglePlayer: (side: 'user' | 'partner' | 'third', playerId: string) => void;
    onToggleAsset: (side: 'user' | 'partner' | 'third', assetId: string) => void;
    /** Opens the player profile pop-up from a column's headline portrait. */
    onViewPlayer?: ((player: HotSeatPlayer) => void) | null;
  } = $props();
</script>

<div
  class="trade-board"
  class:trade-board-three={thirdTeam !== null}
  role="group"
  aria-label={thirdTeam === null ? 'Two-sided trade builder' : 'Three-team trade builder'}
>
  <HotSeatTradeTeamColumn
    side="user"
    team={userTeam}
    {seasonKey}
    {scenarioId}
    roster={userRoster}
    assets={userAssets}
    selectedPlayerIds={userPlayerIds}
    selectedAssetIds={userAssetIds}
    currentPayrollSim={userPayrollSim}
    projectedPayrollSim={userProjectedPayrollSim}
    payrollDeltaSim={userDeltaSim}
    {abbrOf}
    teamRecord={teamRecords?.get(userTeam.teamId)}
    capTier={capTierByTeamId?.get(userTeam.teamId) ?? null}
    {thresholds}
    {statLineByPlayerId}
    {playerValueById}
    {assetValueById}
    playerTagsById={userPlayerTagsById}
    {flavorByPlayerId}
    assetTagsById={userAssetTagsById}
    {frozenAssetIds}
    onTogglePlayer={(playerId) => onTogglePlayer('user', playerId)}
    onToggleAsset={(assetId) => onToggleAsset('user', assetId)}
    {onViewPlayer}
  />

  <div class="trade-spine" aria-hidden="true">
    <span class="trade-spine-line"></span>
    <span class="trade-spine-mark"><ArrowLeftRight size={17} strokeWidth={2.4} /></span>
    <span class="trade-spine-line"></span>
  </div>

  {#if partnerTeam !== null}
    <HotSeatTradeTeamColumn
      side="partner"
      team={partnerTeam}
      {seasonKey}
      {scenarioId}
      roster={partnerRoster}
      assets={partnerAssets}
      selectedPlayerIds={partnerPlayerIds}
      selectedAssetIds={partnerAssetIds}
      currentPayrollSim={partnerPayrollSim}
      projectedPayrollSim={partnerProjectedPayrollSim}
      payrollDeltaSim={partnerDeltaSim}
      {abbrOf}
      teamRecord={teamRecords?.get(partnerTeam.teamId)}
      capTier={capTierByTeamId?.get(partnerTeam.teamId) ?? null}
      {thresholds}
      {statLineByPlayerId}
      {playerValueById}
      {assetValueById}
      {flavorByPlayerId}
      {frozenAssetIds}
      onTogglePlayer={(playerId) => onTogglePlayer('partner', playerId)}
      onToggleAsset={(assetId) => onToggleAsset('partner', assetId)}
      {onViewPlayer}
    />
  {:else}
    <div class="trade-board-empty">
      <strong>No trade partner available</strong>
      <span>Open a franchise with at least one rival team to build a deal.</span>
    </div>
  {/if}

  {#if thirdTeam !== null}
    <div class="trade-spine" aria-hidden="true">
      <span class="trade-spine-line"></span>
      <span class="trade-spine-mark"><ArrowLeftRight size={17} strokeWidth={2.4} /></span>
      <span class="trade-spine-line"></span>
    </div>
    <HotSeatTradeTeamColumn
      side="third"
      team={thirdTeam}
      {seasonKey}
      {scenarioId}
      roster={thirdRoster}
      assets={thirdAssets}
      selectedPlayerIds={thirdPlayerIds}
      selectedAssetIds={thirdAssetIds}
      currentPayrollSim={thirdPayrollSim}
      projectedPayrollSim={thirdProjectedPayrollSim}
      payrollDeltaSim={thirdDeltaSim}
      {abbrOf}
      teamRecord={teamRecords?.get(thirdTeam.teamId)}
      capTier={capTierByTeamId?.get(thirdTeam.teamId) ?? null}
      {thresholds}
      {statLineByPlayerId}
      {playerValueById}
      {assetValueById}
      {flavorByPlayerId}
      {frozenAssetIds}
      onTogglePlayer={(playerId) => onTogglePlayer('third', playerId)}
      onToggleAsset={(assetId) => onToggleAsset('third', assetId)}
      {onViewPlayer}
    />
  {/if}
</div>

<style>
  .trade-board {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 0.75rem;
    min-width: 0;
    align-items: stretch;
  }

  .trade-spine {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 0.5rem;
    min-height: 1.5rem;
  }

  .trade-spine-line {
    display: block;
    flex: 1 1 auto;
    height: 1px;
    background: linear-gradient(
      90deg,
      transparent,
      color-mix(in oklab, var(--trade-gold, #ffda46) 38%, transparent),
      transparent
    );
  }

  .trade-spine-mark {
    display: grid;
    flex: none;
    place-items: center;
    width: 2.3rem;
    height: 2.3rem;
    border: 1px solid color-mix(in oklab, var(--trade-gold, #ffda46) 48%, transparent);
    border-radius: 999px;
    background:
      radial-gradient(circle at 35% 28%, rgb(255 218 70 / 0.18), transparent 58%), #11151c;
    color: var(--trade-gold, #ffda46);
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.12),
      0 0 24px -6px rgb(255 218 70 / 0.34);
  }

  .trade-board-empty {
    display: grid;
    align-content: center;
    justify-items: center;
    gap: 0.35rem;
    min-height: 15rem;
    padding: 1rem;
    border: 1px dashed var(--hs-line, rgb(243 241 235 / 0.11));
    border-radius: 0.5rem;
    color: var(--hs-muted, #a8b0be);
    text-align: center;
    font-size: 0.8rem;
  }

  .trade-board-empty strong {
    color: var(--hs-ink, #f3f1eb);
    font-family: var(--hs-font-display, 'Barlow Condensed', system-ui, sans-serif);
    font-size: 1.4rem;
    text-transform: uppercase;
  }

  @media (min-width: 960px) {
    .trade-board {
      grid-template-columns: minmax(0, 1fr) 2.35rem minmax(0, 1fr);
      gap: 0.5rem;
    }

    .trade-spine {
      flex-direction: column;
      min-height: 0;
    }

    .trade-spine-line {
      width: 1px;
      height: auto;
      background: linear-gradient(
        180deg,
        transparent,
        color-mix(in oklab, var(--trade-gold, #ffda46) 42%, transparent),
        transparent
      );
    }
  }

  @media (min-width: 1500px) {
    .trade-board-three {
      grid-template-columns: minmax(0, 1fr) 2.35rem minmax(0, 1fr) 2.35rem minmax(0, 1fr);
    }
  }

  /* hs-desktop-scale: desktop scale-up (>=1024px) — larger type, airier rows,
     and bigger player wells. Mobile keeps the compact sizes above. */
  @media (min-width: 1024px) {
    .trade-board {
      gap: 0.915rem;
    }
    .trade-spine {
      gap: 0.61rem;
    }
    .trade-spine-mark {
      width: 2.852rem;
      height: 2.852rem;
    }
    .trade-board-empty {
      gap: 0.427rem;
      padding: 1.22rem;
      font-size: 0.976rem;
    }
    .trade-board-empty strong {
      font-size: 1.498rem;
    }
  }
</style>
