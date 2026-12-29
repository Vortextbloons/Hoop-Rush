<script lang="ts">
  import type { RewriteTeam } from '@hoop-rush/data-contracts';
  import { onMount } from 'svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import RewriteTeamBadge from './RewriteTeamBadge.svelte';
  import {
    loadRewriteArt,
    rewriteTeamExternalId,
    rewriteTeamLogoCandidates,
    type RewriteArt,
  } from './rewrite-art.js';

  let {
    team,
    seasonKey,
    size = 'md',
    eager = false,
    class: className = '',
  }: {
    team: Pick<RewriteTeam, 'teamId' | 'abbreviation' | 'colors'>;
    seasonKey: string;
    size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl' | 'hero';
    eager?: boolean;
    class?: string;
  } = $props();

  let art = $state.raw<RewriteArt | null>(null);

  onMount(() => {
    let active = true;
    void loadRewriteArt()
      .then((loaded) => {
        if (active) art = loaded;
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  });

  const externalId = $derived(
    art === null ? null : rewriteTeamExternalId(art.manifest, team.teamId),
  );
  const logoCandidates = $derived(
    art === null ? [] : rewriteTeamLogoCandidates(art.manifest, team.teamId, seasonKey),
  );
  const badgeSize = $derived(size === 'xs' || size === 'sm' ? 'sm' : size === 'md' ? 'md' : 'lg');
</script>

<span class={['rw-logo', className]} data-size={size}>
  <RewriteTeamBadge {team} size={badgeSize} class="rw-logo-fallback" />
  {#if art !== null && externalId !== null}
    <span class="rw-logo-crest">
      <TeamLogo
        manifest={art.manifest}
        franchiseId={team.teamId}
        teamExternalId={externalId}
        {logoCandidates}
        alt=""
        className="h-full w-full"
        {eager}
      />
    </span>
  {/if}
</span>

<style>
  .rw-logo {
    position: relative;
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: 2.5rem;
    height: 2.5rem;
  }

  .rw-logo[data-size='xs'] {
    width: 1.35rem;
    height: 1.35rem;
  }

  .rw-logo[data-size='sm'] {
    width: 1.75rem;
    height: 1.75rem;
  }

  .rw-logo[data-size='md'] {
    width: 2.5rem;
    height: 2.5rem;
  }

  .rw-logo[data-size='lg'] {
    width: 3.5rem;
    height: 3.5rem;
  }

  .rw-logo[data-size='xl'] {
    width: 4.6rem;
    height: 4.6rem;
  }

  .rw-logo[data-size='hero'] {
    width: 5.6rem;
    height: 5.6rem;
  }

  .rw-logo :global(.rw-logo-fallback) {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
  }

  .rw-logo :global(.rw-logo-fallback .rw-team-badge-text) {
    font-size: 0.42em;
  }

  .rw-logo-crest {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    padding: 11%;
    border: 1px solid rgb(255 255 255 / 0.22);
    border-radius: 0.42rem;
    background: #f4f0e7;
    box-shadow: 0 4px 12px -6px rgb(0 0 0 / 0.65);
  }

  .rw-logo[data-size='xs'] .rw-logo-crest,
  .rw-logo[data-size='hero'] .rw-logo-crest {
    border-radius: 0.36rem;
  }

  .rw-logo-crest :global(img) {
    filter: drop-shadow(0 1px 1px rgb(0 0 0 / 0.12));
  }
</style>
