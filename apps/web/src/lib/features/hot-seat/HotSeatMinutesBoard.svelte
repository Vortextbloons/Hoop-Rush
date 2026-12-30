<script lang="ts">
  import {
    HOT_SEAT_MAX_PLAYER_MINUTES,
    HOT_SEAT_MINUTE_TOTAL,
    type HotSeatPlayer,
  } from '@hoop-rush/data-contracts';
  import MinutesBoard from '#lib/components/basketball/MinutesBoard.svelte';
  import type { MinutesBoardGroup, MinutesBoardRow } from '#lib/ui/player-view.js';
  import { formatPositions } from '#lib/player-positions.js';
  import { minuteGapMessage } from './hot-seat-rotation-draft.js';

  let {
    roster,
    startingFive,
    minuteTargets,
    lockedIds,
    injuredIds,
    disabled = false,
    onMinutes,
    onToggleLock,
  }: {
    roster: readonly HotSeatPlayer[];
    startingFive: readonly string[];
    minuteTargets: Readonly<Record<string, number>>;
    lockedIds: readonly string[];
    injuredIds: ReadonlySet<string>;
    disabled?: boolean;
    onMinutes: (playerId: string, minutes: number) => void;
    onToggleLock: (playerId: string) => void;
  } = $props();

  const lockedSet = $derived(new Set(lockedIds));
  const playerById = $derived(
    new Map<string, HotSeatPlayer>(roster.map((player) => [player.playerId, player])),
  );
  const totalMinutes = $derived(
    roster.reduce((sum, player) => sum + (minuteTargets[player.playerId] ?? 0), 0),
  );
  const gapMessage = $derived(minuteGapMessage(HOT_SEAT_MINUTE_TOTAL - totalMinutes));

  function toRow(player: HotSeatPlayer): MinutesBoardRow {
    return {
      id: player.playerId,
      name: player.displayName,
      portraitId: player.playerId,
      portrait: player.portrait,
      meta: formatPositions(player.positions.playable),
      overall: Math.round(player.summaryRatings.overallRating),
      minutes: minuteTargets[player.playerId] ?? 0,
      injured: injuredIds.has(player.playerId),
      locked: lockedSet.has(player.playerId),
    };
  }

  const groups = $derived.by((): MinutesBoardGroup[] => {
    const starterRows = startingFive
      .map((playerId) => playerById.get(playerId))
      .filter((player): player is HotSeatPlayer => player !== undefined);
    const reserveRows = roster
      .filter((player) => !startingFive.includes(player.playerId))
      .sort(
        (left, right) =>
          (minuteTargets[right.playerId] ?? 0) - (minuteTargets[left.playerId] ?? 0) ||
          right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
          left.displayName.localeCompare(right.displayName),
      );
    return [
      { key: 'starters', label: 'Starters', rows: starterRows.map(toRow) },
      { key: 'reserves', label: 'Reserves', rows: reserveRows.map(toRow) },
    ];
  });
</script>

<MinutesBoard
  {groups}
  budgetTotal={HOT_SEAT_MINUTE_TOTAL}
  maxPerPlayer={HOT_SEAT_MAX_PLAYER_MINUTES}
  message={gapMessage}
  {disabled}
  {onMinutes}
  {onToggleLock}
  note={`Drag, type, or tap − / + to set minutes (0–${HOT_SEAT_MAX_PLAYER_MINUTES}). Lock a player to protect their minutes when auto-balancing. Starters and reserves both count toward the ${HOT_SEAT_MINUTE_TOTAL}-minute budget.`}
/>
