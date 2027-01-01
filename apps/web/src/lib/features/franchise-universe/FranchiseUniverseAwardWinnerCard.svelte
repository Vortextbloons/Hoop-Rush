<script lang="ts">
  import type { PlayerAppearanceConfig, UniverseAwardWinner } from '@hoop-rush/data-contracts';
  import AwardCard from '#lib/components/screens/AwardCard.svelte';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';

  /**
   * One decided individual honor: shared AwardCard frame with the winner's
   * portrait, name, and stat line. Used by the Legacy archive season cards
   * and the "Your award winners" honors wall so both render identically.
   */
  let {
    award,
    seasonKey,
    subtitle = null,
    userHighlight = false,
    index = 0,
    portraitClass = 'h-9 w-9',
    appearance = undefined,
    onSelect = undefined,
  }: {
    award: UniverseAwardWinner;
    seasonKey: string;
    subtitle?: string | null;
    userHighlight?: boolean;
    index?: number;
    portraitClass?: string;
    /** Dealt deck portrait when the winner is a generated player. */
    appearance?: PlayerAppearanceConfig | undefined;
    /** Opens the winner's profile (active or retired) when provided. */
    onSelect?: (playerId: string) => void;
  } = $props();
</script>

<AwardCard
  title={award.title}
  subtitle={subtitle ?? award.teamName}
  sealLabel={seasonKey}
  decided={true}
  {userHighlight}
  animated={false}
  {index}
>
  <div class="mt-2 flex items-center gap-2">
    <div class="{portraitClass} shrink-0">
      <PlayerPortrait playerId={award.playerId ?? ''} displayName={award.displayName ?? 'Player'} {appearance} variant="circle" />
    </div>
    <div class="min-w-0">
      {#if onSelect !== undefined && award.playerId !== null}
        <button
          type="button"
          class="hs-award-winner-link m-0 truncate font-display text-base leading-tight font-extrabold uppercase"
          aria-label={`View ${award.displayName ?? 'winner'} profile`}
          onclick={() => onSelect?.(award.playerId as string)}
        >
          {award.displayName ?? '—'}
        </button>
      {:else}
        <p class="m-0 truncate font-display text-base leading-tight font-extrabold uppercase">
          {award.displayName ?? '—'}
        </p>
      {/if}
      <p class="m-0 font-mono hs-type-label text-[var(--hs-muted)]">
        {award.statLine}
      </p>
    </div>
  </div>
</AwardCard>

<style>
  .hs-award-winner-link {
    border: 0;
    background: transparent;
    color: inherit;
    cursor: pointer;
    padding: 0;
    text-align: left;
  }
  .hs-award-winner-link:hover {
    text-decoration: underline;
  }
</style>
