<script lang="ts">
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
          label:
            health?.injurySeverity === 'season-ending'
              ? 'Season-ending'
              : `Out ${health?.injuryGamesRemaining ?? 0}G`,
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
        badges.push({
          label: `10-Day${remaining !== null ? ` · ${remaining}G left` : ''}`,
          kind: 'slot',
        });
      }
      const flavor = flavorByPlayerId?.get(player.playerId) ?? null;
      if (flavor?.moodTell !== null && flavor?.moodTell !== undefined) {
        badges.push({ label: flavor.moodTell, kind: 'warn' });
      }
      const metaParts = [
        `${formatPositions(player.positions.playable)} · Age ${player.age}`,
        ...(flavor !== null ? [flavor.archetype] : []),
        ...(flavor?.topTrait != null ? [flavor.topTrait] : []),
        ...(player.contract.optionType !== 'none'
          ? [player.contract.optionType === 'team' ? 'TO' : 'PO']
          : []),
        ...(player.contract.birdRights ? ['Bird'] : []),
        ...(flavor?.developmentTell != null && flavor.topTrait === null
          ? [flavor.developmentTell]
          : []),
      ];
      return {
        id: player.playerId,
        name: player.displayName,
        portraitId: player.playerId,
        portrait: player.portrait,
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
    <IconButton
      label={`View profile for ${row.name}`}
      size="sm"
      class="roster-row-action"
      onclick={() => onOpenProfile(row.id)}
    >
      <IdCard size={15} aria-hidden="true" />
    </IconButton>
    <IconButton
      label={shopEnabled
        ? `Shop ${row.name} in Trade Room`
        : `Shop ${row.name} disabled: ${shopLockReason ?? 'shopping unavailable'}`}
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
