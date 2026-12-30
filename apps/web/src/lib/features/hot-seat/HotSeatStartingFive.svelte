<script lang="ts">
  import type { HotSeatPlayer, PlayerId } from '@hoop-rush/data-contracts';
  import LineupSlots from '#lib/components/basketball/LineupSlots.svelte';
  import type { LineupSlotPlayer } from '#lib/ui/player-view.js';
  import { formatPositions } from '#lib/player-positions.js';

  let {
    roster,
    startingFive,
    minutes,
    injuredIds,
    disabled = false,
    onSwapSlot,
  }: {
    roster: readonly HotSeatPlayer[];
    startingFive: readonly PlayerId[];
    minutes: Readonly<Record<string, number>>;
    injuredIds: ReadonlySet<string>;
    disabled?: boolean;
    onSwapSlot: (slot: number, playerId: PlayerId) => void;
  } = $props();

  const players = $derived.by((): LineupSlotPlayer[] =>
    roster.map((player) => ({
      id: player.playerId,
      name: player.displayName,
      portraitId: player.playerId,
      portrait: player.portrait,
      overall: Math.round(player.summaryRatings.overallRating),
      positionLabel: formatPositions(player.positions.playable),
      minutes: minutes[player.playerId] ?? 0,
      injured: injuredIds.has(player.playerId),
    })),
  );
</script>

<LineupSlots
  {players}
  {startingFive}
  {disabled}
  onSwapSlot={(slot, playerId) => onSwapSlot(slot, playerId as PlayerId)}
  kicker="Starting five"
  title="Who starts tonight?"
  description="Pick a slot, then tap a player. Starters stay starters even when a reserve plays more minutes."
  emptySlotLabel="Open slot"
  injuredNote="auto-replaced in the game plan"
/>
