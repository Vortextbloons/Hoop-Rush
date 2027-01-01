<script lang="ts">
  import { appearanceWithTeamJersey } from './universe-presentation.js';
  import {
    UNIVERSE_MAX_PLAYER_MINUTES,
    UNIVERSE_MINUTE_TOTAL,
    type UniversePlayer,
    type UniverseTeamHealth,
  } from '@hoop-rush/data-contracts';
  import MinutesBoard from '#lib/components/basketball/MinutesBoard.svelte';
  import type { MinutesBoardBadge, MinutesBoardGroup, MinutesBoardRow } from '#lib/ui/player-view.js';
  import { formatPositions } from '#lib/player-positions.js';
  import { minuteGapMessage } from './universe-rotation-draft.js';

  const SLOT_LABELS = ['PG', 'SG', 'SF', 'PF', 'C'] as const;

  let {
    roster,
    startingFive,
    minuteTargets,
    savedMinuteTargets = null,
    lockedIds,
    injuredIds,
    health = null,
    developmentPlayerId = null,
    disabled = false,
    promiseBadges = null,
    onMinutes,
    onToggleLock,
    onAutoBalance = null,
  }: {
    roster: readonly UniversePlayer[];
    startingFive: readonly string[];
    minuteTargets: Readonly<Record<string, number>>;
    savedMinuteTargets?: Readonly<Record<string, number>> | null;
    lockedIds: readonly string[];
    injuredIds: ReadonlySet<string>;
    health?: UniverseTeamHealth | null;
    developmentPlayerId?: string | null;
    disabled?: boolean;
    /** Role-promise status per player (label + badge kind), from the promise tracker. */
    promiseBadges?: ReadonlyMap<string, { readonly label: string; readonly kind: 'warn' | 'accent' | 'muted' }> | null;
    onMinutes: (playerId: string, minutes: number) => void;
    onToggleLock: (playerId: string) => void;
    onAutoBalance?: (() => void) | null;
  } = $props();

  const lockedSet = $derived(new Set(lockedIds));
  const playerById = $derived(new Map<string, UniversePlayer>(roster.map((player) => [player.playerId, player])));
  const totalMinutes = $derived(roster.reduce((sum, player) => sum + (minuteTargets[player.playerId] ?? 0), 0));
  const gapMessage = $derived(minuteGapMessage(UNIVERSE_MINUTE_TOTAL - totalMinutes));

  function toRow(player: UniversePlayer, slotIndex: number | null): MinutesBoardRow {
    const minutes = minuteTargets[player.playerId] ?? 0;
    const isStarter = slotIndex !== null;
    const saved = savedMinuteTargets?.[player.playerId];
    const delta = saved !== undefined ? minutes - saved : null;
    const entry = health?.players[player.playerId];
    const hasLimit =
      entry !== undefined && (entry.returnGamesRemaining ?? 0) > 0 && entry.minutesLimit !== null && entry.minutesLimit !== undefined;
    const limitMinutes = hasLimit ? entry.minutesLimit : null;
    const badges: MinutesBoardBadge[] = [];
    if (isStarter && minutes < 1) {
      badges.push({ label: '1+m', kind: 'warn' });
    }
    if (developmentPlayerId === player.playerId) {
      badges.push({ label: 'Dev', kind: 'accent' });
    }
    if (hasLimit && minutes <= (limitMinutes ?? 48)) {
      badges.push({ label: `Cap ${String(limitMinutes)}m`, kind: 'muted' });
    }
    const promiseBadge = promiseBadges?.get(player.playerId);
    if (promiseBadge !== undefined) {
      badges.push({ label: promiseBadge.label, kind: promiseBadge.kind });
    }
    return {
      id: player.playerId,
      name: player.displayName,
      portraitId: player.playerId,
      appearance: appearanceWithTeamJersey(player),
      meta: formatPositions(player.positions.playable),
      slotLabel: isStarter ? (SLOT_LABELS[slotIndex] ?? 'S') : undefined,
      overall: Math.round(player.summaryRatings.overallRating),
      minutes,
      delta,
      limitMinutes,
      fatigue: entry?.fatigue ?? null,
      isStarter,
      injured: injuredIds.has(player.playerId),
      locked: lockedSet.has(player.playerId),
      badges: badges.length > 0 ? badges : undefined,
    };
  }

  const groups = $derived.by((): MinutesBoardGroup[] => {
    const starterRows = startingFive
      .map((playerId, index) => {
        const player = playerById.get(playerId);
        return player === undefined ? null : { player, index };
      })
      .filter((entry): entry is { player: UniversePlayer; index: number } => entry !== null);
    // Stable order (best player first) — sorting by live minutes reordered
    // rows underneath the pointer while a reserve was being dragged.
    const reserveRows = roster
      .filter((player) => !startingFive.includes(player.playerId))
      .sort(
        (left, right) =>
          right.summaryRatings.overallRating - left.summaryRatings.overallRating || left.displayName.localeCompare(right.displayName),
      );
    return [
      { key: 'starters', label: 'Starters', rows: starterRows.map(({ player, index }) => toRow(player, index)) },
      { key: 'reserves', label: 'Bench', rows: reserveRows.map((player) => toRow(player, null)) },
    ];
  });
</script>

<MinutesBoard
  {groups}
  budgetTotal={UNIVERSE_MINUTE_TOTAL}
  maxPerPlayer={UNIVERSE_MAX_PLAYER_MINUTES}
  message={gapMessage}
  {disabled}
  {onMinutes}
  {onToggleLock}
  {onAutoBalance}
  note="Drag any bar or hold − / + · Untouched players auto-balance around your changes · Lock players to protect their minutes"
/>
