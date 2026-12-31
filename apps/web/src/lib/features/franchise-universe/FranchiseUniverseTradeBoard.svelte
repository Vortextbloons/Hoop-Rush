<script lang="ts">
  import type {
    UniverseDraftAsset,
    UniversePlayer,
    FranchiseUniverseTeam,
  } from '@hoop-rush/data-contracts';
  import FranchiseUniverseTradeTeamColumn from './FranchiseUniverseTradeTeamColumn.svelte';
  import type { UniversePlayerFlavor } from './universe-flavor.js';
  import type { TeamRecord } from './universe-trade.js';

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
    onSwitchPartner = null,
    onSwitchThird = null,
  }: {
    userTeam: FranchiseUniverseTeam;
    partnerTeam: FranchiseUniverseTeam | null;
    seasonKey: string;
    scenarioId: string | undefined;
    userRoster: readonly UniversePlayer[];
    partnerRoster: readonly UniversePlayer[];
    userAssets: readonly UniverseDraftAsset[];
    partnerAssets: readonly UniverseDraftAsset[];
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
    thirdTeam?: FranchiseUniverseTeam | null;
    thirdRoster?: readonly UniversePlayer[];
    thirdAssets?: readonly UniverseDraftAsset[];
    thirdPlayerIds?: readonly string[];
    thirdAssetIds?: readonly string[];
    thirdPayrollSim?: number;
    thirdProjectedPayrollSim?: number;
    thirdDeltaSim?: number;
    userPlayerTagsById?: ReadonlyMap<string, readonly string[]> | undefined;
    flavorByPlayerId?: ReadonlyMap<string, UniversePlayerFlavor>;
    userAssetTagsById?: ReadonlyMap<string, readonly string[]> | undefined;
    frozenAssetIds?: ReadonlySet<string> | undefined;
    onTogglePlayer: (side: 'user' | 'partner' | 'third', playerId: string) => void;
    onToggleAsset: (side: 'user' | 'partner' | 'third', assetId: string) => void;
    /** Opens the player profile pop-up from a column's headline portrait. */
    onViewPlayer?: ((player: UniversePlayer) => void) | null;
    /** Opens the team-switch pop-up from the partner/third column header. */
    onSwitchPartner?: (() => void) | null;
    onSwitchThird?: (() => void) | null;
  } = $props();
</script>

<div
  class="trade-board"
  class:trade-board-three={thirdTeam !== null}
  role="group"
  aria-label={thirdTeam === null ? 'Two-sided trade builder' : 'Three-team trade builder'}
>
  {#key userTeam.teamId}<FranchiseUniverseTradeTeamColumn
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
    />{/key}

  {#if partnerTeam !== null}
    {#key partnerTeam.teamId}<FranchiseUniverseTradeTeamColumn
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
        onSwitchTeam={onSwitchPartner}
      />{/key}
  {:else}
    <div class="trade-board-empty grid text-center hs-type-ui">
      <strong>No trade partner available</strong>
      <span>Open a franchise with at least one rival team to build a deal.</span>
    </div>
  {/if}

  {#if thirdTeam !== null}
    {#key thirdTeam.teamId}<FranchiseUniverseTradeTeamColumn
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
        onSwitchTeam={onSwitchThird}
      />{/key}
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

  .trade-board-empty {
    align-content: center;
    justify-items: center;
    gap: 0.35rem;
    min-height: 15rem;
    padding: 1rem;
    border: 1px dashed var(--hs-line, rgb(243 241 235 / 0.11));
    border-radius: 0.5rem;
    color: var(--hs-muted, #a8b0be);
  }

  .trade-board-empty strong {
    color: var(--hs-ink, #f3f1eb);
    font-family: var(--hs-font-display, 'Barlow Condensed', system-ui, sans-serif);
    font-size: 1.4rem;
    text-transform: uppercase;
  }

  @media (min-width: 960px) {
    .trade-board {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 0.75rem;
    }
  }

  @media (min-width: 1500px) {
    .trade-board-three {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
  }

  /* hs-desktop-scale: desktop scale-up (>=1024px) — larger type, airier rows,
     and bigger player wells. Mobile keeps the compact sizes above. */
  @media (min-width: 1024px) {
    .trade-board {
      gap: 0.915rem;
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
