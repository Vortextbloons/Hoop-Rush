<script lang="ts">
  import { appearanceWithTeamJersey } from './universe-presentation.js';
  import type { UniversePlayer, UniversePlayerHealth } from '@hoop-rush/data-contracts';
  import { ArrowLeftRight, IdCard } from '@lucide/svelte';
  import IconButton from '#lib/components/ui/IconButton.svelte';
  import RosterList from '#lib/components/basketball/RosterList.svelte';
  import type { RosterListBadge, RosterListRow } from '#lib/ui/player-view.js';
  import { formatPositions } from '#lib/player-positions.js';
  import { rosterSlotLabelOf, tenDayGamesRemainingOf } from './universe-roster-presenter.js';
  import type { UniversePlayerFlavor } from './universe-flavor.js';

  interface RosterProjectionInfo {
    readonly starter: boolean;
    readonly projectedMinutes: number;
  }

  let {
    players,
    flavorByPlayerId = undefined,
    projectionByPlayerId,
    healthPlayers = {},
    completedRegularSlots = 0,
    selectedPlayerId,
    shopEnabled,
    shopLockReason = null,
    metaPreset = 'overview',
    productionByPlayerId = undefined,
    salaryLabelByPlayerId = undefined,
    onSelect,
    onOpenProfile,
    onShop,
  }: {
    players: readonly UniversePlayer[];
    flavorByPlayerId?: ReadonlyMap<string, UniversePlayerFlavor>;
    projectionByPlayerId: ReadonlyMap<string, RosterProjectionInfo>;
    healthPlayers?: Readonly<Record<string, UniversePlayerHealth>>;
    completedRegularSlots?: number;
    selectedPlayerId: string | null;
    shopEnabled: boolean;
    shopLockReason?: string | null;
    /** Which facts the meta line emphasizes; the spotlight carries the rest. */
    metaPreset?: 'overview' | 'production' | 'contracts' | 'development' | 'health';
    productionByPlayerId?: ReadonlyMap<
      string,
      { readonly pointsPerGame: number; readonly reboundsPerGame: number; readonly assistsPerGame: number }
    >;
    salaryLabelByPlayerId?: ReadonlyMap<string, string>;
    onSelect: (playerId: string) => void;
    onOpenProfile: (playerId: string) => void;
    onShop: (playerId: string) => void;
  } = $props();

  const rows = $derived.by((): RosterListRow[] =>
    players.map((player) => {
      const info = projectionByPlayerId.get(player.playerId);
      const health = healthPlayers[player.playerId];
      const injured = (health?.injuryGamesRemaining ?? 0) > 0;
      const slot = rosterSlotLabelOf(player);
      const badges: RosterListBadge[] = [];
      if (info?.starter) badges.push({ label: 'Starter', kind: 'starter' });
      if (injured) {
        badges.push({
          label: health?.injurySeverity === 'season-ending' ? 'Season-ending' : `Out ${health?.injuryGamesRemaining ?? 0}G`,
          kind: 'out',
        });
      }
      if ((health?.returnGamesRemaining ?? 0) > 0) {
        badges.push({ label: `Return ${health?.minutesLimit ?? 0}m`, kind: 'return' });
      }
      if (slot === 'Two-Way') {
        badges.push({ label: 'Two-Way', kind: 'slot' });
      } else if (slot === '10-Day') {
        const remaining = tenDayGamesRemainingOf(player, completedRegularSlots);
        badges.push({ label: `10-Day${remaining !== null ? ` · ${remaining}G left` : ''}`, kind: 'slot' });
      }
      const flavor = flavorByPlayerId?.get(player.playerId) ?? null;
      if (flavor?.moodTell !== null && flavor?.moodTell !== undefined) {
        badges.push({ label: flavor.moodTell, kind: 'warn' });
      }
      // The meta line follows the chosen column preset. Contract tags stay
      // ahead of flavor text in Overview: on narrow rows the meta line
      // truncates, and option/Bird rights are the decision-relevant part.
      const production = productionByPlayerId?.get(player.playerId) ?? null;
      const potentialGap = Math.round(player.potentialOverall) - Math.round(player.summaryRatings.overallRating);
      const metaParts =
        metaPreset === 'production'
          ? [
              production !== null
                ? `${production.pointsPerGame.toFixed(1)} PTS · ${production.reboundsPerGame.toFixed(1)} REB · ${production.assistsPerGame.toFixed(1)} AST`
                : 'No games played yet',
              formatPositions(player.positions.playable),
            ]
          : metaPreset === 'contracts'
            ? [
                salaryLabelByPlayerId?.get(player.playerId) ?? '—',
                `${player.contract.yearsRemaining} yr${player.contract.yearsRemaining === 1 ? '' : 's'}`,
                ...(player.contract.optionType !== 'none' ? [player.contract.optionType === 'team' ? 'Team option' : 'Player option'] : []),
                ...(player.contract.birdRights ? ['Bird rights'] : []),
              ]
            : metaPreset === 'development'
              ? [
                  flavor?.developmentTell ?? (potentialGap > 0 ? `+${potentialGap} to potential` : 'At ceiling'),
                  `POT ${Math.round(player.potentialOverall)}`,
                  ...(flavor?.topTrait != null ? [flavor.topTrait] : []),
                ]
              : metaPreset === 'health'
                ? [
                    injured
                      ? `${health?.injuryLabel ?? 'Injured'} · out ~${health?.injuryGamesRemaining ?? 0}G`
                      : `Healthy · ${Math.round(player.durability.rating)} durability`,
                    ...(health !== null && health !== undefined && health.fatigue >= 70 ? [`Fatigue ${Math.round(health.fatigue)}`] : []),
                  ]
                : [
                    `${formatPositions(player.positions.playable)} · Age ${player.age}`,
                    ...(player.contract.optionType !== 'none' ? [player.contract.optionType === 'team' ? 'TO' : 'PO'] : []),
                    ...(player.contract.birdRights ? ['Bird'] : []),
                    ...(flavor !== null ? [flavor.archetype] : []),
                    ...(flavor?.topTrait != null ? [flavor.topTrait] : []),
                    ...(flavor?.developmentTell != null && flavor.topTrait === null ? [flavor.developmentTell] : []),
                  ];
      return {
        id: player.playerId,
        name: player.displayName,
        portraitId: player.playerId,
        appearance: appearanceWithTeamJersey(player),
        meta: metaParts.join(' · '),
        overall: Math.round(player.summaryRatings.overallRating),
        minutes: info?.projectedMinutes ?? 0,
        injured,
        badges,
      };
    }),
  );
</script>

<RosterList {rows} selectedId={selectedPlayerId} {onSelect} ariaLabel="Team roster">
  {#snippet actions(row)}
    <IconButton label={`View profile for ${row.name}`} size="sm" class="roster-row-action" onclick={() => onOpenProfile(row.id)}>
      <IdCard size={15} aria-hidden="true" />
    </IconButton>
    <IconButton
      label={shopEnabled ? `Shop ${row.name} in Trade Room` : `Shop ${row.name} disabled: ${shopLockReason ?? 'shopping unavailable'}`}
      size="sm"
      class="roster-row-action"
      disabled={!shopEnabled}
      title={shopLockReason ?? `Shop ${row.name} in Trade Room`}
      onclick={() => onShop(row.id)}
    >
      <ArrowLeftRight size={15} aria-hidden="true" />
    </IconButton>
  {/snippet}
</RosterList>

<style>
  /* Phone rows: the shared row spends ~125px on the OVR ring, minutes,
     and two horizontal 38px icon buttons, squeezing the name/meta column
     to ~112px — the meta line (positions · age · archetype · trait ·
     option · Bird rights) truncated before it reached the contract tags.
     On phones: smaller avatar/ring, meta wraps to two lines, and the
     row actions stack vertically at a full 44px touch target, giving
     the text column its width back. */
  @media (max-width: 639px) {
    :global(.hs-root .roster-list .roster-rows) {
      gap: 0.3rem;
      padding: 0.3rem;
    }
    :global(.hs-root .roster-list .roster-row) {
      gap: 0.45rem;
      min-height: 3.75rem;
      padding: 0.45rem 0.4rem;
    }
    :global(.hs-root .roster-list .roster-avatar) {
      width: 2.25rem;
      height: 2.25rem;
    }
    :global(.hs-root .roster-list .roster-ovr .ui-rating-ring[data-size='sm']) {
      width: 2.15rem;
      height: 2.15rem;
    }
    :global(.hs-root .roster-list .roster-identity) {
      gap: 0.5rem;
    }
    :global(.hs-root .roster-list .roster-min) {
      min-width: 2.2rem;
      font-size: 0.95rem;
    }
    /* Let long names wrap beside their badges instead of ellipsising
       mid-name; the name line already wraps, badges hold their size. */
    :global(.hs-root .roster-list .roster-name) {
      overflow: visible;
      white-space: normal;
      text-overflow: clip;
    }
    :global(.hs-root .roster-list .roster-badge) {
      flex: none;
    }
    :global(.hs-root .roster-list .roster-meta) {
      display: -webkit-box;
      overflow: hidden;
      white-space: normal;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 2;
      line-clamp: 2;
      text-overflow: ellipsis;
    }
    :global(.hs-root .roster-list .roster-badge) {
      font-size: 0.66rem;
    }
    :global(.hs-root .roster-list .roster-row-actions) {
      flex-direction: column;
      flex: none;
      align-self: stretch;
      justify-content: center;
      gap: 0.2rem;
      padding: 0.2rem 0.3rem 0.2rem 0;
    }
    :global(.hs-root .roster-list .roster-row-action.ui-icon-btn) {
      width: 2.75rem;
      height: 2.75rem;
      min-width: 2.75rem;
      min-height: 2.75rem;
    }
  }
</style>
