<script lang="ts">
  import type { ProspectPortraitDescriptor, UniverseAwardWinner } from '@hoop-rush/data-contracts';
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
    descriptor = undefined,
  }: {
    award: UniverseAwardWinner;
    seasonKey: string;
    subtitle?: string | null;
    userHighlight?: boolean;
    index?: number;
    portraitClass?: string;
    /** Dealt deck portrait when the winner is a generated player. */
    descriptor?: ProspectPortraitDescriptor | undefined;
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
      <PlayerPortrait playerId={award.playerId ?? ''} displayName={award.displayName ?? 'Player'} {descriptor} variant="circle" />
    </div>
    <div class="min-w-0">
      <p class="m-0 truncate font-display text-base leading-tight font-extrabold uppercase">
        {award.displayName ?? '—'}
      </p>
      <p class="m-0 font-mono hs-type-label text-[var(--hs-muted)]">
        {award.statLine}
      </p>
    </div>
  </div>
</AwardCard>
