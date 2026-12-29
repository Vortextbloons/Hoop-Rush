<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HoopRushManifest } from '@hoop-rush/data-contracts';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import type { LeagueTeamIdentity } from './league-team.js';

  let {
    eyebrow,
    recordText,
    playedLabel,
    ariaLabel,
    teamName = null,
    manifest = null,
    identity = null,
    recordClass = '',
    recordResult = null,
    tiles = null,
    children = null,
  }: {
    eyebrow: string;
    recordText: string;
    playedLabel: string;
    ariaLabel: string;
    teamName?: string | null;
    manifest?: HoopRushManifest | null;
    identity?: LeagueTeamIdentity | null;
    recordClass?: string;
    recordResult?: 'win' | 'loss' | null;
    tiles?: Snippet | null;
    children?: Snippet | null;
  } = $props();
</script>

<Panel as="section" padding="md" aria-label={ariaLabel}>
  <div class="flex flex-wrap items-end justify-between gap-4">
    <div class="min-w-0">
      <p class="ui-label">{eyebrow}</p>
      <div class="mt-2 flex items-center gap-3">
        {#if identity !== null && manifest !== null}
          <TeamLogo
            {manifest}
            franchiseId={identity.franchiseId}
            teamExternalId={identity.teamExternalId}
            alt=""
            className="h-11 w-11 shrink-0"
            eager
          />
        {/if}
        <div class="min-w-0">
          {#key recordText}
            <h2
              class="font-display inline-block origin-left text-5xl leading-none font-extrabold tracking-tight tabular-nums sm:text-6xl {recordClass}"
              data-result={recordResult ?? undefined}
            >
              {recordText}
            </h2>
          {/key}
          {#if teamName !== null}
            <p class="mt-2 truncate text-sm font-semibold" title={teamName}>{teamName}</p>
          {/if}
          <p class="ui-micro mt-2 text-muted-foreground">{playedLabel}</p>
        </div>
      </div>
    </div>
    {@render tiles?.()}
  </div>

  {@render children?.()}
</Panel>

<style>
  :global(.record-bump[data-result='win']) {
    animation: record-bump-win 280ms ease-out;
  }

  :global(.record-bump[data-result='loss']) {
    animation: record-bump-loss 280ms ease-out;
  }

  @keyframes record-bump-win {
    0% {
      transform: scale(1.3);
      color: var(--color-accent);
    }
    100% {
      transform: scale(1);
    }
  }

  @keyframes record-bump-loss {
    0% {
      transform: scale(1.3);
      color: var(--color-negative);
    }
    100% {
      transform: scale(1);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .record-bump {
      animation: none;
    }
  }
</style>
