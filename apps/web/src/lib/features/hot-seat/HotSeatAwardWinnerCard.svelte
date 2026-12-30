<script lang="ts">
  import type { HotSeatAwardWinner } from '@hoop-rush/data-contracts';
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
  }: {
    award: HotSeatAwardWinner;
    seasonKey: string;
    subtitle?: string | null;
    userHighlight?: boolean;
    index?: number;
    portraitClass?: string;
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
      <PlayerPortrait
        playerId={award.playerId ?? ''}
        displayName={award.displayName ?? 'Player'}
        variant="circle"
      />
    </div>
    <div class="min-w-0">
      <p class="m-0 truncate font-display text-base leading-tight font-extrabold uppercase">
        {award.displayName ?? '—'}
      </p>
      <p class="m-0 font-mono text-[0.6875rem] text-[var(--hs-muted)]">
        {award.statLine}
      </p>
    </div>
  </div>
</AwardCard>
