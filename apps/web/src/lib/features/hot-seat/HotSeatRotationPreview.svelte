<script lang="ts">
  import type { HotSeatRotationProjection } from '@hoop-rush/data-contracts';
  import RotationPreview from '#lib/components/basketball/RotationPreview.svelte';
  import type { RotationPreviewModel, RotationPreviewRow } from '#lib/ui/player-view.js';

  const SLOT_LABELS = ['PG', 'SG', 'SF', 'PF', 'C'] as const;

  let {
    projection,
  }: {
    projection: HotSeatRotationProjection;
  } = $props();

  const starterSet = $derived(new Set(projection.starters));

  function toRow(
    player: HotSeatRotationProjection['players'][number],
    slotIndex: number | null,
  ): RotationPreviewRow {
    return {
      id: player.playerId,
      name: player.displayName,
      portraitId: player.playerId,
      portrait: player.portrait,
      slotLabel: slotIndex !== null ? (SLOT_LABELS[slotIndex] ?? 'S') : undefined,
      overall: Math.round(player.overall),
      projectedMinutes: player.projectedMinutes,
      injured: player.injured,
      resting: player.resting,
      returnGamesRemaining: player.returnGamesRemaining ?? undefined,
      minutesLimit: player.minutesLimit ?? undefined,
      developmentFocus: player.developmentFocus,
      fatigue: player.fatigue ?? undefined,
    };
  }

  const model = $derived.by((): RotationPreviewModel => {
    const byId = new Map(projection.players.map((player) => [player.playerId, player]));
    const starters = projection.starters
      .map((playerId, index) => {
        const player = byId.get(playerId);
        return player === undefined ? null : { player, index };
      })
      .filter(
        (entry): entry is { player: HotSeatRotationProjection['players'][number]; index: number } =>
          entry !== null,
      )
      .map(({ player, index }) => toRow(player, index));
    const reserves = projection.players
      .filter((player) => !starterSet.has(player.playerId))
      .map((player) => toRow(player, null));
    return {
      starters,
      reserves,
      warnings: [...projection.warnings],
      totalMinutes: projection.minuteTotal,
    };
  });
</script>

<RotationPreview
  {model}
  targetTotal={240}
  kicker="Game plan preview"
  title="What the sim will run"
  description="Uses the same minute and starting-five logic as game simulation. Injured or resting starters are auto-replaced, and returning players respect their minutes limits."
/>
