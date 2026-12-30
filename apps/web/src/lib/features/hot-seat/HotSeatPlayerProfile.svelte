<script lang="ts">
  import type { HotSeatPlayer, HotSeatState } from '@hoop-rush/data-contracts';
  import PlayerHero from '#lib/components/basketball/PlayerHero.svelte';
  import { keyAttributesForRatings } from '#lib/components/basketball/player-hero.ts';
  import { formatPositions } from '#lib/player-positions.js';
  import { perGameOf, seasonLineOf } from './hot-seat-league.ts';
  import {
    playerProfileStatsOf,
    playerProfileTagsOf,
    playerProfileVitalsOf,
  } from './hot-seat-player-profile.ts';

  let {
    run,
    player,
    patienceValue = null,
    starter = null,
    tierLabel = null,
    tierHighlight = false,
  }: {
    run: HotSeatState;
    player: HotSeatPlayer;
    /** Live patience-board value when known; falls back to the player's own read on your team. */
    patienceValue?: number | null;
    starter?: boolean | null;
    tierLabel?: string | null;
    tierHighlight?: boolean;
  } = $props();

  const scenarioId = $derived(run.header.scenarioId);
  const isUserPlayer = $derived(player.teamId === run.userTeamId);
  const resolvedPatience = $derived(isUserPlayer ? (patienceValue ?? player.starPatience) : null);
  const injuryGamesRemaining = $derived(
    run.season.health[player.teamId]?.players[player.playerId]?.injuryGamesRemaining ?? 0,
  );
  const perGame = $derived(perGameOf(seasonLineOf(run.season.playerStats, player.playerId)));
  const resolvedTierLabel = $derived(
    tierLabel ?? (starter === null ? null : starter ? 'Starter' : 'Reserve'),
  );
  const resolvedTierHighlight = $derived(tierHighlight || starter === true);
</script>

<PlayerHero
  player={{ playerId: player.playerId, displayName: player.displayName }}
  overall={Math.round(player.summaryRatings.overallRating)}
  kicker={formatPositions(player.positions.playable)}
  tags={playerProfileTagsOf(player, { starter, injuryGamesRemaining })}
  vitals={playerProfileVitalsOf(player)}
  tierLabel={resolvedTierLabel}
  tierHighlight={resolvedTierHighlight}
  attributes={keyAttributesForRatings(player.detailedRatings)}
  stats={playerProfileStatsOf(player, {
    scenarioId,
    perGame,
    patience: resolvedPatience,
  })}
  legacyMask={false}
/>
