<script lang="ts">
  import { franchiseAbbreviation, type CapRushSourcePlayer } from '@hoop-rush/data-contracts';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import type { FullCourtArt } from './full-court-art.ts';

  let {
    player,
    art = null,
    logoClass = 'h-3.5 w-3.5',
    suffix = '',
    class: className = '',
  }: {
    player: Pick<CapRushSourcePlayer, 'franchiseId' | 'seasonKey'>;
    art?: FullCourtArt | null;
    logoClass?: string;
    suffix?: string;
    class?: string;
  } = $props();

  const team = $derived(art?.teamFor(player.franchiseId) ?? null);
  const abbreviation = $derived(team?.abbreviation ?? franchiseAbbreviation(player.franchiseId));
</script>

<p
  class="flex min-w-0 items-center gap-1 font-mono text-[11px] text-muted-foreground uppercase {className}"
>
  {#if team !== null && art !== null}
    <TeamLogo
      manifest={art.manifest}
      franchiseId={team.franchiseId}
      teamExternalId={team.teamExternalId}
      className={logoClass}
    />
  {/if}
  <span class="truncate">{abbreviation} · {player.seasonKey}{suffix}</span>
</p>
