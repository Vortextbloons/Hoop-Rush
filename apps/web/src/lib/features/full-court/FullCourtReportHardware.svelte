<script lang="ts">
  import type { FullCourtAwardCandidate, FullCourtAwardsBoard } from '@hoop-rush/engine';
  import { Crown, Trophy } from '@lucide/svelte';
  import MvpCard from '#lib/components/screens/MvpCard.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SectionHeading from '#lib/components/ui/SectionHeading.svelte';
  import type { FullCourtArt } from './full-court-art.ts';
  import FullCourtPortrait from './FullCourtPortrait.svelte';

  let {
    awards,
    art = null,
  }: {
    awards: FullCourtAwardsBoard;
    art?: FullCourtArt | null;
  } = $props();

  const mvp = $derived(awards.mvp.winner);
  const finalsMvp = $derived(awards.finalsMvp.winner);
  const mvpIdentity = $derived(
    mvp === null || art === null ? null : art.teamFor(mvp.player.teamId),
  );
  const finalsIdentity = $derived(
    finalsMvp === null || art === null ? null : art.teamFor(finalsMvp.player.teamId),
  );

  function metaFor(candidate: FullCourtAwardCandidate | null, gamesLabel: string): string | null {
    if (candidate === null) return null;
    const positions = candidate.player.positions.slice(0, 2).join('/');
    return `${positions} · ${String(candidate.player.games)} ${gamesLabel}`;
  }

  function perGameStats(candidate: FullCourtAwardCandidate | null) {
    if (candidate === null) return [];
    return [
      { label: 'PTS', value: candidate.player.ppg.toFixed(1) },
      { label: 'REB', value: candidate.player.rpg.toFixed(1) },
      { label: 'AST', value: candidate.player.apg.toFixed(1) },
    ];
  }

  function finalsGamesLabel(candidate: FullCourtAwardCandidate | null): string {
    return candidate?.player.games === 1 ? 'Finals game' : 'Finals games';
  }

  const cards = $derived([
    {
      label: 'League MVP',
      tone: 'primary' as const,
      candidate: mvp,
      identity: mvpIdentity,
      meta: metaFor(mvp, 'GP'),
      emptyCopy: 'No league MVP was recorded for this run.',
      Icon: Trophy,
    },
    {
      label: 'Finals MVP',
      tone: 'accent' as const,
      candidate: finalsMvp,
      identity: finalsIdentity,
      meta: metaFor(finalsMvp, finalsGamesLabel(finalsMvp)),
      emptyCopy: 'No Finals MVP was recorded for this run.',
      Icon: Crown,
    },
  ]);
</script>

{#if awards.hasPlayerStats}
  <Panel as="section" padding="md" aria-label="Season awards">
    <SectionHeading eyebrow="Hardware" title="Season awards" level={2} size="sm" />
    <div class="mt-4 grid items-stretch gap-3 md:grid-cols-2">
      {#each cards as card (card.label)}
        {@const Icon = card.Icon}
        <MvpCard
          class="h-full"
          label={card.label}
          tone={card.tone}
          name={card.candidate?.player.displayName ?? null}
          team={card.candidate?.player.teamName ?? null}
          position={card.meta}
          stats={perGameStats(card.candidate)}
          emptyCopy={card.emptyCopy}
        >
          {#snippet icon()}<Icon size={18} aria-hidden="true" />{/snippet}
          {#snippet logo()}
            {#if art !== null && card.identity !== null}
              <TeamLogo
                manifest={art.manifest}
                franchiseId={card.identity.franchiseId}
                teamExternalId={card.identity.teamExternalId}
                className="h-full w-full"
              />
            {/if}
          {/snippet}
          {#snippet portrait()}
            {#if card.candidate !== null}
              <FullCourtPortrait player={card.candidate.player} {art} size="fill" eager />
            {/if}
          {/snippet}
        </MvpCard>
      {/each}
    </div>
  </Panel>
{/if}
