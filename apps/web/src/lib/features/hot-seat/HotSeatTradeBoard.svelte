<script lang="ts">
  import type { HotSeatDraftAsset, HotSeatPlayer, HotSeatTeam } from '@hoop-rush/data-contracts';
  import { ArrowLeftRight } from '@lucide/svelte';
  import HotSeatTradeTeamColumn from './HotSeatTradeTeamColumn.svelte';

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
    onTogglePlayer,
    onToggleAsset,
  }: {
    userTeam: HotSeatTeam;
    partnerTeam: HotSeatTeam | null;
    seasonKey: string;
    scenarioId: string;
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
    onTogglePlayer: (side: 'user' | 'partner', playerId: string) => void;
    onToggleAsset: (side: 'user' | 'partner', assetId: string) => void;
  } = $props();
</script>

<div class="trade-board" role="group" aria-label="Two-sided trade builder">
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
    onTogglePlayer={(playerId) => onTogglePlayer('user', playerId)}
    onToggleAsset={(assetId) => onToggleAsset('user', assetId)}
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
      onTogglePlayer={(playerId) => onTogglePlayer('partner', playerId)}
      onToggleAsset={(assetId) => onToggleAsset('partner', assetId)}
    />
  {:else}
    <div class="trade-board-empty">
      <strong>No trade partner available</strong>
      <span>Open a franchise with at least one rival team to build a deal.</span>
    </div>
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
</style>
